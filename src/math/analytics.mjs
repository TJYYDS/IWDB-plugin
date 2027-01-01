import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { wilsonLowerBound } from './bandit.mjs';
import { listProfilesWithSummary } from '../db/profiles.mjs';

function avg(arr) {
  if (!arr.length) return null;
  return arr.reduce((a, b) => a + b, 0) / arr.length;
}

function round(val, digits = 3) {
  if (val === null || val === undefined || Number.isNaN(val)) return null;
  return Number(val.toFixed(digits));
}

function pctDelta(early, recent) {
  if (early === null || recent === null || Math.abs(early) < 1e-6) return null;
  return round(((recent - early) / early) * 100, 1);
}

const REWORK_FEEDBACK_SOURCES = new Set([
  'explicit_--',
  'retro_--',
  'implicit_correction',
  'implicit_concession_neg',
  'implicit_refinement',
  'implicit_concession_refine',
  'cancel_ai_fault',
]);

// Pure User-Centric Rework Rate:
// Silence or "looks good" ALWAYS means 0% rework (clean one-shot delivery).
// Internal mid-turn test/tool errors before delivery are normal debugging (already captured by Q_geo / S_stab
// and the error_count column), NOT delivery rework!
// An episode counts as Rework ONLY when the user pushes back (correction, refinement, --, low NL score, or AI-fault cancel).
export function isReworkEpisode(ep, fb = null) {
  if (!ep) return false;
  if (ep.cancel_status === 'AI_FAULT') return true;
  if (fb) {
    if (REWORK_FEEDBACK_SOURCES.has(fb.source)) return true;
    if (fb.source === 'nl_score' && Number(fb.polarity) < 0) return true;
  }
  return false;
}

export function buildDashboardAnalytics(store, { domain = 'all', rangeDays = 0 } = {}) {
  const domainFilter = ['coding', 'creative', 'product'].includes(domain) ? domain : null;
  const clauses = ["cancel_status != 'VOIDED'"];
  const params = [];

  if (domainFilter) {
    clauses.push('(domain = ? OR secondary_domains_json LIKE ?)');
    params.push(domainFilter, `%"${domainFilter}"%`);
  }
  if (rangeDays && Number(rangeDays) > 0) {
    const cutoff = new Date(Date.now() - Number(rangeDays) * 86400000).toISOString();
    clauses.push('created_at >= ?');
    params.push(cutoff);
  }

  const episodesAsc = store.db
    .prepare(`SELECT * FROM episodes WHERE ${clauses.join(' AND ')} ORDER BY created_at ASC, rowid ASC LIMIT 200`)
    .all(...params);

  // Attach latest non-undone feedback source per episode
  const fbRows = store.db
    .prepare(`SELECT episode_id, source, polarity, confidence FROM feedback_events WHERE undone = 0 ORDER BY created_at DESC, rowid DESC`)
    .all();
  const fbMap = new Map();
  for (const r of fbRows) {
    if (!fbMap.has(r.episode_id)) fbMap.set(r.episode_id, r);
  }

  const totalEp = episodesAsc.length;
  const scores = episodesAsc.map((e) => Number(e.q_final ?? e.q_provisional ?? 0));
  const durations = episodesAsc.map((e) => Number(e.duration_sec || 0));
  const totalTokensArr = episodesAsc.map((e) => Number(e.total_tokens || 0));
  const cacheRatios = episodesAsc.map((e) => Number(e.cache_ratio || 0));
  const iwdbTokensArr = episodesAsc.map((e) => Number(e.iwdb_injected_tokens || 0));
  const hookLatArr = episodesAsc.map((e) => Number(e.hook_latency_ms || 0)).filter((v) => v > 0);

  const isRework = (e) => isReworkEpisode(e, fbMap.get(e.id) || null);
  const isOneShot = (e) => !isRework(e);

  const reworkRate = totalEp > 0 ? episodesAsc.filter(isRework).length / totalEp : null;
  const oneShotRate = reworkRate !== null ? 1 - reworkRate : null;
  const firstPassRate = oneShotRate;
  const repeatFrictionRate = reworkRate;
  const avgQuality = avg(scores);
  const avgDurationSec = avg(durations);
  const avgTotalTokens = avg(totalTokensArr);
  const avgCacheRatio = avg(cacheRatios);
  const avgIwdbTokens = avg(iwdbTokensArr);
  const sumTokens = totalTokensArr.reduce((a, b) => a + b, 0);
  const sumIwdbTokens = iwdbTokensArr.reduce((a, b) => a + b, 0);
  const iwdbOverheadPct = sumTokens > 0 ? (sumIwdbTokens / sumTokens) * 100 : null;
  const avgHookLatencyMs = avg(hookLatArr);

  // Early vs Recent half growth comparison (verifiable progression for testers!)
  let growth = {
    available: false,
    earlyCount: 0,
    recentCount: 0,
    qualityDeltaPts: null,
    reworkDeltaPts: null,
    firstPassDeltaPts: null,
    frictionDeltaPts: null,
    durationDeltaPct: null,
    tokensDeltaPct: null,
    cacheDeltaPts: null,
  };
  if (totalEp >= 4) {
    const mid = Math.floor(totalEp / 2);
    const early = episodesAsc.slice(0, mid);
    const recent = episodesAsc.slice(mid);
    const earlyQ = avg(early.map((e) => Number(e.q_final ?? e.q_provisional ?? 0)));
    const recentQ = avg(recent.map((e) => Number(e.q_final ?? e.q_provisional ?? 0)));
    const earlyRework = early.filter(isRework).length / early.length;
    const recentRework = recent.filter(isRework).length / recent.length;
    const earlyFp = 1 - earlyRework;
    const recentFp = 1 - recentRework;
    const earlyDur = avg(early.map((e) => Number(e.duration_sec || 0)));
    const recentDur = avg(recent.map((e) => Number(e.duration_sec || 0)));
    const earlyTok = avg(early.map((e) => Number(e.total_tokens || 0)));
    const recentTok = avg(recent.map((e) => Number(e.total_tokens || 0)));
    const earlyCache = avg(early.map((e) => Number(e.cache_ratio || 0)));
    const recentCache = avg(recent.map((e) => Number(e.cache_ratio || 0)));

    const reworkDelta = round((recentRework - earlyRework) * 100, 1);
    growth = {
      available: true,
      earlyCount: early.length,
      recentCount: recent.length,
      qualityDeltaPts: round((recentQ - earlyQ) * 100, 1),
      reworkDeltaPts: reworkDelta,
      firstPassDeltaPts: round((recentFp - earlyFp) * 100, 1),
      frictionDeltaPts: reworkDelta,
      durationDeltaPct: pctDelta(earlyDur, recentDur),
      tokensDeltaPct: pctDelta(earlyTok, recentTok),
      cacheDeltaPts: round((recentCache - earlyCache) * 100, 1),
    };
  }

  // Time series with 5-turn rolling moving average
  const series = episodesAsc.map((e, idx) => {
    const q = Number(e.q_final ?? e.q_provisional ?? 0);
    const winStart = Math.max(0, idx - 4);
    const windowScores = scores.slice(winStart, idx + 1);
    const ma5 = avg(windowScores);
    const fb = fbMap.get(e.id) || null;
    return {
      idx: idx + 1,
      id: e.id,
      createdAt: e.created_at,
      dateShort: String(e.created_at || '').slice(5, 16).replace('T', ' '),
      domain: e.domain,
      secondaryDomains: JSON.parse(e.secondary_domains_json || '[]'),
      quality: round(q * 100, 1),
      ma5: round(ma5 * 100, 1),
      durationSec: round(Number(e.duration_sec || 0), 1),
      inputTokens: Number(e.input_tokens || 0),
      cacheReadTokens: Number(e.cache_read_tokens || 0),
      outputTokens: Number(e.output_tokens || 0),
      totalTokens: Number(e.total_tokens || 0),
      cachePct: round(Number(e.cache_ratio || 0) * 100, 1),
      iwdbTokens: Number(e.iwdb_injected_tokens || 0),
      hookLatencyMs: round(Number(e.hook_latency_ms || 0), 1),
      toolCount: Number(e.tool_count || 0),
      errorCount: Number(e.error_count || 0),
      thrashCount: Number(e.thrash_count || 0) + Number(e.creative_rework_count || 0),
      verifyActions: Number(e.verify_actions || 0),
      injectedCount: JSON.parse(e.injected_ids_json || '[]').length,
      reworked: isRework(e),
      feedbackSource: fb ? fb.source : e.cancel_status === 'AI_FAULT' ? 'cancel_ai_fault' : 'none',
      feedbackPolarity: fb ? fb.polarity : 0,
      modelName: e.model_name || '',
      subScores: {
        user: round(Number(e.s_user || 0) * 100, 0),
        ver: round(Number(e.s_ver || 0) * 100, 0),
        eff: round(Number(e.s_eff || 0) * 100, 0),
        stab: round(Number(e.s_stab || 0) * 100, 0),
      },
      promptPreview: String(e.user_prompt || '').replace(/\s+/g, ' ').slice(0, 64),
    };
  });

  // Per-experience rework rate telemetry (shows which rules actually suppress rework!)
  const expReworkMap = new Map();
  for (const e of episodesAsc) {
    const rw = isRework(e) ? 1 : 0;
    const ids = JSON.parse(e.injected_ids_json || '[]');
    for (const id of ids) {
      const cur = expReworkMap.get(id) || { total: 0, rework: 0 };
      cur.total += 1;
      cur.rework += rw;
      expReworkMap.set(id, cur);
    }
  }

  // Experience inventory & Bandit stats
  const expRows = store.db
    .prepare(`SELECT * FROM experiences ORDER BY state = 'GOLDEN' DESC, pinned DESC, (alpha / (alpha + beta)) DESC, updated_at DESC`)
    .all();

  const stateCounts = { GOLDEN: 0, ACTIVE: 0, CANDIDATE: 0, ARCHIVED: 0 };
  const experiences = expRows.map((e) => {
    if (stateCounts[e.state] !== undefined) stateCounts[e.state]++;
    const winRate = e.alpha / (e.alpha + e.beta);
    const wlb = wilsonLowerBound(e.alpha, e.beta, store.config.wilsonZ);
    const lift = e.lift_count > 0 ? e.lift_sum / e.lift_count : null;
    const rwStat = expReworkMap.get(e.id);
    const expReworkPct = rwStat && rwStat.total > 0 ? round((rwStat.rework / rwStat.total) * 100, 1) : null;
    return {
      id: e.id,
      kind: e.kind,
      scope: e.scope,
      domain: e.domain,
      tags: JSON.parse(e.tags_json || '[]'),
      title: e.title,
      when: e.when_condition,
      rule: e.rule,
      verify: e.verify || '',
      origin: e.origin,
      state: e.state,
      pinned: Boolean(e.pinned),
      winPct: round(winRate * 100, 1),
      wilsonPct: round(wlb * 100, 1),
      lift: lift !== null ? round(lift, 3) : null,
      reworkPct: expReworkPct,
      exposures: e.exposures,
      sessions: e.independent_sessions,
      updatedAt: e.updated_at,
    };
  });

  // 3-domain AHP prior vs current adaptive weights & breakdown
  const wpRows = store.db.prepare(`SELECT * FROM weight_profiles ORDER BY domain`).all();
  const domainProfiles = wpRows.map((w) => {
    const prior = store.config.ahpPriors[w.domain]?.weights || { user: w.w_user, ver: w.w_ver, eff: w.w_eff, stab: w.w_stab };
    const cr = store.config.ahpPriors[w.domain]?.cr ?? 0.007;
    const domEps = episodesAsc.filter((e) => e.domain === w.domain);
    return {
      domain: w.domain,
      ahpPrior: prior,
      currentWeights: { user: w.w_user, ver: w.w_ver, eff: w.w_eff, stab: w.w_stab },
      cr,
      baselineQ: round(w.baseline_q * 100, 1),
      labeledSamples: w.sample_count,
      targetSamples: store.config.weightAdaptationMinSamples,
      adaptiveActive: w.sample_count >= store.config.weightAdaptationMinSamples,
      episodeCount: domEps.length,
      avgQuality: domEps.length > 0 ? round(avg(domEps.map((e) => Number(e.q_final ?? e.q_provisional))) * 100, 1) : null,
      avgDurationSec: domEps.length > 0 ? round(avg(domEps.map((e) => Number(e.duration_sec || 0))), 1) : null,
      avgTotalTokens: domEps.length > 0 ? Math.round(avg(domEps.map((e) => Number(e.total_tokens || 0)))) : null,
    };
  });

  const pendingCount = store.db.prepare(`SELECT COUNT(*) AS cnt FROM pending_distill WHERE status IN ('pending', 'deferred')`).get().cnt;
  const undo = store.getUndoPreview();
  const storage = store.getStorageHealth();
  const trashedEpisodes = store.listTrashedEpisodes();
  const trashedExperiences = store.listTrashedExperiences();
  const archives = store.db
    .prepare(`SELECT * FROM episode_archives ORDER BY period DESC, domain ASC LIMIT 24`)
    .all()
    .map((a) => ({
      period: a.period,
      domain: a.domain,
      episodeCount: a.episode_count,
      avgQuality: a.episode_count > 0 ? round((a.sum_quality / a.episode_count) * 100, 1) : null,
      firstPassPct: a.episode_count > 0 ? round((a.first_pass_count / a.episode_count) * 100, 1) : null,
      avgDurationSec: a.episode_count > 0 ? round(a.sum_duration_sec / a.episode_count, 1) : null,
      avgTotalTokens: a.episode_count > 0 ? Math.round(a.sum_total_tokens / a.episode_count) : 0,
      avgCachePct: a.episode_count > 0 ? round((a.sum_cache_ratio / a.episode_count) * 100, 1) : null,
      archivedAt: a.archived_at,
    }));
  const profileOverview = listProfilesWithSummary(store.overrideDataDir);

  return {
    generatedAt: new Date().toISOString(),
    activeProfile: store.profile,
    profiles: profileOverview.profiles,
    maxProfiles: profileOverview.maxProfiles,
    settings: {
      enabled: store.config.enabled !== false,
      exportDir: store.config.exportDir,
      dashboardOnboardingSeen: Boolean(store.config.dashboardOnboardingSeen),
      downloadsDir: path.join(os.homedir(), 'Downloads'),
      desktopDir: path.join(os.homedir(), 'Desktop'),
    },
    filter: { domain: domainFilter || 'all', rangeDays: Number(rangeDays || 0) },
    summary: {
      totalEpisodes: totalEp,
      archivedEpisodes: storage.archivedEpisodes,
      avgQuality: avgQuality !== null ? round(avgQuality * 100, 1) : null,
      reworkPct: reworkRate !== null ? round(reworkRate * 100, 1) : null,
      oneShotPct: oneShotRate !== null ? round(oneShotRate * 100, 1) : null,
      firstPassPct: firstPassRate !== null ? round(firstPassRate * 100, 1) : null,
      repeatFrictionPct: repeatFrictionRate !== null ? round(repeatFrictionRate * 100, 1) : null,
      avgDurationSec: round(avgDurationSec, 1),
      avgTotalTokens: avgTotalTokens !== null ? Math.round(avgTotalTokens) : null,
      avgCachePct: avgCacheRatio !== null ? round(avgCacheRatio * 100, 1) : null,
      avgIwdbTokens: avgIwdbTokens !== null ? Math.round(avgIwdbTokens) : 0,
      iwdbOverheadPct: round(iwdbOverheadPct, 2),
      avgHookLatencyMs: round(avgHookLatencyMs, 1),
      stateCounts,
      pendingRetrospectives: pendingCount,
      undoAvailable: undo.latest.available,
    },
    undo,
    storage,
    trashedEpisodes,
    trashedExperiences,
    archives,
    growth,
    series,
    domainProfiles,
    experiences,
    paths: {
      experiencesDir: store.paths.experiencesDir,
      configPath: store.paths.configPath,
    },
  };
}

// Exports a privacy-safe benchmark CSV/JSON report (strips prompt text, workspace paths, and IDs) for sharing test results!
export function exportBenchmarkReport(store, { format = 'csv', domain = 'all', rangeDays = 0, cwd = process.cwd() } = {}) {
  const data = buildDashboardAnalytics(store, { domain, rangeDays });
  const dateStr = new Date().toISOString().slice(0, 10);
  const ext = format === 'json' ? 'json' : 'csv';
  const baseDir = store.config.exportDir || path.resolve(cwd, store.config.exportDefaultDir || 'iwdb-exports');
  const outPath = path.resolve(baseDir, `iwdb-benchmark-${store.profile?.id || 'default'}-${data.filter.domain}-${dateStr}.${ext}`);
  fs.mkdirSync(path.dirname(outPath), { recursive: true });

  if (ext === 'json') {
    const sanitized = {
      format: 'iwdb-benchmark/v1',
      generatedAt: data.generatedAt,
      filter: data.filter,
      summary: data.summary,
      growth: data.growth,
      domainProfiles: data.domainProfiles,
      // Strictly numeric telemetry only (no prompts, no paths, no conversation IDs)
      series: data.series.map(({ promptPreview, id, ...metrics }) => metrics),
    };
    const tmp = `${outPath}.tmp.${process.pid}`;
    fs.writeFileSync(tmp, JSON.stringify(sanitized, null, 2) + '\n', 'utf8');
    fs.renameSync(tmp, outPath);
  } else {
    const header = [
      'idx',
      'date',
      'domain',
      'quality_score',
      'ma5_quality',
      'duration_sec',
      'total_tokens',
      'input_tokens',
      'cache_read_tokens',
      'output_tokens',
      'cache_hit_pct',
      'iwdb_injected_tokens',
      'hook_latency_ms',
      'tool_count',
      'error_count',
      'rework_count',
      'verify_actions',
      'injected_rules',
      'feedback_source',
    ].join(',');
    const rows = data.series.map((s) =>
      [
        s.idx,
        s.dateShort,
        s.domain,
        s.quality,
        s.ma5,
        s.durationSec,
        s.totalTokens,
        s.inputTokens,
        s.cacheReadTokens,
        s.outputTokens,
        s.cachePct,
        s.iwdbTokens,
        s.hookLatencyMs,
        s.toolCount,
        s.errorCount,
        s.thrashCount,
        s.verifyActions,
        s.injectedCount,
        s.feedbackSource,
      ].join(','),
    );
    const tmp = `${outPath}.tmp.${process.pid}`;
    fs.writeFileSync(tmp, [header, ...rows].join('\n') + '\n', 'utf8');
    fs.renameSync(tmp, outPath);
  }

  return {
    ok: true,
    outputPath: outPath,
    format: ext,
    episodeCount: data.series.length,
    summary: data.summary,
    growth: data.growth,
  };
}
