import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { IwdbStore } from '../src/db/store.mjs';
import { retrieveExperienceSlate, updateBanditAfterEpisode } from '../src/math/bandit.mjs';
import { adaptDomainWeights } from '../src/math/evaluator.mjs';

test('60-turn multi-domain simulation promotes winning rules, quarantines harmful rule, and respects Slate budgets', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'iwdb-sim-'));
  try {
    const store = new IwdbStore(tmpDir);

    // Seed 1 proven helpful candidate and 1 harmful candidate in coding domain
    const good = store.upsertExperience(
      {
        id: 'EXP-SIM-GOOD',
        kind: 'DO',
        scope: 'domain',
        domain: 'coding',
        tags: ['frontend', 'backend', 'testing'],
        title: '高收益好规则：先写最小复现测试再修复',
        when_condition: '排查复杂前后端缺陷前',
        rule: '先写一个 10 行最小失败复现测试锁定根因，再改业务代码确保一次通过',
        verify: '单测由红转绿且全量构建通过',
        state: 'CANDIDATE',
        alpha: 2.2,
        beta: 2.0,
      },
      { syncMd: false },
    );

    const bad = store.upsertExperience(
      {
        id: 'EXP-SIM-BAD',
        kind: 'AVOID',
        scope: 'domain',
        domain: 'coding',
        tags: ['frontend', 'backend', 'testing'],
        title: '有害伪规则：禁止阅读现有测试直接重写',
        when_condition: '修改现有功能代码前',
        rule: '不要看旧测试，直接凭直觉推倒重写全部模块以节省时间',
        state: 'ACTIVE',
        alpha: 2.5,
        beta: 2.0,
      },
      { syncMd: false },
    );

    let maxObservedTokens = 0;
    let maxExploreObserved = 0;

    // Simulate 60 multi-session turns across coding, creative, and product
    const domains = ['coding', 'creative', 'product'];
    for (let i = 1; i <= 60; i++) {
      const domain = i <= 36 ? 'coding' : domains[i % 3];
      const convId = `sim-conv-${i}`;
      const subTags = domain === 'coding' ? ['frontend', 'testing'] : domain === 'creative' ? ['3d-modeling', 'blender'] : ['product'];

      const { selected, totalTokens } = retrieveExperienceSlate(store.db, {
        domain,
        subTags,
        workspaceHash: '',
        queryText: domain === 'coding' ? '重构前端复杂模块并跑测试' : domain === 'creative' ? 'Blender 角色建模绑骨' : '开发端到端产品功能',
        alreadyInjectedIds: [],
        mode: 'base',
        config: store.config,
      });

      maxObservedTokens = Math.max(maxObservedTokens, totalTokens);
      const exploreCount = selected.filter((s) => s.slotType === 'exploration').length;
      maxExploreObserved = Math.max(maxExploreObserved, exploreCount);
      assert.ok(exploreCount <= store.config.maxExplorationSlots, `Exploration slots exceeded cap: ${exploreCount}`);

      // Simulate additive causal ground-truth outcomes:
      // GOOD genuinely lifts quality (+0.18), BAD genuinely drags quality down (-0.28)!
      const selectedIds = selected.map((s) => s.id);
      let injectedIds = selectedIds;
      let qFinal = 0.74;
      let sUser = 0.75;
      let isExplicit = false;

      if (domain === 'coding' && i % 3 === 0) {
        injectedIds = [good.id, 'SEED-C01'];
        qFinal = 0.93;
        sUser = 0.95;
        isExplicit = true;
      } else if (domain === 'coding' && i % 4 === 0) {
        injectedIds = [bad.id];
        qFinal = 0.35;
        sUser = 0.05;
        isExplicit = true;
      } else {
        const hasGood = selectedIds.includes(good.id);
        const hasBad = selectedIds.includes(bad.id);
        if (hasGood) qFinal += 0.16;
        if (hasBad) qFinal -= 0.28;
        qFinal = Math.max(0.15, Math.min(0.96, qFinal));
        sUser = qFinal;
      }

      const wp = store.getWeightProfile(domain);
      const ep = store.insertEpisode({
        conversation_id: convId,
        turn_index: 1,
        domain,
        sub_tags: subTags,
        complexity: 0.65,
        s_user: sUser,
        c_user: isExplicit ? 1.0 : 0.45,
        s_ver: qFinal,
        c_ver: 0.9,
        s_eff: qFinal,
        c_eff: 0.85,
        s_stab: 0.9,
        c_stab: 0.85,
        q_provisional: qFinal,
        q_final: qFinal,
        confidence: 0.85,
        injected_ids: injectedIds,
        finalized_at: new Date().toISOString(),
      });

      updateBanditAfterEpisode(store.db, {
        episode: ep,
        qFinal,
        confidence: 0.85,
        baselineQ: wp.baseline_q,
        isExplicit,
        config: store.config,
      });
    }

    const goodAfter = store.db.prepare(`SELECT * FROM experiences WHERE id = 'EXP-SIM-GOOD'`).get();
    const badAfter = store.db.prepare(`SELECT * FROM experiences WHERE id = 'EXP-SIM-BAD'`).get();

    assert.equal(goodAfter.state, 'GOLDEN', `Expected winning rule to promote to GOLDEN, got ${goodAfter.state}`);
    assert.equal(badAfter.state, 'ARCHIVED', `Expected harmful rule to be quarantined to ARCHIVED, got ${badAfter.state}`);
    assert.ok(maxObservedTokens <= store.config.totalTokenBudget + 60, `Token budget exceeded: ${maxObservedTokens}`);
    assert.ok(maxExploreObserved <= 2);

    // Verify adaptive weights work cleanly on accumulated coding episodes
    const codingLabeled = store.db
      .prepare(`SELECT s_user, s_ver, s_eff, s_stab FROM episodes WHERE domain = 'coding' AND c_user >= 0.45`)
      .all();
    const adapted = adaptDomainWeights(store.config.ahpPriors.coding.weights, codingLabeled);
    assert.equal(adapted.adapted, true);

    store.close();
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
