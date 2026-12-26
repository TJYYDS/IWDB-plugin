import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

import { IwdbStore } from '../src/db/store.mjs';
import { detectDomain } from '../src/math/domain.mjs';
import { blendDomainWeights, shouldUpgradeT2ToT3 } from '../src/math/evaluator.mjs';
import { retrieveExperienceSlate } from '../src/math/bandit.mjs';
import { validateExperienceCandidate } from '../src/math/feedback.mjs';
import { buildDashboardAnalytics } from '../src/math/analytics.mjs';
import { handlePreInvocation } from '../src/hooks/pre-invocation.mjs';
import { handleStop } from '../src/hooks/stop.mjs';

function makeTmpDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'iwdb-v042-'));
}

test('v0.4.2: Mid-turn T2 -> T3 emits 0-Token upgrade banner and keeps chat & dashboard consistent', () => {
  const dir = makeTmpDir();
  const transcriptPath = path.join(dir, 'transcript.jsonl');
  const convId = 'conv-t2-upgrade';
  const prompt = '修改这个插件的样式细节并补齐一个提示状态';

  try {
    // Turn starts as T2 (medium action task, no heavy T3 keywords)
    const pre0 = handlePreInvocation(
      { conversationId: convId, invocationNum: 0, lastUserInput: prompt, cwd: dir },
      dir,
    );
    assert.ok(pre0.injectSteps?.length === 1);
    assert.match(pre0.injectSteps[0].systemMessage.metadata.user_markdown, /T2 轻增益/);

    // Simulate live transcript growing mid-turn with 3 file writes across 3 assets (authentic PLANNER_RESPONSE format)
    const now = Date.now();
    const lines = [
      { step_index: 1, type: 'USER_INPUT', content: `<USER_REQUEST>${prompt}</USER_REQUEST>`, created_at: new Date(now).toISOString() },
      {
        step_index: 2,
        type: 'PLANNER_RESPONSE',
        tool_calls: [
          { name: 'edit_file', args: { Path: '/proj/src/ui/dashboard.css' } },
          { name: 'edit_file', args: { Path: '/proj/src/ui/dashboard.js' } },
        ],
        created_at: new Date(now + 1000).toISOString(),
      },
      {
        step_index: 3,
        type: 'PLANNER_RESPONSE',
        tool_calls: [{ name: 'edit_file', args: { Path: '/proj/src/hooks/common.mjs' } }],
        created_at: new Date(now + 3000).toISOString(),
      },
    ];
    fs.writeFileSync(transcriptPath, lines.map((l) => JSON.stringify(l)).join('\n') + '\n', 'utf8');

    // Mid-turn invocationNum = 3 triggers 0-Token T2 -> T3 upgrade notice!
    const pre3 = handlePreInvocation(
      { conversationId: convId, invocationNum: 3, transcriptPath, lastUserInput: prompt, cwd: dir },
      dir,
    );
    assert.equal(pre3.injectSteps?.length, 1);
    assert.equal(pre3.injectSteps[0].systemMessage.systemMessage, '', 'Upgrade banner MUST inject 0 model tokens');
    assert.match(pre3.injectSteps[0].systemMessage.metadata.user_markdown, /T2 → T3 已自动升级/);

    // Subsequent mid-turn invocationNum = 4 does NOT duplicate the upgrade notice
    const pre4 = handlePreInvocation(
      { conversationId: convId, invocationNum: 4, transcriptPath, lastUserInput: prompt, cwd: dir },
      dir,
    );
    assert.deepEqual(pre4, {});

    // Stop hook honors mid-turn upgrade and logs exactly 1 T3 episode
    handleStop({ conversationId: convId, transcriptPath, lastUserInput: prompt, terminationReason: 'NO_TOOL_CALL' }, dir);
    const store = new IwdbStore(dir);
    try {
      const eps = store.db.prepare(`SELECT * FROM episodes WHERE conversation_id = ?`).all(convId);
      assert.equal(eps.length, 1);
      assert.equal(eps[0].write_tool_count, 3);
    } finally {
      store.close();
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('v0.4.2: Multi-wakeup subagent continuations merge into ONE single episode (zero duplicates)', () => {
  const dir = makeTmpDir();
  const transcriptPath = path.join(dir, 'transcript.jsonl');
  const convId = 'conv-subagent-merge';
  const prompt = '重构订单模块并补齐单元测试与看板样式';

  try {
    const t0 = Date.now();
    // Phase 1: user prompt + heavy tool work + subagent pause -> Stop #1
    handlePreInvocation({ conversationId: convId, invocationNum: 0, lastUserInput: prompt, cwd: dir }, dir);
    const phase1 = [
      { step_index: 1, type: 'USER_INPUT', content: `<USER_REQUEST>${prompt}</USER_REQUEST>`, created_at: new Date(t0).toISOString() },
      {
        step_index: 2,
        type: 'PLANNER_RESPONSE',
        input_tokens: 1000,
        cache_read_tokens: 4000,
        output_tokens: 300,
        tool_calls: [
          { name: 'edit_file', args: { Path: '/proj/src/order.mjs' } },
          { name: 'edit_file', args: { Path: '/proj/src/order.test.mjs' } },
        ],
        created_at: new Date(t0 + 10000).toISOString(),
      },
    ];
    fs.writeFileSync(transcriptPath, phase1.map((l) => JSON.stringify(l)).join('\n') + '\n', 'utf8');
    handleStop({ conversationId: convId, transcriptPath, lastUserInput: prompt, terminationReason: 'NO_TOOL_CALL' }, dir);

    // Phase 2: Subagent finishes -> System wakeup (no new USER_INPUT!) -> PreInvocation(0) stays silent -> Stop #2 merges!
    const wakePre = handlePreInvocation({ conversationId: convId, invocationNum: 0, lastUserInput: prompt, cwd: dir }, dir);
    assert.deepEqual(wakePre, {}, 'Wakeup with identical prompt must not double-finalize or emit duplicate bar');

    const phase2 = [
      {
        step_index: 5,
        type: 'PLANNER_RESPONSE',
        input_tokens: 500,
        cache_read_tokens: 3000,
        output_tokens: 200,
        tool_calls: [
          { name: 'edit_file', args: { Path: '/proj/src/ui/dashboard.css' } },
          { name: 'run_command', args: { CommandLine: 'npm test' } },
        ],
        created_at: new Date(t0 + 17000).toISOString(),
      },
      { step_index: 6, source: 'TOOL', content: 'Command exited with code 0\npass 28', created_at: new Date(t0 + 20000).toISOString() },
    ];
    fs.appendFileSync(transcriptPath, phase2.map((l) => JSON.stringify(l)).join('\n') + '\n', 'utf8');
    handleStop({ conversationId: convId, transcriptPath, lastUserInput: prompt, terminationReason: 'NO_TOOL_CALL' }, dir);

    const store = new IwdbStore(dir);
    try {
      const eps = store.db.prepare(`SELECT * FROM episodes WHERE conversation_id = ?`).all(convId);
      assert.equal(eps.length, 1, 'Multi-wakeup task must merge into strictly 1 episode row');
      assert.equal(eps[0].tool_count, 4);
      assert.equal(eps[0].write_tool_count, 4);
      assert.equal(eps[0].total_tokens, 9000);
      assert.equal(store.getTierCounts().T3, 1, 'Continuation merge must not double-increment T3 counter');
    } finally {
      store.close();
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('v0.4.2: Composite multi-domain detection, blended AHP weights, cross-domain filter & 3D/Video shield', () => {
  const dom = detectDomain({
    prompt: '帮我修改插件架构代码和算法，同时把看板设计风格改成极简界面设计并换上新的 logo',
    touchedPaths: ['src/hooks/stop.mjs', 'src/ui/dashboard.css'],
  });
  assert.equal(dom.domain, 'coding');
  assert.ok(dom.secondaryDomains.includes('creative'), `Expected creative in secondaryDomains, got ${JSON.stringify(dom)}`);

  const blended = blendDomainWeights(
    { user: 0.35, ver: 0.38, eff: 0.16, stab: 0.11 },
    [{ user: 0.45, ver: 0.25, eff: 0.18, stab: 0.12 }],
  );
  const sum = blended.user + blended.ver + blended.eff + blended.stab;
  assert.ok(Math.abs(sum - 1) < 0.002);
  assert.ok(blended.user > 0.35 && blended.user < 0.45);

  const dir = makeTmpDir();
  try {
    const store = new IwdbStore(dir);
    try {
      // Specialized 3D/Video shield: UI/CSS creative task MUST NOT inject Blender (SEED-V01) or EditRoom (SEED-V02)
      const slate = retrieveExperienceSlate(store.db, {
        domain: 'coding',
        secondaryDomains: ['creative'],
        subTags: ['architecture', 'frontend', 'design'],
        queryText: '修改插件代码并重新设计极简看板视觉风格',
        mode: 'base',
        config: store.config,
      });
      const ids = slate.selected.map((x) => x.id);
      assert.ok(!ids.includes('SEED-V01'), 'Must NOT leak 3D/Blender seed into UI design task');
      assert.ok(!ids.includes('SEED-V02'), 'Must NOT leak EditRoom/Video seed into UI design task');
      assert.ok(ids.includes('SEED-V03'), 'Should include visual/UI design seed SEED-V03 for composite coding+creative task');
      assert.ok(ids.includes('SEED-C01'), 'Should include coding seed SEED-C01');

      // Insert 1 composite episode and verify it appears under BOTH coding and creative filters without duplicating rows
      store.insertEpisode({
        conversation_id: 'conv-comp',
        turn_index: 1,
        domain: 'coding',
        secondary_domains: ['creative'],
        user_prompt: '代码重构 + 看板极简视觉升级',
        q_provisional: 0.85,
        q_final: 0.88,
        finalized_at: new Date().toISOString(),
      });
      const allView = buildDashboardAnalytics(store, { domain: 'all' });
      const codingView = buildDashboardAnalytics(store, { domain: 'coding' });
      const creativeView = buildDashboardAnalytics(store, { domain: 'creative' });
      assert.equal(allView.summary.totalEpisodes, 1);
      assert.equal(codingView.summary.totalEpisodes, 1);
      assert.equal(creativeView.summary.totalEpisodes, 1);
      assert.deepEqual(codingView.series[0].secondaryDomains, ['creative']);
    } finally {
      store.close();
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('v0.4.2: Conceptual experience gate blocks micro-patches & locate.mjs returns exact ranges', () => {
  const badPatch = validateExperienceCandidate({
    when_condition: '修看板时',
    rule: '修复 dashboard.js 第 320 行里的按钮高度对齐问题',
    title: '修第320行',
  });
  assert.equal(badPatch.valid, false);

  const goodPrinciple = validateExperienceCandidate({
    when_condition: '修改跨模块复杂项目前',
    rule: '先查询代码定位索引直达目标函数行号区间，只按需读取受影响模块，避免整仓盲读撑爆上下文',
    title: '先定位索引再精准局部读取',
  });
  assert.equal(goodPrinciple.valid, true);

  const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const out = execFileSync(process.execPath, ['scripts/locate.mjs', 'routing'], {
    cwd: repoRoot,
    encoding: 'utf8',
  });
  assert.match(out, /src\/math\/evaluator\.mjs:\d+-\d+/);
  assert.match(out, /shouldUpgradeT2ToT3/);
});
