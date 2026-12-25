import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { IwdbStore } from '../db/store.mjs';
import { buildOnboardingMarkdown, runHookSafe } from './common.mjs';

export function handleSessionStart(input, overrideDataDir) {
  const store = new IwdbStore(overrideDataDir);
  try {
    if (!store.config.enabled) return {};

    // Ensure Markdown files exist & pick up any manual edits
    store.syncFromMarkdown();
    // Periodic zero-bloat retention archival (runs at most once per 24h; <1ms when skipped)
    store.runRetentionMaintenance({ force: false });

    const conversationId = input.conversationId || 'default-session';
    const workspacePath = (Array.isArray(input.workspacePaths) && input.workspacePaths[0]) || input.cwd || '';
    store.getOrCreateSession(conversationId, workspacePath);

    const injectSteps = [];

    // 1. Optional chat onboarding (disabled by default in v0.3+ — onboarding now lives inside IWDB Dashboard modal!)
    const onboardingShown = store.getMeta('onboarding_shown');
    if (store.config.onboardingInChat && onboardingShown !== '1') {
      store.setMeta('onboarding_shown', '1');
      injectSteps.push({
        systemMessage: {
          systemMessage: '',
          metadata: {
            user_markdown: buildOnboardingMarkdown(),
          },
        },
      });
    }

    // 2. Per-turn T1/T2/T3 routing happens in PreInvocation so casual/meta turns stay 0-token even in project workspaces.
    return injectSteps.length > 0 ? { injectSteps } : {};
  } finally {
    store.close();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  runHookSafe((input) => handleSessionStart(input));
}
