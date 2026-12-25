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
  <img src="https://img.shields.io/badge/Version-v0.4.1-0EA5E9?style=flat-square" alt="Version v0.4.1" />
  <img src="https://img.shields.io/badge/Node.js-%E2%89%A522.5-10B981?style=flat-square&logo=node.js&logoColor=white" alt="Node.js >= 22.5" />
  <img src="https://img.shields.io/badge/Runtime_Deps-0-8B5CF6?style=flat-square" alt="Zero Runtime Dependencies" />
  <img src="https://img.shields.io/badge/Storage-Markdown_%2B_SQLite_FTS5-F59E0B?style=flat-square" alt="Markdown + SQLite FTS5" />
  <a href="./LICENSE"><img src="https://img.shields.io/badge/License-MIT-334155?style=flat-square" alt="MIT License" /></a>
</p>

<p>
  <a href="#why-iwdb">Why IWDB</a> ·
  <a href="#how-it-works">How It Works</a> ·
  <a href="#multi-color-dashboard">Evolution Dashboard</a> ·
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

| Pain Point | Naive Prompt / Memory Tools | **IWDB (v0.4.1)** |
| :--- | :--- | :--- |
| **Casual Turn Overhead** | Injects context & scores even on `"hi"`, `test`, or `/compact` | **Per-Turn `T1 / T2 / T3` Routing**: T1 sleeps at `<10ms · 0 tokens`, completely transparent to attribution |
| **Garbage Rules** | Saves `"++nice"` or `"when user asks X, reply Y"` as fake lessons | **Strict Anti-Noise Quality Gate**: Blocks praise, questions & one-offs; keeps only reusable engineering/creative methods |
| **Mid-Task Latency & Cache** | Hooks every tool call (`PostToolUse`), breaking Prompt Cache | **Zero Mid-Turn Hooks**: Injects once at `PreInvocation(0)` with pinned prefix to protect Prompt Cache |
| **Unverified Instinct** | Never measures if a rule improved quality or slowed things down | **M1 Geometric Mean + Slate Bandit**: Tracks real lift across sessions, promotes proven **Golden (`★`)** rules, quarantines negative-lift ones |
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

<h2 id="multi-color-dashboard">🎨 Native MCP App Evolution Dashboard</h2>

Open **IWDB Evolution Dashboard** straight from Antigravity's left sidebar — zero external server, zero `npm install` at runtime, adaptive **Dark & Light** themes, and semantic multi-color diagnostics across 5 workspaces.

### 📈 Growth Overview — Prove the Gain with Real Metrics

Track **Quality Score**, **Turn Latency**, **Total Tokens**, **Prompt Cache Hit Rate**, and live **A/B deltas against your 0-injection Baseline slot** — complete with an instant **Master ON/OFF Toggle** and multi-slot hot switcher:

<p align="center">
  <img src="./docs/images/ui-overview-dark.png" alt="IWDB Evolution Dashboard — Growth Overview (Dark Mode)" width="100%" />
</p>

### 🌈 Multi-Color Workspace Views (Dark & Light Themes)

<table>
  <tr>
    <td width="50%" valign="top">
      <p align="center"><strong>🧠 Experiences &amp; Slate Bandit (Light Mode)</strong></p>
      <img src="./docs/images/ui-experiences-light.png" alt="Experiences and Slate Bandit View" width="100%" />
      <p><sub>Color-coded <code>Golden ★</code> / <code>Active ●</code> / <code>Candidate ◇</code> tiers, <code>DO</code> / <code>AVOID</code> / <code>PREF</code> cards, Wilson lower-bound win rates, measured lift deltas, and a 30-day Experience Recycle Bin.</sub></p>
    </td>
    <td width="50%" valign="top">
      <p align="center"><strong>⚖️ Adaptive 4-Color AHP Weights (Dark Mode)</strong></p>
      <img src="./docs/images/ui-weights-dark.png" alt="Adaptive AHP Weights View" width="100%" />
      <p><sub>Visualizes Objective Prior vs. Bayesian-calibrated weights across <strong>Coding</strong>, <strong>Creative</strong>, and <strong>Product</strong> domains using 4 semantic channels: User · Verification · Efficiency · Stability.</sub></p>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <p align="center"><strong>📋 Episodes Audit &amp; 30-Day Recycle Bin (Light Mode)</strong></p>
      <img src="./docs/images/ui-episodes-light.png" alt="Episodes Audit and Recycle Bin View" width="100%" />
      <p><sub>Inspect per-turn U/V/E/S sub-scores, explicit/NL/implicit feedback pills, batch soft-delete &amp; restore from the 30-day Recycle Bin, plus automatic 90-day / 200-row monthly rollup compaction.</sub></p>
    </td>
    <td width="50%" valign="top">
      <p align="center"><strong>📦 Profile Slots &amp; 5-Layer Sanitized Share (Dark Mode)</strong></p>
      <img src="./docs/images/ui-share-dark.png" alt="Profile Slots and Privacy-Sanitized Pack Sharing View" width="100%" />
      <p><sub>Run up to 5 isolated Profile Slots (including 0-injection Baseline for clean A/B trials) and export/import human-readable <code>.md</code> Experience Packs scrubbed by a 5-layer privacy scanner.</sub></p>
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

All routine toggles, slot switches, dual recycle bins, analytics, and `.md` pack imports/exports live inside the sidebar **IWDB Evolution Dashboard**. Your slash menu stays razor-clean with just **3 collaborative commands**:

| Gesture / Command | Purpose |
| :--- | :--- |
| Sidebar **IWDB Evolution Dashboard** | Master ON/OFF toggle, 5 Profile Slots, Growth Charts, Dual 30-day Recycle Bins, `.md` Pack Export/Import |
| Start message with `++` / `--` or natural language | Grade the previous T3 big task (supports no-space `++nice...` and phrases like `"score 90"` / `"wrong direction"` — ignores `++`/`--` inside code or lists) |
| `/iwdb-retro` | Co-review recent high-value T3 tasks with AI and distill reusable cross-project `WHEN → DO / AVOID` rules |
| `/iwdb-consolidate` | Semantically merge redundant rules, review Golden promotions, and audit quarantined negative-lift entries |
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
- **Slate Bandit (Veteran / Trial Slotting)**: Injects `5–8` proven Veteran rules for reliable quality + `1–2` Trial rules for clean causal attribution (capped at `<= 650` tokens). Rules promote to **Golden (`★`)** via Wilson 90% lower-bound win rate across independent sessions, while negative-lift rules are automatically quarantined.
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
│   ├── logo.svg            # Crisp geometric vector plugin icon
│   └── dashboard.html      # Pre-built single-file MCP App Dashboard (no npm install needed)
├── src/
│   ├── run-node.sh         # Unified cross-env Node >= 22.5 launcher (Hooks & MCP)
│   ├── config.mjs          # Defaults & 3 objective AHP domain weight priors
│   ├── seeds/              # 9 evolvable cross-domain starter seeds
│   ├── db/                 # SQLite WAL/FTS5, two-way Markdown sync & multi-slot manager
│   ├── math/               # T1/T2/T3 router, M1 evaluator, feedback parser, Bandit, privacy & stats
│   ├── hooks/              # Low-latency lifecycle hook adapters (~5% platform-specific layer)
│   ├── mcp/                # Zero-dep MCP Stdio Server (UTF-8 byte-accurate framing + NDJSON)
│   └── ui/                 # Evolution Dashboard source (CSS + JS)
├── scripts/                # Single-file UI bundler & safe deployer
├── tests/                  # 28 unit, hook contract, privacy & 60-round evolution simulation tests
└── docs/                   # Design spec (PLAN.md), interactive flow (iwdb_flow.html), visuals & guide
```

</details>

<details>
<summary><strong>🛠️ Local Development, Verification &amp; CLI Commands</strong></summary>

<br />

Only editing the Dashboard frontend (`src/ui/*`) requires installing `devDependencies` (`esbuild` & `@modelcontextprotocol/ext-apps`). Engine, math, storage, and hook changes require **zero external packages**:

```bash
npm test              # Run all 28 unit tests, hook contracts & 60-round evolution simulation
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
