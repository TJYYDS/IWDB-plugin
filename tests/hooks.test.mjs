import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { handleSessionStart } from '../src/hooks/session-start.mjs';
import { handlePreInvocation } from '../src/hooks/pre-invocation.mjs';
import { handleStop } from '../src/hooks/stop.mjs';
import { readTranscriptDelta } from '../src/math/telemetry.mjs';
import { IwdbStore } from '../src/db/store.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..');

test('Chat hooks stay clean (no jarring onboarding dump); Dashboard modal onboarding persists on dismiss', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'iwdb-onboard-'));
  try {
    // Default v0.3: SessionStart does NOT dump onboarding card into chat!
    const first = handleSessionStart({ conversationId: 'c1', cwd: '/tmp/ws' }, tmpDir);
    assert.deepEqual(first, {});

    // Dashboard starts with dashboardOnboardingSeen === false, then flips to true on "我已知晓"
    const proc = spawnSync(
      process.execPath,
      [
        '-e',
        `import { dispatchTool } from ${JSON.stringify(path.join(repoRoot, 'src/mcp/server.mjs'))};
         const d1 = dispatchTool('iwdb_dashboard', {}, ${JSON.stringify(tmpDir)}).structuredContent;
         dispatchTool('iwdb_dashboard_data', { action: 'dismiss_onboarding' }, ${JSON.stringify(tmpDir)});
         const d2 = dispatchTool('iwdb_dashboard', {}, ${JSON.stringify(tmpDir)}).structuredContent;
         console.log(JSON.stringify({ before: d1.settings.dashboardOnboardingSeen, after: d2.settings.dashboardOnboardingSeen, profiles: d2.profiles.length }));`,
      ],
      { encoding: 'utf8' },
    );
    assert.equal(proc.status, 0, proc.stderr);
    const out = JSON.parse(proc.stdout.trim());
    assert.equal(out.before, false);
    assert.equal(out.after, true);
    assert.equal(out.profiles, 2);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Casual small tasks stay 100% asleep across PreInvocation and Stop', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'iwdb-casual-'));
  const transcript = path.join(tmpDir, 'transcript.jsonl');
  try {
    // Consume onboarding once
    handleSessionStart({ conversationId: 'init', cwd: '/tmp/ws' }, tmpDir);

    const pre = handlePreInvocation(
      { conversationId: 'casual-1', invocationNum: 0, lastUserInput: '帮我解释一下 Promise.all 和 Promise.race 的区别', cwd: '/tmp/ws' },
      tmpDir,
    );
    // v0.4.1: T1 stays 0 model tokens (systemMessage === '') while showing the subtle T1 badge in user_markdown
    assert.equal(pre.injectSteps.length, 1);
    assert.equal(pre.injectSteps[0].systemMessage.systemMessage, '');
    assert.ok(pre.injectSteps[0].systemMessage.metadata.user_markdown.includes('T1 休眠'));

    // invocationNum > 0 must short-circuit immediately
    const preSub = handlePreInvocation({ conversationId: 'casual-1', invocationNum: 3, lastUserInput: 'anything' }, tmpDir);
    assert.deepEqual(preSub, {});

    fs.writeFileSync(
      transcript,
      JSON.stringify({ step_index: 0, type: 'USER_INPUT', content: '<USER_REQUEST>解释 Promise.all</USER_REQUEST>' }) +
        '\n' +
        JSON.stringify({ step_index: 1, type: 'PLANNER_RESPONSE', input_tokens: 1000, cache_read_tokens: 800, output_tokens: 200, tool_calls: [] }) +
        '\n',
    );
    const stopRes = handleStop(
      { conversationId: 'casual-1', transcriptPath: transcript, terminationReason: 'NO_TOOL_CALL', lastUserInput: '解释 Promise.all' },
      tmpDir,
    );
    assert.deepEqual(stopRes, {});

    const store = new IwdbStore(tmpDir);
    assert.equal(store.db.prepare(`SELECT COUNT(*) AS c FROM episodes`).get().c, 0);
    store.close();
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Byte-offset tail reader processes appended lines on a 15MB transcript in < 40ms', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'iwdb-biglog-'));
  const bigFile = path.join(tmpDir, 'huge-transcript.jsonl');
  try {
    const padLine = JSON.stringify({ step_index: 0, type: 'GENERIC', content: 'x'.repeat(1024) }) + '\n';
    const chunk1MB = padLine.repeat(1000);
    const fd = fs.openSync(bigFile, 'w');
    for (let i = 0; i < 15; i++) fs.writeSync(fd, chunk1MB);
    const offsetBeforeTail = fs.fstatSync(fd).size;
    fs.writeSync(
      fd,
      JSON.stringify({
        step_index: 999,
        type: 'PLANNER_RESPONSE',
        input_tokens: 5000,
        cache_read_tokens: 4500,
        tool_calls: [{ name: 'edit_file', args: { Path: '/tmp/a.ts' } }],
      }) + '\n',
    );
    fs.closeSync(fd);

    const t0 = performance.now();
    const delta = readTranscriptDelta(bigFile, offsetBeforeTail);
    const elapsedMs = performance.now() - t0;

    assert.equal(delta.entries.length, 1);
    assert.equal(delta.entries[0].step_index, 999);
    assert.ok(elapsedMs < 40, `Tail read took too long: ${elapsedMs.toFixed(2)}ms`);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Real Stdio MCP server responds cleanly to initialize, resources/read, tools/list, and iwdb_dashboard', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'iwdb-mcp-'));
  try {
    const reqs = [
      { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-03-26' } },
      { jsonrpc: '2.0', method: 'notifications/initialized', params: {} },
      { jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} },
      { jsonrpc: '2.0', id: 3, method: 'resources/list', params: {} },
      { jsonrpc: '2.0', id: 4, method: 'resources/read', params: { uri: 'ui://iwdb/dashboard.html' } },
      { jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'iwdb_dashboard', arguments: {} } },
    ]
      .map((r) => JSON.stringify(r))
      .join('\n') + '\n';

    const proc = spawnSync(process.execPath, [path.join(repoRoot, 'src/mcp/server.mjs')], {
      input: reqs,
      encoding: 'utf8',
      env: { ...process.env, IWDB_DATA_DIR: tmpDir },
      timeout: 5000,
    });

    assert.equal(proc.status, 0, proc.stderr);
    const lines = proc.stdout.trim().split('\n').map((l) => JSON.parse(l));
    assert.equal(lines.length, 5);
    assert.equal(lines[0].result.serverInfo.name, 'iwdb-engine');
    assert.ok(lines[0].result.capabilities.resources);
    assert.equal(lines[1].result.tools.length, 9);
    const dashTool = lines[1].result.tools.find((t) => t.name === 'iwdb_dashboard');
    assert.equal(dashTool._meta.ui.resourceUri, 'ui://iwdb/dashboard.html');
    assert.equal(lines[2].result.resources[0].mimeType, 'text/html;profile=mcp-app');
    assert.ok(lines[3].result.contents[0].text.includes('<!DOCTYPE html>'));
    assert.equal(lines[4].result.structuredContent.summary.stateCounts.ACTIVE, 9);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('PreInvocation keeps chat free of onboarding, enforces cross-domain shield, and Stop captures token/duration telemetry', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'iwdb-v2-'));
  const transcript = path.join(tmpDir, 't.jsonl');
  const exportDir = fs.mkdtempSync(path.join(os.tmpdir(), 'iwdb-bench-'));
  try {
    const pre1 = handlePreInvocation(
      { conversationId: 'mid-1', invocationNum: 0, lastUserInput: '帮我重构整个前端大项目架构', cwd: '/tmp/ws' },
      tmpDir,
    );
    assert.ok(pre1.injectSteps && pre1.injectSteps.length === 1);
    const injectedText = pre1.injectSteps[0].systemMessage.systemMessage;
    assert.equal(injectedText.includes('SEED-V02'), false, 'Video editing seed leaked into coding turn!');
    assert.equal(pre1.injectSteps[0].systemMessage.metadata?.user_markdown?.includes('首次使用速览'), false);

    // Stop captures real tokens, duration, iwdb_injected_tokens, and hook latency
    const t0 = new Date(Date.now() - 18000).toISOString();
    const t1 = new Date(Date.now() - 2000).toISOString();
    fs.writeFileSync(
      transcript,
      [
        JSON.stringify({ step_index: 0, type: 'USER_INPUT', created_at: t0, content: '<USER_REQUEST>帮我重构前端</USER_REQUEST>' }),
        JSON.stringify({
          step_index: 1,
          type: 'PLANNER_RESPONSE',
          created_at: t1,
          model: 'gemini-test',
          input_tokens: 4000,
          cache_read_tokens: 16000,
          output_tokens: 1200,
          tool_calls: [
            { name: 'edit_file', args: { Path: '/tmp/a.tsx' } },
            { name: 'edit_file', args: { Path: '/tmp/b.tsx' } },
            { name: 'run_command', args: { CommandLine: 'npm test' } },
            { name: 'write_file', args: { Path: '/tmp/c.tsx' } },
          ],
        }),
        JSON.stringify({ step_index: 2, type: 'GENERIC', status: 'DONE', created_at: t1, content: 'OK' }),
      ].join('\n') + '\n',
    );
    handleStop({ conversationId: 'mid-1', transcriptPath: transcript, terminationReason: 'NO_TOOL_CALL' }, tmpDir);

    const store = new IwdbStore(tmpDir);
    const ep = store.getLatestEpisode('mid-1');
    assert.equal(ep.total_tokens, 21200);
    assert.equal(ep.cache_read_tokens, 16000);
    assert.ok(ep.duration_sec >= 15);
    assert.ok(ep.iwdb_injected_tokens > 0);
    assert.ok(ep.hook_latency_ms > 0);
    store.close();

    // Update exportDir setting & export benchmark CSV -> follows unified exportDir cleanly
    const proc = spawnSync(
      process.execPath,
      [
        '-e',
        `import { dispatchTool } from ${JSON.stringify(path.join(repoRoot, 'src/mcp/server.mjs'))};
         dispatchTool('iwdb_dashboard_data', { action: 'update_settings', exportDir: ${JSON.stringify(exportDir)} }, ${JSON.stringify(tmpDir)});
         console.log(JSON.stringify(dispatchTool('iwdb_dashboard_data', { action: 'export_benchmark', format: 'csv' }, ${JSON.stringify(tmpDir)}).structuredContent));`,
      ],
      { encoding: 'utf8' },
    );
    assert.equal(proc.status, 0, proc.stderr);
    const bench = JSON.parse(proc.stdout.trim());
    assert.equal(bench.ok, true);
    assert.ok(bench.outputPath.startsWith(exportDir));
    const csv = fs.readFileSync(bench.outputPath, 'utf8');
    assert.ok(csv.includes('21200'));
    assert.equal(csv.includes('帮我重构前端'), false, 'Prompt leaked into benchmark CSV!');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
    fs.rmSync(exportDir, { recursive: true, force: true });
  }
});

test('Baseline control slot injects 0 experience tokens while still collecting full telemetry', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'iwdb-base-'));
  try {
    const proc = spawnSync(
      process.execPath,
      [
        '-e',
        `import { dispatchTool } from ${JSON.stringify(path.join(repoRoot, 'src/mcp/server.mjs'))};
         console.log(JSON.stringify(dispatchTool('iwdb_dashboard_data', { action: 'create_profile', name: '空白对照', mode: 'baseline', switchToTarget: true }, ${JSON.stringify(tmpDir)}).structuredContent));`,
      ],
      { encoding: 'utf8' },
    );
    assert.equal(proc.status, 0, proc.stderr);
    const created = JSON.parse(proc.stdout.trim());
    assert.equal(created.ok, true);

    const pre = handlePreInvocation(
      { conversationId: 'base-1', invocationNum: 0, lastUserInput: '帮我从零开发一个完整前端项目', cwd: '/tmp/ws' },
      tmpDir,
    );
    assert.equal(pre.injectSteps[0].systemMessage.systemMessage, '');
    assert.ok(pre.injectSteps[0].systemMessage.metadata.user_markdown.includes('空白对照组'));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
