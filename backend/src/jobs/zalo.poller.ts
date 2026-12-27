import { ZaloProviderMode } from '@prisma/client';
import { prisma } from '../config/prisma';
import { ZaloService } from '../modules/zalo/zalo.service';
import { getZaloBotProvider } from '../providers/zalo.provider';
import { decryptSecret } from '../utils/crypto';
import { env } from '../config/env';

let isRunning = false;
let shouldStop = false;
let lastPollAt: Date | null = null;
let lastError: string | null = null;
let processedCount = 0;

const recentMessageIds = new Set<string>();

function rememberMessageId(msgId?: string): boolean {
  if (!msgId) return true;
  if (recentMessageIds.has(msgId)) return false;
  recentMessageIds.add(msgId);
  if (recentMessageIds.size > 1000) {
    const oldest = recentMessageIds.values().next().value;
    if (oldest) recentMessageIds.delete(oldest);
  }
  return true;
}

async function pollLoop() {
  console.log('🤖 Zalo Bot Long-Polling listener started (listening for /link & messages)...');

  while (!shouldStop) {
    try {
      const acc = await ZaloService.getActiveAccount();
      // Only long-poll when LIVE, active, and no HTTPS webhook URL is set
      const webhookSetting = await prisma.systemSetting.findUnique({
        where: { settingKey: 'zalo_webhook_url' },
      });
      const hasWebhook = Boolean(
        webhookSetting?.settingValue &&
          typeof webhookSetting.settingValue === 'object' &&
          (webhookSetting.settingValue as { url?: string }).url
      );

      if (!acc.isActive || acc.providerMode !== ZaloProviderMode.LIVE || hasWebhook) {
        await new Promise((r) => setTimeout(r, 5000));
        continue;
      }

      const botToken = acc.encryptedAccessToken
        ? decryptSecret(acc.encryptedAccessToken)
        : env.ZALO_BOT_TOKEN || undefined;

      if (!botToken) {
        await new Promise((r) => setTimeout(r, 5000));
        continue;
      }

      const provider = getZaloBotProvider(ZaloProviderMode.LIVE);
      lastPollAt = new Date();
      const events = await provider.getUpdates(botToken, 20);
      lastError = null;

      for (const evt of events) {
        const msgId = evt.message?.message_id;
        if (!rememberMessageId(msgId)) continue;
        await ZaloService.processBotEvent(evt);
        processedCount += 1;
      }
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
      // Avoid tight error loop
      await new Promise((r) => setTimeout(r, 3000));
    }
  }

  isRunning = false;
  console.log('🤖 Zalo Bot Long-Polling listener stopped.');
}

export function startZaloBotPoller(): void {
  if (isRunning || env.NODE_ENV === 'test') return;
  isRunning = true;
  shouldStop = false;
  void pollLoop();
}

export function stopZaloBotPoller(): void {
  shouldStop = true;
}

export function getZaloPollerStatus() {
  return {
    isRunning,
    lastPollAt,
    lastError,
    processedCount,
  };
}
