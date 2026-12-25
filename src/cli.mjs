#!/usr/bin/env node
import { IwdbStore } from './db/store.mjs';
import { dispatchTool } from './mcp/server.mjs';
import { buildOnboardingMarkdown } from './hooks/common.mjs';

function parseArgs(argv) {
  const cmd = argv[0] || 'help';
  const flags = {};
  for (let i = 1; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const k = a.slice(2);
      const next = argv[i + 1];
      if (next && !next.startsWith('--')) {
        flags[k] = next;
        i++;
      } else {
        flags[k] = true;
      }
    }
  }
  return { cmd, flags };
}

const { cmd, flags } = parseArgs(process.argv.slice(2));
const dataDir = flags['data-dir'] || undefined;

if (cmd === 'doctor') {
  const store = new IwdbStore(dataDir);
  try {
    const syncRes = store.syncFromMarkdown();
    const expCount = store.db.prepare(`SELECT COUNT(*) AS c FROM experiences`).get().c;
    const epCount = store.db.prepare(`SELECT COUNT(*) AS c FROM episodes`).get().c;
    const ftsCount = store.db.prepare(`SELECT COUNT(*) AS c FROM experiences_fts`).get().c;
    console.log(
      JSON.stringify(
        {
          ok: true,
          nodeVersion: process.version,
          paths: store.paths,
          counts: { experiences: expCount, ftsIndexed: ftsCount, episodes: epCount },
          markdownSync: syncRes,
          onboardingShown: store.getMeta('onboarding_shown') === '1',
          distillMode: store.config.distillMode,
        },
        null,
        2,
      ),
    );
  } finally {
    store.close();
  }
} else if (cmd === 'stats') {
  console.log(JSON.stringify(dispatchTool('iwdb_stats', { domain: flags.domain || 'all' }, dataDir), null, 2));
} else if (cmd === 'export') {
  const res = dispatchTool(
    'iwdb_pack',
    {
      action: 'export',
      domain: flags.domain || 'all',
      minState: flags['min-state'] || 'ACTIVE',
      includeSeeds: Boolean(flags['include-seeds']),
      path: flags.out || null,
      cwd: process.cwd(),
    },
    dataDir,
  );
  console.log(JSON.stringify(res, null, 2));
} else if (cmd === 'import') {
  const res = dispatchTool('iwdb_pack', { action: 'import', path: flags.file || flags.in }, dataDir);
  console.log(JSON.stringify(res, null, 2));
} else if (cmd === 'undo') {
  console.log(JSON.stringify(dispatchTool('iwdb_undo', {}, dataDir), null, 2));
} else if (cmd === 'onboarding') {
  if (flags.reset) {
    console.log(JSON.stringify(dispatchTool('iwdb_manage', { action: 'reset_onboarding' }, dataDir), null, 2));
  } else {
    console.log(buildOnboardingMarkdown());
  }
} else {
  console.log(`IWDB (I Will Do Better) CLI

Usage:
  node src/cli.mjs doctor                           Verify SQLite WAL, FTS5, Markdown sync & starter seeds
  node src/cli.mjs stats [--domain coding|creative|product]
  node src/cli.mjs export [--domain all|golden|coding|creative|product] [--out ./pack.md] [--include-seeds]
  node src/cli.mjs import --file ./pack.md          Import shared pack as CANDIDATE rules
  node src/cli.mjs undo                             Revert the most recent IWDB feedback/record
  node src/cli.mjs onboarding [--reset]             Print or reset the first-use welcome guide
`);
}
