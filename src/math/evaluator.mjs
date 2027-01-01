// Core IWDB Mathematical Evaluation Engine:
// - Concave exponential saturation Complexity Gate C(tau)
// - Objective AHP principal eigenvector solver & consistency ratio (CR) checker
// - Confidence-weighted renormalization + M1 Weighted Geometric Mean Q_geo(tau)
// - Bayesian shrinkage weight calibration after >= 20 real labeled big tasks

const RI_TABLE = { 1: 0, 2: 0, 3: 0.58, 4: 0.90, 5: 1.12, 6: 1.24 };

export function clamp(x, min = 0, max = 1) {
  return Math.max(min, Math.min(max, x));
}

export function saturate(x, tau) {
  if (x <= 0) return 0;
  return 1 - Math.exp(-x / Math.max(1e-6, tau));
}

export function sigmoid(z) {
  return 1 / (1 + Math.exp(-z));
}

// Solves AHP pairwise comparison matrix via power iteration and checks Saaty Consistency Ratio (CR < 0.1).
export function computeAhpWeights(matrix, labels = ['user', 'ver', 'eff', 'stab']) {
  const n = matrix.length;
  let w = Array(n).fill(1 / n);
  for (let iter = 0; iter < 200; iter++) {
    const nw = Array(n).fill(0);
    for (let i = 0; i < n; i++) {
      let sum = 0;
      for (let j = 0; j < n; j++) sum += matrix[i][j] * w[j];
      nw[i] = sum;
    }
    const norm = nw.reduce((a, b) => a + b, 0) || 1;
    w = nw.map((v) => v / norm);
  }

  let lambdaMax = 0;
  for (let i = 0; i < n; i++) {
    let aw = 0;
    for (let j = 0; j < n; j++) aw += matrix[i][j] * w[j];
    lambdaMax += aw / Math.max(1e-12, w[i]);
  }
  lambdaMax /= n;
  const ci = n > 1 ? (lambdaMax - n) / (n - 1) : 0;
  const ri = RI_TABLE[n] || 0.9;
  const cr = ri > 0 ? ci / ri : 0;

  const weights = {};
  for (let i = 0; i < n; i++) {
    weights[labels[i]] = Number(w[i].toFixed(4));
  }
  return { weights, lambdaMax: Number(lambdaMax.toFixed(4)), ci: Number(ci.toFixed(4)), cr: Number(cr.toFixed(4)) };
}

export function computeComplexity(telemetry, { hasSignal = false, isHeavyIntent = false } = {}) {
  const toolTerm = saturate(telemetry.prodToolCount || telemetry.toolCount || 0, 8);
  const assetTerm = saturate(telemetry.assetCount || 0, 3);
  const invTerm = saturate(telemetry.invCount || 0, 4);
  const signal = hasSignal || isHeavyIntent || telemetry.creativeToolCount >= 2 || telemetry.errorCount >= 2 ? 1 : 0;
  return clamp(0.30 * toolTerm + 0.25 * assetTerm + 0.25 * invTerm + 0.20 * signal, 0, 1);
}

// Per-Turn T1 / T2 / T3 Classifier:
// - T1: Zero-intervention sleep (meta/control commands like /compact, /iwdb-*, greetings, tests, file lookups, quick concept Q&A)
// - T2: Light-boost helper (<=3 proven rules, 0 scoring: small scripts, GitHub upload/tutorial, how-to guides, image gen, tiny tweaks)
// - T3: Full big-task closed loop (5-10 Slate Bandit rules + M1 scoring + explicit/NL feedback + Bandit/AHP evolution)
const T1_META_CMD_RE = /^\s*\/(compact|clear|reset|help|status|model|theme|undo|history|exit|quit|login|logout|settings|config|iwdb-[a-z0-9-]+)\b/i;
const T3_SLASH_CMD_RE = /^\s*\/(plan|goal|swarm|boost|teamwork)\b/i;
const T1_CASUAL_PING_RE = /^(?:test|ping|hi|hello|hey|ok|okay|thanks|thank you|thx|你好|您好|在吗|在不在|测试|测试一下|谢谢|多谢|好的|收到|明白|懂了|嗯|哈喽|早上好|晚上好)[!！。.?？\s]*$/i;
const T1_LOOKUP_QA_RE = /^(?:帮我?|请)?(?:找一下|找找|找个|查一下|查看|搜一下|列出|看看|读一下|打开|解释一下|什么是|介绍下?|区别是什么|where is|find file|list files|git status|what is|explain)\b/i;
const T2_HELPER_RE = /(跑个?小?脚本|运行一下|执行脚本|写个?小?脚本|传一下?github|放进\s*github|推到?\s*github|上传\s*github|建个?仓库|教教我|教我怎么|给个?教学|出个?教程|步骤是什么|怎么操作|怎么配置|生成.*(?:图片|图|封面|图标|头像|海报|logo)|画一张|做张图|p一下图|generate.*image|run.*script|push.*github|how to|tutorial|walkthrough|翻译一下|总结一下|帮我写个正则)/i;
const T3_HEAVY_ACTION_RE = /(从零|完整项目|重构|大项目|架构设计|系统设计|全栈|剪辑成片|建模|绑骨|渲染|游戏开发|开发一个|前端开发|前端设计|后端开发|程序开发|做一个.*(?:插件|系统|应用|产品|游戏|网站|看板|工具|平台|app)|进行修改|升级.*v\d|迭代.*v\d|实现以下|需求如下|多文件|重写整个|新增.*模块|接入.*数据库|结构优化|代码优化|性能优化|全面排查|全局排查|深度排查|系统排查|深度审计|代码审计|全面\s*debug|最后一次\s*debug|排查.*bug|修复.*bug)/i;
const WRITE_BUILD_VERB_RE = /(开发|实现|编写|构建|设计|重构|改造|升级|修复|修bug|调试|新增|加上|添加|修改|改造|做成|建一个|写一个|建模|剪辑|排版|渲染)/i;

export function classifyTurnPre(prompt, { domainInfo = null, session = null, explicit = null, taskBody = null } = {}) {
  const raw = String(prompt || '').trim();
  const body = String(taskBody ?? raw).trim();

  // 1. System / control slash commands (/compact, /iwdb-*, /help, etc.) -> ALWAYS T1 meta passthrough!
  if (T1_META_CMD_RE.test(raw)) {
    return {
      tier: 'T1',
      reason: 'meta_command',
      isMetaCommand: true,
      isFeedbackOnly: false,
      taskPrompt: '',
    };
  }

  // 2. Explicit T3 workflow commands (/plan, /goal, /swarm, /boost)
  if (T3_SLASH_CMD_RE.test(raw)) {
    return { tier: 'T3', reason: 'heavy_slash_command', isMetaCommand: false, isFeedbackOnly: false, taskPrompt: body };
  }

  // 3. Pure explicit feedback only (e.g., "++" or "-- 原因" with no new follow-up task)
  if (explicit && (!body || body === explicit.note) && !WRITE_BUILD_VERB_RE.test(body) && !T2_HELPER_RE.test(body) && !T3_HEAVY_ACTION_RE.test(body)) {
    return { tier: 'T1', reason: 'pure_feedback', isMetaCommand: false, isFeedbackOnly: true, taskPrompt: '' };
  }

  // 4. Empty or pure greeting/ping/test/ack -> ALWAYS T1
  if (!body || T1_CASUAL_PING_RE.test(body)) {
    return { tier: 'T1', reason: 'casual_ping', isMetaCommand: false, isFeedbackOnly: false, taskPrompt: body };
  }

  // 5. Explicit T3 heavy engineering / creative / product intent (beats T2 when both appear in a huge spec)
  const hasMultiSpec = body.length >= 110 && (/(?:1\.|2\.|首先|其次|最后|第一|第二)/.test(body) || (domainInfo?.subTags?.length || 0) >= 2);
  const isPureTutorialAsk = /(?:教教我|教我怎么|给个?教学|出个?教程|解释一下|什么是)/.test(body) && !T3_HEAVY_ACTION_RE.test(body);

  if ((T3_HEAVY_ACTION_RE.test(body) || domainInfo?.isHeavyIntent) && !isPureTutorialAsk) {
    return { tier: 'T3', reason: 'heavy_intent', isMetaCommand: false, isFeedbackOnly: false, taskPrompt: body };
  }
  if (hasMultiSpec && WRITE_BUILD_VERB_RE.test(body) && !isPureTutorialAsk) {
    return { tier: 'T3', reason: 'multi_requirement_build', isMetaCommand: false, isFeedbackOnly: false, taskPrompt: body };
  }

  // 6. T2 light-boost helper tasks (small script, GitHub upload, tutorial/how-to, image gen, light utility)
  if (T2_HELPER_RE.test(body)) {
    return { tier: 'T2', reason: 'helper_or_tutorial', isMetaCommand: false, isFeedbackOnly: false, taskPrompt: body };
  }

  // 7. Pure lookup / conceptual Q&A without action verbs -> T1
  if (T1_LOOKUP_QA_RE.test(body) && !WRITE_BUILD_VERB_RE.test(body)) {
    return { tier: 'T1', reason: 'lookup_or_qa', isMetaCommand: false, isFeedbackOnly: false, taskPrompt: body };
  }
  if (body.length <= 28 && !WRITE_BUILD_VERB_RE.test(body)) {
    return { tier: 'T1', reason: 'short_casual', isMetaCommand: false, isFeedbackOnly: false, taskPrompt: body };
  }

  // 8. Actionable domain task:
  // If session/workspace has active project priority AND real build/modify verb -> T3
  // Otherwise medium actionable task starts as T2 (light boost <=3 rules, auto-upgrades at Stop ONLY if it truly executes heavy multi-file work!)
  const hasBuildVerb = WRITE_BUILD_VERB_RE.test(body);
  if (session?.isBigTask && hasBuildVerb && body.length >= 30) {
    return { tier: 'T3', reason: 'project_context_build', isMetaCommand: false, isFeedbackOnly: false, taskPrompt: body };
  }
  if (hasBuildVerb || (domainInfo?.subTags?.length || 0) >= 1) {
    return { tier: 'T2', reason: 'medium_action_task', isMetaCommand: false, isFeedbackOnly: false, taskPrompt: body };
  }

  return { tier: 'T1', reason: 'casual_sleep', isMetaCommand: false, isFeedbackOnly: false, taskPrompt: body };
}

export const TIER_THRESHOLDS = {
  // T1 -> T2 mid-turn live escalation triggers (when a short confirmation like "一次到位" starts real tool work)
  t1UpgradeWriteTools: 1,
  t1UpgradeCreativeTools: 1,
  t1UpgradeProdTools: 2,
  t1UpgradeTotalTools: 3,
  // Normal T1/T2 -> T3 mid-turn & post-turn unified upgrade triggers
  t2UpgradeWriteAndAssets: { writeTools: 2, assets: 2 },
  t2UpgradeWriteSolo: 3,
  t2UpgradeCreativeTools: 2,
  t2UpgradeProdAndWrite: { prodTools: 5, writeTools: 1 },
  t2UpgradeInvAndTools: { invocationNum: 3, totalTools: 6, writeTools: 1 },
  // Explicit helper/tutorial T2 -> T3 stricter threshold (only genuine multi-file builds)
  helperUpgradeWriteAndAssets: { writeTools: 3, assets: 2 },
};

// Mid-turn T1 -> T2 live upgrade check: catches short confirmations ("一次到位", "动手吧") once real tool work begins
export function shouldUpgradeT1ToT2(telemetry, { invocationNum = 0 } = {}) {
  const writeTools = telemetry.writeToolCount || 0;
  const prodTools = telemetry.prodToolCount || 0;
  const creativeTools = telemetry.creativeToolCount || 0;
  const totalTools = telemetry.toolCount || 0;
  const effInv = Math.max(Number(invocationNum || 0), telemetry.invCount || 0);

  return (
    writeTools >= TIER_THRESHOLDS.t1UpgradeWriteTools ||
    creativeTools >= TIER_THRESHOLDS.t1UpgradeCreativeTools ||
    prodTools >= TIER_THRESHOLDS.t1UpgradeProdTools ||
    (effInv >= 2 && totalTools >= TIER_THRESHOLDS.t1UpgradeTotalTools)
  );
}

// Single source of truth for upgrading a T2 turn to T3 (shared by mid-turn PreInvocation and Stop!)
export function shouldUpgradeT2ToT3(telemetry, { invocationNum = 0, preReason = '', config = {} } = {}) {
  const writeTools = telemetry.writeToolCount || 0;
  const prodTools = telemetry.prodToolCount || 0;
  const assets = telemetry.assetCount || 0;
  const creativeTools = telemetry.creativeToolCount || 0;
  const totalTools = telemetry.toolCount || 0;
  const effInv = Math.max(Number(invocationNum || 0), telemetry.invCount || 0);

  if (preReason === 'helper_or_tutorial') {
    return (
      (writeTools >= TIER_THRESHOLDS.helperUpgradeWriteAndAssets.writeTools &&
        assets >= TIER_THRESHOLDS.helperUpgradeWriteAndAssets.assets) ||
      creativeTools >= TIER_THRESHOLDS.t2UpgradeCreativeTools
    );
  }

  return (
    (writeTools >= TIER_THRESHOLDS.t2UpgradeWriteAndAssets.writeTools &&
      assets >= Math.max(2, config.minAssetsForBigTask ?? 2)) ||
    writeTools >= TIER_THRESHOLDS.t2UpgradeWriteSolo ||
    creativeTools >= TIER_THRESHOLDS.t2UpgradeCreativeTools ||
    (prodTools >= Math.max(5, config.minToolsForBigTask ?? 4) && writeTools >= 1) ||
    (effInv >= TIER_THRESHOLDS.t2UpgradeInvAndTools.invocationNum &&
      totalTools >= TIER_THRESHOLDS.t2UpgradeInvAndTools.totalTools &&
      writeTools >= 1)
  );
}

// Blends AHP domain weights for composite multi-domain tasks (e.g. 65% primary + 35% secondary)
export function blendDomainWeights(primaryWeights, secondaryWeightsList = [], primaryRatio = 0.65) {
  if (!Array.isArray(secondaryWeightsList) || secondaryWeightsList.length === 0) {
    return { ...primaryWeights };
  }
  const secShare = (1 - primaryRatio) / secondaryWeightsList.length;
  const out = { user: 0, ver: 0, eff: 0, stab: 0 };
  for (const k of ['user', 'ver', 'eff', 'stab']) {
    let val = primaryRatio * Number(primaryWeights[k] ?? 0.25);
    for (const sw of secondaryWeightsList) {
      val += secShare * Number(sw[k] ?? 0.25);
    }
    out[k] = val;
  }
  const sum = out.user + out.ver + out.eff + out.stab || 1;
  for (const k of ['user', 'ver', 'eff', 'stab']) {
    out[k] = Number((out[k] / sum).toFixed(4));
  }
  return out;
}

export function classifyTurnPost(telemetry, domainInfo, pre = {}, config = {}, session = null) {
  // Never score system/meta commands (/compact, /iwdb-*) or pure feedback turns!
  if (pre.isMetaCommand || pre.isFeedbackOnly) {
    return { tier: 'T1', shouldScore: false, reason: pre.reason || 'meta_skip' };
  }

  const prodTools = telemetry.prodToolCount || 0;
  const writeTools = telemetry.writeToolCount || 0;
  const assets = telemetry.assetCount || 0;
  const creativeTools = telemetry.creativeToolCount || 0;
  const invCount = telemetry.invCount || 0;
  const totalTools = telemetry.toolCount || 0;

  // Zero-tool turns (e.g., pure text answer, /compact, quick chat) NEVER get scored as T3!
  if (totalTools === 0 && writeTools === 0 && creativeTools === 0) {
    return { tier: pre.tier === 'T2' ? 'T2' : 'T1', shouldScore: false, reason: 'zero_tool_turn' };
  }

  // If mid-turn PreInvocation already upgraded T2 -> T3, honor it cleanly for 100% chat/dashboard parity!
  if (pre.tier === 'T3' && pre.reason === 'upgraded_mid_turn') {
    return { tier: 'T3', shouldScore: true, reason: 'upgraded_mid_turn' };
  }

  // Explicit T2 helper/tutorial/image-gen/github-push intent uses unified stricter upgrade gate
  if (pre.tier === 'T2' && pre.reason === 'helper_or_tutorial') {
    if (shouldUpgradeT2ToT3(telemetry, { preReason: 'helper_or_tutorial', config })) {
      return { tier: 'T3', shouldScore: true, reason: 'escalated_heavy_execution' };
    }
    return { tier: 'T2', shouldScore: false, reason: 'helper_or_tutorial_unscored' };
  }

  const complexity = computeComplexity(telemetry, { isHeavyIntent: domainInfo?.isHeavyIntent || pre.tier === 'T3' });

  // Strong objective T3 signals (multi-file build, creative pipeline, deep multi-step engineering)
  const heavyObserved =
    (writeTools >= 2 && assets >= (config.minAssetsForBigTask ?? 2)) ||
    creativeTools >= 2 ||
    (prodTools >= (config.minToolsForBigTask ?? 4) && writeTools >= 1) ||
    (invCount >= (config.minInvocationsForBigTask ?? 3) && writeTools >= 2) ||
    (complexity >= Math.max(0.42, config.complexityThreshold ?? 0.28) && writeTools >= 1);

  if (pre.tier === 'T3') {
    // Confirm the T3 turn actually executed non-trivial work (avoid scoring hollow/aborted 1-tool lookups)
    if (heavyObserved || prodTools >= 2 || writeTools >= 1 || creativeTools >= 1) {
      return { tier: 'T3', shouldScore: true, reason: pre.reason || 'confirmed_t3' };
    }
    return { tier: 'T2', shouldScore: false, reason: 'downgraded_light_execution' };
  }

  // Unhinted medium/T2 turn escalated into genuine heavy multi-asset project execution -> unified upgrade!
  if (shouldUpgradeT2ToT3(telemetry, { preReason: pre.reason, config })) {
    return { tier: 'T3', shouldScore: true, reason: 'escalated_heavy_execution' };
  }

  if (pre.tier === 'T2' || prodTools >= 1 || writeTools >= 1 || creativeTools >= 1) {
    return { tier: 'T2', shouldScore: false, reason: 'light_t2_unscored' };
  }

  return { tier: 'T1', shouldScore: false, reason: 'casual_sleep' };
}

export function isBigTaskTriggered(telemetry, domainInfo, config, session) {
  const pre = classifyTurnPre(telemetry.userPrompt || '', { domainInfo, session });
  const post = classifyTurnPost(telemetry, domainInfo, pre, config, session);
  return { triggered: post.shouldScore, tier: post.tier, reason: post.reason };
}

// Computes the 4 orthogonal sub-scores S and their observable confidences c in [0, 1].
export function computeSubScores(telemetry, domain, { terminationReason = 'NO_TOOL_CALL', cancelStatus = 'NONE', feedback = null, consecutiveRefinements = 0 } = {}) {
  // 1. S_ver: Verification & Completion
  let sVer = 0.72;
  let cVer = domain === 'creative' ? 0.55 : 0.75;
  if (terminationReason === 'NO_TOOL_CALL') {
    if (telemetry.verifyActions > 0) {
      const passRate = telemetry.verifyPassed / Math.max(1, telemetry.verifyPassed + telemetry.verifyFailed);
      sVer = 0.45 + 0.53 * passRate;
      cVer = 0.95;
    } else if (telemetry.writeToolCount > 0) {
      // Penalize modifying many files/assets with zero verification actions (Boris Cherny verification loop)
      sVer = domain === 'creative' ? 0.68 : 0.60;
      cVer = domain === 'creative' ? 0.45 : 0.70;
    } else {
      sVer = 0.78;
      cVer = 0.50;
    }
    if (telemetry.trailingError) {
      sVer = Math.min(sVer, 0.35);
      cVer = 0.90;
    }
  } else if (terminationReason === 'ERROR' || terminationReason === 'MAX_INVOCATIONS' || terminationReason === 'MAX_TOKEN_BUDGET_EXCEEDED') {
    sVer = 0.25;
    cVer = 0.95;
  } else if (terminationReason === 'USER_CANCELED') {
    if (cancelStatus === 'AI_FAULT') {
      sVer = 0.25;
      cVer = 0.90;
    } else {
      sVer = 0.65;
      cVer = 0.30;
    }
  }

  // 2. S_eff: Execution Efficiency & Anti-Thrashing (with Creative Rework Proxy)
  const toolFirstPass = 1 - telemetry.errorCount / (telemetry.toolCount + 1);
  const combinedRework = (telemetry.thrashCount || 0) + (telemetry.creativeReworkCount || 0) + Math.max(0, consecutiveRefinements - 2) * 0.75;
  const antiThrash = Math.exp(-0.45 * combinedRework);
  const cacheScore = clamp(telemetry.cacheRatio ?? 0.5, 0.1, 1.0);
  const sEff = clamp(0.55 * toolFirstPass + 0.30 * antiThrash + 0.15 * cacheScore, 0.05, 1.0);
  const cEff = telemetry.toolCount >= 2 ? 0.85 : 0.50;

  // 3. S_stab: Process Stability
  let sStab = 0.94;
  let cStab = 0.85;
  sStab -= Math.min(0.45, (telemetry.repeatedCmdFailures || 0) * 0.18);
  sStab -= Math.min(0.30, (telemetry.frictionSpans?.length || 0) * 0.10);
  if (terminationReason === 'MAX_INVOCATIONS' || terminationReason === 'MAX_FORCED_INVOCATIONS') sStab = Math.min(sStab, 0.30);
  if (terminationReason === 'ERROR') sStab = Math.min(sStab, 0.35);
  if (cancelStatus === 'AI_FAULT') sStab = Math.min(sStab, 0.25);
  sStab = clamp(sStab, 0.05, 1.0);

  // 4. S_user: User Alignment (provisional prior until next turn feedback arrives)
  let sUser = 0.65;
  let cUser = 0.15;
  if (feedback && typeof feedback.score === 'number') {
    sUser = clamp(feedback.score, 0.05, 0.98);
    cUser = clamp(feedback.confidence ?? 0.5, 0.1, 1.0);
  } else if (cancelStatus === 'AI_FAULT') {
    sUser = 0.15;
    cUser = 0.85;
  } else if (consecutiveRefinements >= 3) {
    // Multi-turn refinement drag proxy for creative/product tasks
    sUser = clamp(0.55 - (consecutiveRefinements - 2) * 0.10, 0.25, 0.55);
    cUser = 0.40;
  }

  return {
    s: { user: sUser, ver: sVer, eff: sEff, stab: sStab },
    c: { user: cUser, ver: cVer, eff: cEff, stab: cStab },
  };
}

// M1: Weighted Geometric Mean with Confidence-Weighted Renormalization.
export function computeWeightedGeometricScore(s, c, baseWeights, eps = 0.01) {
  const keys = ['user', 'ver', 'eff', 'stab'];
  const rawW = keys.map((k) => Math.max(0.01, Number(baseWeights[k] ?? 0.25)));
  const rawSum = rawW.reduce((a, b) => a + b, 0);
  const normBase = rawW.map((v) => v / rawSum);

  const weightedC = keys.map((k, idx) => normBase[idx] * clamp(Number(c[k] ?? 0), 0, 1));
  const denom = weightedC.reduce((a, b) => a + b, 0);
  const effW = denom > 1e-9 ? weightedC.map((v) => v / denom) : normBase;

  let logSum = 0;
  for (let i = 0; i < keys.length; i++) {
    const val = clamp(Number(s[keys[i]] ?? 0.5), 0, 1);
    logSum += effW[i] * Math.log(val + eps);
  }
  const qGeo = clamp(Math.exp(logSum) - eps, 0, 1);
  const overallConfidence = clamp(denom, 0, 1);

  return {
    score: Number(qGeo.toFixed(4)),
    confidence: Number(overallConfidence.toFixed(4)),
    effectiveWeights: {
      user: Number(effW[0].toFixed(4)),
      ver: Number(effW[1].toFixed(4)),
      eff: Number(effW[2].toFixed(4)),
      stab: Number(effW[3].toFixed(4)),
    },
  };
}

// Bayesian Shrinkage weight adaptation after >= 20 real labeled big-task episodes.
// Uses correlation alignment between objective sub-dimensions and user ground-truth feedback,
// while preserving PROGRS outcome-dominance bounds (user + ver >= 0.65).
export function adaptDomainWeights(ahpWeights, labeledEpisodes, { minSamples = 20, shrinkageN0 = 20 } = {}) {
  const n = labeledEpisodes.length;
  if (n < minSamples) {
    return { adapted: false, weights: { ...ahpWeights }, lambda: 0, sampleCount: n };
  }

  const targets = labeledEpisodes.map((e) => Number(e.s_user));
  const meanY = targets.reduce((a, b) => a + b, 0) / n;
  const varY = targets.reduce((a, y) => a + (y - meanY) ** 2, 0) / n;

  const objDims = ['ver', 'eff', 'stab'];
  const rawSignal = {};
  for (const dim of objDims) {
    const col = `s_${dim}`;
    const xs = labeledEpisodes.map((e) => Number(e[col]));
    const meanX = xs.reduce((a, b) => a + b, 0) / n;
    const varX = xs.reduce((a, x) => a + (x - meanX) ** 2, 0) / n;
    let corr = 0.25;
    if (varX > 1e-6 && varY > 1e-6) {
      const cov = xs.reduce((a, x, idx) => a + (x - meanX) * (targets[idx] - meanY), 0) / n;
      corr = Math.max(0.05, cov / Math.sqrt(varX * varY));
    }
    rawSignal[dim] = corr;
  }

  // Keep user alignment anchor weight strong (data-informed around AHP prior)
  const dataUser = clamp(ahpWeights.user, 0.35, 0.55);
  const remain = 1 - dataUser;
  const sigSum = objDims.reduce((a, d) => a + rawSignal[d], 0) || 1;
  const dataWeights = {
    user: dataUser,
    ver: clamp((rawSignal.ver / sigSum) * remain, 0.18, 0.45),
    eff: clamp((rawSignal.eff / sigSum) * remain, 0.08, 0.22),
    stab: clamp((rawSignal.stab / sigSum) * remain, 0.06, 0.20),
  };

  // Enforce PROGRS outcome dominance (user + ver >= 0.68) and normalize
  const normDataSum = dataWeights.user + dataWeights.ver + dataWeights.eff + dataWeights.stab;
  for (const k of Object.keys(dataWeights)) dataWeights[k] /= normDataSum;
  const outcomeSum = dataWeights.user + dataWeights.ver;
  if (outcomeSum < 0.68) {
    const scaleOut = 0.68 / outcomeSum;
    const scaleProc = 0.32 / (1 - outcomeSum);
    dataWeights.user *= scaleOut;
    dataWeights.ver *= scaleOut;
    dataWeights.eff *= scaleProc;
    dataWeights.stab *= scaleProc;
  }

  const lambda = n / (n + shrinkageN0);
  const blended = {};
  for (const k of ['user', 'ver', 'eff', 'stab']) {
    blended[k] = Number(((1 - lambda) * ahpWeights[k] + lambda * dataWeights[k]).toFixed(4));
  }
  const bSum = blended.user + blended.ver + blended.eff + blended.stab;
  for (const k of ['user', 'ver', 'eff', 'stab']) {
    blended[k] = Number((blended[k] / bSum).toFixed(4));
  }

  return { adapted: true, weights: blended, lambda: Number(lambda.toFixed(4)), sampleCount: n };
}
