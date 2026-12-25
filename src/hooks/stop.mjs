import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { IwdbStore } from '../db/store.mjs';
import { detectDomain } from '../math/domain.mjs';
import { extractTurnTelemetry, readTranscriptDelta } from '../math/telemetry.mjs';
import {
  classifyTurnPost,
  classifyTurnPre,
  computeComplexity,
  computeSubScores,
  computeWeightedGeometricScore,
} from '../math/evaluator.mjs';
import { parseExplicitPrefixFeedback, stripLeadingFeedbackClause } from '../math/feedback.mjs';
import { runHookSafe } from './common.mjs';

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

    const post = classifyTurnPost(telemetry, domainInfo, preFromSession, store.config, session);
    store.incrementTierCount(post.tier);

    // Clear per-turn transient pre-turn flags so next turn starts fresh
    const mergedTags = Array.from(new Set([...session.subTags, ...domainInfo.subTags]));
    session = store.updateSession(conversationId, {
      domain: post.shouldScore ? domainInfo.domain : session.domain,
      subTags: post.shouldScore ? mergedTags : session.subTags,
      lastTurnReason: '',
      lastTurnIsMeta: false,
      lastTurnIsFeedbackOnly: false,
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

    const complexity = computeComplexity(telemetry, {
      hasSignal: telemetry.frictionSpans.length > 0 || telemetry.highlightSpans.length > 0,
      isHeavyIntent: domainInfo.isHeavyIntent,
    });

    const wp = store.getWeightProfile(session.domain);
    const baseWeights = { user: wp.w_user, ver: wp.w_ver, eff: wp.w_eff, stab: wp.w_stab };

    const { s, c } = computeSubScores(telemetry, session.domain, {
      terminationReason,
      cancelStatus,
      consecutiveRefinements: session.consecutive_refinements || 0,
    });
    const scored = computeWeightedGeometricScore(s, c, baseWeights);

    // Monotonic turn index for this session (never collides even after deleting/archiving old rows)
    const maxTurnRow = store.db.prepare(`SELECT COALESCE(MAX(turn_index), 0) AS max_turn FROM episodes WHERE conversation_id = ?`).get(conversationId);
    const turnIndex = Number(maxTurnRow?.max_turn || 0) + 1;

    const hookLatencyMs = Number((performance.now() - t0).toFixed(2));
    const iwdbInjectedTokens = Number(session.last_injected_tokens || 0);
    const ep = store.insertEpisode({
      conversation_id: conversationId,
      turn_index: turnIndex,
      workspace_hash: session.workspace_hash,
      domain: session.domain,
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

    // Reset per-turn injected token counter so turns without fresh injection report 0
    if (iwdbInjectedTokens > 0) {
      store.updateSession(conversationId, { lastInjectedTokens: 0 });
    }

    // If voided early cancel, exit cleanly without queueing distillation
    if (cancelStatus === 'VOIDED') {
      return {};
    }

    // 4. Information Gain Gate: queue pending distillation ONLY for high-friction or high-value tasks (never on baseline slots)
    const isBaseline = store.profile?.mode === 'baseline';
    const hasFriction = telemetry.frictionSpans.length > 0 || telemetry.trailingError || telemetry.errorCount >= 2;
    const hasCleanWin = telemetry.highlightSpans.length > 0 && complexity >= 0.45;
    const highValue = hasFriction || hasCleanWin || complexity >= 0.58;

    if (!isBaseline && highValue && cancelStatus !== 'PENDING_CANCEL') {
      const kindHint = hasFriction ? 'AVOID' : 'DO';
      const reason = hasFriction
        ? `检测到局部摩擦(${telemetry.frictionSpans.map((f) => f.type).join(',') || '报错'})`
        : `高复杂度大任务高质量交付(暂定分 ${Math.round(scored.score * 100)})`;
      const summary = hasFriction
        ? JSON.stringify(telemetry.frictionSpans.slice(0, 3))
        : JSON.stringify(telemetry.highlightSpans.slice(0, 2));

      store.enqueuePendingDistill({
        episode_id: ep.id,
        conversation_id: conversationId,
        domain: session.domain,
        kind_hint: kindHint,
        reason,
        evidence_summary: summary.slice(0, 200),
      });

      // Only force continuation if user explicitly opted into distillMode="stop-auto"
      if (store.config.distillMode === 'stop-auto' && !continuationActive) {
        return {
          decision: 'continue',
          reason: `[IWDB Auto-Distill] 本轮高价值大任务（${reason}），请静默调用一次 MCP iwdb_record 沉淀 1 条结构化 ${kindHint} 经验后结束。`,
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
