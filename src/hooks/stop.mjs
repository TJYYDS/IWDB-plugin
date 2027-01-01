import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { IwdbStore } from '../db/store.mjs';
import { detectDomain } from '../math/domain.mjs';
import { extractTurnTelemetry, formatTrajectoryEvidence, readTranscriptDelta } from '../math/telemetry.mjs';
import {
  blendDomainWeights,
  classifyTurnPost,
  classifyTurnPre,
  computeComplexity,
  computeSubScores,
  computeWeightedGeometricScore,
} from '../math/evaluator.mjs';
import { parseExplicitPrefixFeedback, stripLeadingFeedbackClause } from '../math/feedback.mjs';
import { runHookSafe } from './common.mjs';

const SYSTEM_WAKEUP_RE = /^\s*(?:\[Message\]\s+timestamp=|\[Notice\]|<SYSTEM_MESSAGE>)/i;

function normPrompt(text) {
  return String(text || '').trim().replace(/\s+/g, ' ').slice(0, 500);
}

export function handleStop(input, overrideDataDir) {
  const t0 = performance.now();
  const store = new IwdbStore(overrideDataDir);
  try {
    if (!store.config.enabled) return {};

    const conversationId = input.conversationId || 'default-session';
    const workspacePath = (Array.isArray(input.workspacePaths) && input.workspacePaths[0]) || input.cwd || '';
    const transcriptPath = input.transcriptPath || '';
    const terminationReason = input.terminationReason || 'NO_TOOL_CALL';
    const continuationActive = Boolean(input.continuationActive);

    let session = store.getOrCreateSession(conversationId, workspacePath);

    // 1. Constant-time byte-offset tail read of transcript.jsonl
    const cursor = store.getCursor(conversationId);
    const prevOffset = cursor && cursor.transcript_path === transcriptPath ? cursor.byte_offset : 0;
    const delta = readTranscriptDelta(transcriptPath, prevOffset);
    if (transcriptPath && delta.nextByteOffset !== prevOffset) {
      store.saveCursor(conversationId, transcriptPath, delta.nextByteOffset, delta.maxStepIndex);
    }

    const telemetry = extractTurnTelemetry(delta.entries, input.lastUserInput || '', { nowMs: Date.now() });
    // If this turn explicitly performed a profile reset, skip recording the reset turn itself!
    if (session.lastTurnReason === 'reset_skip') {
      store.updateSession(conversationId, { lastTurnReason: '', lastTurnIsMeta: false, lastTurnIsFeedbackOnly: false });
      return {};
    }

    const rawPrompt = telemetry.userPrompt || input.lastUserInput || '';
    const explicit = parseExplicitPrefixFeedback(rawPrompt);
    const taskBody = explicit ? stripLeadingFeedbackClause(rawPrompt) : rawPrompt;
    const domainInfo = detectDomain({
      prompt: taskBody || rawPrompt,
      toolNames: telemetry.toolNames,
      touchedPaths: telemetry.touchedPaths,
      domainExtensions: store.config.domainExtensions,
      fallbackDomain: session.domain,
    });

    // Check if this Stop event is a continuation wakeup (e.g. subagent / async task notification)
    // of an ALREADY active unfinalized episode in the same conversation -> merge into 1 single episode!
    const existingUnfin = store.getLatestUnfinalizedEpisode(conversationId);
    const sameNormPrompt =
      existingUnfin &&
      normPrompt(rawPrompt) &&
      normPrompt(existingUnfin.user_prompt) === normPrompt(rawPrompt);
    const recentUnfinAgeMs = existingUnfin ? Date.now() - Date.parse(existingUnfin.created_at || '') : Infinity;
    const isSystemWakeupText = SYSTEM_WAKEUP_RE.test(rawPrompt);
    const isContinuationWakeup =
      Boolean(existingUnfin) &&
      recentUnfinAgeMs >= 0 &&
      recentUnfinAgeMs < 2 * 3600 * 1000 &&
      (!telemetry.hasNewUserInput || isSystemWakeupText || sameNormPrompt);

    // 2. Per-Turn T1 / T2 / T3 Post-Execution Gate:
    // Use pre-turn classification if PreInvocation ran; otherwise classify fresh from prompt.
    const preFromSession = session.lastTurnReason
      ? {
          tier: session.lastTurnTier,
          reason: session.lastTurnReason,
          isMetaCommand: session.lastTurnIsMeta,
          isFeedbackOnly: session.lastTurnIsFeedbackOnly,
        }
      : classifyTurnPre(rawPrompt, { domainInfo, session, explicit, taskBody });

    const post = isContinuationWakeup
      ? { tier: 'T3', shouldScore: true, reason: 'continuation_merge' }
      : classifyTurnPost(telemetry, domainInfo, preFromSession, store.config, session);
    if (!isContinuationWakeup) {
      store.incrementTierCount(post.tier);
    }

    // Clear per-turn transient pre-turn flags so next turn starts fresh
    const mergedTags = Array.from(new Set([...session.subTags, ...domainInfo.subTags]));
    const mergedSecondary = Array.from(
      new Set([...(session.secondaryDomains || []), ...(domainInfo.secondaryDomains || [])]),
    ).filter((d) => d && d !== domainInfo.domain).slice(0, 1);

    session = store.updateSession(conversationId, {
      domain: post.shouldScore ? domainInfo.domain : session.domain,
      secondaryDomains: post.shouldScore ? mergedSecondary : session.secondaryDomains,
      subTags: post.shouldScore ? mergedTags : session.subTags,
      lastTurnReason: '',
      lastTurnIsMeta: false,
      lastTurnIsFeedbackOnly: false,
      lastTurnUpgraded: false,
      ...(post.shouldScore ? {} : { lastInjectedTokens: 0 }),
    });

    // T1 (sleep/meta) & T2 (light boost): NEVER create scored episodes or hijack pending feedback!
    if (!post.shouldScore) {
      return {};
    }

    // 3. Innocent-presumed USER_CANCELED handling
    let cancelStatus = 'NONE';
    if (terminationReason === 'USER_CANCELED') {
      if (telemetry.durationSec < store.config.cancelGraceSeconds || telemetry.writeToolCount === 0) {
        cancelStatus = 'VOIDED';
      } else {
        cancelStatus = 'PENDING_CANCEL';
      }
    }

    // If this Stop is a continuation wakeup, aggregate cumulative telemetry into the existing episode!
    const effectiveTelemetry = isContinuationWakeup
      ? (() => {
          const sumInput = Number(existingUnfin.input_tokens || 0) + telemetry.totalInputTokens;
          const sumCache = Number(existingUnfin.cache_read_tokens || 0) + telemetry.totalCacheReadTokens;
          const sumOutput = Number(existingUnfin.output_tokens || 0) + telemetry.totalOutputTokens;
          const cacheDenom = sumInput + sumCache;
          return {
            ...telemetry,
            toolCount: Number(existingUnfin.tool_count || 0) + telemetry.toolCount,
            prodToolCount: Number(existingUnfin.tool_count || 0) + telemetry.prodToolCount,
            writeToolCount: Number(existingUnfin.write_tool_count || 0) + telemetry.writeToolCount,
            assetCount: Math.max(Number(existingUnfin.asset_count || 0), telemetry.assetCount),
            invCount: Number(existingUnfin.inv_count || 0) + telemetry.invCount,
            errorCount: Number(existingUnfin.error_count || 0) + telemetry.errorCount,
            thrashCount: Number(existingUnfin.thrash_count || 0) + telemetry.thrashCount,
            creativeReworkCount: Number(existingUnfin.creative_rework_count || 0) + telemetry.creativeReworkCount,
            verifyActions: Number(existingUnfin.verify_actions || 0) + telemetry.verifyActions,
            totalInputTokens: sumInput,
            totalCacheReadTokens: sumCache,
            totalOutputTokens: sumOutput,
            totalTokens: sumInput + sumCache + sumOutput,
            cacheRatio: cacheDenom > 0 ? sumCache / cacheDenom : telemetry.cacheRatio,
            durationSec: Number((Number(existingUnfin.duration_sec || 0) + telemetry.durationSec).toFixed(2)),
          };
        })()
      : telemetry;

    const complexity = computeComplexity(effectiveTelemetry, {
      hasSignal: effectiveTelemetry.frictionSpans.length > 0 || effectiveTelemetry.highlightSpans.length > 0,
      isHeavyIntent: domainInfo.isHeavyIntent,
    });

    const wp = store.getWeightProfile(session.domain);
    const primaryW = { user: wp.w_user, ver: wp.w_ver, eff: wp.w_eff, stab: wp.w_stab };
    const secWList = mergedSecondary
      .map((d) => store.getWeightProfile(d))
      .filter(Boolean)
      .map((w) => ({ user: w.w_user, ver: w.w_ver, eff: w.w_eff, stab: w.w_stab }));
    const baseWeights = blendDomainWeights(primaryW, secWList);

    const { s, c } = computeSubScores(effectiveTelemetry, session.domain, {
      terminationReason,
      cancelStatus,
      consecutiveRefinements: session.consecutive_refinements || 0,
    });
    const scored = computeWeightedGeometricScore(s, c, baseWeights);

    const hookLatencyMs = Number((performance.now() - t0).toFixed(2));
    const iwdbInjectedTokens = Number(session.last_injected_tokens || 0);
    let ep;
    if (isContinuationWakeup) {
      ep = store.mergeEpisodeContinuation(existingUnfin.id, {
        domain: existingUnfin.domain || session.domain,
        secondary_domains: mergedSecondary,
        sub_tags: mergedTags,
        tool_count: effectiveTelemetry.toolCount,
        write_tool_count: effectiveTelemetry.writeToolCount,
        asset_count: effectiveTelemetry.assetCount,
        inv_count: effectiveTelemetry.invCount,
        error_count: effectiveTelemetry.errorCount,
        thrash_count: effectiveTelemetry.thrashCount,
        creative_rework_count: effectiveTelemetry.creativeReworkCount,
        verify_actions: effectiveTelemetry.verifyActions,
        cache_ratio: effectiveTelemetry.cacheRatio,
        input_tokens: effectiveTelemetry.totalInputTokens,
        cache_read_tokens: effectiveTelemetry.totalCacheReadTokens,
        output_tokens: effectiveTelemetry.totalOutputTokens,
        total_tokens: effectiveTelemetry.totalTokens,
        iwdb_injected_tokens: Number(existingUnfin.iwdb_injected_tokens || 0) + iwdbInjectedTokens,
        hook_latency_ms: hookLatencyMs,
        duration_sec: effectiveTelemetry.durationSec,
        complexity,
        termination_reason: terminationReason,
        cancel_status: cancelStatus,
        s_user: s.user,
        c_user: c.user,
        s_ver: s.ver,
        c_ver: c.ver,
        s_eff: s.eff,
        c_eff: c.eff,
        s_stab: s.stab,
        c_stab: c.stab,
        q_provisional: scored.score,
        confidence: scored.confidence,
        advantage: scored.score - wp.baseline_q,
        friction_spans: telemetry.frictionSpans,
        highlight_spans: telemetry.highlightSpans,
        injected_ids: session.injectedIds,
      });
    } else {
      // Monotonic turn index for this session (never collides even after deleting/archiving old rows)
      const maxTurnRow = store.db.prepare(`SELECT COALESCE(MAX(turn_index), 0) AS max_turn FROM episodes WHERE conversation_id = ?`).get(conversationId);
      const turnIndex = Number(maxTurnRow?.max_turn || 0) + 1;

      ep = store.insertEpisode({
        conversation_id: conversationId,
        turn_index: turnIndex,
        workspace_hash: session.workspace_hash,
        domain: session.domain,
        secondary_domains: mergedSecondary,
        sub_tags: mergedTags,
        user_prompt: (telemetry.userPrompt || '').slice(0, 500),
        tool_count: telemetry.toolCount,
        write_tool_count: telemetry.writeToolCount,
        asset_count: telemetry.assetCount,
        inv_count: telemetry.invCount,
        error_count: telemetry.errorCount,
        thrash_count: telemetry.thrashCount,
        creative_rework_count: telemetry.creativeReworkCount,
        verify_actions: telemetry.verifyActions,
        cache_ratio: telemetry.cacheRatio,
        input_tokens: telemetry.totalInputTokens,
        cache_read_tokens: telemetry.totalCacheReadTokens,
        output_tokens: telemetry.totalOutputTokens,
        total_tokens: telemetry.totalTokens,
        iwdb_injected_tokens: iwdbInjectedTokens,
        model_name: telemetry.modelName || input.modelName || '',
        hook_latency_ms: hookLatencyMs,
        duration_sec: telemetry.durationSec,
        complexity,
        termination_reason: terminationReason,
        cancel_status: cancelStatus,
        s_user: s.user,
        c_user: c.user,
        s_ver: s.ver,
        c_ver: c.ver,
        s_eff: s.eff,
        c_eff: c.eff,
        s_stab: s.stab,
        c_stab: c.stab,
        q_provisional: scored.score,
        q_final: null,
        confidence: scored.confidence,
        advantage: scored.score - wp.baseline_q,
        friction_spans: telemetry.frictionSpans,
        highlight_spans: telemetry.highlightSpans,
        injected_ids: session.injectedIds,
        finalized_at: cancelStatus === 'VOIDED' ? new Date().toISOString() : null,
      });
    }

    // Reset per-turn injected token counter so turns without fresh injection report 0
    if (iwdbInjectedTokens > 0) {
      store.updateSession(conversationId, { lastInjectedTokens: 0 });
    }

    // If voided early cancel, exit cleanly without queueing distillation
    if (cancelStatus === 'VOIDED') {
      return {};
    }

    // 4. Information Gain Gate: queue trajectory-grounded distillation ONLY on real friction or genuine high-complexity breakthroughs
    const isBaseline = store.profile?.mode === 'baseline';
    const hasFriction =
      effectiveTelemetry.errorCount >= 2 ||
      effectiveTelemetry.thrashCount > 0 ||
      effectiveTelemetry.creativeReworkCount >= 2 ||
      effectiveTelemetry.trailingError;
    const hasCleanBreakthrough =
      !hasFriction &&
      effectiveTelemetry.errorCount === 0 &&
      complexity >= 0.55 &&
      scored.score >= 0.84 &&
      effectiveTelemetry.verifyActions > 0;

    if (!isBaseline && (hasFriction || hasCleanBreakthrough) && cancelStatus !== 'PENDING_CANCEL') {
      const kindHint = hasFriction ? 'AVOID' : 'DO';
      const reason = hasFriction
        ? `执行过程出现报错/返修摩擦(${effectiveTelemetry.errorCount}次报错)`
        : `高复杂度大任务零报错突破(暂定分 ${Math.round(scored.score * 100)})`;
      const summary = formatTrajectoryEvidence(effectiveTelemetry);

      store.enqueuePendingDistill({
        episode_id: ep.id,
        conversation_id: conversationId,
        domain: session.domain,
        kind_hint: kindHint,
        reason,
        evidence_summary: summary.slice(0, 220),
      });

      // Only force continuation if user explicitly opted into distillMode="stop-auto"
      if (store.config.distillMode === 'stop-auto' && !continuationActive) {
        return {
          decision: 'continue',
          reason: `[IWDB Auto-Distill] 本轮高价值大任务（${reason}；轨迹：${summary}），仅当能抽象出跨项目方法论时静默调用一次 iwdb_record，否则直接结束。`,
        };
      }
    }

    // Default piggyback/manual mode: ZERO interruption after Stop!
    return {};
  } finally {
    store.close();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  runHookSafe((input) => handleStop(input));
}
