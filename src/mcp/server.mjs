import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { IwdbStore, hashWorkspace } from '../db/store.mjs';
import {
  clearProfileExperiences,
  copyExperienceBetweenProfiles,
  createProfileSlot,
  deleteProfileSlot,
  listProfilesWithSummary,
  renameProfileSlot,
  switchActiveProfile,
  updateIwdbSettings,
} from '../db/profiles.mjs';
import { expandHomePath } from '../config.mjs';
import { computePromptSimilarity, validateExperienceCandidate } from '../math/feedback.mjs';
import { retrieveExperienceSlate, runLibraryHygiene } from '../math/bandit.mjs';
import { exportSanitizedPack, parseExperiencePackFull } from '../math/privacy.mjs';
import { buildDashboardAnalytics, exportBenchmarkReport } from '../math/analytics.mjs';
import { settleSingleEpisode, settleStaleSilentEpisodes, upgradeOrSettleEpisode } from '../math/settlement.mjs';
import { buildOnboardingMarkdown } from '../hooks/common.mjs';

const __mcpFilename = fileURLToPath(import.meta.url);
const __mcpDirname = path.dirname(__mcpFilename);
const PLUGIN_ROOT = path.resolve(__mcpDirname, '../..');
export const DASHBOARD_URI = 'ui://iwdb/dashboard.html';
const DASHBOARD_HTML_PATH = path.join(PLUGIN_ROOT, 'assets', 'dashboard.html');

export const TOOLS = [
  {
    name: 'iwdb_dashboard',
    title: 'IWDB',
    description:
      'Open the interactive IWDB Growth & Telemetry Dashboard UI in the side pane (or global sidebar) showing real quality growth curves, task duration, token consumption, cache hit rate, rule Lift leaderboard, and adaptive AHP weights.',
    inputSchema: {
      type: 'object',
      properties: {
        domain: { type: 'string', enum: ['all', 'coding', 'creative', 'product'], default: 'all' },
        rangeDays: { type: 'integer', default: 0, description: '0 for all time, 7 for 7 days, 30 for 30 days' },
      },
    },
    _meta: {
      ui: { resourceUri: DASHBOARD_URI },
      'com.google.antigravity/ui': {
        entrypoints: [
          { type: 'aux_pane', title: 'IWDB', hideFloatingComposer: true },
          { type: 'global', title: 'IWDB' },
        ],
      },
    },
  },
  {
    name: 'iwdb_dashboard_data',
    description:
      'App-only control plane for the IWDB dashboard UI: query data, dismiss onboarding modal, update exportDir, manage Profile Slots, cherry-pick rules across slots, export/preview/import .md packs, and export CSV/JSON benchmarks.',
    inputSchema: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: [
            'query',
            'dismiss_onboarding',
            'reset_onboarding',
            'update_settings',
            'switch_profile',
            'create_profile',
            'rename_profile',
            'delete_profile',
            'copy_rule_to_profile',
            'export_pack',
            'preview_pack',
            'import_pack',
            'export_benchmark',
            'delete_episodes',
            'restore_episodes',
            'purge_trash',
            'delete_experiences',
            'restore_experiences',
            'purge_exp_trash',
            'reset_profile',
            'run_maintenance',
            'undo_scoped',
          ],
          default: 'query',
        },
        domain: { type: 'string', enum: ['all', 'golden', 'coding', 'creative', 'product'], default: 'all' },
        rangeDays: { type: 'integer', default: 0 },
        format: { type: 'string', enum: ['csv', 'json'], default: 'csv' },
        category: { type: 'string', enum: ['all', 'episode', 'experience'], default: 'all' },
        enabled: { type: 'boolean' },
        episodeIds: { type: 'array', items: { type: 'string' } },
        experienceIds: { type: 'array', items: { type: 'string' } },
        reseed: { type: 'boolean' },
        emptyAll: { type: 'boolean' },
        retentionDays: { type: 'integer' },
        maxDetailedEpisodes: { type: 'integer' },
        exportDir: { type: 'string' },
        profileId: { type: 'string' },
        name: { type: 'string' },
        mode: { type: 'string' },
        cloneFromId: { type: 'string' },
        seedOnInit: { type: 'boolean' },
        experienceId: { type: 'string' },
        fromProfileId: { type: 'string' },
        toProfileId: { type: 'string' },
        minState: { type: 'string', enum: ['GOLDEN', 'ACTIVE', 'CANDIDATE'] },
        includeSeeds: { type: 'boolean' },
        includeWeights: { type: 'boolean' },
        content: { type: 'string' },
        path: { type: 'string' },
        targetProfileId: { type: 'string' },
        newSlotName: { type: 'string' },
        replaceTarget: { type: 'boolean' },
        applyWeights: { type: 'boolean' },
        switchToTarget: { type: 'boolean' },
        cwd: { type: 'string' },
      },
    },
    _meta: {
      ui: { visibility: ['app'] },
    },
  },
  {
    name: 'iwdb_record',
    description:
      'Record or merge a structured reusable experience (DO / AVOID / PREFERENCE) after a big task. Automatically runs transient-instruction filtering, anti-truism checks, deduplication, and Markdown sync.',
    inputSchema: {
      type: 'object',
      properties: {
        kind: { type: 'string', enum: ['DO', 'AVOID', 'PREFERENCE'] },
        scope: { type: 'string', enum: ['domain', 'global', 'workspace'], default: 'domain' },
        domain: { type: 'string', enum: ['coding', 'creative', 'product', 'global'], default: 'coding' },
        tags: { type: 'array', items: { type: 'string' } },
        title: { type: 'string' },
        when_condition: { type: 'string', description: 'Concrete WHEN trigger condition' },
        rule: { type: 'string', description: 'Concrete actionable DO/AVOID instruction' },
        verify: { type: 'string', description: 'Fast verification shortcut to confirm compliance' },
        rationale: { type: 'string' },
        evidence: { type: 'string' },
        workspacePath: { type: 'string' },
        conversationId: { type: 'string' },
        episodeId: { type: 'string' },
        draftId: { type: 'string', description: 'Optional existing DRAFT experience ID to polish/replace' },
        refineId: { type: 'string', description: 'Optional existing experience ID to evolve/sharpen in place instead of creating a duplicate' },
        pinned: { type: 'boolean' },
        private: { type: 'boolean' },
      },
      required: ['kind', 'when_condition', 'rule'],
    },
  },
  {
    name: 'iwdb_recall',
    description:
      'Deeply query IWDB experiences by query text, domain, tags, or workspace when tackling a tricky sub-task or debugging a recurring pitfall.',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string' },
        domain: { type: 'string', enum: ['coding', 'creative', 'product', 'global', 'all'], default: 'all' },
        tags: { type: 'array', items: { type: 'string' } },
        workspacePath: { type: 'string' },
        limit: { type: 'integer', default: 6 },
      },
    },
  },
  {
    name: 'iwdb_feedback',
    description: 'Apply explicit positive/negative feedback, pin, or archive to a specific experience ID (with undo snapshot).',
    inputSchema: {
      type: 'object',
      properties: {
        experienceId: { type: 'string' },
        action: { type: 'string', enum: ['upvote', 'downvote', 'pin', 'unpin', 'archive', 'activate'] },
        note: { type: 'string' },
      },
      required: ['experienceId', 'action'],
    },
  },
  {
    name: 'iwdb_stats',
    description:
      'Show IWDB evolution dashboard: First-Pass Rate, Repeat-Friction Rate, 3-domain AHP vs adapted weights, Golden rules leaderboard with Lift & Wilson bounds, quarantined rules, and pending retrospectives.',
    inputSchema: {
      type: 'object',
      properties: {
        domain: { type: 'string', enum: ['all', 'coding', 'creative', 'product'], default: 'all' },
      },
    },
  },
  {
    name: 'iwdb_manage',
    description:
      'Manage IWDB sessions, workspace big-project locks, rule merging/consolidation, or show/reset the first-use onboarding guide.',
    inputSchema: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: [
            'lock_session',
            'unlock_session',
            'lock_workspace',
            'unlock_workspace',
            'merge',
            'list_pending',
            'settle_episodes',
            'show_onboarding',
            'reset_onboarding',
            'delete_episodes',
            'restore_episodes',
            'purge_trash',
            'delete_experiences',
            'restore_experiences',
            'purge_exp_trash',
            'reset_profile',
            'run_maintenance',
          ],
        },
        conversationId: { type: 'string' },
        workspacePath: { type: 'string' },
        domain: { type: 'string', enum: ['coding', 'creative', 'product'] },
        episodeIds: { type: 'array', items: { type: 'string' }, description: 'Episode IDs to trash, restore, or permanently purge' },
        experienceIds: { type: 'array', items: { type: 'string' }, description: 'Experience IDs to trash, restore, or permanently purge' },
        reseed: { type: 'boolean', description: 'For reset_profile: whether to restore starter seeds' },
        emptyAll: { type: 'boolean', description: 'For purge_trash / purge_exp_trash: true to empty entire Recycle Bin' },
        retentionDays: { type: 'integer', description: 'For run_maintenance: override retention days' },
        maxDetailedEpisodes: { type: 'integer', description: 'For run_maintenance: override detailed episode cap' },
        sourceIds: { type: 'array', items: { type: 'string' }, description: 'For merge: experience IDs to archive into merged rule' },
        mergedRule: {
          type: 'object',
          description: 'For merge: replacement compound experience fields (kind, title, domain, tags, when_condition, rule, verify)',
        },
        settleAllSilent: {
          type: 'boolean',
          description: 'For settle_episodes: true to settle all unfinalized non-cancelled episodes via gentle implicit_silent_accept',
        },
        ratings: {
          type: 'array',
          description: 'For settle_episodes: optional per-episode ratings during /iwdb-retro',
          items: {
            type: 'object',
            properties: {
              episodeId: { type: 'string' },
              rating: { type: 'string', enum: ['++', '--', 'good', 'bad', 'silent'] },
              score: { type: 'number', description: 'Optional 0-100 explicit score' },
              note: { type: 'string' },
            },
            required: ['episodeId'],
          },
        },
      },
      required: ['action'],
    },
  },
  {
    name: 'iwdb_undo',
    description: 'Revert the most recent IWDB feedback/deletion event (category="episode"), experience rule change (category="experience"), or overall latest action (category="all").',
    inputSchema: {
      type: 'object',
      properties: {
        category: { type: 'string', enum: ['all', 'episode', 'experience'], default: 'all' },
      },
    },
  },
  {
    name: 'iwdb_pack',
    description:
      'Privacy-safe Experience Pack .md export (defaults to dashboard exportDir / ~/Downloads; optionally embeds 3-domain weights; 5-layer PII/secret scanner; never touches SQLite or workspace rules) and direct .md import (append as CANDIDATE or load into an isolated Preset Slot).',
    inputSchema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['export', 'import'] },
        domain: { type: 'string', enum: ['all', 'golden', 'coding', 'creative', 'product'], default: 'all' },
        minState: { type: 'string', enum: ['GOLDEN', 'ACTIVE', 'CANDIDATE'], default: 'ACTIVE' },
        includeSeeds: { type: 'boolean', default: false },
        includeWeights: { type: 'boolean', default: true },
        mode: { type: 'string', enum: ['append', 'slot'], default: 'append' },
        targetProfileId: { type: 'string' },
        newSlotName: { type: 'string' },
        replaceTarget: { type: 'boolean', default: false },
        applyWeights: { type: 'boolean' },
        switchToTarget: { type: 'boolean', default: true },
        content: { type: 'string', description: 'Optional raw .md pack text for import' },
        path: { type: 'string', description: 'Optional custom output path for export or input .md file path for import' },
        cwd: { type: 'string' },
      },
      required: ['action'],
    },
  },
];

function findNearDuplicate(db, { domain, when_condition = '', rule = '', excludeId = null }) {
  const existing = db
    .prepare(`SELECT * FROM experiences WHERE state != 'ARCHIVED' AND (domain = ? OR scope = 'global')`)
    .all(domain || 'coding');
  const candidateComposite = `${when_condition || ''} ${rule || ''}`.trim();
  let best = null;
  let bestSim = 0;
  for (const row of existing) {
    if (excludeId && row.id === excludeId) continue;
    const ruleSim = computePromptSimilarity(row.rule || '', rule || '');
    const compSim = computePromptSimilarity(`${row.when_condition || ''} ${row.rule || ''}`, candidateComposite);
    const sim = Math.max(ruleSim, compSim);
    if (sim >= 0.45 && sim > bestSim) {
      bestSim = sim;
      best = row;
    }
  }
  return best;
}

function readPackSource({ content, path: filePath }) {
  if (typeof content === 'string' && content.trim().length > 0) {
    return { ok: true, markdown: content };
  }
  const resolved = filePath ? expandHomePath(filePath) : '';
  if (!resolved || !fs.existsSync(resolved)) {
    return { ok: false, error: `未找到经验包文件: ${filePath || '(空路径)'}` };
  }
  return { ok: true, markdown: fs.readFileSync(resolved, 'utf8') };
}

function executePackImport(overrideDataDir, args = {}) {
  const src = readPackSource(args);
  if (!src.ok) return src;

  const parsed = parseExperiencePackFull(src.markdown);
  if (parsed.items.length === 0 && !parsed.weights) {
    return { ok: false, error: '未在文件中解析到任何有效的 IWDB 经验条目或领域权重，请确认导入的是 IWDB 导出的 .md 经验包。' };
  }
  const mode = args.mode === 'slot' ? 'slot' : 'append';
  const applyWeights = args.applyWeights !== undefined ? Boolean(args.applyWeights) : mode === 'slot';

  let targetProfileId = args.targetProfileId || null;
  let createdSlot = null;

  if (mode === 'slot') {
    if (!targetProfileId || targetProfileId === '__new__') {
      const created = createProfileSlot(overrideDataDir, {
        name: args.newSlotName || '导入测试方案',
        mode: 'active',
        seedOnInit: false,
      });
      if (!created.ok) return created;
      targetProfileId = created.profile.id;
      createdSlot = created.profile;
    } else if (args.replaceTarget && targetProfileId !== 'default') {
      clearProfileExperiences(overrideDataDir, targetProfileId);
    }
  }

  const targetStore = new IwdbStore(overrideDataDir, targetProfileId);
  try {
    const imported = [];
    const skipped = [];
    const targetState = mode === 'slot' ? 'ACTIVE' : 'CANDIDATE';
    const initAlpha = mode === 'slot' ? 2.8 : 2.2;
    const initBeta = mode === 'slot' ? 1.8 : 2.0;

    for (const item of parsed.items) {
      const check = validateExperienceCandidate(item);
      if (!check.valid) {
        skipped.push({ title: item.title, reason: check.reason });
        continue;
      }
      const dup = findNearDuplicate(targetStore.db, { domain: item.domain, rule: item.rule });
      if (dup) {
        skipped.push({ title: item.title, reason: `与已有规则 ${dup.id} 重复` });
        continue;
      }
      const saved = targetStore.upsertExperience(
        {
          ...item,
          state: targetState,
          origin: 'imported_pack',
          alpha: initAlpha,
          beta: initBeta,
        },
        { syncMd: false },
      );
      imported.push({ id: saved.id, title: saved.title, domain: saved.domain, state: saved.state });
    }

    const appliedWeightDomains = [];
    if (applyWeights && parsed.weights) {
      for (const [dom, w] of Object.entries(parsed.weights)) {
        targetStore.updateWeightProfile(dom, {
          w_user: w.user,
          w_ver: w.ver,
          w_eff: w.eff,
          w_stab: w.stab,
        });
        appliedWeightDomains.push(dom);
      }
    }

    if (imported.length > 0) targetStore.syncToMarkdown();

    const finalProfileId = targetStore.profile.id;
    if (mode === 'slot' && args.switchToTarget !== false) {
      switchActiveProfile(overrideDataDir, finalProfileId);
    }

    return {
      ok: true,
      action: 'import',
      mode,
      targetProfileId: finalProfileId,
      createdSlot,
      importedCount: imported.length,
      skippedCount: skipped.length,
      appliedWeights: appliedWeightDomains,
      imported,
      skipped,
      note:
        mode === 'slot'
          ? `已导入至独立方案槽 [${finalProfileId}]（${targetState} 立即生效${appliedWeightDomains.length ? `，并应用了 ${appliedWeightDomains.join('/')} 领域权重` : ''}），完全未影响主力槽。`
          : '已增量追加至当前槽位（CANDIDATE 试炼态，自动去重，未覆盖原有规则与权重）。',
    };
  } finally {
    targetStore.close();
  }
}

export function dispatchTool(name, args = {}, overrideDataDir = undefined) {
  // Handle cross-profile dashboard control actions before opening single profile store
  if (name === 'iwdb_dashboard_data') {
    const act = args.action || 'query';
    const wrap = (payload) => ({
      ok: payload?.ok !== false,
      __structuredAppResult: true,
      structuredContent: payload,
      summaryText: JSON.stringify(payload, null, 2),
    });

    if (act === 'dismiss_onboarding') {
      return wrap(updateIwdbSettings(overrideDataDir, { dashboardOnboardingSeen: true }));
    }
    if (act === 'reset_onboarding') {
      return wrap(updateIwdbSettings(overrideDataDir, { dashboardOnboardingSeen: false }));
    }
    if (act === 'update_settings') {
      return wrap(updateIwdbSettings(overrideDataDir, { exportDir: args.exportDir, enabled: args.enabled }));
    }
    if (act === 'switch_profile') {
      return wrap(switchActiveProfile(overrideDataDir, args.profileId));
    }
    if (act === 'create_profile') {
      const created = createProfileSlot(overrideDataDir, {
        name: args.name,
        mode: args.mode || 'active',
        cloneFromId: args.cloneFromId || null,
        seedOnInit: Boolean(args.seedOnInit),
      });
      if (created.ok && args.switchToTarget !== false) {
        switchActiveProfile(overrideDataDir, created.profile.id);
      }
      return wrap(created);
    }
    if (act === 'rename_profile') {
      return wrap(renameProfileSlot(overrideDataDir, args.profileId, args.name));
    }
    if (act === 'delete_profile') {
      return wrap(deleteProfileSlot(overrideDataDir, args.profileId));
    }
    if (act === 'copy_rule_to_profile') {
      return wrap(
        copyExperienceBetweenProfiles(overrideDataDir, {
          experienceId: args.experienceId,
          fromProfileId: args.fromProfileId,
          toProfileId: args.toProfileId || 'default',
        }),
      );
    }
    if (act === 'preview_pack') {
      const src = readPackSource(args);
      if (!src.ok) return wrap(src);
      const parsed = parseExperiencePackFull(src.markdown);
      const domains = Array.from(new Set(parsed.items.map((i) => i.domain)));
      return wrap({
        ok: true,
        format: parsed.format,
        ruleCount: parsed.items.length,
        hasWeights: Boolean(parsed.weights),
        weights: parsed.weights,
        domains,
        previewItems: parsed.items.slice(0, 8).map((i) => ({ kind: i.kind, domain: i.domain, title: i.title })),
      });
    }
    if (act === 'import_pack') {
      return wrap(executePackImport(overrideDataDir, args));
    }
  }

  if (name === 'iwdb_pack' && args.action === 'import') {
    return executePackImport(overrideDataDir, args);
  }

  const store = new IwdbStore(overrideDataDir);
  try {
    store.syncFromMarkdown();

    if (name === 'iwdb_dashboard') {
      const data = buildDashboardAnalytics(store, {
        domain: args.domain || 'all',
        rangeDays: Number(args.rangeDays || 0),
      });
      return {
        ok: true,
        __structuredAppResult: true,
        structuredContent: data,
        summaryText: JSON.stringify(
          {
            ok: true,
            openedDashboard: true,
            activeProfile: data.activeProfile,
            summary: data.summary,
            growth: data.growth,
            domainProfiles: data.domainProfiles,
          },
          null,
          2,
        ),
      };
    }

    if (name === 'iwdb_dashboard_data') {
      if (args.action === 'export_pack') {
        const res = exportSanitizedPack(store.db, {
          domain: args.domain || 'all',
          minState: args.minState || 'ACTIVE',
          includeSeeds: Boolean(args.includeSeeds),
          includeWeights: args.includeWeights !== false,
          outputPath: args.path || null,
          cwd: args.cwd || process.cwd(),
          config: store.config,
        });
        return { ok: true, __structuredAppResult: true, structuredContent: { ok: true, ...res }, summaryText: JSON.stringify(res, null, 2) };
      }
      if (args.action === 'export_benchmark') {
        const res = exportBenchmarkReport(store, {
          format: args.format || 'csv',
          domain: args.domain || 'all',
          rangeDays: Number(args.rangeDays || 0),
          cwd: args.cwd || process.cwd(),
        });
        return { ok: true, __structuredAppResult: true, structuredContent: res, summaryText: JSON.stringify(res, null, 2) };
      }
      if (args.action === 'delete_episodes') {
        const res = store.deleteEpisodes(args.episodeIds || []);
        return { ok: res.ok !== false, __structuredAppResult: true, structuredContent: res, summaryText: JSON.stringify(res, null, 2) };
      }
      if (args.action === 'restore_episodes') {
        const res = store.restoreTrashedEpisodes(args.episodeIds || []);
        return { ok: res.ok !== false, __structuredAppResult: true, structuredContent: res, summaryText: JSON.stringify(res, null, 2) };
      }
      if (args.action === 'purge_trash') {
        const res = store.purgeTrashedEpisodes(args.episodeIds || [], { emptyAll: Boolean(args.emptyAll) });
        return { ok: res.ok !== false, __structuredAppResult: true, structuredContent: res, summaryText: JSON.stringify(res, null, 2) };
      }
      if (args.action === 'delete_experiences') {
        const res = store.deleteExperiences(args.experienceIds || []);
        return { ok: res.ok !== false, __structuredAppResult: true, structuredContent: res, summaryText: JSON.stringify(res, null, 2) };
      }
      if (args.action === 'restore_experiences') {
        const res = store.restoreTrashedExperiences(args.experienceIds || []);
        return { ok: res.ok !== false, __structuredAppResult: true, structuredContent: res, summaryText: JSON.stringify(res, null, 2) };
      }
      if (args.action === 'purge_exp_trash') {
        const res = store.purgeTrashedExperiences(args.experienceIds || [], { emptyAll: Boolean(args.emptyAll) });
        return { ok: res.ok !== false, __structuredAppResult: true, structuredContent: res, summaryText: JSON.stringify(res, null, 2) };
      }
      if (args.action === 'reset_profile') {
        const res = store.resetToInitialState({ reseed: args.reseed ?? null, conversationId: args.conversationId || null });
        return { ok: res.ok !== false, __structuredAppResult: true, structuredContent: res, summaryText: JSON.stringify(res, null, 2) };
      }
      if (args.action === 'run_maintenance') {
        const res = store.runRetentionMaintenance({
          force: true,
          retentionDays: args.retentionDays,
          maxDetailedEpisodes: args.maxDetailedEpisodes,
        });
        return { ok: true, __structuredAppResult: true, structuredContent: res, summaryText: JSON.stringify(res, null, 2) };
      }
      if (args.action === 'undo_scoped') {
        const res = { ok: true, ...store.popAndApplyUndo(args.category || 'all') };
        return { ok: true, __structuredAppResult: true, structuredContent: res, summaryText: JSON.stringify(res, null, 2) };
      }
      // Settle any stale (>=30m idle) unfinalized episodes via gentle Silent Accept before building analytics
      settleStaleSilentEpisodes(store, { activeConversationId: null, otherConvMinAgeMin: 30, sameConvMinAgeMin: 30 });
      const data = buildDashboardAnalytics(store, {
        domain: args.domain || 'all',
        rangeDays: Number(args.rangeDays || 0),
      });
      return { ok: true, __structuredAppResult: true, structuredContent: data, summaryText: JSON.stringify(data.summary, null, 2) };
    }

    if (name === 'iwdb_record') {
      const check = validateExperienceCandidate(args);
      if (!check.valid) {
        return { ok: false, rejected: true, reason: check.reason };
      }

      // Normalize cross-domain personal Taste DNA (PREFERENCE with global scope/domain)
      const isGlobalPref = args.kind === 'PREFERENCE' && (args.scope === 'global' || args.domain === 'global');
      const normScope = isGlobalPref ? 'global' : args.scope || 'domain';
      const normDomain = isGlobalPref ? 'global' : args.domain || 'coding';
      const wsHash = normScope === 'workspace' ? hashWorkspace(args.workspacePath || '') : '';
      const targetEditId = args.refineId || args.draftId || null;
      const dup = !targetEditId
        ? findNearDuplicate(store.db, { domain: normDomain, when_condition: args.when_condition, rule: args.rule })
        : null;

      let saved;
      let mode = 'created';

      if (targetEditId) {
        const prevRow = store.db.prepare(`SELECT * FROM experiences WHERE id = ?`).get(targetEditId);
        const mergedTags = Array.from(new Set([...(prevRow ? JSON.parse(prevRow.tags_json || '[]') : []), ...(args.tags || [])]));
        saved = store.upsertExperience({
          id: targetEditId,
          kind: args.kind || prevRow?.kind || 'DO',
          scope: normScope,
          domain: normDomain,
          workspace_hash: wsHash,
          tags: mergedTags,
          title: args.title || prevRow?.title || args.rule.slice(0, 38),
          when_condition: args.when_condition,
          rule: args.rule,
          verify: args.verify || prevRow?.verify || '',
          rationale: args.rationale || prevRow?.rationale || '',
          evidence: args.evidence
            ? `${prevRow?.evidence ? prevRow.evidence + ' ; ' : ''}${args.evidence}`.slice(-260)
            : prevRow?.evidence || '',
          alpha: prevRow ? Number((Number(prevRow.alpha) + 0.35).toFixed(4)) : undefined,
          pinned: args.pinned,
          private: args.private,
        });
        mode = args.refineId ? 'evolved_existing' : 'polished_draft';
      } else if (dup) {
        const mergedTags = Array.from(new Set([...JSON.parse(dup.tags_json || '[]'), ...(args.tags || [])]));
        saved = store.upsertExperience({
          id: dup.id,
          kind: args.kind || dup.kind,
          scope: dup.scope,
          domain: dup.domain,
          tags: mergedTags,
          when_condition: args.when_condition.length > (dup.when_condition || '').length ? args.when_condition : dup.when_condition,
          rule: args.rule.length > dup.rule.length ? args.rule : dup.rule,
          verify: args.verify && args.verify.length >= (dup.verify || '').length ? args.verify : dup.verify,
          rationale: args.rationale || dup.rationale,
          evidence: args.evidence ? `${dup.evidence ? dup.evidence + ' ; ' : ''}${args.evidence}`.slice(-260) : dup.evidence,
          alpha: Number((Number(dup.alpha) + 0.35).toFixed(4)),
        });
        mode = 'evolved_existing';
      } else {
        saved = store.upsertExperience({
          kind: args.kind,
          scope: normScope,
          domain: normDomain,
          workspace_hash: wsHash,
          tags: args.tags || [],
          title: args.title || args.rule.slice(0, 38),
          when_condition: args.when_condition,
          rule: args.rule,
          verify: args.verify || '',
          rationale: args.rationale || '',
          evidence: args.evidence || '',
          origin: 'distilled',
          state: args.pinned ? 'ACTIVE' : 'CANDIDATE',
          alpha: 2.3,
          beta: 2.0,
          session_id: args.conversationId || '',
          pinned: Boolean(args.pinned),
          private: Boolean(args.private || normScope === 'workspace'),
        });
        store.pushUndo(
          'record_experience',
          { createdExperienceId: saved.id },
          { category: 'experience', label: `撤销新增规则「${saved.title.slice(0, 18)}」` },
        );
      }

      // Enforce domain active pool cap & global PREFERENCE cap automatically
      runLibraryHygiene(store.db, { domain: normDomain, config: store.config });
      store.syncToMarkdown();

      if (args.conversationId || args.episodeId) {
        store.markPendingDistilled(args.conversationId, args.episodeId);
      }

      return {
        ok: true,
        mode,
        id: saved.id,
        state: saved.state,
        domain: saved.domain,
        title: saved.title,
        markdownDir: store.paths.experiencesDir,
      };
    }

    if (name === 'iwdb_recall') {
      const domain = args.domain || 'all';
      const limit = Math.min(15, Math.max(1, Number(args.limit || 6)));
      const recallConfig = {
        ...store.config,
        maxBaseRules: limit,
        maxSessionTotalRules: limit,
        baseTokenBudget: 1500,
        minRelevanceScore: 0.05,
      };
      const wsHash = hashWorkspace(args.workspacePath || '');
      const { selected } = retrieveExperienceSlate(store.db, {
        domain,
        subTags: args.tags || [],
        workspaceHash: wsHash,
        queryText: args.query || '',
        alreadyInjectedIds: [],
        mode: 'base',
        config: recallConfig,
      });

      return {
        ok: true,
        count: selected.length,
        experiences: selected.map((s) => ({
          id: s.id,
          kind: s.kind,
          domain: s.domain,
          state: s.state,
          winRate: Number((s.alpha / (s.alpha + s.beta)).toFixed(3)),
          lift: s.lift_count > 0 ? Number((s.lift_sum / s.lift_count).toFixed(3)) : null,
          when: s.when_condition,
          rule: s.rule,
          verify: s.verify,
          tags: JSON.parse(s.tags_json || '[]'),
        })),
      };
    }

    if (name === 'iwdb_feedback') {
      const exp = store.db.prepare(`SELECT * FROM experiences WHERE id = ?`).get(args.experienceId);
      if (!exp) return { ok: false, error: `Experience not found: ${args.experienceId}` };

      const snap = {
        id: exp.id,
        state: exp.state,
        alpha: exp.alpha,
        beta: exp.beta,
        exposures: exp.exposures,
        independent_sessions: exp.independent_sessions,
        session_ids_json: exp.session_ids_json,
        lift_sum: exp.lift_sum,
        lift_count: exp.lift_count,
        pinned: exp.pinned,
      };

      const now = new Date().toISOString();
      let alpha = exp.alpha;
      let beta = exp.beta;
      let state = exp.state;
      let pinned = exp.pinned;

      if (args.action === 'upvote') {
        alpha += store.config.etaExplicit;
        if (state === 'CANDIDATE') state = 'ACTIVE';
      } else if (args.action === 'downvote') {
        beta += store.config.etaExplicit;
        if (!pinned && beta / (alpha + beta) > 0.65 && exp.exposures >= 2) state = 'ARCHIVED';
      } else if (args.action === 'pin') {
        pinned = 1;
        state = 'GOLDEN';
      } else if (args.action === 'unpin') {
        pinned = 0;
        if (state === 'GOLDEN') state = 'ACTIVE';
      } else if (args.action === 'archive') {
        state = 'ARCHIVED';
        pinned = 0;
      } else if (args.action === 'activate') {
        state = 'ACTIVE';
      }

      store.db
        .prepare(`UPDATE experiences SET alpha = ?, beta = ?, state = ?, pinned = ?, updated_at = ? WHERE id = ?`)
        .run(Number(alpha.toFixed(4)), Number(beta.toFixed(4)), state, pinned, now, exp.id);

      const actLabels = { upvote: '加权', downvote: '降权', pin: '置顶', unpin: '取消置顶', archive: '归档淘汰', activate: '恢复启用' };
      store.pushUndo(
        'explicit_experience_feedback',
        { experienceSnapshots: [snap] },
        { category: 'experience', label: `撤销对「${exp.title.slice(0, 16)}」的${actLabels[args.action] || args.action}` },
      );
      store.syncToMarkdown();

      return {
        ok: true,
        id: exp.id,
        action: args.action,
        state,
        pinned: Boolean(pinned),
        winRate: Number((alpha / (alpha + beta)).toFixed(3)),
      };
    }

    if (name === 'iwdb_stats') {
      const data = buildDashboardAnalytics(store, {
        domain: args.domain || 'all',
        rangeDays: Number(args.rangeDays || 0),
      });
      return {
        ok: true,
        summary: {
          totalBigTaskEpisodes: data.summary.totalEpisodes,
          firstPassRate: data.summary.firstPassPct !== null ? Number((data.summary.firstPassPct / 100).toFixed(3)) : null,
          repeatFrictionRate: data.summary.repeatFrictionPct !== null ? Number((data.summary.repeatFrictionPct / 100).toFixed(3)) : null,
          averageQuality: data.summary.avgQuality !== null ? Number((data.summary.avgQuality / 100).toFixed(3)) : null,
          avgDurationSec: data.summary.avgDurationSec,
          avgTotalTokens: data.summary.avgTotalTokens,
          avgCachePct: data.summary.avgCachePct,
          avgIwdbTokens: data.summary.avgIwdbTokens,
          iwdbOverheadPct: data.summary.iwdbOverheadPct,
          avgHookLatencyMs: data.summary.avgHookLatencyMs,
          experienceCounts: data.summary.stateCounts,
          pendingRetrospectives: data.summary.pendingRetrospectives,
        },
        growth: data.growth,
        weightProfiles: data.domainProfiles.map((p) => ({
          domain: p.domain,
          weights: p.currentWeights,
          baselineQ: Number((p.baselineQ / 100).toFixed(3)),
          labeledSamples: p.labeledSamples,
          adaptiveActive: p.adaptiveActive,
        })),
        topRules: data.experiences.filter((e) => e.state === 'GOLDEN' || e.state === 'ACTIVE').slice(0, 12),
        quarantined: data.experiences.filter((e) => e.state === 'ARCHIVED').slice(0, 8),
        paths: data.paths,
      };
    }

    if (name === 'iwdb_manage') {
      if (args.action === 'lock_session') {
        const cid = args.conversationId || 'default-session';
        store.getOrCreateSession(cid, args.workspacePath || '');
        const updated = store.updateSession(cid, {
          isBigTask: true,
          lockedReason: 'manual_on',
          domain: args.domain || undefined,
        });
        return { ok: true, action: 'lock_session', session: updated };
      }
      if (args.action === 'unlock_session') {
        const cid = args.conversationId || 'default-session';
        store.getOrCreateSession(cid, args.workspacePath || '');
        const updated = store.updateSession(cid, { isBigTask: false, lockedReason: 'manual_off' });
        return { ok: true, action: 'unlock_session', session: updated };
      }
      if (args.action === 'lock_workspace') {
        if (!args.workspacePath) return { ok: false, error: 'workspacePath is required' };
        const flag = store.setWorkspaceFlag(args.workspacePath, true, args.domain || null);
        return { ok: true, action: 'lock_workspace', flag };
      }
      if (args.action === 'unlock_workspace') {
        if (!args.workspacePath) return { ok: false, error: 'workspacePath is required' };
        const flag = store.setWorkspaceFlag(args.workspacePath, false, null);
        return { ok: true, action: 'unlock_workspace', flag };
      }
      if (args.action === 'list_pending') {
        const convFilter = args.conversationId ? String(args.conversationId).trim() : '';
        const rows = convFilter
          ? store.db
              .prepare(
                `SELECT * FROM pending_distill WHERE status IN ('pending', 'deferred') ORDER BY (conversation_id = ?) DESC, created_at DESC LIMIT 20`,
              )
              .all(convFilter)
          : store.db
              .prepare(`SELECT * FROM pending_distill WHERE status IN ('pending', 'deferred') ORDER BY created_at DESC LIMIT 20`)
              .all();

        const unfinalizedEpisodes = (
          convFilter
            ? store.db
                .prepare(`
                  SELECT id, conversation_id, domain, secondary_domains_json, q_provisional,
                         tool_count, error_count, duration_sec, created_at, user_prompt
                  FROM episodes
                  WHERE finalized_at IS NULL AND cancel_status = 'NONE' AND conversation_id = ?
                  ORDER BY created_at DESC LIMIT 20
                `)
                .all(convFilter)
            : store.db
                .prepare(`
                  SELECT id, conversation_id, domain, secondary_domains_json, q_provisional,
                         tool_count, error_count, duration_sec, created_at, user_prompt
                  FROM episodes
                  WHERE finalized_at IS NULL AND cancel_status = 'NONE'
                  ORDER BY created_at DESC LIMIT 20
                `)
                .all()
        ).map((e) => ({
          id: e.id,
          conversationId: e.conversation_id,
          domain: e.domain,
          secondaryDomains: JSON.parse(e.secondary_domains_json || '[]'),
          provisionalScore: Math.round(Number(e.q_provisional || 0) * 100),
          toolCount: e.tool_count,
          errorCount: e.error_count,
          durationSec: e.duration_sec,
          createdAt: e.created_at,
          promptPreview: String(e.user_prompt || '').replace(/\s+/g, ' ').slice(0, 90),
        }));

        // Also surface episodes that were auto-settled by weak/silent feedback (c_user < 0.45)
        // so /iwdb-retro can upgrade them with real user ratings and count them into AHP calibration!
        const weakRows = convFilter
          ? store.db
              .prepare(`
                SELECT e.id, e.conversation_id, e.domain, e.secondary_domains_json, e.q_provisional, e.q_final,
                       e.c_user, e.tool_count, e.error_count, e.duration_sec, e.created_at, e.user_prompt,
                       (SELECT f.source FROM feedback_events f WHERE f.episode_id = e.id AND f.undone = 0 ORDER BY f.created_at DESC, f.rowid DESC LIMIT 1) AS fb_source
                FROM episodes e
                WHERE e.finalized_at IS NOT NULL AND e.cancel_status = 'NONE' AND e.c_user < 0.45 AND e.conversation_id = ?
                ORDER BY e.created_at DESC LIMIT 20
              `)
              .all(convFilter)
          : store.db
              .prepare(`
                SELECT e.id, e.conversation_id, e.domain, e.secondary_domains_json, e.q_provisional, e.q_final,
                       e.c_user, e.tool_count, e.error_count, e.duration_sec, e.created_at, e.user_prompt,
                       (SELECT f.source FROM feedback_events f WHERE f.episode_id = e.id AND f.undone = 0 ORDER BY f.created_at DESC, f.rowid DESC LIMIT 1) AS fb_source
                FROM episodes e
                WHERE e.finalized_at IS NOT NULL AND e.cancel_status = 'NONE' AND e.c_user < 0.45
                ORDER BY e.created_at DESC LIMIT 20
              `)
              .all();

        const weaklyRatedEpisodes = weakRows.map((e) => ({
          id: e.id,
          conversationId: e.conversation_id,
          domain: e.domain,
          secondaryDomains: JSON.parse(e.secondary_domains_json || '[]'),
          currentScore: Math.round(Number(e.q_final ?? e.q_provisional ?? 0) * 100),
          currentFeedbackSource: e.fb_source || 'implicit_silent_accept',
          canUpgradeForAhp: true,
          toolCount: e.tool_count,
          errorCount: e.error_count,
          durationSec: e.duration_sec,
          createdAt: e.created_at,
          promptPreview: String(e.user_prompt || '').replace(/\s+/g, ' ').slice(0, 90),
        }));

        return {
          ok: true,
          conversationFilter: convFilter || null,
          count: rows.length,
          pending: rows,
          unfinalizedCount: unfinalizedEpisodes.length,
          unfinalizedEpisodes,
          weaklyRatedCount: weaklyRatedEpisodes.length,
          weaklyRatedEpisodes,
        };
      }
      if (args.action === 'settle_episodes') {
        const settled = [];
        let upgradedCount = 0;
        const ratingList = Array.isArray(args.ratings) ? args.ratings : [];
        if (ratingList.length > 0) {
          for (const item of ratingList) {
            if (!item?.episodeId) continue;
            // Supports BOTH unfinalized episodes AND weakly/silently settled episodes (c_user < 0.45 -> AHP upgrade!)
            const ep = store.db
              .prepare(`SELECT * FROM episodes WHERE id = ? AND cancel_status = 'NONE' AND (finalized_at IS NULL OR c_user < 0.45)`)
              .get(item.episodeId);
            if (!ep) continue;
            let source = 'implicit_silent_accept';
            let score = 0.80;
            let confidence = 0.35;
            let polarity = 0.5;
            let isExplicit = false;
            if (typeof item.score === 'number' && !Number.isNaN(item.score)) {
              const norm = item.score <= 10 ? item.score / 10 : item.score / 100;
              score = Math.max(0.05, Math.min(0.98, norm));
              source = 'retro_score';
              confidence = 0.82;
              polarity = score >= 0.7 ? 1 : score <= 0.45 ? -1 : -0.3;
              isExplicit = true;
            } else if (item.rating === '++' || item.rating === 'good') {
              source = 'retro_++';
              score = 0.95;
              confidence = 0.95;
              polarity = 1;
              isExplicit = true;
            } else if (item.rating === '--' || item.rating === 'bad') {
              source = 'retro_--';
              score = 0.08;
              confidence = 0.95;
              polarity = -1;
              isExplicit = true;
            }
            const res = upgradeOrSettleEpisode(store, ep, {
              source,
              score,
              confidence,
              polarity,
              rawText: item.note || `[复盘补评: ${item.rating || item.score || 'silent'}]`,
              isExplicit,
              syncMd: false,
            });
            if (res && !res.skipped) {
              settled.push(res);
              if (res.upgradedFromWeak) upgradedCount++;
            }
          }
        }
        if (args.settleAllSilent || (ratingList.length === 0 && !args.ratings)) {
          const remaining = store.db
            .prepare(`SELECT * FROM episodes WHERE finalized_at IS NULL AND cancel_status = 'NONE' ORDER BY created_at ASC LIMIT 50`)
            .all();
          for (const ep of remaining) {
            const res = settleSingleEpisode(store, ep, {
              source: 'implicit_silent_accept',
              score: 0.80,
              confidence: 0.35,
              polarity: 0.5,
              rawText: '[复盘默认认可结算：交付后无返工异议]',
              isExplicit: false,
              syncMd: false,
            });
            if (res) settled.push(res);
          }
        }
        if (settled.length > 0) store.syncToMarkdown();
        return { ok: true, action: 'settle_episodes', settledCount: settled.length, upgradedForAhpCount: upgradedCount, settled };
      }
      if (args.action === 'merge') {
        const sourceIds = args.sourceIds || [];
        const mr = args.mergedRule || {};
        const check = validateExperienceCandidate(mr);
        if (!check.valid) return { ok: false, error: check.reason };
        const now = new Date().toISOString();
        let sumAlpha = 2.0;
        let sumBeta = 2.0;
        const sessions = new Set();
        const snapshots = [];
        let saved;
        store.db.exec('BEGIN IMMEDIATE');
        try {
          for (const sid of sourceIds) {
            const row = store.db.prepare(`SELECT * FROM experiences WHERE id = ?`).get(sid);
            if (!row) continue;
            snapshots.push({
              id: row.id,
              state: row.state,
              alpha: row.alpha,
              beta: row.beta,
              exposures: row.exposures,
              independent_sessions: row.independent_sessions,
              session_ids_json: row.session_ids_json,
              lift_sum: row.lift_sum,
              lift_count: row.lift_count,
              pinned: row.pinned,
            });
            sumAlpha += Math.max(0, row.alpha - 2.0);
            sumBeta += Math.max(0, row.beta - 2.0);
            for (const s of JSON.parse(row.session_ids_json || '[]')) sessions.add(s);
            store.db.prepare(`UPDATE experiences SET state = 'ARCHIVED', updated_at = ? WHERE id = ?`).run(now, sid);
          }
          saved = store.upsertExperience(
            {
              kind: mr.kind || 'DO',
              scope: mr.scope || 'domain',
              domain: mr.domain || 'coding',
              tags: mr.tags || [],
              title: mr.title || mr.rule.slice(0, 38),
              when_condition: mr.when_condition,
              rule: mr.rule,
              verify: mr.verify || '',
              rationale: mr.rationale || `合并自 ${sourceIds.join(', ')}`,
              origin: 'consolidated',
              state: sessions.size >= 2 ? 'ACTIVE' : 'CANDIDATE',
              alpha: Number(sumAlpha.toFixed(4)),
              beta: Number(sumBeta.toFixed(4)),
              independent_sessions: sessions.size,
              session_ids: Array.from(sessions),
            },
            { syncMd: false },
          );
          store.pushUndo(
            'merge_experiences',
            { createdExperienceId: saved.id, experienceSnapshots: snapshots },
            { category: 'experience', label: `撤销规则合并「${saved.title.slice(0, 16)}」` },
          );
          store.db.exec('COMMIT');
        } catch (err) {
          store.db.exec('ROLLBACK');
          throw err;
        }
        store.syncToMarkdown();
        return { ok: true, mergedInto: saved.id, archivedSources: sourceIds };
      }
      if (args.action === 'show_onboarding') {
        return { ok: true, markdown: buildOnboardingMarkdown() };
      }
      if (args.action === 'reset_onboarding') {
        store.setMeta('onboarding_shown', '0');
        updateIwdbSettings(overrideDataDir, { dashboardOnboardingSeen: false });
        return { ok: true, message: '将在下次打开 IWDB 面板时重新弹出首次引导小卡片。' };
      }
      if (args.action === 'delete_episodes') {
        return store.deleteEpisodes(args.episodeIds || []);
      }
      if (args.action === 'restore_episodes') {
        return store.restoreTrashedEpisodes(args.episodeIds || []);
      }
      if (args.action === 'purge_trash') {
        return store.purgeTrashedEpisodes(args.episodeIds || [], { emptyAll: Boolean(args.emptyAll) });
      }
      if (args.action === 'delete_experiences') {
        return store.deleteExperiences(args.experienceIds || []);
      }
      if (args.action === 'restore_experiences') {
        return store.restoreTrashedExperiences(args.experienceIds || []);
      }
      if (args.action === 'purge_exp_trash') {
        return store.purgeTrashedExperiences(args.experienceIds || [], { emptyAll: Boolean(args.emptyAll) });
      }
      if (args.action === 'reset_profile') {
        return store.resetToInitialState({ reseed: args.reseed ?? null, conversationId: args.conversationId || null });
      }
      if (args.action === 'run_maintenance') {
        return store.runRetentionMaintenance({
          force: true,
          retentionDays: args.retentionDays,
          maxDetailedEpisodes: args.maxDetailedEpisodes,
        });
      }
      return { ok: false, error: `Unknown manage action: ${args.action}` };
    }

    if (name === 'iwdb_undo') {
      return { ok: true, ...store.popAndApplyUndo(args.category || 'all') };
    }

    if (name === 'iwdb_pack') {
      if (args.action === 'export') {
        const res = exportSanitizedPack(store.db, {
          domain: args.domain || 'all',
          minState: args.minState || 'ACTIVE',
          includeSeeds: Boolean(args.includeSeeds),
          includeWeights: args.includeWeights !== false,
          outputPath: args.path || null,
          cwd: args.cwd || process.cwd(),
          config: store.config,
        });
        return { ok: true, action: 'export', ...res };
      }
      return { ok: false, error: `Unknown pack action: ${args.action}` };
    }

    return { ok: false, error: `Unknown tool: ${name}` };
  } finally {
    store.close();
  }
}

// Minimal zero-dependency MCP JSON-RPC 2.0 Stdio transport (byte-accurate Buffer framing for Content-Length & NDJSON).
function startStdioServer() {
  let buffer = Buffer.alloc(0);

  const send = (msg) => {
    process.stdout.write(JSON.stringify(msg) + '\n');
  };

  const handleRequest = (req) => {
    const id = req.id;
    const method = req.method;

    if (method === 'initialize') {
      send({
        jsonrpc: '2.0',
        id,
        result: {
          protocolVersion: req.params?.protocolVersion || '2025-03-26',
          capabilities: { tools: {}, resources: {} },
          serverInfo: { name: 'iwdb-engine', version: '0.4.1' },
        },
      });
      return;
    }

    if (method === 'notifications/initialized' || method === 'notifications/cancelled') {
      return;
    }

    if (method === 'ping') {
      send({ jsonrpc: '2.0', id, result: {} });
      return;
    }

    if (method === 'resources/list') {
      send({
        jsonrpc: '2.0',
        id,
        result: {
          resources: [
            {
              uri: DASHBOARD_URI,
              name: 'IWDB',
              description: 'Interactive IWDB growth, duration, token consumption, and Bandit evolution dashboard',
              mimeType: 'text/html;profile=mcp-app',
              _meta: { ui: { prefersBorder: false } },
            },
          ],
        },
      });
      return;
    }

    if (method === 'resources/read') {
      const uri = req.params?.uri;
      if (uri === DASHBOARD_URI) {
        const htmlFile = process.env.IWDB_DASHBOARD_HTML || DASHBOARD_HTML_PATH;
        const html = fs.existsSync(htmlFile)
          ? fs.readFileSync(htmlFile, 'utf8')
          : '<!DOCTYPE html><html><body><p>IWDB dashboard.html not built yet. Run npm run build:ui.</p></body></html>';
        send({
          jsonrpc: '2.0',
          id,
          result: {
            contents: [
              {
                uri: DASHBOARD_URI,
                mimeType: 'text/html;profile=mcp-app',
                text: html,
                _meta: { ui: { prefersBorder: false } },
              },
            ],
          },
        });
      } else {
        send({
          jsonrpc: '2.0',
          id,
          error: { code: -32602, message: `Unknown resource URI: ${uri}` },
        });
      }
      return;
    }

    if (method === 'tools/list') {
      send({ jsonrpc: '2.0', id, result: { tools: TOOLS } });
      return;
    }

    if (method === 'tools/call') {
      const toolName = req.params?.name;
      const toolArgs = req.params?.arguments || {};
      try {
        const result = dispatchTool(toolName, toolArgs);
        if (result && result.__structuredAppResult) {
          send({
            jsonrpc: '2.0',
            id,
            result: {
              content: [{ type: 'text', text: result.summaryText || '{}' }],
              structuredContent: result.structuredContent,
              isError: result.ok === false,
            },
          });
        } else {
          send({
            jsonrpc: '2.0',
            id,
            result: {
              content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
              isError: result && result.ok === false,
            },
          });
        }
      } catch (err) {
        send({
          jsonrpc: '2.0',
          id,
          result: {
            content: [{ type: 'text', text: JSON.stringify({ ok: false, error: String(err?.message || err) }) }],
            isError: true,
          },
        });
      }
      return;
    }

    if (id !== undefined) {
      send({
        jsonrpc: '2.0',
        id,
        error: { code: -32601, message: `Method not found: ${method}` },
      });
    }
  };

  const headerSep = Buffer.from('\r\n\r\n');
  process.stdin.on('data', (chunk) => {
    const bufChunk = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, 'utf8');
    buffer = buffer.length === 0 ? bufChunk : Buffer.concat([buffer, bufChunk]);
    while (buffer.length > 0) {
      // Skip leading CR/LF between frames
      while (buffer.length > 0 && (buffer[0] === 0x0a || buffer[0] === 0x0d)) {
        buffer = buffer.subarray(1);
      }
      if (buffer.length === 0) break;

      // Support exact byte-accurate Content-Length framing as well as standard NDJSON
      if (buffer.length >= 15 && buffer.subarray(0, 15).toString('ascii').toLowerCase() === 'content-length:') {
        const headerEnd = buffer.indexOf(headerSep);
        if (headerEnd === -1) break;
        const header = buffer.subarray(0, headerEnd).toString('ascii');
        const lenMatch = header.match(/Content-Length:\s*(\d+)/i);
        const contentLen = lenMatch ? Number(lenMatch[1]) : 0;
        const bodyStart = headerEnd + 4;
        if (buffer.length - bodyStart < contentLen) break;
        const body = buffer.subarray(bodyStart, bodyStart + contentLen).toString('utf8');
        buffer = buffer.subarray(bodyStart + contentLen);
        try {
          handleRequest(JSON.parse(body));
        } catch {
          // ignore malformed frame
        }
        continue;
      }

      const nl = buffer.indexOf(0x0a);
      if (nl === -1) break;
      const line = buffer.subarray(0, nl).toString('utf8').trim();
      buffer = buffer.subarray(nl + 1);
      if (!line) continue;
      try {
        handleRequest(JSON.parse(line));
      } catch {
        // ignore malformed line
      }
    }
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  startStdioServer();
}
