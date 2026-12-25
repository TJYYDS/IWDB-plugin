import fs from 'node:fs';
import path from 'node:path';
import {
  DEFAULT_EXPORT_DIR,
  expandHomePath,
  loadConfig,
  resolvePaths,
  sanitizeProfileId,
  saveUserConfigPatch,
} from '../config.mjs';
import { IwdbStore } from './store.mjs';

function copyDirRecursive(src, dst) {
  if (!fs.existsSync(src)) return;
  fs.mkdirSync(dst, { recursive: true });
  for (const entry of fs.readdirSync(src)) {
    if (entry.endsWith('.tmp') || entry.endsWith('-wal') || entry.endsWith('-shm')) continue;
    const s = path.join(src, entry);
    const d = path.join(dst, entry);
    if (fs.statSync(s).isDirectory()) {
      copyDirRecursive(s, d);
    } else {
      fs.copyFileSync(s, d);
    }
  }
}

export function listProfilesWithSummary(overrideDataDir) {
  const { config } = loadConfig(overrideDataDir);
  const summaries = [];

  for (const prof of config.profiles) {
    const paths = resolvePaths(overrideDataDir, prof.id);
    const exists = fs.existsSync(paths.dbPath);
    let episodeCount = 0;
    let avgQuality = null;
    let avgDurationSec = null;
    let avgTotalTokens = null;
    let activeRules = 0;
    let goldenRules = 0;

    if (exists) {
      const s = new IwdbStore(overrideDataDir, prof.id);
      try {
        const eps = s.db
          .prepare(`SELECT q_final, q_provisional, duration_sec, total_tokens FROM episodes WHERE cancel_status != 'VOIDED'`)
          .all();
        episodeCount = eps.length;
        if (episodeCount > 0) {
          avgQuality = Number(
            ((eps.reduce((a, e) => a + Number(e.q_final ?? e.q_provisional ?? 0), 0) / episodeCount) * 100).toFixed(1),
          );
          avgDurationSec = Number(
            (eps.reduce((a, e) => a + Number(e.duration_sec || 0), 0) / episodeCount).toFixed(1),
          );
          avgTotalTokens = Math.round(eps.reduce((a, e) => a + Number(e.total_tokens || 0), 0) / episodeCount);
        }
        activeRules = s.db.prepare(`SELECT COUNT(*) AS c FROM experiences WHERE state IN ('GOLDEN', 'ACTIVE')`).get().c;
        goldenRules = s.db.prepare(`SELECT COUNT(*) AS c FROM experiences WHERE state = 'GOLDEN'`).get().c;
      } finally {
        s.close();
      }
    }

    summaries.push({
      id: prof.id,
      name: prof.name,
      mode: prof.mode || 'active',
      seedOnInit: Boolean(prof.seedOnInit),
      isActive: prof.id === config.activeProfile,
      isDefault: prof.id === 'default',
      initialized: exists,
      episodeCount,
      avgQuality,
      avgDurationSec,
      avgTotalTokens,
      activeRules,
      goldenRules,
    });
  }

  return {
    activeProfile: config.activeProfile,
    maxProfiles: config.maxProfiles || 5,
    profiles: summaries,
  };
}

export function switchActiveProfile(overrideDataDir, profileId) {
  const { config } = loadConfig(overrideDataDir);
  const found = config.profiles.find((p) => p.id === profileId);
  if (!found) return { ok: false, error: `方案槽不存在: ${profileId}` };
  saveUserConfigPatch(overrideDataDir, { activeProfile: found.id });
  return { ok: true, activeProfile: found.id, name: found.name, mode: found.mode };
}

export function createProfileSlot(overrideDataDir, { name, mode = 'active', cloneFromId = null, seedOnInit = false } = {}) {
  const { config } = loadConfig(overrideDataDir);
  if (config.profiles.length >= (config.maxProfiles || 5)) {
    return { ok: false, error: `最多支持 ${config.maxProfiles || 5} 个预设方案槽，请先删除不需要的测试槽。` };
  }

  const label = String(name || '').trim() || (mode === 'baseline' ? '空白对照组' : `方案槽 ${config.profiles.length + 1}`);
  let baseId = sanitizeProfileId(mode === 'baseline' ? 'baseline' : `slot-${config.profiles.length + 1}`);
  let candidateId = baseId;
  let suffix = 2;
  while (config.profiles.some((p) => p.id === candidateId)) {
    candidateId = `${baseId}-${suffix++}`;
  }

  const newSlot = {
    id: candidateId,
    name: label.slice(0, 24),
    mode: mode === 'baseline' ? 'baseline' : 'active',
    seedOnInit: mode === 'baseline' ? false : Boolean(seedOnInit),
  };

  if (cloneFromId && config.profiles.some((p) => p.id === cloneFromId)) {
    const srcPaths = resolvePaths(overrideDataDir, cloneFromId);
    const dstPaths = resolvePaths(overrideDataDir, newSlot.id);
    // Flush source WAL cleanly by opening/closing store first
    const srcStore = new IwdbStore(overrideDataDir, cloneFromId);
    try {
      srcStore.db.exec('PRAGMA wal_checkpoint(TRUNCATE);');
    } finally {
      srcStore.close();
    }
    copyDirRecursive(srcPaths.profileDir, dstPaths.profileDir);
  }

  const nextProfiles = [...config.profiles, newSlot];
  saveUserConfigPatch(overrideDataDir, { profiles: nextProfiles });

  // Initialize empty store so Markdown dirs exist immediately
  const initStore = new IwdbStore(overrideDataDir, newSlot.id);
  try {
    initStore.syncToMarkdown();
  } finally {
    initStore.close();
  }

  return { ok: true, profile: newSlot };
}

export function renameProfileSlot(overrideDataDir, profileId, newName) {
  const { config } = loadConfig(overrideDataDir);
  const cleanName = String(newName || '').trim().slice(0, 24);
  if (!cleanName) return { ok: false, error: '方案名称不能为空' };
  const idx = config.profiles.findIndex((p) => p.id === profileId);
  if (idx === -1) return { ok: false, error: `方案槽不存在: ${profileId}` };
  const next = config.profiles.map((p, i) => (i === idx ? { ...p, name: cleanName } : p));
  saveUserConfigPatch(overrideDataDir, { profiles: next });
  return { ok: true, id: profileId, name: cleanName };
}

export function deleteProfileSlot(overrideDataDir, profileId) {
  if (profileId === 'default') {
    return { ok: false, error: '主力方案槽不可删除（可重命名或归档其中规则）。' };
  }
  const { config } = loadConfig(overrideDataDir);
  if (!config.profiles.some((p) => p.id === profileId)) {
    return { ok: false, error: `方案槽不存在: ${profileId}` };
  }
  const nextProfiles = config.profiles.filter((p) => p.id !== profileId);
  const nextActive = config.activeProfile === profileId ? 'default' : config.activeProfile;
  saveUserConfigPatch(overrideDataDir, { profiles: nextProfiles, activeProfile: nextActive });

  const targetPaths = resolvePaths(overrideDataDir, profileId);
  if (fs.existsSync(targetPaths.profileDir)) {
    fs.rmSync(targetPaths.profileDir, { recursive: true, force: true });
  }
  return { ok: true, deletedId: profileId, activeProfile: nextActive };
}

export function clearProfileExperiences(overrideDataDir, profileId) {
  const store = new IwdbStore(overrideDataDir, profileId);
  try {
    store.db.exec('BEGIN IMMEDIATE');
    try {
      store.db.prepare(`DELETE FROM experiences_fts`).run();
      store.db.prepare(`DELETE FROM experiences`).run();
      store.db.exec('COMMIT');
    } catch (e) {
      store.db.exec('ROLLBACK');
      throw e;
    }
    store.syncToMarkdown();
    return { ok: true, clearedProfile: profileId };
  } finally {
    store.close();
  }
}

export function copyExperienceBetweenProfiles(overrideDataDir, { experienceId, fromProfileId, toProfileId = 'default' }) {
  if (fromProfileId === toProfileId) {
    return { ok: false, error: '源槽位与目标槽位相同' };
  }
  const src = new IwdbStore(overrideDataDir, fromProfileId);
  let row;
  try {
    row = src.db.prepare(`SELECT * FROM experiences WHERE id = ?`).get(experienceId);
  } finally {
    src.close();
  }
  if (!row) return { ok: false, error: `源槽位未找到经验: ${experienceId}` };

  const dst = new IwdbStore(overrideDataDir, toProfileId);
  try {
    const saved = dst.upsertExperience({
      kind: row.kind,
      scope: row.scope === 'workspace' ? 'domain' : row.scope,
      domain: row.domain,
      tags: JSON.parse(row.tags_json || '[]'),
      title: row.title,
      when_condition: row.when_condition,
      rule: row.rule,
      verify: row.verify,
      rationale: row.rationale,
      origin: `copied_from_${fromProfileId}`,
      state: 'ACTIVE',
      alpha: 3.0,
      beta: 1.8,
    });
    return { ok: true, copiedId: saved.id, toProfileId, title: saved.title };
  } finally {
    dst.close();
  }
}

export function updateIwdbSettings(overrideDataDir, { exportDir, dashboardOnboardingSeen, enabled } = {}) {
  const patch = {};
  if (exportDir !== undefined) {
    const resolved = expandHomePath(exportDir || DEFAULT_EXPORT_DIR);
    fs.mkdirSync(resolved, { recursive: true });
    patch.exportDir = resolved;
  }
  if (dashboardOnboardingSeen !== undefined) {
    patch.dashboardOnboardingSeen = Boolean(dashboardOnboardingSeen);
  }
  if (enabled !== undefined) {
    patch.enabled = Boolean(enabled);
  }
  const updated = saveUserConfigPatch(overrideDataDir, patch);
  return {
    ok: true,
    settings: {
      enabled: updated.config.enabled !== false,
      exportDir: updated.config.exportDir,
      dashboardOnboardingSeen: Boolean(updated.config.dashboardOnboardingSeen),
    },
  };
}
