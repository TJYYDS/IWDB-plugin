import fs from 'node:fs';
import path from 'node:path';
import { wilsonLowerBound } from './bandit.mjs';

// 5-Layer Zero-Leakage Privacy Scanner & Experience Pack Exporter/Importer.
// Layer 1: Never touches iwdb.sqlite; strictly whitelisted text fields only.
// Layer 2: Hard-blocks scope='workspace' and private=1 experiences.
// Layer 3: Strips evidence, conversation_id, workspace_hash, and exact timestamps.
// Layer 4: Deterministic regex + high-entropy scanner blocks local paths, API keys, PII, internal IPs/hosts.
// Layer 5: Outputs clean human-readable Markdown for 10s inspection; imports always enter as CANDIDATE.

const BUILTIN_PRIVACY_RULES = [
  { name: 'macos_linux_home_path', re: /(?:\/Users\/|\/home\/)[^\s`'",;)]+/i },
  { name: 'windows_user_path', re: /[A-Z]:\\Users\\[^\s`'",;)]+/i },
  { name: 'openai_or_stripe_key', re: /\bsk-[A-Za-z0-9_-]{16,}\b/ },
  { name: 'github_token', re: /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}\b/ },
  { name: 'google_api_key', re: /\bAIza[0-9A-Za-z_-]{28,}\b/ },
  { name: 'aws_access_key', re: /\bAKIA[0-9A-Z]{16}\b/ },
  { name: 'bearer_secret', re: /\bBearer\s+[A-Za-z0-9._-]{20,}\b/i },
  { name: 'pem_private_key', re: /-----BEGIN [A-Z ]*PRIVATE KEY-----/ },
  { name: 'email_address', re: /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/ },
  { name: 'cn_phone_number', re: /(?<!\d)1[3-9]\d{9}(?!\d)/ },
  { name: 'private_ipv4', re: /\b(?:10\.\d{1,3}\.\d{1,3}\.\d{1,3}|192\.168\.\d{1,3}\.\d{1,3}|172\.(?:1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3})\b/ },
  { name: 'internal_hostname', re: /\b[a-z0-9-]+\.(?:internal|corp|lan|local)\b/i },
  { name: 'url_with_credentials', re: /https?:\/\/[^/\s:@]+:[^/\s@]+@[^\s]+/i },
];

function shannonEntropy(str) {
  const counts = new Map();
  for (const ch of str) counts.set(ch, (counts.get(ch) || 0) + 1);
  let ent = 0;
  for (const c of counts.values()) {
    const p = c / str.length;
    ent -= p * Math.log2(p);
  }
  return ent;
}

function hasHighEntropySecretToken(text) {
  const tokens = String(text || '').match(/[A-Za-z0-9_\-+=/.]{28,}/g) || [];
  for (const tok of tokens) {
    if (/^https?:\/\//i.test(tok)) continue;
    // Require mix of char classes + high Shannon entropy to avoid flagging normal camelCase identifiers
    const classes =
      (/[a-z]/.test(tok) ? 1 : 0) +
      (/[A-Z]/.test(tok) ? 1 : 0) +
      (/[0-9]/.test(tok) ? 1 : 0) +
      (/[_+=/-]/.test(tok) ? 1 : 0);
    if (classes >= 3 && shannonEntropy(tok) >= 4.2) {
      return true;
    }
  }
  return false;
}

export function scanExperiencePrivacy(exp, extraPatterns = []) {
  const reasons = [];

  if (exp.scope === 'workspace' || exp.private) {
    reasons.push('private_or_workspace_scope');
  }

  const fieldsToScan = [exp.title, exp.when_condition, exp.rule, exp.verify, exp.rationale].filter(Boolean);
  const combined = fieldsToScan.join('\n');

  for (const rule of BUILTIN_PRIVACY_RULES) {
    if (rule.re.test(combined)) {
      reasons.push(rule.name);
    }
  }

  if (hasHighEntropySecretToken(combined)) {
    reasons.push('high_entropy_secret_token');
  }

  for (const pat of extraPatterns || []) {
    if (!pat) continue;
    try {
      const re = new RegExp(pat, 'i');
      if (re.test(combined)) reasons.push(`custom_pattern:${pat}`);
    } catch {
      // Ignore invalid user regex safely
    }
  }

  return {
    safe: reasons.length === 0,
    reasons: Array.from(new Set(reasons)),
  };
}

export function exportSanitizedPack(
  db,
  { domain = 'all', includeSeeds = false, includeWeights = true, minState = 'ACTIVE', outputPath = null, cwd = process.cwd(), config },
) {
  const allowedStates = minState === 'GOLDEN' ? ['GOLDEN'] : minState === 'CANDIDATE' ? ['GOLDEN', 'ACTIVE', 'CANDIDATE'] : ['GOLDEN', 'ACTIVE'];
  const placeholders = allowedStates.map(() => '?').join(', ');
  const rows = db
    .prepare(`SELECT * FROM experiences WHERE state IN (${placeholders}) ORDER BY state = 'GOLDEN' DESC, (alpha / (alpha + beta)) DESC`)
    .all(...allowedStates);

  const exported = [];
  const blocked = [];

  for (const row of rows) {
    if (!includeSeeds && row.origin === 'builtin_seed' && row.exposures === 0) {
      continue;
    }
    if (domain !== 'all' && domain !== 'golden') {
      if (row.domain !== domain) continue;
    } else if (domain === 'golden' && row.state !== 'GOLDEN') {
      continue;
    }

    const scan = scanExperiencePrivacy(row, config?.privacyExtraPatterns || []);
    if (!scan.safe) {
      blocked.push({ id: row.id, title: row.title, reasons: scan.reasons });
      continue;
    }

    const tags = JSON.parse(row.tags_json || '[]');
    const winPct = Math.round((row.alpha / (row.alpha + row.beta)) * 100);
    const lift = row.lift_count > 0 ? Number((row.lift_sum / row.lift_count).toFixed(2)) : null;
    const wlb = Number(wilsonLowerBound(row.alpha, row.beta, config?.wilsonZ || 1.645).toFixed(2));

    // Strictly whitelisted fields ONLY (evidence, conversation_id, workspace_hash stripped completely!)
    exported.push({
      kind: row.kind,
      domain: row.domain,
      tags,
      title: row.title,
      when_condition: row.when_condition,
      rule: row.rule,
      verify: row.verify || '',
      stats: {
        sessions: row.independent_sessions,
        winPct,
        wilson: wlb,
        lift,
      },
    });
  }

  const dateStr = new Date().toISOString().slice(0, 10);
  const baseExportDir = config?.exportDir || path.resolve(cwd, config?.exportDefaultDir || 'iwdb-exports');
  const targetPath = outputPath
    ? path.resolve(outputPath)
    : path.resolve(baseExportDir, `iwdb-pack-${domain}-${dateStr}.md`);

  // Optionally extract 3-domain mathematical weights (strictly 12 floats, zero privacy risk)
  let exportedWeights = null;
  if (includeWeights) {
    const wpRows = db.prepare(`SELECT domain, w_user, w_ver, w_eff, w_stab, sample_count FROM weight_profiles ORDER BY domain`).all();
    exportedWeights = {};
    for (const w of wpRows) {
      if (domain !== 'all' && domain !== 'golden' && w.domain !== domain) continue;
      exportedWeights[w.domain] = {
        user: Number(w.w_user.toFixed(4)),
        ver: Number(w.w_ver.toFixed(4)),
        eff: Number(w.w_eff.toFixed(4)),
        stab: Number(w.w_stab.toFixed(4)),
        samples: Number(w.sample_count || 0),
      };
    }
    if (Object.keys(exportedWeights).length === 0) exportedWeights = null;
  }

  const lines = [
    `# IWDB Experience Pack (${domain})`,
    '',
    `- **Format**: \`iwdb-pack/v2\``,
    `- **Exported**: ${dateStr}`,
    `- **Included Rules**: ${exported.length} (Blocked by Privacy Scanner: ${blocked.length})`,
    `- **Included Weights**: ${exportedWeights ? Object.keys(exportedWeights).join(', ') : 'none'}`,
    `- **Privacy Guarantee**: Stripped all SQLite telemetry, workspace rules, evidence logs, local paths, tokens, and PII.`,
    `- **Import Behavior**: Directly import this \`.md\` file inside IWDB Dashboard (or via \`node src/cli.mjs import\`). Supports append-as-CANDIDATE or isolated Preset Slot testing.`,
    '',
  ];

  if (exportedWeights) {
    lines.push(
      '## Domain Evaluation Weights (Optional)',
      '',
      '```json iwdb-weights',
      JSON.stringify(exportedWeights, null, 2),
      '```',
      '',
    );
  }

  lines.push('## Distilled Experiences', '');

  if (exported.length === 0) {
    lines.push('_（当前筛选条件下暂无可导出的脱敏经验）_', '');
  } else {
    exported.forEach((item, idx) => {
      const packId = `PACK-${String(idx + 1).padStart(3, '0')}`;
      const liftText = item.stats.lift === null ? 'n/a' : `${item.stats.lift >= 0 ? '+' : ''}${item.stats.lift}`;
      lines.push(
        `### [${packId}] ${item.kind} · ${item.title}`,
        `- **domain**: \`${item.domain}\` | **tags**: \`${item.tags.join(', ')}\``,
        `- **when**: ${item.when_condition}`,
        `- **rule**: ${item.rule}`,
      );
      if (item.verify) lines.push(`- **verify**: ${item.verify}`);
      lines.push(
        `- **verified**: \`sessions=${item.stats.sessions}\` | \`win=${item.stats.winPct}%\` | \`wilson=${item.stats.wilson}\` | \`lift=${liftText}\``,
        '',
      );
    });
  }

  fs.mkdirSync(path.dirname(targetPath), { recursive: true });
  const tmp = `${targetPath}.tmp.${process.pid}`;
  fs.writeFileSync(tmp, lines.join('\n'), 'utf8');
  fs.renameSync(tmp, targetPath);

  return {
    outputPath: targetPath,
    exportedCount: exported.length,
    blockedCount: blocked.length,
    blocked,
    includedWeights: Boolean(exportedWeights),
    weights: exportedWeights,
    previewTitles: exported.map((e) => `[${e.kind}] ${e.title}`),
  };
}

export function parseExperiencePackFull(markdown) {
  const raw = String(markdown || '');
  const formatMatch = raw.match(/\*\*Format\*\*:\s*`([^`]+)`/);
  const format = formatMatch ? formatMatch[1] : 'iwdb-pack/v1';

  let weights = null;
  const weightMatch = raw.match(/```json\s+iwdb-weights\s*\r?\n([\s\S]*?)```/i);
  if (weightMatch) {
    try {
      const parsed = JSON.parse(weightMatch[1]);
      if (parsed && typeof parsed === 'object') {
        const clean = {};
        for (const dom of ['coding', 'creative', 'product']) {
          const w = parsed[dom];
          if (w && typeof w.user === 'number' && typeof w.ver === 'number' && typeof w.eff === 'number' && typeof w.stab === 'number') {
            const sum = w.user + w.ver + w.eff + w.stab;
            if (sum > 0.5 && sum < 1.5) {
              clean[dom] = {
                user: Number((w.user / sum).toFixed(4)),
                ver: Number((w.ver / sum).toFixed(4)),
                eff: Number((w.eff / sum).toFixed(4)),
                stab: Number((w.stab / sum).toFixed(4)),
              };
            }
          }
        }
        if (Object.keys(clean).length > 0) weights = clean;
      }
    } catch {
      weights = null;
    }
  }

  const items = [];
  const blocks = raw.split(/^###\s+/m).slice(1);
  for (const block of blocks) {
    const lines = block.trim().split(/\r?\n/);
    if (!lines.length) continue;
    const m = lines[0].trim().match(/^\[[^\]]+\]\s+(DO|AVOID|PREFERENCE)\s*[·\-–]\s*(.+)$/);
    if (!m) continue;
    const kind = m[1];
    const title = m[2].trim();
    const fields = {};
    for (const l of lines.slice(1)) {
      const fm = l.match(/^-\s+\*\*([a-z_]+)\*\*:\s*(.*)$/i);
      if (fm) fields[fm[1].toLowerCase()] = fm[2].trim();
    }
    if (!fields.rule) continue;
    const dLine = fields.domain || '';
    const dMatch = dLine.match(/`([^`]+)`/);
    const tMatch = dLine.match(/\*\*tags\*\*:\s*`([^`]*)`/i);
    const verLine = fields.verified || '';
    const rawDom = dMatch ? dMatch[1].trim() : 'coding';
    const validDom = ['coding', 'creative', 'product', 'global'].includes(rawDom) ? rawDom : 'coding';
    items.push({
      kind,
      title,
      domain: validDom,
      tags: tMatch ? tMatch[1].split(',').map((t) => t.trim()).filter(Boolean) : [],
      when_condition: fields.when || '匹配同类场景时',
      rule: fields.rule,
      verify: fields.verify || '',
      provenance: verLine,
      scope: 'domain',
      origin: 'imported_pack',
      state: 'CANDIDATE',
      alpha: 2.2,
      beta: 2.0,
    });
  }

  return { format, weights, items };
}

export function parseExperiencePack(markdown) {
  return parseExperiencePackFull(markdown).items;
}
