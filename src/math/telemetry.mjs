import fs from 'node:fs';
import { isProductionTool, isWriteOrMutatingTool, isCreativeTool } from './domain.mjs';

const VERIFY_CMD_RE = /\b(test|vitest|jest|pytest|cargo test|go test|tsc|typecheck|lint|eslint|build|check|verify)\b/i;
const VERIFY_TOOL_RE = /(run_checks|look|look_at_media|get_frame|inspect|render_cloud|export|browser)/i;
const CREATIVE_REWORK_RE = /(delete_clips|remove_range|trim_clip|set_grade|execute_blender_code|sculta.*tx)/i;
const READ_ONLY_INSPECT_TOOL_RE = /^(read_file|view_file|list_dir|find_by_name|grep_search|search_web|read_url_content|list_resources|read_resource|list_plugin_accounts|mcp_agy-fast_fast_batch_search|mcp_agy-fast_fast_quick_outline|mcp_agy-fast_fast_read_slices|mcp_office-viewer_office_office_read|mcp_office-viewer_office_office_link|iwdb_stats|iwdb_dashboard|iwdb_recall)$/i;
const ERROR_CONTENT_RE = /(Command exited with code [1-9]|Exit code: [1-9]|Error:|TypeError:|SyntaxError:|FAIL\b|FAILED|AssertionError|Traceback \(most recent|ENOENT|EPERM|compilation failed)/i;
const CLEAN_EXIT_ZERO_RE = /(?:Command exited with code 0|Exit code:\s*0\b)/i;
const NONZERO_EXIT_RE = /(?:Command exited with code [1-9]|Exit code:\s*[1-9]\d*\b)/i;

// Constant-time byte-offset incremental reader: even a 100MB transcript reads only the new tail (<10ms).
export function readTranscriptDelta(transcriptPath, previousByteOffset = 0) {
  if (!transcriptPath || !fs.existsSync(transcriptPath)) {
    return { entries: [], nextByteOffset: previousByteOffset, maxStepIndex: -1 };
  }

  const stat = fs.statSync(transcriptPath);
  let startOffset = previousByteOffset;
  if (startOffset > stat.size || startOffset < 0) {
    startOffset = 0;
  }
  const bytesToRead = stat.size - startOffset;
  if (bytesToRead <= 0) {
    return { entries: [], nextByteOffset: stat.size, maxStepIndex: -1 };
  }

  const fd = fs.openSync(transcriptPath, 'r');
  let chunk;
  try {
    const buf = Buffer.allocUnsafe(bytesToRead);
    const bytesRead = fs.readSync(fd, buf, 0, bytesToRead, startOffset);
    chunk = buf.subarray(0, bytesRead);
  } finally {
    fs.closeSync(fd);
  }

  const lastNewline = chunk.lastIndexOf(0x0a);
  let consumedBytes = chunk.length;
  let textToParse = '';

  if (lastNewline === -1) {
    // Check if the single line is valid complete JSON (final line without trailing newline)
    const candidate = chunk.toString('utf8').trim();
    if (candidate) {
      try {
        const parsed = JSON.parse(candidate);
        return {
          entries: [parsed],
          nextByteOffset: startOffset + chunk.length,
          maxStepIndex: typeof parsed.step_index === 'number' ? parsed.step_index : -1,
        };
      } catch {
        return { entries: [], nextByteOffset: startOffset, maxStepIndex: -1 };
      }
    }
    return { entries: [], nextByteOffset: startOffset, maxStepIndex: -1 };
  } else {
    consumedBytes = lastNewline + 1;
    textToParse = chunk.subarray(0, consumedBytes).toString('utf8');
    // Check if remainder after lastNewline is also a valid JSON line
    if (consumedBytes < chunk.length) {
      const rem = chunk.subarray(consumedBytes).toString('utf8').trim();
      if (rem) {
        try {
          JSON.parse(rem);
          textToParse += '\n' + rem;
          consumedBytes = chunk.length;
        } catch {
          // Leave partial trailing line for next delta read
        }
      }
    }
  }

  const entries = [];
  let maxStepIndex = -1;
  for (const rawLine of textToParse.split('\n')) {
    const line = rawLine.trim();
    if (!line) continue;
    try {
      const obj = JSON.parse(line);
      entries.push(obj);
      if (typeof obj.step_index === 'number' && obj.step_index > maxStepIndex) {
        maxStepIndex = obj.step_index;
      }
    } catch {
      // Skip malformed line safely
    }
  }

  return {
    entries,
    nextByteOffset: startOffset + consumedBytes,
    maxStepIndex,
  };
}

function safeParseArgValue(val) {
  if (typeof val !== 'string') return val;
  const trimmed = val.trim();
  if ((trimmed.startsWith('"') && trimmed.endsWith('"')) || (trimmed.startsWith('[') && trimmed.endsWith(']')) || (trimmed.startsWith('{') && trimmed.endsWith('}'))) {
    try {
      return JSON.parse(trimmed);
    } catch {
      return val;
    }
  }
  return val;
}

function extractPathsFromArgs(args) {
  const paths = [];
  if (!args || typeof args !== 'object') return paths;
  for (const key of ['Path', 'path', 'file', 'File', 'TargetFile']) {
    if (args[key]) {
      const v = safeParseArgValue(args[key]);
      if (typeof v === 'string') paths.push(v);
    }
  }
  if (args.edits) {
    const edits = safeParseArgValue(args.edits);
    if (Array.isArray(edits)) {
      for (const e of edits) {
        if (e && typeof e.path === 'string') paths.push(e.path);
      }
    }
  }
  return paths;
}

function extractCommandLine(args) {
  if (!args || typeof args !== 'object') return '';
  const v = safeParseArgValue(args.CommandLine || args.command || '');
  return typeof v === 'string' ? v : '';
}

function stripUserRequestTag(content) {
  const text = String(content || '');
  const m = text.match(/<USER_REQUEST>([\s\S]*?)<\/USER_REQUEST>/);
  return (m ? m[1] : text).trim();
}

export function extractTurnTelemetry(entries, fallbackUserPrompt = '', { nowMs = null } = {}) {
  // Slice from the last USER_INPUT in delta if present
  let lastUserIdx = -1;
  for (let i = entries.length - 1; i >= 0; i--) {
    if (entries[i].type === 'USER_INPUT') {
      lastUserIdx = i;
      break;
    }
  }
  const turnEntries = lastUserIdx >= 0 ? entries.slice(lastUserIdx) : entries;

  let userPrompt = fallbackUserPrompt;
  if (lastUserIdx >= 0 && entries[lastUserIdx].content) {
    userPrompt = stripUserRequestTag(entries[lastUserIdx].content);
  }

  let invCount = 0;
  let toolCount = 0;
  let prodToolCount = 0;
  let writeToolCount = 0;
  let creativeToolCount = 0;
  let verifyActions = 0;
  let verifyPassed = 0;
  let verifyFailed = 0;
  let errorCount = 0;
  let repeatedCmdFailures = 0;
  let totalInputTokens = 0;
  let totalCacheReadTokens = 0;
  let totalOutputTokens = 0;
  let modelName = '';

  const toolNames = [];
  const touchedPaths = new Set();
  const fileEditCounts = new Map();
  const postErrorFileEditCounts = new Map();
  const creativeOpCounts = new Map();
  let hasSeenError = false;
  const frictionSpans = [];
  const highlightSpans = [];

  let firstTs = null;
  let lastTs = null;
  let pendingToolQueue = [];
  let consecutiveErrors = 0;
  let errorBurstStart = null;
  let lastFailedCmd = '';

  for (const entry of turnEntries) {
    if (entry.created_at) {
      const ts = Date.parse(entry.created_at);
      if (!Number.isNaN(ts)) {
        if (firstTs === null || ts < firstTs) firstTs = ts;
        if (lastTs === null || ts > lastTs) lastTs = ts;
      }
    }

    if (entry.type === 'PLANNER_RESPONSE') {
      invCount++;
      if (entry.model) modelName = String(entry.model);
      totalInputTokens += Number(entry.input_tokens || 0);
      totalCacheReadTokens += Number(entry.cache_read_tokens || 0);
      totalOutputTokens += Number(entry.output_tokens || 0);

      const calls = Array.isArray(entry.tool_calls) ? entry.tool_calls : [];
      for (const tc of calls) {
        const name = tc.name || '';
        const args = tc.args || {};
        toolCount++;
        toolNames.push(name);
        if (isProductionTool(name)) prodToolCount++;
        if (isWriteOrMutatingTool(name)) writeToolCount++;
        if (isCreativeTool(name)) creativeToolCount++;

        const paths = extractPathsFromArgs(args);
        for (const p of paths) {
          touchedPaths.add(p);
          if (isWriteOrMutatingTool(name)) {
            fileEditCounts.set(p, (fileEditCounts.get(p) || 0) + 1);
            if (hasSeenError) {
              postErrorFileEditCounts.set(p, (postErrorFileEditCounts.get(p) || 0) + 1);
            }
          }
        }

        const cmdLine = extractCommandLine(args);
        const isVerify = VERIFY_TOOL_RE.test(name) || (cmdLine && VERIFY_CMD_RE.test(cmdLine));
        if (isVerify) verifyActions++;

        if (CREATIVE_REWORK_RE.test(name)) {
          creativeOpCounts.set(name, (creativeOpCounts.get(name) || 0) + 1);
        }

        pendingToolQueue.push({
          stepIndex: entry.step_index ?? -1,
          name,
          cmdLine,
          isVerify,
          paths,
        });
      }
    } else if (entry.source === 'TOOL' || (entry.type === 'GENERIC' && pendingToolQueue.length > 0)) {
      const tc = pendingToolQueue.shift() || { stepIndex: entry.step_index ?? -1, name: 'tool', cmdLine: '', isVerify: false };
      const content = String(entry.content || '');
      const isReadOnlyTool = READ_ONLY_INSPECT_TOOL_RE.test(tc.name || '');
      const explicitZeroExit = CLEAN_EXIT_ZERO_RE.test(content) && !NONZERO_EXIT_RE.test(content);
      const bodyIndicatesError = !isReadOnlyTool && !explicitZeroExit && ERROR_CONTENT_RE.test(content);
      const failed = entry.status === 'ERROR' || entry.status === 'FAILED' || bodyIndicatesError;

      if (failed) {
        hasSeenError = true;
        errorCount++;
        consecutiveErrors++;
        if (errorBurstStart === null) errorBurstStart = entry.step_index ?? tc.stepIndex;
        if (tc.isVerify) verifyFailed++;
        const sig = tc.cmdLine ? `${tc.name}:${tc.cmdLine.slice(0, 60)}` : tc.name;
        if (sig && sig === lastFailedCmd) {
          repeatedCmdFailures++;
        }
        lastFailedCmd = sig;
      } else {
        if (consecutiveErrors >= 2) {
          frictionSpans.push({
            type: 'error_burst',
            startStep: errorBurstStart,
            endStep: entry.step_index ?? tc.stepIndex,
            count: consecutiveErrors,
            tool: tc.name,
          });
        }
        consecutiveErrors = 0;
        errorBurstStart = null;
        lastFailedCmd = '';
        if (tc.isVerify) verifyPassed++;
      }
    }
  }

  if (consecutiveErrors >= 2) {
    frictionSpans.push({
      type: 'trailing_error_burst',
      startStep: errorBurstStart,
      endStep: turnEntries[turnEntries.length - 1]?.step_index ?? -1,
      count: consecutiveErrors,
    });
  }

  // Only count genuine error-driven thrashing (repeatedly patching the same file AFTER errors)
  // or extreme blind re-editing (>=6 edits to the exact same file in one turn).
  // Normal 3-4 step incremental authoring with 0 errors is NOT thrashing!
  let thrashCount = 0;
  for (const [filePath, count] of fileEditCounts.entries()) {
    const postErrCount = postErrorFileEditCounts.get(filePath) || 0;
    if (postErrCount >= 3) {
      thrashCount += postErrCount - 2;
      frictionSpans.push({ type: 'error_driven_thrashing', target: filePath, edits: postErrCount });
    } else if (count >= 6) {
      thrashCount += count - 5;
      frictionSpans.push({ type: 'excessive_file_rework', target: filePath, edits: count });
    }
  }

  let creativeReworkCount = 0;
  for (const [opName, count] of creativeOpCounts.entries()) {
    if (count >= 3) {
      creativeReworkCount += count - 2;
      frictionSpans.push({ type: 'creative_rework', tool: opName, count });
    }
  }

  if (writeToolCount >= 2 && errorCount === 0 && thrashCount === 0 && verifyPassed > 0) {
    highlightSpans.push({
      type: 'clean_verified_delivery',
      assets: touchedPaths.size,
      verifyPassed,
      toolCount,
    });
  }

  const cacheDenom = totalInputTokens + totalCacheReadTokens;
  const cacheRatio = cacheDenom > 0 ? totalCacheReadTokens / cacheDenom : 0.5;
  const totalTokens = totalInputTokens + totalCacheReadTokens + totalOutputTokens;
  let effectiveEndTs = lastTs;
  if (firstTs !== null && nowMs !== null && nowMs >= firstTs && nowMs - firstTs < 3600000) {
    effectiveEndTs = effectiveEndTs !== null ? Math.max(effectiveEndTs, nowMs) : nowMs;
  }
  const durationSec = firstTs !== null && effectiveEndTs !== null ? Math.max(0, (effectiveEndTs - firstTs) / 1000) : 0;

  return {
    userPrompt,
    hasNewUserInput: lastUserIdx >= 0,
    modelName,
    invCount,
    toolCount,
    prodToolCount,
    writeToolCount,
    creativeToolCount,
    assetCount: touchedPaths.size,
    touchedPaths: Array.from(touchedPaths),
    toolNames,
    verifyActions,
    verifyPassed,
    verifyFailed,
    errorCount,
    repeatedCmdFailures,
    thrashCount,
    creativeReworkCount,
    cacheRatio,
    totalInputTokens,
    totalCacheReadTokens,
    totalOutputTokens,
    totalTokens,
    durationSec: Number(durationSec.toFixed(2)),
    frictionSpans,
    highlightSpans,
    trailingError: consecutiveErrors > 0,
  };
}

// Compact human-readable execution trajectory summary for LLM delayed distillation (0-bloat factual evidence).
export function formatTrajectoryEvidence({ toolCount = 0, writeToolCount = 0, verifyActions = 0, verifyPassed = 0, verifyFailed = 0, errorCount = 0, thrashCount = 0, creativeReworkCount = 0, frictionSpans = [], highlightSpans = [], durationSec = 0 } = {}) {
  const parts = [`工具${toolCount}次(写${writeToolCount}/验${verifyActions})`];
  if (verifyPassed > 0 || verifyFailed > 0) {
    parts.push(`验证${verifyPassed}通${verifyFailed}败`);
  }
  if (errorCount > 0) parts.push(`报错${errorCount}次`);
  if (thrashCount > 0) parts.push(`错后返修${thrashCount}次`);
  if (creativeReworkCount > 0) parts.push(`创作重做${creativeReworkCount}次`);
  if (durationSec > 0) parts.push(`耗时${Math.round(durationSec)}s`);
  if (Array.isArray(frictionSpans) && frictionSpans.length > 0) {
    const fLabels = frictionSpans
      .slice(0, 2)
      .map((f) => (f.tool ? `${f.type}(${f.tool})` : f.type))
      .join(',');
    parts.push(`摩擦:${fLabels}`);
  }
  if (Array.isArray(highlightSpans) && highlightSpans.length > 0) {
    const hLabels = highlightSpans
      .slice(0, 2)
      .map((h) => h.type)
      .join(',');
    parts.push(`亮点:${hLabels}`);
  }
  return parts.join(' · ');
}
