import { env } from '../config/env';

let keepAliveTimer: NodeJS.Timeout | null = null;

/**
 * Periodic self-ping to prevent Render Free Web Services from spinning down
 * after 15 minutes of inactivity. Works together with external GitHub Actions cron.
 */
export function startKeepAliveJob() {
  const baseUrl = (env.KEEPALIVE_URL || env.RENDER_EXTERNAL_URL || '').trim().replace(/\/+$/, '');
  if (!baseUrl) {
    return;
  }

  const pingUrl = baseUrl.endsWith('/ping') || baseUrl.endsWith('/health') ? baseUrl : `${baseUrl}/ping`;
  const intervalMs = Math.max(1, env.KEEPALIVE_INTERVAL_MINUTES) * 60 * 1000;

  if (keepAliveTimer) return;

  const doPing = async () => {
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 10_000);
      const res = await fetch(pingUrl, {
        method: 'GET',
        headers: { 'User-Agent': 'SAFCO-KeepAlive/1.0' },
        signal: controller.signal,
      });
      clearTimeout(timeout);
      console.log(`[KeepAlive] Pinged ${pingUrl} -> HTTP ${res.status}`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.warn(`[KeepAlive] Ping failed for ${pingUrl}: ${msg}`);
    }
  };

  keepAliveTimer = setInterval(() => {
    void doPing();
  }, intervalMs);

  console.log(`💓 SAFCO Keep-Alive ping active -> ${pingUrl} (every ${env.KEEPALIVE_INTERVAL_MINUTES} min)`);
}

export function stopKeepAliveJob() {
  if (keepAliveTimer) {
    clearInterval(keepAliveTimer);
    keepAliveTimer = null;
  }
}
