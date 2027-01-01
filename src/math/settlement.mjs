import { adaptDomainWeights, blendDomainWeights, clamp, computeWeightedGeometricScore, sigmoid } from './evaluator.mjs';
import { isReworkEpisode } from './analytics.mjs';
import {
  computeAttributedLift,
  computeTagMatchWeight,
  runLibraryHygiene,
  shouldQuarantineExperience,
  updateBanditAfterEpisode,
  wilsonLowerBound,
} from './bandit.mjs';

function getEffectiveWeights(store, primaryDomain, secondaryDomains = []) {
  const wp = store.getWeightProfile(primaryDomain);
  const primaryW = { user: wp.w_user, ver: wp.w_ver, eff: wp.w_eff, stab: wp.w_stab };
  const secList = (secondaryDomains || [])
    .filter((d) => d && d !== primaryDomain)
    .map((d) => store.getWeightProfile(d))
    .filter(Boolean)
    .map((w) => ({ user: w.w_user, ver: w.w_ver, eff: w.w_eff, stab: w.w_stab }));
  return { wp, baseWeights: blendDomainWeights(primaryW, secList) };
}

// Settles a single unfinalized episode with a feedback signal (silent accept, retro rating, or explicit ++/--),
// updating q_final, Bandit posteriors, domain EWMA baseline, adaptive weights, and library hygiene.
export function settleSingleEpisode(
  store,
  ep,
  {
    source = 'implicit_silent_accept',
    score = 0.80,
    confidence = 0.32,
    polarity = 0.5,
    rawText = '',
    isExplicit = false,
    syncMd = false,
  } = {},
) {
  if (!ep || ep.finalized_at) return null;

  const secondaryDomains = JSON.parse(ep.secondary_domains_json || '[]');
  const { wp, baseWeights } = getEffectiveWeights(store, ep.domain, secondaryDomains);

  const s = { user: score, ver: ep.s_ver, eff: ep.s_eff, stab: ep.s_stab };
  const c = { user: confidence, ver: ep.c_ver, eff: ep.c_eff, stab: ep.c_stab };
  const scored = computeWeightedGeometricScore(s, c, baseWeights);

  const epReworked = isReworkEpisode(ep, { source, polarity });

  const banditRes = updateBanditAfterEpisode(store.db, {
    episode: ep,
    qFinal: scored.score,
    confidence: scored.confidence,
    baselineQ: wp.baseline_q,
    isExplicit,
    isRework: epReworked,
    config: store.config,
  });

  runLibraryHygiene(store.db, { domain: ep.domain, config: store.config });

  const advantage = scored.score - wp.baseline_q;
  store.finalizeEpisode(ep.id, {
    s_user: s.user,
    c_user: c.user,
    q_final: scored.score,
    confidence: scored.confidence,
    advantage,
  });

  const nextBaseline = (1 - store.config.ewmaAlpha) * wp.baseline_q + store.config.ewmaAlpha * scored.score;
  const nextSampleCount = isExplicit || confidence >= 0.45 ? wp.sample_count + 1 : wp.sample_count;
  const wpPatch = { baseline_q: Number(nextBaseline.toFixed(4)), sample_count: nextSampleCount };

  if (nextSampleCount >= store.config.weightAdaptationMinSamples) {
    const labeled = store.db
      .prepare(`SELECT s_user, s_ver, s_eff, s_stab FROM episodes WHERE domain = ? AND finalized_at IS NOT NULL AND c_user >= 0.45 ORDER BY finalized_at DESC LIMIT 100`)
      .all(ep.domain);
    const ahp = store.config.ahpPriors[ep.domain]?.weights || baseWeights;
    const adapted = adaptDomainWeights(ahp, labeled, {
      minSamples: store.config.weightAdaptationMinSamples,
      shrinkageN0: store.config.weightShrinkageN0,
    });
    if (adapted.adapted) {
      wpPatch.w_user = adapted.weights.user;
      wpPatch.w_ver = adapted.weights.ver;
      wpPatch.w_eff = adapted.weights.eff;
      wpPatch.w_stab = adapted.weights.stab;
    }
  }
  store.updateWeightProfile(ep.domain, wpPatch);

  const fbId = store.recordFeedbackEvent({
    episode_id: ep.id,
    conversation_id: ep.conversation_id,
    source,
    polarity,
    confidence,
    raw_text: String(rawText || '').slice(0, 240),
    experience_ids: banditRes.updatedIds,
  });

  if (syncMd) store.syncToMarkdown();

  return {
    episodeId: ep.id,
    feedbackEventId: fbId,
    source,
    qFinal: scored.score,
    ahpSampleCount: nextSampleCount,
    upgradedFromWeak: false,
    isRework: epReworked,
    updatedIds: banditRes.updatedIds,
    promotions: banditRes.promotions,
    quarantines: banditRes.quarantines,
  };
}

// Upgrades an episode previously settled ONLY by weak/silent feedback (c_user < 0.45, e.g. implicit_silent_accept)
// with a real user /iwdb-retro rating: supersedes the weak feedback event, applies exact incremental Bandit delta
// WITHOUT double-counting exposures/sessions, and counts the episode into AHP Bayesian calibration (sample_count + 1)!
export function upgradeOrSettleEpisode(
  store,
  ep,
  {
    source = 'retro_++',
    score = 0.95,
    confidence = 0.95,
    polarity = 1,
    rawText = '',
    isExplicit = true,
    syncMd = false,
  } = {},
) {
  if (!ep) return null;
  if (!ep.finalized_at) {
    return settleSingleEpisode(store, ep, { source, score, confidence, polarity, rawText, isExplicit, syncMd });
  }

  const prevCUser = Number(ep.c_user || 0);
  // Only allow upgrading episodes that were settled by weak/silent signals (not yet counted in AHP calibration)
  if (prevCUser >= 0.45) {
    return {
      episodeId: ep.id,
      skipped: true,
      reason: 'already_explicitly_rated',
      qFinal: Number(ep.q_final ?? ep.q_provisional ?? 0),
    };
  }
  // Upgrading requires a real high-confidence rating (otherwise there is nothing to upgrade!)
  if (!isExplicit && confidence < 0.45) {
    return {
      episodeId: ep.id,
      skipped: true,
      reason: 'upgrade_requires_real_rating',
      qFinal: Number(ep.q_final ?? ep.q_provisional ?? 0),
    };
  }

  const prevFb = store.db
    .prepare(`SELECT id, source, polarity, confidence FROM feedback_events WHERE episode_id = ? AND undone = 0 ORDER BY created_at DESC, rowid DESC LIMIT 1`)
    .get(ep.id);
  const previousSource = prevFb?.source || 'implicit_silent_accept';

  const secondaryDomains = JSON.parse(ep.secondary_domains_json || '[]');
  const { wp, baseWeights } = getEffectiveWeights(store, ep.domain, secondaryDomains);

  const oldQ = Number(ep.q_final ?? ep.q_provisional ?? wp.baseline_q);
  const oldAdvantage = Number(ep.advantage ?? oldQ - wp.baseline_q);
  const oldConf = Number(ep.confidence ?? 0.35);

  const s = { user: score, ver: ep.s_ver, eff: ep.s_eff, stab: ep.s_stab };
  const c = { user: confidence, ver: ep.c_ver, eff: ep.c_eff, stab: ep.c_stab };
  const scored = computeWeightedGeometricScore(s, c, baseWeights);

  const epReworked = isReworkEpisode(ep, { source, polarity });
  const newAdvantage = scored.score - wp.baseline_q;

  // Apply exact incremental Bandit posterior & lift delta WITHOUT double-counting exposures or sessions!
  const injectedIds = JSON.parse(ep.injected_ids_json || '[]');
  const subTags = JSON.parse(ep.sub_tags_json || '[]');
  const kEff = Math.max(1, injectedIds.length);
  const now = new Date().toISOString();

  const oldReward = sigmoid(store.config.advantageKappa * oldAdvantage);
  let newReward = sigmoid(store.config.advantageKappa * newAdvantage);
  if (epReworked) newReward = Math.min(newReward, 0.28);

  const updatedIds = [];
  const promotions = [];
  const quarantines = [];

  for (const expId of injectedIds) {
    const exp = store.db.prepare(`SELECT * FROM experiences WHERE id = ?`).get(expId);
    if (!exp || exp.state === 'ARCHIVED') continue;

    const matchWeight = computeTagMatchWeight(exp, ep.domain, subTags, secondaryDomains);
    const oldStep = store.config.etaImplicit * clamp(oldConf, 0.15, 1.0) * (matchWeight / Math.sqrt(kEff));
    const newStep = (isExplicit ? store.config.etaExplicit : store.config.etaImplicit) * clamp(scored.confidence, 0.15, 1.0) * (matchWeight / Math.sqrt(kEff));
    const oldAttrLift = computeAttributedLift(oldAdvantage, matchWeight, kEff, store.config);
    const newAttrLift = computeAttributedLift(newAdvantage, matchWeight, kEff, store.config);

    const newAlpha = Math.max(0.5, exp.alpha - oldStep * oldReward + newStep * newReward);
    const newBeta = Math.max(0.5, exp.beta - oldStep * (1 - oldReward) + newStep * (1 - newReward));
    const newLiftSum = exp.lift_sum - oldAttrLift + newAttrLift;
    const effLiftCount = Math.max(1, exp.lift_count || 1);
    const meanLift = newLiftSum / effLiftCount;
    const meanWin = newAlpha / (newAlpha + newBeta);
    const wlb = wilsonLowerBound(newAlpha, newBeta, store.config.wilsonZ);

    let nextState = exp.state;
    if (!exp.pinned) {
      if (
        shouldQuarantineExperience(
          exp,
          { exposures: exp.exposures, sessions: exp.independent_sessions, meanLift, meanWin },
          store.config,
        )
      ) {
        nextState = 'ARCHIVED';
        quarantines.push({ id: exp.id, title: exp.title, meanLift: Number(meanLift.toFixed(3)), meanWin: Number(meanWin.toFixed(3)) });
      } else if (exp.state === 'CANDIDATE' && exp.independent_sessions >= store.config.activeMinSessions && meanWin >= store.config.activeMeanMin) {
        nextState = 'ACTIVE';
        promotions.push({ id: exp.id, title: exp.title, from: 'CANDIDATE', to: 'ACTIVE' });
      } else if (exp.state === 'ACTIVE' && exp.independent_sessions >= store.config.goldenMinSessions && wlb >= store.config.goldenWilsonMin) {
        nextState = 'GOLDEN';
        promotions.push({ id: exp.id, title: exp.title, from: 'ACTIVE', to: 'GOLDEN', wilson: Number(wlb.toFixed(3)) });
      }
    }

    store.db
      .prepare(`UPDATE experiences SET state = ?, alpha = ?, beta = ?, lift_sum = ?, updated_at = ? WHERE id = ?`)
      .run(nextState, Number(newAlpha.toFixed(4)), Number(newBeta.toFixed(4)), Number(newLiftSum.toFixed(4)), now, exp.id);
    updatedIds.push(exp.id);
  }

  runLibraryHygiene(store.db, { domain: ep.domain, config: store.config });

  // Supersede previous weak feedback_events rows so analytics & rework state reflect the upgraded rating
  store.db.prepare(`UPDATE feedback_events SET undone = 1 WHERE episode_id = ? AND undone = 0`).run(ep.id);

  store.finalizeEpisode(ep.id, {
    s_user: s.user,
    c_user: c.user,
    q_final: scored.score,
    confidence: scored.confidence,
    advantage: newAdvantage,
  });

  // Count into AHP calibration sample_count (+1) and adjust baseline_q by score delta
  const nextBaseline = clamp(wp.baseline_q + store.config.ewmaAlpha * (scored.score - oldQ), 0.1, 0.99);
  const nextSampleCount = wp.sample_count + 1;
  const wpPatch = { baseline_q: Number(nextBaseline.toFixed(4)), sample_count: nextSampleCount };

  if (nextSampleCount >= store.config.weightAdaptationMinSamples) {
    const labeled = store.db
      .prepare(`SELECT s_user, s_ver, s_eff, s_stab FROM episodes WHERE domain = ? AND finalized_at IS NOT NULL AND c_user >= 0.45 ORDER BY finalized_at DESC LIMIT 100`)
      .all(ep.domain);
    const ahp = store.config.ahpPriors[ep.domain]?.weights || baseWeights;
    const adapted = adaptDomainWeights(ahp, labeled, {
      minSamples: store.config.weightAdaptationMinSamples,
      shrinkageN0: store.config.weightShrinkageN0,
    });
    if (adapted.adapted) {
      wpPatch.w_user = adapted.weights.user;
      wpPatch.w_ver = adapted.weights.ver;
      wpPatch.w_eff = adapted.weights.eff;
      wpPatch.w_stab = adapted.weights.stab;
    }
  }
  store.updateWeightProfile(ep.domain, wpPatch);

  const fbId = store.recordFeedbackEvent({
    episode_id: ep.id,
    conversation_id: ep.conversation_id,
    source,
    polarity,
    confidence,
    raw_text: String(rawText || '').slice(0, 240),
    experience_ids: updatedIds,
  });

  if (syncMd) store.syncToMarkdown();

  return {
    episodeId: ep.id,
    feedbackEventId: fbId,
    previousSource,
    source,
    qFinal: scored.score,
    ahpSampleCount: nextSampleCount,
    upgradedFromWeak: true,
    isRework: epReworked,
    updatedIds,
    promotions,
    quarantines,
  };
}

// Automatically settles stale unfinalized episodes via gentle "Silent Accept" (implicit_silent_accept)
// so users who open new conversations or close clean tasks without typing ++ still feed Bandit evolution!
export function settleStaleSilentEpisodes(
  store,
  { activeConversationId = null, otherConvMinAgeMin = 10, sameConvMinAgeMin = 30, nowMs = Date.now() } = {},
) {
  const rows = store.db
    .prepare(`SELECT * FROM episodes WHERE finalized_at IS NULL AND cancel_status IN ('NONE', 'PENDING_CANCEL') ORDER BY created_at ASC LIMIT 50`)
    .all();

  if (rows.length === 0) {
    return { settledCount: 0, voidedCount: 0, settledIds: [] };
  }

  const settledIds = [];
  let voidedCount = 0;

  for (const ep of rows) {
    const createdMs = Date.parse(ep.created_at || '');
    if (Number.isNaN(createdMs)) continue;
    const ageMin = (nowMs - createdMs) / 60000;
    const isOtherConv = Boolean(activeConversationId) && ep.conversation_id !== activeConversationId;

    if (ep.cancel_status === 'PENDING_CANCEL') {
      // Abandoned mid-turn cancel without blame -> innocent VOIDED per 3-Layer Cancel Exemption
      if (ageMin >= 60 || (isOtherConv && ageMin >= 15)) {
        store.finalizeEpisode(ep.id, { cancel_status: 'VOIDED', q_final: null });
        voidedCount++;
      }
      continue;
    }

    const eligible = (isOtherConv && ageMin >= otherConvMinAgeMin) || ageMin >= sameConvMinAgeMin;
    if (!eligible) continue;

    const res = settleSingleEpisode(store, ep, {
      source: 'implicit_silent_accept',
      score: 0.80,
      confidence: 0.32,
      polarity: 0.5,
      rawText: isOtherConv ? '[跨对话自动静默认可结算：交付后无返工异议]' : '[超时自动静默认可结算：交付后无返工异议]',
      isExplicit: false,
      syncMd: false,
    });
    if (res) settledIds.push(res.episodeId);
  }

  if (settledIds.length > 0 || voidedCount > 0) {
    store.syncToMarkdown();
  }

  return {
    settledCount: settledIds.length,
    voidedCount,
    settledIds,
  };
}
