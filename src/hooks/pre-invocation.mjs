import crypto from 'node:crypto';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { IwdbStore } from '../db/store.mjs';
import { detectDomain } from '../math/domain.mjs';
import { adaptDomainWeights, blendDomainWeights, classifyTurnPre, computeWeightedGeometricScore, shouldUpgradeT1ToT2, shouldUpgradeT2ToT3 } from '../math/evaluator.mjs';
import { extractTurnTelemetry, formatTrajectoryEvidence, readTranscriptDelta } from '../math/telemetry.mjs';
import {
  analyzeImplicitFeedback,
  detectPreferencePraise,
  evaluateCancelExemption,
  parseExplicitPrefixFeedback,
  stripLeadingFeedbackClause,
} from '../math/feedback.mjs';
import { isReworkEpisode } from '../math/analytics.mjs';
import { settleStaleSilentEpisodes } from '../math/settlement.mjs';
import { retrieveExperienceSlate, runLibraryHygiene, updateBanditAfterEpisode } from '../math/bandit.mjs';
import { buildContextInjectionText, buildOnboardingMarkdown, buildStatusBarMarkdown, buildUpgradeBannerMarkdown, domainLabel, runHookSafe } from './common.mjs';

const SYSTEM_WAKEUP_RE = /^\s*(?:\[Message\]\s+timestamp=|\[Notice\]|<SYSTEM_MESSAGE>)/i;

function hashPrompt(text) {
  const norm = String(text || '').trim().replace(/\s+/g, ' ');
  if (!norm) return '';
  return crypto.createHash('sha1').update(norm).digest('hex').slice(0, 16);
}

function getEffectiveWeightsForEpisode(store, primaryDomain, secondaryDomains = []) {
  const wp = store.getWeightProfile(primaryDomain);
  const primaryW = { user: wp.w_user, ver: wp.w_ver, eff: wp.w_eff, stab: wp.w_stab };
  const secList = (secondaryDomains || [])
    .filter((d) => d && d !== primaryDomain)
    .map((d) => store.getWeightProfile(d))
    .filter(Boolean)
    .map((w) => ({ user: w.w_user, ver: w.w_ver, eff: w.w_eff, stab: w.w_stab }));
  return { wp, baseWeights: blendDomainWeights(primaryW, secList) };
}

function finalizePreviousTurn(store, session, lastUserInput, { allowNeutralProgression = true } = {}) {
  const prevEp = store.getLatestUnfinalizedEpisode(session.conversation_id);
  if (!prevEp) return null;

  const explicit = parseExplicitPrefixFeedback(lastUserInput);
  const implicit = explicit ? null : analyzeImplicitFeedback(lastUserInput, { allowNeutralProgression });
  const prevSecondary = JSON.parse(prevEp.secondary_domains_json || '[]');
  const { wp, baseWeights } = getEffectiveWeightsForEpisode(store, prevEp.domain, prevSecondary);

  // Handle PENDING_CANCEL with 3-Layer Cancel Exemption first!
  if (prevEp.cancel_status === 'PENDING_CANCEL') {
    const cancelDecision = evaluateCancelExemption({
      episode: prevEp,
      nextUserPrompt: lastUserInput,
      config: store.config,
    });
    if (cancelDecision.status === 'VOIDED') {
      store.finalizeEpisode(prevEp.id, {
        cancel_status: 'VOIDED',
        q_final: null,
      });
      return {
        voidedCancel: true,
        feedbackNote: '上轮改词取消已豁免(0惩罚)',
        lastScore: null,
      };
    }
    // Confirmed AI_FAULT cancel!
    const s = { user: 0.15, ver: 0.25, eff: prevEp.s_eff, stab: 0.25 };
    const c = { user: 0.85, ver: 0.90, eff: prevEp.c_eff, stab: 0.90 };
    const scored = computeWeightedGeometricScore(s, c, baseWeights);
    const epSnap = { ...prevEp };
    const wpSnap = { ...wp };
    const banditRes = updateBanditAfterEpisode(store.db, {
      episode: prevEp,
      qFinal: scored.score,
      confidence: scored.confidence,
      baselineQ: wp.baseline_q,
      isExplicit: Boolean(explicit),
      config: store.config,
    });
    store.finalizeEpisode(prevEp.id, {
      cancel_status: 'AI_FAULT',
      s_user: s.user,
      c_user: c.user,
      s_stab: s.stab,
      q_final: scored.score,
      confidence: scored.confidence,
      advantage: scored.score - wp.baseline_q,
    });
    const nextBaseline = (1 - store.config.ewmaAlpha) * wp.baseline_q + store.config.ewmaAlpha * scored.score;
    store.updateWeightProfile(prevEp.domain, {
      baseline_q: Number(nextBaseline.toFixed(4)),
      sample_count: wp.sample_count + 1,
    });
    const fbId = store.recordFeedbackEvent({
      episode_id: prevEp.id,
      conversation_id: session.conversation_id,
      source: 'cancel_ai_fault',
      polarity: -1,
      confidence: 0.85,
      raw_text: lastUserInput.slice(0, 200),
      experience_ids: banditRes.updatedIds,
    });
    const pdId = store.enqueuePendingDistill({
      episode_id: prevEp.id,
      conversation_id: session.conversation_id,
      domain: prevEp.domain,
      kind_hint: 'AVOID',
      reason: '已确认 AI 失控被打断',
      evidence_summary: prevEp.friction_spans_json,
    });
    store.pushUndo(
      'feedback_settlement',
      {
        feedbackEventId: fbId,
        episodeSnapshot: epSnap,
        experienceSnapshots: banditRes.snapshots,
        weightProfileSnapshot: wpSnap,
        createdPendingId: pdId,
      },
      {
        category: 'episode',
        label: `撤销 ${domainLabel(prevEp.domain)} 任务失控打断结算`,
      },
    );
    store.syncToMarkdown();
    return { lastScore: scored.score, feedbackNote: '已确认上轮失控打断并归因' };
  }

  // Normal delayed settlement via explicit ++/-- or implicit signal
  const signal = explicit || implicit;
  if (!signal) return null;

  const epSnap = { ...prevEp };
  const wpSnap = { ...wp };
  const s = { user: signal.score, ver: prevEp.s_ver, eff: prevEp.s_eff, stab: prevEp.s_stab };
  const c = { user: signal.confidence, ver: prevEp.c_ver, eff: prevEp.c_eff, stab: prevEp.c_stab };
  const scored = computeWeightedGeometricScore(s, c, baseWeights);

  const fbSource = explicit ? `explicit_${explicit.marker}` : signal.source;
  const epReworked = isReworkEpisode(prevEp, { source: fbSource, polarity: signal.polarity });

  const banditRes = updateBanditAfterEpisode(store.db, {
    episode: prevEp,
    qFinal: scored.score,
    confidence: scored.confidence,
    baselineQ: wp.baseline_q,
    isExplicit: Boolean(explicit),
    isRework: epReworked,
    config: store.config,
  });

  // Self-cleaning library hygiene: auto-prune cold-bench zero-exposure candidates & enforce pool caps
  runLibraryHygiene(store.db, { domain: prevEp.domain, config: store.config });

  const advantage = scored.score - wp.baseline_q;
  store.finalizeEpisode(prevEp.id, {
    s_user: s.user,
    c_user: c.user,
    q_final: scored.score,
    confidence: scored.confidence,
    advantage,
  });

  // Update domain EWMA baseline & run Bayesian weight calibration when >= 20 real feedback samples
  const nextBaseline = (1 - store.config.ewmaAlpha) * wp.baseline_q + store.config.ewmaAlpha * scored.score;
  const nextSampleCount = explicit || signal.confidence >= 0.45 ? wp.sample_count + 1 : wp.sample_count;
  const wpPatch = { baseline_q: Number(nextBaseline.toFixed(4)), sample_count: nextSampleCount };

  if (nextSampleCount >= store.config.weightAdaptationMinSamples) {
    const labeled = store.db
      .prepare(`SELECT s_user, s_ver, s_eff, s_stab FROM episodes WHERE domain = ? AND finalized_at IS NOT NULL AND c_user >= 0.45 ORDER BY finalized_at DESC LIMIT 100`)
      .all(prevEp.domain);
    const ahp = store.config.ahpPriors[prevEp.domain]?.weights || baseWeights;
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
  store.updateWeightProfile(prevEp.domain, wpPatch);

  // Track consecutive refinement drag for creative/product tasks
  const nextRefinements = signal.isRefinement ? (session.consecutive_refinements || 0) + 1 : 0;
  store.updateSession(session.conversation_id, { consecutiveRefinements: nextRefinements });

  const fbId = store.recordFeedbackEvent({
    episode_id: prevEp.id,
    conversation_id: session.conversation_id,
    source: explicit ? `explicit_${explicit.marker}` : signal.source,
    polarity: signal.polarity,
    confidence: signal.confidence,
    raw_text: lastUserInput.slice(0, 240),
    experience_ids: banditRes.updatedIds,
  });

  // NEVER verbatim-copy raw user chat into experiences (explicit_draft removed permanently!).
  // ++ / -- is strictly the reward signal; real experience distillation happens via LLM trajectory reflection
  // on negative/rework signals OR genuine positive breakthroughs / reusable style/workflow praise.
  const createdExpId = null;
  let createdPendingId = null;
  let feedbackNote = explicit
    ? explicit.polarity > 0
      ? `已收到 [${explicit.marker}] 并强化命中经验`
      : `已收到 [${explicit.marker}] 反馈并记入返工归因`
    : signal.source === 'nl_score'
      ? `已采纳自然语言打分(${Math.round(signal.score * 100)}分)`
      : signal.source === 'nl_positive'
        ? '已采纳自然语言好评'
        : '';

  const trajectoryFact = formatTrajectoryEvidence({
    toolCount: prevEp.tool_count,
    writeToolCount: prevEp.write_tool_count,
    verifyActions: prevEp.verify_actions,
    errorCount: prevEp.error_count,
    thrashCount: prevEp.thrash_count,
    creativeReworkCount: prevEp.creative_rework_count,
    durationSec: prevEp.duration_sec,
    frictionSpans: JSON.parse(prevEp.friction_spans_json || '[]'),
    highlightSpans: JSON.parse(prevEp.highlight_spans_json || '[]'),
  });

  const isNegativeOrRework =
    (explicit && explicit.polarity < 0) ||
    epReworked ||
    (signal.polarity <= -0.5 && (prevEp.complexity || 0) >= 0.35);

  const praisedReusableStyle =
    ((explicit && explicit.polarity > 0) || signal.source === 'nl_positive' || (signal.source === 'nl_score' && signal.polarity > 0)) &&
    detectPreferencePraise(explicit ? explicit.note : lastUserInput);

  const isPositiveBreakthrough =
    !epReworked &&
    ((explicit && explicit.polarity > 0) || signal.polarity >= 0.8) &&
    (((prevEp.complexity || 0) >= 0.55 && scored.score >= 0.85) ||
      (Number(prevEp.error_count || 0) >= 1 && scored.score >= 0.78));

  const isBaseline = store.profile?.mode === 'baseline';
  if (!isBaseline) {
    if (isNegativeOrRework) {
      createdPendingId = store.enqueuePendingDistill({
        episode_id: prevEp.id,
        conversation_id: session.conversation_id,
        domain: prevEp.domain,
        kind_hint: 'AVOID',
        reason: explicit ? `用户显式 ${explicit.marker} 纠错/返工` : '返工或隐式纠错信号',
        evidence_summary: `${trajectoryFact} | 反馈线索:${String(explicit?.note || lastUserInput || '').slice(0, 90)}`,
      });
    } else if (praisedReusableStyle) {
      createdPendingId = store.enqueuePendingDistill({
        episode_id: prevEp.id,
        conversation_id: session.conversation_id,
        domain: 'global',
        kind_hint: 'PREFERENCE',
        reason: '用户正向肯定了可复用的风格/工作流偏好',
        evidence_summary: `${trajectoryFact} | 偏好线索:${String(explicit?.note || lastUserInput || '').slice(0, 90)}`,
      });
    } else if (isPositiveBreakthrough) {
      createdPendingId = store.enqueuePendingDistill({
        episode_id: prevEp.id,
        conversation_id: session.conversation_id,
        domain: prevEp.domain,
        kind_hint: 'DO',
        reason: `高复杂度大任务高分突破(${Math.round(scored.score * 100)}分·零返工)`,
        evidence_summary: trajectoryFact,
      });
    }
  }

  const fbShortLabel = explicit
    ? `显式 ${explicit.marker}`
    : signal.source === 'nl_score'
      ? `自然语言 ${Math.round(signal.score * 100)}分`
      : signal.source === 'nl_positive'
        ? '自然语言好评'
        : signal.source.includes('neg') || signal.source.includes('correction')
          ? '指正反馈'
          : '隐式反馈';

  store.pushUndo(
    'feedback_settlement',
    {
      feedbackEventId: fbId,
      episodeSnapshot: epSnap,
      experienceSnapshots: banditRes.snapshots,
      weightProfileSnapshot: wpSnap,
      createdExperienceId: createdExpId,
      createdPendingId,
    },
    {
      category: 'episode',
      label: `撤销 ${domainLabel(prevEp.domain)} 任务「${(prevEp.user_prompt || prevEp.id).slice(0, 16)}」的${fbShortLabel}`,
    },
  );

  store.syncToMarkdown();

  return {
    lastScore: scored.score,
    feedbackNote,
    promotions: banditRes.promotions,
    quarantines: banditRes.quarantines,
  };
}

export function handlePreInvocation(input, overrideDataDir) {
  const invNum = Number(input.invocationNum || 0);

  // Mid-turn live escalation detection (T1 -> T2 -> T3, or direct T1 -> T3; 0-Token UI notice, zero Prompt Cache invalidation!):
  // Catches short confirmations like "一次到位" / "全部都要" / "动手吧" once real tool execution unfolds.
  if (invNum > 0) {
    const store = new IwdbStore(overrideDataDir);
    try {
      if (!store.config.enabled) return {};
      const conversationId = input.conversationId || 'default-session';
      const session = store.getOrCreateSession(conversationId, '');
      const curTier = session.lastTurnTier;
      if ((curTier !== 'T1' && curTier !== 'T2') || session.lastTurnUpgraded || session.lastTurnIsMeta) {
        return {};
      }
      const transcriptPath = input.transcriptPath || '';
      const cursor = store.getCursor(conversationId);
      const prevOffset = cursor && cursor.transcript_path === transcriptPath ? cursor.byte_offset : 0;
      const delta = transcriptPath ? readTranscriptDelta(transcriptPath, prevOffset) : { entries: [] };
      const liveTel = extractTurnTelemetry(delta.entries, input.lastUserInput || '', { nowMs: Date.now() });

      const reachT3 = shouldUpgradeT2ToT3(liveTel, {
        invocationNum: invNum,
        preReason: session.lastTurnReason,
        config: store.config,
      });
      const reachT2 = !reachT3 && curTier === 'T1' && !session.lastTurnIsFeedbackOnly && shouldUpgradeT1ToT2(liveTel, { invocationNum: invNum });
      if (!reachT3 && !reachT2) return {};

      const toTier = reachT3 ? 'T3' : 'T2';
      // Refine primary + composite domains from live touched paths/tools
      const liveDom = detectDomain({
        prompt: liveTel.userPrompt || input.lastUserInput || '',
        toolNames: liveTel.toolNames,
        touchedPaths: liveTel.touchedPaths,
        domainExtensions: store.config.domainExtensions,
        fallbackDomain: session.domain,
      });
      const mergedTags = Array.from(new Set([...session.subTags, ...liveDom.subTags]));
      store.updateSession(conversationId, {
        domain: liveDom.domain,
        secondaryDomains: liveDom.secondaryDomains,
        subTags: mergedTags,
        ...(reachT3 ? { isBigTask: true } : {}),
        lastTurnTier: toTier,
        lastTurnReason: reachT3 ? 'upgraded_mid_turn' : 'upgraded_t1_to_t2',
        lastTurnUpgraded: reachT3,
      });

      // If this turn started as T1 (so invNum=0 skipped weak progression) and just escalated to T3,
      // settle any still-unfinalized prior episode in this conversation now so it never stays orphaned!
      if (reachT3 && curTier === 'T1') {
        const refreshedSession = store.getOrCreateSession(conversationId, '');
        finalizePreviousTurn(store, refreshedSession, input.lastUserInput || '', {
          allowNeutralProgression: true,
        });
      }

      const upgradeMd = buildUpgradeBannerMarkdown({
        fromTier: curTier,
        toTier,
        domain: liveDom.domain,
        secondaryDomains: liveDom.secondaryDomains,
        toolCount: liveTel.toolCount,
        writeToolCount: liveTel.writeToolCount,
        profile: store.profile,
      });
      return {
        injectSteps: [
          {
            systemMessage: {
              systemMessage: '',
              metadata: { user_markdown: upgradeMd },
            },
          },
        ],
      };
    } finally {
      store.close();
    }
  }

  const store = new IwdbStore(overrideDataDir);
  try {
    if (!store.config.enabled) return {};

    // Fast mtime check (<1ms when user hasn't edited *.md)
    store.syncFromMarkdown();

    const conversationId = input.conversationId || 'default-session';
    const workspacePath = (Array.isArray(input.workspacePaths) && input.workspacePaths[0]) || input.cwd || '';
    const lastUserInput = String(input.lastUserInput || '');
    const promptHash = hashPrompt(lastUserInput);

    let session = store.getOrCreateSession(conversationId, workspacePath);

    // Subagent / async-task wakeup guard:
    // If Antigravity wakes the agent up with NO new user prompt (same prompt hash or empty input)
    // while an unfinalized episode for that exact turn is still active, stay 100% silent & avoid double-finalizing!
    const prevUnfin = store.getLatestUnfinalizedEpisode(conversationId);
    const isSystemWakeupText = SYSTEM_WAKEUP_RE.test(lastUserInput);
    const isSameWakeup =
      isSystemWakeupText ||
      (Boolean(prevUnfin) &&
        (!promptHash ||
          promptHash === session.lastTurnPromptHash ||
          promptHash === hashPrompt(prevUnfin.user_prompt || '')));
    if (isSameWakeup) {
      return {};
    }

    // Optional chat onboarding (off by default in v0.3; first-use guide now opens as a modal inside IWDB Dashboard)
    const preInjectSteps = [];
    if (store.config.onboardingInChat && store.getMeta('onboarding_shown') !== '1') {
      store.setMeta('onboarding_shown', '1');
      preInjectSteps.push({
        systemMessage: {
          systemMessage: '',
          metadata: {
            user_markdown: buildOnboardingMarkdown(),
          },
        },
      });
    }

    // 0. Automatically settle stale unfinalized episodes from prior conversations (or >=30m idle)
    // via gentle "Silent Accept" so multi-project users who don't type ++ still evolve Bandit & promotions!
    settleStaleSilentEpisodes(store, { activeConversationId: conversationId });

    // 1. Pre-classify THIS single turn into T1 (sleep/meta), T2 (light boost <=3 rules, 0 scoring), or T3 (full closed loop)
    const explicit = parseExplicitPrefixFeedback(lastUserInput);
    const taskBody = explicit ? stripLeadingFeedbackClause(lastUserInput) : lastUserInput;
    const domainInfo = detectDomain({
      prompt: taskBody || lastUserInput,
      domainExtensions: store.config.domainExtensions,
      fallbackDomain: session.domain,
    });
    const pre = classifyTurnPre(lastUserInput, { domainInfo, session, explicit, taskBody });

    // Record per-turn classification so Stop hook & mid-turn T2->T3 detector share exact state
    session = store.updateSession(conversationId, {
      domain: pre.isMetaCommand ? session.domain : domainInfo.domain,
      secondaryDomains: pre.isMetaCommand ? session.secondaryDomains : domainInfo.secondaryDomains,
      subTags: pre.isMetaCommand ? session.subTags : Array.from(new Set([...session.subTags, ...domainInfo.subTags])),
      lastTurnTier: pre.tier,
      lastTurnReason: pre.reason,
      lastTurnIsMeta: pre.isMetaCommand,
      lastTurnIsFeedbackOnly: pre.isFeedbackOnly,
      lastTurnUpgraded: false,
      lastTurnPromptHash: pre.isMetaCommand ? session.lastTurnPromptHash : promptHash,
    });

    // CRITICAL: System/meta commands (/compact, /iwdb-*, /help, etc.) NEVER settle pending feedback,
    // NEVER inject rules, and NEVER trigger delayed distillation!
    if (pre.isMetaCommand) {
      return preInjectSteps.length > 0 ? { injectSteps: preInjectSteps } : {};
    }

    // 2. Settle previous unfinalized T3 episode (if any).
    // If this turn is a casual T1 lookup/ping with no explicit/NL praise or critique, do NOT consume it with weak progression!
    const settlement = finalizePreviousTurn(store, session, lastUserInput, {
      allowNeutralProgression: pre.tier !== 'T1',
    });

    // Hard Sleep Gate for T1 turns: 0 rules injected (0 model tokens!), 0 delayed distill!
    // Still shows a subtle 0-Token UI strip ("IWDB · T1 休眠") so the user always sees which tier each turn ran in.
    if (pre.tier === 'T1') {
      const barMd = buildStatusBarMarkdown({
        domain: session.domain,
        injectedCount: 0,
        lastScore: settlement?.lastScore ?? null,
        feedbackNote: settlement?.feedbackNote || '',
        profile: store.profile,
        tier: 'T1',
      });
      preInjectSteps.push({
        systemMessage: {
          systemMessage: '',
          metadata: { user_markdown: barMd },
        },
      });
      return { injectSteps: preInjectSteps };
    }

    const isBaseline = store.profile?.mode === 'baseline';

    // 3. T2 Light-Boost Path: <=3 top proven rules, 0 exploration, 0 delayed distill, 0 scoring!
    if (pre.tier === 'T2') {
      let selected = [];
      if (!isBaseline) {
        const res = retrieveExperienceSlate(store.db, {
          domain: session.domain,
          secondaryDomains: domainInfo.secondaryDomains,
          subTags: domainInfo.subTags.length > 0 ? domainInfo.subTags : session.subTags,
          workspaceHash: session.workspace_hash,
          queryText: pre.taskPrompt || taskBody,
          alreadyInjectedIds: [],
          mode: 't2_light',
          config: store.config,
        });
        selected = res.selected;
      }
      const sysText = buildContextInjectionText({
        domain: session.domain,
        secondaryDomains: domainInfo.secondaryDomains,
        subTags: domainInfo.subTags,
        selected,
        piggybackPending: null,
        tier: 'T2',
      });
      const barMd = buildStatusBarMarkdown({
        domain: session.domain,
        secondaryDomains: domainInfo.secondaryDomains,
        injectedCount: selected.length,
        lastScore: settlement?.lastScore ?? null,
        feedbackNote: settlement?.feedbackNote || '',
        profile: store.profile,
        tier: 'T2',
      });
      preInjectSteps.push({
        systemMessage: {
          systemMessage: sysText,
          metadata: { user_markdown: barMd },
        },
      });
      return { injectSteps: preInjectSteps };
    }

    // 4. T3 Full Big-Task Closed Loop: Elastic Slate Bandit (5-10 rules) + optional piggyback distill
    let selected = [];
    let injectedTokens = 0;
    if (!isBaseline) {
      const mode = session.baseInjected ? 'delta' : 'base';
      const shouldRetrieve = mode === 'base' || (pre.taskPrompt || lastUserInput).trim().length >= 12;
      if (shouldRetrieve) {
        const res = retrieveExperienceSlate(store.db, {
          domain: session.domain,
          secondaryDomains: session.secondaryDomains,
          subTags: session.subTags,
          workspaceHash: session.workspace_hash,
          queryText: pre.taskPrompt || lastUserInput,
          alreadyInjectedIds: session.injectedIds,
          mode,
          config: store.config,
        });
        selected = res.selected;
        injectedTokens = res.totalTokens || 0;
        if (selected.length > 0) {
          for (const s of selected) {
            store.recordInjection({
              conversation_id: conversationId,
              experience_id: s.id,
              slot_type: s.slotType,
              relevance: s.relevance,
              match_weight: s.matchWeight,
            });
          }
          const updatedIds = Array.from(new Set([...session.injectedIds, ...selected.map((s) => s.id)]));
          session = store.updateSession(conversationId, {
            injectedIds: updatedIds,
            baseInjected: true,
            lastInjectedTokens: injectedTokens,
          });
        }
      }
    }

    let piggybackPending = null;
    if (!isBaseline && store.config.distillMode === 'piggyback') {
      piggybackPending = store.getPendingDistillForConversation(conversationId, store.config.maxPiggybackAttempts);
      if (piggybackPending) {
        store.incrementPendingAttempt(piggybackPending.id, store.config.maxPiggybackAttempts);
      }
    }

    const sysText = buildContextInjectionText({
      domain: session.domain,
      secondaryDomains: session.secondaryDomains,
      subTags: session.subTags,
      selected,
      piggybackPending,
      tier: 'T3',
    });

    const barMd = buildStatusBarMarkdown({
      domain: session.domain,
      secondaryDomains: session.secondaryDomains,
      injectedCount: selected.length > 0 ? selected.length : session.injectedIds.length,
      lastScore: settlement?.lastScore ?? null,
      feedbackNote: settlement?.feedbackNote || '',
      profile: store.profile,
      tier: 'T3',
    });

    preInjectSteps.push({
      systemMessage: {
        systemMessage: sysText,
        metadata: { user_markdown: barMd },
      },
    });
    return { injectSteps: preInjectSteps };
  } finally {
    store.close();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  runHookSafe((input) => handlePreInvocation(input));
}
