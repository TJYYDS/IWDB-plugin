import { App, applyDocumentTheme, applyHostStyleVariables } from '@modelcontextprotocol/ext-apps';

const app = new App({ name: 'IWDB Evolution Dashboard', version: '0.4.3' }, {});

function loadSavedTheme() {
  try {
    const v = window.localStorage?.getItem('iwdb_theme_pref');
    return v === 'dark' || v === 'light' ? v : null;
  } catch {
    return null;
  }
}

function saveThemePref(theme) {
  try {
    window.localStorage?.setItem('iwdb_theme_pref', theme);
  } catch {
    // ignore storage errors inside restricted webviews
  }
}

const state = {
  data: null,
  loading: true,
  error: null,
  themeOverride: loadSavedTheme(), // 'dark' | 'light' | null (follows host)
  hostTheme: 'dark',
  tab: 'overview',          // overview | episodes | experiences | weights | share
  domain: 'all',            // all | coding | creative | product
  rangeDays: 0,             // 0 | 7 | 30
  metricMode: 'duration',   // duration | tokens | cache
  expFilter: 'ALL',
  episodeSubView: 'active', // active | trash
  expSubView: 'active',     // active | trash
  selectedEpisodeIds: new Set(),
  selectedTrashIds: new Set(),
  selectedExpIds: new Set(),
  selectedExpTrashIds: new Set(),
  confirmEmptyTrash: false,
  confirmEmptyExpTrash: false,
  confirmResetProfile: false,
  toast: '',
  hoverQ: '',
  hoverM: '',

  // Profile slot inline UI state
  showCreateSlot: false,
  newSlotName: '',
  newSlotKind: 'empty',     // empty | clone | baseline
  showRenameSlot: false,
  renameSlotVal: '',
  confirmDeleteSlot: false,

  // Export & Import UI state
  exportDirDraft: '',
  exportDomain: 'all',
  exportIncludeWeights: true,
  exportIncludeSeeds: false,
  importMode: 'append',     // append | slot
  importTargetSlot: 'slot-2',
  importNewSlotName: '',
  importReplaceTarget: true,
  importApplyWeights: false,
  importPathInput: '',
  importFileName: '',
  importContent: '',
  importPreview: null,
};

const DOMAIN_LABELS = {
  all: '全部领域',
  golden: '仅黄金规则',
  coding: '工程代码',
  creative: '视觉与创作',
  product: '产品开发',
  global: '通用偏好',
};

const FEEDBACK_LABELS = {
  'explicit_++': { text: '显式 ++', cls: 'do' },
  'explicit_--': { text: '显式 --', cls: 'avoid' },
  'retro_++': { text: '复盘 ++', cls: 'do' },
  'retro_--': { text: '复盘 --', cls: 'avoid' },
  retro_score: { text: '复盘打分', cls: 'golden' },
  nl_score: { text: '语言打分', cls: 'golden' },
  nl_positive: { text: '语言好评', cls: 'do' },
  implicit_accept: { text: '隐式认可', cls: 'active' },
  implicit_silent_accept: { text: '静默认可', cls: 'active' },
  implicit_progression: { text: '继续推进', cls: 'candidate' },
  implicit_refinement: { text: '要求微调', cls: 'archived' },
  implicit_concession_refine: { text: '先扬后调', cls: 'archived' },
  implicit_correction: { text: '隐式纠错', cls: 'avoid' },
  implicit_concession_neg: { text: '先扬后抑', cls: 'avoid' },
  cancel_ai_fault: { text: '失控打断', cls: 'avoid' },
  none: { text: '待反馈', cls: 'archived' },
};

function renderFeedbackBadge(source) {
  const item = FEEDBACK_LABELS[source] || { text: source || '待反馈', cls: 'archived' };
  return `<span class="badge ${item.cls}">${esc(item.text)}</span>`;
}

function renderLogoSvg(size = 32) {
  return `<svg class="logo-svg" style="width:${size}px;height:${size}px;" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" fill="none" aria-label="IWDB Logo">
    <rect x="2" y="2" width="60" height="60" rx="14" fill="var(--logo-bg)" stroke="var(--logo-stroke)" stroke-width="1.6"/>
    <path d="M18 43L32 27L46 43" stroke="var(--logo-lower)" stroke-width="3.6" stroke-linecap="round" stroke-linejoin="round"/>
    <path d="M18 33L32 17L46 33" stroke="var(--logo-upper)" stroke-width="3.8" stroke-linecap="round" stroke-linejoin="round"/>
    <line x1="25" y1="45" x2="39" y2="45" stroke="var(--logo-base)" stroke-width="3.4" stroke-linecap="round"/>
  </svg>`;
}

const SVG_ICONS = {
  tabOverview: '<svg class="ico" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M2 11.5L5.8 7.6L8.7 10.2L14 4.8"/><path d="M10.8 4.8H14V8"/></svg>',
  tabEpisodes: '<svg class="ico" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><path d="M2.5 4.2h11M2.5 8h11M2.5 11.8h7.5"/></svg>',
  tabExperiences: '<svg class="ico" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.45" stroke-linecap="round"><circle cx="8" cy="8" r="5.6"/><path d="M8 5.4v5.2M5.4 8h5.2"/></svg>',
  tabWeights: '<svg class="ico" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.45" stroke-linecap="round"><path d="M2.5 4.5h11M2.5 8h11M2.5 11.5h11"/><circle cx="5.5" cy="4.5" r="1.4" fill="var(--bg)"/><circle cx="10.5" cy="8" r="1.4" fill="var(--bg)"/><circle cx="6.5" cy="11.5" r="1.4" fill="var(--bg)"/></svg>',
  tabShare: '<svg class="ico" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.45" stroke-linecap="round" stroke-linejoin="round"><rect x="2.5" y="3.2" width="11" height="9.6" rx="1.6"/><path d="M2.5 8.8h3.2l1 1.4h2.6l1-1.4h3.2"/></svg>',
  arrowRight: '<svg class="ico-sm" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M6 3.5L10.5 8L6 12.5"/></svg>',
  sun: '<svg class="ico" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><circle cx="8" cy="8" r="3"/><path d="M8 1.5v1.5M8 13v1.5M1.5 8H3M13 8h1.5M3.4 3.4l1.1 1.1M11.5 11.5l1.1 1.1M12.6 3.4l-1.1 1.1M4.5 11.5l-1.1 1.1"/></svg>',
  moon: '<svg class="ico" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M13.2 9.8A5.5 5.5 0 0 1 6.2 2.8a5.5 5.5 0 1 0 7 7z"/></svg>',
  refresh: '<svg class="ico-sm" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M13.5 8a5.5 5.5 0 1 1-1.4-3.7"/><path d="M13.5 2.8v2.7h-2.7"/></svg>',
  plus: '<svg class="ico-sm" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M8 3.2v9.6M3.2 8h9.6"/></svg>',
  edit: '<svg class="ico-sm" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.45" stroke-linecap="round" stroke-linejoin="round"><path d="M11.2 2.6l2.2 2.2-7.4 7.4-2.8.6.6-2.8 7.4-7.4z"/></svg>',
  trash: '<svg class="ico-sm" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.45" stroke-linecap="round" stroke-linejoin="round"><path d="M2.8 4.4h10.4M6.2 4.4V3h3.6v1.4M4.5 4.4l.6 8.4h5.8l.6-8.4"/></svg>',
  restore: '<svg class="ico-sm" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M3.2 6.2h7a3.3 3.3 0 1 1 0 6.6H6.5"/><path d="M5.6 3.8L3.2 6.2l2.4 2.4"/></svg>',
  close: '<svg class="ico-sm" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M4 4l8 8M12 4l-8 8"/></svg>',
  archive: '<svg class="ico-sm" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.45" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="3" width="12" height="3" rx="1"/><path d="M3.2 6v6.5a1 1 0 0 0 1 1h7.6a1 1 0 0 0 1-1V6M6.5 9.2h3"/></svg>',
  export: '<svg class="ico-sm" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M8 10.5V2.8M5.2 5.4L8 2.6l2.8 2.8M3 10.8v1.6a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1v-1.6"/></svg>',
  import: '<svg class="ico-sm" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M8 2.8v7.7M5.2 7.8L8 10.6l2.8-2.8M3 10.8v1.6a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1v-1.6"/></svg>',
  pause: '<svg class="ico-sm" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M5.5 3.5v9M10.5 3.5v9"/></svg>',
  up: '<svg class="ico-sm" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M8 12.2V3.8M4.6 7.2L8 3.8l3.4 3.4"/></svg>',
  down: '<svg class="ico-sm" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M8 3.8v8.4M4.6 8.8L8 12.2l3.4-3.4"/></svg>',
  pin: '<svg class="ico-sm" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.45" stroke-linecap="round" stroke-linejoin="round"><path d="M5.2 3h5.6l-.8 4.4 2 2H4l2-2L5.2 3zM8 9.4V13.5"/></svg>',
  copy: '<svg class="ico-sm" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.45" stroke-linecap="round" stroke-linejoin="round"><rect x="5.5" y="5.5" width="7.5" height="7.5" rx="1.4"/><path d="M10.5 5.5V4a1.4 1.4 0 0 0-1.4-1.4H4A1.4 1.4 0 0 0 2.6 4v5.1A1.4 1.4 0 0 0 4 10.5h1.5"/></svg>',
  reset: '<svg class="ico-sm" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M2.8 8a5.2 5.2 0 1 0 1.4-3.6L2.6 6"/><path d="M2.6 2.8V6h3.2"/></svg>',
};

function getEffectiveTheme() {
  return state.themeOverride || state.hostTheme || 'dark';
}

function applyResolvedTheme() {
  const theme = getEffectiveTheme();
  applyDocumentTheme(theme);
  document.documentElement.classList.toggle('dark', theme === 'dark');
  document.documentElement.setAttribute('data-theme', theme);
}

function toggleUserTheme() {
  const next = getEffectiveTheme() === 'dark' ? 'light' : 'dark';
  state.themeOverride = next;
  saveThemePref(next);
  applyResolvedTheme();
  render();
}

function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function fmtNum(v, suffix = '') {
  if (v === null || v === undefined || Number.isNaN(v)) return '—';
  return `${v}${suffix}`;
}

function fmtTokens(n) {
  if (n === null || n === undefined) return '—';
  if (n >= 1000000) return `${(n / 1000000).toFixed(2)}M`;
  if (n >= 1000) return `${(n / 1000).toFixed(1)}k`;
  return String(n);
}

function fmtDelta(val, unit = '', lowerIsBetter = false) {
  if (val === null || val === undefined) return '<span class="delta-neu">满 4 次大任务显示对比</span>';
  const good = lowerIsBetter ? val < 0 : val > 0;
  const cls = val === 0 ? 'delta-neu' : good ? 'delta-pos' : 'delta-neg';
  const sign = val > 0 ? '+' : '';
  return `<span class="${cls}">${sign}${val}${unit}</span>`;
}

function extractResultPayload(res) {
  if (!res) return null;
  if (res.structuredContent && typeof res.structuredContent === 'object') return res.structuredContent;
  const txt = res.content?.[0]?.text;
  if (txt) {
    try {
      return JSON.parse(txt);
    } catch {
      return null;
    }
  }
  return null;
}

async function callDashTool(args) {
  const res = await app.callServerTool({ name: 'iwdb_dashboard_data', arguments: args });
  return extractResultPayload(res);
}

function syncDraftsFromData(payload) {
  if (!payload) return;
  if (payload.settings?.exportDir && !state.exportDirDraft) {
    state.exportDirDraft = payload.settings.exportDir;
  }
  const nonDefaultActive = (payload.profiles || []).find((p) => !p.isDefault && p.mode !== 'baseline');
  if (
    state.importTargetSlot !== '__new__' &&
    !(payload.profiles || []).some((p) => p.id === state.importTargetSlot && !p.isDefault && p.mode !== 'baseline')
  ) {
    state.importTargetSlot = nonDefaultActive ? nonDefaultActive.id : '__new__';
  }
}

let lastSilentRefreshAt = 0;

async function fetchDashboardData({ silent = false } = {}) {
  if (!silent) {
    state.loading = true;
    state.error = null;
    render();
  }
  try {
    const payload = await callDashTool({ action: 'query', domain: state.domain, rangeDays: state.rangeDays });
    if (payload && payload.summary) {
      state.data = payload;
      syncDraftsFromData(payload);
      state.error = null;
      lastSilentRefreshAt = Date.now();
    } else if (!silent) {
      state.error = payload?.error || '无法解析看板数据';
    }
  } catch (err) {
    if (!silent) state.error = String(err?.message || err);
  } finally {
    if (!silent) state.loading = false;
    render();
  }
}

function scheduleSilentRefresh() {
  if (state.loading) return;
  if (Date.now() - lastSilentRefreshAt < 2500) return;
  if (document.visibilityState === 'hidden') return;
  fetchDashboardData({ silent: true });
}

async function dismissOnboarding() {
  try {
    await callDashTool({ action: 'dismiss_onboarding' });
    if (state.data?.settings) state.data.settings.dashboardOnboardingSeen = true;
    render();
  } catch (err) {
    state.toast = `操作失败：${err?.message || err}`;
    render();
  }
}

async function resetOnboarding() {
  await callDashTool({ action: 'reset_onboarding' });
  if (state.data?.settings) state.data.settings.dashboardOnboardingSeen = false;
  render();
}

let toastTimer = null;
function setToast(msg) {
  state.toast = msg;
  if (toastTimer) clearTimeout(toastTimer);
  if (msg) {
    toastTimer = setTimeout(() => {
      state.toast = '';
      render();
    }, 3600);
  }
}

async function switchProfile(profileId) {
  const res = await callDashTool({ action: 'switch_profile', profileId });
  if (res?.ok) {
    state.selectedEpisodeIds.clear();
    state.selectedTrashIds.clear();
    state.selectedExpIds.clear();
    state.selectedExpTrashIds.clear();
    state.confirmEmptyTrash = false;
    state.confirmEmptyExpTrash = false;
    state.confirmDeleteSlot = false;
    state.confirmResetProfile = false;
    state.showRenameSlot = false;
    setToast(`已切换至方案槽「${res.name}」（下一轮对话自动生效，无需重启）`);
    await fetchDashboardData();
  } else {
    setToast(`切换失败：${res?.error || ''}`);
    render();
  }
}

async function resetCurrentProfile() {
  const activeName = state.data?.activeProfile?.name || '当前方案槽';
  const res = await callDashTool({ action: 'reset_profile', reseed: true });
  state.confirmResetProfile = false;
  if (res?.ok) {
    state.selectedEpisodeIds.clear();
    state.selectedTrashIds.clear();
    state.selectedExpIds.clear();
    state.selectedExpTrashIds.clear();
    state.toast = `已将「${activeName}」重置为初始状态：仅保留 ${res.seededCount ?? 9} 条内置初始经验，任务明细与回收站已全部清空`;
    await fetchDashboardData();
  } else {
    state.toast = `重置失败：${res?.error || ''}`;
    render();
  }
}

async function createSlot() {
  const mode = state.newSlotKind === 'baseline' ? 'baseline' : 'active';
  const cloneFromId = state.newSlotKind === 'clone' ? state.data?.activeProfile?.id : null;
  const res = await callDashTool({
    action: 'create_profile',
    name: state.newSlotName.trim() || (mode === 'baseline' ? '空白对照组' : undefined),
    mode,
    cloneFromId,
    switchToTarget: true,
  });
  if (res?.ok) {
    state.showCreateSlot = false;
    state.newSlotName = '';
    state.toast = `已新建并切换至「${res.profile.name}」`;
    await fetchDashboardData();
  } else {
    state.toast = `新建失败：${res?.error || ''}`;
    render();
  }
}

async function renameActiveSlot() {
  const activeId = state.data?.activeProfile?.id;
  if (!activeId) return;
  const res = await callDashTool({ action: 'rename_profile', profileId: activeId, name: state.renameSlotVal });
  if (res?.ok) {
    state.showRenameSlot = false;
    state.toast = `已重命名为「${res.name}」`;
    await fetchDashboardData();
  } else {
    state.toast = `重命名失败：${res?.error || ''}`;
    render();
  }
}

async function deleteActiveSlot() {
  const activeId = state.data?.activeProfile?.id;
  if (!activeId || activeId === 'default') return;
  const res = await callDashTool({ action: 'delete_profile', profileId: activeId });
  state.confirmDeleteSlot = false;
  if (res?.ok) {
    state.selectedEpisodeIds.clear();
    state.selectedTrashIds.clear();
    state.selectedExpIds.clear();
    state.selectedExpTrashIds.clear();
    state.toast = `已删除方案槽并切回主力槽`;
    await fetchDashboardData();
  } else {
    state.toast = `删除失败：${res?.error || ''}`;
    render();
  }
}

async function saveExportDir(dirVal) {
  const res = await callDashTool({ action: 'update_settings', exportDir: dirVal });
  if (res?.ok) {
    state.exportDirDraft = res.settings.exportDir;
    if (state.data?.settings) state.data.settings.exportDir = res.settings.exportDir;
    state.toast = `导出目录已更新为 ${res.settings.exportDir}（看板与 CLI 导出同步生效）`;
  } else {
    state.toast = `保存目录失败：${res?.error || ''}`;
  }
  render();
}

async function exportPackNow() {
  const res = await callDashTool({
    action: 'export_pack',
    domain: state.exportDomain,
    includeWeights: state.exportIncludeWeights,
    includeSeeds: state.exportIncludeSeeds,
  });
  if (res?.ok) {
    state.toast = `已导出 ${res.exportedCount} 条经验${res.includedWeights ? ' + 领域权重' : ''}（隐私拦截 ${res.blockedCount} 条）-> ${res.outputPath}`;
  } else {
    state.toast = `导出失败：${res?.error || ''}`;
  }
  render();
}

async function previewImportPack() {
  const res = await callDashTool({
    action: 'preview_pack',
    content: state.importContent || undefined,
    path: !state.importContent ? state.importPathInput.trim() : undefined,
  });
  if (res?.ok) {
    state.importPreview = res;
    state.toast = `解析成功：共 ${res.ruleCount} 条经验${res.hasWeights ? '（含领域数学权重）' : '（无权重区块）'}`;
  } else {
    state.importPreview = null;
    state.toast = `解析失败：${res?.error || ''}`;
  }
  render();
}

async function executeImportNow() {
  const res = await callDashTool({
    action: 'import_pack',
    content: state.importContent || undefined,
    path: !state.importContent ? state.importPathInput.trim() : undefined,
    mode: state.importMode,
    targetProfileId: state.importMode === 'slot' ? state.importTargetSlot : undefined,
    newSlotName: state.importMode === 'slot' && state.importTargetSlot === '__new__' ? state.importNewSlotName.trim() || '导入方案槽' : undefined,
    replaceTarget: state.importMode === 'slot' ? state.importReplaceTarget : false,
    applyWeights: state.importApplyWeights,
    switchToTarget: state.importMode === 'slot',
  });
  if (res?.ok) {
    state.importPreview = null;
    state.importContent = '';
    state.importFileName = '';
    state.toast = `导入完成：新增 ${res.importedCount} 条（跳过重复 ${res.skippedCount} 条）。${res.note || ''}`;
    await fetchDashboardData();
  } else {
    state.toast = `导入失败：${res?.error || ''}`;
    render();
  }
}

async function copyRuleToMain(experienceId) {
  const fromProfileId = state.data?.activeProfile?.id;
  const res = await callDashTool({
    action: 'copy_rule_to_profile',
    experienceId,
    fromProfileId,
    toProfileId: 'default',
  });
  state.toast = res?.ok ? `已将「${res.title}」复制到主力槽 (${res.copiedId})` : `复制失败：${res?.error || ''}`;
  render();
}

async function applyExpAction(experienceId, action) {
  try {
    const res = await app.callServerTool({ name: 'iwdb_feedback', arguments: { experienceId, action } });
    const p = extractResultPayload(res);
    state.toast = p?.ok ? `已对 ${experienceId} 执行 ${action}（当前胜率 ${Math.round((p.winRate || 0) * 100)}%）` : `操作失败：${p?.error || ''}`;
    await fetchDashboardData();
  } catch (err) {
    state.toast = `操作出错：${err?.message || err}`;
    render();
  }
}

async function toggleIwdbEnabled() {
  const next = !(state.data?.settings?.enabled !== false);
  try {
    const res = await callDashTool({ action: 'update_settings', enabled: next });
    if (res?.ok) {
      if (state.data?.settings) state.data.settings.enabled = res.settings.enabled;
      state.toast = res.settings.enabled
        ? 'IWDB 已开启（下一轮对话立即生效，按 T1/T2/T3 自动分级护航）'
        : 'IWDB 已暂停（对话将 0 介入、0 注入、0 计分，随时可在此重新开启）';
      render();
    } else {
      state.toast = `切换失败：${res?.error || ''}`;
      render();
    }
  } catch (err) {
    state.toast = `切换失败：${err?.message || err}`;
    render();
  }
}

async function deleteSelectedExperiences(ids) {
  const targetIds = Array.from(new Set(ids || []));
  if (targetIds.length === 0) return;
  try {
    const p = await callDashTool({ action: 'delete_experiences', experienceIds: targetIds });
    if (p?.ok) {
      for (const id of targetIds) state.selectedExpIds.delete(id);
      const days = p.trashRetentionDays || 30;
      state.toast = `已将 ${p.deletedCount} 条规则移入规则回收站（保留 ${days} 天，可随时单/多选恢复或彻底删除）`;
      await fetchDashboardData();
    } else {
      state.toast = `移入回收站失败：${p?.error || ''}`;
      render();
    }
  } catch (err) {
    state.toast = `移入回收站失败：${err?.message || err}`;
    render();
  }
}

async function restoreSelectedExpTrash(ids) {
  const targetIds = Array.from(new Set(ids || []));
  if (targetIds.length === 0) return;
  try {
    const p = await callDashTool({ action: 'restore_experiences', experienceIds: targetIds });
    if (p?.ok) {
      for (const id of targetIds) state.selectedExpTrashIds.delete(id);
      state.confirmEmptyExpTrash = false;
      state.toast = `已从回收站恢复 ${p.restoredCount} 条经验规则`;
      await fetchDashboardData();
    } else {
      state.toast = `恢复失败：${p?.error || ''}`;
      render();
    }
  } catch (err) {
    state.toast = `恢复失败：${err?.message || err}`;
    render();
  }
}

async function purgeSelectedExpTrash(ids, emptyAll = false) {
  try {
    const p = await callDashTool({
      action: 'purge_exp_trash',
      experienceIds: emptyAll ? [] : Array.from(new Set(ids || [])),
      emptyAll,
    });
    if (p?.ok) {
      if (emptyAll) state.selectedExpTrashIds.clear();
      else for (const id of ids || []) state.selectedExpTrashIds.delete(id);
      state.confirmEmptyExpTrash = false;
      const kb = p.storage?.dbSizeKb ?? '—';
      state.toast = emptyAll
        ? `已彻底清空规则回收站（共永久删除 ${p.purgedCount} 条，当前库 ${kb} KB）`
        : `已彻底永久删除 ${p.purgedCount} 条规则（当前库 ${kb} KB）`;
      await fetchDashboardData();
    } else {
      state.toast = `彻底删除失败：${p?.error || ''}`;
      render();
    }
  } catch (err) {
    state.toast = `彻底删除失败：${err?.message || err}`;
    render();
  }
}

async function deleteSelectedEpisodes(ids) {
  const targetIds = Array.from(new Set(ids || []));
  if (targetIds.length === 0) return;
  try {
    const p = await callDashTool({ action: 'delete_episodes', episodeIds: targetIds });
    if (p?.ok) {
      for (const id of targetIds) state.selectedEpisodeIds.delete(id);
      const days = p.trashRetentionDays || 30;
      state.toast = `已将 ${p.deletedCount} 条任务移入回收站并同步校正统计（保留 ${days} 天，可在「回收站」单/多选恢复或彻底删除）`;
      await fetchDashboardData();
    } else {
      state.toast = `移入回收站失败：${p?.error || ''}`;
      render();
    }
  } catch (err) {
    state.toast = `移入回收站失败：${err?.message || err}`;
    render();
  }
}

async function restoreSelectedTrash(ids) {
  const targetIds = Array.from(new Set(ids || []));
  if (targetIds.length === 0) return;
  try {
    const p = await callDashTool({ action: 'restore_episodes', episodeIds: targetIds });
    if (p?.ok) {
      for (const id of targetIds) state.selectedTrashIds.delete(id);
      state.confirmEmptyTrash = false;
      state.toast = `已从回收站恢复 ${p.restoredCount} 条任务记录并还原统计`;
      await fetchDashboardData();
    } else {
      state.toast = `恢复失败：${p?.error || ''}`;
      render();
    }
  } catch (err) {
    state.toast = `恢复失败：${err?.message || err}`;
    render();
  }
}

async function purgeSelectedTrash(ids, emptyAll = false) {
  try {
    const p = await callDashTool({
      action: 'purge_trash',
      episodeIds: emptyAll ? [] : Array.from(new Set(ids || [])),
      emptyAll,
    });
    if (p?.ok) {
      if (emptyAll) state.selectedTrashIds.clear();
      else for (const id of ids || []) state.selectedTrashIds.delete(id);
      state.confirmEmptyTrash = false;
      const kb = p.storage?.dbSizeKb ?? '—';
      state.toast = emptyAll
        ? `已彻底清空回收站（共永久删除 ${p.purgedCount} 条，当前库 ${kb} KB）`
        : `已彻底永久删除 ${p.purgedCount} 条记录（当前库 ${kb} KB）`;
      await fetchDashboardData();
    } else {
      state.toast = `彻底删除失败：${p?.error || ''}`;
      render();
    }
  } catch (err) {
    state.toast = `彻底删除失败：${err?.message || err}`;
    render();
  }
}

async function runMaintenanceNow() {
  try {
    const p = await callDashTool({ action: 'run_maintenance' });
    if (p?.ok) {
      const kb = p.storage?.dbSizeKb ?? '—';
      state.toast =
        p.archivedEpisodes > 0 || p.prunedEvents > 0 || p.prunedSessions > 0
          ? `归档压缩完成：月度汇总 ${p.archivedEpisodes} 条旧任务、清理日志 ${p.prunedEvents} 条 / 旧会话 ${p.prunedSessions} 条（当前库 ${kb} KB）`
          : `数据库已处于精简状态，暂无超期明细需归档（当前库 ${kb} KB）`;
      await fetchDashboardData();
    } else {
      state.toast = `归档失败：${p?.error || ''}`;
      render();
    }
  } catch (err) {
    state.toast = `归档出错：${err?.message || err}`;
    render();
  }
}

async function exportBenchmark(format) {
  const p = await callDashTool({ action: 'export_benchmark', format, domain: state.domain, rangeDays: state.rangeDays });
  state.toast = p?.ok
    ? `已导出脱敏测试报告 (${p.format.toUpperCase()}, ${p.episodeCount} 条轨迹) -> ${p.outputPath}`
    : `导出失败：${p?.error || ''}`;
  render();
}

function renderOnboardingModal(d) {
  if (d.settings?.dashboardOnboardingSeen) return '';
  return `
    <div class="modal-backdrop">
      <div class="modal-card" role="dialog" aria-modal="true" aria-label="IWDB 快速上手">
        <div style="display:flex;align-items:center;gap:11px;margin-bottom:10px;">
          ${renderLogoSvg(34)}
          <div>
            <h2 class="modal-title">欢迎使用 IWDB — I Will Do Better</h2>
            <div class="muted" style="font-size:12px;">仅大项目激活 · 日常闲聊 0 Token 休眠 · 越用越顺手</div>
          </div>
        </div>
        <ul class="modal-list">
          <li><strong>顶栏一键总开关 + 按单轮 T1/T2/T3 自动分级</strong>：随时自由开关 IWDB 与切换黑/白主题；开启时每轮对话顶部轻量条实时显示当前分级（<code>T1 休眠</code> 0 注入 · <code>T2 轻增益</code> ≤3 条 · <code>T3 大任务</code> 全量护航并评估，短确认指令触发重工具时自动升级）。</li>
          <li><strong>返工率与静默认可闭环</strong>：用户沉默默认视为一次交付（0 返工），跨对话静默后自动结算 Bandit 胜率；需要校准 AHP 权重时可用 <code>++</code>/<code>--</code>、自然语言打分或 <code>/iwdb-retro</code> 补评。</li>
          <li><strong>任务明细与经验规则双回收站</strong>：删除记录均先入回收站保留 30 天，随时支持单/多选恢复、彻底删除或一键清空。</li>
          <li><strong>多方案槽与 <code>.md</code> 脱敏分享</strong>：顶栏直接切换主力槽/测试槽/空白对照槽；「分享与方案」支持 5 层隐私脱敏导出并直接导入；仅保留 3 个核心对话指令（<code>/iwdb-retro</code>、<code>/iwdb-consolidate</code>、<code>/iwdb-help</code>）。</li>
        </ul>
        <div class="modal-foot">
          <button class="btn primary" id="btn-dismiss-onboard">我已知晓</button>
        </div>
      </div>
    </div>
  `;
}

function renderProfileCluster(d) {
  const active = d.activeProfile || { id: 'default', name: '我的主力', mode: 'active' };
  const pills = (d.profiles || [])
    .map((p) => {
      const cls = `slot-pill ${p.isActive ? 'active' : ''} ${p.mode === 'baseline' ? 'baseline' : ''}`;
      const meta = p.mode === 'baseline' ? `对照 · ${p.episodeCount}次` : `${p.activeRules}条 · ${p.episodeCount}次`;
      return `<button class="${cls}" data-switch-slot="${esc(p.id)}"><span class="slot-dot"></span><span>${esc(p.name)}</span><span class="slot-meta">${meta}</span></button>`;
    })
    .join('');

  const canAdd = (d.profiles || []).length < (d.maxProfiles || 5);
  return `
    <div class="slot-bar-inline" aria-label="生效方案槽">
      ${pills}
      <span class="slot-divider"></span>
      ${canAdd ? `<button class="slot-action" id="btn-toggle-create-slot" title="新建方案槽">${SVG_ICONS.plus}<span>新建</span></button>` : ''}
      <button class="slot-action" id="btn-toggle-rename-slot" title="重命名当前方案槽"><span>重命名</span></button>
      ${
        active.id !== 'default'
          ? state.confirmDeleteSlot
            ? `<button class="btn danger sm" id="btn-confirm-delete-slot">确认删除</button>
               <button class="btn sm" id="btn-cancel-delete-slot">取消</button>`
            : `<button class="slot-action danger" id="btn-delete-slot" title="删除当前方案槽">${SVG_ICONS.trash}</button>`
          : ''
      }
    </div>
  `;
}

function renderProfileDrawers() {
  const createForm = state.showCreateSlot
    ? `<div class="inline-form">
        <input class="input" id="inp-new-slot-name" placeholder="方案槽名称（如：前端架构方案）" value="${esc(state.newSlotName)}" />
        <select class="select" id="sel-new-slot-kind">
          <option value="empty" ${state.newSlotKind === 'empty' ? 'selected' : ''}>新建空白方案槽（适合导入他人包）</option>
          <option value="clone" ${state.newSlotKind === 'clone' ? 'selected' : ''}>克隆当前槽位</option>
          <option value="baseline" ${state.newSlotKind === 'baseline' ? 'selected' : ''}>空白对照组（仅采数、不注入）</option>
        </select>
        <button class="btn primary sm" id="btn-confirm-create-slot">确认新建</button>
        <button class="btn sm" id="btn-cancel-create-slot">取消</button>
      </div>`
    : '';

  const renameForm = state.showRenameSlot
    ? `<div class="inline-form">
        <input class="input" id="inp-rename-slot" value="${esc(state.renameSlotVal)}" placeholder="输入新名称" />
        <button class="btn primary sm" id="btn-confirm-rename">保存</button>
        <button class="btn sm" id="btn-cancel-rename">取消</button>
      </div>`
    : '';

  return `${createForm}${renameForm}`;
}

function renderQualityChart(series, baselineQ) {
  if (!series || series.length === 0) {
    return `<div class="muted" style="padding:48px 0;text-align:center;">暂无大任务轨迹数据 · 执行编程、设计、建模或产品开发等 T3 大任务后自动开始记录</div>`;
  }
  const W = 460;
  const H = 180;
  const padL = 32;
  const padR = 14;
  const padT = 14;
  const padB = 26;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const n = series.length;
  const xAt = (i) => (n === 1 ? padL + plotW / 2 : padL + (i / (n - 1)) * plotW);
  const yAt = (v) => padT + plotH - (Math.max(0, Math.min(100, v)) / 100) * plotH;

  const rawPts = series.map((s, i) => `${xAt(i).toFixed(1)},${yAt(s.quality).toFixed(1)}`).join(' ');
  const maPts = series.map((s, i) => `${xAt(i).toFixed(1)},${yAt(s.ma5).toFixed(1)}`).join(' ');
  const areaPts = `${xAt(0).toFixed(1)},${(padT + plotH).toFixed(1)} ${maPts} ${xAt(n - 1).toFixed(1)},${(padT + plotH).toFixed(1)}`;
  const baseY = yAt(baselineQ ?? 72);

  const gridLines = [0, 25, 50, 75, 100]
    .map(
      (g) => `
      <line x1="${padL}" y1="${yAt(g)}" x2="${W - padR}" y2="${yAt(g)}" stroke="var(--border)" stroke-width="1" stroke-dasharray="${g === 0 ? '' : '3 3'}" />
      <text x="${padL - 6}" y="${yAt(g) + 4}" text-anchor="end" font-size="10" fill="var(--fg-3)">${g}</text>
    `,
    )
    .join('');

  const dots = series
    .map((s, i) => {
      const cx = xAt(i).toFixed(1);
      const cy = yAt(s.quality).toFixed(1);
      const fill =
        s.feedbackSource === 'explicit_++'
          ? 'var(--ok)'
          : s.feedbackSource === 'explicit_--' || s.feedbackSource === 'cancel_ai_fault'
            ? 'var(--err)'
            : 'var(--accent)';
      const r = s.feedbackSource.startsWith('explicit_') ? 4.5 : 3.2;
      return `<circle class="q-dot" data-idx="${i}" cx="${cx}" cy="${cy}" r="${r}" fill="${fill}" stroke="var(--bg)" stroke-width="1.2" style="cursor:pointer" />`;
    })
    .join('');

  return `
    <svg class="chart" viewBox="0 0 ${W} ${H}">
      ${gridLines}
      <line x1="${padL}" y1="${baseY.toFixed(1)}" x2="${W - padR}" y2="${baseY.toFixed(1)}" stroke="var(--warn)" stroke-width="1.2" stroke-dasharray="5 4" />
      <polygon points="${areaPts}" fill="var(--accent)" fill-opacity="0.11" />
      <polyline points="${rawPts}" fill="none" stroke="var(--fg-3)" stroke-opacity="0.45" stroke-width="1.3" />
      <polyline points="${maPts}" fill="none" stroke="var(--accent)" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" />
      ${dots}
      <text x="${padL}" y="${H - 6}" font-size="10" fill="var(--fg-3)">#1</text>
      <text x="${W - padR}" y="${H - 6}" text-anchor="end" font-size="10" fill="var(--fg-3)">#${n}（虚线=领域基线 ${baselineQ ?? 72}）</text>
    </svg>
  `;
}

// Chart Style C: Editorial Segmented Micro-Block Density Bars (ultra-clean, zero clutter, direct labels)
function computeMetricHeaderDelta(series, mode) {
  if (!series || series.length < 2) return '';
  const vals = series.map((s) => (mode === 'duration' ? s.durationSec : mode === 'tokens' ? s.totalTokens : s.cachePct));
  const first = vals[0];
  const last = vals[vals.length - 1];
  if (mode === 'cache') {
    const diff = Number((last - first).toFixed(1));
    if (Math.abs(diff) < 0.1) return '';
    const cls = diff > 0 ? 'delta-pos' : 'delta-neg';
    return `<span class="${cls}" style="font-size:11.5px;margin-left:8px;">${diff > 0 ? '+' : ''}${diff}%</span>`;
  }
  if (!first || first <= 0) return '';
  const pct = Math.round(((last - first) / first) * 100);
  if (pct === 0) return '';
  const cls = pct < 0 ? 'delta-pos' : 'delta-neg';
  const word = pct < 0 ? '降幅' : '变化';
  return `<span class="${cls}" style="font-size:11.5px;margin-left:8px;">${word} ${pct > 0 ? '+' : ''}${pct}%</span>`;
}

function renderMetricChart(series, mode) {
  if (!series || series.length === 0) {
    return `<div class="muted" style="padding:48px 0;text-align:center;">暂无耗时与 Token 数据</div>`;
  }
  // Display latest 12 episodes cleanly so segmented blocks always stay crisp & legible
  const visibleOffset = Math.max(0, series.length - 12);
  const viewSeries = series.slice(visibleOffset);
  const n = viewSeries.length;

  const W = 460;
  const H = 180;
  const padL = 26;
  const padR = 26;
  const baseY = 148;
  const topLimitY = 30;
  const maxTicks = 11;
  const tickH = 7;
  const tickGap = 3.2;
  const stepY = tickH + tickGap;
  const plotW = W - padL - padR;

  const vals = viewSeries.map((s) => (mode === 'duration' ? s.durationSec : mode === 'tokens' ? s.totalTokens : s.cachePct));
  const maxVal = mode === 'cache' ? 100 : Math.max(1, ...vals);
  const colW = Math.max(12, Math.min(28, (plotW / Math.max(1, n)) * 0.56));
  const xAt = (i) => (n === 1 ? padL + plotW / 2 : padL + colW / 2 + (i / (n - 1)) * Math.max(1, plotW - colW));

  const fmtVal = (v) =>
    mode === 'tokens' ? fmtTokens(Math.round(v)) : mode === 'cache' ? `${Math.round(v)}%` : `${Math.round(v)}s`;

  const baseColor = mode === 'duration' ? 'var(--amber)' : mode === 'tokens' ? 'var(--accent)' : 'var(--ok)';
  const firstVal = vals[0];
  const lastVal = vals[n - 1];
  const lastImproved = n >= 2 && (mode === 'cache' ? lastVal >= firstVal : lastVal <= firstVal);
  const showAllLabels = n <= 8;

  const columns = viewSeries
    .map((s, i) => {
      const origIdx = visibleOffset + i;
      const v = vals[i];
      const ratio = Math.max(0, Math.min(1, v / maxVal));
      const tickCount = v <= 0 ? 1 : Math.max(1, Math.min(maxTicks, Math.round(ratio * maxTicks)));
      const cx = xAt(i);
      const x = cx - colW / 2;
      const isLast = i === n - 1;
      const fill = isLast && lastImproved ? 'var(--ok)' : baseColor;
      const fillOp = isLast ? '0.92' : '0.78';

      const rects = [];
      for (let t = 0; t < tickCount; t++) {
        const y = baseY - (t + 1) * stepY + tickGap;
        if (y < topLimitY) break;
        rects.push(
          `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${colW.toFixed(1)}" height="${tickH}" rx="1.8" fill="${fill}" fill-opacity="${fillOp}" />`,
        );
      }

      const topY = Math.max(topLimitY, baseY - tickCount * stepY + tickGap);
      const shouldLabel = showAllLabels || i === 0 || isLast || v === Math.max(...vals);
      const labelColor = isLast && lastImproved ? 'var(--ok)' : 'var(--fg-2)';
      const labelWeight = isLast ? '600' : '500';
      const valText = shouldLabel
        ? `<text x="${cx.toFixed(1)}" y="${(topY - 7).toFixed(1)}" text-anchor="middle" font-size="${isLast ? '10' : '9.5'}" font-weight="${labelWeight}" fill="${labelColor}">${fmtVal(v)}</text>`
        : '';

      const xTickText =
        showAllLabels || i === 0 || isLast || i % 2 === 0
          ? `<text x="${cx.toFixed(1)}" y="${H - 12}" text-anchor="middle" font-size="10" fill="var(--fg-3)">#${s.idx}</text>`
          : '';

      // Full-column invisible hit target for smooth hover readout
      const hitRect = `<rect x="${(x - 4).toFixed(1)}" y="${(topLimitY - 12).toFixed(1)}" width="${(colW + 8).toFixed(1)}" height="${(baseY - topLimitY + 24).toFixed(1)}" fill="transparent" />`;

      return `<g class="m-bar" data-idx="${origIdx}" style="cursor:pointer">${hitRect}${rects.join('')}${valText}${xTickText}</g>`;
    })
    .join('');

  return `
    <svg class="chart" viewBox="0 0 ${W} ${H}">
      <line x1="${padL - 8}" y1="${baseY + 2}" x2="${W - padR + 8}" y2="${baseY + 2}" stroke="var(--border)" stroke-width="1" />
      ${columns}
    </svg>
  `;
}

function renderOverview(d) {
  const s = d.summary;
  const g = d.growth;
  const activeDom = d.domainProfiles.find((p) => p.domain === state.domain);
  const baselineQ = activeDom ? activeDom.baselineQ : 72;

  const populatedSlots = (d.profiles || []).filter((p) => p.episodeCount > 0);
  const abStrip =
    populatedSlots.length >= 2
      ? `<div style="margin-bottom:12px;">
          <div class="muted" style="font-size:11.5px;margin-bottom:6px;font-weight:600;">多槽位 A/B 实测对比</div>
          <div class="ab-grid">
            ${populatedSlots
              .map(
                (p) => `
                <div class="ab-card ${p.isActive ? 'active' : ''}">
                  <div style="font-weight:600;margin-bottom:4px;display:flex;align-items:center;gap:6px;"><span class="slot-dot" style="background:${p.mode === 'baseline' ? 'var(--warn)' : p.isActive ? 'var(--accent)' : 'var(--fg-3)'};opacity:1;"></span>${esc(p.name)} <span class="muted">(${p.episodeCount}次)</span></div>
                  <div class="mono" style="font-size:11.5px;color:var(--fg-2);">质量 <strong>${fmtNum(p.avgQuality, '分')}</strong> · 耗时 ${fmtNum(p.avgDurationSec, 's')} · Token ${fmtTokens(p.avgTotalTokens)}</div>
                </div>
              `,
              )
              .join('')}
          </div>
        </div>`
      : '';

  const growthBanner = g.available
    ? `<div class="growth-banner">
        <div>
          <span class="growth-dot"></span><strong>真实前后期成长对比</strong>
          <span class="muted">（前 ${g.earlyCount} 次 vs 近 ${g.recentCount} 次大任务）</span>
        </div>
        <div class="growth-deltas">
          <span>质量分 ${fmtDelta(g.qualityDeltaPts, ' 分')}</span>
          <span>返工率 ${fmtDelta(g.reworkDeltaPts, '%', true)}</span>
          <span>缓存命中 ${fmtDelta(g.cacheDeltaPts, '%')}</span>
        </div>
      </div>`
    : `<div class="growth-banner empty">
        <div>
          <span class="growth-dot"></span><strong>成长对比待解锁（当前槽位已记录 ${s.totalEpisodes} / 4 次大任务）</strong>
          <span class="muted"> · 正常跑前后端、建模、剪辑或产品开发等 T3 大任务，满 4 次自动生成前后期对比。</span>
        </div>
      </div>`;

  const metricHeaderDelta = computeMetricHeaderDelta(d.series, state.metricMode);
  const recentRows = [...(d.series || [])].reverse().slice(0, 5);
  const tc = d.storage?.tierCounts || { T1: 0, T2: 0, T3: 0 };
  const topRules = (d.experiences || [])
    .filter((x) => x.state === 'GOLDEN' || x.state === 'ACTIVE' || x.kind === 'PREFERENCE')
    .slice(0, 1);

  const recentListHtml =
    recentRows.length > 0
      ? `<div class="mini-list">
          ${recentRows
            .map(
              (r) => `
              <div class="mini-row" data-jump-tab="episodes" title="点击查看全部任务明细">
                <span class="mono muted">#${r.idx}</span>
                <span>${esc(DOMAIN_LABELS[r.domain] || r.domain)}</span>
                <span class="mini-prompt">${esc(r.promptPreview || '—')}</span>
                <span class="mono" style="text-align:right;"><strong>${r.quality}</strong>分</span>
                <span class="mono muted" style="text-align:right;">${r.durationSec}s</span>
                <span class="mini-badges">${renderFeedbackBadge(r.feedbackSource)}${r.reworked ? '<span class="badge avoid">返工</span>' : ''}</span>
              </div>
            `,
            )
            .join('')}
        </div>`
      : `<div class="muted" style="padding:28px 0;text-align:center;font-size:12px;">暂无大任务记录 · 运行 T3 大任务后自动展示最近动态</div>`;

  const domainBarsHtml = (d.domainProfiles || [])
    .map((p) => {
      const pct = Math.min(100, Math.round((p.labeledSamples / Math.max(1, p.targetSamples)) * 100));
      return `
        <div>
          <div class="dom-progress-head">
            <span><strong>${esc(DOMAIN_LABELS[p.domain] || p.domain)}</strong> <span class="muted" style="font-size:11px;">基线 ${p.baselineQ} 分 · ${p.episodeCount} 次任务</span></span>
            <span class="mono muted" style="font-size:11px;">AHP 样本 ${p.labeledSamples}/${p.targetSamples}</span>
          </div>
          <div class="slim-track"><div class="slim-fill ${pct >= 100 ? 'ok' : pct > 0 ? 'accent' : ''}" style="width:${Math.max(pct, p.episodeCount > 0 ? 8 : 0)}%"></div></div>
        </div>
      `;
    })
    .join('');

  const rulePulseHtml =
    topRules.length > 0
      ? `<div class="rule-pulse-box">
          <div style="display:flex;justify-content:space-between;align-items:center;">
            <span class="muted" style="font-size:11px;font-weight:500;">当前主力护航规则</span>
            <button class="link-btn" data-jump-tab="experiences">管理规则 ${SVG_ICONS.arrowRight}</button>
          </div>
          ${topRules
            .map((x) => {
              const kindCls = x.kind === 'PREFERENCE' ? 'pref' : x.kind === 'DO' ? 'do' : 'avoid';
              const kindLbl = x.kind === 'PREFERENCE' ? 'PREF' : x.kind;
              return `
                <div class="rule-pulse-item">
                  <span class="rule-pulse-title"><span class="badge ${kindCls}" style="margin-right:6px;">${kindLbl}</span>${esc(x.title || x.rule)}</span>
                  <span class="mono muted" style="flex-shrink:0;">胜率 ${x.winPct ?? '—'}%</span>
                </div>
              `;
            })
            .join('')}
        </div>`
      : '';

  return `
    ${abStrip}
    ${growthBanner}
    <div class="kpi-strip">
      <div class="kpi-cell">
        <div class="kpi-label">平均任务质量分 Q_geo</div>
        <div class="kpi-val">${fmtNum(s.avgQuality, ' 分')}</div>
        <div class="kpi-sub">${fmtDelta(g.qualityDeltaPts, ' 分')}</div>
      </div>
      <div class="kpi-cell">
        <div class="kpi-label">任务返工率</div>
        <div class="kpi-val">${fmtNum(s.reworkPct, '%')} <span class="kpi-inline-sub">一次交付 ${fmtNum(s.oneShotPct, '%')}</span></div>
        <div class="kpi-sub">共 ${s.totalEpisodes} 次大任务 · 待复盘 ${s.pendingRetrospectives}</div>
      </div>
      <div class="kpi-cell">
        <div class="kpi-label">平均任务耗时</div>
        <div class="kpi-val">${fmtNum(s.avgDurationSec, 's')}</div>
        <div class="kpi-sub">Hook 实测耗时 ${fmtNum(s.avgHookLatencyMs, 'ms')}</div>
      </div>
      <div class="kpi-cell">
        <div class="kpi-label">平均 Token / 缓存命中</div>
        <div class="kpi-val">${fmtTokens(s.avgTotalTokens)} <span class="kpi-inline-sub">(${fmtNum(s.avgCachePct, '%')})</span></div>
        <div class="kpi-sub">IWDB 注入均值 ${s.avgIwdbTokens} tok (${s.iwdbOverheadPct !== null ? `${s.iwdbOverheadPct}%` : '<0.5%'})</div>
      </div>
      <div class="kpi-cell">
        <div class="kpi-label">经验库状态机</div>
        <div class="kpi-val">${s.stateCounts.GOLDEN} <span class="kpi-inline-sub" style="color:var(--warn)">Golden</span> · ${s.stateCounts.ACTIVE} <span class="kpi-inline-sub" style="color:var(--ok)">Active</span></div>
        <div class="kpi-sub">试炼 ${s.stateCounts.CANDIDATE} · 自动淘汰 ${s.stateCounts.ARCHIVED}</div>
      </div>
    </div>

    <div class="chart-grid">
      <div class="card">
        <div class="chart-head">
          <h3 class="chart-title">任务质量成长曲线（实线 = 5 轮均线）</h3>
          <span class="muted" style="font-size:11px;">绿点 ++ · 红点 --</span>
        </div>
        ${renderQualityChart(d.series, baselineQ)}
        <div id="q-readout" class="chart-readout">${esc(state.hoverQ || '悬停或点击数据点查看该次任务详情')}</div>
      </div>

      <div class="card">
        <div class="chart-head">
          <h3 class="chart-title">耗时与 Token 消耗记录${metricHeaderDelta}</h3>
          <div class="pill-group">
            <button class="pill ${state.metricMode === 'duration' ? 'active' : ''}" data-metric="duration">耗时(s)</button>
            <button class="pill ${state.metricMode === 'tokens' ? 'active' : ''}" data-metric="tokens">Token</button>
            <button class="pill ${state.metricMode === 'cache' ? 'active' : ''}" data-metric="cache">缓存%</button>
          </div>
        </div>
        ${renderMetricChart(d.series, state.metricMode)}
        <div id="m-readout" class="chart-readout">${esc(state.hoverM || '悬停分段刻度柱查看单次大任务耗时、Token 与缓存命中详情')}</div>
      </div>
    </div>

    <div class="overview-bottom-grid">
      <div class="card">
        <div class="chart-head" style="margin-bottom:8px;">
          <h3 class="chart-title">最近大任务动态</h3>
          <button class="link-btn" data-jump-tab="episodes">查看全部 (${d.series.length}) ${SVG_ICONS.arrowRight}</button>
        </div>
        ${recentListHtml}
      </div>

      <div class="card">
        <div class="chart-head" style="margin-bottom:10px;">
          <h3 class="chart-title">路由分布与领域基线</h3>
          <button class="link-btn" data-jump-tab="weights">AHP 权重 ${SVG_ICONS.arrowRight}</button>
        </div>
        <div class="tier-strip">
          <div class="tier-cell"><div class="tier-label">T1 休眠</div><div class="tier-num">${tc.T1}</div></div>
          <div class="tier-cell"><div class="tier-label">T2 轻增益</div><div class="tier-num">${tc.T2}</div></div>
          <div class="tier-cell"><div class="tier-label">T3 评分</div><div class="tier-num">${tc.T3}</div></div>
        </div>
        <div class="dom-progress-list">${domainBarsHtml}</div>
        ${rulePulseHtml}
      </div>
    </div>
  `;
}

function renderEpisodes(d) {
  const rows = [...d.series].reverse();
  const trashRows = d.trashedEpisodes || [];
  const visibleIds = new Set(rows.map((r) => r.id));
  for (const id of Array.from(state.selectedEpisodeIds)) {
    if (!visibleIds.has(id)) state.selectedEpisodeIds.delete(id);
  }
  const visibleTrashIds = new Set(trashRows.map((r) => r.id));
  for (const id of Array.from(state.selectedTrashIds)) {
    if (!visibleTrashIds.has(id)) state.selectedTrashIds.delete(id);
  }

  const st = d.storage || {
    dbSizeKb: 0,
    detailedEpisodes: rows.length,
    trashedEpisodes: trashRows.length,
    trashedExperiences: 0,
    trashRetentionDays: 30,
    archivedEpisodes: 0,
    archivePeriods: 0,
    retentionDays: 90,
    maxDetailedEpisodes: 200,
    tierCounts: { T1: 0, T2: 0, T3: 0 },
  };
  const tc = st.tierCounts || { T1: 0, T2: 0, T3: 0 };

  const subSwitch = `
    <div class="pill-group">
      <button class="pill ${state.episodeSubView === 'active' ? 'active' : ''}" data-ep-view="active">活跃明细 (${rows.length})</button>
      <button class="pill ${state.episodeSubView === 'trash' ? 'active' : ''}" data-ep-view="trash">回收站 (${trashRows.length})</button>
    </div>
  `;

  const storageCard = `
    <div class="card" style="margin-top:12px;">
      <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:8px;">
        <div>
          <strong>存储健康、回收站与自动归档策略</strong>
          <div class="muted" style="font-size:11.5px;margin-top:2px;">
            当前 SQLite 体积 <span class="mono">${st.dbSizeKb} KB</span> · 活跃明细 <span class="mono">${st.detailedEpisodes}/${st.maxDetailedEpisodes}</span> 条 · 回收站 <span class="mono">${st.trashedEpisodes}</span> 条（默认保留 ${st.trashRetentionDays} 天后自动彻底清理）· 已月度归档 <span class="mono">${st.archivedEpisodes}</span> 条（超 ${st.retentionDays} 天自动汇总压缩）。
          </div>
        </div>
      </div>
      ${
        (d.archives || []).length > 0
          ? `<div style="margin-top:8px;display:flex;flex-wrap:wrap;gap:6px;">
              ${d.archives
                .slice(0, 8)
                .map(
                  (a) =>
                    `<span class="badge archived mono">${esc(a.period)} · ${esc(DOMAIN_LABELS[a.domain] || a.domain)} · ${a.episodeCount}次 · 均分${a.avgQuality ?? '—'}</span>`,
                )
                .join('')}
            </div>`
          : ''
      }
    </div>
  `;

  // === Sub-view B: Recycle Bin (Trash) ===
  if (state.episodeSubView === 'trash') {
    const selTrashCount = state.selectedTrashIds.size;
    const allTrashSelected = trashRows.length > 0 && selTrashCount === trashRows.length;

    const trashToolbar = `
      <div class="section-bar">
        <div class="section-bar-left">
          ${subSwitch}
          ${
            selTrashCount > 0
              ? `<button class="btn primary sm" id="btn-restore-selected">${SVG_ICONS.restore}<span>恢复选中 (${selTrashCount})</span></button>
                 <button class="btn danger sm" id="btn-purge-selected">${SVG_ICONS.close}<span>彻底删除选中 (${selTrashCount})</span></button>
                 <button class="btn sm" id="btn-clear-trash-sel">取消选择</button>`
              : `<span class="muted" style="font-size:12px;">回收站记录保留 <strong>${st.trashRetentionDays} 天</strong> 后自动彻底清除，也可随时单/多选恢复或永久删除</span>`
          }
        </div>
        <div class="section-bar-right">
          ${
            trashRows.length > 0
              ? state.confirmEmptyTrash
                ? `<button class="btn danger sm" id="btn-confirm-empty-trash">确认彻底清空全部 ${trashRows.length} 条？</button>
                   <button class="btn sm" id="btn-cancel-empty-trash">取消</button>`
                : `<button class="btn danger-ghost sm" id="btn-empty-trash">${SVG_ICONS.trash}<span>清空回收站</span></button>`
              : ''
          }
        </div>
      </div>
    `;

    if (trashRows.length === 0) {
      return `${trashToolbar}<div class="card muted" style="text-align:center;padding:36px;">回收站空空如也。从「活跃明细」删除的任务记录会先暂存在这里 ${st.trashRetentionDays} 天，随时可恢复或彻底删除。</div>${storageCard}`;
    }

    const trashBody = trashRows
      .map((r) => {
        const checked = state.selectedTrashIds.has(r.id);
        return `
        <tr class="${checked ? 'row-selected' : ''}">
          <td><input type="checkbox" data-trash-chk="${esc(r.id)}" ${checked ? 'checked' : ''} aria-label="选择回收站记录" /></td>
          <td class="mono muted">${esc(r.deletedShort)} <span class="badge archived">剩 ${r.daysLeft} 天</span></td>
          <td class="mono muted">${esc(r.dateShort)}</td>
          <td>${esc(DOMAIN_LABELS[r.domain] || r.domain)}</td>
          <td class="mono"><strong>${r.quality}</strong></td>
          <td class="mono">${r.durationSec}s · ${fmtTokens(r.totalTokens)}</td>
          <td>${renderFeedbackBadge(r.feedbackSource)}</td>
          <td class="wrap-cell muted">${esc(r.promptPreview || '—')}</td>
          <td>
            <div style="display:flex;gap:4px;">
              <button class="btn sm" data-restore-ep="${esc(r.id)}" title="恢复此条记录及对应统计">${SVG_ICONS.restore}<span>恢复</span></button>
              <button class="btn sm danger-ghost" data-purge-ep="${esc(r.id)}" title="彻底永久删除（不可恢复）">${SVG_ICONS.close}<span>彻底删</span></button>
            </div>
          </td>
        </tr>
      `;
      })
      .join('');

    return `
      ${trashToolbar}
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th><input type="checkbox" id="chk-trash-all" ${allTrashSelected ? 'checked' : ''} aria-label="全选回收站" /></th>
              <th>移入时间 / 剩余保留</th><th>原任务时间</th><th>领域</th><th>质量分</th><th>耗时 / Token</th><th>原反馈</th><th>任务摘要</th><th>操作</th>
            </tr>
          </thead>
          <tbody>${trashBody}</tbody>
        </table>
      </div>
      ${storageCard}
    `;
  }

  // === Sub-view A: Active Episodes ===
  const selectedCount = state.selectedEpisodeIds.size;
  const allSelected = rows.length > 0 && selectedCount === rows.length;

  const toolbar = `
    <div class="section-bar">
      <div class="section-bar-left">
        ${subSwitch}
        ${
          selectedCount > 0
            ? `<button class="btn danger sm" id="btn-del-selected">${SVG_ICONS.trash}<span>移入回收站 (${selectedCount})</span></button>
               <button class="btn sm" id="btn-clear-sel">取消选择</button>`
            : `<span class="muted" style="font-size:12px;">按轮路由：<strong>T1 休眠 ${tc.T1}</strong> · <strong>T2 轻增益 ${tc.T2}</strong> · <strong>T3 评分 ${tc.T3}</strong></span>`
        }
      </div>
      <div class="section-bar-right">
        <button class="btn sm" id="btn-run-archive" title="将超期明细汇总到月度归档表并清理过期回收站">
          ${SVG_ICONS.archive}<span>归档压缩 (${st.dbSizeKb} KB)</span>
        </button>
      </div>
    </div>
  `;

  if (rows.length === 0) {
    return `${toolbar}<div class="card muted" style="text-align:center;padding:36px;">当前方案槽暂无活跃 T3 大任务记录${trashRows.length > 0 ? `（回收站中有 ${trashRows.length} 条已删记录，可点击上方「回收站」查看或恢复）` : ''}。</div>${storageCard}`;
  }

  const body = rows
    .map((r) => {
      const checked = state.selectedEpisodeIds.has(r.id);
      return `
      <tr class="${checked ? 'row-selected' : ''}">
        <td><input type="checkbox" data-ep-chk="${esc(r.id)}" ${checked ? 'checked' : ''} aria-label="选择任务 #${r.idx}" /></td>
        <td class="mono">#${r.idx}</td>
        <td class="mono muted">${esc(r.dateShort)}</td>
        <td>${esc(DOMAIN_LABELS[r.domain] || r.domain)}${
          Array.isArray(r.secondaryDomains) && r.secondaryDomains.length > 0
            ? `<span class="badge composite">+${esc(r.secondaryDomains.map((x) => DOMAIN_LABELS[x] || x).join('/'))}</span>`
            : ''
        }</td>
        <td class="mono"><strong>${r.quality}</strong></td>
        <td class="mono muted">${r.subScores.user}/${r.subScores.ver}/${r.subScores.eff}/${r.subScores.stab}</td>
        <td class="mono">${r.durationSec}s</td>
        <td class="mono">${fmtTokens(r.totalTokens)} <span class="muted">(${r.cachePct}%)</span></td>
        <td class="mono muted">+${r.iwdbTokens}</td>
        <td class="mono">${r.toolCount} / <span style="color:${r.errorCount ? 'var(--err)' : 'inherit'}">${r.errorCount}</span> / ${r.thrashCount}</td>
        <td>${renderFeedbackBadge(r.feedbackSource)}${r.reworked ? ' <span class="badge avoid">返工</span>' : ''}</td>
        <td class="wrap-cell muted">${esc(r.promptPreview || '—')}</td>
        <td><button class="btn sm danger-ghost" data-del-ep="${esc(r.id)}" title="移入回收站（保留 ${st.trashRetentionDays} 天，可恢复或彻底删除）" aria-label="移入回收站">${SVG_ICONS.trash}</button></td>
      </tr>
    `;
    })
    .join('');

  return `
    ${toolbar}
    <div class="table-wrap">
      <table>
        <thead>
          <tr>
            <th><input type="checkbox" id="chk-ep-all" ${allSelected ? 'checked' : ''} aria-label="全选" /></th>
            <th>#</th><th>时间</th><th>领域</th><th>质量分</th><th>U/V/E/S</th><th>耗时</th>
            <th>总 Token (缓存%)</th><th>IWDB 注入</th><th>工具/报错/错修</th><th>反馈 / 返工</th><th>任务摘要</th><th>操作</th>
          </tr>
        </thead>
        <tbody>${body}</tbody>
      </table>
    </div>
    ${storageCard}
  `;
}

function renderExperiences(d) {
  const filters = ['ALL', 'GOLDEN', 'ACTIVE', 'CANDIDATE', 'PREF', 'ARCHIVED'];
  const prefCount = d.experiences.filter((e) => e.kind === 'PREFERENCE' && e.state !== 'ARCHIVED').length;
  const list = d.experiences.filter((e) => {
    if (state.expFilter === 'ALL') return true;
    if (state.expFilter === 'PREF') return e.kind === 'PREFERENCE' && e.state !== 'ARCHIVED';
    return e.state === state.expFilter;
  });
  const trashExps = d.trashedExperiences || [];
  const isNonDefault = d.activeProfile && d.activeProfile.id !== 'default';
  const trashDays = d.storage?.trashRetentionDays || 30;

  const visibleExpIds = new Set(list.map((e) => e.id));
  for (const id of Array.from(state.selectedExpIds)) {
    if (!visibleExpIds.has(id)) state.selectedExpIds.delete(id);
  }
  const visibleExpTrashIds = new Set(trashExps.map((e) => e.id));
  for (const id of Array.from(state.selectedExpTrashIds)) {
    if (!visibleExpTrashIds.has(id)) state.selectedExpTrashIds.delete(id);
  }

  const subSwitch = `
    <div class="pill-group">
      <button class="pill ${state.expSubView === 'active' ? 'active' : ''}" data-exp-view="active">活跃规则 (${d.experiences.length})</button>
      <button class="pill ${state.expSubView === 'trash' ? 'active' : ''}" data-exp-view="trash">规则回收站 (${trashExps.length})</button>
    </div>
  `;

  // === Sub-view B: Experience Recycle Bin ===
  if (state.expSubView === 'trash') {
    const selCnt = state.selectedExpTrashIds.size;
    const allSel = trashExps.length > 0 && selCnt === trashExps.length;

    const trashBar = `
      <div class="section-bar">
        <div class="section-bar-left">
          ${subSwitch}
          ${
            selCnt > 0
              ? `<button class="btn primary sm" id="btn-restore-exp-sel">${SVG_ICONS.restore}<span>恢复选中 (${selCnt})</span></button>
                 <button class="btn danger sm" id="btn-purge-exp-sel">${SVG_ICONS.close}<span>彻底删除选中 (${selCnt})</span></button>
                 <button class="btn sm" id="btn-clear-exp-trash-sel">取消选择</button>`
              : `<label class="chk" style="margin-left:4px;"><input type="checkbox" id="chk-exp-trash-all" ${allSel ? 'checked' : ''} ${trashExps.length === 0 ? 'disabled' : ''} /> 全选</label>
                 <span class="muted" style="font-size:12px;">保留 <strong>${trashDays} 天</strong> 后自动彻底清理，支持单/多选恢复或永久删除</span>`
          }
        </div>
        <div class="section-bar-right">
          ${
            trashExps.length > 0
              ? state.confirmEmptyExpTrash
                ? `<button class="btn danger sm" id="btn-confirm-empty-exp-trash">确认彻底清空全部 ${trashExps.length} 条？</button>
                   <button class="btn sm" id="btn-cancel-empty-exp-trash">取消</button>`
                : `<button class="btn danger-ghost sm" id="btn-empty-exp-trash">${SVG_ICONS.trash}<span>清空回收站</span></button>`
              : ''
          }
        </div>
      </div>
    `;

    if (trashExps.length === 0) {
      return `${trashBar}<div class="card muted" style="text-align:center;padding:34px;">规则回收站空空如也。删除的经验规则会暂存在这里 ${trashDays} 天，随时可恢复或彻底删除。</div>`;
    }

    const cards = trashExps
      .map((e) => {
        const checked = state.selectedExpTrashIds.has(e.id);
        const kindCls = e.kind === 'AVOID' ? 'avoid' : e.kind === 'PREFERENCE' ? 'pref' : 'do';
        return `
          <div class="exp-card ${checked ? 'card-selected' : ''}">
            <div class="exp-top">
              <div class="exp-title" style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                <input type="checkbox" data-exp-trash-chk="${esc(e.id)}" ${checked ? 'checked' : ''} aria-label="选择回收站规则" />
                <span class="badge ${kindCls}">${esc(e.kind)}</span>
                <span>${esc(e.title)}</span>
                <span class="badge archived">剩 ${e.daysLeft} 天</span>
              </div>
              <span class="mono muted">移入 ${esc(e.deletedShort)} · ${esc(DOMAIN_LABELS[e.domain] || e.domain)}</span>
            </div>
            <div class="exp-body"><strong>WHEN:</strong> ${esc(e.when)}</div>
            <div class="exp-body"><strong>RULE:</strong> ${esc(e.rule)}</div>
            ${e.verify ? `<div class="exp-body"><strong>VERIFY:</strong> ${esc(e.verify)}</div>` : ''}
            <div class="exp-actions">
              <button class="btn sm primary" data-restore-exp="${esc(e.id)}">${SVG_ICONS.restore}<span>恢复规则</span></button>
              <button class="btn sm danger-ghost" data-purge-exp="${esc(e.id)}">${SVG_ICONS.close}<span>彻底删除</span></button>
            </div>
          </div>
        `;
      })
      .join('');

    return `${trashBar}<div class="exp-list">${cards}</div>`;
  }

  // === Sub-view A: Active Experiences ===
  const selExpCnt = state.selectedExpIds.size;
  const allExpSel = list.length > 0 && selExpCnt === list.length;

  const filterBar = `
    <div class="section-bar">
      <div class="section-bar-left">
        ${subSwitch}
        <div class="pill-group">
          ${filters
            .map(
              (f) =>
                `<button class="pill ${state.expFilter === f ? 'active' : ''}" data-exp-filter="${f}">${
                  f === 'ALL'
                    ? `全部 (${d.experiences.length})`
                    : f === 'PREF'
                      ? `偏好 DNA (${prefCount})`
                      : `${f} (${d.summary.stateCounts[f] || 0})`
                }</button>`,
            )
            .join('')}
        </div>
      </div>
      <div class="section-bar-right">
        ${
          selExpCnt > 0
            ? `<button class="btn danger sm" id="btn-del-exp-sel">${SVG_ICONS.trash}<span>移入回收站 (${selExpCnt})</span></button>
               <button class="btn sm" id="btn-clear-exp-sel">取消选择</button>`
            : list.length > 0
              ? `<label class="chk"><input type="checkbox" id="chk-exp-all" ${allExpSel ? 'checked' : ''} /> 全选当前列表</label>`
              : ''
        }
      </div>
    </div>
  `;

  if (list.length === 0) {
    return `${filterBar}<div class="card muted" style="text-align:center;padding:30px;">该状态下暂无经验条目（可在「分享与方案」导入他人 <code>.md</code> 经验包）。</div>`;
  }

  const cards = list
    .map((e) => {
      const checked = state.selectedExpIds.has(e.id);
      const stateCls = e.state.toLowerCase();
      const kindCls = e.kind === 'AVOID' ? 'avoid' : e.kind === 'PREFERENCE' ? 'pref' : 'do';
      const liftText = e.lift === null ? 'n/a' : `${e.lift >= 0 ? '+' : ''}${e.lift}`;
      const liftCls = e.lift === null ? '' : e.lift >= 0 ? 'delta-pos' : 'delta-neg';
      return `
        <div class="exp-card ${checked ? 'card-selected' : ''}">
          <div class="exp-top">
            <div class="exp-title" style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
              <input type="checkbox" data-exp-chk="${esc(e.id)}" ${checked ? 'checked' : ''} aria-label="选择规则" />
              <span class="badge ${stateCls}">${e.state}</span>
              <span class="badge ${kindCls}">${e.kind}</span>
              <span>${esc(e.title)}</span>
              ${e.pinned ? '<span class="badge golden">PIN</span>' : ''}
            </div>
            <span class="mono muted">[${esc(e.id)}] · ${esc(DOMAIN_LABELS[e.domain] || e.domain)} · ${esc(e.origin)}</span>
          </div>
          <div class="exp-body"><strong>WHEN:</strong> ${esc(e.when)}</div>
          <div class="exp-body"><strong>RULE:</strong> ${esc(e.rule)}</div>
          ${e.verify ? `<div class="exp-body"><strong>VERIFY:</strong> ${esc(e.verify)}</div>` : ''}
          <div class="exp-meta">
            <span>胜率 <strong>${e.winPct}%</strong></span>
            <span>Wilson 下界 <strong>${e.wilsonPct}%</strong></span>
            <span>因果 Lift <strong class="${liftCls}">${liftText}</strong></span>
            ${e.reworkPct !== null && e.reworkPct !== undefined ? `<span>命中返工率 <strong>${e.reworkPct}%</strong></span>` : ''}
            <span>曝光 ${e.exposures} 次 / 独立会话 ${e.sessions}</span>
          </div>
          <div class="exp-actions">
            <button class="btn sm" data-act="upvote" data-id="${esc(e.id)}">${SVG_ICONS.up}<span>加权</span></button>
            <button class="btn sm" data-act="downvote" data-id="${esc(e.id)}">${SVG_ICONS.down}<span>降权</span></button>
            <button class="btn sm" data-act="${e.pinned ? 'unpin' : 'pin'}" data-id="${esc(e.id)}">${SVG_ICONS.pin}<span>${e.pinned ? '取消置顶' : '置顶 Golden'}</span></button>
            <button class="btn sm" data-act="${e.state === 'ARCHIVED' ? 'activate' : 'archive'}" data-id="${esc(e.id)}">${SVG_ICONS.archive}<span>${e.state === 'ARCHIVED' ? '恢复启用' : '暂停启用'}</span></button>
            ${isNonDefault ? `<button class="btn sm" data-copy-main="${esc(e.id)}">${SVG_ICONS.copy}<span>复制到主力槽</span></button>` : ''}
            <button class="btn sm danger-ghost" data-del-exp="${esc(e.id)}" title="移入规则回收站（保留 ${trashDays} 天）">${SVG_ICONS.trash}<span>移入回收站</span></button>
          </div>
        </div>
      `;
    })
    .join('');

  return `${filterBar}<div class="exp-list">${cards}</div>`;
}

function renderWeights(d) {
  const cards = d.domainProfiles
    .map((p) => {
      const cw = p.currentWeights;
      const aw = p.ahpPrior;
      const pct = Math.min(100, Math.round((p.labeledSamples / p.targetSamples) * 100));
      return `
        <div class="card">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;">
            <strong>${esc(DOMAIN_LABELS[p.domain] || p.domain)} (${esc(p.domain)})</strong>
            <span class="badge ${p.adaptiveActive ? 'active' : 'candidate'}">${p.adaptiveActive ? '自适应校准中' : `AHP 先验 (${p.labeledSamples}/${p.targetSamples})`}</span>
          </div>
          <div class="muted" style="font-size:11.5px;">AHP 一致性 CR = <span class="mono">${p.cr}</span> · 当前基线 <span class="mono">${p.baselineQ} 分</span> · 大任务 ${p.episodeCount} 次</div>

          <div style="margin-top:10px;font-size:11.5px;">当前生效权重</div>
          <div class="bar-track">
            <div class="seg-user" style="width:${(cw.user * 100).toFixed(1)}%"></div>
            <div class="seg-ver" style="width:${(cw.ver * 100).toFixed(1)}%"></div>
            <div class="seg-eff" style="width:${(cw.eff * 100).toFixed(1)}%"></div>
            <div class="seg-stab" style="width:${(cw.stab * 100).toFixed(1)}%"></div>
          </div>
          <div class="legend-row mono">
            <span><i class="dot seg-user"></i>对齐 ${(cw.user * 100).toFixed(1)}%</span>
            <span><i class="dot seg-ver"></i>验收 ${(cw.ver * 100).toFixed(1)}%</span>
            <span><i class="dot seg-eff"></i>效率 ${(cw.eff * 100).toFixed(1)}%</span>
            <span><i class="dot seg-stab"></i>稳定 ${(cw.stab * 100).toFixed(1)}%</span>
          </div>

          <div class="muted mono" style="margin-top:8px;font-size:11px;">
            AHP 初始参考: ${(aw.user * 100).toFixed(1)}% / ${(aw.ver * 100).toFixed(1)}% / ${(aw.eff * 100).toFixed(1)}% / ${(aw.stab * 100).toFixed(1)}%
          </div>
          <div style="margin-top:8px;font-size:11px;" class="muted">
            校准样本进度：${pct}%（满 20 条反馈启动贝叶斯收缩）
          </div>
          <div class="bar-track" style="height:6px;">
            <div class="seg-ver" style="width:${pct}%"></div>
          </div>
        </div>
      `;
    })
    .join('');

  return `
    <div class="card" style="margin-bottom:12px;">
      <strong>核心数学模型：M1 加权几何平均 + 置信度掩码重归一化</strong>
      <div class="muted" style="margin-top:4px;font-size:12px;">
        采用加权几何平均 <code>Q = Π (S_i + 0.01)^w̃_i - 0.01</code> 平滑惩罚短板；每个方案槽独立演化自己的权重与基线，导出 <code>.md</code> 经验包时可一并分享权重。
      </div>
    </div>
    <div class="weight-grid">${cards}</div>
  `;
}

function renderShareTab(d) {
  const settings = d.settings || {};
  const nonDefaultSlots = (d.profiles || []).filter((p) => !p.isDefault && p.mode !== 'baseline');
  const preview = state.importPreview;

  const previewHtml = preview
    ? `<div class="preview-box">
        <div style="font-weight:700;margin-bottom:4px;">
          已解析：<code>${esc(state.importFileName || state.importPathInput || '经验包')}</code>（${esc(preview.format)}）
        </div>
        <div class="muted" style="margin-bottom:6px;">
          包含 <strong>${preview.ruleCount}</strong> 条规则 · 领域：${esc((preview.domains || []).join(', ') || '通用')} ·
          数学权重：<strong>${preview.hasWeights ? '已包含（可勾选应用）' : '未包含'}</strong>
        </div>
        ${preview.previewItems.map((it) => `<div style="font-size:11.5px;">• [${esc(it.kind)}] ${esc(it.title)}</div>`).join('')}
      </div>`
    : '';

  return `
    <div class="guide-grid">
      <!-- 1. Export Directory -->
      <div class="card">
        <h3 class="chart-title" style="margin-bottom:6px;">1. 统一导出目录（看板与 CLI 导出同步生效）</h3>
        <div class="muted" style="font-size:12px;margin-bottom:8px;">
          默认直接导出到你的下载文件夹；在此修改保存后，所有看板导出（经验包与 Benchmark）及 CLI 命令都会自动写入该目录。
        </div>
        <div class="form-row">
          <input class="input wide mono" id="inp-export-dir" value="${esc(state.exportDirDraft || settings.exportDir || '')}" placeholder="~/Downloads" />
          <button class="btn primary" id="btn-save-export-dir">保存目录</button>
          <button class="btn sm" id="btn-dir-downloads">下载文件夹</button>
          <button class="btn sm" id="btn-dir-desktop">桌面</button>
        </div>
      </div>

      <!-- 2. Export Experience Pack (.md) -->
      <div class="card">
        <h3 class="chart-title" style="margin-bottom:6px;">2. 导出当前方案槽为脱敏 <code>.md</code> 经验包</h3>
        <div class="muted" style="font-size:12px;margin-bottom:8px;">
          导出的 <code>iwdb-pack-&lt;domain&gt;-&lt;date&gt;.md</code> 既可直接阅读分享，也可直接被他人一键导入。5 层隐私扫描自动拦截私有项目、路径、密钥、邮箱与 SQLite 数据。
        </div>
        <div class="form-row">
          <select class="select" id="sel-export-domain">
            ${['all', 'golden', 'coding', 'creative', 'product']
              .map((dom) => `<option value="${dom}" ${state.exportDomain === dom ? 'selected' : ''}>${DOMAIN_LABELS[dom]}</option>`)
              .join('')}
          </select>
          <label class="chk"><input type="checkbox" id="chk-export-weights" ${state.exportIncludeWeights ? 'checked' : ''} /> 附带 3 领域数学权重（0 隐私）</label>
          <label class="chk"><input type="checkbox" id="chk-export-seeds" ${state.exportIncludeSeeds ? 'checked' : ''} /> 包含未曝光初始种子</label>
          <button class="btn primary" id="btn-export-pack">${SVG_ICONS.export}<span>导出 .md 经验包</span></button>
        </div>
      </div>

      <!-- 3. Import Experience Pack (.md) -->
      <div class="card">
        <h3 class="chart-title" style="margin-bottom:6px;">3. 导入他人分享的 <code>.md</code> 经验包</h3>
        <div class="muted" style="font-size:12px;margin-bottom:8px;">
          直接选择导出的 <code>.md</code> 文件（或填写本地路径），可选择<strong>增量追加到当前槽</strong>，或<strong>装入独立预设槽无污染试跑</strong>！
        </div>
        <div class="form-row">
          <input type="file" id="inp-import-file" accept=".md,.txt" style="font-size:12px;" />
          <span class="muted">或</span>
          <input class="input wide mono" id="inp-import-path" value="${esc(state.importPathInput)}" placeholder="粘贴本地 .md 文件绝对路径" />
          <button class="btn" id="btn-preview-pack">解析预览</button>
        </div>
        ${previewHtml}
        <div class="form-row">
          <label class="chk">
            <input type="radio" name="imp-mode" value="append" ${state.importMode === 'append' ? 'checked' : ''} />
            <strong>模式 A：增量追加到当前槽</strong>（去重 · CANDIDATE 试炼 · 保原规则）
          </label>
          <label class="chk">
            <input type="radio" name="imp-mode" value="slot" ${state.importMode === 'slot' ? 'checked' : ''} />
            <strong>模式 B：装入独立预设槽</strong>（立即 ACTIVE 生效 · 不碰主力槽）
          </label>
        </div>
        ${
          state.importMode === 'slot'
            ? `<div class="inline-form">
                <span class="muted" style="font-size:12px;">目标槽位：</span>
                <select class="select" id="sel-import-target">
                  ${nonDefaultSlots.map((p) => `<option value="${esc(p.id)}" ${state.importTargetSlot === p.id ? 'selected' : ''}>${esc(p.name)} (${p.id})</option>`).join('')}
                  <option value="__new__" ${state.importTargetSlot === '__new__' ? 'selected' : ''}>+ 自动新建测试槽</option>
                </select>
                ${
                  state.importTargetSlot === '__new__'
                    ? `<input class="input" id="inp-import-new-slot" value="${esc(state.importNewSlotName)}" placeholder="新槽名称（如：老鸟前端包）" />`
                    : `<label class="chk"><input type="checkbox" id="chk-import-replace" ${state.importReplaceTarget ? 'checked' : ''} /> 清空该测试槽旧规则后导入</label>`
                }
              </div>`
            : ''
        }
        <div class="form-row">
          <label class="chk">
            <input type="checkbox" id="chk-import-weights" ${state.importApplyWeights ? 'checked' : ''} />
            同时应用该 <code>.md</code> 包内的领域数学权重
          </label>
          <button class="btn primary" id="btn-run-import" ${state.importContent || state.importPathInput.trim() ? '' : 'disabled'}>${SVG_ICONS.import}<span>确认导入经验包</span></button>
        </div>
      </div>

      <!-- 4. Benchmark Export & Quick Guide -->
      <div class="card">
        <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:8px;margin-bottom:8px;">
          <h3 class="chart-title">4. 导出实测 Benchmark 数据 & 速查手册</h3>
          <div style="display:flex;gap:6px;flex-wrap:wrap;">
            <button class="btn sm" id="btn-export-csv">导出 CSV 实测表</button>
            <button class="btn sm" id="btn-export-json">导出 JSON 报告</button>
            <button class="btn sm" id="btn-reshow-onboard">重新弹出首次引导</button>
          </div>
        </div>
        <div class="table-wrap">
          <table>
            <thead><tr><th>入口 / 手势 / 指令</th><th>说明</th></tr></thead>
            <tbody>
              <tr><td><strong>左侧栏「IWDB」</strong></td><td class="wrap-cell">一键开关 IWDB、切换多方案槽、查看真实增长趋势、管理任务与规则双回收站、导出/导入 <code>.md</code> 经验包</td></tr>
              <tr><td><code>++</code> / <code>--</code> 或自然语言打分</td><td class="wrap-cell">消息开头 <code>++</code>/<code>--</code>（支持无空格 <code>++nice...</code>）或直接说「打 90 分 / 做得很好 / 方向不对」，给上轮 T3 大任务打分归因</td></tr>
              <tr><td><code>/iwdb-retro</code></td><td class="wrap-cell">让 AI 对近期高价值 T3 大任务做交互式深度复盘，提炼真正可复用的工程/创作方法论</td></tr>
              <tr><td><code>/iwdb-consolidate</code></td><td class="wrap-cell">让 AI 语义合并冗余规则为高密度复合准则，并审视晋升与淘汰清单</td></tr>
              <tr><td><code>/iwdb-help</code></td><td class="wrap-cell">在对话中随时唤出本速查手册</td></tr>
            </tbody>
          </table>
        </div>
      </div>

      <!-- 5. Reset Current Profile Slot to Factory Initial State (9 Built-in Seeds) -->
      <div class="card">
        <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:10px;">
          <div>
            <h3 class="chart-title">5. 重置当前方案槽（恢复初始状态）</h3>
            <div class="muted" style="font-size:11.5px;margin-top:3px;">
              清空当前方案槽「<strong>${esc(d.activeProfile?.name || '主力槽')}</strong>」的所有任务记录、双回收站、月度归档与自增经验，恢复 AHP 初始权重并仅保留 9 条内置初始经验（不影响其他方案槽）。
            </div>
          </div>
          <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
            ${
              state.confirmResetProfile
                ? `<span style="font-size:11.5px;color:var(--err);font-weight:600;">二次确认：此操作不可撤销</span>
                   <button class="btn danger sm" id="btn-confirm-reset-profile">确认永久重置</button>
                   <button class="btn sm" id="btn-cancel-reset-profile">取消</button>`
                : `<button class="btn danger-ghost sm" id="btn-reset-profile">${SVG_ICONS.reset}<span>重置为初始状态</span></button>`
            }
          </div>
        </div>
      </div>
    </div>
  `;
}

function render() {
  const root = document.getElementById('app');
  if (!root) return;

  if (state.loading && !state.data) {
    root.innerHTML = `<div class="wrap"><div class="card muted" style="text-align:center;padding:40px;">正在加载 IWDB 进化数据...</div></div>`;
    return;
  }
  if (state.error && !state.data) {
    root.innerHTML = `<div class="wrap"><div class="card" style="color:var(--err);">加载失败：${esc(state.error)} <button class="btn sm" id="btn-retry" style="margin-left:8px;">重试</button></div></div>`;
    document.getElementById('btn-retry')?.addEventListener('click', fetchDashboardData);
    return;
  }

  const d = state.data;
  const tabContent =
    state.tab === 'overview'
      ? renderOverview(d)
      : state.tab === 'episodes'
        ? renderEpisodes(d)
        : state.tab === 'experiences'
          ? renderExperiences(d)
          : state.tab === 'weights'
            ? renderWeights(d)
            : renderShareTab(d);

  const isEnabled = d.settings?.enabled !== false;
  const curTheme = getEffectiveTheme();

  root.innerHTML = `
    ${renderOnboardingModal(d)}
    <div class="wrap">
      <div class="header">
        <div class="brand">
          ${renderLogoSvg(32)}
          <div>
            <h1 class="title">IWDB</h1>
            <p class="subtitle">T1/T2/T3 按轮分级 · 质量与返工实测</p>
          </div>
        </div>
        ${renderProfileCluster(d)}
        <div class="controls">
          <button class="master-toggle ${isEnabled ? 'on' : 'off'}" id="btn-toggle-enabled" title="一键开启或暂停 IWDB（下一轮对话即时生效）">
            <span class="toggle-track"><span class="toggle-knob"></span></span>
            <span>${isEnabled ? 'IWDB 已开启' : 'IWDB 已暂停'}</span>
          </button>
          <button class="icon-btn sq" id="btn-toggle-theme" title="${curTheme === 'dark' ? '切换至浅色模式' : '切换至暗色模式'}" aria-label="切换黑/白主题">
            ${curTheme === 'dark' ? SVG_ICONS.sun : SVG_ICONS.moon}
          </button>
          <button class="icon-btn" id="btn-refresh" title="刷新看板数据">
            ${SVG_ICONS.refresh}<span>刷新</span>
          </button>
        </div>
      </div>

      ${renderProfileDrawers()}

      ${
        !isEnabled
          ? `<div class="paused-banner">${SVG_ICONS.pause}<span><strong>IWDB 当前已暂停</strong>：所有对话保持 0 介入、0 规则注入、0 计分。点击右上角开关即可随时恢复护航。</span></div>`
          : ''
      }

      <div class="nav-row">
        <div class="tabs">
          <button class="tab ${state.tab === 'overview' ? 'active' : ''}" data-tab="overview">${SVG_ICONS.tabOverview}<span>成长总览</span></button>
          <button class="tab ${state.tab === 'episodes' ? 'active' : ''}" data-tab="episodes">${SVG_ICONS.tabEpisodes}<span>任务明细</span><span class="tab-count">(${d.series.length})</span></button>
          <button class="tab ${state.tab === 'experiences' ? 'active' : ''}" data-tab="experiences">${SVG_ICONS.tabExperiences}<span>经验与增益</span><span class="tab-count">(${d.experiences.length})</span></button>
          <button class="tab ${state.tab === 'weights' ? 'active' : ''}" data-tab="weights">${SVG_ICONS.tabWeights}<span>AHP 权重</span></button>
          <button class="tab ${state.tab === 'share' ? 'active' : ''}" data-tab="share">${SVG_ICONS.tabShare}<span>分享与方案</span></button>
        </div>
        <div class="filters-group">
          <div class="pill-group">
            ${['all', 'coding', 'creative', 'product']
              .map((dom) => `<button class="pill ${state.domain === dom ? 'active' : ''}" data-dom="${dom}">${DOMAIN_LABELS[dom]}</button>`)
              .join('')}
          </div>
          <div class="pill-group">
            ${[
              [0, '全部'],
              [7, '7天'],
              [30, '30天'],
            ]
              .map(([days, label]) => `<button class="pill ${state.rangeDays === days ? 'active' : ''}" data-days="${days}">${label}</button>`)
              .join('')}
          </div>
        </div>
      </div>

      ${state.toast ? `<div class="toast"><span>${esc(state.toast)}</span><button class="btn sm" id="btn-close-toast" aria-label="关闭提示">${SVG_ICONS.close}</button></div>` : ''}

      ${tabContent}
    </div>
  `;

  // Theme switch
  document.getElementById('btn-toggle-theme')?.addEventListener('click', toggleUserTheme);

  // Onboarding modal dismiss
  document.getElementById('btn-dismiss-onboard')?.addEventListener('click', dismissOnboarding);

  // Profile bar bindings
  root.querySelectorAll('[data-switch-slot]').forEach((el) =>
    el.addEventListener('click', () => switchProfile(el.dataset.switchSlot)),
  );
  document.getElementById('btn-toggle-create-slot')?.addEventListener('click', () => {
    state.showCreateSlot = !state.showCreateSlot;
    state.showRenameSlot = false;
    render();
  });
  document.getElementById('inp-new-slot-name')?.addEventListener('input', (e) => {
    state.newSlotName = e.target.value;
  });
  document.getElementById('sel-new-slot-kind')?.addEventListener('change', (e) => {
    state.newSlotKind = e.target.value;
  });
  document.getElementById('btn-confirm-create-slot')?.addEventListener('click', createSlot);
  document.getElementById('btn-cancel-create-slot')?.addEventListener('click', () => {
    state.showCreateSlot = false;
    render();
  });
  document.getElementById('btn-toggle-rename-slot')?.addEventListener('click', () => {
    state.showRenameSlot = !state.showRenameSlot;
    state.showCreateSlot = false;
    state.renameSlotVal = d.activeProfile?.name || '';
    render();
  });
  document.getElementById('inp-rename-slot')?.addEventListener('input', (e) => {
    state.renameSlotVal = e.target.value;
  });
  document.getElementById('btn-confirm-rename')?.addEventListener('click', renameActiveSlot);
  document.getElementById('btn-cancel-rename')?.addEventListener('click', () => {
    state.showRenameSlot = false;
    render();
  });
  document.getElementById('btn-delete-slot')?.addEventListener('click', () => {
    state.confirmDeleteSlot = true;
    state.showCreateSlot = false;
    state.showRenameSlot = false;
    render();
  });
  document.getElementById('btn-cancel-delete-slot')?.addEventListener('click', () => {
    state.confirmDeleteSlot = false;
    render();
  });
  document.getElementById('btn-confirm-delete-slot')?.addEventListener('click', deleteActiveSlot);

  // Core tabs & filters
  root.querySelectorAll('[data-tab]').forEach((el) =>
    el.addEventListener('click', () => {
      state.tab = el.dataset.tab;
      render();
    }),
  );
  root.querySelectorAll('[data-jump-tab]').forEach((el) =>
    el.addEventListener('click', () => {
      state.tab = el.dataset.jumpTab;
      render();
    }),
  );
  root.querySelectorAll('[data-dom]').forEach((el) =>
    el.addEventListener('click', () => {
      state.domain = el.dataset.dom;
      fetchDashboardData();
    }),
  );
  root.querySelectorAll('[data-days]').forEach((el) =>
    el.addEventListener('click', () => {
      state.rangeDays = Number(el.dataset.days);
      fetchDashboardData();
    }),
  );
  root.querySelectorAll('[data-metric]').forEach((el) =>
    el.addEventListener('click', () => {
      state.metricMode = el.dataset.metric;
      render();
    }),
  );
  root.querySelectorAll('[data-exp-filter]').forEach((el) =>
    el.addEventListener('click', () => {
      state.expFilter = el.dataset.expFilter;
      render();
    }),
  );
  root.querySelectorAll('[data-act]').forEach((el) =>
    el.addEventListener('click', () => applyExpAction(el.dataset.id, el.dataset.act)),
  );
  root.querySelectorAll('[data-copy-main]').forEach((el) =>
    el.addEventListener('click', () => copyRuleToMain(el.dataset.copyMain)),
  );

  document.getElementById('btn-toggle-enabled')?.addEventListener('click', toggleIwdbEnabled);
  document.getElementById('btn-refresh')?.addEventListener('click', fetchDashboardData);
  document.getElementById('btn-run-archive')?.addEventListener('click', runMaintenanceNow);

  // Experience sub-view & Recycle Bin bindings
  root.querySelectorAll('[data-exp-view]').forEach((el) =>
    el.addEventListener('click', () => {
      state.expSubView = el.dataset.expView;
      state.confirmEmptyExpTrash = false;
      render();
    }),
  );
  document.getElementById('chk-exp-all')?.addEventListener('change', (e) => {
    const visible = d.experiences.filter((x) => state.expFilter === 'ALL' || x.state === state.expFilter);
    if (e.target.checked) {
      for (const x of visible) state.selectedExpIds.add(x.id);
    } else {
      state.selectedExpIds.clear();
    }
    render();
  });
  root.querySelectorAll('[data-exp-chk]').forEach((el) =>
    el.addEventListener('change', (e) => {
      const id = el.dataset.expChk;
      if (e.target.checked) state.selectedExpIds.add(id);
      else state.selectedExpIds.delete(id);
      render();
    }),
  );
  document.getElementById('btn-del-exp-sel')?.addEventListener('click', () =>
    deleteSelectedExperiences(Array.from(state.selectedExpIds)),
  );
  document.getElementById('btn-clear-exp-sel')?.addEventListener('click', () => {
    state.selectedExpIds.clear();
    render();
  });
  root.querySelectorAll('[data-del-exp]').forEach((el) =>
    el.addEventListener('click', () => deleteSelectedExperiences([el.dataset.delExp])),
  );

  document.getElementById('chk-exp-trash-all')?.addEventListener('change', (e) => {
    if (e.target.checked) {
      for (const x of d.trashedExperiences || []) state.selectedExpTrashIds.add(x.id);
    } else {
      state.selectedExpTrashIds.clear();
    }
    render();
  });
  root.querySelectorAll('[data-exp-trash-chk]').forEach((el) =>
    el.addEventListener('change', (e) => {
      const id = el.dataset.expTrashChk;
      if (e.target.checked) state.selectedExpTrashIds.add(id);
      else state.selectedExpTrashIds.delete(id);
      render();
    }),
  );
  document.getElementById('btn-restore-exp-sel')?.addEventListener('click', () =>
    restoreSelectedExpTrash(Array.from(state.selectedExpTrashIds)),
  );
  document.getElementById('btn-purge-exp-sel')?.addEventListener('click', () =>
    purgeSelectedExpTrash(Array.from(state.selectedExpTrashIds), false),
  );
  document.getElementById('btn-clear-exp-trash-sel')?.addEventListener('click', () => {
    state.selectedExpTrashIds.clear();
    render();
  });
  root.querySelectorAll('[data-restore-exp]').forEach((el) =>
    el.addEventListener('click', () => restoreSelectedExpTrash([el.dataset.restoreExp])),
  );
  root.querySelectorAll('[data-purge-exp]').forEach((el) =>
    el.addEventListener('click', () => purgeSelectedExpTrash([el.dataset.purgeExp], false)),
  );
  document.getElementById('btn-empty-exp-trash')?.addEventListener('click', () => {
    state.confirmEmptyExpTrash = true;
    render();
  });
  document.getElementById('btn-cancel-empty-exp-trash')?.addEventListener('click', () => {
    state.confirmEmptyExpTrash = false;
    render();
  });
  document.getElementById('btn-confirm-empty-exp-trash')?.addEventListener('click', () => purgeSelectedExpTrash([], true));

  // Episode sub-view switch (Active vs Recycle Bin)
  root.querySelectorAll('[data-ep-view]').forEach((el) =>
    el.addEventListener('click', () => {
      state.episodeSubView = el.dataset.epView;
      state.confirmEmptyTrash = false;
      render();
    }),
  );

  // Episode single/multi-select & move-to-trash bindings
  document.getElementById('chk-ep-all')?.addEventListener('change', (e) => {
    if (e.target.checked) {
      for (const s of d.series) state.selectedEpisodeIds.add(s.id);
    } else {
      state.selectedEpisodeIds.clear();
    }
    render();
  });
  root.querySelectorAll('[data-ep-chk]').forEach((el) =>
    el.addEventListener('change', (e) => {
      const id = el.dataset.epChk;
      if (e.target.checked) state.selectedEpisodeIds.add(id);
      else state.selectedEpisodeIds.delete(id);
      render();
    }),
  );
  document.getElementById('btn-del-selected')?.addEventListener('click', () =>
    deleteSelectedEpisodes(Array.from(state.selectedEpisodeIds)),
  );
  document.getElementById('btn-clear-sel')?.addEventListener('click', () => {
    state.selectedEpisodeIds.clear();
    render();
  });
  root.querySelectorAll('[data-del-ep]').forEach((el) =>
    el.addEventListener('click', () => deleteSelectedEpisodes([el.dataset.delEp])),
  );

  // Recycle Bin single/multi-select restore & permanent purge bindings
  document.getElementById('chk-trash-all')?.addEventListener('change', (e) => {
    if (e.target.checked) {
      for (const t of d.trashedEpisodes || []) state.selectedTrashIds.add(t.id);
    } else {
      state.selectedTrashIds.clear();
    }
    render();
  });
  root.querySelectorAll('[data-trash-chk]').forEach((el) =>
    el.addEventListener('change', (e) => {
      const id = el.dataset.trashChk;
      if (e.target.checked) state.selectedTrashIds.add(id);
      else state.selectedTrashIds.delete(id);
      render();
    }),
  );
  document.getElementById('btn-restore-selected')?.addEventListener('click', () =>
    restoreSelectedTrash(Array.from(state.selectedTrashIds)),
  );
  document.getElementById('btn-purge-selected')?.addEventListener('click', () =>
    purgeSelectedTrash(Array.from(state.selectedTrashIds), false),
  );
  document.getElementById('btn-clear-trash-sel')?.addEventListener('click', () => {
    state.selectedTrashIds.clear();
    render();
  });
  root.querySelectorAll('[data-restore-ep]').forEach((el) =>
    el.addEventListener('click', () => restoreSelectedTrash([el.dataset.restoreEp])),
  );
  root.querySelectorAll('[data-purge-ep]').forEach((el) =>
    el.addEventListener('click', () => purgeSelectedTrash([el.dataset.purgeEp], false)),
  );
  document.getElementById('btn-empty-trash')?.addEventListener('click', () => {
    state.confirmEmptyTrash = true;
    render();
  });
  document.getElementById('btn-cancel-empty-trash')?.addEventListener('click', () => {
    state.confirmEmptyTrash = false;
    render();
  });
  document.getElementById('btn-confirm-empty-trash')?.addEventListener('click', () => purgeSelectedTrash([], true));

  document.getElementById('btn-close-toast')?.addEventListener('click', () => {
    state.toast = '';
    render();
  });

  // Share & Pack Tab bindings
  document.getElementById('inp-export-dir')?.addEventListener('input', (e) => {
    state.exportDirDraft = e.target.value;
  });
  document.getElementById('btn-save-export-dir')?.addEventListener('click', () => saveExportDir(state.exportDirDraft));
  document.getElementById('btn-dir-downloads')?.addEventListener('click', () => saveExportDir(d.settings?.downloadsDir || '~/Downloads'));
  document.getElementById('btn-dir-desktop')?.addEventListener('click', () => saveExportDir(d.settings?.desktopDir || '~/Desktop'));

  document.getElementById('sel-export-domain')?.addEventListener('change', (e) => {
    state.exportDomain = e.target.value;
  });
  document.getElementById('chk-export-weights')?.addEventListener('change', (e) => {
    state.exportIncludeWeights = e.target.checked;
  });
  document.getElementById('chk-export-seeds')?.addEventListener('change', (e) => {
    state.exportIncludeSeeds = e.target.checked;
  });
  document.getElementById('btn-export-pack')?.addEventListener('click', exportPackNow);

  document.getElementById('inp-import-file')?.addEventListener('change', (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    state.importFileName = file.name;
    const reader = new FileReader();
    reader.onload = () => {
      state.importContent = String(reader.result || '');
      previewImportPack();
    };
    reader.readAsText(file, 'utf-8');
  });
  document.getElementById('inp-import-path')?.addEventListener('input', (e) => {
    state.importPathInput = e.target.value;
    state.importContent = '';
    const btn = document.getElementById('btn-run-import');
    if (btn) btn.disabled = !state.importPathInput.trim();
  });
  document.getElementById('btn-preview-pack')?.addEventListener('click', previewImportPack);

  root.querySelectorAll('input[name="imp-mode"]').forEach((el) =>
    el.addEventListener('change', (e) => {
      state.importMode = e.target.value;
      state.importApplyWeights = state.importMode === 'slot';
      render();
    }),
  );
  document.getElementById('sel-import-target')?.addEventListener('change', (e) => {
    state.importTargetSlot = e.target.value;
    render();
  });
  document.getElementById('inp-import-new-slot')?.addEventListener('input', (e) => {
    state.importNewSlotName = e.target.value;
  });
  document.getElementById('chk-import-replace')?.addEventListener('change', (e) => {
    state.importReplaceTarget = e.target.checked;
  });
  document.getElementById('chk-import-weights')?.addEventListener('change', (e) => {
    state.importApplyWeights = e.target.checked;
  });
  document.getElementById('btn-run-import')?.addEventListener('click', executeImportNow);

  document.getElementById('btn-export-csv')?.addEventListener('click', () => exportBenchmark('csv'));
  document.getElementById('btn-export-json')?.addEventListener('click', () => exportBenchmark('json'));
  document.getElementById('btn-reshow-onboard')?.addEventListener('click', resetOnboarding);

  document.getElementById('btn-reset-profile')?.addEventListener('click', () => {
    state.confirmResetProfile = true;
    render();
  });
  document.getElementById('btn-cancel-reset-profile')?.addEventListener('click', () => {
    state.confirmResetProfile = false;
    render();
  });
  document.getElementById('btn-confirm-reset-profile')?.addEventListener('click', resetCurrentProfile);

  // Chart point hover readouts
  root.querySelectorAll('.q-dot').forEach((el) => {
    const show = () => {
      const s = d.series[Number(el.dataset.idx)];
      if (!s) return;
      const out = document.getElementById('q-readout');
      if (out) {
        const fbLabel = FEEDBACK_LABELS[s.feedbackSource]?.text || s.feedbackSource;
        out.textContent = `#${s.idx} (${s.dateShort} · ${DOMAIN_LABELS[s.domain] || s.domain}) 质量 ${s.quality}分 (均线 ${s.ma5}) · 反馈:${fbLabel} · ${s.promptPreview}`;
      }
    };
    el.addEventListener('mouseenter', show);
    el.addEventListener('click', show);
  });

  root.querySelectorAll('.m-bar').forEach((el) => {
    const show = () => {
      const s = d.series[Number(el.dataset.idx)];
      if (!s) return;
      const out = document.getElementById('m-readout');
      if (out) {
        out.textContent = `#${s.idx} 耗时 ${s.durationSec}s · 总Token ${fmtTokens(s.totalTokens)} (缓存 ${s.cachePct}%) · IWDB注入 +${s.iwdbTokens} tok · Hook ${s.hookLatencyMs}ms`;
      }
    };
    el.addEventListener('mouseenter', show);
    el.addEventListener('click', show);
  });
}

function applyThemeFromContext(ctx) {
  if (ctx?.theme) {
    state.hostTheme = ctx.theme === 'light' ? 'light' : 'dark';
  }
  applyResolvedTheme();
}

app.ontoolinput = ({ arguments: args }) => {
  if (args?.domain) state.domain = args.domain;
  if (args?.rangeDays !== undefined) state.rangeDays = Number(args.rangeDays || 0);
  state.loading = true;
  render();
};

app.ontoolresult = (result) => {
  const payload = extractResultPayload(result);
  if (payload && payload.summary) {
    state.data = payload;
    syncDraftsFromData(payload);
    state.loading = false;
    state.error = null;
    render();
  }
};

app.onhostcontextchanged = (ctx) => {
  applyThemeFromContext(ctx);
};

// Auto-refresh silently when user switches back to the IWDB Dashboard pane
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') scheduleSilentRefresh();
});
window.addEventListener('focus', scheduleSilentRefresh);

applyResolvedTheme();
render();

(async function boot() {
  try {
    await app.connect();
    applyThemeFromContext(app.getHostContext());
    setTimeout(() => {
      if (!state.data) fetchDashboardData();
    }, 120);
  } catch (err) {
    state.error = `MCP App 连接失败：${err?.message || err}`;
    state.loading = false;
    render();
  }
})();
