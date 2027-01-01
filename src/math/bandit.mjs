import { clamp, sigmoid } from './evaluator.mjs';

// 90% one-sided Wilson Score Lower Bound (z = 1.645 by default) — prevents 1/1 flukes from becoming GOLDEN.
export function wilsonLowerBound(alpha, beta, z = 1.645) {
  const effN = Math.max(1, alpha + beta);
  const p = alpha / effN;
  const z2 = z * z;
  const denom = 1 + z2 / effN;
  const center = p + z2 / (2 * effN);
  const spread = z * Math.sqrt((p * (1 - p)) / effN + z2 / (4 * effN * effN));
  return clamp((center - spread) / denom, 0, 1);
}

export function estimateTokens(text) {
  const s = String(text || '');
  const cjk = (s.match(/[\u4e00-\u9fff]/g) || []).length;
  const rest = s.length - cjk;
  return Math.ceil(cjk * 1.15 + rest / 3.8);
}

export function computeTagMatchWeight(exp, domain, subTags = [], secondaryDomains = []) {
  const expTags = JSON.parse(exp.tags_json || '[]').map((t) => String(t).toLowerCase());
  const curTags = subTags.map((t) => String(t).toLowerCase());
  const secSet = new Set(secondaryDomains || []);
  let weight =
    exp.domain === domain
      ? 0.7
      : secSet.has(exp.domain)
        ? 0.62
        : exp.scope === 'global' || exp.domain === 'global'
          ? 0.55
          : 0.25;
  if (expTags.length > 0 && curTags.length > 0) {
    const overlap = curTags.filter((t) => expTags.includes(t)).length;
    if (overlap > 0) {
      weight = Math.min(1.0, weight + 0.3 * Math.min(1, overlap / Math.min(2, curTags.length)));
    }
  }
  return Number(clamp(weight, 0.2, 1.0).toFixed(3));
}

function buildFtsQuery(promptText, subTags = []) {
  const raw = `${promptText || ''} ${(subTags || []).join(' ')}`.toLowerCase();
  const terms = new Set();
  const asciiWords = raw.match(/[a-z0-9_-]{2,}/g) || [];
  for (const w of asciiWords.slice(0, 12)) {
    terms.add(`"${w.replace(/"/g, '')}"`);
  }
  const cjkRuns = raw.match(/[\u4e00-\u9fff]{2,}/g) || [];
  for (const run of cjkRuns.slice(0, 8)) {
    if (run.length <= 3) {
      terms.add(`"${run}"`);
    } else {
      for (let i = 0; i < Math.min(run.length - 1, 6); i++) {
        terms.add(`"${run.slice(i, i + 2)}"`);
      }
    }
  }
  return Array.from(terms).slice(0, 14).join(' OR ');
}

function computeDecay(exp, decayLambdaPerDay) {
  if (exp.pinned || exp.state === 'GOLDEN') return 1.0;
  const ref = exp.last_used_at || exp.updated_at || exp.created_at;
  if (!ref) return 1.0;
  const ageDays = Math.max(0, (Date.now() - Date.parse(ref)) / 86400000);
  return Math.exp(-decayLambdaPerDay * ageDays);
}

// Slate Bandit Tiered Retrieval:
// - Exploitation slots: 5-8 proven rules (GOLDEN + high-score ACTIVE), relevance-gated
// - Exploration slots: 1-2 unproven CANDIDATE rules for clean causal validation
// - Hard token budget & session-level deduplication (protects Prompt Cache!)
export function retrieveExperienceSlate(db, { domain, secondaryDomains = [], subTags = [], workspaceHash = '', queryText = '', alreadyInjectedIds = [], mode = 'base', config }) {
  const isT2Light = mode === 't2_light';
  const excluded = new Set(alreadyInjectedIds || []);
  const maxTotalForTurn = isT2Light
    ? Math.min(3, config.t2MaxRules ?? 3)
    : mode === 'base'
      ? config.maxBaseRules
      : config.maxSubtaskDeltaRules;
  const remainingSessionQuota = isT2Light ? maxTotalForTurn : Math.max(0, config.maxSessionTotalRules - excluded.size);
  const slotCap = Math.min(maxTotalForTurn, remainingSessionQuota);
  if (slotCap <= 0) return { selected: [], totalTokens: 0 };

  const tokenBudget = isT2Light
    ? (config.t2TokenBudget ?? 220)
    : mode === 'base'
      ? config.baseTokenBudget
      : Math.max(120, config.totalTokenBudget - excluded.size * 42);

  // Pull FTS5 BM25 scores if query has tokens
  const ftsScoreMap = new Map();
  const ftsQuery = buildFtsQuery(queryText, subTags);
  if (ftsQuery) {
    try {
      const ftsRows = db
        .prepare(`SELECT exp_id, bm25(experiences_fts) AS rank FROM experiences_fts WHERE experiences_fts MATCH ? LIMIT 40`)
        .all(ftsQuery);
      for (const r of ftsRows) {
        // SQLite bm25 is negative (more negative = better match)
        const norm = 1 / (1 + Math.exp(r.rank * 0.4));
        ftsScoreMap.set(r.exp_id, clamp(norm, 0.2, 1.0));
      }
    } catch {
      // Fallback to tag/domain similarity cleanly
    }
  }

  const candidates = db
    .prepare(`
      SELECT * FROM experiences
      WHERE state IN ('GOLDEN', 'ACTIVE', 'CANDIDATE')
        AND (scope != 'workspace' OR workspace_hash = ?)
    `)
    .all(workspaceHash || '');

  const totalExposuresRow = db.prepare(`SELECT COALESCE(SUM(exposures), 0) AS total FROM experiences`).get();
  const totalN = Math.max(1, totalExposuresRow?.total || 1);

  const scoredExploit = [];
  const scoredExplore = [];
  const scoredGlobalPrefs = [];

  const isAllDomains = domain === 'all';
  const secDomains = new Set(Array.isArray(secondaryDomains) ? secondaryDomains : []);
  const SPECIALIZED_3D_TAGS = ['3d-modeling', 'blender', 'sculta', 'rigging', 'rendering'];
  const SPECIALIZED_VIDEO_TAGS = ['video-editing', 'editroom', 'timeline', 'captions', 'grade'];

  for (const exp of candidates) {
    if (excluded.has(exp.id)) continue;

    // Cross-domain personal Taste & Collaboration DNA (global PREFERENCE) gets its own dedicated lightweight slot
    if (exp.kind === 'PREFERENCE' && (exp.scope === 'global' || exp.domain === 'global')) {
      const muPref = exp.alpha / (exp.alpha + exp.beta);
      const decayPref = computeDecay(exp, config.decayLambdaPerDay);
      const pinBoostPref = exp.pinned ? 1.25 : 1.0;
      const rankPref = decayPref * muPref * (exp.severity || 1.0) * pinBoostPref;
      scoredGlobalPrefs.push({
        ...exp,
        relevance: 0.9,
        rankScore: Number(rankPref.toFixed(4)),
        matchWeight: 0.65,
        slotType: 'global_pref',
      });
      continue;
    }

    const expTags = JSON.parse(exp.tags_json || '[]').map((t) => String(t).toLowerCase());
    const curTags = (subTags || []).map((t) => String(t).toLowerCase());
    const tagHits = curTags.filter((t) => expTags.includes(t)).length;

    // Strict specialized-pipeline shield: NEVER inject 3D/Blender or Video/EditRoom rules
    // unless the current turn actually involves 3D or Video (even inside creative UI/writing tasks!)
    if (!isAllDomains && !exp.pinned) {
      const expIs3D = expTags.some((t) => SPECIALIZED_3D_TAGS.includes(t));
      const curIs3D = curTags.some((t) => SPECIALIZED_3D_TAGS.includes(t));
      if (expIs3D && !curIs3D) continue;

      const expIsVideo = expTags.some((t) => SPECIALIZED_VIDEO_TAGS.includes(t));
      const curIsVideo = curTags.some((t) => SPECIALIZED_VIDEO_TAGS.includes(t));
      if (expIsVideo && !curIsVideo) continue;
    }

    const domainMatch =
      exp.scope === 'workspace' && exp.workspace_hash === workspaceHash
        ? 1.0
        : isAllDomains
          ? 0.8
          : exp.domain === domain
            ? 0.85
            : secDomains.has(exp.domain)
              ? 0.78
              : exp.scope === 'global' || exp.domain === 'global'
                ? 0.72
                : 0.08;

    const tagBonus = curTags.length > 0 ? Math.min(0.35, tagHits * 0.20) : 0.05;
    const ftsSim = ftsScoreMap.get(exp.id) || 0;
    const relevance = clamp(0.48 * domainMatch + 0.27 * tagBonus + 0.25 * ftsSim, 0, 1);

    // Relevance gate: never pad slots with irrelevant cross-domain rules!
    if (relevance < config.minRelevanceScore && !exp.pinned) continue;
    if (!isAllDomains && domainMatch < 0.2 && ftsSim < 0.65 && !exp.pinned) continue;

    const mu = exp.alpha / (exp.alpha + exp.beta);
    const ucb = mu + config.ucbC * Math.sqrt(Math.log(totalN + 1) / (exp.exposures + 1));
    const decay = computeDecay(exp, config.decayLambdaPerDay);
    const pinBoost = exp.pinned ? 1.25 : 1.0;
    const goldenBoost = exp.state === 'GOLDEN' ? 1.15 : 1.0;
    const rankScore = relevance * decay * ucb * (exp.severity || 1.0) * pinBoost * goldenBoost;

    const enriched = {
      ...exp,
      relevance: Number(relevance.toFixed(3)),
      rankScore: Number(rankScore.toFixed(4)),
      matchWeight: computeTagMatchWeight(exp, domain, subTags, secondaryDomains),
      slotType: exp.state === 'CANDIDATE' ? 'exploration' : 'exploitation',
    };

    if (exp.state === 'CANDIDATE') {
      scoredExplore.push(enriched);
    } else {
      scoredExploit.push(enriched);
    }
  }

  scoredExploit.sort((a, b) => b.rankScore - a.rankScore);
  scoredExplore.sort((a, b) => b.rankScore - a.rankScore);
  scoredGlobalPrefs.sort((a, b) => b.rankScore - a.rankScore);

  const maxGlobalPrefs = isT2Light ? 1 : Math.min(config.maxGlobalPrefRules ?? 2, 2);
  const maxExplore = isT2Light ? 0 : Math.min(config.maxExplorationSlots, mode === 'base' ? 1 : 1, slotCap);
  const maxExploit = Math.max(1, slotCap - Math.min(maxExplore, scoredExplore.length));

  const selected = [];
  let usedTokens = 28; // header line budget

  const tryAdd = (item, { ignoreSlotCap = false, extraBudget = 0 } = {}) => {
    const line = formatTelegraphRule(item);
    const cost = estimateTokens(line);
    if (!ignoreSlotCap && selected.length >= slotCap) return false;
    if (usedTokens + cost > tokenBudget + extraBudget && selected.length >= 2) return false;
    selected.push({ ...item, telegraph: line, estTokens: cost });
    usedTokens += cost;
    return true;
  };

  for (const item of scoredExploit.slice(0, maxExploit)) {
    tryAdd(item);
  }
  let addedExplore = 0;
  for (const item of scoredExplore) {
    if (addedExplore >= maxExplore) break;
    if (tryAdd(item)) addedExplore++;
  }
  // If exploration slots were unused and more high-relevance proven rules remain, fill up to slotCap
  for (const item of scoredExploit.slice(maxExploit)) {
    if (selected.length >= slotCap) break;
    tryAdd(item);
  }
  // Dedicated cross-domain Taste & Collaboration DNA slots (max 1-2 lightweight lines with dedicated budget)
  let addedPrefs = 0;
  for (const pref of scoredGlobalPrefs) {
    if (addedPrefs >= maxGlobalPrefs) break;
    if (tryAdd(pref, { ignoreSlotCap: true, extraBudget: 140 })) addedPrefs++;
  }

  return { selected, totalTokens: usedTokens };
}

export function formatTelegraphRule(exp) {
  const winPct = Math.round((exp.alpha / (exp.alpha + exp.beta)) * 100);
  const isGlobalPref = exp.kind === 'PREFERENCE' && (exp.scope === 'global' || exp.domain === 'global');
  const badge = isGlobalPref ? '◆' : exp.state === 'GOLDEN' ? '★' : exp.state === 'CANDIDATE' ? '◇' : '●';
  const kindLabel = exp.kind === 'PREFERENCE' ? 'PREF' : exp.kind;
  const verifyPart = exp.verify ? ` | 验: ${exp.verify}` : '';
  return `- ${badge}${kindLabel}(${winPct}%)[${exp.id}]: ${exp.when_condition} -> ${exp.rule}${verifyPart}`;
}

/**
 * Credit-split & clip single-turn advantage before adding to lift_sum.
 * Prevents a single bad turn (e.g., Q=0.20 vs baseline=0.71) from hitting all co-injected
 * innocent rules with the full raw -0.50 penalty ("collective punishment").
 */
export function computeAttributedLift(advantage, matchWeight, kEff, config = {}) {
  const bound = config.liftClipBound ?? 0.25;
  const clipped = clamp(Number(advantage) || 0, -bound, bound);
  const weight = clamp(Number(matchWeight) || 1.0, 0.2, 1.5);
  return clipped * (weight / Math.sqrt(Math.max(1, Number(kEff) || 1)));
}

/**
 * Dual-gate automatic quarantine check:
 * Requires sufficient exposures + independent sessions + negative attributed lift + low win rate (<45%).
 * Built-in seeds and global user PREFERENCE rules carry stricter protection thresholds.
 */
export function shouldQuarantineExperience(exp, { exposures, sessions, meanLift, meanWin }, config = {}) {
  if (!exp || exp.pinned) return false;
  const isProtected = exp.origin === 'builtin_seed' || exp.kind === 'PREFERENCE';
  const minExp = isProtected
    ? (config.quarantineProtectedMinExposures ?? 12)
    : (config.quarantineMinExposures ?? 8);
  const minSess = isProtected
    ? (config.quarantineProtectedMinSessions ?? 4)
    : (config.quarantineMinSessions ?? 3);
  const liftThresh = isProtected
    ? (config.quarantineProtectedLiftThreshold ?? -0.10)
    : (config.quarantineLiftThreshold ?? -0.08);
  const winMax = isProtected
    ? (config.quarantineProtectedWinMax ?? 0.42)
    : (config.quarantineWinMax ?? 0.45);

  return exposures >= minExp && sessions >= minSess && meanLift < liftThresh && meanWin < winMax;
}

// Updates Bandit posterior (alpha, beta), independent session count, Lift, rework penalty, and enforces state transitions.
export function updateBanditAfterEpisode(db, { episode, qFinal, confidence, baselineQ, isExplicit, isRework = false, config }) {
  const injectedIds = JSON.parse(episode.injected_ids_json || '[]');
  if (injectedIds.length === 0) {
    return { updatedIds: [], snapshots: [], promotions: [], quarantines: [] };
  }

  const advantage = qFinal - baselineQ;
  let reward = sigmoid(config.advantageKappa * advantage);
  // Couple rework signal into credit assignment: rules present during a reworked task cannot earn high reward
  if (isRework) {
    reward = Math.min(reward, 0.28);
  }
  const eta = isExplicit ? config.etaExplicit : config.etaImplicit;
  const subTags = JSON.parse(episode.sub_tags_json || '[]');
  const secondaryDomains = JSON.parse(episode.secondary_domains_json || '[]');

  const snapshots = [];
  const updatedIds = [];
  const promotions = [];
  const quarantines = [];
  const now = new Date().toISOString();

  const kEff = Math.max(1, injectedIds.length);

  for (const expId of injectedIds) {
    const exp = db.prepare(`SELECT * FROM experiences WHERE id = ?`).get(expId);
    if (!exp || exp.state === 'ARCHIVED') continue;

    snapshots.push({
      id: exp.id,
      state: exp.state,
      alpha: exp.alpha,
      beta: exp.beta,
      exposures: exp.exposures,
      independent_sessions: exp.independent_sessions,
      session_ids_json: exp.session_ids_json,
      lift_sum: exp.lift_sum,
      lift_count: exp.lift_count,
      pinned: exp.pinned,
    });

    const matchWeight = computeTagMatchWeight(exp, episode.domain, subTags, secondaryDomains);
    const step = eta * clamp(confidence, 0.15, 1.0) * (matchWeight / Math.sqrt(kEff));
    const attributedLift = computeAttributedLift(advantage, matchWeight, kEff, config);

    const newAlpha = exp.alpha + step * reward;
    const newBeta = exp.beta + step * (1 - reward);
    const newExposures = exp.exposures + 1;
    const sessionSet = new Set(JSON.parse(exp.session_ids_json || '[]'));
    sessionSet.add(episode.conversation_id);
    const newSessions = sessionSet.size;
    const newLiftSum = exp.lift_sum + attributedLift;
    const newLiftCount = exp.lift_count + 1;
    const meanLift = newLiftSum / newLiftCount;
    const meanWin = newAlpha / (newAlpha + newBeta);
    const wlb = wilsonLowerBound(newAlpha, newBeta, config.wilsonZ);

    let nextState = exp.state;
    if (!exp.pinned) {
      // Dual-gate automatic quarantine (protects healthy rules from collective-punishment wipeouts!)
      if (shouldQuarantineExperience(exp, { exposures: newExposures, sessions: newSessions, meanLift, meanWin }, config)) {
        nextState = 'ARCHIVED';
        quarantines.push({ id: exp.id, title: exp.title, meanLift: Number(meanLift.toFixed(3)), meanWin: Number(meanWin.toFixed(3)) });
      } else if (exp.state === 'CANDIDATE' && newSessions >= config.activeMinSessions && meanWin >= config.activeMeanMin) {
        nextState = 'ACTIVE';
        promotions.push({ id: exp.id, title: exp.title, from: 'CANDIDATE', to: 'ACTIVE' });
      } else if (exp.state === 'ACTIVE' && newSessions >= config.goldenMinSessions && wlb >= config.goldenWilsonMin) {
        nextState = 'GOLDEN';
        promotions.push({ id: exp.id, title: exp.title, from: 'ACTIVE', to: 'GOLDEN', wilson: Number(wlb.toFixed(3)) });
      }
    }

    db.prepare(`
      UPDATE experiences
      SET state = ?, alpha = ?, beta = ?, exposures = ?, independent_sessions = ?,
          session_ids_json = ?, lift_sum = ?, lift_count = ?, last_used_at = ?, updated_at = ?
      WHERE id = ?
    `).run(
      nextState,
      Number(newAlpha.toFixed(4)),
      Number(newBeta.toFixed(4)),
      newExposures,
      newSessions,
      JSON.stringify(Array.from(sessionSet).slice(-50)),
      Number(newLiftSum.toFixed(4)),
      newLiftCount,
      now,
      now,
      exp.id,
    );
    updatedIds.push(exp.id);
  }

  // Enforce hard GOLDEN cap (rotate lowest Wilson lower bound unpinned rule back to ACTIVE)
  const goldens = db.prepare(`SELECT * FROM experiences WHERE state = 'GOLDEN'`).all();
  if (goldens.length > config.maxGoldenRules) {
    const unpinned = goldens
      .filter((g) => !g.pinned)
      .map((g) => ({ ...g, wlb: wilsonLowerBound(g.alpha, g.beta, config.wilsonZ) }))
      .sort((a, b) => a.wlb - b.wlb);
    const excess = goldens.length - config.maxGoldenRules;
    for (const drop of unpinned.slice(0, excess)) {
      db.prepare(`UPDATE experiences SET state = 'ACTIVE', updated_at = ? WHERE id = ?`).run(now, drop.id);
    }
  }

  return { updatedIds, snapshots, promotions, quarantines, advantage: Number(advantage.toFixed(4)), reward: Number(reward.toFixed(4)) };
}

// Fully automatic self-cleaning hygiene:
// 1) Cold-bench auto-prune: retires unpinned non-seed CANDIDATE rules with 0 exposures after N same-domain T3 episodes.
// 2) Active pool soft cap per domain: prevents experience library dilution by retiring weakest CANDIDATE when full.
// 3) Global PREFERENCE Taste DNA cap: retains only the top 5 sharpest cross-domain user preferences.
export function runLibraryHygiene(db, { domain = null, config = {} } = {}) {
  const now = new Date().toISOString();
  const coldTurns = Math.max(4, Number(config.coldCandidateDomainTurns ?? 12));
  const maxActivePerDomain = Math.max(6, Number(config.maxActivePerDomain ?? 14));
  const maxGlobalPrefs = Math.max(2, Number(config.maxGlobalPrefsInLibrary ?? 5));
  const archived = [];

  // 1. Cold-bench auto-prune (0 exposures after >= coldTurns subsequent same-domain T3 episodes)
  const coldCandidates = db
    .prepare(`
      SELECT * FROM experiences
      WHERE state = 'CANDIDATE' AND pinned = 0 AND origin != 'seed' AND exposures = 0
        AND NOT (kind = 'PREFERENCE' AND (scope = 'global' OR domain = 'global'))
    `)
    .all();

  for (const exp of coldCandidates) {
    const cntRow = db
      .prepare(`
        SELECT COUNT(*) AS cnt FROM episodes
        WHERE cancel_status != 'VOIDED' AND created_at > ?
          AND (domain = ? OR secondary_domains_json LIKE ?)
      `)
      .get(exp.created_at, exp.domain, `%"${exp.domain}"%`);
    if (Number(cntRow?.cnt || 0) >= coldTurns) {
      const note = `[自动淘汰: 冷板凳${cntRow.cnt}轮零曝光]`;
      const nextRat = exp.rationale ? `${exp.rationale} ${note}`.slice(0, 260) : note;
      db.prepare(`UPDATE experiences SET state = 'ARCHIVED', rationale = ?, updated_at = ? WHERE id = ?`).run(nextRat, now, exp.id);
      archived.push({ id: exp.id, reason: 'cold_bench_zero_exposure' });
    }
  }

  // 2. Per-domain active+candidate pool cap (keeps only the sharpest rules active)
  const domainsToCheck = domain && ['coding', 'creative', 'product'].includes(domain) ? [domain] : ['coding', 'creative', 'product'];
  for (const dom of domainsToCheck) {
    const pool = db
      .prepare(`
        SELECT * FROM experiences
        WHERE domain = ? AND state IN ('ACTIVE', 'CANDIDATE')
          AND NOT (kind = 'PREFERENCE' AND (scope = 'global' OR domain = 'global'))
      `)
      .all(dom);
    if (pool.length > maxActivePerDomain) {
      const evictable = pool
        .filter((e) => !e.pinned && e.origin !== 'seed' && e.state === 'CANDIDATE')
        .sort((a, b) => {
          const scoreA = a.lift_count > 0 ? a.lift_sum / a.lift_count : (a.alpha / (a.alpha + a.beta)) - 0.6;
          const scoreB = b.lift_count > 0 ? b.lift_sum / b.lift_count : (b.alpha / (b.alpha + b.beta)) - 0.6;
          if (scoreA !== scoreB) return scoreA - scoreB;
          return String(a.updated_at).localeCompare(String(b.updated_at));
        });
      const excess = pool.length - maxActivePerDomain;
      for (const drop of evictable.slice(0, excess)) {
        const note = `[自动淘汰: 领域活跃池上限${maxActivePerDomain}]`;
        const nextRat = drop.rationale ? `${drop.rationale} ${note}`.slice(0, 260) : note;
        db.prepare(`UPDATE experiences SET state = 'ARCHIVED', rationale = ?, updated_at = ? WHERE id = ?`).run(nextRat, now, drop.id);
        archived.push({ id: drop.id, reason: 'domain_pool_cap' });
      }
    }
  }

  // 3. Global PREFERENCE Taste DNA cap (max 5 sharpest cross-domain preferences)
  const globalPrefs = db
    .prepare(`
      SELECT * FROM experiences
      WHERE kind = 'PREFERENCE' AND (scope = 'global' OR domain = 'global')
        AND state IN ('GOLDEN', 'ACTIVE', 'CANDIDATE')
    `)
    .all();
  if (globalPrefs.length > maxGlobalPrefs) {
    const evictable = globalPrefs
      .filter((e) => !e.pinned)
      .sort((a, b) => {
        const wa = a.alpha / (a.alpha + a.beta);
        const wb = b.alpha / (b.alpha + b.beta);
        if (wa !== wb) return wa - wb;
        return String(a.updated_at).localeCompare(String(b.updated_at));
      });
    const excess = globalPrefs.length - maxGlobalPrefs;
    for (const drop of evictable.slice(0, excess)) {
      const note = `[自动淘汰: 跨领域偏好上限${maxGlobalPrefs}]`;
      const nextRat = drop.rationale ? `${drop.rationale} ${note}`.slice(0, 260) : note;
      db.prepare(`UPDATE experiences SET state = 'ARCHIVED', rationale = ?, updated_at = ? WHERE id = ?`).run(nextRat, now, drop.id);
      archived.push({ id: drop.id, reason: 'global_pref_cap' });
    }
  }

  return archived;
}
