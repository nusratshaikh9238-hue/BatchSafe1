import { logger } from '../config/logger.ts';

export function startExpiryWorker(
  scan: () => Promise<void> | void,
  intervalMs: number,
): { stop: () => Promise<void> } {
  if (!Number.isFinite(intervalMs) || intervalMs <= 0) {
    return { stop: async () => undefined };
  }

  let stopped = false;
  let activeScan: Promise<void> | null = null;
  const timer = setInterval(() => {
    if (stopped || activeScan) return;
    activeScan = Promise.resolve()
      .then(scan)
      .catch((error: unknown) => {
        logger.error('expiry_worker_failed', {
          errorType: error instanceof Error ? error.name : 'UnknownError',
        });
      })
      .finally(() => {
        activeScan = null;
      });
  }, intervalMs);
  timer.unref();

  return {
    stop: async () => {
      stopped = true;
      clearInterval(timer);
      await activeScan;
    },
  };
}
