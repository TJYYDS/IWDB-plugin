#!/usr/bin/env node
// IWDB Self-Locating Codebase Map & Precision Symbol Locator
// Usage:
//   node scripts/locate.mjs --refresh       # Regenerate docs/CODE_MAP.md with live exact line numbers
//   node scripts/locate.mjs <keyword...>    # Instantly print exact file:start-end targets for targeted reading

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

// High-signal Symptom / Feature -> File + Symbol anchor catalog
const TOPICS = [
  {
    id: 'routing',
    title: 'T1 / T2 / T3 分级路由与中途中途升级',
    keywords: ['t1', 't2', 't3', 'tier', 'route', 'routing', 'upgrade', '分级', '路由', '升级', '阈值'],
    targets: [
      { file: 'src/math/evaluator.mjs', symbol: 'TIER_THRESHOLDS', desc: 'T2->T3 统一升级阈值常量' },
      { file: 'src/math/evaluator.mjs', symbol: 'classifyTurnPre', desc: '前置每轮 T1/T2/T3 判定逻辑' },
      { file: 'src/math/evaluator.mjs', symbol: 'shouldUpgradeT2ToT3', desc: '中途 & 结束共用的 T2->T3 升级判断' },
      { file: 'src/math/evaluator.mjs', symbol: 'classifyTurnPost', desc: 'Stop 阶段最终分级与计分闸门' },
      { file: 'src/hooks/pre-invocation.mjs', symbol: 'handlePreInvocation', desc: 'invocationNum>0 中途 0-Token 升级提示 + 首步路由' },
      { file: 'src/hooks/common.mjs', symbol: 'buildUpgradeBannerMarkdown', desc: 'T2->T3 0-Token 对话内状态条文案' },
    ],
  },
  {
    id: 'dedupe',
    title: '单任务防重复记录（子代理唤醒合并）',
    keywords: ['duplicate', 'merge', 'wakeup', 'subagent', 'episode', '重复', '多条', '合并', '唤醒', '明细'],
    targets: [
      { file: 'src/math/telemetry.mjs', symbol: 'extractTurnTelemetry', desc: 'hasNewUserInput 检测与增量轨迹解析' },
      { file: 'src/hooks/stop.mjs', symbol: 'handleStop', desc: '同任务续跑合并判断与指标累计' },
      { file: 'src/db/store.mjs', symbol: 'mergeEpisodeContinuation', desc: '将续跑指标合并进同一条 Episode 记录' },
      { file: 'src/hooks/pre-invocation.mjs', symbol: 'handlePreInvocation', desc: '子代理唤醒时跳过重复结算与重复注入' },
    ],
  },
  {
    id: 'composite',
    title: '复合型多领域任务与专有领域屏蔽',
    keywords: ['composite', 'domain', 'multi', 'blend', 'shield', '复合', '多领域', '门类', '权重混合', '3d', 'video'],
    targets: [
      { file: 'src/math/domain.mjs', symbol: 'detectDomain', desc: '主领域 + secondaryDomains 复合领域识别' },
      { file: 'src/math/evaluator.mjs', symbol: 'blendDomainWeights', desc: '复合领域 AHP 凸组合权重（65%/35%）' },
      { file: 'src/math/bandit.mjs', symbol: 'retrieveExperienceSlate', desc: '复合领域经验检索 + 3D/视频专有屏蔽' },
      { file: 'src/math/analytics.mjs', symbol: 'buildDashboardAnalytics', desc: '按领域筛选时同时纳入主/辅复合任务' },
      { file: 'src/hooks/common.mjs', symbol: 'formatDomainComposite', desc: '复合领域状态条显示格式' },
    ],
  },
  {
    id: 'distill',
    title: '经验提炼、反水门禁与显式/自然语言打分',
    keywords: ['distill', 'experience', 'feedback', 'seed', 'gate', '经验', '增益', '总结', '提炼', '门禁', '打分', '++', '--'],
    targets: [
      { file: 'src/math/feedback.mjs', symbol: 'parseExplicitPrefixFeedback', desc: '开头 ++/-- 零歧义解析' },
      { file: 'src/math/feedback.mjs', symbol: 'analyzeImplicitFeedback', desc: '自然语言打分与转折隐式反馈' },
      { file: 'src/math/feedback.mjs', symbol: 'validateExperienceCandidate', desc: '反空话/反问答/反微补丁质量门禁' },
      { file: 'src/math/feedback.mjs', symbol: 'isActionableMethodNote', desc: '显式 ++/-- 自动草稿严格准入检查' },
      { file: 'src/seeds/starter-seeds.mjs', symbol: 'STARTER_SEEDS', desc: '9 条初始大师级概念性种子定义' },
      { file: 'rules/AGENTS.md', symbol: null, desc: '静默蒸馏协议与大任务护航规则' },
      { file: 'skills/iwdb-retro/SKILL.md', symbol: null, desc: '/iwdb-retro 复盘引导提示词' },
    ],
  },
  {
    id: 'math',
    title: 'M1 几何评分、AHP 权重与 Slate Bandit',
    keywords: ['math', 'm1', 'ahp', 'bandit', 'wilson', 'score', 'weight', '评分', '数学', '权重', '晋升', '淘汰'],
    targets: [
      { file: 'src/config.mjs', symbol: 'DEFAULT_CONFIG', desc: '3 领域客观 AHP 先验矩阵与预算超参' },
      { file: 'src/math/evaluator.mjs', symbol: 'computeSubScores', desc: 'U/V/E/S 四维子分与置信度计算' },
      { file: 'src/math/evaluator.mjs', symbol: 'computeWeightedGeometricScore', desc: 'M1 置信度重归一化加权几何平均' },
      { file: 'src/math/evaluator.mjs', symbol: 'adaptDomainWeights', desc: '满 20 样本贝叶斯收缩权重自适应' },
      { file: 'src/math/bandit.mjs', symbol: 'updateBanditAfterEpisode', desc: 'Beta 胜率更新、Wilson 晋升与负增益隔离' },
    ],
  },
  {
    id: 'dashboard',
    title: '进化看板 UI、样式主题与 Logo',
    keywords: ['ui', 'css', 'dashboard', 'theme', 'style', 'logo', 'chart', 'overview', '看板', '界面', '样式', '设计', '图表', '成长'],
    targets: [
      { file: 'src/ui/dashboard.css', symbol: null, desc: '极简暗色/亮色主题变量、卡片与导航胶囊样式' },
      { file: 'src/ui/dashboard.js', symbol: 'renderOverview', desc: '成长总览（对比条、KPI 卡片与双图表）' },
      { file: 'src/ui/dashboard.js', symbol: 'renderEpisodes', desc: '任务明细表、复合领域徽章与 30 天回收站' },
      { file: 'src/ui/dashboard.js', symbol: 'renderExperiences', desc: '经验规则卡片与经验回收站' },
      { file: 'src/ui/dashboard.js', symbol: 'renderWeights', desc: 'AHP 四色权重对比卡片' },
      { file: 'src/ui/dashboard.js', symbol: 'renderShareTab', desc: '多方案槽与 5 层脱敏 .md 导入导出' },
      { file: 'src/ui/dashboard.js', symbol: 'render', desc: '看板顶栏、内联 Logo SVG 与总开关' },
      { file: 'scripts/build-ui.mjs', symbol: null, desc: '单文件 assets/dashboard.html 打包脚本' },
    ],
  },
  {
    id: 'storage',
    title: 'SQLite 存储、双回收站、多方案槽与脱敏导入导出',
    keywords: ['db', 'sqlite', 'trash', 'recycle', 'slot', 'profile', 'pack', 'export', 'import', 'privacy', '回收站', '方案槽', '导出', '导入', '脱敏', '归档'],
    targets: [
      { file: 'src/db/schema.mjs', symbol: 'openDatabase', desc: 'Schema 建表与幂等列迁移' },
      { file: 'src/db/store.mjs', symbol: 'deleteEpisodes', desc: '任务明细双回收站（软删/恢复/彻底清理）' },
      { file: 'src/db/store.mjs', symbol: 'deleteExperiences', desc: '经验规则回收站' },
      { file: 'src/db/store.mjs', symbol: 'runRetentionMaintenance', desc: '90天/200条自动月度归档压缩' },
      { file: 'src/db/profiles.mjs', symbol: 'createProfileSlot', desc: '最多 5 个物理隔离方案槽管理' },
      { file: 'src/math/privacy.mjs', symbol: 'exportSanitizedPack', desc: '5 层隐私脱敏扫描与 iwdb-pack/v2 导入导出' },
      { file: 'src/mcp/server.mjs', symbol: 'dispatchTool', desc: 'MCP 工具路由与仪表盘数据接口' },
    ],
  },
];

function findSymbolRange(relFile, symbol) {
  const abs = path.join(ROOT, relFile);
  if (!fs.existsSync(abs)) return { start: 1, end: 1, total: 0 };
  const lines = fs.readFileSync(abs, 'utf8').split('\n');
  if (!symbol) return { start: 1, end: lines.length, total: lines.length };

  const patterns = [
    new RegExp(`^\\s*(?:export\\s+)?(?:async\\s+)?function\\s+${symbol}\\b`),
    new RegExp(`^\\s*(?:export\\s+)?const\\s+${symbol}\\b`),
    new RegExp(`^\\s*(?:export\\s+)?class\\s+${symbol}\\b`),
    new RegExp(`^\\s+${symbol}\\s*\\(`),
  ];

  let startIdx = -1;
  for (let i = 0; i < lines.length; i++) {
    if (patterns.some((re) => re.test(lines[i]))) {
      startIdx = i;
      break;
    }
  }
  if (startIdx < 0) return { start: 1, end: Math.min(80, lines.length), total: lines.length };

  // Estimate block end via brace depth (or next top-level symbol)
  let depth = 0;
  let seenOpen = false;
  let endIdx = Math.min(lines.length - 1, startIdx + 120);
  for (let i = startIdx; i < lines.length; i++) {
    for (const ch of lines[i]) {
      if (ch === '{' || ch === '[') {
        depth++;
        seenOpen = true;
      } else if (ch === '}' || ch === ']') {
        depth--;
      }
    }
    if (seenOpen && depth <= 0) {
      endIdx = i;
      break;
    }
  }
  return { start: startIdx + 1, end: endIdx + 1, total: lines.length };
}

function generateMarkdown() {
  const out = [
    '# IWDB 精准代码定位地图（Code Map）',
    '',
    '> 供 AI 维护与二次开发使用：**修改任何功能前，先读本索引或运行 `node scripts/locate.mjs <关键词>`，仅按精确行号区间读取目标文件，无需通读整仓浪费上下文。**',
    '',
    '```bash',
    'node scripts/locate.mjs t2          # 定位 T1/T2/T3 路由与中途升级代码',
    'node scripts/locate.mjs dashboard   # 定位看板样式与各 Tab 渲染函数',
    'node scripts/locate.mjs composite   # 定位复合多领域识别与混合权重',
    'node scripts/locate.mjs --refresh   # 改动代码后自动刷新本文件精确行号',
    '```',
    '',
  ];

  for (const topic of TOPICS) {
    out.push(`## ${topic.title} (\`${topic.id}\`)`);
    out.push('');
    out.push('| 文件 | 符号 / 锚点 | 精确行号 | 职责 |');
    out.push('| :--- | :--- | :--- | :--- |');
    for (const t of topic.targets) {
      const r = findSymbolRange(t.file, t.symbol);
      const symText = t.symbol ? `\`${t.symbol}\`` : '整文件';
      const rangeText = `L${r.start}-L${r.end} (共 ${r.total} 行)`;
      out.push(`| \`${t.file}\` | ${symText} | \`${rangeText}\` | ${t.desc} |`);
    }
    out.push('');
  }
  return out.join('\n');
}

const args = process.argv.slice(2);
if (args.includes('--refresh') || args.length === 0) {
  const md = generateMarkdown();
  const outPath = path.join(ROOT, 'docs', 'CODE_MAP.md');
  fs.writeFileSync(outPath, md, 'utf8');
  console.log(`Updated ${outPath} with live exact line ranges (${TOPICS.length} topics).`);
  if (args.length === 0) {
    console.log('Tip: pass a keyword, e.g. `node scripts/locate.mjs routing` or `node scripts/locate.mjs dashboard`.');
  }
} else {
  const q = args.join(' ').toLowerCase();
  const matched = TOPICS.filter(
    (t) =>
      t.id.includes(q) ||
      t.title.toLowerCase().includes(q) ||
      t.keywords.some((k) => q.includes(k) || k.includes(q)) ||
      t.targets.some((x) => x.file.toLowerCase().includes(q) || (x.symbol || '').toLowerCase().includes(q) || x.desc.toLowerCase().includes(q)),
  );
  if (matched.length === 0) {
    console.log(`No exact topic matched "${q}". Available topics: ${TOPICS.map((t) => t.id).join(', ')}`);
    process.exit(0);
  }
  for (const topic of matched) {
    console.log(`\n[${topic.id}] ${topic.title}`);
    for (const t of topic.targets) {
      const r = findSymbolRange(t.file, t.symbol);
      console.log(`  - ${t.file}:${r.start}-${r.end}  ${t.symbol || '(whole file)'}  — ${t.desc}`);
    }
  }
}
