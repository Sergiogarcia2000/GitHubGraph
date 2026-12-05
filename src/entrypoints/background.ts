import { browser } from 'wxt/browser';
import { handleBackgroundRequest } from '@/api/github-client';
import type { BackgroundRequest } from '@/messaging/protocol';

export default defineBackground(() => {
  browser.runtime.onMessage.addListener((message: unknown) => {
    if (
      !message ||
      typeof message !== 'object' ||
      !('type' in message) ||
      typeof (message as { type?: unknown }).type !== 'string'
    ) {
      return undefined;
    }

    return handleBackgroundRequest(message as BackgroundRequest).catch((err) => ({
      ok: false,
      error: {
        code: 'UNKNOWN',
        message: err instanceof Error ? err.message : 'Unexpected background error.',
      },
    }));
  });
});
