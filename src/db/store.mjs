import crypto from 'node:crypto';
import fs from 'node:fs';
import { loadConfig } from '../config.mjs';
import { openDatabase, upsertExperienceFts } from './schema.mjs';
import { exportMarkdownFromDb, syncMarkdownToDbIfChanged } from './markdown-sync.mjs';
import { STARTER_SEEDS } from '../seeds/starter-seeds.mjs';

export function hashWorkspace(workspacePath) {
  if (!workspacePath) return '';
  return crypto.createHash('sha256').update(String(workspacePath)).digest('hex').slice(0, 16);
}

export function generateId(prefix) {
  return `${prefix}-${crypto.randomBytes(5).toString('hex').toUpperCase()}`;
}

export class IwdbStore {
  constructor(overrideDataDir, profileId = null) {
    const loaded = loadConfig(overrideDataDir, profileId);
    this.overrideDataDir = overrideDataDir;
    this.config = loaded.config;
    this.paths = loaded.paths;
    this.profile = loaded.profile;
    this.db = openDatabase(this.paths, this.config, { seedOnInit: this.profile?.seedOnInit !== false });
  }

  close() {
    try {
      this.db.close();
    } catch {
      // ignore
    }
  }

  syncFromMarkdown() {
    return syncMarkdownToDbIfChanged(this.db, this.paths);
  }

  syncToMarkdown() {
    return exportMarkdownFromDb(this.db, this.paths);
  }

  getMeta(key) {
    const row = this.db.prepare(`SELECT value FROM meta WHERE key = ?`).get(key);
    return row ? row.value : null;
  }

  setMeta(key, value) {
    const now = new Date().toISOString();
    this.db.prepare(`INSERT OR REPLACE INTO meta (key, value, updated_at) VALUES (?, ?, ?)`).run(key, String(value), now);
  }

  getWorkspaceFlag(workspacePath) {
    const wsHash = hashWorkspace(workspacePath);
    if (!wsHash) return null;
    return this.db.prepare(`SELECT * FROM workspace_flags WHERE workspace_hash = ?`).get(wsHash) || null;
  }

  setWorkspaceFlag(workspacePath, locked, defaultDomain = null) {
    const wsHash = hashWorkspace(workspacePath);
    const now = new Date().toISOString();
    this.db.prepare(`
      INSERT INTO workspace_flags (workspace_hash, workspace_path, locked_big_project, default_domain, updated_at)
      VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(workspace_hash) DO UPDATE SET
        locked_big_project = excluded.locked_big_project,
        default_domain = COALESCE(excluded.default_domain, workspace_flags.default_domain),
        updated_at = excluded.updated_at
    `).run(wsHash, workspacePath, locked ? 1 : 0, defaultDomain, now);
    return this.getWorkspaceFlag(workspacePath);
  }

  getOrCreateSession(conversationId, workspacePath = '') {
    let row = this.db.prepare(`SELECT * FROM sessions WHERE conversation_id = ?`).get(conversationId);
    if (!row) {
      const now = new Date().toISOString();
      const wsHash = hashWorkspace(workspacePath);
      const wsFlag = wsHash ? this.db.prepare(`SELECT * FROM workspace_flags WHERE workspace_hash = ?`).get(wsHash) : null;
      const isBig = wsFlag && wsFlag.locked_big_project ? 1 : 0;
      const lockedReason = isBig ? 'workspace_locked' : '';
      const domain = (wsFlag && wsFlag.default_domain) || 'coding';
      this.db.prepare(`
        INSERT INTO sessions (
          conversation_id, workspace_path, workspace_hash, is_big_task, locked_reason,
          domain, sub_tags_json, injected_ids_json, base_injected, consecutive_refinements, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, '[]', '[]', 0, 0, ?, ?)
      `).run(conversationId, workspacePath, wsHash, isBig, lockedReason, domain, now, now);
      row = this.db.prepare(`SELECT * FROM sessions WHERE conversation_id = ?`).get(conversationId);
    }
    return this._hydrateSession(row);
  }

  _hydrateSession(row) {
    if (!row) return null;
    return {
      ...row,
      isBigTask: Boolean(row.is_big_task),
      baseInjected: Boolean(row.base_injected),
      lastTurnTier: row.last_turn_tier || 'T1',
      lastTurnReason: row.last_turn_reason || '',
      lastTurnIsMeta: Boolean(row.last_turn_is_meta),
      lastTurnIsFeedbackOnly: Boolean(row.last_turn_is_feedback_only),
      lastTurnUpgraded: Boolean(row.last_turn_upgraded),
      lastTurnPromptHash: row.last_turn_prompt_hash || '',
      secondaryDomains: JSON.parse(row.secondary_domains_json || '[]'),
      subTags: JSON.parse(row.sub_tags_json || '[]'),
      injectedIds: JSON.parse(row.injected_ids_json || '[]'),
    };
  }

  updateSession(conversationId, patch) {
    const current = this.db.prepare(`SELECT * FROM sessions WHERE conversation_id = ?`).get(conversationId);
    if (!current) return null;
    const now = new Date().toISOString();
    const isBigTask = patch.isBigTask !== undefined ? (patch.isBigTask ? 1 : 0) : current.is_big_task;
    const lockedReason = patch.lockedReason !== undefined ? patch.lockedReason : current.locked_reason;
    const domain = patch.domain !== undefined ? patch.domain : current.domain;
    const secondaryDomainsJson =
      patch.secondaryDomains !== undefined ? JSON.stringify(patch.secondaryDomains) : (current.secondary_domains_json || '[]');
    const subTagsJson = patch.subTags !== undefined ? JSON.stringify(patch.subTags) : current.sub_tags_json;
    const injectedIdsJson = patch.injectedIds !== undefined ? JSON.stringify(patch.injectedIds) : current.injected_ids_json;
    const baseInjected = patch.baseInjected !== undefined ? (patch.baseInjected ? 1 : 0) : current.base_injected;
    const lastInjectedTokens =
      patch.lastInjectedTokens !== undefined ? patch.lastInjectedTokens : (current.last_injected_tokens ?? 0);
    const lastTurnTier = patch.lastTurnTier !== undefined ? patch.lastTurnTier : (current.last_turn_tier || 'T1');
    const lastTurnReason = patch.lastTurnReason !== undefined ? patch.lastTurnReason : (current.last_turn_reason || '');
    const lastTurnIsMeta = patch.lastTurnIsMeta !== undefined ? (patch.lastTurnIsMeta ? 1 : 0) : (current.last_turn_is_meta ?? 0);
    const lastTurnIsFeedbackOnly =
      patch.lastTurnIsFeedbackOnly !== undefined ? (patch.lastTurnIsFeedbackOnly ? 1 : 0) : (current.last_turn_is_feedback_only ?? 0);
    const lastTurnUpgraded =
      patch.lastTurnUpgraded !== undefined ? (patch.lastTurnUpgraded ? 1 : 0) : (current.last_turn_upgraded ?? 0);
    const lastTurnPromptHash =
      patch.lastTurnPromptHash !== undefined ? patch.lastTurnPromptHash : (current.last_turn_prompt_hash || '');
    const consecutiveRefinements =
      patch.consecutiveRefinements !== undefined ? patch.consecutiveRefinements : current.consecutive_refinements;

    this.db.prepare(`
      UPDATE sessions
      SET is_big_task = ?, locked_reason = ?, domain = ?, secondary_domains_json = ?, sub_tags_json = ?,
          injected_ids_json = ?, base_injected = ?, last_injected_tokens = ?,
          last_turn_tier = ?, last_turn_reason = ?, last_turn_is_meta = ?, last_turn_is_feedback_only = ?,
          last_turn_upgraded = ?, last_turn_prompt_hash = ?,
          consecutive_refinements = ?, updated_at = ?
      WHERE conversation_id = ?
    `).run(
      isBigTask,
      lockedReason,
      domain,
      secondaryDomainsJson,
      subTagsJson,
      injectedIdsJson,
      baseInjected,
      lastInjectedTokens,
      lastTurnTier,
      lastTurnReason,
      lastTurnIsMeta,
      lastTurnIsFeedbackOnly,
      lastTurnUpgraded,
      lastTurnPromptHash,
      consecutiveRefinements,
      now,
      conversationId,
    );
    return this._hydrateSession(this.db.prepare(`SELECT * FROM sessions WHERE conversation_id = ?`).get(conversationId));
  }

  getTierCounts() {
    try {
      const parsed = JSON.parse(this.getMeta('tier_counts_json') || '{}');
      return { T1: Number(parsed.T1 || 0), T2: Number(parsed.T2 || 0), T3: Number(parsed.T3 || 0) };
    } catch {
      return { T1: 0, T2: 0, T3: 0 };
    }
  }

  incrementTierCount(tier) {
    if (!['T1', 'T2', 'T3'].includes(tier)) return;
    const counts = this.getTierCounts();
    counts[tier] = (counts[tier] || 0) + 1;
    this.setMeta('tier_counts_json', JSON.stringify(counts));
  }

  getCursor(conversationId) {
    return this.db.prepare(`SELECT * FROM session_cursors WHERE conversation_id = ?`).get(conversationId) || null;
  }

  saveCursor(conversationId, transcriptPath, byteOffset, lastStepIndex) {
    const now = new Date().toISOString();
    this.db.prepare(`
      INSERT INTO session_cursors (conversation_id, transcript_path, byte_offset, last_step_index, updated_at)
      VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(conversation_id) DO UPDATE SET
        transcript_path = excluded.transcript_path,
        byte_offset = excluded.byte_offset,
        last_step_index = excluded.last_step_index,
        updated_at = excluded.updated_at
    `).run(conversationId, transcriptPath, byteOffset, lastStepIndex, now);
  }

  getWeightProfile(domain) {
    const d = ['coding', 'creative', 'product'].includes(domain) ? domain : 'coding';
    return this.db.prepare(`SELECT * FROM weight_profiles WHERE domain = ?`).get(d);
  }

  updateWeightProfile(domain, patch) {
    const cur = this.getWeightProfile(domain);
    if (!cur) return null;
    const now = new Date().toISOString();
    this.db.prepare(`
      UPDATE weight_profiles
      SET w_user = ?, w_ver = ?, w_eff = ?, w_stab = ?, sample_count = ?, baseline_q = ?, updated_at = ?
      WHERE domain = ?
    `).run(
      patch.w_user ?? cur.w_user,
      patch.w_ver ?? cur.w_ver,
      patch.w_eff ?? cur.w_eff,
      patch.w_stab ?? cur.w_stab,
      patch.sample_count ?? cur.sample_count,
      patch.baseline_q ?? cur.baseline_q,
      now,
      cur.domain,
    );
    return this.getWeightProfile(cur.domain);
  }

  insertEpisode(ep) {
    const id = ep.id || generateId('EP');
    const now = ep.created_at || new Date().toISOString();
    this.db.prepare(`
      INSERT INTO episodes (
        id, conversation_id, turn_index, workspace_hash, domain, secondary_domains_json, sub_tags_json, user_prompt,
        tool_count, write_tool_count, asset_count, inv_count, error_count, thrash_count,
        creative_rework_count, verify_actions, cache_ratio, input_tokens, cache_read_tokens,
        output_tokens, total_tokens, iwdb_injected_tokens, model_name, hook_latency_ms,
        duration_sec, complexity, termination_reason, cancel_status, s_user, c_user, s_ver, c_ver,
        s_eff, c_eff, s_stab, c_stab, q_provisional, q_final, confidence, advantage,
        friction_spans_json, highlight_spans_json, injected_ids_json, created_at, finalized_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id,
      ep.conversation_id,
      ep.turn_index ?? 0,
      ep.workspace_hash ?? '',
      ep.domain ?? 'coding',
      JSON.stringify(ep.secondary_domains || []),
      JSON.stringify(ep.sub_tags || []),
      ep.user_prompt ?? '',
      ep.tool_count ?? 0,
      ep.write_tool_count ?? 0,
      ep.asset_count ?? 0,
      ep.inv_count ?? 0,
      ep.error_count ?? 0,
      ep.thrash_count ?? 0,
      ep.creative_rework_count ?? 0,
      ep.verify_actions ?? 0,
      ep.cache_ratio ?? 0,
      ep.input_tokens ?? 0,
      ep.cache_read_tokens ?? 0,
      ep.output_tokens ?? 0,
      ep.total_tokens ?? ((ep.input_tokens ?? 0) + (ep.cache_read_tokens ?? 0) + (ep.output_tokens ?? 0)),
      ep.iwdb_injected_tokens ?? 0,
      ep.model_name ?? '',
      ep.hook_latency_ms ?? 0,
      ep.duration_sec ?? 0,
      ep.complexity ?? 0,
      ep.termination_reason ?? 'NO_TOOL_CALL',
      ep.cancel_status ?? 'NONE',
      ep.s_user ?? 0.65,
      ep.c_user ?? 0.15,
      ep.s_ver ?? 0.7,
      ep.c_ver ?? 0.7,
      ep.s_eff ?? 0.75,
      ep.c_eff ?? 0.75,
      ep.s_stab ?? 0.85,
      ep.c_stab ?? 0.85,
      ep.q_provisional ?? 0.7,
      ep.q_final ?? null,
      ep.confidence ?? 0.6,
      ep.advantage ?? 0,
      JSON.stringify(ep.friction_spans || []),
      JSON.stringify(ep.highlight_spans || []),
      JSON.stringify(ep.injected_ids || []),
      now,
      ep.finalized_at ?? null,
    );
    return this.db.prepare(`SELECT * FROM episodes WHERE id = ?`).get(id);
  }

  // Aggregates a multi-wakeup continuation (e.g. subagent / async task wakeup) into the SAME episode row
  // so 1 user task strictly produces 1 clean record in the Dashboard.
  mergeEpisodeContinuation(episodeId, patch) {
    const cur = this.db.prepare(`SELECT * FROM episodes WHERE id = ?`).get(episodeId);
    if (!cur) return null;
    const mergeUnique = (aJson, bArr) => {
      const a = JSON.parse(aJson || '[]');
      return JSON.stringify(Array.from(new Set([...a, ...(bArr || [])])).slice(0, 40));
    };
    const mergeSpans = (aJson, bArr) => {
      const a = JSON.parse(aJson || '[]');
      return JSON.stringify([...a, ...(bArr || [])].slice(-20));
    };
    this.db.prepare(`
      UPDATE episodes
      SET domain = ?, secondary_domains_json = ?, sub_tags_json = ?,
          tool_count = ?, write_tool_count = ?, asset_count = ?, inv_count = ?,
          error_count = ?, thrash_count = ?, creative_rework_count = ?, verify_actions = ?,
          cache_ratio = ?, input_tokens = ?, cache_read_tokens = ?, output_tokens = ?,
          total_tokens = ?, iwdb_injected_tokens = ?, hook_latency_ms = ?, duration_sec = ?,
          complexity = ?, termination_reason = ?, cancel_status = ?,
          s_user = ?, c_user = ?, s_ver = ?, c_ver = ?, s_eff = ?, c_eff = ?, s_stab = ?, c_stab = ?,
          q_provisional = ?, confidence = ?, advantage = ?,
          friction_spans_json = ?, highlight_spans_json = ?, injected_ids_json = ?
      WHERE id = ?
    `).run(
      patch.domain ?? cur.domain,
      mergeUnique(cur.secondary_domains_json, patch.secondary_domains),
      mergeUnique(cur.sub_tags_json, patch.sub_tags),
      patch.tool_count ?? cur.tool_count,
      patch.write_tool_count ?? cur.write_tool_count,
      patch.asset_count ?? cur.asset_count,
      patch.inv_count ?? cur.inv_count,
      patch.error_count ?? cur.error_count,
      patch.thrash_count ?? cur.thrash_count,
      patch.creative_rework_count ?? cur.creative_rework_count,
      patch.verify_actions ?? cur.verify_actions,
      patch.cache_ratio ?? cur.cache_ratio,
      patch.input_tokens ?? cur.input_tokens,
      patch.cache_read_tokens ?? cur.cache_read_tokens,
      patch.output_tokens ?? cur.output_tokens,
      patch.total_tokens ?? cur.total_tokens,
      patch.iwdb_injected_tokens ?? cur.iwdb_injected_tokens,
      patch.hook_latency_ms ?? cur.hook_latency_ms,
      patch.duration_sec ?? cur.duration_sec,
      patch.complexity ?? cur.complexity,
      patch.termination_reason ?? cur.termination_reason,
      patch.cancel_status ?? cur.cancel_status,
      patch.s_user ?? cur.s_user,
      patch.c_user ?? cur.c_user,
      patch.s_ver ?? cur.s_ver,
      patch.c_ver ?? cur.c_ver,
      patch.s_eff ?? cur.s_eff,
      patch.c_eff ?? cur.c_eff,
      patch.s_stab ?? cur.s_stab,
      patch.c_stab ?? cur.c_stab,
      patch.q_provisional ?? cur.q_provisional,
      patch.confidence ?? cur.confidence,
      patch.advantage ?? cur.advantage,
      mergeSpans(cur.friction_spans_json, patch.friction_spans),
      mergeSpans(cur.highlight_spans_json, patch.highlight_spans),
      mergeUnique(cur.injected_ids_json, patch.injected_ids),
      episodeId,
    );
    return this.db.prepare(`SELECT * FROM episodes WHERE id = ?`).get(episodeId);
  }

  getLatestUnfinalizedEpisode(conversationId) {
    return (
      this.db
        .prepare(`SELECT * FROM episodes WHERE conversation_id = ? AND finalized_at IS NULL ORDER BY created_at DESC, rowid DESC LIMIT 1`)
        .get(conversationId) || null
    );
  }

  getLatestEpisode(conversationId) {
    return (
      this.db
        .prepare(`SELECT * FROM episodes WHERE conversation_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 1`)
        .get(conversationId) || null
    );
  }

  finalizeEpisode(episodeId, patch) {
    const now = new Date().toISOString();
    this.db.prepare(`
      UPDATE episodes
      SET cancel_status = COALESCE(?, cancel_status),
          s_user = COALESCE(?, s_user),
          c_user = COALESCE(?, c_user),
          s_stab = COALESCE(?, s_stab),
          q_final = ?,
          confidence = COALESCE(?, confidence),
          advantage = COALESCE(?, advantage),
          finalized_at = ?
      WHERE id = ?
    `).run(
      patch.cancel_status ?? null,
      patch.s_user ?? null,
      patch.c_user ?? null,
      patch.s_stab ?? null,
      patch.q_final,
      patch.confidence ?? null,
      patch.advantage ?? null,
      now,
      episodeId,
    );
    return this.db.prepare(`SELECT * FROM episodes WHERE id = ?`).get(episodeId);
  }

  upsertExperience(expInput, { syncMd = true } = {}) {
    const now = new Date().toISOString();
    const id = expInput.id || generateId('EXP');
    const existing = this.db.prepare(`SELECT * FROM experiences WHERE id = ?`).get(id);
    const tags = Array.isArray(expInput.tags) ? expInput.tags : [];

    if (existing) {
      const mergedTags = Array.from(new Set([...JSON.parse(existing.tags_json || '[]'), ...tags]));
      this.db.prepare(`
        UPDATE experiences
        SET kind = ?, scope = ?, domain = ?, workspace_hash = ?, tags_json = ?, title = ?,
            when_condition = ?, rule = ?, verify = ?, rationale = ?, evidence = ?,
            state = ?, severity = ?, pinned = ?, private = ?, updated_at = ?
        WHERE id = ?
      `).run(
        expInput.kind ?? existing.kind,
        expInput.scope ?? existing.scope,
        expInput.domain ?? existing.domain,
        expInput.workspace_hash ?? existing.workspace_hash,
        JSON.stringify(mergedTags),
        expInput.title ?? existing.title,
        expInput.when_condition ?? existing.when_condition,
        expInput.rule ?? existing.rule,
        expInput.verify ?? existing.verify,
        expInput.rationale ?? existing.rationale,
        expInput.evidence ?? existing.evidence,
        expInput.state ?? existing.state,
        expInput.severity ?? existing.severity,
        expInput.pinned !== undefined ? (expInput.pinned ? 1 : 0) : existing.pinned,
        expInput.private !== undefined ? (expInput.private ? 1 : 0) : existing.private,
        now,
        id,
      );
    } else {
      const isPrivate = expInput.private || expInput.scope === 'workspace' ? 1 : 0;
      const initSessionIds = Array.isArray(expInput.session_ids)
        ? Array.from(new Set(expInput.session_ids.filter(Boolean))).slice(-50)
        : expInput.session_id
          ? [expInput.session_id]
          : [];
      const initSessionCount = expInput.independent_sessions ?? initSessionIds.length;
      this.db.prepare(`
        INSERT INTO experiences (
          id, kind, scope, domain, workspace_hash, tags_json, title, when_condition, rule, verify,
          rationale, evidence, origin, state, severity, alpha, beta, exposures, independent_sessions,
          session_ids_json, lift_sum, lift_count, pinned, private, last_used_at, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, 0.0, 0, ?, ?, NULL, ?, ?)
      `).run(
        id,
        expInput.kind || 'DO',
        expInput.scope || 'domain',
        expInput.domain || 'coding',
        expInput.workspace_hash || '',
        JSON.stringify(tags),
        expInput.title || (expInput.rule || '').slice(0, 36),
        expInput.when_condition || '匹配同类大项目场景时',
        expInput.rule,
        expInput.verify || '',
        expInput.rationale || '',
        expInput.evidence || '',
        expInput.origin || 'distilled',
        expInput.state || 'CANDIDATE',
        expInput.severity ?? 1.0,
        expInput.alpha ?? 2.2,
        expInput.beta ?? 2.0,
        initSessionCount,
        JSON.stringify(initSessionIds),
        expInput.pinned ? 1 : 0,
        isPrivate,
        now,
        now,
      );
    }

    const saved = this.db.prepare(`SELECT * FROM experiences WHERE id = ?`).get(id);
    upsertExperienceFts(this.db, saved);
    if (syncMd) this.syncToMarkdown();
    return saved;
  }

  recordInjection(record) {
    const id = generateId('INJ');
    const now = new Date().toISOString();
    this.db.prepare(`
      INSERT INTO injections (id, episode_id, conversation_id, experience_id, slot_type, relevance, match_weight, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id,
      record.episode_id || null,
      record.conversation_id,
      record.experience_id,
      record.slot_type || 'exploitation',
      record.relevance ?? 0.5,
      record.match_weight ?? 1.0,
      now,
    );
    return id;
  }

  recordFeedbackEvent(ev) {
    const id = generateId('FB');
    const now = new Date().toISOString();
    this.db.prepare(`
      INSERT INTO feedback_events (id, episode_id, conversation_id, source, polarity, confidence, raw_text, experience_ids_json, undone, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?)
    `).run(
      id,
      ev.episode_id,
      ev.conversation_id,
      ev.source,
      ev.polarity,
      ev.confidence,
      ev.raw_text || '',
      JSON.stringify(ev.experience_ids || []),
      now,
    );
    return id;
  }

  enqueuePendingDistill(item) {
    const id = generateId('PD');
    const now = new Date().toISOString();
    this.db.prepare(`
      INSERT INTO pending_distill (
        id, episode_id, conversation_id, domain, kind_hint, reason, evidence_summary,
        draft_experience_id, attempts, status, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 'pending', ?, ?)
    `).run(
      id,
      item.episode_id,
      item.conversation_id,
      item.domain || 'coding',
      item.kind_hint || 'DO',
      item.reason || '',
      item.evidence_summary || '',
      item.draft_experience_id || null,
      now,
      now,
    );
    return id;
  }

  getPendingDistillForConversation(conversationId, maxAttempts = 2) {
    return (
      this.db
        .prepare(`
          SELECT * FROM pending_distill
          WHERE conversation_id = ? AND status = 'pending' AND attempts < ?
          ORDER BY created_at DESC, rowid DESC LIMIT 1
        `)
        .get(conversationId, maxAttempts) || null
    );
  }

  getStalePendingCount(excludeConversationId) {
    const row = this.db
      .prepare(`
        SELECT COUNT(*) AS cnt FROM pending_distill
        WHERE status = 'pending' AND conversation_id != ?
      `)
      .get(excludeConversationId || '');
    return row ? row.cnt : 0;
  }

  incrementPendingAttempt(id, maxAttempts = 2) {
    const now = new Date().toISOString();
    const cur = this.db.prepare(`SELECT attempts FROM pending_distill WHERE id = ?`).get(id);
    if (!cur) return;
    const next = cur.attempts + 1;
    const status = next >= maxAttempts ? 'deferred' : 'pending';
    this.db.prepare(`UPDATE pending_distill SET attempts = ?, status = ?, updated_at = ? WHERE id = ?`).run(
      next,
      status,
      now,
      id,
    );
  }

  markPendingDistilled(conversationId, episodeId = null) {
    const now = new Date().toISOString();
    if (episodeId) {
      this.db.prepare(`UPDATE pending_distill SET status = 'distilled', updated_at = ? WHERE episode_id = ?`).run(
        now,
        episodeId,
      );
    } else if (conversationId) {
      this.db
        .prepare(`UPDATE pending_distill SET status = 'distilled', updated_at = ? WHERE conversation_id = ? AND status = 'pending'`)
        .run(now, conversationId);
    }
  }

  pushUndo(actionType, payload, { category = null, label = '' } = {}) {
    const id = generateId('UNDO');
    const now = new Date().toISOString();
    const inferredCategory =
      category ||
      (['record_experience', 'explicit_experience_feedback', 'merge_experiences', 'delete_experience'].includes(actionType)
        ? 'experience'
        : 'episode');
    const defaultLabel =
      label ||
      (actionType === 'feedback_settlement'
        ? '撤销最近一次任务打分/反馈'
        : actionType === 'delete_episodes'
          ? `恢复刚删除的 ${payload?.deletedEpisodes?.length || 1} 条任务记录`
          : actionType === 'record_experience'
            ? `撤销新增规则 ${payload?.createdExperienceId || ''}`
            : actionType === 'explicit_experience_feedback'
              ? `撤销规则权重/状态调整`
              : actionType === 'merge_experiences'
                ? '撤销规则合并'
                : actionType);

    this.db
      .prepare(`INSERT INTO undo_log (id, action_type, category, label, payload_json, created_at) VALUES (?, ?, ?, ?, ?, ?)`)
      .run(id, actionType, inferredCategory, defaultLabel, JSON.stringify(payload), now);

    // Cap undo_log table length to avoid unbounded growth
    const maxEntries = Math.max(10, Number(this.config.maxUndoLogEntries || 50));
    this.db
      .prepare(
        `DELETE FROM undo_log WHERE id NOT IN (SELECT id FROM undo_log ORDER BY created_at DESC, rowid DESC LIMIT ?)`,
      )
      .run(maxEntries);
    return id;
  }

  getUndoPreview() {
    const epRow = this.db
      .prepare(`SELECT id, action_type, label, created_at FROM undo_log WHERE category = 'episode' ORDER BY created_at DESC, rowid DESC LIMIT 1`)
      .get();
    const epCount = this.db.prepare(`SELECT COUNT(*) AS cnt FROM undo_log WHERE category = 'episode'`).get().cnt;
    const expRow = this.db
      .prepare(`SELECT id, action_type, label, created_at FROM undo_log WHERE category = 'experience' ORDER BY created_at DESC, rowid DESC LIMIT 1`)
      .get();
    const expCount = this.db.prepare(`SELECT COUNT(*) AS cnt FROM undo_log WHERE category = 'experience'`).get().cnt;
    const latestRow = this.db
      .prepare(`SELECT id, action_type, category, label, created_at FROM undo_log ORDER BY created_at DESC, rowid DESC LIMIT 1`)
      .get();
    return {
      episode: {
        available: Boolean(epRow),
        count: epCount,
        latestLabel: epRow?.label || '',
        actionType: epRow?.action_type || null,
      },
      experience: {
        available: Boolean(expRow),
        count: expCount,
        latestLabel: expRow?.label || '',
        actionType: expRow?.action_type || null,
      },
      latest: {
        available: Boolean(latestRow),
        category: latestRow?.category || null,
        label: latestRow?.label || '',
        actionType: latestRow?.action_type || null,
      },
    };
  }

  popAndApplyUndo(category = 'all') {
    const useCat = category === 'episode' || category === 'experience' ? category : null;
    const latest = useCat
      ? this.db
          .prepare(`SELECT * FROM undo_log WHERE category = ? ORDER BY created_at DESC, rowid DESC LIMIT 1`)
          .get(useCat)
      : this.db.prepare(`SELECT * FROM undo_log ORDER BY created_at DESC, rowid DESC LIMIT 1`).get();

    if (!latest) {
      const scopeName = useCat === 'episode' ? '任务打分/删除' : useCat === 'experience' ? '经验规则变动' : 'IWDB';
      return { undone: false, message: `没有可撤销的${scopeName}记录。` };
    }

    const payload = JSON.parse(latest.payload_json || '{}');
    const now = new Date().toISOString();

    this.db.exec('BEGIN IMMEDIATE');
    try {
      // Handle restoring deleted episodes cleanly!
      if (latest.action_type === 'delete_episodes' && Array.isArray(payload.deletedEpisodes)) {
        const insertEp = this.db.prepare(`
          INSERT OR REPLACE INTO episodes (
            id, conversation_id, turn_index, workspace_hash, domain, sub_tags_json, user_prompt,
            tool_count, write_tool_count, asset_count, inv_count, error_count, thrash_count,
            creative_rework_count, verify_actions, cache_ratio, input_tokens, cache_read_tokens,
            output_tokens, total_tokens, iwdb_injected_tokens, model_name, hook_latency_ms,
            duration_sec, complexity, termination_reason, cancel_status, s_user, c_user, s_ver, c_ver,
            s_eff, c_eff, s_stab, c_stab, q_provisional, q_final, confidence, advantage,
            friction_spans_json, highlight_spans_json, injected_ids_json, tier, created_at, finalized_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `);
        for (const ep of payload.deletedEpisodes) {
          insertEp.run(
            ep.id, ep.conversation_id, ep.turn_index, ep.workspace_hash, ep.domain, ep.sub_tags_json, ep.user_prompt,
            ep.tool_count, ep.write_tool_count, ep.asset_count, ep.inv_count, ep.error_count, ep.thrash_count,
            ep.creative_rework_count, ep.verify_actions, ep.cache_ratio, ep.input_tokens, ep.cache_read_tokens,
            ep.output_tokens, ep.total_tokens, ep.iwdb_injected_tokens, ep.model_name, ep.hook_latency_ms,
            ep.duration_sec, ep.complexity, ep.termination_reason, ep.cancel_status, ep.s_user, ep.c_user, ep.s_ver, ep.c_ver,
            ep.s_eff, ep.c_eff, ep.s_stab, ep.c_stab, ep.q_provisional, ep.q_final, ep.confidence, ep.advantage,
            ep.friction_spans_json, ep.highlight_spans_json, ep.injected_ids_json, ep.tier || 'T3', ep.created_at, ep.finalized_at,
          );
        }
        if (Array.isArray(payload.deletedFeedbackEvents)) {
          const insertFb = this.db.prepare(`
            INSERT OR REPLACE INTO feedback_events (
              id, episode_id, conversation_id, source, polarity, confidence, raw_text, experience_ids_json, undone, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          `);
          for (const fb of payload.deletedFeedbackEvents) {
            insertFb.run(
              fb.id, fb.episode_id, fb.conversation_id, fb.source, fb.polarity, fb.confidence,
              fb.raw_text, fb.experience_ids_json, fb.undone, fb.created_at,
            );
          }
        }
        if (Array.isArray(payload.deletedPending)) {
          const insertPd = this.db.prepare(`
            INSERT OR REPLACE INTO pending_distill (
              id, episode_id, conversation_id, domain, kind_hint, reason, evidence_summary,
              draft_experience_id, attempts, status, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          `);
          for (const pd of payload.deletedPending) {
            insertPd.run(
              pd.id, pd.episode_id, pd.conversation_id, pd.domain, pd.kind_hint, pd.reason,
              pd.evidence_summary, pd.draft_experience_id, pd.attempts, pd.status, pd.created_at, pd.updated_at,
            );
          }
        }
      }

      if (payload.feedbackEventId) {
        this.db.prepare(`UPDATE feedback_events SET undone = 1 WHERE id = ?`).run(payload.feedbackEventId);
      }
      if (payload.episodeSnapshot && payload.episodeSnapshot.id) {
        const ep = payload.episodeSnapshot;
        this.db.prepare(`
          UPDATE episodes
          SET cancel_status = ?, s_user = ?, c_user = ?, s_stab = ?, q_final = ?,
              confidence = ?, advantage = ?, finalized_at = ?
          WHERE id = ?
        `).run(
          ep.cancel_status,
          ep.s_user,
          ep.c_user,
          ep.s_stab,
          ep.q_final,
          ep.confidence,
          ep.advantage,
          ep.finalized_at,
          ep.id,
        );
      }
      if (Array.isArray(payload.experienceSnapshots)) {
        for (const snap of payload.experienceSnapshots) {
          this.db.prepare(`
            UPDATE experiences
            SET state = ?, alpha = ?, beta = ?, exposures = ?, independent_sessions = ?,
                session_ids_json = ?, lift_sum = ?, lift_count = ?, pinned = ?, updated_at = ?
            WHERE id = ?
          `).run(
            snap.state,
            snap.alpha,
            snap.beta,
            snap.exposures,
            snap.independent_sessions,
            snap.session_ids_json,
            snap.lift_sum,
            snap.lift_count,
            snap.pinned,
            now,
            snap.id,
          );
        }
      }
      if (payload.weightProfileSnapshot && payload.weightProfileSnapshot.domain) {
        const wp = payload.weightProfileSnapshot;
        this.db.prepare(`
          UPDATE weight_profiles
          SET w_user = ?, w_ver = ?, w_eff = ?, w_stab = ?, sample_count = ?, baseline_q = ?, updated_at = ?
          WHERE domain = ?
        `).run(wp.w_user, wp.w_ver, wp.w_eff, wp.w_stab, wp.sample_count, wp.baseline_q, now, wp.domain);
      }
      if (Array.isArray(payload.weightProfileSnapshots)) {
        for (const wp of payload.weightProfileSnapshots) {
          this.db.prepare(`
            UPDATE weight_profiles
            SET w_user = ?, w_ver = ?, w_eff = ?, w_stab = ?, sample_count = ?, baseline_q = ?, updated_at = ?
            WHERE domain = ?
          `).run(wp.w_user, wp.w_ver, wp.w_eff, wp.w_stab, wp.sample_count, wp.baseline_q, now, wp.domain);
        }
      }
      if (payload.createdExperienceId) {
        this.db.prepare(`DELETE FROM experiences_fts WHERE exp_id = ?`).run(payload.createdExperienceId);
        this.db.prepare(`DELETE FROM experiences WHERE id = ?`).run(payload.createdExperienceId);
      }
      if (payload.createdPendingId) {
        this.db.prepare(`DELETE FROM pending_distill WHERE id = ?`).run(payload.createdPendingId);
      }
      this.db.prepare(`DELETE FROM undo_log WHERE id = ?`).run(latest.id);
      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }

    this.syncToMarkdown();
    return {
      undone: true,
      category: latest.category || 'episode',
      label: latest.label || latest.action_type,
      actionType: latest.action_type,
      undoneId: latest.id,
      removedExperienceId: payload.createdExperienceId || null,
      restoredEpisodeId: payload.episodeSnapshot?.id || null,
      restoredEpisodeCount: Array.isArray(payload.deletedEpisodes) ? payload.deletedEpisodes.length : 0,
    };
  }

  deleteEpisodes(episodeIds = []) {
    const ids = Array.from(new Set((episodeIds || []).map((x) => String(x || '').trim()).filter(Boolean)));
    if (ids.length === 0) return { ok: false, error: '请选择至少一条要删除的任务记录' };

    const placeholders = ids.map(() => '?').join(',');
    const targetEps = this.db.prepare(`SELECT * FROM episodes WHERE id IN (${placeholders})`).all(...ids);
    if (targetEps.length === 0) return { ok: false, error: '未找到对应的任务记录' };

    const targetFbs = this.db.prepare(`SELECT * FROM feedback_events WHERE episode_id IN (${placeholders})`).all(...ids);
    const targetPending = this.db.prepare(`SELECT * FROM pending_distill WHERE episode_id IN (${placeholders})`).all(...ids);

    const trashDays = Math.max(1, Number(this.config.trashRetentionDays ?? 30));
    const nowMs = Date.now();
    const now = new Date(nowMs).toISOString();
    const expiresAt = new Date(nowMs + trashDays * 86400000).toISOString();
    let touchedExperiences = false;

    const insertTrash = this.db.prepare(`
      INSERT OR REPLACE INTO episode_trash (
        id, episode_json, feedback_events_json, pending_distill_json, stat_delta_json, deleted_at, expires_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?)
    `);

    this.db.exec('BEGIN IMMEDIATE');
    try {
      for (const ep of targetEps) {
        const isFinalized = Boolean(ep.finalized_at) && ep.q_final !== null;
        const statDelta = {
          wasFinalized: isFinalized,
          domain: ep.domain || 'coding',
          decrementedSample: false,
          experienceDeltas: [],
        };

        if (isFinalized) {
          if (Number(ep.c_user || 0) >= 0.45) {
            const wp = this.getWeightProfile(ep.domain);
            if (wp && Number(wp.sample_count || 0) > 0) {
              this.db
                .prepare(`UPDATE weight_profiles SET sample_count = MAX(0, sample_count - 1), updated_at = ? WHERE domain = ?`)
                .run(now, wp.domain);
              statDelta.decrementedSample = true;
            }
          }
          const injected = JSON.parse(ep.injected_ids_json || '[]');
          const adv = Number(ep.advantage || 0);
          for (const expId of injected) {
            const exp = this.db.prepare(`SELECT * FROM experiences WHERE id = ?`).get(expId);
            if (!exp) continue;
            const prevExp = Number(exp.exposures || 0);
            const prevLiftCnt = Number(exp.lift_count || 0);
            const expDec = prevExp > 0 ? 1 : 0;
            const liftCntDec = prevLiftCnt > 0 ? 1 : 0;
            const nextExp = Math.max(0, prevExp - expDec);
            const nextLiftCnt = Math.max(0, prevLiftCnt - liftCntDec);
            const nextLiftSum = nextLiftCnt === 0 ? 0 : Number((Number(exp.lift_sum || 0) - adv).toFixed(4));
            this.db
              .prepare(`UPDATE experiences SET exposures = ?, lift_count = ?, lift_sum = ?, updated_at = ? WHERE id = ?`)
              .run(nextExp, nextLiftCnt, nextLiftSum, now, exp.id);
            statDelta.experienceDeltas.push({
              id: exp.id,
              exposuresDelta: expDec,
              liftCountDelta: liftCntDec,
              liftSumDelta: liftCntDec > 0 ? adv : 0,
            });
            touchedExperiences = true;
          }
        }

        const epFbs = targetFbs.filter((f) => f.episode_id === ep.id);
        const epPds = targetPending.filter((d) => d.episode_id === ep.id);
        insertTrash.run(
          ep.id,
          JSON.stringify(ep),
          JSON.stringify(epFbs),
          JSON.stringify(epPds),
          JSON.stringify(statDelta),
          now,
          expiresAt,
        );
      }

      this.db.prepare(`DELETE FROM feedback_events WHERE episode_id IN (${placeholders})`).run(...ids);
      this.db.prepare(`DELETE FROM pending_distill WHERE episode_id IN (${placeholders})`).run(...ids);
      this.db.prepare(`DELETE FROM injections WHERE episode_id IN (${placeholders})`).run(...ids);
      this.db.prepare(`DELETE FROM episodes WHERE id IN (${placeholders})`).run(...ids);
      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }

    if (touchedExperiences) this.syncToMarkdown();
    return {
      ok: true,
      deletedCount: targetEps.length,
      deletedIds: targetEps.map((e) => e.id),
      trashRetentionDays: trashDays,
    };
  }

  listTrashedEpisodes() {
    const nowMs = Date.now();
    const rows = this.db.prepare(`SELECT * FROM episode_trash ORDER BY deleted_at DESC, rowid DESC LIMIT 200`).all();
    return rows.map((r) => {
      const ep = JSON.parse(r.episode_json || '{}');
      const fbs = JSON.parse(r.feedback_events_json || '[]');
      const activeFb = fbs.find((f) => !f.undone) || null;
      const q = Number(ep.q_final ?? ep.q_provisional ?? 0);
      const expMs = Date.parse(r.expires_at) || nowMs;
      const daysLeft = Math.max(0, Math.ceil((expMs - nowMs) / 86400000));
      return {
        id: r.id,
        domain: ep.domain || 'coding',
        quality: Number((q * 100).toFixed(1)),
        durationSec: Number(Number(ep.duration_sec || 0).toFixed(1)),
        totalTokens: Number(ep.total_tokens || 0),
        cachePct: Number((Number(ep.cache_ratio || 0) * 100).toFixed(1)),
        toolCount: Number(ep.tool_count || 0),
        errorCount: Number(ep.error_count || 0),
        feedbackSource: activeFb ? activeFb.source : ep.cancel_status === 'AI_FAULT' ? 'cancel_ai_fault' : 'none',
        promptPreview: String(ep.user_prompt || '').replace(/\s+/g, ' ').slice(0, 72),
        createdAt: ep.created_at || r.deleted_at,
        dateShort: String(ep.created_at || '').slice(5, 16).replace('T', ' '),
        deletedAt: r.deleted_at,
        deletedShort: String(r.deleted_at || '').slice(5, 16).replace('T', ' '),
        expiresAt: r.expires_at,
        daysLeft,
      };
    });
  }

  restoreTrashedEpisodes(episodeIds = []) {
    const ids = Array.from(new Set((episodeIds || []).map((x) => String(x || '').trim()).filter(Boolean)));
    if (ids.length === 0) return { ok: false, error: '请选择至少一条要恢复的回收站记录' };

    const placeholders = ids.map(() => '?').join(',');
    const rows = this.db.prepare(`SELECT * FROM episode_trash WHERE id IN (${placeholders})`).all(...ids);
    if (rows.length === 0) return { ok: false, error: '未找到对应的回收站记录' };

    const now = new Date().toISOString();
    let touchedExperiences = false;

    const insertEp = this.db.prepare(`
      INSERT OR REPLACE INTO episodes (
        id, conversation_id, turn_index, workspace_hash, domain, sub_tags_json, user_prompt,
        tool_count, write_tool_count, asset_count, inv_count, error_count, thrash_count,
        creative_rework_count, verify_actions, cache_ratio, input_tokens, cache_read_tokens,
        output_tokens, total_tokens, iwdb_injected_tokens, model_name, hook_latency_ms,
        duration_sec, complexity, termination_reason, cancel_status, s_user, c_user, s_ver, c_ver,
        s_eff, c_eff, s_stab, c_stab, q_provisional, q_final, confidence, advantage,
        friction_spans_json, highlight_spans_json, injected_ids_json, tier, created_at, finalized_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const insertFb = this.db.prepare(`
      INSERT OR REPLACE INTO feedback_events (
        id, episode_id, conversation_id, source, polarity, confidence, raw_text, experience_ids_json, undone, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const insertPd = this.db.prepare(`
      INSERT OR REPLACE INTO pending_distill (
        id, episode_id, conversation_id, domain, kind_hint, reason, evidence_summary,
        draft_experience_id, attempts, status, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    this.db.exec('BEGIN IMMEDIATE');
    try {
      for (const r of rows) {
        const ep = JSON.parse(r.episode_json || '{}');
        const fbs = JSON.parse(r.feedback_events_json || '[]');
        const pds = JSON.parse(r.pending_distill_json || '[]');
        const delta = JSON.parse(r.stat_delta_json || '{}');

        insertEp.run(
          ep.id, ep.conversation_id, ep.turn_index, ep.workspace_hash, ep.domain, ep.sub_tags_json, ep.user_prompt,
          ep.tool_count, ep.write_tool_count, ep.asset_count, ep.inv_count, ep.error_count, ep.thrash_count,
          ep.creative_rework_count, ep.verify_actions, ep.cache_ratio, ep.input_tokens, ep.cache_read_tokens,
          ep.output_tokens, ep.total_tokens, ep.iwdb_injected_tokens, ep.model_name, ep.hook_latency_ms,
          ep.duration_sec, ep.complexity, ep.termination_reason, ep.cancel_status, ep.s_user, ep.c_user, ep.s_ver, ep.c_ver,
          ep.s_eff, ep.c_eff, ep.s_stab, ep.c_stab, ep.q_provisional, ep.q_final, ep.confidence, ep.advantage,
          ep.friction_spans_json, ep.highlight_spans_json, ep.injected_ids_json, ep.tier || 'T3', ep.created_at, ep.finalized_at,
        );
        for (const fb of fbs) {
          insertFb.run(
            fb.id, fb.episode_id, fb.conversation_id, fb.source, fb.polarity, fb.confidence,
            fb.raw_text, fb.experience_ids_json, fb.undone, fb.created_at,
          );
        }
        for (const pd of pds) {
          insertPd.run(
            pd.id, pd.episode_id, pd.conversation_id, pd.domain, pd.kind_hint, pd.reason,
            pd.evidence_summary, pd.draft_experience_id, pd.attempts, pd.status, pd.created_at, pd.updated_at,
          );
        }

        // Re-apply exact per-episode stat deltas so metrics stay accurate when cherry-picking restores!
        if (delta.wasFinalized) {
          if (delta.decrementedSample && delta.domain) {
            this.db
              .prepare(`UPDATE weight_profiles SET sample_count = sample_count + 1, updated_at = ? WHERE domain = ?`)
              .run(now, delta.domain);
          }
          for (const ed of delta.experienceDeltas || []) {
            const exp = this.db.prepare(`SELECT * FROM experiences WHERE id = ?`).get(ed.id);
            if (!exp) continue;
            const nextExp = Number(exp.exposures || 0) + Number(ed.exposuresDelta || 0);
            const nextLiftCnt = Number(exp.lift_count || 0) + Number(ed.liftCountDelta || 0);
            const nextLiftSum = Number((Number(exp.lift_sum || 0) + Number(ed.liftSumDelta || 0)).toFixed(4));
            this.db
              .prepare(`UPDATE experiences SET exposures = ?, lift_count = ?, lift_sum = ?, updated_at = ? WHERE id = ?`)
              .run(nextExp, nextLiftCnt, nextLiftSum, now, exp.id);
            touchedExperiences = true;
          }
        }
      }

      this.db.prepare(`DELETE FROM episode_trash WHERE id IN (${placeholders})`).run(...ids);
      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }

    if (touchedExperiences) this.syncToMarkdown();
    return {
      ok: true,
      restoredCount: rows.length,
      restoredIds: rows.map((r) => r.id),
    };
  }

  purgeTrashedEpisodes(episodeIds = [], { emptyAll = false } = {}) {
    let purgedCount = 0;
    if (emptyAll) {
      const res = this.db.prepare(`DELETE FROM episode_trash`).run();
      purgedCount = Number(res.changes || 0);
    } else {
      const ids = Array.from(new Set((episodeIds || []).map((x) => String(x || '').trim()).filter(Boolean)));
      if (ids.length === 0) return { ok: false, error: '请选择至少一条要彻底删除的回收站记录' };
      const placeholders = ids.map(() => '?').join(',');
      const res = this.db.prepare(`DELETE FROM episode_trash WHERE id IN (${placeholders})`).run(...ids);
      purgedCount = Number(res.changes || 0);
    }

    if (purgedCount > 0) {
      try {
        this.db.exec('PRAGMA wal_checkpoint(TRUNCATE);');
        this.db.exec('VACUUM;');
      } catch {
        // Non-fatal
      }
    }

    return {
      ok: true,
      purgedCount,
      emptyAll: Boolean(emptyAll),
      storage: this.getStorageHealth(),
    };
  }

  deleteExperiences(experienceIds = []) {
    const ids = Array.from(new Set((experienceIds || []).map((x) => String(x || '').trim()).filter(Boolean)));
    if (ids.length === 0) return { ok: false, error: '请选择至少一条要移入回收站的经验规则' };

    const placeholders = ids.map(() => '?').join(',');
    const rows = this.db.prepare(`SELECT * FROM experiences WHERE id IN (${placeholders})`).all(...ids);
    if (rows.length === 0) return { ok: false, error: '未找到对应的经验规则' };

    const trashDays = Math.max(1, Number(this.config.trashRetentionDays ?? 30));
    const nowMs = Date.now();
    const now = new Date(nowMs).toISOString();
    const expiresAt = new Date(nowMs + trashDays * 86400000).toISOString();

    const insertTrash = this.db.prepare(`
      INSERT OR REPLACE INTO experience_trash (id, experience_json, deleted_at, expires_at)
      VALUES (?, ?, ?, ?)
    `);

    this.db.exec('BEGIN IMMEDIATE');
    try {
      for (const row of rows) {
        insertTrash.run(row.id, JSON.stringify(row), now, expiresAt);
      }
      this.db.prepare(`DELETE FROM experiences_fts WHERE exp_id IN (${placeholders})`).run(...ids);
      this.db.prepare(`DELETE FROM experiences WHERE id IN (${placeholders})`).run(...ids);
      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }

    this.syncToMarkdown();
    return {
      ok: true,
      deletedCount: rows.length,
      deletedIds: rows.map((r) => r.id),
      trashRetentionDays: trashDays,
    };
  }

  listTrashedExperiences() {
    const nowMs = Date.now();
    const rows = this.db.prepare(`SELECT * FROM experience_trash ORDER BY deleted_at DESC, rowid DESC LIMIT 200`).all();
    return rows.map((r) => {
      const e = JSON.parse(r.experience_json || '{}');
      const alpha = Number(e.alpha || 2);
      const beta = Number(e.beta || 2);
      const winPct = Number(((alpha / Math.max(1e-6, alpha + beta)) * 100).toFixed(1));
      const expMs = Date.parse(r.expires_at) || nowMs;
      const daysLeft = Math.max(0, Math.ceil((expMs - nowMs) / 86400000));
      return {
        id: r.id,
        kind: e.kind || 'DO',
        scope: e.scope || 'domain',
        domain: e.domain || 'coding',
        tags: JSON.parse(e.tags_json || '[]'),
        title: e.title || r.id,
        when: e.when_condition || '',
        rule: e.rule || '',
        verify: e.verify || '',
        origin: e.origin || 'distilled',
        state: e.state || 'CANDIDATE',
        winPct,
        exposures: Number(e.exposures || 0),
        deletedAt: r.deleted_at,
        deletedShort: String(r.deleted_at || '').slice(5, 16).replace('T', ' '),
        expiresAt: r.expires_at,
        daysLeft,
      };
    });
  }

  restoreTrashedExperiences(experienceIds = []) {
    const ids = Array.from(new Set((experienceIds || []).map((x) => String(x || '').trim()).filter(Boolean)));
    if (ids.length === 0) return { ok: false, error: '请选择至少一条要恢复的经验规则' };

    const placeholders = ids.map(() => '?').join(',');
    const rows = this.db.prepare(`SELECT * FROM experience_trash WHERE id IN (${placeholders})`).all(...ids);
    if (rows.length === 0) return { ok: false, error: '未找到对应的回收站规则' };

    const now = new Date().toISOString();
    const insertExp = this.db.prepare(`
      INSERT OR REPLACE INTO experiences (
        id, kind, scope, domain, workspace_hash, tags_json, title, when_condition, rule, verify,
        rationale, evidence, origin, state, severity, alpha, beta, exposures, independent_sessions,
        session_ids_json, lift_sum, lift_count, pinned, private, last_used_at, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    this.db.exec('BEGIN IMMEDIATE');
    try {
      for (const r of rows) {
        const e = JSON.parse(r.experience_json || '{}');
        insertExp.run(
          e.id, e.kind, e.scope || 'domain', e.domain || 'coding', e.workspace_hash || '', e.tags_json || '[]',
          e.title || e.id, e.when_condition || '', e.rule || '', e.verify || '',
          e.rationale || '', e.evidence || '', e.origin || 'distilled', e.state || 'CANDIDATE',
          Number(e.severity ?? 1.0), Number(e.alpha ?? 2.0), Number(e.beta ?? 2.0),
          Number(e.exposures ?? 0), Number(e.independent_sessions ?? 0), e.session_ids_json || '[]',
          Number(e.lift_sum ?? 0), Number(e.lift_count ?? 0), Number(e.pinned ?? 0), Number(e.private ?? 0),
          e.last_used_at || null, e.created_at || now, now,
        );
        upsertExperienceFts(this.db, e);
      }
      this.db.prepare(`DELETE FROM experience_trash WHERE id IN (${placeholders})`).run(...ids);
      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }

    this.syncToMarkdown();
    return { ok: true, restoredCount: rows.length, restoredIds: rows.map((r) => r.id) };
  }

  purgeTrashedExperiences(experienceIds = [], { emptyAll = false } = {}) {
    let purgedCount = 0;
    if (emptyAll) {
      const res = this.db.prepare(`DELETE FROM experience_trash`).run();
      purgedCount = Number(res.changes || 0);
    } else {
      const ids = Array.from(new Set((experienceIds || []).map((x) => String(x || '').trim()).filter(Boolean)));
      if (ids.length === 0) return { ok: false, error: '请选择至少一条要彻底删除的回收站规则' };
      const placeholders = ids.map(() => '?').join(',');
      const res = this.db.prepare(`DELETE FROM experience_trash WHERE id IN (${placeholders})`).run(...ids);
      purgedCount = Number(res.changes || 0);
    }

    if (purgedCount > 0) {
      try {
        this.db.exec('PRAGMA wal_checkpoint(TRUNCATE);');
        this.db.exec('VACUUM;');
      } catch {
        // Non-fatal
      }
    }

    return { ok: true, purgedCount, emptyAll: Boolean(emptyAll), storage: this.getStorageHealth() };
  }

  resetToInitialState({ reseed = null, conversationId = null } = {}) {
    const now = new Date().toISOString();
    const shouldSeed = reseed !== null ? Boolean(reseed) : this.profile?.seedOnInit !== false;

    this.db.exec('BEGIN IMMEDIATE');
    try {
      for (const tbl of [
        'episodes',
        'episode_trash',
        'episode_archives',
        'experience_trash',
        'feedback_events',
        'pending_distill',
        'injections',
        'sessions',
        'session_cursors',
        'undo_log',
        'workspace_flags',
        'experiences_fts',
        'experiences',
      ]) {
        this.db.prepare(`DELETE FROM ${tbl}`).run();
      }

      // Reset 3 domain weights back to verified objective AHP priors
      for (const [domain, spec] of Object.entries(this.config.ahpPriors)) {
        const w = spec.weights;
        this.db
          .prepare(`
            INSERT OR REPLACE INTO weight_profiles (domain, w_user, w_ver, w_eff, w_stab, sample_count, baseline_q, updated_at)
            VALUES (?, ?, ?, ?, ?, 0, 0.72, ?)
          `)
          .run(domain, w.user, w.ver, w.eff, w.stab, now);
      }

      // Reset tier counters
      this.db
        .prepare(`INSERT OR REPLACE INTO meta (key, value, updated_at) VALUES ('tier_counts_json', '{"T1":0,"T2":0,"T3":0}', ?)`)
        .run(now);
      this.db.prepare(`DELETE FROM meta WHERE key IN ('seeds_initialized', 'last_archive_at')`).run();

      if (shouldSeed) {
        const insertExp = this.db.prepare(`
          INSERT INTO experiences (
            id, kind, scope, domain, workspace_hash, tags_json, title, when_condition, rule, verify,
            rationale, evidence, origin, state, severity, alpha, beta, exposures, independent_sessions,
            session_ids_json, lift_sum, lift_count, pinned, private, last_used_at, created_at, updated_at
          ) VALUES (?, ?, ?, ?, '', ?, ?, ?, ?, ?, ?, '内置初始验证种子（遵循 Bandit 优胜劣汰）', 'builtin_seed', 'ACTIVE', ?, 3.0, 1.5, 0, 0, '[]', 0.0, 0, 0, 0, NULL, ?, ?)
        `);
        for (const seed of STARTER_SEEDS) {
          insertExp.run(
            seed.id, seed.kind, seed.scope, seed.domain, JSON.stringify(seed.tags),
            seed.title, seed.when_condition, seed.rule, seed.verify, seed.rationale, seed.severity, now, now,
          );
          upsertExperienceFts(this.db, seed);
        }
        this.db.prepare(`INSERT OR REPLACE INTO meta (key, value, updated_at) VALUES ('seeds_initialized', '1', ?)`).run(now);
      }
      if (conversationId) {
        this.db
          .prepare(`
            INSERT INTO sessions (
              conversation_id, workspace_path, workspace_hash, is_big_task, locked_reason,
              domain, sub_tags_json, injected_ids_json, base_injected, last_injected_tokens,
              last_turn_tier, last_turn_reason, last_turn_is_meta, last_turn_is_feedback_only,
              consecutive_refinements, created_at, updated_at
            ) VALUES (?, '', '', 0, '', 'coding', '[]', '[]', 0, 0, 'T1', 'reset_skip', 1, 0, 0, ?, ?)
          `)
          .run(conversationId, now, now);
      }
      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }

    try {
      this.db.exec('PRAGMA wal_checkpoint(TRUNCATE);');
      this.db.exec('VACUUM;');
    } catch {
      // Non-fatal
    }
    this.syncToMarkdown();
    return {
      ok: true,
      profileId: this.profile?.id || 'default',
      seededCount: shouldSeed ? STARTER_SEEDS.length : 0,
      storage: this.getStorageHealth(),
    };
  }

  getStorageHealth() {
    let dbSizeBytes = 0;
    try {
      dbSizeBytes = fs.statSync(this.paths.dbPath).size;
    } catch {
      dbSizeBytes = 0;
    }
    const detailedEpisodes = this.db.prepare(`SELECT COUNT(*) AS cnt FROM episodes WHERE cancel_status != 'VOIDED'`).get().cnt;
    const trashedEpisodes = this.db.prepare(`SELECT COUNT(*) AS cnt FROM episode_trash`).get().cnt;
    const trashedExperiences = this.db.prepare(`SELECT COUNT(*) AS cnt FROM experience_trash`).get().cnt;
    const archRow = this.db
      .prepare(`SELECT COALESCE(SUM(episode_count), 0) AS total, COUNT(*) AS periods FROM episode_archives`)
      .get();
    return {
      dbSizeBytes,
      dbSizeKb: Number((dbSizeBytes / 1024).toFixed(1)),
      detailedEpisodes,
      trashedEpisodes,
      trashedExperiences,
      trashRetentionDays: Math.max(1, Number(this.config.trashRetentionDays ?? 30)),
      archivedEpisodes: Number(archRow?.total || 0),
      archivePeriods: Number(archRow?.periods || 0),
      tierCounts: this.getTierCounts(),
      retentionDays: Number(this.config.retentionDays ?? 90),
      maxDetailedEpisodes: Number(this.config.maxDetailedEpisodes ?? 200),
      lastArchiveAt: this.getMeta('last_archive_at') || null,
    };
  }

  // Periodic or on-demand archival compaction: rolls up old detailed episodes into monthly summaries
  // so long-term growth metrics are preserved while raw prompts/events never bloat disk space.
  runRetentionMaintenance({ force = false, retentionDays = null, maxDetailedEpisodes = null } = {}) {
    const nowMs = Date.now();
    const intervalMs = Math.max(1, Number(this.config.autoArchiveIntervalHours ?? 24)) * 3600 * 1000;
    const lastAt = this.getMeta('last_archive_at');
    if (!force && lastAt && nowMs - Date.parse(lastAt) < intervalMs) {
      return { ok: true, skipped: true, archivedEpisodes: 0, prunedSessions: 0, prunedEvents: 0 };
    }

    const keepDays = Math.max(1, Number(retentionDays ?? this.config.retentionDays ?? 90));
    const maxRows = Math.max(10, Number(maxDetailedEpisodes ?? this.config.maxDetailedEpisodes ?? 200));
    const eventKeepDays = Math.max(7, Number(this.config.eventRetentionDays ?? 45));
    const cutoffIso = new Date(nowMs - keepDays * 86400000).toISOString();
    const eventCutoffIso = new Date(nowMs - eventKeepDays * 86400000).toISOString();
    const sessionCutoffIso = new Date(nowMs - 30 * 86400000).toISOString();
    const nowIso = new Date(nowMs).toISOString();

    // Candidates: finalized (or VOIDED) episodes older than retentionDays OR exceeding maxDetailedEpisodes cap
    const oldRows = this.db
      .prepare(`SELECT * FROM episodes WHERE (finalized_at IS NOT NULL OR cancel_status = 'VOIDED') AND created_at < ?`)
      .all(cutoffIso);

    const overflowRows = this.db
      .prepare(`
        SELECT * FROM episodes
        WHERE (finalized_at IS NOT NULL OR cancel_status = 'VOIDED')
          AND id NOT IN (SELECT id FROM episodes ORDER BY created_at DESC, rowid DESC LIMIT ?)
      `)
      .all(maxRows);

    const candidateMap = new Map();
    for (const r of [...oldRows, ...overflowRows]) candidateMap.set(r.id, r);
    const toArchive = Array.from(candidateMap.values());

    let prunedEvents = 0;
    let prunedSessions = 0;

    this.db.exec('BEGIN IMMEDIATE');
    try {
      if (toArchive.length > 0) {
        const upsertRollup = this.db.prepare(`
          INSERT INTO episode_archives (
            period, domain, episode_count, first_pass_count, friction_count,
            sum_quality, sum_duration_sec, sum_total_tokens, sum_cache_ratio, sum_iwdb_tokens, archived_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(period, domain) DO UPDATE SET
            episode_count = episode_archives.episode_count + excluded.episode_count,
            first_pass_count = episode_archives.first_pass_count + excluded.first_pass_count,
            friction_count = episode_archives.friction_count + excluded.friction_count,
            sum_quality = episode_archives.sum_quality + excluded.sum_quality,
            sum_duration_sec = episode_archives.sum_duration_sec + excluded.sum_duration_sec,
            sum_total_tokens = episode_archives.sum_total_tokens + excluded.sum_total_tokens,
            sum_cache_ratio = episode_archives.sum_cache_ratio + excluded.sum_cache_ratio,
            sum_iwdb_tokens = episode_archives.sum_iwdb_tokens + excluded.sum_iwdb_tokens,
            archived_at = excluded.archived_at
        `);

        for (const e of toArchive) {
          if (e.cancel_status !== 'VOIDED') {
            const period = String(e.created_at || nowIso).slice(0, 7);
            const q = Number(e.q_final ?? e.q_provisional ?? 0);
            const fp =
              e.cancel_status !== 'AI_FAULT' && q >= 0.72 && Number(e.thrash_count || 0) === 0 && Number(e.error_count || 0) <= 1 ? 1 : 0;
            const fr =
              Number(e.thrash_count || 0) > 0 || Number(e.creative_rework_count || 0) > 0 || Number(e.error_count || 0) >= 2 || e.cancel_status === 'AI_FAULT'
                ? 1
                : 0;
            upsertRollup.run(
              period,
              e.domain || 'coding',
              1,
              fp,
              fr,
              q,
              Number(e.duration_sec || 0),
              Number(e.total_tokens || 0),
              Number(e.cache_ratio || 0),
              Number(e.iwdb_injected_tokens || 0),
              nowIso,
            );
          }
          this.db.prepare(`DELETE FROM feedback_events WHERE episode_id = ?`).run(e.id);
          this.db.prepare(`DELETE FROM pending_distill WHERE episode_id = ?`).run(e.id);
          this.db.prepare(`DELETE FROM injections WHERE episode_id = ?`).run(e.id);
          this.db.prepare(`DELETE FROM episodes WHERE id = ?`).run(e.id);
        }
      }

      // Purge expired Recycle Bin items (episodes + experiences past trashRetentionDays, default 30d)
      const rTrash = this.db.prepare(`DELETE FROM episode_trash WHERE expires_at <= ?`).run(nowIso);
      const rExpTrash = this.db.prepare(`DELETE FROM experience_trash WHERE expires_at <= ?`).run(nowIso);
      const purgedTrash = Number(rTrash.changes || 0) + Number(rExpTrash.changes || 0);

      // Prune orphaned old logs & stale inactive sessions
      const rInj = this.db.prepare(`DELETE FROM injections WHERE created_at < ?`).run(eventCutoffIso);
      const rPd = this.db
        .prepare(`DELETE FROM pending_distill WHERE status IN ('distilled', 'dismissed') AND updated_at < ?`)
        .run(eventCutoffIso);
      const rSess = this.db
        .prepare(`DELETE FROM sessions WHERE updated_at < ? AND conversation_id NOT IN (SELECT DISTINCT conversation_id FROM episodes WHERE finalized_at IS NULL)`)
        .run(sessionCutoffIso);
      const rCur = this.db.prepare(`DELETE FROM session_cursors WHERE updated_at < ?`).run(sessionCutoffIso);
      prunedEvents = Number(rInj.changes || 0) + Number(rPd.changes || 0) + purgedTrash;
      prunedSessions = Number(rSess.changes || 0) + Number(rCur.changes || 0);

      this.db.prepare(`INSERT OR REPLACE INTO meta (key, value, updated_at) VALUES ('last_archive_at', ?, ?)`).run(nowIso, nowIso);
      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }

    if (toArchive.length > 0 || prunedEvents > 0 || prunedSessions > 0 || force) {
      try {
        this.db.exec('PRAGMA wal_checkpoint(TRUNCATE);');
        if (force && (toArchive.length > 0 || prunedEvents > 0 || prunedSessions > 0)) {
          this.db.exec('VACUUM;');
        }
      } catch {
        // Non-fatal if another reader holds a brief lock
      }
    }

    return {
      ok: true,
      skipped: false,
      archivedEpisodes: toArchive.length,
      prunedEvents,
      prunedSessions,
      storage: this.getStorageHealth(),
    };
  }
}
