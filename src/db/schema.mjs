import { DatabaseSync } from 'node:sqlite';
import { ensureDirectories } from '../config.mjs';
import { STARTER_SEEDS } from '../seeds/starter-seeds.mjs';

export const SCHEMA_VERSION = 6;

export function buildBilingualSearchText(parts) {
  const joined = parts.filter(Boolean).join(' ').toLowerCase();
  const cjkRuns = joined.match(/[\u4e00-\u9fff]+/g) || [];
  const grams = [];
  for (const run of cjkRuns) {
    if (run.length <= 2) {
      grams.push(run);
      continue;
    }
    for (let i = 0; i < run.length - 1; i++) {
      grams.push(run.slice(i, i + 2));
    }
  }
  return grams.length > 0 ? `${joined} ${grams.join(' ')}` : joined;
}

export function openDatabase(paths, config, { seedOnInit = true } = {}) {
  ensureDirectories(paths);
  const db = new DatabaseSync(paths.dbPath);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = NORMAL;
    PRAGMA busy_timeout = 3000;
    PRAGMA foreign_keys = ON;
  `);

  // Zero-write fast-path: skip redundant DDL/PRAGMA migrations & meta writes when already at SCHEMA_VERSION
  const hasMeta = db.prepare(`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'meta'`).get();
  if (hasMeta) {
    const verRow = db.prepare(`SELECT value FROM meta WHERE key = 'schema_version'`).get();
    if (verRow && Number(verRow.value) === SCHEMA_VERSION) {
      if (!seedOnInit || db.prepare(`SELECT 1 FROM meta WHERE key = 'seeds_initialized'`).get()) {
        return db;
      }
    }
  }

  db.exec(`
    CREATE TABLE IF NOT EXISTS meta (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS workspace_flags (
      workspace_hash TEXT PRIMARY KEY,
      workspace_path TEXT NOT NULL,
      locked_big_project INTEGER NOT NULL DEFAULT 0,
      default_domain TEXT DEFAULT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      conversation_id TEXT PRIMARY KEY,
      workspace_path TEXT DEFAULT '',
      workspace_hash TEXT DEFAULT '',
      is_big_task INTEGER NOT NULL DEFAULT 0,
      locked_reason TEXT DEFAULT '',
      domain TEXT DEFAULT 'coding',
      sub_tags_json TEXT NOT NULL DEFAULT '[]',
      injected_ids_json TEXT NOT NULL DEFAULT '[]',
      base_injected INTEGER NOT NULL DEFAULT 0,
      last_injected_tokens INTEGER NOT NULL DEFAULT 0,
      consecutive_refinements INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS session_cursors (
      conversation_id TEXT PRIMARY KEY,
      transcript_path TEXT NOT NULL,
      byte_offset INTEGER NOT NULL DEFAULT 0,
      last_step_index INTEGER NOT NULL DEFAULT -1,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS episodes (
      id TEXT PRIMARY KEY,
      conversation_id TEXT NOT NULL,
      turn_index INTEGER NOT NULL DEFAULT 0,
      workspace_hash TEXT DEFAULT '',
      domain TEXT NOT NULL DEFAULT 'coding',
      sub_tags_json TEXT NOT NULL DEFAULT '[]',
      user_prompt TEXT DEFAULT '',
      tool_count INTEGER NOT NULL DEFAULT 0,
      write_tool_count INTEGER NOT NULL DEFAULT 0,
      asset_count INTEGER NOT NULL DEFAULT 0,
      inv_count INTEGER NOT NULL DEFAULT 0,
      error_count INTEGER NOT NULL DEFAULT 0,
      thrash_count INTEGER NOT NULL DEFAULT 0,
      creative_rework_count INTEGER NOT NULL DEFAULT 0,
      verify_actions INTEGER NOT NULL DEFAULT 0,
      cache_ratio REAL NOT NULL DEFAULT 0.0,
      input_tokens INTEGER NOT NULL DEFAULT 0,
      cache_read_tokens INTEGER NOT NULL DEFAULT 0,
      output_tokens INTEGER NOT NULL DEFAULT 0,
      total_tokens INTEGER NOT NULL DEFAULT 0,
      iwdb_injected_tokens INTEGER NOT NULL DEFAULT 0,
      model_name TEXT DEFAULT '',
      hook_latency_ms REAL NOT NULL DEFAULT 0.0,
      duration_sec REAL NOT NULL DEFAULT 0.0,
      complexity REAL NOT NULL DEFAULT 0.0,
      termination_reason TEXT DEFAULT 'NO_TOOL_CALL',
      cancel_status TEXT DEFAULT 'NONE',
      s_user REAL NOT NULL DEFAULT 0.65,
      c_user REAL NOT NULL DEFAULT 0.15,
      s_ver REAL NOT NULL DEFAULT 0.70,
      c_ver REAL NOT NULL DEFAULT 0.70,
      s_eff REAL NOT NULL DEFAULT 0.75,
      c_eff REAL NOT NULL DEFAULT 0.75,
      s_stab REAL NOT NULL DEFAULT 0.85,
      c_stab REAL NOT NULL DEFAULT 0.85,
      q_provisional REAL NOT NULL DEFAULT 0.70,
      q_final REAL DEFAULT NULL,
      confidence REAL NOT NULL DEFAULT 0.60,
      advantage REAL NOT NULL DEFAULT 0.0,
      friction_spans_json TEXT NOT NULL DEFAULT '[]',
      highlight_spans_json TEXT NOT NULL DEFAULT '[]',
      injected_ids_json TEXT NOT NULL DEFAULT '[]',
      created_at TEXT NOT NULL,
      finalized_at TEXT DEFAULT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_episodes_conv ON episodes(conversation_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_episodes_domain ON episodes(domain, created_at);

    CREATE TABLE IF NOT EXISTS experiences (
      id TEXT PRIMARY KEY,
      kind TEXT NOT NULL,
      scope TEXT NOT NULL DEFAULT 'domain',
      domain TEXT NOT NULL DEFAULT 'coding',
      workspace_hash TEXT DEFAULT '',
      tags_json TEXT NOT NULL DEFAULT '[]',
      title TEXT NOT NULL,
      when_condition TEXT NOT NULL,
      rule TEXT NOT NULL,
      verify TEXT DEFAULT '',
      rationale TEXT DEFAULT '',
      evidence TEXT DEFAULT '',
      origin TEXT NOT NULL DEFAULT 'distilled',
      state TEXT NOT NULL DEFAULT 'CANDIDATE',
      severity REAL NOT NULL DEFAULT 1.0,
      alpha REAL NOT NULL DEFAULT 2.0,
      beta REAL NOT NULL DEFAULT 2.0,
      exposures INTEGER NOT NULL DEFAULT 0,
      independent_sessions INTEGER NOT NULL DEFAULT 0,
      session_ids_json TEXT NOT NULL DEFAULT '[]',
      lift_sum REAL NOT NULL DEFAULT 0.0,
      lift_count INTEGER NOT NULL DEFAULT 0,
      pinned INTEGER NOT NULL DEFAULT 0,
      private INTEGER NOT NULL DEFAULT 0,
      last_used_at TEXT DEFAULT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_exp_state_domain ON experiences(state, domain);
    CREATE INDEX IF NOT EXISTS idx_exp_scope_ws ON experiences(scope, workspace_hash);

    CREATE VIRTUAL TABLE IF NOT EXISTS experiences_fts USING fts5(
      exp_id UNINDEXED,
      domain,
      tags,
      search_text,
      tokenize='unicode61'
    );

    CREATE TABLE IF NOT EXISTS injections (
      id TEXT PRIMARY KEY,
      episode_id TEXT DEFAULT NULL,
      conversation_id TEXT NOT NULL,
      experience_id TEXT NOT NULL,
      slot_type TEXT NOT NULL DEFAULT 'exploitation',
      relevance REAL NOT NULL DEFAULT 0.5,
      match_weight REAL NOT NULL DEFAULT 1.0,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_inj_conv ON injections(conversation_id, created_at);

    CREATE TABLE IF NOT EXISTS feedback_events (
      id TEXT PRIMARY KEY,
      episode_id TEXT NOT NULL,
      conversation_id TEXT NOT NULL,
      source TEXT NOT NULL,
      polarity REAL NOT NULL,
      confidence REAL NOT NULL,
      raw_text TEXT DEFAULT '',
      experience_ids_json TEXT NOT NULL DEFAULT '[]',
      undone INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS pending_distill (
      id TEXT PRIMARY KEY,
      episode_id TEXT NOT NULL,
      conversation_id TEXT NOT NULL,
      domain TEXT NOT NULL DEFAULT 'coding',
      kind_hint TEXT NOT NULL DEFAULT 'DO',
      reason TEXT DEFAULT '',
      evidence_summary TEXT DEFAULT '',
      draft_experience_id TEXT DEFAULT NULL,
      attempts INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'pending',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_pending_conv ON pending_distill(conversation_id, status);

    CREATE TABLE IF NOT EXISTS weight_profiles (
      domain TEXT PRIMARY KEY,
      w_user REAL NOT NULL,
      w_ver REAL NOT NULL,
      w_eff REAL NOT NULL,
      w_stab REAL NOT NULL,
      sample_count INTEGER NOT NULL DEFAULT 0,
      baseline_q REAL NOT NULL DEFAULT 0.72,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS undo_log (
      id TEXT PRIMARY KEY,
      action_type TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'episode',
      label TEXT NOT NULL DEFAULT '',
      payload_json TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS episode_archives (
      period TEXT NOT NULL,
      domain TEXT NOT NULL,
      episode_count INTEGER NOT NULL DEFAULT 0,
      first_pass_count INTEGER NOT NULL DEFAULT 0,
      friction_count INTEGER NOT NULL DEFAULT 0,
      sum_quality REAL NOT NULL DEFAULT 0.0,
      sum_duration_sec REAL NOT NULL DEFAULT 0.0,
      sum_total_tokens INTEGER NOT NULL DEFAULT 0,
      sum_cache_ratio REAL NOT NULL DEFAULT 0.0,
      sum_iwdb_tokens INTEGER NOT NULL DEFAULT 0,
      archived_at TEXT NOT NULL,
      PRIMARY KEY (period, domain)
    );

    CREATE TABLE IF NOT EXISTS episode_trash (
      id TEXT PRIMARY KEY,
      episode_json TEXT NOT NULL,
      feedback_events_json TEXT NOT NULL DEFAULT '[]',
      pending_distill_json TEXT NOT NULL DEFAULT '[]',
      stat_delta_json TEXT NOT NULL DEFAULT '{}',
      deleted_at TEXT NOT NULL,
      expires_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_trash_deleted ON episode_trash(deleted_at DESC);

    CREATE TABLE IF NOT EXISTS experience_trash (
      id TEXT PRIMARY KEY,
      experience_json TEXT NOT NULL,
      deleted_at TEXT NOT NULL,
      expires_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_exp_trash_deleted ON experience_trash(deleted_at DESC);
  `);

  const now = new Date().toISOString();

  // Safe idempotent v1 -> v2 column migrations (zero data loss on existing live DBs)
  const ensureColumn = (table, column, defSql) => {
    const cols = db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name);
    if (!cols.includes(column)) {
      db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${defSql}`);
    }
  };
  ensureColumn('sessions', 'last_injected_tokens', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn('sessions', 'last_turn_tier', "TEXT NOT NULL DEFAULT 'T1'");
  ensureColumn('sessions', 'last_turn_reason', "TEXT DEFAULT ''");
  ensureColumn('sessions', 'last_turn_is_meta', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn('sessions', 'last_turn_is_feedback_only', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn('sessions', 'secondary_domains_json', "TEXT NOT NULL DEFAULT '[]'");
  ensureColumn('sessions', 'last_turn_prompt_hash', "TEXT DEFAULT ''");
  ensureColumn('sessions', 'last_turn_upgraded', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn('episodes', 'input_tokens', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn('episodes', 'cache_read_tokens', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn('episodes', 'output_tokens', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn('episodes', 'total_tokens', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn('episodes', 'iwdb_injected_tokens', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn('episodes', 'model_name', "TEXT DEFAULT ''");
  ensureColumn('episodes', 'hook_latency_ms', 'REAL NOT NULL DEFAULT 0.0');
  ensureColumn('episodes', 'tier', "TEXT NOT NULL DEFAULT 'T3'");
  ensureColumn('episodes', 'secondary_domains_json', "TEXT NOT NULL DEFAULT '[]'");
  ensureColumn('undo_log', 'category', "TEXT NOT NULL DEFAULT 'episode'");
  ensureColumn('undo_log', 'label', "TEXT NOT NULL DEFAULT ''");

  // Safe idempotent v3 -> v4 migration: move any legacy delete_episodes undo blobs into episode_trash!
  const legacyDeletes = db.prepare(`SELECT * FROM undo_log WHERE action_type = 'delete_episodes'`).all();
  if (legacyDeletes.length > 0) {
    const trashDays = Math.max(1, Number(config?.trashRetentionDays ?? 30));
    const insertTrash = db.prepare(`
      INSERT OR IGNORE INTO episode_trash (
        id, episode_json, feedback_events_json, pending_distill_json, stat_delta_json, deleted_at, expires_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?)
    `);
    db.exec('BEGIN IMMEDIATE');
    try {
      for (const row of legacyDeletes) {
        const p = JSON.parse(row.payload_json || '{}');
        const deletedAt = row.created_at || now;
        const expiresAt = new Date((Date.parse(deletedAt) || Date.now()) + trashDays * 86400000).toISOString();
        const eps = Array.isArray(p.deletedEpisodes) ? p.deletedEpisodes : [];
        const fbs = Array.isArray(p.deletedFeedbackEvents) ? p.deletedFeedbackEvents : [];
        const pds = Array.isArray(p.deletedPending) ? p.deletedPending : [];
        for (const ep of eps) {
          const epFbs = fbs.filter((f) => f.episode_id === ep.id);
          const epPds = pds.filter((d) => d.episode_id === ep.id);
          const isFin = Boolean(ep.finalized_at) && ep.q_final !== null;
          const injected = JSON.parse(ep.injected_ids_json || '[]');
          const statDelta = isFin
            ? {
                wasFinalized: true,
                domain: ep.domain || 'coding',
                decrementedSample: Number(ep.c_user || 0) >= 0.45,
                experienceDeltas: injected.map((id) => ({
                  id,
                  exposuresDelta: 1,
                  liftCountDelta: 1,
                  liftSumDelta: Number(ep.advantage || 0),
                })),
              }
            : { wasFinalized: false, experienceDeltas: [] };
          insertTrash.run(
            ep.id,
            JSON.stringify(ep),
            JSON.stringify(epFbs),
            JSON.stringify(epPds),
            JSON.stringify(statDelta),
            deletedAt,
            expiresAt,
          );
        }
        db.prepare(`DELETE FROM undo_log WHERE id = ?`).run(row.id);
      }
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  }

  // Initialize / bump schema version
  db.prepare(`INSERT OR REPLACE INTO meta (key, value, updated_at) VALUES ('schema_version', ?, ?)`).run(
    String(SCHEMA_VERSION),
    now,
  );
  db.prepare(`INSERT OR IGNORE INTO meta (key, value, updated_at) VALUES ('onboarding_shown', '0', ?)`).run(now);

  // Initialize 3 domain weight profiles from verified AHP priors
  const insertWeight = db.prepare(`
    INSERT OR IGNORE INTO weight_profiles (domain, w_user, w_ver, w_eff, w_stab, sample_count, baseline_q, updated_at)
    VALUES (?, ?, ?, ?, ?, 0, 0.72, ?)
  `);
  for (const [domain, spec] of Object.entries(config.ahpPriors)) {
    const w = spec.weights;
    insertWeight.run(domain, w.user, w.ver, w.eff, w.stab, now);
  }

  // Initialize 9 self-evolving starter seeds once (only for profiles with seedOnInit=true)
  const seeded = db.prepare(`SELECT value FROM meta WHERE key = 'seeds_initialized'`).get();
  if (!seeded && seedOnInit) {
    const insertExp = db.prepare(`
      INSERT OR IGNORE INTO experiences (
        id, kind, scope, domain, workspace_hash, tags_json, title, when_condition, rule, verify,
        rationale, evidence, origin, state, severity, alpha, beta, exposures, independent_sessions,
        session_ids_json, lift_sum, lift_count, pinned, private, last_used_at, created_at, updated_at
      ) VALUES (?, ?, ?, ?, '', ?, ?, ?, ?, ?, ?, '内置初始验证种子（遵循 Bandit 优胜劣汰）', 'builtin_seed', 'ACTIVE', ?, 3.0, 1.5, 0, 0, '[]', 0.0, 0, 0, 0, NULL, ?, ?)
    `);
    const insertFts = db.prepare(`
      INSERT INTO experiences_fts (exp_id, domain, tags, search_text) VALUES (?, ?, ?, ?)
    `);
    db.exec('BEGIN IMMEDIATE');
    try {
      for (const seed of STARTER_SEEDS) {
        const res = insertExp.run(
          seed.id,
          seed.kind,
          seed.scope,
          seed.domain,
          JSON.stringify(seed.tags),
          seed.title,
          seed.when_condition,
          seed.rule,
          seed.verify,
          seed.rationale,
          seed.severity,
          now,
          now,
        );
        if (res.changes > 0) {
          insertFts.run(
            seed.id,
            seed.domain,
            seed.tags.join(' '),
            buildBilingualSearchText([seed.title, seed.when_condition, seed.rule, seed.verify, seed.tags.join(' ')]),
          );
        }
      }
      db.prepare(`INSERT OR REPLACE INTO meta (key, value, updated_at) VALUES ('seeds_initialized', '1', ?)`).run(now);
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  }

  return db;
}

export function upsertExperienceFts(db, exp) {
  const tags = Array.isArray(exp.tags) ? exp.tags : JSON.parse(exp.tags_json || '[]');
  db.prepare(`DELETE FROM experiences_fts WHERE exp_id = ?`).run(exp.id);
  db.prepare(`INSERT INTO experiences_fts (exp_id, domain, tags, search_text) VALUES (?, ?, ?, ?)`).run(
    exp.id,
    exp.domain || 'coding',
    tags.join(' '),
    buildBilingualSearchText([exp.title, exp.when_condition, exp.rule, exp.verify, tags.join(' ')]),
  );
}
