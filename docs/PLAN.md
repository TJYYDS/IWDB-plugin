# IWDB（I Will Do Better）— Antigravity 自我进化经验插件终版实施方案

> **Slogan**: *Don't just apologize "I will do better". Measure it, learn it, prove it.*

## Goal Description

构建一个轻量挂载于 Antigravity 对话生命周期的原生插件 **`iwdb`**，作为冻结大模型的**外挂式“可训练前额叶”（非参数化测试时策略优化）**：
1. **按单轮 T1 / T2 / T3 三级路由，小任务彻底休眠**：`T1` 休眠（`/compact`/闲聊/找文件 0 注入不计分且透传反馈链），`T2` 轻增益（小脚本/GitHub/教程/生图引用 `<=3` 条不计分），`T3` 全量闭环（前后端编程、3D 建模、视频剪辑、产品开发全量护航与打分），并在每轮顶部展示 0-Token 分级条。
2. **首次打开看板引导卡片 + 9 条可进化初始种子 + 一键总开关**：首次打开左侧 **IWDB 进化看板** 弹出新手引导（不打扰对话正文），右上角提供一键总开关，预装 9 条经验证的跨领域大师种子，确保 Day-1 正反馈。
3. **客观数学评价 + 延迟反馈归因**：以经论文与顶级工程共识验证的 **3 套客观 AHP 权重矩阵 + M1 加权几何平均 + 置信度掩码重归一化** 量化任务质量，并在下一轮延迟结算 **`++` / `--` 显式反馈**与隐式行为反馈，同时豁免“改错字早退取消”。
4. **越用越强、自动汰劣的闭环进化**：通过 **双层存储（人类可读 Markdown 档案 + Node v26 原生 SQLite WAL/FTS5 引擎）** 与 **分槽 Bandit（成熟经验 6–10 条保火力 + 新规则 1–2 槽精准试炼）** 驱动经验晋升与负增益自动淘汰。
5. **零隐私泄露的经验包分享**：内置 5 层脱敏拦截导出机制，可安全分享经实战验证的领域经验包；导入方自动以 `CANDIDATE` 接入本地 Bandit 检验适配。

可视化交互原理图见：[iwdb_flow.html](./iwdb_flow.html)
后续自定义与扩展方式见：[EXTENDING.md](./EXTENDING.md)

---

## 1. 工程与部署路径

- **工程源码与文档归档路径**：`<repo-root>/`
- **Antigravity 插件本体路径**：`~/.gemini/config/plugins/iwdb/`（通过 `npm run deploy` 一键安全同步，不触碰持久化用户数据）
- **持久化用户数据目录**：`$PLUGIN_DATA`（Antigravity 默认 `~/.gemini/antigravity/plugin_data/iwdb/`）
  - `config.json`：热更新运行时配置（总开关、导出目录、多方案槽列表、阈值、自定义领域、隐私正则，免改源码）
  - `profiles/<slotId>/experiences/`：人类可读 Markdown 档案（`golden.md`、`domains/{coding,creative,product}.md`、`workspaces/*.md`）
  - `profiles/<slotId>/engine/iwdb.sqlite`：Node `>= 22.5` 原生 SQLite WAL + FTS5 数学账本与双回收站（严禁导出）

---

## 2. 数学评价与经验进化模型

### 2.1 复杂度门控 $C(\tau)$
$$f(x; \tau_0) = 1 - e^{-x / \tau_0}$$
$$C(\tau) = 0.30\, f(N_{\text{tool}}; 8) + 0.25\, f(N_{\text{asset}}; 3) + 0.25\, f(N_{\text{inv}}; 4) + 0.20\, \mathbb{I}_{\text{signal}}(\tau)$$

### 2.2 任务质量分 $Q_{\text{geo}}(\tau)$（M1 加权几何平均 + 置信度重归一化）
$$\tilde{w}_i = \frac{w_i \cdot c_i}{\sum_{j=1}^{4} w_j \cdot c_j}, \qquad \bar{c}(\tau) = \sum_{j=1}^{4} w_j c_j$$
$$Q_{\text{geo}}(\tau) = \prod_{i=1}^{4} (S_i + \epsilon)^{\tilde{w}_i} - \epsilon \quad (\epsilon = 0.01)$$

### 2.3 3 套客观 AHP 初始权重与贝叶斯收缩校准

| 领域分类 | $w_{\text{user}}$ | $w_{\text{ver}}$ | $w_{\text{eff}}$ | $w_{\text{stab}}$ | 一致性 $CR$ |
| :--- | :---: | :---: | :---: | :---: | :---: |
| **工程代码类 (`coding`)** | `0.385` | `0.385` | `0.143` | `0.087` | `0.0076` ✅ |
| **视觉与内容创作类 (`creative`)** | `0.507` | `0.264` | `0.143` | `0.086` | `0.0078` ✅ |
| **产品开发类 (`product`)** | `0.455` | `0.263` | `0.141` | `0.141` | `0.0038` ✅ |

满 $\ge 20$ 条带真实反馈大任务后按贝叶斯收缩平滑拟合个人权重：
$$w_i = (1 - \lambda_n)\, w_i^{\text{AHP}} + \lambda_n\, w_i^{\text{data}}, \qquad \lambda_n = \frac{n}{n + 20}$$

### 2.4 分槽 Bandit 与生命周期演化
- 优势归一化奖励（$\kappa = 10$）：$r(\tau) = \sigma\!\big(10 \cdot (Q_{\text{geo}}(\tau) - \bar{Q}_d)\big)$；
- 相关性分摊 Beta 更新：$\Delta_e = \eta \cdot \bar{c}(\tau) \cdot \frac{m_e}{\sqrt{K_{\text{eff}}}}$（显式 $\eta=2.0$，隐式 $\eta=0.4$）；
- 晋升 `GOLDEN`：$\ge 3$ 独立会话且 90% Wilson 下界 $L(e) \ge 0.65$（上限 15 条）；
- 负增益隔离 `ARCHIVED`：曝光 $\ge 5$ 且 $\text{Lift}(e) < -0.08$ 自动淘汰；
- 分槽注入：Exploitation 熟手槽（基座 5–8 条，子任务增量 2–3 条，整场总控 6–10 条 `≤ 650 tokens`）+ Exploration 新人试炼槽（1–2 条）。

---

## 3. 安全与容错护栏
- **打错字中途取消三重豁免**：`< 12s` 或 `0` 写操作即取消 → `VOIDED`；下轮提示词重合度 $\ge 55\%$ 且无指责 → `VOIDED`；
- **零歧义 `++`/`--` + 自然语言打分 + 双回收站**：仅认消息最开头 `++`/`--`（支持无空格）与自然语言打分，严格反水/反问答门禁拦截无效规则；看板内置任务明细与经验规则双回收站（30 天保留，支持单/多选恢复与彻底删除）；
- **中文转折后置优先**：先扬后抑句式以后半句极性为准；
- **百 MB 日志恒定 `<10ms`**：字节偏移增量尾读 + SQLite WAL + 原子文件写入 + 全链路 Fail-Open；
- **5 层隐私脱敏导出**：不碰 `.sqlite`、跳过 `workspaces/*`、剥离 `evidence`、正则+高熵密钥/路径/PII 拦截、明文审阅。
