// Feedback analysis, 3-layer cancel exemption, transient filter, and anti-truism gate.

// Strictly matches ONLY leading ++ or -- at the very start of the message (after optional whitespace).
// Supports both "++ 原因" and compact "++nice..." / "--太慢了" while remaining immune to
// single +/-, Markdown lists, Git diffs (+++/---), CLI flags (--verbose), and mid-text ++/--.
export function parseExplicitPrefixFeedback(text) {
  const raw = String(text || '');
  const trimmed = raw.trimStart();
  // Exclude +++ / --- (Git diffs or Markdown horizontal rules)
  if (trimmed.startsWith('+++') || trimmed.startsWith('---')) {
    return null;
  }
  // Exclude CLI flags like "--verbose build" or "--help"
  if (/^--[a-zA-Z0-9_-]/.test(trimmed)) {
    return null;
  }
  // Exclude lone C/JS prefix increment tokens like "++i" or "++count;"
  if (/^\+\+[a-zA-Z_][a-zA-Z0-9_]*;?$/.test(trimmed)) {
    return null;
  }

  const m = trimmed.match(/^(\+\+|--)(?:(?:\s+|[:：,，!！])([\s\S]*)|([^\s+-][\s\S]*))?$/);
  if (!m) return null;

  const marker = m[1];
  const note = (m[2] ?? m[3] ?? '').trim();
  const isPositive = marker === '++';

  return {
    explicit: true,
    marker,
    polarity: isPositive ? 1 : -1,
    score: isPositive ? 0.95 : 0.05,
    confidence: 1.0,
    note,
    kindHint: isPositive ? 'DO' : 'AVOID',
  };
}

// Strips leading explicit ++/-- praise/critique clause so the follow-up task request can be classified on its own tier.
export function stripLeadingFeedbackClause(text) {
  const raw = String(text || '').trim();
  if (!raw) return '';
  const explicit = parseExplicitPrefixFeedback(raw);
  let body = explicit ? explicit.note : raw;
  if (!body) return '';

  // If the user praised/critiqued first and then added a new request after punctuation/connector, extract the task tail
  const splitMatch = body.match(/^.{0,60}?(?:[，,。.！!；;\n]|现在|接下来|顺便|然后|另外|帮我|请把|麻烦)([\s\S]+)$/);
  if (explicit && splitMatch && splitMatch[1].trim().length >= 4) {
    // Re-attach transition verb if matched in separator
    const tail = body.slice(body.length - splitMatch[1].length).trim();
    const prefix = body.slice(0, body.length - splitMatch[1].length);
    const keepLead = prefix.match(/(现在|接下来|顺便|然后|另外|帮我|请把|麻烦)$/);
    return keepLead ? `${keepLead[1]}${tail}` : tail;
  }
  return body;
}

function tokenizeBigrams(text) {
  const cleaned = String(text || '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
  const tokens = new Set();
  for (const part of cleaned.split(/\s+/)) {
    if (!part) continue;
    if (/^[\u4e00-\u9fff]+$/.test(part)) {
      if (part.length <= 2) {
        tokens.add(part);
      } else {
        for (let i = 0; i < part.length - 1; i++) tokens.add(part.slice(i, i + 2));
      }
    } else {
      tokens.add(part);
    }
  }
  return tokens;
}

export function computePromptSimilarity(a, b) {
  const setA = tokenizeBigrams(a);
  const setB = tokenizeBigrams(b);
  if (setA.size === 0 || setB.size === 0) return 0;
  let intersect = 0;
  for (const t of setA) {
    if (setB.has(t)) intersect++;
  }
  const union = setA.size + setB.size - intersect;
  return union > 0 ? intersect / union : 0;
}

const BLAME_OR_CORRECTION_RE = /(不对|错了|搞错|别动|不要改|别删|停下|方向不对|重来|回退|撤回|改坏了|没修好|太烂|太差|做得很差|不行|不是我要的|not what i asked|wrong|stop doing|revert|broke|still broken|don't touch|terrible|bad job)/i;
const REFINEMENT_RE = /(再调一下|再改一下|换一版|还是有点|太挤|太暗|太花|不太顺|重新排|调整一下|微调|refine|tweak|try again|redo)/i;
const STRONG_POSITIVE_RE = /(做得很好|做的很好|做得很棒|做的很棒|很不错|非常棒|太赞了|超预期|太强了|效率高|速度很快|成果和速度都增加|完美|满分|great job|well done|excellent|awesome|spot on|nailed it)/i;
const POSITIVE_ACCEPT_RE = /(不错|很好|漂亮|很棒|挺好|蛮好|可以了|搞定|完美|继续下一步|接下来|下一个任务|就这样|没问题|没有问题|没啥问题|没毛病|nice|looks good|great|awesome|perfect|next step|proceed|lgtm|nice work)/i;
const CONCESSION_SPLIT_RE = /(?:但是|不过|可是|只是|然而|就是说|就是|但|but|however|except|although|yet)/i;

// Detects natural-language explicit numeric grades ("打90分", "给8分", "9/10", "满分", "不及格")
function parseNaturalLanguageScore(text) {
  const s = String(text || '').trim();
  if (!s) return null;
  if (/(?:打|给|值|算)?\s*满分|100\s*分|10\/10/.test(s)) {
    return { score: 0.96, polarity: 1, confidence: 0.80, source: 'nl_score', isRefinement: false };
  }
  const m100 = s.match(/(?:打|给|评|值|表现|这次|上轮)[^\d]{0,6}(\d{1,3}(?:\.\d+)?)\s*分/);
  if (m100) {
    const val = Number(m100[1]);
    if (val >= 0 && val <= 100) {
      const norm = val <= 10 ? val / 10 : val / 100;
      const clamped = Math.max(0.05, Math.min(0.98, norm));
      return {
        score: Number(clamped.toFixed(3)),
        polarity: clamped >= 0.7 ? 1 : clamped <= 0.45 ? -1 : -0.3,
        confidence: 0.78,
        source: 'nl_score',
        isRefinement: clamped < 0.65,
      };
    }
  }
  const mSlash = s.match(/\b(\d(?:\.\d)?|10)\s*\/\s*10\b/);
  if (mSlash) {
    const clamped = Math.max(0.05, Math.min(0.98, Number(mSlash[1]) / 10));
    return {
      score: Number(clamped.toFixed(3)),
      polarity: clamped >= 0.7 ? 1 : clamped <= 0.45 ? -1 : -0.3,
      confidence: 0.78,
      source: 'nl_score',
      isRefinement: clamped < 0.65,
    };
  }
  if (/(?:不及格|零分|0\s*分)/.test(s)) {
    return { score: 0.15, polarity: -1, confidence: 0.78, source: 'nl_score', isRefinement: true };
  }
  return null;
}

// 3-Layer Cancel Exemption: protects user typo / prompt re-edit cancellations from false AI punishment.
export function evaluateCancelExemption({ episode, nextUserPrompt = '', config }) {
  const graceSec = config?.cancelGraceSeconds ?? 12;
  const simThreshold = config?.cancelSimilarityThreshold ?? 0.55;

  // Layer 1: Early-cancel grace window or zero mutating work done
  if ((episode.duration_sec || 0) < graceSec || (episode.write_tool_count || 0) === 0) {
    return { status: 'VOIDED', reason: 'early_cancel_or_readonly' };
  }

  // If no next prompt was provided (session closed without complaint), remain innocent -> VOIDED
  const nextText = String(nextUserPrompt || '').trim();
  if (!nextText) {
    return { status: 'VOIDED', reason: 'closed_without_blame' };
  }

  // Check explicit negative feedback first
  const explicit = parseExplicitPrefixFeedback(nextText);
  if (explicit && explicit.polarity < 0) {
    return { status: 'AI_FAULT', reason: 'explicit_negative_after_cancel' };
  }

  // Layer 2: Prompt similarity comparison (typo/rephrase resend -> VOIDED)
  const similarity = computePromptSimilarity(episode.user_prompt || '', nextText);
  if (similarity >= simThreshold && !BLAME_OR_CORRECTION_RE.test(nextText)) {
    return { status: 'VOIDED', reason: `prompt_reedit_similarity_${similarity.toFixed(2)}` };
  }

  // Layer 3: Proven AI-fault cancel (real writes/errors + blame or correction)
  if (BLAME_OR_CORRECTION_RE.test(nextText) || (episode.error_count || 0) >= 2) {
    return { status: 'AI_FAULT', reason: 'confirmed_ai_off_rails' };
  }

  return { status: 'VOIDED', reason: 'default_innocent' };
}

// Concession-aware Chinese/English implicit & natural-language feedback analyzer ("先扬后抑" -> post-concession wins).
export function analyzeImplicitFeedback(text, { allowNeutralProgression = true } = {}) {
  const raw = String(text || '').trim();
  if (!raw) return null;

  // Split by concession marker if present; prioritize the post-concession clause!
  const parts = raw.split(CONCESSION_SPLIT_RE);
  const primaryClause = parts.length > 1 ? parts[parts.length - 1].trim() : raw;
  const hasConcession = parts.length > 1 && primaryClause.length > 0;

  // Natural-language explicit numeric grading (e.g., "打90分", "8.5/10", "满分")
  const nlGrade = parseNaturalLanguageScore(primaryClause);
  if (nlGrade) {
    return { explicit: false, ...nlGrade };
  }

  if (BLAME_OR_CORRECTION_RE.test(primaryClause)) {
    return {
      explicit: false,
      source: hasConcession ? 'implicit_concession_neg' : 'implicit_correction',
      polarity: -1,
      score: 0.22,
      confidence: 0.50,
      isRefinement: true,
    };
  }

  if (REFINEMENT_RE.test(primaryClause)) {
    return {
      explicit: false,
      source: hasConcession ? 'implicit_concession_refine' : 'implicit_refinement',
      polarity: -0.5,
      score: 0.42,
      confidence: 0.42,
      isRefinement: true,
    };
  }

  if (!hasConcession && STRONG_POSITIVE_RE.test(primaryClause)) {
    return {
      explicit: false,
      source: 'nl_positive',
      polarity: 1,
      score: 0.88,
      confidence: 0.62,
      isRefinement: false,
    };
  }

  if (!hasConcession && POSITIVE_ACCEPT_RE.test(primaryClause)) {
    return {
      explicit: false,
      source: 'implicit_accept',
      polarity: 1,
      score: 0.82,
      confidence: 0.45,
      isRefinement: false,
    };
  }

  // Neutral next-step progression (only when caller confirms this turn is a real continuation, never on T1 meta/lookup!)
  if (allowNeutralProgression && !hasConcession && raw.length >= 6) {
    return {
      explicit: false,
      source: 'implicit_progression',
      polarity: 0.35,
      score: 0.74,
      confidence: 0.28,
      isRefinement: false,
    };
  }

  return null;
}

// Filters one-off shortcuts inside big projects so transient instructions NEVER enter long-term memory.
const TRANSIENT_RE = /(这次先|这一次先|先临时|临时改成|先跳过|暂时不用|先 mock|先写死|先不管测试|明天再|待会儿再|just this once|temporarily|for now skip|mock it for now|skip tests this time|temporary port)/i;

export function isTransientInstruction(text) {
  return TRANSIENT_RE.test(String(text || ''));
}

// Anti-truism, anti-Q&A, and anti-conversational-noise validator:
// Ensures ONLY genuinely reusable engineering/creative/product methodology enters the experience library.
const TRUISM_PATTERNS = [
  /^(注意细节|仔细检查|写好代码|保持代码清晰|认真测试|多加小心|仔细阅读代码|遵循最佳实践|注意异常处理)$/,
  /^(be careful|write clean code|test thoroughly|read the code carefully|follow best practices|pay attention to details)$/i,
];
const QUESTION_OR_CHAT_NOISE_RE = /([?？]|多久|能不能|可不可以|为什么|怎么做|是不是|行不行|有没有|吗[！!。.]?$|呢[！!。.]?$|^(?:what|how|why|can you|could you|should we)\b)/i;
const CONVERSATIONAL_TASK_REQUEST_RE = /(帮我|请帮|给我|给他做|帮他做|教教我|教我|改完|放进\s*github|发\s*github|传\s*github|把.{0,12}(?:删了|删掉|改成|重置|重制|换成)|加一个.*开关|下一步|接下来|顺便|然后把|做\s*0\.\d+|现在(?:给|帮|把|做|去)|你参考\s*[\w-]+)/i;
const DEICTIC_ONE_OFF_RE = /(?:效果验证过了没问题|没问题[，,。\s]+现在|参考\s*[a-zA-Z0-9_-]{3,}\s*的(?:图标|页面|风格|代码)|刚才(?:那个|这个|改的)|把(?:这个|那个|它|他)改成|上轮(?:做的|改的)|那张图|this\s+specific\s+(?:app|repo|file|icon))/i;
const BOILERPLATE_WHEN_RE = /^(?:执行\s*(?:coding|creative|product|global|工程代码|视觉与创作|产品开发|通用)?\s*大项目(?:遇到同类场景)?时|遇到同类场景时|做大项目时|写代码时|general\s+coding\s+task)$/i;
const QA_PSEUDO_WHEN_RE = /(用户(?:问|询问|提问|说|提到|发来|咨询)|当用户问|回答.*问题|when\s+user\s+asks?|user\s+asks?)/i;
const QA_PSEUDO_RULE_RE = /^(?:回答|回复|告诉用户|向用户解释|答复|reply\s+with|answer\s+with|tell\s+the\s+user)/i;
const NARROW_MICRO_PATCH_RE = /(?:第\s*\d+\s*行|line\s+\d+|把变量\s*[`']?\w+[`']?\s*改成|修复\s*[\w./-]+\.(?:js|ts|mjs|css|py|swift)\s*里的|\/Users\/|\/home\/|[A-Za-z]:\\)/i;
const ACTIONABLE_METHOD_RE = /(不要|别|禁止|避免|必须|始终|优先|先.+再|只用|改用|保持|确保|规范|拆分|检查|校验|验证|测试|对齐|统一|封装|抽离|复用|隔离|限制|偏好|风格|克制|极简|never|always|avoid|must|prefer|first.+then|verify|check|enforce|isolate)/i;
const PREFERENCE_PRAISE_RE = /(配色|风格|排版|极简|简洁|清晰|流程|方式|思路|习惯|规范|结构|设计感|美学|克制|清爽|顺手|先对齐|先验证|分步|优雅|质感|审美|表达|concise|minimalist|clean|workflow|style|aesthetic|structure|elegant)/i;

// Extracts ONLY the leading feedback/evaluation clause (before any follow-up task transition like "现在/接下来/帮我/给他做")
// so praise detection never mistakes a next-turn task adjective ("做一个简洁的图标") for praise of the previous turn!
export function extractFeedbackClauseOnly(text) {
  const raw = String(text || '').trim();
  if (!raw) return '';
  const explicit = parseExplicitPrefixFeedback(raw);
  const body = explicit ? explicit.note : raw;
  if (!body) return '';
  const split = body.match(/^([\s\S]{0,80}?)(?:[，,。.！!；;\n]+\s*(?:现在|接下来|顺便|然后|另外|帮我|请帮|给我|给他|把|做|改|写|加)|现在(?:给|帮|把|做|去)|接下来)/);
  if (split && split[1].trim().length > 0) {
    return split[1].trim();
  }
  return body.slice(0, 80).trim();
}

// Detects when positive user feedback highlights a reusable style, aesthetic, or workflow preference (not bare "nice").
export function detectPreferencePraise(text) {
  const clause = extractFeedbackClauseOnly(text);
  if (clause.length < 6) return false;
  return PREFERENCE_PRAISE_RE.test(clause);
}

// 4-Dimension Admission Gate (Transferability / Anti-Truism / Structure / Context-Independence):
// Ensures ONLY cross-project, reusable methodology or user taste DNA enters the experience library.
export function validateExperienceCandidate({ when_condition, rule, title, kind }) {
  const cleanRule = String(rule || '').trim();
  const cleanWhen = String(when_condition || '').trim();
  const cleanTitle = String(title || '').trim();

  if (cleanRule.length < 12) {
    return { valid: false, reason: '规则内容过短（需 >= 12 字符且具备可执行方法论）' };
  }
  if (isTransientInstruction(cleanRule) || isTransientInstruction(cleanTitle)) {
    return { valid: false, reason: '检测到一次性临时权宜指令，已拦截不写入长期经验库' };
  }
  for (const re of TRUISM_PATTERNS) {
    if (re.test(cleanRule)) {
      return { valid: false, reason: '检测到泛泛而谈的空话常识，请提供带具体动作/验证点的实战经验' };
    }
  }
  if (QA_PSEUDO_WHEN_RE.test(cleanWhen) || QA_PSEUDO_RULE_RE.test(cleanRule)) {
    return { valid: false, reason: '拒绝问答模板型无效经验（不可记录「当用户问某问题时回答某内容」）' };
  }
  if (QUESTION_OR_CHAT_NOISE_RE.test(cleanRule)) {
    return { valid: false, reason: '检测到提问句式而非可执行经验，已拦截' };
  }
  if (CONVERSATIONAL_TASK_REQUEST_RE.test(cleanRule)) {
    return { valid: false, reason: '检测到单次对话任务指令而非跨项目复用规则，已拦截' };
  }
  if (DEICTIC_ONE_OFF_RE.test(cleanRule) || DEICTIC_ONE_OFF_RE.test(cleanTitle)) {
    return { valid: false, reason: '检测到强依赖原对话的指代词或单项目专有需求（无法跨项目迁移），已拦截' };
  }
  if (NARROW_MICRO_PATCH_RE.test(cleanRule)) {
    return { valid: false, reason: '检测到单文件/具体行号/本地路径局部补丁，请提炼为跨项目通用的工作流或设计原则' };
  }
  if (cleanWhen.length < 5) {
    return { valid: false, reason: '触发条件 when 过短（需 >= 5 字符并指明具体子场景）' };
  }
  if (BOILERPLATE_WHEN_RE.test(cleanWhen)) {
    return { valid: false, reason: '拒绝万金油占位触发条件（如「执行大项目遇到同类场景时」），请明确具体技术或设计子场景' };
  }
  if (kind !== 'PREFERENCE' && !ACTIONABLE_METHOD_RE.test(cleanRule) && cleanRule.length < 28) {
    return { valid: false, reason: '缺少明确可执行动作或取舍动词，请改写为清晰的 DO/AVOID 原则' };
  }
  return { valid: true };
}

// Legacy helper retained for API compatibility; hooks no longer auto-draft raw user messages into experiences.
export function isActionableMethodNote(note) {
  const text = String(note || '').trim();
  if (text.length < 14) return false;
  if (!ACTIONABLE_METHOD_RE.test(text)) return false;
  const check = validateExperienceCandidate({
    when_condition: '设计或实现多模块工程任务时',
    rule: text,
    title: text.slice(0, 38),
  });
  return check.valid;
}
