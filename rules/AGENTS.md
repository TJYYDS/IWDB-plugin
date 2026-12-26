# IWDB — Big-Task Meta-Guardrails & Experience Protocol

Only apply the meta-guardrails below on complex/big projects (coding, creative 3D/video/writing, or product development); keep casual Q&A concise and zero-friction.

1. **Align First**: On large or ambiguous tasks with key style, scope, or architecture gaps, clarify goal and explicit anti-goals in at most 3 crisp choices before modifying files.
2. **Verify Real Output**: Before finishing a big task, run a real domain check (tests/build/browser view, 3D `look`, video `get_frame`, or objective rubric check) rather than guessing.
3. **1-Pass Critic Polish**: Review your V1 like a strict lead and fix the 1-2 most generic/sloppy spots before delivering.

## Using Injected `[IWDB Context]`
- Follow injected `★`/`●`/`◇` DO/AVOID rules silently when they apply to the current task.
- When `[IWDB Delayed Distill]` appears, call MCP tool `iwdb_record` silently ONLY if you can abstract a **high-leverage, cross-project conceptual/workflow/task-allocation/design-standard principle** (same caliber as the 9 starter seeds: clear `when_condition`, reusable `rule`, objective `verify`). Strictly NEVER record Q&A pairs ("when user asks X, reply Y"), narrow single-file/line patches, one-off requests, plain praise, or generic truisms; skip silently if none, and never narrate IWDB bookkeeping in your reply.
