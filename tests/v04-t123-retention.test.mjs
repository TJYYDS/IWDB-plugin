import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { IwdbStore } from '../src/db/store.mjs';
import { classifyTurnPre, classifyTurnPost } from '../src/math/evaluator.mjs';
import { analyzeImplicitFeedback, isActionableMethodNote, parseExplicitPrefixFeedback, validateExperienceCandidate } from '../src/math/feedback.mjs';
import { extractTurnTelemetry } from '../src/math/telemetry.mjs';
import { handlePreInvocation } from '../src/hooks/pre-invocation.mjs';
import { handleStop } from '../src/hooks/stop.mjs';
import { dispatchTool } from '../src/mcp/server.mjs';

const __v04Dir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__v04Dir, '..');

test('v0.4.0: Compact ++/-- parsing & natural-language grading', () => {
  const compactPos = parseExplicitPrefixFeedback('++nice做的很不错，现在可以放进github仓库吧');
  assert.ok(compactPos && compactPos.polarity === 1);
  assert.ok(compactPos.note.includes('nice'));

  const compactNeg = parseExplicitPrefixFeedback('--太慢了而且方向错了');
  assert.ok(compactNeg && compactNeg.polarity === -1);

  // Still immune to CLI flags, diffs, and C++ increment expressions
  assert.equal(parseExplicitPrefixFeedback('--verbose build'), null);
  assert.equal(parseExplicitPrefixFeedback('++count;'), null);
  assert.equal(parseExplicitPrefixFeedback('+++ b/foo.js'), null);

  // Natural language explicit score
  const nl90 = analyzeImplicitFeedback('这次做得很好，打90分');
  assert.equal(nl90.source, 'nl_score');
  assert.ok(nl90.score >= 0.89 && nl90.score <= 0.91);
  assert.ok(nl90.confidence >= 0.75);

  const nl85 = analyzeImplicitFeedback('表现不错，8.5/10');
  assert.equal(nl85.source, 'nl_score');
  assert.ok(Math.abs(nl85.score - 0.85) < 0.01);
});

test('v0.4.0: Per-turn T1/T2/T3 classification isolates /compact, casual lookups, and T2 helpers from T3 scoring', () => {
  // T1: meta commands, ping/test, lookup
  assert.equal(classifyTurnPre('/compact').tier, 'T1');
  assert.equal(classifyTurnPre('/compact').isMetaCommand, true);
  assert.equal(classifyTurnPre('/iwdb-undo').tier, 'T1');
  assert.equal(classifyTurnPre('test').tier, 'T1');
  assert.equal(classifyTurnPre('你好').tier, 'T1');
  assert.equal(classifyTurnPre('帮找文件 package.json').tier, 'T1');

  // T2: light boost (<=3 rules, 0 scoring)
  assert.equal(classifyTurnPre('帮我跑个小脚本检查目录').tier, 'T2');
  assert.equal(classifyTurnPre('现在可以把他放进github仓库吧，教教我怎么做').tier, 'T2');
  assert.equal(classifyTurnPre('帮我生成一张封面图片').tier, 'T2');

  // T3: heavy dev / design / modeling
  assert.equal(classifyTurnPre('帮我重构整个前端大项目架构并升级v0.4.0').tier, 'T3');
  assert.equal(classifyTurnPre('用 Blender 建模一个角色并绑骨渲染').tier, 'T3');
});

test('v0.4.0: /compact never creates episode or steals ++ feedback; T2 injects <=3 proven rules without scoring', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'iwdb-v04-flow-'));
  const tPath = path.join(tmpDir, 'transcript.jsonl');
  try {
    const convId = 'conv-v04-1';

    // Turn 1: T3 heavy engineering task -> creates unfinalized Episode #1
    const pre1 = handlePreInvocation(
      { conversationId: convId, invocationNum: 0, lastUserInput: '帮我重构整个前端插件架构并实现可视化看板', cwd: '/tmp/ws' },
      tmpDir,
    );
    assert.ok(pre1.injectSteps && pre1.injectSteps.length === 1);
    assert.ok(pre1.injectSteps[0].systemMessage.systemMessage.includes('[IWDB Context | T3'));

    fs.writeFileSync(
      tPath,
      [
        JSON.stringify({ step_index: 0, type: 'USER_INPUT', content: '<USER_REQUEST>帮我重构整个前端插件架构并实现可视化看板</USER_REQUEST>' }),
        JSON.stringify({
          step_index: 1,
          type: 'PLANNER_RESPONSE',
          input_tokens: 5000,
          cache_read_tokens: 15000,
          output_tokens: 1500,
          tool_calls: [
            { name: 'edit_file', args: { Path: '/tmp/a.js' } },
            { name: 'edit_file', args: { Path: '/tmp/b.js' } },
            { name: 'write_file', args: { Path: '/tmp/c.js' } },
            { name: 'run_command', args: { CommandLine: 'npm test' } },
          ],
        }),
      ].join('\n') + '\n',
    );
    handleStop({ conversationId: convId, transcriptPath: tPath, terminationReason: 'NO_TOOL_CALL' }, tmpDir);

    let store = new IwdbStore(tmpDir);
    const ep1Before = store.getLatestEpisode(convId);
    assert.ok(ep1Before, 'T3 turn must create an episode');
    assert.equal(ep1Before.finalized_at, null);
    store.close();

    // Turn 2: /compact -> T1 meta passthrough: ZERO injection, ZERO feedback settlement, ZERO new episode!
    const preCompact = handlePreInvocation(
      { conversationId: convId, invocationNum: 0, lastUserInput: '/compact', cwd: '/tmp/ws' },
      tmpDir,
    );
    assert.deepEqual(preCompact, {});
    fs.appendFileSync(
      tPath,
      JSON.stringify({ step_index: 2, type: 'USER_INPUT', content: '<USER_REQUEST>/compact</USER_REQUEST>' }) +
        '\n' +
        JSON.stringify({ step_index: 3, type: 'PLANNER_RESPONSE', tool_calls: [] }) +
        '\n',
    );
    handleStop({ conversationId: convId, transcriptPath: tPath, terminationReason: 'NO_TOOL_CALL', lastUserInput: '/compact' }, tmpDir);

    store = new IwdbStore(tmpDir);
    assert.equal(store.db.prepare(`SELECT COUNT(*) AS c FROM episodes`).get().c, 1, '/compact must NOT create an episode');
    assert.equal(store.getLatestUnfinalizedEpisode(convId)?.id, ep1Before.id, 'Episode #1 must remain pending across /compact');
    store.close();

    // Turn 3: ++nice... + GitHub tutorial (T2) -> ++ settles Episode #1 (NOT /compact!), injects <=3 rules, logs 0 new episode!
    const pre3 = handlePreInvocation(
      {
        conversationId: convId,
        invocationNum: 0,
        lastUserInput: '++nice做的很不错，现在可以把他放进github仓库吧，教教我怎么做',
        cwd: '/tmp/ws',
      },
      tmpDir,
    );
    assert.ok(pre3.injectSteps && pre3.injectSteps.length === 1);
    const sys3 = pre3.injectSteps[0].systemMessage.systemMessage;
    assert.ok(sys3.includes('[IWDB Context | T2-Light'), 'Turn 3 should use T2-Light injection');
    const ruleLines = sys3.split('\n').filter((l) => l.startsWith('- '));
    assert.ok(ruleLines.length >= 1 && ruleLines.length <= 3, `T2 must inject <=3 rules, got ${ruleLines.length}`);
    assert.equal(sys3.includes('[IWDB Delayed Distill'), false, 'T2 must not nag with delayed distill');

    fs.appendFileSync(
      tPath,
      JSON.stringify({ step_index: 4, type: 'USER_INPUT', content: '<USER_REQUEST>++nice做的很不错，现在可以把他放进github仓库吧，教教我怎么做</USER_REQUEST>' }) +
        '\n' +
        JSON.stringify({
          step_index: 5,
          type: 'PLANNER_RESPONSE',
          tool_calls: [{ name: 'write_file', args: { Path: '/tmp/README.md' } }],
        }) +
        '\n',
    );
    handleStop({ conversationId: convId, transcriptPath: tPath, terminationReason: 'NO_TOOL_CALL' }, tmpDir);

    store = new IwdbStore(tmpDir);
    const allEps = store.db.prepare(`SELECT * FROM episodes`).all();
    assert.equal(allEps.length, 1, 'T2 GitHub tutorial must NOT create a scored episode');
    assert.equal(allEps[0].id, ep1Before.id);
    assert.ok(allEps[0].finalized_at, 'Episode #1 must be finalized by Turn 3 ++');
    assert.equal(allEps[0].s_user, 0.95);
    const fb = store.db.prepare(`SELECT source FROM feedback_events WHERE episode_id = ?`).get(ep1Before.id);
    assert.equal(fb.source, 'explicit_++');
    store.close();
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('v0.4.0: Recycle Bin supports soft-delete, cherry-pick/multi restore, permanent purge, auto-expiry, and scoped undo', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'iwdb-v04-del-'));
  try {
    const store = new IwdbStore(tmpDir);
    const ep1 = store.insertEpisode({
      conversation_id: 'c1',
      domain: 'coding',
      user_prompt: '需要保留的大任务 1',
      q_provisional: 0.8,
      q_final: 0.82,
      c_user: 0.9,
      advantage: 0.1,
      injected_ids: ['SEED-C01'],
      finalized_at: new Date().toISOString(),
    });
    const ep2 = store.insertEpisode({
      conversation_id: 'c1',
      domain: 'coding',
      user_prompt: '误记录垃圾任务 2',
      q_provisional: 0.7,
      q_final: 0.7,
      c_user: 0.5,
      advantage: -0.02,
      injected_ids: ['SEED-C01'],
      finalized_at: new Date().toISOString(),
    });
    store.db.prepare(`UPDATE experiences SET exposures = 2, lift_count = 2, lift_sum = 0.08 WHERE id = 'SEED-C01'`).run();
    store.pushUndo('feedback_settlement', { episodeSnapshot: { ...ep1 } }, { category: 'episode', label: '撤销任务1打分' });
    store.close();

    // Experience action -> independent 'experience'-scoped undo
    const fbRes = dispatchTool('iwdb_feedback', { experienceId: 'SEED-C01', action: 'upvote' }, tmpDir);
    assert.equal(fbRes.ok, true);

    // Multi-select move both episodes into Recycle Bin (NOT undo_log!)
    const delRes = dispatchTool(
      'iwdb_dashboard_data',
      { action: 'delete_episodes', episodeIds: [ep1.id, ep2.id] },
      tmpDir,
    ).structuredContent;
    assert.equal(delRes.ok, true);
    assert.equal(delRes.deletedCount, 2);
    assert.equal(delRes.trashRetentionDays, 30);

    const dash = dispatchTool('iwdb_dashboard_data', { action: 'query' }, tmpDir).structuredContent;
    assert.equal(dash.series.length, 0);
    assert.equal(dash.trashedEpisodes.length, 2);
    assert.equal(dash.storage.trashedEpisodes, 2);
    assert.equal(dash.undo.episode.available, true);
    assert.equal(dash.undo.experience.available, true);

    // Verify exposures rolled back to 0 on soft-delete
    const sCheck1 = new IwdbStore(tmpDir);
    assert.equal(sCheck1.db.prepare(`SELECT exposures FROM experiences WHERE id = 'SEED-C01'`).get().exposures, 0);
    sCheck1.close();

    // Cherry-pick restore ONLY ep1 -> ep1 comes back + its exact exposure delta (+1), while ep2 stays in trash!
    const restRes = dispatchTool(
      'iwdb_dashboard_data',
      { action: 'restore_episodes', episodeIds: [ep1.id] },
      tmpDir,
    ).structuredContent;
    assert.equal(restRes.ok, true);
    assert.equal(restRes.restoredCount, 1);

    const sCheck2 = new IwdbStore(tmpDir);
    assert.equal(sCheck2.db.prepare(`SELECT exposures FROM experiences WHERE id = 'SEED-C01'`).get().exposures, 1);
    sCheck2.close();

    // Permanently purge ep2 from Recycle Bin!
    const purgeRes = dispatchTool(
      'iwdb_dashboard_data',
      { action: 'purge_trash', episodeIds: [ep2.id] },
      tmpDir,
    ).structuredContent;
    assert.equal(purgeRes.ok, true);
    assert.equal(purgeRes.purgedCount, 1);

    const dashFinal = dispatchTool('iwdb_dashboard_data', { action: 'query' }, tmpDir).structuredContent;
    assert.equal(dashFinal.series.length, 1);
    assert.equal(dashFinal.series[0].id, ep1.id);
    assert.equal(dashFinal.trashedEpisodes.length, 0);

    // Undo ONLY experience scope -> leaves episode scoring undo untouched
    const undoExp = dispatchTool('iwdb_dashboard_data', { action: 'undo_scoped', category: 'experience' }, tmpDir).structuredContent;
    assert.equal(undoExp.undone, true);
    assert.equal(undoExp.category, 'experience');
    const dashAfterUndo = dispatchTool('iwdb_dashboard_data', { action: 'query' }, tmpDir).structuredContent;
    assert.equal(dashAfterUndo.undo.experience.available, false);
    assert.equal(dashAfterUndo.undo.episode.available, true);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('v0.4.0: Retention archival rolls up old episodes into monthly summaries while preserving recent ones', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'iwdb-v04-arch-'));
  try {
    const store = new IwdbStore(tmpDir);
    const oldDate = new Date(Date.now() - 120 * 86400000).toISOString();
    for (let i = 0; i < 4; i++) {
      store.insertEpisode({
        conversation_id: `old-${i}`,
        domain: 'coding',
        user_prompt: `旧大任务 ${i}`,
        q_provisional: 0.8,
        q_final: 0.85,
        duration_sec: 120,
        total_tokens: 50000,
        cache_ratio: 0.8,
        created_at: oldDate,
        finalized_at: oldDate,
      });
    }
    store.insertEpisode({
      conversation_id: 'fresh-1',
      domain: 'coding',
      user_prompt: '最近大任务',
      q_provisional: 0.9,
      q_final: 0.92,
      finalized_at: new Date().toISOString(),
    });
    store.close();

    const maint = dispatchTool(
      'iwdb_dashboard_data',
      { action: 'run_maintenance', retentionDays: 90, maxDetailedEpisodes: 200 },
      tmpDir,
    ).structuredContent;
    assert.equal(maint.ok, true);
    assert.equal(maint.archivedEpisodes, 4);
    assert.equal(maint.storage.detailedEpisodes, 1);
    assert.equal(maint.storage.archivedEpisodes, 4);

    const dash = dispatchTool('iwdb_dashboard_data', { action: 'query' }, tmpDir).structuredContent;
    assert.equal(dash.series.length, 1);
    assert.equal(dash.archives.length, 1);
    assert.equal(dash.archives[0].episodeCount, 4);
    assert.equal(dash.archives[0].avgQuality, 85);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('v0.4.1: Strict anti-Q&A/anti-noise experience gate blocks junk ++ drafts while accepting real methodology', () => {
  // Plain praise & follow-up questions MUST NOT auto-draft a candidate rule!
  assert.equal(isActionableMethodNote('nice做的很不错，用了这个插件之后成果和速度都增加了'), false);
  assert.equal(isActionableMethodNote('这个撤销删除会存在多久？能不能改成回收桶支持完全删除'), false);
  assert.equal(isActionableMethodNote('帮我把项目放进github仓库吧，教教我怎么做'), false);

  // Q&A pseudo-rules ("when user asks X, answer Y") MUST be rejected!
  assert.equal(
    validateExperienceCandidate({
      when_condition: '当用户问撤销记录能存多久时',
      rule: '回答用户默认保留30天并支持清空',
    }).valid,
    false,
  );

  // Real actionable cross-project methodology MUST pass!
  assert.equal(isActionableMethodNote('纪录片风格不要使用炫酷转场，只用硬切和轻淡入淡出'), true);
  assert.equal(
    validateExperienceCandidate({
      when_condition: '修改多模块数据库 Schema 前',
      rule: '必须先编写幂等列迁移并保留旧数据兼容测试，禁止直接删表重建',
    }).valid,
    true,
  );
});

test('v0.4.1: Experience Recycle Bin, Master ON/OFF toggle, and reset_profile work end-to-end', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'iwdb-v041-'));
  try {
    // 1. Master switch OFF silences PreInvocation completely
    const offRes = dispatchTool('iwdb_dashboard_data', { action: 'update_settings', enabled: false }, tmpDir).structuredContent;
    assert.equal(offRes.settings.enabled, false);
    const silentPre = handlePreInvocation(
      { conversationId: 'sw-1', invocationNum: 0, lastUserInput: '帮我重构整个前端大项目架构', cwd: '/tmp/ws' },
      tmpDir,
    );
    assert.deepEqual(silentPre, {});

    // Turn back ON -> T1 shows 0-token T1 status strip
    const onRes = dispatchTool('iwdb_dashboard_data', { action: 'update_settings', enabled: true }, tmpDir).structuredContent;
    assert.equal(onRes.settings.enabled, true);
    const t1Pre = handlePreInvocation({ conversationId: 'sw-1', invocationNum: 0, lastUserInput: '你好', cwd: '/tmp/ws' }, tmpDir);
    assert.equal(t1Pre.injectSteps[0].systemMessage.systemMessage, '');
    assert.ok(t1Pre.injectSteps[0].systemMessage.metadata.user_markdown.includes('T1 休眠'));

    // 2. Experience Recycle Bin: soft-delete 2 rules -> restore 1 -> permanently purge 1
    const delExp = dispatchTool(
      'iwdb_dashboard_data',
      { action: 'delete_experiences', experienceIds: ['SEED-C01', 'SEED-C02'] },
      tmpDir,
    ).structuredContent;
    assert.equal(delExp.ok, true);
    assert.equal(delExp.deletedCount, 2);

    const d1 = dispatchTool('iwdb_dashboard_data', { action: 'query' }, tmpDir).structuredContent;
    assert.equal(d1.experiences.length, 7);
    assert.equal(d1.trashedExperiences.length, 2);

    const restExp = dispatchTool(
      'iwdb_dashboard_data',
      { action: 'restore_experiences', experienceIds: ['SEED-C01'] },
      tmpDir,
    ).structuredContent;
    assert.equal(restExp.restoredCount, 1);

    const purgeExp = dispatchTool(
      'iwdb_dashboard_data',
      { action: 'purge_exp_trash', experienceIds: ['SEED-C02'] },
      tmpDir,
    ).structuredContent;
    assert.equal(purgeExp.purgedCount, 1);

    const d2 = dispatchTool('iwdb_dashboard_data', { action: 'query' }, tmpDir).structuredContent;
    assert.equal(d2.experiences.length, 8);
    assert.equal(d2.trashedExperiences.length, 0);

    // 3. Reset profile back to clean initial state (all 9 starter seeds, 0 episodes, 0 trash)
    const resetRes = dispatchTool('iwdb_dashboard_data', { action: 'reset_profile' }, tmpDir).structuredContent;
    assert.equal(resetRes.ok, true);
    assert.equal(resetRes.seededCount, 9);
    const d3 = dispatchTool('iwdb_dashboard_data', { action: 'query' }, tmpDir).structuredContent;
    assert.equal(d3.experiences.length, 9);
    assert.equal(d3.series.length, 0);
    assert.equal(d3.trashedEpisodes.length, 0);
    assert.equal(d3.trashedExperiences.length, 0);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('v0.4.1 audit regressions: telemetry false-error immunity, T3 debug/refactor routing, UTF-8 MCP framing, cross-domain recall, merge sessions, workspace md shield', () => {
  // 1. Read-only tools & exit-0 commands containing "Error:"/"FAILED" in text MUST NOT count as tool errors
  const tel = extractTurnTelemetry([
    { step_index: 0, type: 'USER_INPUT', content: '<USER_REQUEST>审计报错逻辑</USER_REQUEST>' },
    {
      step_index: 1,
      type: 'PLANNER_RESPONSE',
      tool_calls: [
        { name: 'read_file', args: { Path: '/tmp/telemetry.mjs' } },
        { name: 'mcp_agy-fast_fast_batch_search', args: { pattern: 'Error:' } },
        { name: 'run_command', args: { CommandLine: 'npm test' } },
      ],
    },
    { step_index: 2, type: 'GENERIC', status: 'DONE', content: 'const ERROR_RE = /Error:|FAILED|ENOENT/;' },
    { step_index: 3, type: 'GENERIC', status: 'DONE', content: 'src/math/telemetry.mjs: Error: TypeError: FAILED' },
    { step_index: 4, type: 'GENERIC', status: 'DONE', content: 'Command exited with code 0\n✔ handles Error: cleanly' },
  ]);
  assert.equal(tel.errorCount, 0, 'Read-only inspection and exit-0 commands must not inflate errorCount');
  assert.equal(tel.verifyPassed, 1);

  // 2. Heavy debug & structural optimization prompt mentioning future github push -> T3 (not stuck in T2!)
  assert.equal(classifyTurnPre('对这个项目进行最后一次debug和结构优化。确认无误下一步就上传github').tier, 'T3');
  assert.equal(
    classifyTurnPost(
      { toolCount: 6, prodToolCount: 5, writeToolCount: 4, assetCount: 3, invCount: 3, errorCount: 0, creativeToolCount: 0 },
      { domain: 'coding', isHeavyIntent: false },
      { tier: 'T2', reason: 'helper_or_tutorial', isMetaCommand: false, isFeedbackOnly: false },
      {},
    ).shouldScore,
    true,
  );

  // 3. Real engineering rule mentioning 删掉/改成 without conversational request phrasing must pass validator
  assert.equal(
    validateExperienceCandidate({
      when_condition: '修改生产环境核心配置时',
      rule: '禁止直接删掉历史迁移脚本或改成硬编码默认值，必须保留回滚路径',
    }).valid,
    true,
  );

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'iwdb-audit-'));
  try {
    // 4. Cross-domain iwdb_recall(domain='all') returns creative 3D/video rules too
    const recallAll = dispatchTool('iwdb_recall', { query: 'Blender 绑骨 渲染', domain: 'all', limit: 6 }, tmpDir);
    assert.equal(recallAll.ok, true);
    assert.ok(
      recallAll.experiences.some((e) => e.id === 'SEED-V01'),
      'iwdb_recall(domain="all") must surface specialized creative rules',
    );

    // 5. Merge preserves session_ids_json so independent_sessions does not drop on next update
    const store = new IwdbStore(tmpDir);
    const eA = store.upsertExperience({
      kind: 'DO',
      domain: 'coding',
      title: '规则A',
      when_condition: '开发API时',
      rule: '必须校验输入参数边界并显式返回错误码',
      session_ids: ['s1', 's2'],
    });
    const eB = store.upsertExperience({
      kind: 'DO',
      domain: 'coding',
      title: '规则B',
      when_condition: '编写后端接口时',
      rule: '始终使用参数化 SQL 防止注入攻击',
      session_ids: ['s2', 's3'],
    });
    // Workspace GOLDEN rule must NEVER leak into golden.md!
    const wsRule = store.upsertExperience({
      kind: 'DO',
      scope: 'workspace',
      domain: 'coding',
      workspace_hash: 'deadbeef12345678',
      title: '私有仓库规则',
      when_condition: '修改私有仓库时',
      rule: '必须先同步私有仓库子模块再编译',
      state: 'GOLDEN',
    });
    const goldenMd = fs.readFileSync(store.paths.goldenPath, 'utf8');
    assert.equal(goldenMd.includes(wsRule.id), false, 'Workspace GOLDEN rule leaked into golden.md!');
    store.close();

    const merged = dispatchTool(
      'iwdb_manage',
      {
        action: 'merge',
        sourceIds: [eA.id, eB.id],
        mergedRule: {
          kind: 'DO',
          domain: 'coding',
          title: 'API输入校验与参数化SQL',
          when_condition: '开发后端接口与数据库访问时',
          rule: '必须先校验所有输入边界并始终使用参数化 SQL 查询',
        },
      },
      tmpDir,
    );
    assert.equal(merged.ok, true);
    const storeCheck = new IwdbStore(tmpDir);
    const mergedRow = storeCheck.db.prepare(`SELECT independent_sessions, session_ids_json FROM experiences WHERE id = ?`).get(merged.mergedInto);
    assert.equal(mergedRow.independent_sessions, 3);
    assert.deepEqual(JSON.parse(mergedRow.session_ids_json).sort(), ['s1', 's2', 's3']);
    storeCheck.close();

    // 6. Content-Length MCP framing with multi-byte Chinese characters via unified src/run-node.sh
    const req1 = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-03-26' } });
    const req2 = JSON.stringify({
      jsonrpc: '2.0',
      id: 2,
      method: 'tools/call',
      params: { name: 'iwdb_recall', arguments: { query: '中文多字节测试：前后端架构重构验证', domain: 'all' } },
    });
    const frame = (s) => `Content-Length: ${Buffer.byteLength(s, 'utf8')}\r\n\r\n${s}`;
    const proc = spawnSync('/bin/sh', [path.join(repoRoot, 'src/run-node.sh'), path.join(repoRoot, 'src/mcp/server.mjs')], {
      input: frame(req1) + frame(req2),
      encoding: 'utf8',
      env: { ...process.env, IWDB_DATA_DIR: tmpDir },
      timeout: 5000,
    });
    assert.equal(proc.status, 0, proc.stderr);
    const respLines = proc.stdout.trim().split('\n').map((l) => JSON.parse(l));
    assert.equal(respLines.length, 2);
    assert.equal(respLines[1].id, 2);
    assert.equal(respLines[1].result.isError, false);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
