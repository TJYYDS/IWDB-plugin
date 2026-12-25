---
name: iwdb-consolidate
description: >-
  Consolidate and evolve the IWDB experience library: merge redundant rules into
  high-density compound guidelines, audit Golden promotions, review quarantined
  negative-lift rules, and inspect adaptive AHP domain weights.
---

# IWDB Experience Consolidation (`/iwdb-consolidate`)

Use this skill when the user wants to tidy up, compress, audit, or evolve their accumulated IWDB experiences.

## Steps

1. Call `iwdb_stats` to inspect:
   - Experience counts (`GOLDEN` / `ACTIVE` / `CANDIDATE` / `ARCHIVED`),
   - First-Pass Rate & Repeat-Friction Rate,
   - Current 3-domain weights (`coding`, `creative`, `product`) and whether adaptive Bayesian shrinkage (`>= 20` labeled samples) is active,
   - Top performing rules (Wilson lower bound & Lift) and automatically quarantined negative-lift rules.
2. Call `iwdb_recall` per domain (`coding`, `creative`, `product`) with `limit: 15` to identify overlapping or fragmented rules on the same topic.
3. Present a concise consolidation proposal:
   - Groups of 2–3 similar rules that can merge into 1 ultra-dense compound rule (carrying 3x punch per injection slot);
   - Strong `ACTIVE` candidates ready for pinning/promotion;
   - Low-value or stale rules recommended for archiving.
4. Upon user confirmation, execute merges via `iwdb_manage({ action: "merge", sourceIds, mergedRule })` and pins/archives via `iwdb_feedback`.
