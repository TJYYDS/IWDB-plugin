import crypto from 'node:crypto';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { IwdbStore } from '../db/store.mjs';
import { detectDomain } from '../math/domain.mjs';
import { adaptDomainWeights, blendDomainWeights, classifyTurnPre, computeWeightedGeometricScore, shouldUpgradeT2ToT3 } from '../math/evaluator.mjs';
import { extractTurnTelemetry, readTranscriptDelta } from '../math/telemetry.mjs';
import {
  analyzeImplicitFeedback,
  evaluateCancelExemption,
  isActionableMethodNote,
  parseExplicitPrefixFeedback,
  stripLeadingFeedbackClause,
} from '../math/feedback.mjs';
import { retrieveExperienceSlate, updateBanditAfterEpisode } from '../math/bandit.mjs';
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

  const banditRes = updateBanditAfterEpisode(store.db, {
    episode: prevEp,
    qFinal: scored.score,
    confidence: scored.confidence,
    baselineQ: wp.baseline_q,
    isExplicit: Boolean(explicit),
    config: store.config,
  });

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

  // Zero-Token deterministic DRAFT ONLY when the user explicitly wrote a genuinely reusable methodology prescription!
  // Never create junk candidate rules from plain praise ("++nice做的很不错"), questions, or follow-up task requests!
  let createdExpId = null;
  let createdPendingId = null;
  let feedbackNote = explicit
    ? `已收到 [${explicit.marker}] 反馈`
    : signal.source === 'nl_score'
      ? `已采纳自然语言打分(${Math.round(signal.score * 100)}分)`
      : signal.source === 'nl_positive'
        ? '已采纳自然语言好评'
        : '';

  if (explicit && explicit.note && isActionableMethodNote(explicit.note)) {
    const drafted = store.upsertExperience(
      {
        kind: explicit.kindHint,
        scope: 'domain',
        domain: prevEp.domain,
        tags: JSON.parse(prevEp.sub_tags_json || '[]'),
        title: explicit.note.slice(0, 38),
        when_condition: `执行${prevEp.domain}大项目遇到同类场景时`,
        rule: explicit.note,
        evidence: `用户显式 ${explicit.marker} 方法论反馈 (${prevEp.id})`,
        origin: 'explicit_draft',
        state: 'CANDIDATE',
        alpha: explicit.polarity > 0 ? 3.2 : 2.8,
        beta: 1.5,
        session_id: session.conversation_id,
      },
      { syncMd: false },
    );
    createdExpId = drafted.id;
    feedbackNote = `已收到 [${explicit.marker}] 并暂存方法论经验 [${drafted.id}]`;
    createdPendingId = store.enqueuePendingDistill({
      episode_id: prevEp.id,
      conversation_id: session.conversation_id,
      domain: prevEp.domain,
      kind_hint: explicit.kindHint,
      reason: `用户显式 ${explicit.marker} 方法论反馈`,
      evidence_summary: explicit.note.slice(0, 140),
      draft_experience_id: drafted.id,
    });
  } else if ((explicit && explicit.polarity < 0) || (signal.polarity <= -0.5 && prevEp.complexity >= 0.35)) {
    // Only queue slow-loop distillation on real negative/corrective signals, NOT bare praise ++!
    createdPendingId = store.enqueuePendingDistill({
      episode_id: prevEp.id,
      conversation_id: session.conversation_id,
      domain: prevEp.domain,
      kind_hint: 'AVOID',
      reason: explicit ? `用户显式 ${explicit.marker} 纠错` : '隐式纠错/返工信号',
      evidence_summary: lastUserInput.slice(0, 140),
    });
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

  // Mid-turn T2 -> T3 live upgrade detection (0-Token UI notice, zero Prompt Cache invalidation!):
  // Only inspects lightweight transcript delta when the active turn started as T2 and has not yet upgraded.
  if (invNum > 0) {
    const store = new IwdbStore(overrideDataDir);
    try {
      if (!store.config.enabled) return {};
      const conversationId = input.conversationId || 'default-session';
      const session = store.getOrCreateSession(conversationId, '');
      if (session.lastTurnTier !== 'T2' || session.lastTurnUpgraded || session.lastTurnIsMeta || session.lastTurnIsFeedbackOnly) {
        return {};
      }
      const transcriptPath = input.transcriptPath || '';
      const cursor = store.getCursor(conversationId);
      const prevOffset = cursor && cursor.transcript_path === transcriptPath ? cursor.byte_offset : 0;
      const delta = transcriptPath ? readTranscriptDelta(transcriptPath, prevOffset) : { entries: [] };
      const liveTel = extractTurnTelemetry(delta.entries, input.lastUserInput || '', { nowMs: Date.now() });

      const shouldUpgrade = shouldUpgradeT2ToT3(liveTel, {
        invocationNum: invNum,
        preReason: session.lastTurnReason,
        config: store.config,
      });
      if (!shouldUpgrade) return {};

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
        lastTurnTier: 'T3',
        lastTurnReason: 'upgraded_mid_turn',
        lastTurnUpgraded: true,
      });

      const upgradeMd = buildUpgradeBannerMarkdown({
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
