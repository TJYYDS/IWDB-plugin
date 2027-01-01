import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { IwdbStore } from '../src/db/store.mjs';
import { extractTurnTelemetry } from '../src/math/telemetry.mjs';
import { buildDashboardAnalytics, isReworkEpisode } from '../src/math/analytics.mjs';
import { validateExperienceCandidate, detectPreferencePraise, analyzeImplicitFeedback } from '../src/math/feedback.mjs';
import { settleStaleSilentEpisodes } from '../src/math/settlement.mjs';
import { retrieveExperienceSlate, runLibraryHygiene } from '../src/math/bandit.mjs';
import { handlePreInvocation } from '../src/hooks/pre-invocation.mjs';
import { handleStop } from '../src/hooks/stop.mjs';
import { dispatchTool } from '../src/mcp/server.mjs';

test('v0.4.3: Normal 0-error multi-step edits give thrashCount=0 and silence defaults to 0% Rework Rate', () => {
  const entries = [
    { type: 'USER_INPUT', content: '做一个 macOS 菜单栏应用', created_at: '2026-12-28T00:00:00.000Z', step_index: 1 },
    { type: 'PLANNER_RESPONSE', tool_calls: [{ name: 'edit_file', args: { Path: '/tmp/App.swift' } }], created_at: '2026-12-28T00:00:05.000Z', step_index: 2 },
    { source: 'TOOL', content: 'ok', status: 'OK', step_index: 3 },
    { type: 'PLANNER_RESPONSE', tool_calls: [{ name: 'edit_file', args: { Path: '/tmp/App.swift' } }], created_at: '2026-12-28T00:00:10.000Z', step_index: 4 },
    { source: 'TOOL', content: 'ok', status: 'OK', step_index: 5 },
    { type: 'PLANNER_RESPONSE', tool_calls: [{ name: 'edit_file', args: { Path: '/tmp/App.swift' } }], created_at: '2026-12-28T00:00:15.000Z', step_index: 6 },
    { source: 'TOOL', content: 'ok', status: 'OK', step_index: 7 },
    { type: 'PLANNER_RESPONSE', tool_calls: [{ name: 'edit_file', args: { Path: '/tmp/App.swift' } }], created_at: '2026-12-28T00:00:20.000Z', step_index: 8 },
    { source: 'TOOL', content: 'ok', status: 'OK', step_index: 9 },
  ];

  const tel = extractTurnTelemetry(entries);
  assert.equal(tel.errorCount, 0);
  assert.equal(tel.thrashCount, 0, '4 clean 0-error edits to same file must NOT count as thrashing');

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'iwdb-v043-rw-'));
  try {
    const store = new IwdbStore(tmpDir);
    store.insertEpisode({
      conversation_id: 'c1',
      turn_index: 1,
      domain: 'coding',
      user_prompt: 'Build SwiftUI menu bar app',
      tool_count: 35,
      write_tool_count: 8,
      error_count: 0,
      thrash_count: 0,
      q_provisional: 0.91,
      q_final: 0.94,
    });
    store.insertEpisode({
      conversation_id: 'c1',
      turn_index: 2,
      domain: 'coding',
      user_prompt: 'Add app icon',
      tool_count: 26,
      write_tool_count: 6,
      error_count: 0,
      thrash_count: 0,
      q_provisional: 0.89,
      q_final: null,
    });

    const analytics = buildDashboardAnalytics(store);
    assert.equal(analytics.summary.reworkPct, 0, 'User silence + 0 errors must give 0% rework');
    assert.equal(analytics.summary.oneShotPct, 100, 'One-shot delivery must be 100%');
    assert.equal(isReworkEpisode({ error_count: 0, thrash_count: 0, cancel_status: 'NONE' }, { source: 'implicit_refinement', polarity: -0.5 }), true);
    // Mid-turn self-testing errors (fixed before delivery, zero user pushback) must NOT count as delivery rework!
    assert.equal(isReworkEpisode({ error_count: 4, thrash_count: 0, cancel_status: 'NONE' }, null), false);
    assert.equal(isReworkEpisode({ error_count: 0, thrash_count: 0, cancel_status: 'AI_FAULT' }, null), true);
    store.close();
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('v0.4.3: ++ followed by concrete next-turn request NEVER creates junk experience; 4D gate blocks deictic/boilerplate', () => {
  const junkPrompt = '++效果验证过了没问题，现在给他做一个app图标吧你参考yungu connect的图标做一个差不多的抽象版或者反版。菜单栏内的图标换成一个简洁干净的和你做的图标一样的标志，而不是一个点。';

  // 1. 4D admission gate must reject both the raw prompt and boilerplate WHEN
  const c1 = validateExperienceCandidate({
    when_condition: '执行coding大项目遇到同类场景时',
    rule: junkPrompt.slice(2),
    kind: 'DO',
  });
  assert.equal(c1.valid, false);

  const c2 = validateExperienceCandidate({
    when_condition: '执行coding大项目遇到同类场景时',
    rule: '始终在修改前检查接口契约并跑完整测试验证结果正确性',
    kind: 'DO',
  });
  assert.equal(c2.valid, false, 'Boilerplate WHEN template must be rejected');

  // 2. Hook execution on this exact user message must NOT create any CANDIDATE experience
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'iwdb-v043-nojunk-'));
  try {
    const store = new IwdbStore(tmpDir);
    const convId = 'conv-nojunk';
    store.getOrCreateSession(convId, '/tmp/demo');
    store.updateSession(convId, { isBigTask: true, domain: 'coding', injectedIds: ['SEED-C01'], baseInjected: true });
    store.insertEpisode({
      conversation_id: convId,
      turn_index: 1,
      domain: 'coding',
      sub_tags: ['architecture'],
      user_prompt: 'Build QwenTunnel app',
      tool_count: 15,
      write_tool_count: 6,
      error_count: 0,
      complexity: 0.42, // routine success, not high-complexity breakthrough
      q_provisional: 0.82,
      injected_ids: ['SEED-C01'],
    });
    const beforeExpCount = store.db.prepare(`SELECT COUNT(*) AS cnt FROM experiences`).get().cnt;
    store.close();

    handlePreInvocation({ conversationId: convId, invocationNum: 0, lastUserInput: junkPrompt, cwd: '/tmp/demo' }, tmpDir);

    const store2 = new IwdbStore(tmpDir);
    const afterExpCount = store2.db.prepare(`SELECT COUNT(*) AS cnt FROM experiences`).get().cnt;
    assert.equal(afterExpCount, beforeExpCount, 'Routine ++ next-turn task prompt must NEVER create a CANDIDATE experience');
    const pendingCnt = store2.db.prepare(`SELECT COUNT(*) AS cnt FROM pending_distill WHERE conversation_id = ?`).get(convId).cnt;
    assert.equal(pendingCnt, 0, 'Routine ++ without style praise or breakthrough should not queue redundant distill');
    store2.close();
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('v0.4.3: Cross-domain PREFERENCE Taste DNA, semantic evolution on overlap, and cold-bench auto-pruning', () => {
  assert.equal(detectPreferencePraise('++这种极简克制的配色风格我很喜欢'), true);
  assert.equal(detectPreferencePraise('++没问题继续吧'), false);

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'iwdb-v043-evolve-'));
  try {
    // 1. Record a cross-domain PREFERENCE Taste DNA card
    const prefRes = dispatchTool(
      'iwdb_record',
      {
        kind: 'PREFERENCE',
        scope: 'global',
        domain: 'global',
        title: '界面视觉采用极简克制的哑光层次',
        when_condition: '设计任何桌面应用、Web 面板或图表界面时',
        rule: '优先采用低饱和哑光底色、细微边框和克制的语义点缀，避免高饱和大面积荧光渐变与杂乱装饰',
        verify: '主视觉聚焦数据与操作层级，留白充足无刺眼色块',
      },
      tmpDir,
    );
    assert.equal(prefRes.ok, true);
    assert.equal(prefRes.domain, 'global');

    // Verify PREFERENCE is injected across coding AND product tasks via dedicated global_pref slot
    const store = new IwdbStore(tmpDir);
    const slateCoding = retrieveExperienceSlate(store.db, {
      domain: 'coding',
      subTags: ['backend'],
      queryText: '重构后端 API 路由与数据库事务',
      mode: 'base',
      config: store.config,
    });
    assert.ok(
      slateCoding.selected.some((x) => x.id === prefRes.id && x.telegraph.includes('◆PREF')),
      'Global PREFERENCE Taste DNA should inject across domains with ◆PREF badge',
    );
    store.close();

    // 2. Semantic evolution: recording an overlapping rule evolves existing rule instead of duplicating
    const r1 = dispatchTool(
      'iwdb_record',
      {
        kind: 'DO',
        domain: 'creative',
        tags: ['ui-design'],
        title: '桌面端菜单栏图标与主图标视觉同源',
        when_condition: '设计 macOS 菜单栏应用图标体系时',
        rule: '菜单栏状态图标必须采用与主应用图标同源的极简单色剪影，避免使用无辨识度的圆点占位',
        verify: '在亮暗色系统菜单栏下均清晰可辨',
      },
      tmpDir,
    );
    assert.equal(r1.ok, true);
    assert.equal(r1.mode, 'created');

    const r2 = dispatchTool(
      'iwdb_record',
      {
        kind: 'DO',
        domain: 'creative',
        tags: ['ui-design', 'icon'],
        when_condition: '设计 macOS 菜单栏应用与主图标视觉体系时',
        rule: '菜单栏状态图标必须采用与主应用图标同源的极简单色剪影，避免使用无辨识度的圆点占位，并在亮暗模式下保持高对比度',
        verify: '同时验证亮色与暗色菜单栏清晰度',
      },
      tmpDir,
    );
    assert.equal(r2.ok, true);
    assert.equal(r2.id, r1.id, 'Overlapping rule should evolve existing experience instead of duplicating');
    assert.equal(r2.mode, 'evolved_existing');

    // 3. Cold-bench auto-pruning: 0-exposure CANDIDATE after >=12 subsequent same-domain T3 episodes is archived
    const store2 = new IwdbStore(tmpDir);
    // Backdate r1 slightly and insert 12 subsequent creative episodes
    store2.db.prepare(`UPDATE experiences SET created_at = '2026-01-01T00:00:00.000Z', exposures = 0 WHERE id = ?`).run(r1.id);
    for (let i = 0; i < 12; i++) {
      store2.insertEpisode({
        conversation_id: `conv-cold-${i}`,
        turn_index: 1,
        domain: 'creative',
        user_prompt: `Creative task ${i}`,
        created_at: `2026-02-${String(i + 1).padStart(2, '0')}T00:00:00.000Z`,
        q_provisional: 0.8,
      });
    }
    const archived = runLibraryHygiene(store2.db, { domain: 'creative', config: store2.config });
    assert.ok(archived.some((a) => a.id === r1.id && a.reason === 'cold_bench_zero_exposure'));
    const rowAfter = store2.db.prepare(`SELECT state, rationale FROM experiences WHERE id = ?`).get(r1.id);
    assert.equal(rowAfter.state, 'ARCHIVED');
    assert.ok(rowAfter.rationale.includes('冷板凳'));
    store2.close();
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('v0.4.3: Short confirmation ("一次到位") starts T1 and live-escalates T1 -> T2 -> T3 with 0-Token banners', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'iwdb-v043-t1up-'));
  const transcriptPath = path.join(tmpDir, 'transcript.jsonl');
  try {
    const convId = 'conv-t1-ladder';
    // Step 0: user sends short 4-char confirmation "一次到位" -> starts T1
    const pre0 = handlePreInvocation(
      { conversationId: convId, invocationNum: 0, lastUserInput: '一次到位', cwd: tmpDir, transcriptPath },
      tmpDir,
    );
    const md0 = pre0.injectSteps?.[0]?.systemMessage?.metadata?.user_markdown || '';
    assert.ok(md0.includes('T1 休眠'), `Expected initial T1, got: ${md0}`);

    // Step 1: AI starts writing 1 file -> live escalates T1 -> T2 (0-Token!)
    const t1Lines = [
      JSON.stringify({ type: 'USER_INPUT', content: '一次到位', created_at: '2026-12-28T02:00:00.000Z', step_index: 1 }),
      JSON.stringify({ type: 'PLANNER_RESPONSE', tool_calls: [{ name: 'edit_file', args: { Path: '/tmp/a.mjs' } }], created_at: '2026-12-28T02:00:02.000Z', step_index: 2 }),
      JSON.stringify({ source: 'TOOL', content: 'ok', status: 'OK', step_index: 3 }),
    ];
    fs.writeFileSync(transcriptPath, t1Lines.join('\n') + '\n', 'utf8');

    const pre1 = handlePreInvocation(
      { conversationId: convId, invocationNum: 1, lastUserInput: '一次到位', cwd: tmpDir, transcriptPath },
      tmpDir,
    );
    const step1 = pre1.injectSteps?.[0]?.systemMessage;
    assert.equal(step1?.systemMessage, '', 'T1 -> T2 banner must be 0-Token');
    assert.ok(step1?.metadata?.user_markdown?.includes('T1 → T2 已自动升级'), `Expected T1->T2 banner, got: ${step1?.metadata?.user_markdown}`);

    // Step 2: AI edits 2 more files -> seamlessly escalates T2 -> T3 (0-Token!)
    const t2Lines = [
      JSON.stringify({ type: 'PLANNER_RESPONSE', tool_calls: [{ name: 'edit_file', args: { Path: '/tmp/b.mjs' } }, { name: 'edit_file', args: { Path: '/tmp/c.mjs' } }], created_at: '2026-12-28T02:00:05.000Z', step_index: 4 }),
      JSON.stringify({ source: 'TOOL', content: 'ok', status: 'OK', step_index: 5 }),
      JSON.stringify({ source: 'TOOL', content: 'ok', status: 'OK', step_index: 6 }),
    ];
    fs.appendFileSync(transcriptPath, t2Lines.join('\n') + '\n', 'utf8');

    const pre2 = handlePreInvocation(
      { conversationId: convId, invocationNum: 2, lastUserInput: '一次到位', cwd: tmpDir, transcriptPath },
      tmpDir,
    );
    const step2 = pre2.injectSteps?.[0]?.systemMessage;
    assert.equal(step2?.systemMessage, '', 'T2 -> T3 banner must be 0-Token');
    assert.ok(step2?.metadata?.user_markdown?.includes('T2 → T3 已自动升级'), `Expected T2->T3 banner, got: ${step2?.metadata?.user_markdown}`);

    // Stop confirms T3 episode is recorded cleanly
    handleStop({ conversationId: convId, lastUserInput: '一次到位', transcriptPath, terminationReason: 'NO_TOOL_CALL' }, tmpDir);
    const store = new IwdbStore(tmpDir);
    const eps = store.db.prepare(`SELECT * FROM episodes WHERE conversation_id = ?`).all(convId);
    assert.equal(eps.length, 1, 'Escalated T1->T2->T3 turn must record 1 scored T3 episode');
    store.close();
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('v0.4.3: Cross-conversation Silent Accept auto-settlement + /iwdb-retro batch settle_episodes + 没有问题 recognition', () => {
  // 1. "效果没有问题" must be recognized as implicit_accept
  const sig = analyzeImplicitFeedback('效果没有问题，继续下一个任务');
  assert.equal(sig?.source, 'implicit_accept');
  assert.equal(sig?.polarity, 1);

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'iwdb-v043-silent-'));
  try {
    const store = new IwdbStore(tmpDir);
    const oldTs = new Date(Date.now() - 45 * 60000).toISOString();
    const freshTs = new Date().toISOString();

    const beforeSeed = store.db.prepare(`SELECT alpha, exposures, independent_sessions FROM experiences WHERE id = 'SEED-C01'`).get();

    // Episode A: finished 45 min ago in conv-old without user typing ++
    const epOld = store.insertEpisode({
      conversation_id: 'conv-old',
      turn_index: 1,
      domain: 'coding',
      user_prompt: 'Build backend service',
      created_at: oldTs,
      tool_count: 18,
      write_tool_count: 6,
      error_count: 0,
      q_provisional: 0.90,
      injected_ids: ['SEED-C01'],
    });

    // Episode B: just finished in conv-fresh (should NOT be auto-settled yet, stays ready for /iwdb-retro!)
    const epFresh = store.insertEpisode({
      conversation_id: 'conv-fresh',
      turn_index: 1,
      domain: 'coding',
      user_prompt: 'Refactor auth flow',
      created_at: freshTs,
      tool_count: 14,
      write_tool_count: 5,
      error_count: 0,
      q_provisional: 0.88,
      injected_ids: ['SEED-C02'],
    });

    const autoRes = settleStaleSilentEpisodes(store, { activeConversationId: 'conv-fresh' });
    assert.equal(autoRes.settledCount, 1);
    assert.deepEqual(autoRes.settledIds, [epOld.id]);

    const afterSeed = store.db.prepare(`SELECT alpha, exposures, independent_sessions FROM experiences WHERE id = 'SEED-C01'`).get();
    assert.equal(afterSeed.exposures, beforeSeed.exposures + 1, 'Silent accept must credit Bandit exposures');
    assert.ok(afterSeed.alpha > beforeSeed.alpha, 'Silent accept must gently reinforce winning rule alpha');
    assert.equal(afterSeed.independent_sessions, beforeSeed.independent_sessions + 1);
    store.close();

    // 2. /iwdb-retro list_pending surfaces remaining unfinalized episode, and settle_episodes rates it!
    const pendRes = dispatchTool('iwdb_manage', { action: 'list_pending' }, tmpDir);
    assert.equal(pendRes.ok, true);
    assert.equal(pendRes.unfinalizedCount, 1);
    assert.equal(pendRes.unfinalizedEpisodes[0].id, epFresh.id);

    const retroRes = dispatchTool(
      'iwdb_manage',
      {
        action: 'settle_episodes',
        ratings: [{ episodeId: epFresh.id, score: 92, note: '复盘确认一次交付很顺手' }],
      },
      tmpDir,
    );
    assert.equal(retroRes.ok, true);
    assert.equal(retroRes.settledCount, 1);
    assert.equal(retroRes.settled[0].source, 'retro_score');
    assert.equal(retroRes.settled[0].isRework, false);

    const pendAfter = dispatchTool('iwdb_manage', { action: 'list_pending' }, tmpDir);
    assert.equal(pendAfter.unfinalizedCount, 0);

    // 3. Silently-settled epOld (c_user=0.32, NOT yet in AHP) must appear in weaklyRatedEpisodes
    // for its conversationId, and upgrading it via /iwdb-retro settle_episodes must:
    // - supersede implicit_silent_accept -> retro_++
    // - increment AHP weight_profiles.sample_count by +1
    // - NOT double-count SEED-C01 exposures!
    const pendOldConv = dispatchTool('iwdb_manage', { action: 'list_pending', conversationId: 'conv-old' }, tmpDir);
    assert.equal(pendOldConv.weaklyRatedCount, 1);
    assert.equal(pendOldConv.weaklyRatedEpisodes[0].id, epOld.id);
    assert.equal(pendOldConv.weaklyRatedEpisodes[0].currentFeedbackSource, 'implicit_silent_accept');

    const storeBeforeUp = new IwdbStore(tmpDir);
    const wpBeforeUp = storeBeforeUp.getWeightProfile('coding');
    const expBeforeUp = storeBeforeUp.db.prepare(`SELECT exposures, alpha FROM experiences WHERE id = 'SEED-C01'`).get();
    storeBeforeUp.close();

    const upRes = dispatchTool(
      'iwdb_manage',
      {
        action: 'settle_episodes',
        ratings: [{ episodeId: epOld.id, rating: '++', note: '复盘补评：非常满意，纳入 AHP' }],
      },
      tmpDir,
    );
    assert.equal(upRes.ok, true);
    assert.equal(upRes.upgradedForAhpCount, 1);
    assert.equal(upRes.settled[0].upgradedFromWeak, true);
    assert.equal(upRes.settled[0].source, 'retro_++');
    assert.equal(upRes.settled[0].ahpSampleCount, wpBeforeUp.sample_count + 1);

    const storeAfterUp = new IwdbStore(tmpDir);
    const wpAfterUp = storeAfterUp.getWeightProfile('coding');
    const expAfterUp = storeAfterUp.db.prepare(`SELECT exposures, alpha FROM experiences WHERE id = 'SEED-C01'`).get();
    const activeFbs = storeAfterUp.db.prepare(`SELECT source FROM feedback_events WHERE episode_id = ? AND undone = 0`).all(epOld.id);
    assert.equal(wpAfterUp.sample_count, wpBeforeUp.sample_count + 1, 'Upgraded silent episode must count into AHP sample_count');
    assert.equal(expAfterUp.exposures, expBeforeUp.exposures, 'Upgrading silent rating must NOT double-count Bandit exposures');
    assert.ok(expAfterUp.alpha > expBeforeUp.alpha, 'Upgrading silent -> ++ must increase alpha incrementally');
    assert.deepEqual(activeFbs.map((r) => r.source), ['retro_++']);
    storeAfterUp.close();

    const pendOldConvAfter = dispatchTool('iwdb_manage', { action: 'list_pending', conversationId: 'conv-old' }, tmpDir);
    assert.equal(pendOldConvAfter.weaklyRatedCount, 0, 'Once upgraded to AHP, episode no longer appears in weaklyRatedEpisodes');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Anti-collective-punishment: clipped credit-split lift + dual-gate quarantine protects healthy co-injected rules', async () => {
  const { updateBanditAfterEpisode, computeAttributedLift, shouldQuarantineExperience } = await import('../src/math/bandit.mjs');
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'iwdb-v043-anti-cp-'));
  try {
    const store = new IwdbStore(tmpDir);
    const injected = ['SEED-C01', 'SEED-C02', 'SEED-V03', 'SEED-G01', 'SEED-G02', 'SEED-P01'];
    // Give all 6 rules healthy ~58% win rate and slight prior negative lift (-0.05 avg over 8 turns)
    for (const id of injected) {
      store.db
        .prepare(`UPDATE experiences SET alpha = 3.8, beta = 2.6, exposures = 8, independent_sessions = 4, lift_sum = -0.40, lift_count = 8 WHERE id = ?`)
        .run(id);
    }

    // One catastrophic -- turn (Q=0.20 vs baseline=0.72 -> raw advantage = -0.52)
    const ep = store.insertEpisode({
      conversation_id: 'conv-catastrophic',
      turn_index: 1,
      domain: 'coding',
      sub_tags: ['frontend'],
      injected_ids: injected,
      q_final: 0.20,
      s_user: 0.05,
      c_user: 1.0,
    });
    const res = updateBanditAfterEpisode(store.db, {
      episode: ep,
      qFinal: 0.20,
      confidence: 0.9,
      baselineQ: 0.72,
      isExplicit: true,
      isRework: true,
      config: store.config,
    });

    assert.equal(res.quarantines.length, 0, 'Healthy co-injected rules must NOT be mass-quarantined by a single -- turn');
    for (const id of injected) {
      const row = store.db.prepare(`SELECT state, lift_sum, lift_count FROM experiences WHERE id = ?`).get(id);
      assert.equal(row.state, 'ACTIVE', `${id} should remain ACTIVE`);
      const singleDelta = row.lift_sum - -0.40;
      assert.ok(singleDelta > -0.15, `Attributed lift delta (${singleDelta.toFixed(3)}) must be clipped & split, not raw -0.52`);
    }

    // Verify helper behavior: clipped + split lift & strict dual-gate quarantine
    assert.ok(Math.abs(computeAttributedLift(-0.55, 1.0, 7, store.config)) < 0.10);
    assert.equal(
      shouldQuarantineExperience(
        { origin: 'distilled', kind: 'DO', pinned: 0 },
        { exposures: 9, sessions: 4, meanLift: -0.12, meanWin: 0.56 },
        store.config,
      ),
      false,
      'Rule with 56% win rate must NOT be quarantined despite negative lift',
    );
    assert.equal(
      shouldQuarantineExperience(
        { origin: 'distilled', kind: 'AVOID', pinned: 0 },
        { exposures: 9, sessions: 4, meanLift: -0.14, meanWin: 0.32 },
        store.config,
      ),
      true,
      'Genuinely harmful rule (low win rate + negative lift + enough exposures/sessions) MUST be quarantined',
    );
    store.close();
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
