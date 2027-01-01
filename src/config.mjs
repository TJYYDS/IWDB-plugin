import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const DEFAULT_EXPORT_DIR = path.join(os.homedir(), 'Downloads');

export const DEFAULT_PROFILES = [
  { id: 'default', name: '我的主力', mode: 'active', seedOnInit: true },
  { id: 'slot-2', name: '测试方案槽', mode: 'active', seedOnInit: false },
];

export const DEFAULT_CONFIG = {
  // Core toggle & onboarding UX (modal inside dashboard instead of chat injection)
  enabled: true,
  onboardingInChat: false,
  onboardingEnabled: true,
  dashboardOnboardingSeen: false,

  // Active Profile Slot (hot-reloaded by all hooks & MCP tools — no restart needed!)
  activeProfile: 'default',
  maxProfiles: 5,
  profiles: DEFAULT_PROFILES,

  // Unified export directory (defaults to ~/Downloads; shared by Dashboard UI & CLI)
  exportDir: DEFAULT_EXPORT_DIR,
  exportDefaultDir: 'iwdb-exports', // legacy fallback if exportDir explicitly cleared

  // Slow-loop distillation trigger: "piggyback" (recommended) | "manual" | "stop-auto"
  distillMode: 'piggyback',

  // Per-turn T1/T2/T3 routing & complexity gate
  // T1: sleep (0 rules, 0 scoring); T2: light boost (<=3 proven rules, 0 scoring); T3: full slate + M1 scoring
  complexityThreshold: 0.28,
  minToolsForBigTask: 4,
  minAssetsForBigTask: 2,
  minInvocationsForBigTask: 3,
  t2MaxRules: 3,
  t2TokenBudget: 220,

  // Data retention, Recycle Bin, & automatic monthly rollup archival (prevents unbounded SQLite growth)
  retentionDays: 90,
  trashRetentionDays: 30,
  maxDetailedEpisodes: 200,
  eventRetentionDays: 45,
  maxUndoLogEntries: 50,
  autoArchiveIntervalHours: 24,

  // Cancel exemption (typo / prompt re-edit protection)
  cancelGraceSeconds: 12,
  cancelSimilarityThreshold: 0.55,

  // Tiered elastic Slate Bandit injection budgets (precision-focused to avoid credit-assignment blur)
  maxBaseRules: 5,
  maxSubtaskDeltaRules: 2,
  maxExplorationSlots: 1,
  maxGlobalPrefRules: 2,
  maxGlobalPrefsInLibrary: 5,
  maxActivePerDomain: 14,
  coldCandidateDomainTurns: 12,
  maxSessionTotalRules: 8,
  baseTokenBudget: 420,
  totalTokenBudget: 600,
  maxGoldenRules: 15,
  minRelevanceScore: 0.24,

  // Bandit & Wilson promotion / quarantine hyperparameters
  etaExplicit: 2.0,
  etaImplicit: 0.4,
  advantageKappa: 10.0,
  ucbC: 0.25,
  decayLambdaPerDay: 0.015,
  wilsonZ: 1.645,
  goldenWilsonMin: 0.65,
  goldenMinSessions: 3,
  activeMeanMin: 0.55,
  activeMinSessions: 2,
  liftClipBound: 0.25,
  quarantineMinExposures: 8,
  quarantineMinSessions: 3,
  quarantineLiftThreshold: -0.08,
  quarantineWinMax: 0.45,
  quarantineProtectedMinExposures: 12,
  quarantineProtectedMinSessions: 4,
  quarantineProtectedLiftThreshold: -0.10,
  quarantineProtectedWinMax: 0.42,
  ewmaAlpha: 0.15,

  // Adaptive weight calibration (Bayesian shrinkage after >=20 real feedback samples)
  weightAdaptationMinSamples: 20,
  weightShrinkageN0: 20,

  // Objective AHP prior comparison matrices (order: S_user, S_ver, S_eff, S_stab)
  // Verified CR < 0.01 and 0/8 tier inversion under +/-20% perturbation.
  ahpPriors: {
    coding: {
      matrix: [
        [1, 1, 3, 4],
        [1, 1, 3, 4],
        [1 / 3, 1 / 3, 1, 2],
        [1 / 4, 1 / 4, 1 / 2, 1],
      ],
      weights: { user: 0.3849, ver: 0.3849, eff: 0.1428, stab: 0.0874 },
      cr: 0.0076,
    },
    creative: {
      matrix: [
        [1, 2, 4, 5],
        [1 / 2, 1, 2, 3],
        [1 / 4, 1 / 2, 1, 2],
        [1 / 5, 1 / 3, 1 / 2, 1],
      ],
      weights: { user: 0.5068, ver: 0.2641, eff: 0.1428, stab: 0.0863 },
      cr: 0.0078,
    },
    product: {
      matrix: [
        [1, 2, 3, 3],
        [1 / 2, 1, 2, 2],
        [1 / 3, 1 / 2, 1, 1],
        [1 / 3, 1 / 2, 1, 1],
      ],
      weights: { user: 0.4554, ver: 0.2628, eff: 0.1409, stab: 0.1409 },
      cr: 0.0038,
    },
  },

  // Extensibility slots (edit in $PLUGIN_DATA/config.json without touching code!)
  domainExtensions: {},
  privacyExtraPatterns: [],
  maxPiggybackAttempts: 2,
};

export function resolvePluginRoot() {
  return process.env.PLUGIN_ROOT || process.env.AGY_PLUGIN_ROOT || path.resolve(__dirname, '..');
}

export function resolveDataDir(overrideDir) {
  if (overrideDir) return path.resolve(overrideDir);
  if (process.env.IWDB_DATA_DIR) return path.resolve(process.env.IWDB_DATA_DIR);
  if (process.env.PLUGIN_DATA) return path.resolve(process.env.PLUGIN_DATA);
  const agyBase = path.join(os.homedir(), '.gemini', 'antigravity');
  if (fs.existsSync(agyBase)) {
    return path.join(agyBase, 'plugin_data', 'iwdb');
  }
  return path.join(os.homedir(), '.gemini', 'config', 'plugins-data', 'iwdb');
}

export function sanitizeProfileId(id) {
  const clean = String(id || 'default')
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 32);
  return clean || 'default';
}

export function expandHomePath(p) {
  const s = String(p || '').trim();
  if (!s) return DEFAULT_EXPORT_DIR;
  if (s === '~') return os.homedir();
  if (s.startsWith('~/') || s.startsWith('~\\')) return path.join(os.homedir(), s.slice(2));
  return path.resolve(s);
}

// Seamless zero-data-loss migration from v0.1/v0.2 root layout into profiles/default/
export function migrateLegacyLayoutIfNeeded(dataDir) {
  const legacyEngine = path.join(dataDir, 'engine');
  const legacyExp = path.join(dataDir, 'experiences');
  const defaultRoot = path.join(dataDir, 'profiles', 'default');
  const defaultEngine = path.join(defaultRoot, 'engine');
  const defaultExp = path.join(defaultRoot, 'experiences');

  if (fs.existsSync(legacyEngine) && !fs.existsSync(defaultEngine)) {
    fs.mkdirSync(defaultRoot, { recursive: true });
    try {
      fs.renameSync(legacyEngine, defaultEngine);
    } catch {
      // Ignore concurrent migration
    }
  }
  if (fs.existsSync(legacyExp) && !fs.existsSync(defaultExp)) {
    fs.mkdirSync(defaultRoot, { recursive: true });
    try {
      fs.renameSync(legacyExp, defaultExp);
    } catch {
      // Ignore concurrent migration
    }
  }
}

export function resolvePaths(overrideDataDir, profileId = 'default') {
  const dataDir = resolveDataDir(overrideDataDir);
  const safeProfile = sanitizeProfileId(profileId);
  const profilesRoot = path.join(dataDir, 'profiles');
  const profileDir = path.join(profilesRoot, safeProfile);
  const experiencesDir = path.join(profileDir, 'experiences');
  const domainsDir = path.join(experiencesDir, 'domains');
  const workspacesDir = path.join(experiencesDir, 'workspaces');
  const engineDir = path.join(profileDir, 'engine');
  return {
    pluginRoot: resolvePluginRoot(),
    dataDir,
    profilesRoot,
    profileId: safeProfile,
    profileDir,
    configPath: path.join(dataDir, 'config.json'),
    experiencesDir,
    goldenPath: path.join(experiencesDir, 'golden.md'),
    domainsDir,
    workspacesDir,
    engineDir,
    dbPath: path.join(engineDir, 'iwdb.sqlite'),
  };
}

function deepMerge(base, override) {
  if (!override || typeof override !== 'object' || Array.isArray(override)) return base;
  const out = { ...base };
  for (const [k, v] of Object.entries(override)) {
    if (v && typeof v === 'object' && !Array.isArray(v) && base[k] && typeof base[k] === 'object' && !Array.isArray(base[k])) {
      out[k] = deepMerge(base[k], v);
    } else if (v !== undefined) {
      out[k] = v;
    }
  }
  return out;
}

export function ensureDirectories(paths) {
  for (const dir of [paths.dataDir, paths.profilesRoot, paths.profileDir, paths.experiencesDir, paths.domainsDir, paths.workspacesDir, paths.engineDir]) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

function atomicWriteJson(filePath, obj) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmp = `${filePath}.tmp.${process.pid}.${Date.now()}`;
  fs.writeFileSync(tmp, JSON.stringify(obj, null, 2) + '\n', 'utf8');
  fs.renameSync(tmp, filePath);
}

export function readRawUserConfig(configPath) {
  if (!fs.existsSync(configPath)) return {};
  try {
    return JSON.parse(fs.readFileSync(configPath, 'utf8'));
  } catch {
    return {};
  }
}

export function saveUserConfigPatch(overrideDataDir, patch) {
  const dataDir = resolveDataDir(overrideDataDir);
  const configPath = path.join(dataDir, 'config.json');
  const current = readRawUserConfig(configPath);
  const next = {
    _comment: 'IWDB user-editable runtime config. Changes take effect automatically on the next turn.',
    ...current,
    ...patch,
  };
  atomicWriteJson(configPath, next);
  return loadConfig(overrideDataDir);
}

export function loadConfig(overrideDataDir, explicitProfileId = null) {
  const dataDir = resolveDataDir(overrideDataDir);
  fs.mkdirSync(dataDir, { recursive: true });
  migrateLegacyLayoutIfNeeded(dataDir);

  const configPath = path.join(dataDir, 'config.json');
  let rawUser = {};

  if (!fs.existsSync(configPath)) {
    rawUser = {
      _comment: 'IWDB user-editable runtime config. Changes take effect automatically on the next turn.',
      enabled: DEFAULT_CONFIG.enabled,
      onboardingInChat: DEFAULT_CONFIG.onboardingInChat,
      dashboardOnboardingSeen: DEFAULT_CONFIG.dashboardOnboardingSeen,
      activeProfile: DEFAULT_CONFIG.activeProfile,
      profiles: structuredClone(DEFAULT_PROFILES),
      exportDir: DEFAULT_EXPORT_DIR,
      distillMode: DEFAULT_CONFIG.distillMode,
      complexityThreshold: DEFAULT_CONFIG.complexityThreshold,
      maxBaseRules: DEFAULT_CONFIG.maxBaseRules,
      maxSubtaskDeltaRules: DEFAULT_CONFIG.maxSubtaskDeltaRules,
      maxExplorationSlots: DEFAULT_CONFIG.maxExplorationSlots,
      maxSessionTotalRules: DEFAULT_CONFIG.maxSessionTotalRules,
      baseTokenBudget: DEFAULT_CONFIG.baseTokenBudget,
      totalTokenBudget: DEFAULT_CONFIG.totalTokenBudget,
      cancelGraceSeconds: DEFAULT_CONFIG.cancelGraceSeconds,
      domainExtensions: DEFAULT_CONFIG.domainExtensions,
      privacyExtraPatterns: DEFAULT_CONFIG.privacyExtraPatterns,
    };
    try {
      atomicWriteJson(configPath, rawUser);
    } catch {
      // Fail-open on concurrent create
    }
  } else {
    rawUser = readRawUserConfig(configPath);
  }

  const config = deepMerge(structuredClone(DEFAULT_CONFIG), rawUser);

  // Ensure profiles list is valid and always contains default
  if (!Array.isArray(config.profiles) || config.profiles.length === 0) {
    config.profiles = structuredClone(DEFAULT_PROFILES);
  }
  if (!config.profiles.some((p) => p.id === 'default')) {
    config.profiles.unshift(structuredClone(DEFAULT_PROFILES[0]));
  }

  // Upgrade exportDir cleanly to ~/Downloads if user came from v0.1/v0.2 config without exportDir
  config.exportDir = expandHomePath(config.exportDir || DEFAULT_EXPORT_DIR);

  const resolvedProfileId = sanitizeProfileId(explicitProfileId || config.activeProfile || 'default');
  const activeMeta = config.profiles.find((p) => p.id === resolvedProfileId) || config.profiles[0];
  config.activeProfile = activeMeta.id;

  const paths = resolvePaths(overrideDataDir, activeMeta.id);
  ensureDirectories(paths);

  return { config, paths, profile: activeMeta };
}
