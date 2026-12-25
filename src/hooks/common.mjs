import fs from 'node:fs';

export function readStdinJson() {
  try {
    const raw = fs.readFileSync(0, 'utf8').trim();
    if (!raw) return {};
    return JSON.parse(raw);
  } catch {
    return {};
  }
}

export function writeStdoutJson(payload) {
  process.stdout.write(JSON.stringify(payload || {}));
}

export function domainLabel(domain) {
  const map = {
    coding: '工程代码',
    creative: '视觉与创作',
    product: '产品开发',
    global: '通用',
  };
  return map[domain] || domain || '工程代码';
}

export function buildOnboardingMarkdown() {
  return [
    '### IWDB (I Will Do Better) v0.4.1 · 速查手册',
    '',
    '> **定位**：按**单轮对话**自动分级的自我进化插件——**T1 休眠**（闲聊/`/compact`/找文件 0 注入不计分）、**T2 轻增益**（跑脚本/传 GitHub/教学/生图引用 `<=3` 条经验不计分）、**T3 大任务**（编程/设计/建模全量护航 + 数学打分）。日常管理、开关、方案槽、双回收站与导入导出均在左侧栏 **IWDB 进化看板** 一键完成。',
    '',
    '| 手势 / 指令 | 作用说明 |',
    '| :--- | :--- |',
    '| 左侧栏 **IWDB 进化看板** | 一键总开关、方案槽切换、T1/T2/T3 统计、任务/规则双回收站与 `.md` 脱敏导入导出 |',
    '| 消息最开头 **`++`** / **`--`** 或自然语言打分 | 给上轮 T3 大任务打分归因（支持 `++nice...` 与「打 90 分 / 做得很好 / 方向不对」） |',
    '| **`/iwdb-retro`** | 与 AI 深度复盘近期高价值 T3 大任务，提炼真正可复用的工程/创作方法论 |',
    '| **`/iwdb-consolidate`** | 语义合并冗余规则、审视黄金晋升与自动淘汰清单 |',
    '| **`/iwdb-help`** | 在对话中随时重新查看本速查手册 |',
  ].join('\n');
}

export function buildStatusBarMarkdown({ domain, injectedCount, lastScore = null, feedbackNote = '', extraHint = '', profile = null, tier = 'T3' }) {
  const isBaseline = profile && profile.mode === 'baseline';
  const slotTag = profile && profile.id !== 'default' ? ` [${profile.name}]` : '';
  const tierTag = tier === 'T1' ? ' · T1 休眠' : tier === 'T2' ? ' · T2 轻增益' : ' · T3 大任务';
  const parts = [`**IWDB${slotTag}${tierTag}**`];
  if (tier === 'T1') {
    parts.push('0 注入 · 不计分');
  } else {
    parts.push(domainLabel(domain));
    if (isBaseline && tier === 'T3') {
      parts.push('空白对照组（仅采数，未注入经验）');
    } else if (tier === 'T2' && injectedCount > 0) {
      parts.push(`引用 ${injectedCount} 条经验（不计分）`);
    } else if (injectedCount > 0) {
      parts.push(`护航 ${injectedCount} 条经验`);
    }
  }
  if (lastScore !== null && lastScore !== undefined) {
    parts.push(`上轮 **${Math.round(lastScore * 100)}分**`);
  }
  if (feedbackNote) parts.push(feedbackNote);
  if (tier === 'T3') parts.push('开头 `++`/`--` 或自然语言可打分');
  if (extraHint) parts.push(extraHint);
  return `> ${parts.join(' · ')}`;
}

export function buildContextInjectionText({ domain, subTags = [], selected = [], piggybackPending = null, tier = 'T3' }) {
  const lines = [];
  if (selected.length > 0) {
    const tagStr = subTags.length > 0 ? ` | tags:${subTags.slice(0, 4).join(',')}` : '';
    const modeLabel = tier === 'T2' ? 'T2-Light' : 'T3';
    lines.push(`[IWDB Context | ${modeLabel} | domain:${domain}${tagStr}]`);
    for (const item of selected) {
      lines.push(item.telegraph);
    }
  }

  if (piggybackPending) {
    lines.push('');
    lines.push(
      `[IWDB Delayed Distill | ep:${piggybackPending.episode_id} | hint:${piggybackPending.kind_hint}] 上轮大任务存在可复盘信号（${piggybackPending.reason || '高信息增益'}；证据：${piggybackPending.evidence_summary || '见上轮轨迹'}）。仅当存在能跨项目实质提升交付质量或效率的具体方法论时，才静默调用 MCP 工具 iwdb_record 入库（严禁记录「当用户问某问题时回答某内容」、一次性需求或空话；若无可复用方法论请直接跳过，切勿在回复正文提及记账过程）${piggybackPending.draft_experience_id ? `（可精修草稿 ${piggybackPending.draft_experience_id}）` : ''}。`,
    );
  }

  return lines.join('\n').trim();
}

export function runHookSafe(handler) {
  try {
    const input = readStdinJson();
    const out = handler(input) || {};
    writeStdoutJson(out);
  } catch {
    // Strict Fail-Open: never block or crash the user's conversation.
    writeStdoutJson({});
  }
}
