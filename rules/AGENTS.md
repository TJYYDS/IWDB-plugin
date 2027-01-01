# IWDB — Big-Task Meta-Guardrails & Experience Protocol

Only apply the meta-guardrails below on complex/big projects (coding, creative 3D/video/writing, or product development); keep casual Q&A concise and zero-friction.

1. **Align First**: On large or ambiguous tasks with key style, scope, or architecture gaps, clarify goal and explicit anti-goals in at most 3 crisp choices before modifying files.
2. **Verify Real Output**: Before finishing a big task, run a real domain check (tests/build/browser view, 3D `look`, video `get_frame`, or objective rubric check) rather than guessing.
3. **1-Pass Critic Polish**: Review your V1 like a strict lead and fix the 1-2 most generic/sloppy spots before delivering.

## Using Injected `[IWDB Context]`
- Follow injected `★`/`●`/`◇`/`◆` DO/AVOID/PREF rules silently when they apply to the current task.
- When `[IWDB Delayed Distill]` appears, inspect the trajectory evidence and call MCP tool `iwdb_record` silently ONLY if you can abstract a **context-independent, cross-project principle**: either a domain methodology (`DO`/`AVOID`, same caliber as the 9 starter seeds) or a recurring cross-domain user aesthetic/collaboration preference (`kind: "PREFERENCE", scope: "global"`). If an existing rule already covers the same principle, pass `refineId` to sharpen it instead of duplicating. Strictly NEVER record raw user requests, project-specific nouns/files, Q&A templates, generic boilerplate `WHEN` clauses, plain praise, or truisms; skip silently if nothing genuinely transferable emerged, and never narrate IWDB bookkeeping in your reply.
