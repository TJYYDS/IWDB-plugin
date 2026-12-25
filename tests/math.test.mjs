import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_CONFIG } from '../src/config.mjs';
import {
  adaptDomainWeights,
  computeAhpWeights,
  computeComplexity,
  computeWeightedGeometricScore,
} from '../src/math/evaluator.mjs';

test('AHP matrices for all 3 domains pass CR < 0.01 and match verified priors', () => {
  for (const [domain, spec] of Object.entries(DEFAULT_CONFIG.ahpPriors)) {
    const solved = computeAhpWeights(spec.matrix);
    assert.ok(solved.cr < 0.01, `${domain} CR too high: ${solved.cr}`);
    const outcomeSum = solved.weights.user + solved.weights.ver;
    assert.ok(outcomeSum >= 0.70 && outcomeSum <= 0.80, `${domain} outcome sum out of PROGRS band: ${outcomeSum}`);
    assert.ok(Math.abs(solved.weights.user - spec.weights.user) < 0.002);
    assert.ok(Math.abs(solved.weights.ver - spec.weights.ver) < 0.002);
  }
});

test('M1 weighted geometric mean strongly penalizes wrong-direction -- despite 0 errors', () => {
  const wCoding = DEFAULT_CONFIG.ahpPriors.coding.weights;
  const wCreative = DEFAULT_CONFIG.ahpPriors.creative.weights;

  const wrongCoding = computeWeightedGeometricScore(
    { user: 0.05, ver: 0.90, eff: 0.95, stab: 0.95 },
    { user: 1.0, ver: 0.90, eff: 0.85, stab: 0.85 },
    wCoding,
  );
  const wrongCreative = computeWeightedGeometricScore(
    { user: 0.05, ver: 0.90, eff: 0.95, stab: 0.95 },
    { user: 1.0, ver: 0.80, eff: 0.85, stab: 0.85 },
    wCreative,
  );
  const perfect = computeWeightedGeometricScore(
    { user: 0.95, ver: 0.95, eff: 0.92, stab: 0.95 },
    { user: 1.0, ver: 0.95, eff: 0.85, stab: 0.85 },
    wCoding,
  );

  assert.ok(wrongCoding.score < 0.35, `Expected < 0.35 for coding --, got ${wrongCoding.score}`);
  assert.ok(wrongCreative.score < 0.28, `Expected < 0.28 for creative --, got ${wrongCreative.score}`);
  assert.ok(perfect.score > 0.92, `Expected > 0.92 for perfect ++, got ${perfect.score}`);
});

test('Confidence-weighted renormalization handles missing user feedback cleanly', () => {
  const w = DEFAULT_CONFIG.ahpPriors.coding.weights;
  const res = computeWeightedGeometricScore(
    { user: 0.65, ver: 0.92, eff: 0.90, stab: 0.92 },
    { user: 0.15, ver: 0.95, eff: 0.85, stab: 0.85 },
    w,
  );
  // Missing user feedback should not drag a great objective run down to 0.70, yet overall confidence is lower
  assert.ok(res.score > 0.86, `Expected > 0.86 with renormalized confidence, got ${res.score}`);
  assert.ok(res.confidence < 0.70, `Expected reduced overall confidence, got ${res.confidence}`);
  assert.ok(res.effectiveWeights.user < 0.12, `Low-confidence user weight should shrink: ${res.effectiveWeights.user}`);
});

test('Concave complexity saturation increases smoothly and stays bounded in [0, 1]', () => {
  const cSmall = computeComplexity({ prodToolCount: 1, assetCount: 0, invCount: 1, errorCount: 0, creativeToolCount: 0 });
  const cMid = computeComplexity({ prodToolCount: 5, assetCount: 2, invCount: 3, errorCount: 0, creativeToolCount: 0 });
  const cHuge = computeComplexity({ prodToolCount: 100, assetCount: 50, invCount: 40, errorCount: 10, creativeToolCount: 5 });
  assert.ok(cSmall < 0.20);
  assert.ok(cMid > cSmall && cMid > 0.35);
  assert.ok(cHuge <= 1.0 && cHuge > 0.95);
});

test('Bayesian shrinkage weight adaptation activates only at >=20 samples and enforces outcome dominance', () => {
  const ahp = DEFAULT_CONFIG.ahpPriors.product.weights;
  const smallSet = Array.from({ length: 12 }, (_, i) => ({
    s_user: i % 2 === 0 ? 0.95 : 0.05,
    s_ver: i % 2 === 0 ? 0.9 : 0.3,
    s_eff: 0.7,
    s_stab: 0.8,
  }));
  const notYet = adaptDomainWeights(ahp, smallSet);
  assert.equal(notYet.adapted, false);

  const bigSet = Array.from({ length: 25 }, (_, i) => ({
    s_user: i % 2 === 0 ? 0.95 : 0.05,
    s_ver: i % 2 === 0 ? 0.95 : 0.20,
    s_eff: i % 2 === 0 ? 0.85 : 0.50,
    s_stab: 0.80,
  }));
  const adapted = adaptDomainWeights(ahp, bigSet);
  assert.equal(adapted.adapted, true);
  assert.ok(adapted.lambda > 0.5 && adapted.lambda < 0.6);
  const sum = adapted.weights.user + adapted.weights.ver + adapted.weights.eff + adapted.weights.stab;
  assert.ok(Math.abs(sum - 1.0) < 0.005);
  assert.ok(adapted.weights.user + adapted.weights.ver >= 0.68);
});
