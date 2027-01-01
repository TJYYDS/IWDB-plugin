import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  analyzeImplicitFeedback,
  evaluateCancelExemption,
  isTransientInstruction,
  parseExplicitPrefixFeedback,
  validateExperienceCandidate,
} from '../src/math/feedback.mjs';
import { handlePreInvocation } from '../src/hooks/pre-invocation.mjs';
import { IwdbStore } from '../src/db/store.mjs';
import { dispatchTool } from '../src/mcp/server.mjs';

test('Leading ++/-- parser has zero false positives on lists, diffs, single +/-, and mid-text symbols', () => {
  assert.equal(parseExplicitPrefixFeedback('++').polarity, 1);
  assert.equal(parseExplicitPrefixFeedback('--').polarity, -1);
  assert.equal(parseExplicitPrefixFeedback('  ++ 分模块拆得非常干净').note, '分模块拆得非常干净');
  assert.equal(parseExplicitPrefixFeedback('-- 剪辑转场太花了，纪录片只用硬切').polarity, -1);

  // Must NOT trigger on any of these!
  assert.equal(parseExplicitPrefixFeedback('- 第一项\n- 第二项'), null);
  assert.equal(parseExplicitPrefixFeedback('+1 很棒'), null);
  assert.equal(parseExplicitPrefixFeedback('--- a/file.js\n+++ b/file.js'), null);
  assert.equal(parseExplicitPrefixFeedback('把 i++ 改成 i += 2'), null);
  assert.equal(parseExplicitPrefixFeedback('刚才写得不错 ++'), null);
  assert.equal(parseExplicitPrefixFeedback('--verbose build'), null);
});

test('3-Layer Cancel Exemption voids typo/early cancels and only flags real AI-fault cancels', () => {
  // Layer 1: early cancel < 12s
  assert.equal(
    evaluateCancelExemption({ episode: { duration_sec: 5, write_tool_count: 2, user_prompt: '帮我写前端页面' }, nextUserPrompt: '错了' }).status,
    'VOIDED',
  );
  // Layer 1: 0 write tools
  assert.equal(
    evaluateCancelExemption({ episode: { duration_sec: 25, write_tool_count: 0, user_prompt: '帮我查一下代码' }, nextUserPrompt: '换个方向' }).status,
    'VOIDED',
  );
  // Layer 2: similar prompt re-edit (typo fix)
  assert.equal(
    evaluateCancelExemption({
      episode: { duration_sec: 25, write_tool_count: 3, user_prompt: '帮我用 React 和 Tailwind 写一个暗色仪表盘页面' },
      nextUserPrompt: '帮我用 React 和 Tailwind 写一个暗色仪表盘页面，加上导出按钮',
    }).status,
    'VOIDED',
  );
  // Layer 3: confirmed AI off-rails cancel
  assert.equal(
    evaluateCancelExemption({
      episode: { duration_sec: 40, write_tool_count: 4, error_count: 2, user_prompt: '帮我修复登录按钮样式' },
      nextUserPrompt: '停下！别删我的后端路由文件，方向错了',
    }).status,
    'AI_FAULT',
  );
});

test('Concession-aware Chinese/English implicit feedback prioritizes post-concession clause', () => {
  const politeNeg = analyzeImplicitFeedback('整体还不错，不过这个配色太暗太挤了，重来改一下');
  assert.ok(politeNeg && politeNeg.polarity < 0, `Expected negative for 先扬后抑, got ${JSON.stringify(politeNeg)}`);
  assert.ok(politeNeg.confidence <= 0.50);

  const accept = analyzeImplicitFeedback('不错，接下来帮我把导出接口接上');
  assert.ok(accept && accept.polarity > 0);
});

test('Transient shortcut filter and anti-truism validator block garbage rules', () => {
  assert.equal(isTransientInstruction('这次先跳过单测，明天再补'), true);
  assert.equal(isTransientInstruction('接口先 mock 写死，先看页面'), true);
  assert.equal(validateExperienceCandidate({ when_condition: '写代码时', rule: '注意细节' }).valid, false);
  assert.equal(validateExperienceCandidate({ when_condition: '这次先跳过测试', rule: '这次先跳过测试直接发版' }).valid, false);
  assert.equal(
    validateExperienceCandidate({ when_condition: 'Blender 绑骨前', rule: '必须先执行 Apply Scale 确认三轴缩放均为 1.0 再绑定' }).valid,
    true,
  );
});

test('Explicit -- settles Bandit + queues trajectory-grounded distill (zero raw explicit_draft) and /iwdb-undo cleanly reverses everything', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'iwdb-undo-'));
  try {
    const store = new IwdbStore(tmpDir);
    const convId = 'conv-undo-1';
    store.getOrCreateSession(convId, '/tmp/demo');
    store.updateSession(convId, { isBigTask: true, domain: 'creative', injectedIds: ['SEED-V02'], baseInjected: true });
    store.insertEpisode({
      conversation_id: convId,
      turn_index: 1,
      domain: 'creative',
      sub_tags: ['video-editing'],
      user_prompt: '帮我剪辑一段纪录片预告片',
      tool_count: 6,
      write_tool_count: 4,
      complexity: 0.65,
      injected_ids: ['SEED-V02'],
    });
    const beforeSeed = store.db.prepare(`SELECT alpha, beta, exposures FROM experiences WHERE id = 'SEED-V02'`).get();
    store.close();

    // Next turn: user sends explicit -- with reason
    const preRes = handlePreInvocation(
      {
        conversationId: convId,
        invocationNum: 0,
        lastUserInput: '-- 纪录片风格不要使用炫酷转场，只用硬切和轻淡入淡出',
        cwd: '/tmp/demo',
      },
      tmpDir,
    );
    assert.ok(preRes.injectSteps && preRes.injectSteps.length > 0);

    const store2 = new IwdbStore(tmpDir);
    const afterSeed = store2.db.prepare(`SELECT alpha, beta, exposures FROM experiences WHERE id = 'SEED-V02'`).get();
    assert.equal(afterSeed.exposures, beforeSeed.exposures + 1);
    assert.ok(afterSeed.beta > beforeSeed.beta);
    // v0.4.3: hooks NEVER verbatim-copy raw chat into experiences (explicit_draft permanently removed)
    const draft = store2.db.prepare(`SELECT * FROM experiences WHERE origin = 'explicit_draft'`).get();
    assert.equal(draft, undefined, 'Hooks must never create raw explicit_draft experiences');
    const pending = store2.db.prepare(`SELECT * FROM pending_distill WHERE conversation_id = ?`).get(convId);
    assert.ok(pending, 'Expected trajectory-grounded pending_distill item to be queued on --');
    assert.equal(pending.kind_hint, 'AVOID');
    assert.ok(pending.evidence_summary.includes('工具6次'), 'Expected factual trajectory telemetry in evidence_summary');
    store2.close();

    // Now invoke iwdb_undo and verify exact full rollback!
    const undoRes = dispatchTool('iwdb_undo', {}, tmpDir);
    assert.equal(undoRes.undone, true);

    const store3 = new IwdbStore(tmpDir);
    const restoredSeed = store3.db.prepare(`SELECT alpha, beta, exposures FROM experiences WHERE id = 'SEED-V02'`).get();
    assert.equal(restoredSeed.exposures, beforeSeed.exposures);
    assert.equal(restoredSeed.beta, beforeSeed.beta);
    const pendingAfter = store3.db.prepare(`SELECT * FROM pending_distill WHERE id = ?`).get(pending.id);
    assert.equal(pendingAfter, undefined);
    store3.close();
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
