import { App, applyDocumentTheme, applyHostStyleVariables } from '@modelcontextprotocol/ext-apps';

const app = new App({ name: 'IWDB Evolution Dashboard', version: '0.4.1' }, {});

const state = {
  data: null,
  loading: true,
  error: null,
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
  global: '通用',
};

const FEEDBACK_LABELS = {
  'explicit_++': { text: '显式 ++', cls: 'do' },
  'explicit_--': { text: '显式 --', cls: 'avoid' },
  nl_score: { text: '语言打分', cls: 'golden' },
  nl_positive: { text: '语言好评', cls: 'do' },
  implicit_accept: { text: '隐式认可', cls: 'active' },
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

async function fetchDashboardData() {
  state.loading = true;
  state.error = null;
  render();
  try {
    const payload = await callDashTool({ action: 'query', domain: state.domain, rangeDays: state.rangeDays });
    if (payload && payload.summary) {
      state.data = payload;
      syncDraftsFromData(payload);
    } else {
      state.error = payload?.error || '无法解析看板数据';
    }
  } catch (err) {
    state.error = String(err?.message || err);
  } finally {
    state.loading = false;
    render();
  }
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
    state.toast = `已切换至方案槽「${res.name}」（下一轮对话自动生效，无需重启）`;
    await fetchDashboardData();
  } else {
    state.toast = `切换失败：${res?.error || ''}`;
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
      state.toast = `已将 ${p.deletedCount} 条任务移入回收站并同步校正统计（保留 ${days} 天，可在「🗑 回收站」单/多选恢复或彻底删除）`;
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
        <div style="display:flex;align-items:center;gap:10px;margin-bottom:8px;">
          <div class="logo-badge">IWDB</div>
          <div>
            <h2 class="modal-title">欢迎使用 IWDB — I Will Do Better</h2>
            <div class="muted" style="font-size:12px;">仅大项目激活 · 日常闲聊 0 Token 休眠 · 越用越顺手</div>
          </div>
        </div>
        <ul class="modal-list">
          <li><strong>右上角一键总开关 + 按单轮 T1/T2/T3 自动分级</strong>：随时自由开关 IWDB；开启时每轮对话顶部轻量条实时显示当前分级（<code>T1 休眠</code> 0 注入不计分 · <code>T2 轻增益</code> ≤3 条不计分 · <code>T3 大任务</code> 全量护航并打分）。</li>
          <li><strong>显式 <code>++</code>/<code>--</code> 与自然语言双模打分</strong>：大任务后可用 <code>++</code>/<code>--</code> 或直接说「打 90 分 / 做得很好 / 方向不对」归因；系统仅收录真正能提升交付的方法论，绝不把提问或客套话当经验。</li>
          <li><strong>任务明细 & 经验规则双回收站</strong>：删除记录均先入回收站保留 30 天，随时支持单/多选恢复、彻底删除或一键清空。</li>
          <li><strong>多方案槽与 <code>.md</code> 脱敏分享</strong>：顶部实时切换主力槽/测试槽/空白对照槽；「📦 分享与方案」支持 5 层隐私脱敏导出并直接导入；仅保留 3 个核心对话指令（<code>/iwdb-retro</code>、<code>/iwdb-consolidate</code>、<code>/iwdb-help</code>）。</li>
        </ul>
        <div class="modal-foot">
          <button class="btn primary" id="btn-dismiss-onboard">我已知晓</button>
        </div>
      </div>
    </div>
  `;
}

function renderProfileBar(d) {
  const active = d.activeProfile || { id: 'default', name: '我的主力', mode: 'active' };
  const pills = (d.profiles || [])
    .map((p) => {
      const icon = p.mode === 'baseline' ? '📊' : p.isDefault ? '★' : '🧪';
      const cls = `slot-pill ${p.isActive ? 'active' : ''} ${p.mode === 'baseline' ? 'baseline' : ''}`;
      const meta = p.mode === 'baseline' ? `对照 · ${p.episodeCount}次` : `${p.activeRules}条 · ${p.episodeCount}次`;
      return `<button class="${cls}" data-switch-slot="${esc(p.id)}">${icon} ${esc(p.name)} <span class="slot-meta">${meta}</span></button>`;
    })
    .join('');

  const canAdd = (d.profiles || []).length < (d.maxProfiles || 5);
  const createForm = state.showCreateSlot
    ? `<div class="inline-form">
        <input class="input" id="inp-new-slot-name" placeholder="方案槽名称（如：朋友的前端方案）" value="${esc(state.newSlotName)}" />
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

  return `
    <div class="slot-bar">
      <div class="slot-pills">
        <span class="muted" style="font-size:11.5px;font-weight:600;">生效方案槽：</span>
        ${pills}
      </div>
      <div class="slot-ops">
        ${canAdd ? `<button class="btn sm" id="btn-toggle-create-slot">+ 新建槽位</button>` : ''}
        <button class="btn sm" id="btn-toggle-rename-slot">✎ 重命名</button>
        ${
          active.id !== 'default'
            ? state.confirmDeleteSlot
              ? `<button class="btn danger sm" id="btn-confirm-delete-slot">确认永久删除「${esc(active.name)}」？</button>
                 <button class="btn sm" id="btn-cancel-delete-slot">取消</button>`
              : `<button class="btn sm danger-ghost" id="btn-delete-slot">🗑 删除槽</button>`
            : ''
        }
      </div>
    </div>
    ${createForm}
    ${renameForm}
  `;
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

function renderMetricChart(series, mode) {
  if (!series || series.length === 0) {
    return `<div class="muted" style="padding:48px 0;text-align:center;">暂无耗时与 Token 数据</div>`;
  }
  const W = 460;
  const H = 180;
  const padL = 52;
  const padR = 16;
  const padT = 14;
  const padB = 26;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const n = series.length;

  const vals = series.map((s) => (mode === 'duration' ? s.durationSec : mode === 'tokens' ? s.totalTokens : s.cachePct));
  const maxVal = mode === 'cache' ? 100 : Math.max(1, ...vals) * 1.15;
  const barW = Math.max(4, Math.min(20, (plotW / Math.max(1, n)) * 0.52));
  const xStart = padL + barW / 2 + 8;
  const xSpan = Math.max(1, plotW - barW - 14);
  const xAt = (i) => (n === 1 ? padL + plotW / 2 : xStart + (i / (n - 1)) * xSpan);
  const yAt = (v) => padT + plotH - (Math.max(0, v) / maxVal) * plotH;
  const color = mode === 'duration' ? '#e5a96b' : mode === 'tokens' ? '#a78bfa' : '#4ade80';
  const fmtAxis = (v) => (mode === 'tokens' ? fmtTokens(Math.round(v)) : mode === 'cache' ? `${Math.round(v)}%` : `${Math.round(v)}s`);

  const gridLines = [0, 0.5, 1]
    .map((r) => {
      const v = maxVal * r;
      const y = yAt(v);
      return `
        <line x1="${padL}" y1="${y}" x2="${W - padR}" y2="${y}" stroke="var(--border)" stroke-width="1" stroke-dasharray="${r === 0 ? '' : '3 3'}" />
        <text x="${padL - 8}" y="${y + 4}" text-anchor="end" font-size="10" fill="var(--fg-3)">${fmtAxis(v)}</text>
      `;
    })
    .join('');

  const bars = series
    .map((s, i) => {
      const x = xAt(i) - barW / 2;
      const y = yAt(vals[i]);
      const h = Math.max(2, padT + plotH - y);
      return `<rect class="m-bar" data-idx="${i}" x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barW.toFixed(1)}" height="${h.toFixed(1)}" rx="2.5" fill="${color}" fill-opacity="0.72" style="cursor:pointer" />`;
    })
    .join('');

  const pts = series.map((s, i) => `${xAt(i).toFixed(1)},${yAt(vals[i]).toFixed(1)}`).join(' ');
  const unitHint = mode === 'duration' ? '客观记录' : mode === 'tokens' ? '客观记录' : '越高越省流';

  return `
    <svg class="chart" viewBox="0 0 ${W} ${H}">
      ${gridLines}
      ${bars}
      ${n > 1 ? `<polyline points="${pts}" fill="none" stroke="${color}" stroke-width="1.8" />` : ''}
      <text x="${padL}" y="${H - 6}" font-size="10" fill="var(--fg-3)">#1</text>
      <text x="${W - padR}" y="${H - 6}" text-anchor="end" font-size="10" fill="var(--fg-3)">#${n}（${unitHint}）</text>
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
                  <div style="font-weight:700;margin-bottom:4px;">${p.mode === 'baseline' ? '📊' : p.isDefault ? '★' : '🧪'} ${esc(p.name)} <span class="muted">(${p.episodeCount}次)</span></div>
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
        <div style="display:flex;flex-wrap:wrap;gap:16px;font-size:12px;">
          <span>质量分 ${fmtDelta(g.qualityDeltaPts, ' 分')}</span>
          <span>一次通过 ${fmtDelta(g.firstPassDeltaPts, '%')}</span>
          <span>踩坑率 ${fmtDelta(g.frictionDeltaPts, '%', true)}</span>
          <span>缓存命中 ${fmtDelta(g.cacheDeltaPts, '%')}</span>
        </div>
      </div>`
    : `<div class="growth-banner empty">
        <div>
          <span class="growth-dot"></span><strong>成长对比待解锁（当前槽位已记录 ${s.totalEpisodes} / 4 次大任务）</strong>
          <span class="muted"> · 正常跑前后端、建模、剪辑或产品开发等 T3 大任务，满 4 次自动生成前后期对比。</span>
        </div>
      </div>`;

  return `
    ${abStrip}
    ${growthBanner}
    <div class="kpi-grid">
      <div class="card">
        <div class="kpi-label">平均任务质量分 Q_geo</div>
        <div class="kpi-val">${fmtNum(s.avgQuality, ' 分')}</div>
        <div class="kpi-sub">${fmtDelta(g.qualityDeltaPts, ' 分')}</div>
      </div>
      <div class="card">
        <div class="kpi-label">一次通过率 / 踩坑率</div>
        <div class="kpi-val">${fmtNum(s.firstPassPct, '%')} <span class="muted" style="font-size:13px">/ ${fmtNum(s.repeatFrictionPct, '%')}</span></div>
        <div class="kpi-sub">共 ${s.totalEpisodes} 次大任务 · 待复盘 ${s.pendingRetrospectives}</div>
      </div>
      <div class="card">
        <div class="kpi-label">平均任务耗时</div>
        <div class="kpi-val">${fmtNum(s.avgDurationSec, 's')}</div>
        <div class="kpi-sub">Hook 实测耗时 ${fmtNum(s.avgHookLatencyMs, 'ms')}</div>
      </div>
      <div class="card">
        <div class="kpi-label">平均 Token / 缓存命中</div>
        <div class="kpi-val">${fmtTokens(s.avgTotalTokens)} <span class="muted" style="font-size:13px">(${fmtNum(s.avgCachePct, '%')})</span></div>
        <div class="kpi-sub">IWDB 注入均值 ${s.avgIwdbTokens} tok (${s.iwdbOverheadPct !== null ? `${s.iwdbOverheadPct}%` : '<0.5%'})</div>
      </div>
      <div class="card">
        <div class="kpi-label">经验库状态机</div>
        <div class="kpi-val">${s.stateCounts.GOLDEN} <span style="font-size:13px;color:var(--warn)">★</span> · ${s.stateCounts.ACTIVE} <span style="font-size:13px;color:var(--ok)">●</span></div>
        <div class="kpi-sub">试炼 ${s.stateCounts.CANDIDATE} · 已自动淘汰 ${s.stateCounts.ARCHIVED}</div>
      </div>
    </div>

    <div class="chart-grid">
      <div class="card">
        <div class="chart-head">
          <h3 class="chart-title">任务质量成长曲线（实线 = 5 轮均线）</h3>
          <span class="muted" style="font-size:11px;">绿点=++ · 红点=--</span>
        </div>
        ${renderQualityChart(d.series, baselineQ)}
        <div id="q-readout" class="chart-readout">${esc(state.hoverQ || '悬停或点击数据点查看该次任务详情')}</div>
      </div>

      <div class="card">
        <div class="chart-head">
          <h3 class="chart-title">耗时与 Token 消耗记录</h3>
          <div class="pill-group">
            <button class="pill ${state.metricMode === 'duration' ? 'active' : ''}" data-metric="duration">耗时(s)</button>
            <button class="pill ${state.metricMode === 'tokens' ? 'active' : ''}" data-metric="tokens">Token</button>
            <button class="pill ${state.metricMode === 'cache' ? 'active' : ''}" data-metric="cache">缓存%</button>
          </div>
        </div>
        ${renderMetricChart(d.series, state.metricMode)}
        <div id="m-readout" class="chart-readout">${esc(state.hoverM || '客观记录每次大任务的耗时、总 Token 与 Prompt Cache 命中率')}</div>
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
      <button class="pill ${state.episodeSubView === 'active' ? 'active' : ''}" data-ep-view="active">📋 活跃明细 (${rows.length})</button>
      <button class="pill ${state.episodeSubView === 'trash' ? 'active' : ''}" data-ep-view="trash">🗑 回收站 (${trashRows.length})</button>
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
              ? `<button class="btn primary sm" id="btn-restore-selected">↩ 恢复选中 (${selTrashCount})</button>
                 <button class="btn danger sm" id="btn-purge-selected">✕ 彻底删除选中 (${selTrashCount})</button>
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
                : `<button class="btn danger-ghost sm" id="btn-empty-trash">🧹 清空回收站</button>`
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
              <button class="btn sm" data-restore-ep="${esc(r.id)}" title="恢复此条记录及对应统计">↩ 恢复</button>
              <button class="btn sm danger-ghost" data-purge-ep="${esc(r.id)}" title="彻底永久删除（不可恢复）">✕ 彻底删</button>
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
            ? `<button class="btn danger sm" id="btn-del-selected">🗑 移入回收站 (${selectedCount})</button>
               <button class="btn sm" id="btn-clear-sel">取消选择</button>`
            : `<span class="muted" style="font-size:12px;">按轮路由：<strong>T1 休眠 ${tc.T1}</strong> · <strong>T2 轻增益 ${tc.T2}</strong> · <strong>T3 评分 ${tc.T3}</strong></span>`
        }
      </div>
      <div class="section-bar-right">
        <button class="btn sm" id="btn-run-archive" title="将超期明细汇总到月度归档表并清理过期回收站">
          🧹 归档压缩 (${st.dbSizeKb} KB)
        </button>
      </div>
    </div>
  `;

  if (rows.length === 0) {
    return `${toolbar}<div class="card muted" style="text-align:center;padding:36px;">当前方案槽暂无活跃 T3 大任务记录${trashRows.length > 0 ? `（回收站中有 ${trashRows.length} 条已删记录，可点击上方「🗑 回收站」查看或恢复）` : ''}。</div>${storageCard}`;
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
        <td>${renderFeedbackBadge(r.feedbackSource)}</td>
        <td class="wrap-cell muted">${esc(r.promptPreview || '—')}</td>
        <td><button class="btn sm danger-ghost" data-del-ep="${esc(r.id)}" title="移入回收站（保留 ${st.trashRetentionDays} 天，可恢复或彻底删除）">🗑</button></td>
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
            <th>总 Token (缓存%)</th><th>IWDB 注入</th><th>工具/报错/返工</th><th>反馈来源</th><th>任务摘要</th><th>操作</th>
          </tr>
        </thead>
        <tbody>${body}</tbody>
      </table>
    </div>
    ${storageCard}
  `;
}

function renderExperiences(d) {
  const filters = ['ALL', 'GOLDEN', 'ACTIVE', 'CANDIDATE', 'ARCHIVED'];
  const list = d.experiences.filter((e) => state.expFilter === 'ALL' || e.state === state.expFilter);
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
      <button class="pill ${state.expSubView === 'active' ? 'active' : ''}" data-exp-view="active">🧠 活跃规则 (${d.experiences.length})</button>
      <button class="pill ${state.expSubView === 'trash' ? 'active' : ''}" data-exp-view="trash">🗑 规则回收站 (${trashExps.length})</button>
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
              ? `<button class="btn primary sm" id="btn-restore-exp-sel">↩ 恢复选中 (${selCnt})</button>
                 <button class="btn danger sm" id="btn-purge-exp-sel">✕ 彻底删除选中 (${selCnt})</button>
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
                : `<button class="btn danger-ghost sm" id="btn-empty-exp-trash">🧹 清空回收站</button>`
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
              <button class="btn sm primary" data-restore-exp="${esc(e.id)}">↩ 恢复规则</button>
              <button class="btn sm danger-ghost" data-purge-exp="${esc(e.id)}">✕ 彻底删除</button>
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
                `<button class="pill ${state.expFilter === f ? 'active' : ''}" data-exp-filter="${f}">${f === 'ALL' ? `全部 (${d.experiences.length})` : `${f} (${d.summary.stateCounts[f] || 0})`}</button>`,
            )
            .join('')}
        </div>
      </div>
      <div class="section-bar-right">
        ${
          selExpCnt > 0
            ? `<button class="btn danger sm" id="btn-del-exp-sel">🗑 移入回收站 (${selExpCnt})</button>
               <button class="btn sm" id="btn-clear-exp-sel">取消选择</button>`
            : list.length > 0
              ? `<label class="chk"><input type="checkbox" id="chk-exp-all" ${allExpSel ? 'checked' : ''} /> 全选当前列表</label>`
              : ''
        }
      </div>
    </div>
  `;

  if (list.length === 0) {
    return `${filterBar}<div class="card muted" style="text-align:center;padding:30px;">该状态下暂无经验条目（可在「📦 分享与方案」导入他人 <code>.md</code> 经验包）。</div>`;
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
            <span>曝光 ${e.exposures} 次 / 独立会话 ${e.sessions}</span>
          </div>
          <div class="exp-actions">
            <button class="btn sm" data-act="upvote" data-id="${esc(e.id)}">👍 加权</button>
            <button class="btn sm" data-act="downvote" data-id="${esc(e.id)}">👎 降权</button>
            <button class="btn sm" data-act="${e.pinned ? 'unpin' : 'pin'}" data-id="${esc(e.id)}">${e.pinned ? '取消置顶' : '📌 置顶 Golden'}</button>
            <button class="btn sm" data-act="${e.state === 'ARCHIVED' ? 'activate' : 'archive'}" data-id="${esc(e.id)}">${e.state === 'ARCHIVED' ? '恢复启用' : '🗄 暂停启用'}</button>
            ${isNonDefault ? `<button class="btn sm" data-copy-main="${esc(e.id)}">↗ 复制到主力槽</button>` : ''}
            <button class="btn sm danger-ghost" data-del-exp="${esc(e.id)}" title="移入规则回收站（保留 ${trashDays} 天）">🗑 移入回收站</button>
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
          <button class="btn primary" id="btn-export-pack">📤 导出 .md 经验包</button>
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
          <button class="btn primary" id="btn-run-import" ${state.importContent || state.importPathInput.trim() ? '' : 'disabled'}>📥 确认导入经验包</button>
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
              <tr><td><strong>左侧栏「IWDB 进化看板」</strong></td><td class="wrap-cell">一键开关 IWDB、切换多方案槽、查看真实增长趋势、管理任务与规则双回收站、导出/导入 <code>.md</code> 经验包</td></tr>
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
                : `<button class="btn danger-ghost sm" id="btn-reset-profile">↺ 重置为初始状态</button>`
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

  root.innerHTML = `
    ${renderOnboardingModal(d)}
    <div class="wrap">
      <div class="header">
        <div class="brand">
          <svg class="logo-svg" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128" fill="none" aria-label="IWDB Logo">
            <defs>
              <linearGradient id="iwdbBg" x1="16" y1="12" x2="112" y2="116" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stop-color="#1E293B"/>
                <stop offset="100%" stop-color="#0B1120"/>
              </linearGradient>
              <linearGradient id="iwdbSky" x1="30" y1="86" x2="98" y2="32" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stop-color="#0284C7"/>
                <stop offset="55%" stop-color="#38BDF8"/>
                <stop offset="100%" stop-color="#7DD3FC"/>
              </linearGradient>
              <linearGradient id="iwdbEm" x1="98" y1="42" x2="30" y2="96" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stop-color="#0EA5E9"/>
                <stop offset="50%" stop-color="#10B981"/>
                <stop offset="100%" stop-color="#34D399"/>
              </linearGradient>
              <linearGradient id="iwdbGold" x1="50" y1="46" x2="78" y2="82" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stop-color="#FEF08A"/>
                <stop offset="55%" stop-color="#FBBF24"/>
                <stop offset="100%" stop-color="#F59E0B"/>
              </linearGradient>
            </defs>
            <rect x="4" y="4" width="120" height="120" rx="28" fill="url(#iwdbBg)" stroke="#334155" stroke-width="3"/>
            <path d="M36 74C32 54 45 38 66 38H88" stroke="url(#iwdbSky)" stroke-width="10" stroke-linecap="round"/>
            <path d="M77 27L93 38L77 49" stroke="#38BDF8" stroke-width="9" stroke-linecap="round" stroke-linejoin="round"/>
            <path d="M92 54C96 74 83 90 62 90H40" stroke="url(#iwdbEm)" stroke-width="10" stroke-linecap="round"/>
            <path d="M51 79L35 90L51 101" stroke="#34D399" stroke-width="9" stroke-linecap="round" stroke-linejoin="round"/>
            <path d="M64 49L68.8 59.2L79 64L68.8 68.8L64 79L59.2 68.8L49 64L59.2 59.2Z" fill="url(#iwdbGold)"/>
          </svg>
          <div>
            <h1 class="title">IWDB 进化看板</h1>
            <p class="subtitle">I Will Do Better · T1/T2/T3 按轮分级 · 复合领域与质量实测</p>
          </div>
        </div>
        <div class="controls">
          <button class="master-toggle ${isEnabled ? 'on' : 'off'}" id="btn-toggle-enabled" title="一键开启或暂停 IWDB（下一轮对话即时生效）">
            <span class="toggle-track"><span class="toggle-knob"></span></span>
            <span>${isEnabled ? 'IWDB 已开启' : 'IWDB 已暂停'}</span>
          </button>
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
          <button class="btn" id="btn-refresh">↻ 刷新</button>
        </div>
      </div>

      ${
        !isEnabled
          ? `<div class="paused-banner">⏸ <strong>IWDB 当前已暂停</strong>：所有对话保持 0 介入、0 规则注入、0 计分。点击右上角开关即可随时恢复护航。</div>`
          : ''
      }

      ${renderProfileBar(d)}

      <div class="tabs">
        <button class="tab ${state.tab === 'overview' ? 'active' : ''}" data-tab="overview">📈 成长总览</button>
        <button class="tab ${state.tab === 'episodes' ? 'active' : ''}" data-tab="episodes">📋 任务明细 (${d.series.length})</button>
        <button class="tab ${state.tab === 'experiences' ? 'active' : ''}" data-tab="experiences">🧠 经验与增益 (${d.experiences.length})</button>
        <button class="tab ${state.tab === 'weights' ? 'active' : ''}" data-tab="weights">⚖️ AHP 权重</button>
        <button class="tab ${state.tab === 'share' ? 'active' : ''}" data-tab="share">📦 分享与方案</button>
      </div>

      ${state.toast ? `<div class="toast"><span>${esc(state.toast)}</span><button class="btn sm" id="btn-close-toast">✕</button></div>` : ''}

      ${tabContent}
    </div>
  `;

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
  if (!ctx) return;
  if (ctx.theme) {
    applyDocumentTheme(ctx.theme);
    document.documentElement.classList.toggle('dark', ctx.theme === 'dark');
    document.documentElement.setAttribute('data-theme', ctx.theme);
  }
  if (ctx.styles?.variables) {
    applyHostStyleVariables(ctx.styles.variables);
  }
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
