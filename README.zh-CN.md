<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./docs/images/hero-dark-zh.png" />
  <source media="(prefers-color-scheme: light)" srcset="./docs/images/hero-light-zh.png" />
  <img alt="IWDB — I Will Do Better 项目主视觉" src="./docs/images/hero-dark-zh.png" width="100%" />
</picture>

<br />

<p>
  <a href="./README.md"><img src="https://img.shields.io/badge/Language-English-1E293B?style=for-the-badge" alt="English" /></a>
  <a href="./README.zh-CN.md"><img src="https://img.shields.io/badge/语言-简体中文-0EA5E9?style=for-the-badge" alt="简体中文" /></a>
</p>

<p>
  <img src="https://img.shields.io/badge/版本-v0.4.3-0EA5E9?style=flat-square" alt="版本 v0.4.3" />
  <img src="https://img.shields.io/badge/Node.js-%E2%89%A522.5-10B981?style=flat-square&logo=node.js&logoColor=white" alt="Node.js >= 22.5" />
  <img src="https://img.shields.io/badge/运行时依赖-0-8B5CF6?style=flat-square" alt="运行时零依赖" />
  <img src="https://img.shields.io/badge/本地存储-Markdown_%2B_SQLite_FTS5-F59E0B?style=flat-square" alt="Markdown + SQLite FTS5" />
  <a href="./LICENSE"><img src="https://img.shields.io/badge/协议-MIT-334155?style=flat-square" alt="MIT 开源协议" /></a>
</p>

<p>
  <a href="#为什么需要-iwdb">为什么需要 IWDB</a> ·
  <a href="#双闭环运行原理">彩色运行原理</a> ·
  <a href="#可视化面板">可视化面板</a> ·
  <a href="#快速上手">快速上手</a> ·
  <a href="#未来愿景与演进路线">未来愿景</a> ·
  <a href="#数学模型与技术细节">数学内核</a>
</p>

</div>

---

> **IWDB（*I Will Do Better*）** 是一款专为 **Antigravity** 打造的轻量级**数学闭环自我进化插件**（且约 95% 核心引擎已天然平台无关，面向未来多 Agent 平台演进）。
>
> 它不往上下文里硬塞臃肿的聊天记录，而是用 **M1 加权几何评分 + 3 领域自适应 AHP 权重** 量化每一次大项目表现，经严格反水质量门禁提炼跨项目可复用的 **`WHEN → DO / AVOID`** 方法论，再通过 **Slate Bandit** 优胜劣汰——同时在日常闲聊与元指令中 **100% 休眠（`<10ms · 0 Token`）**。

<br />

<h2 id="为什么需要-iwdb">⚡ 为什么需要 IWDB？</h2>

市面上大多数“AI 记忆工具”容易在真实大项目里越用越慢、越用越乱，核心原因只有三个：小事也塞上下文、垃圾经验污染记忆、从不量化验证一条规则到底有没有提效。IWDB 用数学闭环逐一击破：

| 常见痛点 | 传统提示词 / 记忆插件 | **IWDB（v0.4.3）** |
| :--- | :--- | :--- |
| **小对话污染与浪费** | 连「你好」、`test`、`/compact` 都要注入并计分 | **按单轮 `T1 / T2 / T3` 分级 + 动态实时升级**：T1 彻底休眠（`<10ms · 0 Token`），短确认指令若展开为重操作自动 0-Token 升级 `T1 → T2 → T3` |
| **水经验越积越多** | 把 `++nice` 或原话拷贝当经验存入 | **轨迹驱动蒸馏 + 4 维准入门禁 + 语义进化**：自动过滤对话指代与一次性微调，只沉淀跨项目方法论与**跨领域个人品味 DNA（`PREFERENCE`）**，高重叠自动演化合并 |
| **不打分就不学习** | 用户做完任务直接走人，规则永远停在待反馈 | **纯用户视角返工率 + 跨会话静默认可**：用户沉默即 0% 返工，后台自动静默结算推进进化；随时可用 `/iwdb-retro` 补评并计入 AHP 权重校准 |
| **单次差评连坐误杀** | 一轮 `--` 把当轮所有无辜规则一起打死 | **截断分摊归因 + 双门禁淘汰**：单轮 Lift 按 $w_{\text{match}}/\sqrt{k}$ 分摊截断，仅在低胜率（`<45%`）+ 负增益 + 充分曝光时才隔离，12 轮零曝光试炼自动清理冷板凳 |
| **隐私风险与平台绑定** | 私有代码被上传到云端黑盒向量库，换工具就清零 | **100% 本地优先**：人类可读 `*.md` 与 SQLite WAL/FTS5 双向同步 + **5 层脱敏导出** `.md` 经验包 |

<br />

### 🎯 按单轮 `T1 / T2 / T3` 路由与 0-Token 实时状态条

每一轮回复上方均以 **0-Token 原生状态条** 清晰标明当前分级——休眠时不打扰、轻任务轻辅助、大项目全量进化：

<p align="center">
  <img src="./docs/images/tier-bars-zh.png" alt="IWDB 对话内 T1 T2 T3 实时 0-Token 分级状态条" width="100%" />
</p>

<br />

<h2 id="双闭环运行原理">🔄 双闭环运行原理（彩色架构图）</h2>

IWDB 将执行拆分为 **在线快闭环（`<30ms` · 零中途卡顿）** 与 **延迟进化慢闭环（数学评分 · 反水蒸馏 · Slate Bandit 演化 · 双层本地持久化）**：

<p align="center">
  <img src="./docs/images/flowchart-zh.png" alt="IWDB 双闭环数学进化与 T1/T2/T3 按轮路由彩色流程图" width="100%" />
</p>

> [!TIP]
> 想交互式点击查看每个节点的精确耗时、Token 上限与算法细节？直接在浏览器中打开 [docs/iwdb_flow.html](./docs/iwdb_flow.html) 即可体验完整交互版流程图。

<br />

<h2 id="可视化面板">🎨 原生极简可视化面板（MCP App）</h2>

在 Antigravity 左侧栏直接打开 **IWDB**——零外部服务、运行时无需 `npm install`、纯正**中性灰暗 / 亮双主题一键切换**、全界面 **0 Emoji + 精细单色线框图标**，清晰呈现 5 大核心工作台。

### 📈 成长总览 — 用真实质量与返工率看见 AI 的进化

一目了然追踪 **综合质量分**、**任务返工率 / 一次交付率**、**平均耗时**、**总 Token 与缓存命中率**、**分段刻度效率柱** 及 **最近大任务与路由基线**；顶栏内联多方案槽热切换与 **一键总开关（开启/暂停即时生效）**：

<p align="center">
  <img src="./docs/images/ui-overview-dark.png" alt="IWDB — 成长总览（中性灰暗色主题）" width="100%" />
</p>

### 🌈 核心工作台与暗/亮双主题一览

<table>
  <tr>
    <td width="50%" valign="top">
      <p align="center"><strong>经验与增益 · Slate Bandit（亮色主题）</strong></p>
      <img src="./docs/images/ui-experiences-light.png" alt="经验与增益界面（亮色）" width="100%" />
      <p><sub>清晰区分 <code>GOLDEN</code> / <code>ACTIVE</code> / <code>CANDIDATE</code> 与 <code>DO</code> / <code>AVOID</code> / <code>PREFERENCE</code>（跨领域个人品味 DNA），实时展示 Wilson 胜率、命中返工率与 30 天规则回收站。</sub></p>
    </td>
    <td width="50%" valign="top">
      <p align="center"><strong>自适应 AHP 数学权重（暗色主题）</strong></p>
      <img src="./docs/images/ui-weights-dark.png" alt="AHP 自适应权重界面（暗色）" width="100%" />
      <p><sub>直观对比 <strong>工程代码</strong>、<strong>视觉与创作</strong>、<strong>产品开发</strong> 三大领域的客观先验、实时基线与贝叶斯自适应校准样本进度。</sub></p>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <p align="center"><strong>任务明细与 30 天回收站（亮色主题）</strong></p>
      <img src="./docs/images/ui-episodes-light.png" alt="任务明细与回收站界面（亮色）" width="100%" />
      <p><sub>逐轮审计 U/V/E/S 四维子分、返工标记与 <code>显式 ++</code> / <code>静默认可</code> / <code>复盘打分</code> 徽章，支持批量移入回收站恢复与 90 天自动月度归档压缩。</sub></p>
    </td>
    <td width="50%" valign="top">
      <p align="center"><strong>多方案槽与 5 层脱敏分享（暗色主题）</strong></p>
      <img src="./docs/images/ui-share-dark.png" alt="多方案槽与脱敏分享界面（暗色）" width="100%" />
      <p><sub>支持最多 5 个物理隔离方案槽（含 0 注入空白对照槽做真实 A/B 实测）、二次确认一键重置初始态，以及 5 层隐私脱敏 <code>.md</code> 经验包导出与导入。</sub></p>
    </td>
  </tr>
</table>

<br />

<h2 id="快速上手">🚀 快速上手</h2>

### 前置要求

- **Antigravity**（桌面端 / CLI）
- **Node.js `>= 22.5`**（直接使用内置 `node:sqlite`，**运行时零第三方依赖**）

### 方式 A：直接克隆即用（macOS / Linux，零构建步骤）

```bash
git clone https://github.com/TJYYDS/IWDB-plugin.git ~/.gemini/config/plugins/iwdb
```

克隆完成后重启或刷新 Antigravity 插件列表，确认 **`iwdb`** 已启用即可开始使用。初始即内置 **9 条跨领域大师级可进化种子**，第一天即可获得正反馈，同时全程接受你的真实 Bandit 优胜劣汰。

### 方式 B：克隆开发目录并一键安全部署（推荐开发者 / Windows）

```bash
git clone https://github.com/TJYYDS/IWDB-plugin.git
cd IWDB-plugin
node scripts/deploy.mjs
```

> [!IMPORTANT]
> `node scripts/deploy.mjs` 仅同步运行时代码到 `~/.gemini/config/plugins/iwdb`（并在 Windows 自动适配路径），**绝对不会覆盖** `$PLUGIN_DATA` 中你已积累的个人经验与 SQLite 账本。

---

### 🕹️ 日常使用与 3 条极简协作指令

总开关、多方案槽切换、数据曲线、任务/规则双回收站及 `.md` 导入导出均在左侧栏 **IWDB** 中点选完成；对话斜杠菜单仅保留 **3 条** 高价值指令：

| 入口 / 手势 / 指令 | 说明 |
| :--- | :--- |
| 左侧栏 **IWDB** | 一键开启/暂停 IWDB、黑/白主题切换、切换 5 个方案槽、查看质量与返工曲线、管理双回收站、脱敏导出/导入 `.md` 经验包 |
| 消息最开头 `++` / `--` 或自然语言打分 | 为上轮 T3 大任务打分归因（支持无空格 `++nice...` 与「打 90 分 / 没有问题 / 方向不对」，免疫正文与代码符号） |
| `/iwdb-retro` | 复盘近期 T3 大任务、为未评价或已静默认可的历史任务补评并计入 AHP 权重，提炼可复用方法论与个人品味 DNA |
| `/iwdb-consolidate` | 让 AI 语义合并冗余规则、审视黄金法则晋升与淘汰清单 |
| `/iwdb-help` | 随时在对话中呼出简洁速查手册 |

<br />

<h2 id="未来愿景与演进路线">🔭 未来愿景与演进路线</h2>

> **核心理念**：你的工程品味、视觉审美与踩坑总结，应该以人类可读的本地 Markdown 形式**永远属于你自己**，而不是被锁死在某一个厂商或单一 AI 客户端的黑盒里。

当前 IWDB 已有 **约 95% 的核心代码**（`src/math/`、`src/db/`、`src/seeds/`、`src/mcp/`、`src/ui/`）完全基于原生 Node.js 与标准 MCP 协议构建，天然跨平台；仅约 5% 的生命周期钩子薄适配层（`hooks.json` + `src/hooks/`）面向 Antigravity。

<p align="center">
  <img src="./docs/images/roadmap-zh.png" alt="IWDB 跨平台多 Agent 未来愿景与演进路线图" width="100%" />
</p>

| 阶段 | 目标版本 | 核心演进方向 | 当前状态 |
| :--- | :--- | :--- | :---: |
| **Phase 1** | `v0.4.x` — Antigravity 标杆参考版 | 按单轮 `T1/T2/T3` 路由、M1 + 3 领域 AHP + Slate Bandit、原生 MCP App 看板、30 天双回收站、5 层脱敏 `iwdb-pack/v2` | ✅ 已发布 |
| **Phase 2** | `v0.5.x` — 多 Agent 平台适配器矩阵 | 抽离约 5% 钩子适配层，让同一套 `iwdb-core` 内核无缝接入 **Claude Code**、**Cursor**、**OpenAI Codex CLI**、**Gemini CLI** 与任意 **MCP Host**——一次训练，跨工具通用 | 🚧 下一步 |
| **Phase 3** | `v0.6.x` — 开放经验包生态与基准验证 | 打造前端架构、3D/Blender、视频剪辑、Rust/Go、产品规范等社区垂直 `.md` 经验包，支持一键 Diff 审计与基于空白基准槽的可复现 A/B 评测 | 🧭 规划中 |
| **Phase 4** | `v1.0` — 多模态验真与团队规范基线 | 接入 CI 单测、视觉截图 Diff、渲染帧客观验真器；支持团队只读规范基线 + 个人品味叠加，始终坚持 **100% 本地优先、零遥测、零绑定** | 🔭 愿景 |

> [!NOTE]
> 欢迎一起共建 **Claude Code / Cursor / Codex CLI / Gemini CLI** 平台适配器或分享你的脱敏经验包！参阅 [docs/EXTENDING.md](./docs/EXTENDING.md) 或直接提交 Issue / PR。

<br />

<h2 id="数学模型与技术细节">🧮 数学内核与技术细节</h2>

<details>
<summary><strong>📐 核心算法：M1 加权几何平均、自适应 AHP、Slate Bandit 与三层取消豁免</strong></summary>

<br />

- **M1 加权几何平均**：综合用户反馈（$S_{\text{user}}$）、客观验真（$S_{\text{ver}}$）、执行效率（$S_{\text{eff}}$）与稳定性（$S_{\text{stab}}$）四维置信度加权几何均值，确保任一维度的严重翻车都会真实拉低总分，不会被算术平均掩盖。
- **3 套客观 AHP 先验 + 贝叶斯自适应校准**：内置 `coding` / `creative` / `product` 客观权重矩阵；在某领域累计满 20 次带反馈 T3 大任务后，按贝叶斯收缩平滑贴合你的个人真实品味，防止小样本过拟合。
- **精准分槽 Slate Bandit + 防连坐双门禁**：每次 T3 精准注入 `<=5` 条熟手基座 + `<=2` 条跨领域个人品味 `PREF` + `1` 条新人试炼（硬顶 `<= 600` Token）；单轮 Lift 经截断并按 $w_{\text{match}}/\sqrt{k}$ 分摊归因，须同时满足充分曝光、负增益与低胜率（`<45%`）才会隔离，避免单次 `--` 误杀无辜规则；零曝光试炼满 12 轮自动清理冷板凳。
- **三层早退 / 改错字豁免**：`<12s` 误触打断、只读取消或下轮改词重发（提示词相似度 `>= 55%`）均自动豁免 0 惩罚。
- **5 层隐私脱敏导出（`iwdb-pack/v2`）**：仅导出可分享的公开规则（绝不触碰 SQLite、工作区私有规则、本机路径、API Key、令牌与邮箱），可选附带 3 领域数学权重。

完整设计推导与公式见 [docs/PLAN.md](./docs/PLAN.md)。

</details>

<details>
<summary><strong>🗂️ 项目目录结构（运行时零第三方依赖）</strong></summary>

```text
.
├── plugin.json             # Antigravity 插件清单
├── hooks.json              # SessionStart / PreInvocation / Stop 生命周期钩子
├── mcp_config.json         # MCP Server 启动配置（跨环境自动探测 Node >= 22.5）
├── rules/AGENTS.md         # 精简大任务护航规则与静默经验协议
├── skills/                 # 3 个精简核心斜杠指令（/iwdb-retro, /iwdb-consolidate, /iwdb-help）
├── assets/
│   ├── logo.svg            # 中性灰阶「阶跃三角」矢量插件图标
│   └── dashboard.html      # 预构建单文件 MCP App 面板（无需 npm install 即可运行）
├── src/
│   ├── run-node.sh         # 统一跨环境 Node >= 22.5 启动器（Hooks & MCP 共用）
│   ├── config.mjs          # 默认配置与 3 套客观 AHP 权重先验
│   ├── seeds/              # 9 条跨领域大师级可进化初始种子
│   ├── db/                 # SQLite WAL/FTS5、Markdown 双向同步与多方案槽管理
│   ├── math/               # T1/T2/T3 路由、M1 评价、结算与静默补评、反馈解析、Bandit、隐私扫描、统计分析
│   ├── hooks/              # 轻量低延迟 Hook 适配层（~5% 平台相关代码）
│   ├── mcp/                # 零依赖 MCP Stdio Server（UTF-8 精确字节帧 + NDJSON）
│   └── ui/                 # 面板前端源码（CSS + JS）
├── scripts/                # 单文件 UI 打包、代码定位索引生成与安全部署脚本
├── tests/                  # 38 项单元测试、Hook 契约基准、防连坐保护与 60 轮闭环进化仿真
└── docs/                   # 完整方案文档、代码地图、交互原理流程图、README 视觉资产与扩展指南
```

</details>

<details>
<summary><strong>🛠️ 本地开发、回归验证与命令行工具</strong></summary>

<br />

仅修改看板前端源码（`src/ui/*`）才需要安装 `devDependencies`（`esbuild` 与 `@modelcontextprotocol/ext-apps`）；修改数学引擎、存储或 Hook 无需安装任何外部依赖：

```bash
npm test              # 运行全部 38 项单元测试、Hook 契约与 60 轮闭环进化仿真
npm run build:ui      # 重新构建单文件 assets/dashboard.html（需先 npm install）
npm run deploy        # 构建 UI 并安全同步部署到 ~/.gemini/config/plugins/iwdb
npm run doctor        # 检查 SQLite WAL、FTS5 索引、Markdown 同步与种子状态
npm run stats         # 命令行输出进化统计面板
npm run export        # 命令行执行 5 层脱敏导出 .md 经验包
```

延伸文档：[docs/PLAN.md](./docs/PLAN.md) · [docs/EXTENDING.md](./docs/EXTENDING.md) · [docs/iwdb_flow.html](./docs/iwdb_flow.html)

</details>

---

<div align="center">

<img src="./docs/images/logo.png" alt="IWDB 产品 Logo" width="52" />

<p><strong>IWDB — I Will Do Better</strong></p>
<p><sub>MIT 开源协议 · 零运行时依赖 · 100% 本地隐私优先</sub></p>
<p><sub>如果 IWDB 让你的 AI 真正越用越顺手，欢迎点一颗 ⭐ Star 支持！</sub></p>

</div>
