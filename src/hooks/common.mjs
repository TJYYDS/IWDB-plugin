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
    global: '通用偏好',
  };
  return map[domain] || domain || '工程代码';
}

export function formatDomainComposite(domain, secondaryDomains = []) {
  const sec = Array.isArray(secondaryDomains) ? secondaryDomains.filter((d) => d && d !== domain) : [];
  if (sec.length === 0) return domainLabel(domain);
  return `${domainLabel(domain)} + ${sec.map(domainLabel).join(' + ')}`;
}

export function buildOnboardingMarkdown() {
  return [
    '### IWDB (I Will Do Better) v0.4.3 · 速查手册',
    '',
    '> **定位**：按**单轮对话**自动分级的自我进化插件——**T1 休眠**（闲聊/`/compact`/找文件 0 注入）、**T2 轻增益**（脚本/教学/生图引用 `<=3` 条经验）、**T3 大任务**（编程/设计/建模全量护航 + 返工率与质量闭环评估）。支持**跨领域个人品味 DNA（PREF）**与**全自动冷板凳淘汰**，日常管理均在左侧栏 **IWDB** 完成。',
    '',
    '| 手势 / 指令 | 作用说明 |',
    '| :--- | :--- |',
    '| 左侧栏 **IWDB** | 一键总开关、方案槽切换、T1/T2/T3 统计、任务/规则双回收站与 `.md` 脱敏导入导出 |',
    '| 消息最开头 **`++`** / **`--`** 或自然语言打分 | 给上轮 T3 大任务打分归因（支持 `++nice...` 与「打 90 分 / 做得很好 / 方向不对」） |',
    '| **`/iwdb-retro`** | 与 AI 深度复盘近期高价值 T3 大任务，提炼真正可复用的工程/创作方法论 |',
    '| **`/iwdb-consolidate`** | 语义合并冗余规则、审视黄金晋升与自动淘汰清单 |',
    '| **`/iwdb-help`** | 在对话中随时重新查看本速查手册 |',
  ].join('\n');
}

export function buildStatusBarMarkdown({ domain, secondaryDomains = [], injectedCount, lastScore = null, feedbackNote = '', extraHint = '', profile = null, tier = 'T3' }) {
  const isBaseline = profile && profile.mode === 'baseline';
  const slotTag = profile && profile.id !== 'default' ? ` [${profile.name}]` : '';
  const tierTag = tier === 'T1' ? ' · T1 休眠' : tier === 'T2' ? ' · T2 轻增益' : ' · T3 大任务';
  const parts = [`**IWDB${slotTag}${tierTag}**`];
  if (tier === 'T1') {
    parts.push('0 注入');
  } else {
    parts.push(formatDomainComposite(domain, secondaryDomains));
    if (isBaseline && tier === 'T3') {
      parts.push('空白对照组（仅采数，未注入经验）');
    } else if (tier === 'T2' && injectedCount > 0) {
      parts.push(`引用 ${injectedCount} 条经验`);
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

// Zero-token mid-turn escalation notice shown in chat when a T1/T2 turn escalates (T1->T2, T1->T3, or T2->T3).
export function buildUpgradeBannerMarkdown({ fromTier = 'T2', toTier = 'T3', domain, secondaryDomains = [], toolCount = 0, writeToolCount = 0, profile = null }) {
  const slotTag = profile && profile.id !== 'default' ? ` [${profile.name}]` : '';
  const domText = formatDomainComposite(domain, secondaryDomains);
  const stats = writeToolCount > 0 ? `写入 ${writeToolCount} 次 / 共 ${toolCount} 次工具调用` : `共 ${toolCount} 次工具调用`;
  if (toTier === 'T2') {
    return `> **IWDB${slotTag} · ${fromTier} → T2 已自动升级** · ${domText} · ${stats}（0 Token · 若继续扩展将自动升至 T3）`;
  }
  return `> **IWDB${slotTag} · ${fromTier} → T3 已自动升级** · ${domText} · ${stats}，本轮已切入大任务全量闭环评估（0 Token · 不打断缓存）`;
}

export function buildContextInjectionText({ domain, secondaryDomains = [], subTags = [], selected = [], piggybackPending = null, tier = 'T3' }) {
  const lines = [];
  if (selected.length > 0) {
    const domStr = secondaryDomains && secondaryDomains.length > 0 ? `${domain}+${secondaryDomains.join('+')}` : domain;
    const tagStr = subTags.length > 0 ? ` | tags:${subTags.slice(0, 4).join(',')}` : '';
    const modeLabel = tier === 'T2' ? 'T2-Light' : 'T3';
    lines.push(`[IWDB Context | ${modeLabel} | domain:${domStr}${tagStr}]`);
    for (const item of selected) {
      lines.push(item.telegraph);
    }
  }

  if (piggybackPending) {
    lines.push('');
    lines.push(
      `[IWDB Delayed Distill | ep:${piggybackPending.episode_id} | hint:${piggybackPending.kind_hint}] 上轮大任务复盘信号：${piggybackPending.reason || '高信息增益'}；轨迹证据：${piggybackPending.evidence_summary || '见上轮执行轨迹'}。请结合上轮真实做法与结果，仅当能抽象出**脱离原项目仍成立的跨项目方法论（DO/AVOID）或用户长期跨项目审美/协作偏好（kind:"PREFERENCE", scope:"global"）**时，才静默调用 iwdb_record（若与已有规则高度重叠可传 refineId 迭代打磨而非重复新建）。必须通过 4 维门禁：去项目专有名词与对话指代、精准 WHEN 子场景、非废话可执行动作、可验收 VERIFY；若仅属常规执行无新方法论增量，直接跳过，切勿在正文提及记账。`,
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
