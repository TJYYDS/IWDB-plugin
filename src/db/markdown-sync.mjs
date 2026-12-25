import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { upsertExperienceFts } from './schema.mjs';

function atomicWriteFile(filePath, content) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmp = `${filePath}.tmp.${process.pid}.${Date.now()}`;
  fs.writeFileSync(tmp, content, 'utf8');
  fs.renameSync(tmp, filePath);
}

function formatWinRate(alpha, beta) {
  const mean = alpha / (alpha + beta);
  return `${Math.round(mean * 100)}%`;
}

function formatLift(liftSum, liftCount) {
  if (!liftCount) return 'n/a';
  const lift = liftSum / liftCount;
  return `${lift >= 0 ? '+' : ''}${lift.toFixed(2)}`;
}

export function renderExperienceCard(exp) {
  const tags = Array.isArray(exp.tags) ? exp.tags : JSON.parse(exp.tags_json || '[]');
  const lines = [
    `### [${exp.id}] ${exp.kind} · ${exp.title}`,
    `- **domain**: \`${exp.domain}\` | **scope**: \`${exp.scope}\` | **tags**: \`${tags.join(', ')}\``,
    `- **when**: ${exp.when_condition}`,
    `- **rule**: ${exp.rule}`,
  ];
  if (exp.verify) lines.push(`- **verify**: ${exp.verify}`);
  if (exp.rationale) lines.push(`- **rationale**: ${exp.rationale}`);
  if (exp.evidence) lines.push(`- **evidence**: ${exp.evidence}`);
  lines.push(
    `- **meta**: \`state=${exp.state}\` | \`origin=${exp.origin}\` | \`sessions=${exp.independent_sessions}\` | \`win=${formatWinRate(exp.alpha, exp.beta)}\` | \`lift=${formatLift(exp.lift_sum, exp.lift_count)}\`${exp.pinned ? ' | `pinned=true`' : ''}${exp.private ? ' | `private=true`' : ''}`,
  );
  return lines.join('\n');
}

function renderDocument(headerTitle, headerNote, items) {
  const parts = [
    `# ${headerTitle}`,
    '',
    `> ${headerNote}`,
    '> 你可直接修改卡片中的 `when` / `rule` / `verify`，或删除整张卡片（下次对话自动同步到 SQLite）。',
    '',
  ];
  if (items.length === 0) {
    parts.push('_（暂无条目）_', '');
  } else {
    for (const item of items) {
      parts.push(renderExperienceCard(item), '');
    }
  }
  return parts.join('\n');
}

function workspaceSlug(wsHash) {
  return `ws-${(wsHash || 'default').slice(0, 10)}.md`;
}

export function exportMarkdownFromDb(db, paths) {
  const all = db
    .prepare(`SELECT * FROM experiences WHERE state != 'ARCHIVED' ORDER BY pinned DESC, (alpha / (alpha + beta)) DESC, updated_at DESC`)
    .all();

  const golden = all.filter((e) => e.scope !== 'workspace' && (e.state === 'GOLDEN' || e.scope === 'global'));
  const byDomain = {
    coding: all.filter((e) => e.scope === 'domain' && e.domain === 'coding' && e.state !== 'GOLDEN'),
    creative: all.filter((e) => e.scope === 'domain' && e.domain === 'creative' && e.state !== 'GOLDEN'),
    product: all.filter((e) => e.scope === 'domain' && e.domain === 'product' && e.state !== 'GOLDEN'),
  };
  const byWorkspace = new Map();
  for (const exp of all) {
    if (exp.scope === 'workspace' && exp.workspace_hash) {
      if (!byWorkspace.has(exp.workspace_hash)) byWorkspace.set(exp.workspace_hash, []);
      byWorkspace.get(exp.workspace_hash).push(exp);
    }
  }

  const mtimes = {};
  const writeAndRecord = (filePath, content) => {
    atomicWriteFile(filePath, content);
    mtimes[filePath] = fs.statSync(filePath).mtimeMs;
  };

  writeAndRecord(
    paths.goldenPath,
    renderDocument(
      'IWDB 黄金核心准则与全局经验 (Golden Playbook)',
      '跨会话验证通过的高胜率准则与全局种子，单次大项目优先加载。',
      golden,
    ),
  );

  const domainTitles = {
    coding: ['IWDB 工程代码类经验 (Coding)', '覆盖前端、后端、架构重构与测试调试经验。'],
    creative: ['IWDB 视觉与内容创作类经验 (Creative)', '覆盖 3D 建模（Blender/Sculta）、视频剪辑（EditRoom）、设计与长文创作。'],
    product: ['IWDB 产品开发类经验 (Product Dev)', '覆盖端到端需求设计、交互交付与多模块稳定性经验。'],
  };

  for (const [domain, [title, note]] of Object.entries(domainTitles)) {
    const filePath = path.join(paths.domainsDir, `${domain}.md`);
    writeAndRecord(filePath, renderDocument(title, note, byDomain[domain] || []));
  }

  for (const [wsHash, items] of byWorkspace.entries()) {
    const filePath = path.join(paths.workspacesDir, workspaceSlug(wsHash));
    writeAndRecord(
      filePath,
      renderDocument(
        `IWDB 私有项目经验 (${wsHash.slice(0, 10)})`,
        '仅绑定当前项目仓库，默认严禁纳入脱敏经验包导出。',
        items,
      ),
    );
  }

  const now = new Date().toISOString();
  db.prepare(`INSERT OR REPLACE INTO meta (key, value, updated_at) VALUES ('md_sync_mtimes', ?, ?)`).run(
    JSON.stringify(mtimes),
    now,
  );
  return mtimes;
}

export function parseMarkdownCards(markdown, fallbackMeta = {}) {
  const cards = [];
  const blocks = markdown.split(/^###\s+/m).slice(1);
  for (const block of blocks) {
    const lines = block.trim().split(/\r?\n/);
    if (lines.length === 0) continue;
    const header = lines[0].trim();
    const match = header.match(/^\[([^\]]+)\]\s+(DO|AVOID|PREFERENCE)\s*[·\-–]\s*(.+)$/);
    const id = match ? match[1].trim() : `EXP-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
    const kind = match ? match[2].trim() : 'DO';
    const title = match ? match[3].trim() : header;

    const fields = {};
    for (const line of lines.slice(1)) {
      const m = line.match(/^-\s+\*\*([a-z_]+)\*\*:\s*(.*)$/i);
      if (m) {
        fields[m[1].toLowerCase()] = m[2].trim();
      }
    }

    const domainLine = fields.domain || '';
    const domainMatch = domainLine.match(/`([^`]+)`/);
    const scopeMatch = domainLine.match(/\*\*scope\*\*:\s*`([^`]+)`/i);
    const tagsMatch = domainLine.match(/\*\*tags\*\*:\s*`([^`]*)`/i);
    const metaLine = fields.meta || '';
    const stateMatch = metaLine.match(/`state=([A-Z]+)`/);
    const pinned = /`pinned=true`/.test(metaLine);
    const isPrivate = /`private=true`/.test(metaLine);

    const tags = tagsMatch
      ? tagsMatch[1]
          .split(',')
          .map((t) => t.trim())
          .filter(Boolean)
      : [];

    if (!fields.rule) continue;
    cards.push({
      id,
      kind,
      title,
      domain: domainMatch ? domainMatch[1] : fallbackMeta.domain || 'coding',
      scope: scopeMatch ? scopeMatch[1] : fallbackMeta.scope || 'domain',
      workspace_hash: fallbackMeta.workspace_hash || '',
      tags,
      when_condition: fields.when || '通用场景',
      rule: fields.rule,
      verify: fields.verify || '',
      rationale: fields.rationale || '',
      evidence: fields.evidence || '',
      state: stateMatch ? stateMatch[1] : 'ACTIVE',
      pinned: pinned ? 1 : 0,
      private: isPrivate || fallbackMeta.scope === 'workspace' ? 1 : 0,
    });
  }
  return cards;
}

function listTrackedMarkdownFiles(paths) {
  const files = [];
  if (fs.existsSync(paths.goldenPath)) {
    files.push({ filePath: paths.goldenPath, fallback: { scope: 'global', domain: 'global' } });
  }
  if (fs.existsSync(paths.domainsDir)) {
    for (const name of fs.readdirSync(paths.domainsDir)) {
      if (!name.endsWith('.md')) continue;
      const domain = name.replace(/\.md$/, '');
      files.push({ filePath: path.join(paths.domainsDir, name), fallback: { scope: 'domain', domain } });
    }
  }
  if (fs.existsSync(paths.workspacesDir)) {
    for (const name of fs.readdirSync(paths.workspacesDir)) {
      if (!name.endsWith('.md')) continue;
      const wsHash = name.replace(/^ws-/, '').replace(/\.md$/, '');
      files.push({
        filePath: path.join(paths.workspacesDir, name),
        fallback: { scope: 'workspace', domain: 'coding', workspace_hash: wsHash },
      });
    }
  }
  return files;
}

// Fast mtime check (<1ms when untouched). Syncs human edits/deletions from *.md into SQLite.
export function syncMarkdownToDbIfChanged(db, paths) {
  const row = db.prepare(`SELECT value FROM meta WHERE key = 'md_sync_mtimes'`).get();
  if (!row) {
    exportMarkdownFromDb(db, paths);
    return { synced: true, initialExport: true, updated: 0, added: 0, archived: 0 };
  }

  let savedMtimes = {};
  try {
    savedMtimes = JSON.parse(row.value || '{}');
  } catch {
    savedMtimes = {};
  }

  const files = listTrackedMarkdownFiles(paths);
  const changedFiles = [];
  for (const f of files) {
    const stat = fs.statSync(f.filePath);
    if (!savedMtimes[f.filePath] || Math.abs(stat.mtimeMs - savedMtimes[f.filePath]) > 1) {
      changedFiles.push({ ...f, mtimeMs: stat.mtimeMs });
    }
  }

  if (changedFiles.length === 0) {
    return { synced: false, updated: 0, added: 0, archived: 0 };
  }

  const now = new Date().toISOString();
  let updated = 0;
  let added = 0;
  let archived = 0;

  db.exec('BEGIN IMMEDIATE');
  try {
    for (const cf of changedFiles) {
      const content = fs.readFileSync(cf.filePath, 'utf8');
      const cards = parseMarkdownCards(content, cf.fallback);
      const seenIds = new Set();

      for (const card of cards) {
        seenIds.add(card.id);
        const existing = db.prepare(`SELECT * FROM experiences WHERE id = ?`).get(card.id);
        if (existing) {
          db.prepare(`
            UPDATE experiences
            SET kind = ?, title = ?, domain = ?, scope = ?, tags_json = ?, when_condition = ?,
                rule = ?, verify = ?, rationale = ?, pinned = ?, private = ?, updated_at = ?
            WHERE id = ?
          `).run(
            card.kind,
            card.title,
            card.domain,
            card.scope,
            JSON.stringify(card.tags),
            card.when_condition,
            card.rule,
            card.verify,
            card.rationale,
            card.pinned,
            card.private,
            now,
            card.id,
          );
          upsertExperienceFts(db, card);
          updated++;
        } else {
          db.prepare(`
            INSERT INTO experiences (
              id, kind, scope, domain, workspace_hash, tags_json, title, when_condition, rule, verify,
              rationale, evidence, origin, state, severity, alpha, beta, exposures, independent_sessions,
              session_ids_json, lift_sum, lift_count, pinned, private, last_used_at, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '用户手动写入 Markdown', 'manual_md', 'ACTIVE', 1.15, 4.0, 1.5, 0, 1, '["manual"]', 0.0, 0, 1, ?, NULL, ?, ?)
          `).run(
            card.id,
            card.kind,
            card.scope,
            card.domain,
            card.workspace_hash,
            JSON.stringify(card.tags),
            card.title,
            card.when_condition,
            card.rule,
            card.verify,
            card.rationale,
            card.private,
            now,
            now,
          );
          upsertExperienceFts(db, card);
          added++;
        }
      }

      // Archive experiences that belonged to this specific file and were removed by user
      let candidatesInFile = [];
      if (cf.filePath === paths.goldenPath) {
        candidatesInFile = db
          .prepare(`SELECT id FROM experiences WHERE scope != 'workspace' AND (state = 'GOLDEN' OR scope = 'global') AND state != 'ARCHIVED'`)
          .all();
      } else if (cf.fallback.scope === 'domain') {
        candidatesInFile = db
          .prepare(`SELECT id FROM experiences WHERE scope = 'domain' AND domain = ? AND state NOT IN ('GOLDEN', 'ARCHIVED')`)
          .all(cf.fallback.domain);
      } else if (cf.fallback.scope === 'workspace') {
        candidatesInFile = db
          .prepare(`SELECT id FROM experiences WHERE scope = 'workspace' AND workspace_hash LIKE ? AND state != 'ARCHIVED'`)
          .all(`${cf.fallback.workspace_hash}%`);
      }

      for (const item of candidatesInFile) {
        if (!seenIds.has(item.id)) {
          db.prepare(`UPDATE experiences SET state = 'ARCHIVED', updated_at = ? WHERE id = ?`).run(now, item.id);
          archived++;
        }
      }

      savedMtimes[cf.filePath] = cf.mtimeMs;
    }

    db.prepare(`INSERT OR REPLACE INTO meta (key, value, updated_at) VALUES ('md_sync_mtimes', ?, ?)`).run(
      JSON.stringify(savedMtimes),
      now,
    );
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  return { synced: true, updated, added, archived };
}
