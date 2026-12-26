# IWDB 精准代码定位地图（Code Map）

> 供 AI 维护与二次开发使用：**修改任何功能前，先读本索引或运行 `node scripts/locate.mjs <关键词>`，仅按精确行号区间读取目标文件，无需通读整仓浪费上下文。**

```bash
node scripts/locate.mjs t2          # 定位 T1/T2/T3 路由与中途升级代码
node scripts/locate.mjs dashboard   # 定位看板样式与各 Tab 渲染函数
node scripts/locate.mjs composite   # 定位复合多领域识别与混合权重
node scripts/locate.mjs --refresh   # 改动代码后自动刷新本文件精确行号
```

## T1 / T2 / T3 分级路由与中途中途升级 (`routing`)

| 文件 | 符号 / 锚点 | 精确行号 | 职责 |
| :--- | :--- | :--- | :--- |
| `src/math/evaluator.mjs` | `TIER_THRESHOLDS` | `L143-L152 (共 440 行)` | T2->T3 统一升级阈值常量 |
| `src/math/evaluator.mjs` | `classifyTurnPre` | `L75-L141 (共 440 行)` | 前置每轮 T1/T2/T3 判定逻辑 |
| `src/math/evaluator.mjs` | `shouldUpgradeT2ToT3` | `L155-L181 (共 440 行)` | 中途 & 结束共用的 T2->T3 升级判断 |
| `src/math/evaluator.mjs` | `classifyTurnPost` | `L204-L263 (共 440 行)` | Stop 阶段最终分级与计分闸门 |
| `src/hooks/pre-invocation.mjs` | `handlePreInvocation` | `L282-L567 (共 572 行)` | invocationNum>0 中途 0-Token 升级提示 + 首步路由 |
| `src/hooks/common.mjs` | `buildUpgradeBannerMarkdown` | `L76-L81 (共 115 行)` | T2->T3 0-Token 对话内状态条文案 |

## 单任务防重复记录（子代理唤醒合并） (`dedupe`)

| 文件 | 符号 / 锚点 | 精确行号 | 职责 |
| :--- | :--- | :--- | :--- |
| `src/math/telemetry.mjs` | `extractTurnTelemetry` | `L144-L347 (共 348 行)` | hasNewUserInput 检测与增量轨迹解析 |
| `src/hooks/stop.mjs` | `handleStop` | `L23-L318 (共 323 行)` | 同任务续跑合并判断与指标累计 |
| `src/db/store.mjs` | `mergeEpisodeContinuation` | `L291-L354 (共 1476 行)` | 将续跑指标合并进同一条 Episode 记录 |
| `src/hooks/pre-invocation.mjs` | `handlePreInvocation` | `L282-L567 (共 572 行)` | 子代理唤醒时跳过重复结算与重复注入 |

## 复合型多领域任务与专有领域屏蔽 (`composite`)

| 文件 | 符号 / 锚点 | 精确行号 | 职责 |
| :--- | :--- | :--- | :--- |
| `src/math/domain.mjs` | `detectDomain` | `L61-L169 (共 170 行)` | 主领域 + secondaryDomains 复合领域识别 |
| `src/math/evaluator.mjs` | `blendDomainWeights` | `L184-L202 (共 440 行)` | 复合领域 AHP 凸组合权重（65%/35%） |
| `src/math/bandit.mjs` | `retrieveExperienceSlate` | `L74-L225 (共 338 行)` | 复合领域经验检索 + 3D/视频专有屏蔽 |
| `src/math/analytics.mjs` | `buildDashboardAnalytics` | `L22-L285 (共 369 行)` | 按领域筛选时同时纳入主/辅复合任务 |
| `src/hooks/common.mjs` | `formatDomainComposite` | `L27-L31 (共 115 行)` | 复合领域状态条显示格式 |

## 经验提炼、反水门禁与显式/自然语言打分 (`distill`)

| 文件 | 符号 / 锚点 | 精确行号 | 职责 |
| :--- | :--- | :--- | :--- |
| `src/math/feedback.mjs` | `parseExplicitPrefixFeedback` | `L6-L38 (共 316 行)` | 开头 ++/-- 零歧义解析 |
| `src/math/feedback.mjs` | `analyzeImplicitFeedback` | `L175-L247 (共 316 行)` | 自然语言打分与转折隐式反馈 |
| `src/math/feedback.mjs` | `validateExperienceCandidate` | `L269-L301 (共 316 行)` | 反空话/反问答/反微补丁质量门禁 |
| `src/math/feedback.mjs` | `isActionableMethodNote` | `L305-L315 (共 316 行)` | 显式 ++/-- 自动草稿严格准入检查 |
| `src/seeds/starter-seeds.mjs` | `STARTER_SEEDS` | `L5-L130 (共 131 行)` | 9 条初始大师级概念性种子定义 |
| `rules/AGENTS.md` | 整文件 | `L1-L12 (共 12 行)` | 静默蒸馏协议与大任务护航规则 |
| `skills/iwdb-retro/SKILL.md` | 整文件 | `L1-L22 (共 22 行)` | /iwdb-retro 复盘引导提示词 |

## M1 几何评分、AHP 权重与 Slate Bandit (`math`)

| 文件 | 符号 / 锚点 | 精确行号 | 职责 |
| :--- | :--- | :--- | :--- |
| `src/config.mjs` | `DEFAULT_CONFIG` | `L16-L124 (共 318 行)` | 3 领域客观 AHP 先验矩阵与预算超参 |
| `src/math/evaluator.mjs` | `computeSubScores` | `L272-L343 (共 440 行)` | U/V/E/S 四维子分与置信度计算 |
| `src/math/evaluator.mjs` | `computeWeightedGeometricScore` | `L346-L374 (共 440 行)` | M1 置信度重归一化加权几何平均 |
| `src/math/evaluator.mjs` | `adaptDomainWeights` | `L379-L439 (共 440 行)` | 满 20 样本贝叶斯收缩权重自适应 |
| `src/math/bandit.mjs` | `updateBanditAfterEpisode` | `L235-L337 (共 338 行)` | Beta 胜率更新、Wilson 晋升与负增益隔离 |

## 进化看板 UI、样式主题与 Logo (`dashboard`)

| 文件 | 符号 / 锚点 | 精确行号 | 职责 |
| :--- | :--- | :--- | :--- |
| `src/ui/dashboard.css` | 整文件 | `L1-L383 (共 383 行)` | 极简暗色/亮色主题变量、卡片与导航胶囊样式 |
| `src/ui/dashboard.js` | `renderOverview` | `L739-L840 (共 1933 行)` | 成长总览（对比条、KPI 卡片与双图表） |
| `src/ui/dashboard.js` | `renderEpisodes` | `L842-L1046 (共 1933 行)` | 任务明细表、复合领域徽章与 30 天回收站 |
| `src/ui/dashboard.js` | `renderExperiences` | `L1048-L1212 (共 1933 行)` | 经验规则卡片与经验回收站 |
| `src/ui/dashboard.js` | `renderWeights` | `L1214-L1265 (共 1933 行)` | AHP 四色权重对比卡片 |
| `src/ui/dashboard.js` | `renderShareTab` | `L1267-L1413 (共 1933 行)` | 多方案槽与 5 层脱敏 .md 导入导出 |
| `src/ui/dashboard.js` | `render` | `L144-L158 (共 1933 行)` | 看板顶栏、内联 Logo SVG 与总开关 |
| `scripts/build-ui.mjs` | 整文件 | `L1-L49 (共 49 行)` | 单文件 assets/dashboard.html 打包脚本 |

## SQLite 存储、双回收站、多方案槽与脱敏导入导出 (`storage`)

| 文件 | 符号 / 锚点 | 精确行号 | 职责 |
| :--- | :--- | :--- | :--- |
| `src/db/schema.mjs` | `openDatabase` | `L23-L424 (共 436 行)` | Schema 建表与幂等列迁移 |
| `src/db/store.mjs` | `deleteEpisodes` | `L820-L919 (共 1476 行)` | 任务明细双回收站（软删/恢复/彻底清理） |
| `src/db/store.mjs` | `deleteExperiences` | `L1082-L1120 (共 1476 行)` | 经验规则回收站 |
| `src/db/store.mjs` | `runRetentionMaintenance` | `L1344-L1474 (共 1476 行)` | 90天/200条自动月度归档压缩 |
| `src/db/profiles.mjs` | `createProfileSlot` | `L97-L143 (共 253 行)` | 最多 5 个物理隔离方案槽管理 |
| `src/math/privacy.mjs` | `exportSanitizedPack` | `L92-L94 (共 306 行)` | 5 层隐私脱敏扫描与 iwdb-pack/v2 导入导出 |
| `src/mcp/server.mjs` | `dispatchTool` | `L397-L954 (共 1139 行)` | MCP 工具路由与仪表盘数据接口 |
