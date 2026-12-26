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

1. Call MCP tool `iwdb_manage` with `{"action": "list_pending"}` and `iwdb_stats` to inspect recent big-task scores, friction spans, and un-distilled episodes.
2. Summarize the top 1–3 high-information-gain moments concisely:
   - What went smoothly (candidate `DO` rules + verification shortcut).
   - Where friction/retries/corrections happened (candidate `AVOID` pitfalls).
3. Propose concrete **conceptual / workflow / task-allocation / design-standard** `WHEN -> DO / AVOID` cards (same caliber as the 9 starter seeds — e.g. workflow orchestration, sub-task decomposition, architectural/debugging discipline, visual & UX craft; strictly skip single-file line patches, Q&A templates, one-off shortcuts, or generic truisms) and ask the user to confirm or tweak.
4. For confirmed items, call `iwdb_record` (passing `draftId` if polishing an existing `++`/`--` draft, plus `conversationId` / `episodeId` to close pending items).
5. Remind the user that all readable cards live under `$PLUGIN_DATA/profiles/<slot>/experiences/` and any rule or episode can be managed, restored, or purged anytime inside the sidebar **IWDB 进化看板** Recycle Bins.
