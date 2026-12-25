# IWDB — I Will Do Better

> *Don't just apologize "I will do better". Measure it, learn it, prove it.*

**IWDB** 是专为 **Antigravity** 打造的轻量级**数学闭环自我进化插件**，仅在**大项目与复杂任务**（前后端编程、3D 建模、视频剪辑、视觉与内容创作、产品开发）中唤醒护航；日常闲聊与小任务 **100% 休眠（`<10ms` · 0 Token · 零污染）**。

运行时**零第三方依赖**（基于 Node.js `>= 22.5` 内置 `node:sqlite` WAL/FTS5 与预构建原生 MCP App 看板），克隆即可直接使用。

---

## 核心特性

- **按单轮 T1 / T2 / T3 三级智能路由 + 0-Token 状态条（v0.4.1）**：不再按整个会话一刀切锁死，并在每轮对话上方以 0-Token 极简条实时标明当前分级：
  - **T1（休眠 · 0 注入 · 不计分）**：`/compact`、打招呼、`test`、找文件与概念问答 0 规则注入、0 打分，且完全透明不打断上轮大任务的延迟反馈归因链。
  - **T2（轻增益 · ≤3 条 · 不计分）**：跑小脚本、上传 GitHub、教程讲解、单张生图等轻任务，仅引用 `<= 3` 条已验证高相关经验（`<= 220` Token、0 试炼），不打分、不污染大任务统计。
  - **T3（全量闭环打分）**：程序开发、前端设计、3D 建模、视频剪辑、产品开发等重任务，启用分层分槽注入 + M1 数学评价 + `++`/`--` 与自然语言打分（如「打 90 分」「做得很好/方向不对」）+ Bandit/AHP 进化。
- **严格反水经验质量门禁**：不会因为普通夸赞（如 `++nice 做得不错`）、提问或一次性需求自动生成无效候选规则，亦拦截「当用户问 X 时回答 Y」类伪经验，确保只沉淀能跨项目真正提质提效的方法论。
- **原生可视化进化看板（MCP App）**：左侧栏直接打开，内置**一键总开关（开启/暂停即时生效）**、质量/耗时/Token/缓存增长曲线、**任务明细 & 经验规则双回收站**（默认保留 30 天自动清理，支持单/多选恢复、单/多选彻底删除及一键清空）以及 `.md` 脱敏分享与导入导出。
- **定期自动月度归档压缩（零膨胀）**：每 24 小时自动将超 90 天或超出 200 条明细上限的历史任务汇总压缩为月度统计（保留长期趋势，清理冗余明细与旧日志），亦可在看板一键手动触发。
- **多方案预设槽（Profile Slots）+ 空白对照模式**：支持最多 5 个物理隔离方案槽（默认提供主力槽 + 测试方案槽）及 0 注入纯采集对照模式，顶部一键热切换（零重启），方便做 A/B 效果对比或安全试用他人经验包。
- **统一脱敏分享与直导（`iwdb-pack/v2`）**：看板与 CLI 共享统一导出目录（默认 `~/Downloads`，可随时在看板修改）。导出的人类可读 `.md` 经验包经过 **5 层隐私脱敏扫描**（绝不碰 SQLite、私有项目、本地路径、密钥与邮箱），可选附带 3 领域数学权重，并支持他人直接导入（追加试炼或装入独立测试槽）。
- **9 条内置大师级可进化种子**：安装第一天即可带来正反馈，同时全程接受你本人的 Bandit 优胜劣汰。
- **零歧义 `++` / `--` 与自然语言打分**：仅识别消息最开头的 `++` / `--`（免疫正文符号、代码、CLI 参数与 Markdown 列表），并支持自然语言打分；配合看板任务明细 & 经验规则双回收站，误删误触随时单/多选恢复。
- **三层早退/改错字取消豁免**：`<12s`、只读取消或下轮提示词相似度 `>= 55%` 的改词重发自动豁免（0 惩罚）。
- **M1 加权几何平均 + 3 套客观 AHP 权重 + 自适应校准**：覆盖 `coding` / `creative` / `product`，满 20 次带反馈大任务后按贝叶斯收缩平滑拟合你的真实品味。
- **分层弹性注入 + 熟手/新人分槽（Slate Bandit）**：熟手槽 5–8 条稳定拉高交付质量，新人槽 1–2 条精准试炼归因，硬顶 Token 预算并保护 Prompt Cache。
- **双层存储（人类可读 Markdown + SQLite WAL/FTS5）**：直接手改 `.md` 经验档案即自动双向同步。

---

## 安装方法

### 前置要求

- **Antigravity**（桌面端 / CLI）
- **Node.js `>= 22.5`**（需使用内置 `node:sqlite` 模块）

### 方式 A：直接克隆安装（macOS / Linux，零构建步骤）

```bash
git clone https://github.com/TJYYDS/IWDB-plugin.git ~/.gemini/config/plugins/iwdb
```

克隆完成后重启或刷新 Antigravity 插件列表，确认 **`iwdb`** 已启用即可开始使用。

### 方式 B：克隆到开发目录并一键部署（推荐开发者 / Windows）

```bash
git clone https://github.com/TJYYDS/IWDB-plugin.git
cd IWDB-plugin
node scripts/deploy.mjs
```

> `node scripts/deploy.mjs` 会安全同步运行时文件到 `~/.gemini/config/plugins/iwdb`，**绝不会覆盖**已有数据目录（`$PLUGIN_DATA`）中的个人经验与 SQLite 账本。

---

## 快速上手与指令速查

所有日常操作（总开关、方案槽切换、数据统计、任务/规则双回收站、`.md` 导入导出）均直接在左侧栏 **IWDB 进化看板** 中完成；对话中仅保留 **3 个** 真正需要 AI 协作或速查的精简指令：

| 入口 / 手势 / 指令 | 说明 |
| :--- | :--- |
| 左侧栏 **IWDB 进化看板** | 一键开启/暂停 IWDB、切换多方案槽、查看真实增长、管理任务与规则双回收站、导出/导入 `.md` 经验包 |
| 消息最开头 `++` / `--` 或自然语言打分 | 给上轮 T3 大任务打分归因（支持无空格 `++nice...` 与「打 90 分 / 做得很好 / 方向不对」） |
| `/iwdb-retro` | 与 AI 对近期高价值 T3 大任务进行深度复盘，提炼真正可复用的工程/创作方法论 |
| `/iwdb-consolidate` | 让 AI 语义合并冗余规则、审视黄金晋升与自动淘汰清单 |
| `/iwdb-help` | 在对话中随时重新查看本速查手册 |

---

## 目录结构

```text
.
├── plugin.json             # Antigravity 插件清单
├── hooks.json              # SessionStart / PreInvocation / Stop 生命周期钩子
├── mcp_config.json         # MCP Server 启动配置（跨环境自动探测 Node >= 22.5）
├── rules/AGENTS.md         # 精简大任务护航规则与静默经验协议
├── skills/                 # 3 个精简核心斜杠指令（/iwdb-retro, /iwdb-consolidate, /iwdb-help）
├── assets/
│   ├── logo.svg            # 插件图标
│   └── dashboard.html      # 预构建单文件 MCP App 进化看板（无需 npm install 即可运行）
├── src/
│   ├── run-node.sh         # 统一跨环境 Node >= 22.5 启动器（Hooks & MCP 共用）
│   ├── config.mjs          # 默认配置与 3 套客观 AHP 权重先验
│   ├── seeds/              # 9 条跨领域大师级可进化初始种子
│   ├── db/                 # SQLite WAL/FTS5、Markdown 双向同步与多方案槽管理
│   ├── math/               # 复杂度门控、M1 评价、隐式/显式反馈、Bandit、隐私扫描、统计分析
│   ├── hooks/              # 轻量低延迟 Hook 实现
│   ├── mcp/                # 零依赖 MCP Stdio Server（支持精确字节帧与 NDJSON）
│   └── ui/                 # 进化看板前端源码
├── scripts/                # UI 打包与安全部署脚本
├── tests/                  # 单元测试、Hook 契约基准与 60 轮闭环进化仿真
└── docs/                   # 完整方案文档、交互原理流程图与二次扩展指南
```

---

## 本地开发与验证

修改前端看板（`src/ui/*`）才需要安装 `devDependencies`（`esbuild` 与 `@modelcontextprotocol/ext-apps`）；修改引擎或 Hook 无需任何外部依赖：

```bash
npm test              # 运行全套单元测试、Hook 契约与 60 轮闭环进化仿真
npm run build:ui      # 重新构建单文件 assets/dashboard.html（需先 npm install）
npm run deploy        # 构建 UI 并安全同步部署到 ~/.gemini/config/plugins/iwdb
npm run doctor        # 检查 SQLite WAL、FTS5 索引、Markdown 同步与种子状态
npm run stats         # 命令行输出进化统计面板
npm run export        # 命令行脱敏导出经验包
```

更多关于设计原理、数学建模与扩展点，请参阅：
- [docs/PLAN.md](./docs/PLAN.md) — 完整架构与数学评价方案
- [docs/iwdb_flow.html](./docs/iwdb_flow.html) — 交互式运行原理流程图
- [docs/EXTENDING.md](./docs/EXTENDING.md) — 配置热更新与二次开发指南

## License

[MIT](./LICENSE)
