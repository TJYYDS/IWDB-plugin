#!/usr/bin/env node
// Clean one-command deployer: syncs IWDB source code into ~/.gemini/config/plugins/iwdb
// without ever touching persistent user data ($PLUGIN_DATA).

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const sourceRoot = path.resolve(__dirname, '..');
const targetRoot = process.env.IWDB_INSTALL_DIR || path.join(os.homedir(), '.gemini', 'config', 'plugins', 'iwdb');

const RUNTIME_ENTRIES = [
  'plugin.json',
  'hooks.json',
  'mcp_config.json',
  'package.json',
  'README.md',
  'assets',
  'rules',
  'skills',
  'src',
];

function copyRecursive(src, dst) {
  const stat = fs.statSync(src);
  if (stat.isDirectory()) {
    fs.mkdirSync(dst, { recursive: true });
    for (const entry of fs.readdirSync(src)) {
      if (entry === '.DS_Store' || entry.endsWith('.tmp')) continue;
      copyRecursive(path.join(src, entry), path.join(dst, entry));
    }
  } else {
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    fs.copyFileSync(src, dst);
    fs.chmodSync(dst, stat.mode);
  }
}

function validateJson(filePath) {
  const raw = fs.readFileSync(filePath, 'utf8');
  JSON.parse(raw);
}

console.log(`Deploying IWDB:\n  Source: ${sourceRoot}\n  Target: ${targetRoot}`);

// Validate manifests before deploying
for (const mf of ['plugin.json', 'hooks.json', 'mcp_config.json']) {
  validateJson(path.join(sourceRoot, mf));
}

fs.mkdirSync(targetRoot, { recursive: true });
for (const rel of RUNTIME_ENTRIES) {
  const srcPath = path.join(sourceRoot, rel);
  const dstPath = path.join(targetRoot, rel);
  if (!fs.existsSync(srcPath)) continue;
  if (fs.existsSync(dstPath)) {
    fs.rmSync(dstPath, { recursive: true, force: true });
  }
  copyRecursive(srcPath, dstPath);
}

// On Windows, point deployed mcp_config.json and hooks.json directly to the active Node >= 22.5 binary.
if (process.platform === 'win32') {
  const mcpPath = path.join(targetRoot, 'mcp_config.json');
  const winMcp = {
    mcpServers: {
      engine: {
        command: process.execPath,
        args: ['${PLUGIN_ROOT}/src/mcp/server.mjs'],
      },
    },
  };
  fs.writeFileSync(mcpPath, JSON.stringify(winMcp, null, 2) + '\n', 'utf8');

  const hooksPath = path.join(targetRoot, 'hooks.json');
  const quotedNode = JSON.stringify(process.execPath);
  const winHooks = {
    'iwdb-lifecycle': {
      SessionStart: [{ type: 'command', command: `${quotedNode} ./src/hooks/session-start.mjs`, timeout: 5 }],
      PreInvocation: [{ type: 'command', command: `${quotedNode} ./src/hooks/pre-invocation.mjs`, timeout: 5 }],
      Stop: [{ type: 'command', command: `${quotedNode} ./src/hooks/stop.mjs`, timeout: 8 }],
    },
  };
  fs.writeFileSync(hooksPath, JSON.stringify(winHooks, null, 2) + '\n', 'utf8');
}

console.log('Deploy succeeded. Persistent user experiences & SQLite in $PLUGIN_DATA were untouched.');
