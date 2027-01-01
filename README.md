<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./docs/images/hero-dark-en.png" />
  <source media="(prefers-color-scheme: light)" srcset="./docs/images/hero-light-en.png" />
  <img alt="IWDB — I Will Do Better Hero Banner" src="./docs/images/hero-dark-en.png" width="100%" />
</picture>

<br />

<p>
  <a href="./README.md"><img src="https://img.shields.io/badge/Language-English-0EA5E9?style=for-the-badge" alt="English" /></a>
  <a href="./README.zh-CN.md"><img src="https://img.shields.io/badge/语言-简体中文-1E293B?style=for-the-badge" alt="简体中文" /></a>
</p>

<p>
  <img src="https://img.shields.io/badge/Version-v0.4.3-0EA5E9?style=flat-square" alt="Version v0.4.3" />
  <img src="https://img.shields.io/badge/Node.js-%E2%89%A522.5-10B981?style=flat-square&logo=node.js&logoColor=white" alt="Node.js >= 22.5" />
  <img src="https://img.shields.io/badge/Runtime_Deps-0-8B5CF6?style=flat-square" alt="Zero Runtime Dependencies" />
  <img src="https://img.shields.io/badge/Storage-Markdown_%2B_SQLite_FTS5-F59E0B?style=flat-square" alt="Markdown + SQLite FTS5" />
  <a href="./LICENSE"><img src="https://img.shields.io/badge/License-MIT-334155?style=flat-square" alt="MIT License" /></a>
</p>

<p>
  <a href="#why-iwdb">Why IWDB</a> ·
  <a href="#how-it-works">How It Works</a> ·
  <a href="#native-dashboard">Dashboard UI</a> ·
  <a href="#quick-start">Quick Start</a> ·
  <a href="#future-vision--roadmap">Future Vision</a> ·
  <a href="#mathematical-model">Math Engine</a>
</p>

</div>

---

> **IWDB (*I Will Do Better*)** is a lightweight, **mathematical closed-loop self-evolution engine** built for **Antigravity** (and architected with a ~95% platform-agnostic core for future AI coding & creative agents).
>
> Instead of dumping messy chat transcripts into your context window, IWDB evaluates your real big projects with **M1 weighted geometric scoring + adaptive AHP weights**, distills reusable **`WHEN → DO / AVOID`** playbooks behind strict anti-noise quality gates, and evolves them with a **Slate Multi-Armed Bandit** — while staying **100% asleep (`<10ms · 0 tokens`)** on casual turns.

<br />

<h2 id="why-iwdb">⚡ Why IWDB?</h2>

Most "AI memory" tools fail in production for three predictable reasons: they pollute prompts with trivial chat snippets, inflate token bills on every turn, and never prove whether a saved rule actually helped. IWDB solves all three mathematically:

| Pain Point | Naive Prompt / Memory Tools | **IWDB (v0.4.3)** |
| :--- | :--- | :--- |
| **Casual Turn Overhead** | Injects context & scores even on `"hi"`, `test`, or `/compact` | **Per-Turn `T1 / T2 / T3` + Live Escalation Ladder**: T1 sleeps at `<10ms · 0 tokens`, and short confirmations that expand into heavy work auto-escalate `T1 → T2 → T3` with 0-token banners |
| **Garbage Rules** | Saves `"++nice"` or verbatim chat prompts as fake lessons | **Trajectory-Grounded Distillation + 4D Gate**: Strips chat deictics & one-offs; keeps only transferable methods & cross-domain **Taste DNA (`PREFERENCE`)**, evolving overlaps in place via `refineId` |
| **Silent Users Don't Train** | Skipping explicit ratings leaves episodes stuck unfinalized | **User-Centric Rework Rate + Silent Accept**: User silence = 0% rework; stale clean turns auto-settle in the background, and `/iwdb-retro` lets you retroactively add AHP ratings anytime |
| **Collective-Punishment Wipeouts** | One `--` kills every innocent co-injected rule at once | **Credit-Split Lift + Dual-Gate Quarantine**: Clips & splits single-turn lift by $w_{\text{match}}/\sqrt{k}$ and requires low win rate (`<45%`) + negative lift + sufficient exposures before archiving |
| **Vendor Lock-In & Privacy** | Opaque cloud vector DB holding proprietary code snippets | **100% Local-First**: Human-editable `*.md` synced with SQLite WAL/FTS5 + **5-Layer Privacy Sanitizer** for sharing `.md` packs |

<br />

### 🎯 Per-Turn `T1 / T2 / T3` Smart Routing (0-Token Status Bar)

Every reply displays a native **0-Token status strip** right above the message — zero ambiguity about whether IWDB is sleeping, lightly assisting, or running a full closed-loop evaluation:

<p align="center">
  <img src="./docs/images/tier-bars-en.png" alt="IWDB Per-Turn T1 T2 T3 0-Token Status Bars" width="100%" />
</p>

<br />

<h2 id="how-it-works">🔄 How It Works — Dual-Loop Architecture</h2>

IWDB splits execution into a **sub-30ms Fast Online Loop** (zero mid-turn interruption) and an **Async Slow Evolution Loop** (mathematical scoring, anti-noise distillation, Slate Bandit evolution, and local Markdown ↔ SQLite persistence):

<p align="center">
  <img src="./docs/images/flowchart-en.png" alt="IWDB Dual-Loop Mathematical Evolution Architecture Flowchart" width="100%" />
</p>

> [!TIP]
> Want to inspect every node interactively? Open [docs/iwdb_flow.html](./docs/iwdb_flow.html) in any browser — click any stage to see exact latency, token budget, and mathematical formulas.

<br />

<h2 id="native-dashboard">🎨 Native Quiet-Precision Dashboard (MCP App)</h2>

Open **IWDB** straight from Antigravity's left sidebar — zero external server, zero `npm install` at runtime, pure **Neutral Gray Dark & Light** themes (one-click switchable), and **zero emojis** with crisp monochrome line icons across 5 workspaces.

### 📈 Growth Overview — Prove the Gain with Quality & Rework Metrics

Track **Quality Score**, **User Rework Rate / One-Shot Delivery**, **Turn Latency**, **Total Tokens & Cache Hit Rate**, **segmented efficiency stacks**, and **live recent tasks + domain baselines** — with an inline top-bar **Profile Slot switcher** and instant **Master ON/OFF Toggle**:

<p align="center">
  <img src="./docs/images/ui-overview-dark.png" alt="IWDB — Growth Overview (Neutral Gray Dark Mode)" width="100%" />
</p>

### 🌈 Workspace Views (Switchable Dark & Light Neutral Themes)

<table>
  <tr>
    <td width="50%" valign="top">
      <p align="center"><strong>Experiences &amp; Slate Bandit (Light Mode)</strong></p>
      <img src="./docs/images/ui-experiences-light.png" alt="Experiences and Slate Bandit View" width="100%" />
      <p><sub>Filter <code>GOLDEN</code> / <code>ACTIVE</code> / <code>CANDIDATE</code> and cross-domain <code>PREFERENCE</code> Taste DNA cards with Wilson win rates, per-rule rework impact, and a 30-day Experience Recycle Bin.</sub></p>
    </td>
    <td width="50%" valign="top">
      <p align="center"><strong>Adaptive AHP Weights (Dark Mode)</strong></p>
      <img src="./docs/images/ui-weights-dark.png" alt="Adaptive AHP Weights View" width="100%" />
      <p><sub>Compare Objective Priors, live quality baselines, and Bayesian calibration progress across <strong>Coding</strong>, <strong>Creative</strong>, and <strong>Product</strong> domains.</sub></p>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <p align="center"><strong>Episodes Audit &amp; 30-Day Recycle Bin (Light Mode)</strong></p>
      <img src="./docs/images/ui-episodes-light.png" alt="Episodes Audit and Recycle Bin View" width="100%" />
      <p><sub>Inspect per-turn U/V/E/S sub-scores, rework tags, and <code>explicit ++</code> / <code>silent accept</code> / <code>retro rating</code> badges, with batch soft-delete &amp; restore plus 90-day monthly rollup compaction.</sub></p>
    </td>
    <td width="50%" valign="top">
      <p align="center"><strong>Profile Slots &amp; 5-Layer Sanitized Share (Dark Mode)</strong></p>
      <img src="./docs/images/ui-share-dark.png" alt="Profile Slots and Privacy-Sanitized Pack Sharing View" width="100%" />
      <p><sub>Run up to 5 isolated Profile Slots (including 0-injection Baseline for A/B trials), two-step factory reset, and export/import human-readable <code>.md</code> Experience Packs scrubbed by a 5-layer privacy scanner.</sub></p>
    </td>
  </tr>
</table>

<br />

<h2 id="quick-start">🚀 Quick Start</h2>

### Prerequisites

- **Antigravity** (Desktop App or CLI)
- **Node.js `>= 22.5`** (uses built-in `node:sqlite` — **zero third-party runtime dependencies**)

### Option A: Direct Clone (macOS / Linux — Zero Build Step)

```bash
git clone https://github.com/TJYYDS/IWDB-plugin.git ~/.gemini/config/plugins/iwdb
```

Restart or refresh your Antigravity plugins list and verify **`iwdb`** is enabled. You get **9 battle-tested starter seeds** on day one — all subject to your own Bandit selection.

### Option B: Developer Clone & Safe Deploy (macOS / Linux / Windows)

```bash
git clone https://github.com/TJYYDS/IWDB-plugin.git
cd IWDB-plugin
node scripts/deploy.mjs
```

> [!IMPORTANT]
> `node scripts/deploy.mjs` syncs only runtime code into `~/.gemini/config/plugins/iwdb` (and automatically configures Windows paths). It **never overwrites** your persistent personal experiences or SQLite ledger inside `$PLUGIN_DATA`.

---

### 🕹️ Everyday Controls & Sleek 3-Command Menu

All routine toggles, dark/light switching, slot switches, dual recycle bins, analytics, and `.md` pack imports/exports live inside the sidebar **IWDB** panel. Your slash menu stays razor-clean with just **3 collaborative commands**:

| Gesture / Command | Purpose |
| :--- | :--- |
| Sidebar **IWDB** | Master ON/OFF toggle, Dark/Light switch, 5 Profile Slots, Quality & Rework Charts, Dual 30-day Recycle Bins, `.md` Pack Export/Import |
| Start message with `++` / `--` or natural language | Grade the previous T3 big task (supports no-space `++nice...` and phrases like `"score 90"` / `"no issues"` / `"wrong direction"` — ignores `++`/`--` inside code or lists) |
| `/iwdb-retro` | Review recent T3 tasks, retroactively upgrade unrated or silently-accepted turns into AHP calibration, and distill reusable rules & global Taste DNA |
| `/iwdb-consolidate` | Semantically merge redundant rules, review Golden promotions, and audit quarantined entries |
| `/iwdb-help` | Display the concise quick-reference card anytime inside chat |

<br />

<h2 id="future-vision--roadmap">🔭 Future Vision &amp; Multi-Agent Roadmap</h2>

> **Core Philosophy**: Your engineering taste, creative standards, and hard-won debugging playbooks should belong to **you** in portable, human-readable local Markdown — never trapped inside a single AI vendor or model session.

Today, **~95% of IWDB** (`src/math/`, `src/db/`, `src/seeds/`, `src/mcp/`, `src/ui/`) is already pure Node.js + standard MCP/MCP Apps and **completely platform-agnostic**. Only the thin ~5% lifecycle hook adapter (`hooks.json` + `src/hooks/`) is specific to Antigravity.

<p align="center">
  <img src="./docs/images/roadmap-en.png" alt="IWDB Multi-Agent Future Vision and Roadmap" width="100%" />
</p>

| Phase | Target | Key Deliverables | Status |
| :--- | :--- | :--- | :---: |
| **Phase 1** | `v0.4.x` — Antigravity Reference Edition | Per-turn `T1/T2/T3` routing, M1 + 3 AHP priors + Slate Bandit, Native MCP App Dashboard, Dual 30-day Recycle Bins, 5-layer sanitized `iwdb-pack/v2` | ✅ Shipped |
| **Phase 2** | `v0.5.x` — Multi-Agent Platform Adapters | Decouple the ~5% hook adapter layer to support **Claude Code**, **Cursor**, **OpenAI Codex CLI**, **Gemini CLI**, and any standard **MCP Host** — train once, carry your evolved playbook everywhere | 🚧 Next |
| **Phase 3** | `v0.6.x` — Open Experience Pack Ecosystem | Community-curated, privacy-audited `.md` packs (Frontend Systems, 3D/Blender, Video Editing, Rust/Go, Product Specs), one-click pack diff/merge, reproducible A/B baseline benchmarks | 🧭 Planned |
| **Phase 4** | `v1.0` — Multi-Modal Verifiers & Team Baselines | Objective CI / visual-diff / render verification plugins, read-only team rule baselines layered under private personal taste — staying 100% local-first with zero telemetry | 🔭 Vision |

> [!NOTE]
> Want to help build an adapter for **Claude Code**, **Cursor**, **Codex CLI**, or **Gemini CLI**? Check [docs/EXTENDING.md](./docs/EXTENDING.md) or open an Issue / Pull Request — contributions are warmly welcomed!

<br />

<h2 id="mathematical-model">🧮 Technical Deep-Dives</h2>

<details>
<summary><strong>📐 Mathematical Model: M1 Geometric Mean, Adaptive AHP, Slate Bandit &amp; Cancellation Exemption</strong></summary>

<br />

- **M1 Weighted Geometric Mean**: Combines 4 normalized channels — User Feedback ($S_{\text{user}}$), Objective Verification ($S_{\text{ver}}$), Execution Efficiency ($S_{\text{eff}}$), and Stability ($S_{\text{stab}}$) — with confidence weighting so a single catastrophic failure drags the score sharply instead of getting masked by linear averaging.
- **3 Objective AHP Priors + Bayesian Shrinkage**: Pre-calibrated domain matrices for `coding`, `creative`, and `product`. After $\ge 20$ labeled T3 tasks in a domain, weights smoothly adapt via Bayesian shrinkage to match your real priorities without overfitting.
- **Precision Slate Bandit + Anti-Collective-Punishment Quarantine**: Injects `<=5` proven Veteran rules + `<=2` cross-domain `PREFERENCE` Taste DNA slots + `1` Trial rule (capped at `<= 600` tokens). Single-turn lift is clipped and credit-split by $w_{\text{match}}/\sqrt{k}$; quarantine requires BOTH negative attributed lift AND low win rate (`<45%`) across sufficient exposures/sessions, while 0-exposure cold candidates auto-archive after 12 same-domain T3 turns.
- **3-Layer Early-Cancel / Typo Exemption**: Aborts under `<12s`, read-only cancellations, or immediate prompt typo rewrites (`similarity >= 55%`) receive **zero penalty**.
- **5-Layer Privacy Sanitizer (`iwdb-pack/v2`)**: Exports strictly public `*.md` rules (never touching SQLite, workspace-private rules, local paths, API keys, tokens, or emails) with optional domain weight snapshots.

Read the full mathematical specification in [docs/PLAN.md](./docs/PLAN.md).

</details>

<details>
<summary><strong>🗂️ Repository Architecture (Zero Runtime Dependencies)</strong></summary>

```text
.
├── plugin.json             # Antigravity plugin manifest
├── hooks.json              # SessionStart / PreInvocation / Stop lifecycle hooks
├── mcp_config.json         # Cross-env Node >= 22.5 MCP Stdio server config
├── rules/AGENTS.md         # Compact big-task guardrails & silent distillation protocol
├── skills/                 # 3 sleek slash commands (/iwdb-retro, /iwdb-consolidate, /iwdb-help)
├── assets/
│   ├── logo.svg            # Neutral-gray Delta Step-Up geometric vector icon
│   └── dashboard.html      # Pre-built single-file MCP App Dashboard (no npm install needed)
├── src/
│   ├── run-node.sh         # Unified cross-env Node >= 22.5 launcher (Hooks & MCP)
│   ├── config.mjs          # Defaults & 3 objective AHP domain weight priors
│   ├── seeds/              # 9 evolvable cross-domain starter seeds
│   ├── db/                 # SQLite WAL/FTS5, two-way Markdown sync & multi-slot manager
│   ├── math/               # T1/T2/T3 router, M1 evaluator, silent/retro settlement, feedback, Bandit, privacy & stats
│   ├── hooks/              # Low-latency lifecycle hook adapters (~5% platform-specific layer)
│   ├── mcp/                # Zero-dep MCP Stdio Server (UTF-8 byte-accurate framing + NDJSON)
│   └── ui/                 # Dashboard source (CSS + JS)
├── scripts/                # Single-file UI bundler, self-locator code map & safe deployer
├── tests/                  # 38 unit, hook contract, anti-collective-punishment & 60-round simulation tests
└── docs/                   # Design spec (PLAN.md), CODE_MAP.md, interactive flow, visuals & guide
```

</details>

<details>
<summary><strong>🛠️ Local Development, Verification &amp; CLI Commands</strong></summary>

<br />

Only editing the Dashboard frontend (`src/ui/*`) requires installing `devDependencies` (`esbuild` & `@modelcontextprotocol/ext-apps`). Engine, math, storage, and hook changes require **zero external packages**:

```bash
npm test              # Run all 38 unit tests, hook contracts & 60-round evolution simulation
npm run build:ui      # Rebuild single-file assets/dashboard.html (requires npm install)
npm run deploy        # Rebuild UI and safely deploy to ~/.gemini/config/plugins/iwdb
npm run doctor        # Verify SQLite WAL, FTS5 index, Markdown sync & seed integrity
npm run stats         # Print evolution metrics table in terminal
npm run export        # Export a 5-layer sanitized .md experience pack from CLI
```

Further reading: [docs/PLAN.md](./docs/PLAN.md) · [docs/EXTENDING.md](./docs/EXTENDING.md) · [docs/iwdb_flow.html](./docs/iwdb_flow.html)

</details>

---

<div align="center">

<img src="./docs/images/logo.png" alt="IWDB Logo" width="52" />

<p><strong>IWDB — I Will Do Better</strong></p>
<p><sub>MIT License · Built with zero runtime dependencies &amp; 100% local-first privacy.</sub></p>
<p><sub>If IWDB makes your AI measurably sharper, consider giving the repo a ⭐ Star!</sub></p>

</div>
