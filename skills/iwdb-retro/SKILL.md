---
name: iwdb-retro
description: >-
  Run an interactive IWDB retrospective on recent big tasks: inspect mathematical
  scores, friction/highlight evidence spans, review pending distillations, and
  co-curate structured WHEN -> DO / AVOID rules with the user.
---

# IWDB Retrospective (`/iwdb-retro`)

Use this skill when the user asks to review a big task, run `/iwdb-retro`, or audit pending IWDB experiences.

## Steps

1. Call MCP tool `iwdb_manage` with `{"action": "list_pending", "conversationId": "<current-conversation-id-if-known>"}` (omit `conversationId` if reviewing across all sessions) and `iwdb_stats` to inspect:
   - Un-distilled `pending` experience items;
   - Un-evaluated (`unfinalizedEpisodes`, still `待反馈`) big tasks;
   - **Silently auto-settled (`weaklyRatedEpisodes`, e.g. `静默认可` / `继续推进`, `c_user < 0.45`) big tasks in this session that have NOT yet entered AHP weight calibration.**
2. Summarize concisely in two crisp parts:
   - **待补评 / 可升级入 AHP 的任务（如有）**：分别列出 `待反馈` 与 `静默认可（未入 AHP）` 的大任务（附 ID、当前分数与摘要），邀请用户给出真实评价（如 `++` / `--` / `85分`；或一句话确认“都给好评”）。提醒用户：补评后将自动覆盖原静默评价、计入 **AHP 权重校准样本（满 20 条开启自适应）**，且不会重复累加曝光次数。
   - **高价值经验草案（1–3 条）**：提炼真正跨项目可复用的 `WHEN -> DO / AVOID` 方法论或跨领域个人品味 DNA（`kind: "PREFERENCE", scope: "global"`），严格过滤单项目专有名词、微补丁、问答模板和空话。
3. Once confirmed (or if the user already indicated their ratings/approval):
   - Call `iwdb_manage` with `{"action": "settle_episodes", "ratings": [...]}` to rate unfinalized tasks AND upgrade silently-settled tasks into real AHP calibration samples (pass `settleAllSilent: true` only for unrated tasks the user wants left as silent accept);
   - Call `iwdb_record` for confirmed experience rules (passing `refineId` when sharpening an existing rule, plus `conversationId` / `episodeId` to mark pending items distilled).
4. Remind the user that all readable cards live under `$PLUGIN_DATA/profiles/<slot>/experiences/` and the sidebar **IWDB** panel auto-refreshes when opened.
