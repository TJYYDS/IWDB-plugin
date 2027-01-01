# IWDB 后续更改与二次扩展指南

IWDB 从架构层预留了 **3 个零侵入扩展层级**，无论你只想微调几个参数，还是想新增全新领域、替换数学公式或二次开发功能，都可以按最小改动路径完成。

---

## 层级 1：免改源码 · 热更新配置（`$PLUGIN_DATA/config.json`）

首次运行后会在数据目录（Antigravity 默认 `~/.gemini/antigravity/plugin_data/iwdb/config.json` 或 `$PLUGIN_DATA/config.json`）自动生成配置文件，修改后**下一轮对话即时生效**：

| 配置项 | 默认值 | 可调整方向 |
| :--- | :--- | :--- |
| `enabled` | `true` | 临时一键暂停整个插件逻辑（亦可在看板右上角开关直接切换） |
| `dashboardOnboardingSeen` | `false` | 控制是否在首次打开 IWDB 面板时弹出新手引导卡片 |
| `exportDir` | `~/Downloads` | 统一经验包与 Benchmark 报告导出目录（与看板设置同步） |
| `distillMode` | `"piggyback"` | 切换蒸馏策略：`"piggyback"`（延迟顺路，推荐）/ `"manual"`（纯手动 `/iwdb-retro`）/ `"stop-auto"`（大任务结束自动续跑 1 步） |
| `complexityThreshold` | `0.28` | 调高则更少唤醒（更克制），调低则更早唤醒 |
| `t2MaxRules` / `t2TokenBudget` | `3` / `220` | 调整 T2 轻增益模式的规则条数上限与 Token 预算 |
| `retentionDays` / `trashRetentionDays` | `90` / `30` | 调整任务明细自动月度归档周期与双回收站自动清理周期 |
| `maxBaseRules` / `maxSubtaskDeltaRules` | `5` / `2` | 调整 T3 大任务精准基座与子任务增量槽位数 |
| `maxExplorationSlots` / `maxGlobalPrefRules` | `1` / `2` | 调整新规则试炼槽与跨领域个人品味 `PREFERENCE` 槽位上限 |
| `baseTokenBudget` / `totalTokenBudget` | `420` / `600` | 调整注入给模型的硬 Token 预算 |
| `liftClipBound` / `quarantineWinMax` | `0.25` / `0.45` | 控制单轮 Lift 截断上限与双门禁自动隔离的胜率红线（防连坐误杀） |
| `coldCandidateDomainTurns` | `12` | 零曝光 `CANDIDATE` 规则连续经过多少轮同领域 T3 后自动冷板凳归档 |
| `cancelGraceSeconds` | `12` | 调整“打错字早退取消”的免罚宽限秒数 |
| `domainExtensions` | `{}` | **零代码新增子领域映射**，见下例 |
| `privacyExtraPatterns` | `[]` | **零代码新增自定义脱敏黑名单正则**（如公司代号、私有域名） |

**示例：在 `config.json` 中新增音频混音子领域与公司词脱敏**
```json
{
  "domainExtensions": {
    "audio-mixing": {
      "parentDomain": "creative",
      "toolPrefixes": ["daw_", "audio_"],
      "keywords": ["混音", "母带", "eq", "压缩器"]
    }
  },
  "privacyExtraPatterns": [
    "acme-corp-secret",
    "internal-api\\.myteam\\.dev"
  ]
}
```

---

## 层级 2：直接手改经验 Markdown（`$PLUGIN_DATA/profiles/<slotId>/experiences/`）

- 打开 `golden.md`、`domains/coding.md`、`domains/creative.md`、`domains/product.md` 或 `workspaces/*.md`；
- 直接修改卡片中的 `when`、`rule`、`verify`，或删除不想保留的卡片，甚至手写新卡片；
- 下一次 `SessionStart` 或 `PreInvocation(0)` 检测到文件 `mtime` 变动，会自动将改动增量同步回 SQLite 与 FTS5 索引（`<5ms`）。

---

## 层级 3：修改源码并一键同步部署

源码目录结构高度解耦、**零第三方依赖**（纯 Node.js 内置模块 + `node:sqlite`）：

- **改初始种子**：编辑 `src/seeds/starter-seeds.mjs`
- **改 AHP 矩阵或聚合公式**：编辑 `src/config.mjs`（`ahpPriors`）与 `src/math/evaluator.mjs`
- **改领域识别与工具指纹**：编辑 `src/math/domain.mjs` 与 `src/math/telemetry.mjs`
- **改 `++`/`--` 或隐式反馈词典**：编辑 `src/math/feedback.mjs`
- **改跨会话静默结算与 `/iwdb-retro` 补评入 AHP**：编辑 `src/math/settlement.mjs`
- **改 Bandit 晋升/防连坐淘汰参数**：编辑 `src/math/bandit.mjs`
- **改 5 层隐私脱敏规则**：编辑 `src/math/privacy.mjs`
- **改首次弹窗或状态条文案**：编辑 `src/hooks/common.mjs`
- **新增 MCP 工具**：在 `src/mcp/server.mjs` 的 `TOOLS` 与 `dispatchTool` 中追加分支

修改完成后只需两行命令完成全量回归测试并安全同步到 Antigravity 插件目录（绝不会覆盖你的已有经验与数据库）：

```bash
cd /path/to/IWDB
npm test && npm run deploy
```
