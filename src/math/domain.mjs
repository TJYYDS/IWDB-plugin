// Classifies tasks into 3 core domains: coding | creative | product
// and attaches fine-grained sub-tags (frontend, backend, 3d-modeling, video-editing, writing, gamedev, architecture).

const CREATIVE_TOOL_PREFIXES = ['blender', 'sculta', 'editroom', 'image-generator', 'mcp_office'];
const CODING_TOOL_NAMES = new Set([
  'edit_file',
  'write_file',
  'run_command',
  'mcp_agy-fast_fast_apply_edits',
  'mcp_agy-fast_fast_run_checks',
  'mcp_agy-fast_fast_batch_search',
]);

const PROMPT_RULES = [
  { domain: 'creative', tag: '3d-modeling', re: /blender|sculta|建模|绑骨|贴图|材质|渲染|骨骼|mesh|rigging|3d模型|shader/i },
  { domain: 'creative', tag: 'video-editing', re: /editroom|剪辑|字幕|调色|转场|时间线|配音|成片|video edit|timeline|caption/i },
  { domain: 'creative', tag: 'writing', re: /小说|文案|脚本|剧本|大纲|故事|创作|文章|写作|排版|readme|文档美化|storyboard|copywriting/i },
  { domain: 'creative', tag: 'design', re: /视觉设计|海报|插画|配色|品牌设计|美术|logo|banner|icon|设计风格|界面设计|界面风格|看板.*风格|极简风格|美化|排版风格|ui设计|视觉风格/i },
  { domain: 'product', tag: 'product', re: /产品开发|产品设计|prd|原型|交互流程|端到端|mvp|完整应用|全栈项目|需求文档|用户体验|ux/i },
  { domain: 'product', tag: 'gamedev', re: /游戏开发|godot|unity|unreal|关卡|玩法|游戏引擎|gamedev|rpg|fps|game loop/i },
  { domain: 'coding', tag: 'frontend', re: /前端|react|vue|svelte|next\.js|tailwind|css|html|页面|组件|ui界面|vite/i },
  { domain: 'coding', tag: 'backend', re: /后端|api|数据库|sqlite|postgres|redis|微服务|接口|鉴权|服务器|node|python|rust|go语言|docker/i },
  { domain: 'coding', tag: 'architecture', re: /重构|架构|插件|sdk|mcp|hook|算法|性能优化|单元测试|ci\/cd|debug|修bug/i },
];

const EXT_TAGS = [
  { re: /\.(tsx|jsx|vue|svelte|css|scss|html)$/i, domain: 'coding', tag: 'frontend' },
  { re: /\.(ts|js|mjs|cjs|py|go|rs|java|sql|sh)$/i, domain: 'coding', tag: 'backend' },
  { re: /\.(gd|tscn|cs|unity|glsl|wgsl|hlsl)$/i, domain: 'product', tag: 'gamedev' },
  { re: /\.(blend|glb|gltf|fbx|obj|stl)$/i, domain: 'creative', tag: '3d-modeling' },
  { re: /\.(mp4|mov|mkv|wav|mp3|srt|fcpxml)$/i, domain: 'creative', tag: 'video-editing' },
  { re: /\.(docx|pptx|md)$/i, domain: 'creative', tag: 'writing' },
];

export function isCreativeTool(name) {
  const lower = String(name || '').toLowerCase();
  return CREATIVE_TOOL_PREFIXES.some((p) => lower.includes(p));
}

export function isProductionTool(name) {
  const lower = String(name || '').toLowerCase();
  if (CODING_TOOL_NAMES.has(name)) return true;
  if (isCreativeTool(lower)) return true;
  if (lower.includes('write') || lower.includes('edit') || lower.includes('browser') || lower.includes('invoke_subagent')) {
    return true;
  }
  return false;
}

export function isWriteOrMutatingTool(name) {
  const lower = String(name || '').toLowerCase();
  if (['edit_file', 'write_file', 'mcp_agy-fast_fast_apply_edits'].includes(name)) return true;
  if (/blender.*(execute|generate|import|rig)|sculta.*(eval|tx|export)|editroom.*(add_|delete_|move_|trim_|split_|set_|auto_edit|export|reverse|duplicate|remove)/.test(lower)) {
    return true;
  }
  if (/office_(write|edit)/.test(lower)) return true;
  if (name === 'run_command') return true;
  return false;
}

export function detectDomain({ prompt = '', toolNames = [], touchedPaths = [], domainExtensions = {}, fallbackDomain = 'coding' } = {}) {
  const scores = { coding: 0, creative: 0, product: 0 };
  const tags = new Set();

  // 1. Tool fingerprints (highest signal)
  let hasFrontend = false;
  let hasBackend = false;
  let hasCreativeTools = false;
  for (const t of toolNames) {
    const lower = String(t || '').toLowerCase();
    if (lower.includes('blender') || lower.includes('sculta')) {
      scores.creative += 3;
      tags.add('3d-modeling');
      hasCreativeTools = true;
    } else if (lower.includes('editroom')) {
      scores.creative += 3;
      tags.add('video-editing');
      hasCreativeTools = true;
    } else if (lower.includes('image-generator')) {
      scores.creative += 2;
      tags.add('design');
      hasCreativeTools = true;
    } else if (lower.includes('office_write') || lower.includes('office_edit')) {
      scores.creative += 1.5;
      tags.add('writing');
    } else if (lower.includes('browser')) {
      scores.product += 1.5;
      tags.add('frontend');
      hasFrontend = true;
    } else if (CODING_TOOL_NAMES.has(t)) {
      scores.coding += 1.2;
    }
  }

  // 2. File extensions
  for (const p of touchedPaths) {
    for (const rule of EXT_TAGS) {
      if (rule.re.test(String(p))) {
        scores[rule.domain] += 1.2;
        tags.add(rule.tag);
        if (rule.tag === 'frontend') hasFrontend = true;
        if (rule.tag === 'backend') hasBackend = true;
      }
    }
  }

  // 3. Prompt keywords
  const text = String(prompt || '');
  for (const rule of PROMPT_RULES) {
    if (rule.re.test(text)) {
      scores[rule.domain] += 2.2;
      tags.add(rule.tag);
      if (rule.tag === 'frontend') hasFrontend = true;
      if (rule.tag === 'backend') hasBackend = true;
    }
  }

  // 4. User custom domain extensions from config.json
  for (const [extTag, extSpec] of Object.entries(domainExtensions || {})) {
    const targetDomain = ['coding', 'creative', 'product'].includes(extSpec.parentDomain) ? extSpec.parentDomain : 'product';
    const prefixes = extSpec.toolPrefixes || [];
    const keywords = extSpec.keywords || [];
    if (toolNames.some((t) => prefixes.some((p) => String(t).toLowerCase().includes(p.toLowerCase())))) {
      scores[targetDomain] += 3;
      tags.add(extTag);
    }
    if (keywords.some((kw) => kw && text.toLowerCase().includes(String(kw).toLowerCase()))) {
      scores[targetDomain] += 2.2;
      tags.add(extTag);
    }
  }

  // Cross-disciplinary combo: only elevate to `product` when end-to-end fullstack/PRD/UX signals exist,
  // preserving pure `coding + creative` composite tasks (e.g. code + UI visual redesign) as dual-domain!
  if (hasFrontend && hasBackend && (tags.has('product') || /全栈|完整应用|端到端|mvp|上线|用户流程/i.test(text))) {
    scores.product += 2.4;
    tags.add('product');
  }

  // Pick primary domain + optional secondary composite domain(s)
  const ranked = Object.entries(scores).sort((a, b) => b[1] - a[1]);
  let best = fallbackDomain;
  let bestScore = 0;
  if (ranked[0] && ranked[0][1] > 0) {
    best = ranked[0][0];
    bestScore = ranked[0][1];
  }

  // Composite multi-domain detection: include a 2nd domain if it clearly co-occurs (>= 2.0 and >= 40% of primary)
  const secondaryDomains = [];
  if (bestScore > 0) {
    for (const [d, val] of ranked.slice(1)) {
      if (val >= 2.0 && val >= bestScore * 0.40) {
        secondaryDomains.push(d);
        break; // keep at most 1 secondary domain for crisp attribution & UI clarity
      }
    }
  }

  return {
    domain: best,
    secondaryDomains,
    domains: [best, ...secondaryDomains],
    isComposite: secondaryDomains.length > 0,
    subTags: Array.from(tags),
    scores,
    isHeavyIntent: /\/(plan|goal|swarm|boost)|从零|完整项目|重构|大项目|架构设计|全栈|剪辑成片|建模|开发一个|做一个.*(插件|系统|应用|产品|游戏|网站)/i.test(text),
  };
}
