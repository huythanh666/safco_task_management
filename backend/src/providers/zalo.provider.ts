import crypto from 'crypto';
import { ZaloProviderMode } from '@prisma/client';

const ZALO_BOT_API_BASE = 'https://bot-api.zaloplatforms.com';

export interface ZaloBotInfo {
  id: string;
  accountName: string;
  displayName: string;
  accountType?: string;
  canJoinGroups?: boolean;
}

export interface ZaloBotSendMessageRequest {
  chatId: string;
  text: string;
  botToken?: string;
}

export interface ZaloBotDeliveryResult {
  success: boolean;
  providerName: 'ZALO_BOT_MOCK' | 'ZALO_BOT_LIVE';
  externalMessageId?: string;
  errorCode?: string;
  errorMessage?: string;
}

export interface ZaloBotUpdateEvent {
  event_name?: string;
  message?: {
    message_id?: string;
    date?: number;
    message_type?: string;
    text?: string;
    from?: {
      id?: string;
      display_name?: string;
      is_bot?: boolean;
    };
    chat?: {
      id?: string;
      chat_type?: string;
    };
  };
}

export interface IZaloBotProvider {
  readonly providerName: 'ZALO_BOT_MOCK' | 'ZALO_BOT_LIVE';
  getMe(botToken?: string): Promise<ZaloBotInfo>;
  sendMessage(req: ZaloBotSendMessageRequest): Promise<ZaloBotDeliveryResult>;
  getUpdates(botToken?: string, timeoutSeconds?: number): Promise<ZaloBotUpdateEvent[]>;
  setWebhook(params: { botToken?: string; url: string; secretToken: string }): Promise<{ ok: boolean; description?: string }>;
  deleteWebhook(botToken?: string): Promise<{ ok: boolean }>;
}

/**
 * Mock Zalo Bot provider for automated tests & offline development.
 * Use chatId === 'SIMULATE_FAIL' to test resilience against Zalo API failures.
 */
export class MockZaloBotProvider implements IZaloBotProvider {
  public readonly providerName = 'ZALO_BOT_MOCK' as const;

  async getMe(): Promise<ZaloBotInfo> {
    return {
      id: '2654916797201548653',
      accountName: 'bot.wUeLkIyj',
      displayName: 'Bot Safco Agent (Mock)',
      accountType: 'BASIC',
      canJoinGroups: true,
    };
  }

  async sendMessage(req: ZaloBotSendMessageRequest): Promise<ZaloBotDeliveryResult> {
    if (req.chatId === 'SIMULATE_FAIL') {
      return {
        success: false,
        providerName: this.providerName,
        errorCode: 'MOCK_SIMULATED_ERROR',
        errorMessage: 'Simulated Zalo Bot API outage for resilience testing',
      };
    }

    return {
      success: true,
      providerName: this.providerName,
      externalMessageId: `mock_bot_${crypto.randomUUID().slice(0, 12)}`,
    };
  }

  async getUpdates(): Promise<ZaloBotUpdateEvent[]> {
    return [];
  }

  async setWebhook(): Promise<{ ok: boolean; description?: string }> {
    return { ok: true, description: 'Mock webhook registered' };
  }

  async deleteWebhook(): Promise<{ ok: boolean }> {
    return { ok: true };
  }
}

/**
 * Official Zalo Bot Platform HTTP API Provider (https://bot-api.zaloplatforms.com).
 * No Zalo OA required — works directly with Bot Token from Zalo Bot Creator.
 */
export class LiveZaloBotProvider implements IZaloBotProvider {
  public readonly providerName = 'ZALO_BOT_LIVE' as const;

  private buildUrl(botToken: string, method: string): string {
    return `${ZALO_BOT_API_BASE}/bot${botToken}/${method}`;
  }

  async getMe(botToken?: string): Promise<ZaloBotInfo> {
    if (!botToken) {
      throw new Error('Thiếu Zalo Bot Token. Vui lòng cấu hình ZALO_BOT_TOKEN.');
    }

    const res = await fetch(this.buildUrl(botToken, 'getMe'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    const json = (await res.json()) as {
      ok?: boolean;
      error_code?: number;
      description?: string;
      result?: {
        id: string;
        account_name: string;
        display_name: string;
        account_type?: string;
        can_join_groups?: boolean;
      };
    };

    if (!res.ok || !json.ok || !json.result) {
      throw new Error(json.description || `Zalo Bot getMe thất bại (code: ${json.error_code ?? res.status})`);
    }

    return {
      id: json.result.id,
      accountName: json.result.account_name,
      displayName: json.result.display_name,
      accountType: json.result.account_type,
      canJoinGroups: json.result.can_join_groups,
    };
  }

  async sendMessage(req: ZaloBotSendMessageRequest): Promise<ZaloBotDeliveryResult> {
    if (!req.botToken) {
      return {
        success: false,
        providerName: this.providerName,
        errorCode: 'MISSING_BOT_TOKEN',
        errorMessage: 'Chưa cấu hình Zalo Bot Token.',
      };
    }

    // Zalo Bot API text limit is 2000 characters
    const safeText = req.text.length > 1990 ? `${req.text.slice(0, 1987)}...` : req.text;

    try {
      const res = await fetch(this.buildUrl(req.botToken, 'sendMessage'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: req.chatId,
          text: safeText,
        }),
      });

      const json = (await res.json()) as {
        ok?: boolean;
        error_code?: number;
        description?: string;
        result?: { message_id?: string };
      };

      if (res.ok && json.ok) {
        return {
          success: true,
          providerName: this.providerName,
          externalMessageId: json.result?.message_id ?? `zbot_${Date.now()}`,
        };
      }

      return {
        success: false,
        providerName: this.providerName,
        errorCode: String(json.error_code ?? res.status),
        errorMessage: json.description ?? 'Zalo Bot API rejected sendMessage',
      };
    } catch (err) {
      return {
        success: false,
        providerName: this.providerName,
        errorCode: 'NETWORK_ERROR',
        errorMessage: err instanceof Error ? err.message : 'Lỗi kết nối mạng tới Zalo Bot API',
      };
    }
  }

  async getUpdates(botToken?: string, timeoutSeconds = 20): Promise<ZaloBotUpdateEvent[]> {
    if (!botToken) {
      throw new Error('Thiếu Zalo Bot Token.');
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), (timeoutSeconds + 10) * 1000);

    try {
      const res = await fetch(this.buildUrl(botToken, 'getUpdates'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ timeout: String(timeoutSeconds) }),
        signal: controller.signal,
      });

      const json = (await res.json()) as {
        ok?: boolean;
        error_code?: number;
        description?: string;
        result?: ZaloBotUpdateEvent | ZaloBotUpdateEvent[] | null;
      };

      if (!res.ok || !json.ok) {
        if (json.error_code === 408) return [];
        throw new Error(json.description || `getUpdates thất bại (${json.error_code ?? res.status})`);
      }

      if (!json.result) return [];
      return Array.isArray(json.result) ? json.result : [json.result];
    } finally {
      clearTimeout(timer);
    }
  }

  async setWebhook(params: {
    botToken?: string;
    url: string;
    secretToken: string;
  }): Promise<{ ok: boolean; description?: string }> {
    if (!params.botToken) {
      throw new Error('Thiếu Zalo Bot Token.');
    }

    const res = await fetch(this.buildUrl(params.botToken, 'setWebhook'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        url: params.url,
        secret_token: params.secretToken,
      }),
    });

    const json = (await res.json()) as { ok?: boolean; description?: string; error_code?: number };
    if (!res.ok || !json.ok) {
      throw new Error(json.description || `setWebhook thất bại (${json.error_code ?? res.status})`);
    }
    return { ok: true, description: json.description };
  }

  async deleteWebhook(botToken?: string): Promise<{ ok: boolean }> {
    if (!botToken) {
      throw new Error('Thiếu Zalo Bot Token.');
    }

    const res = await fetch(this.buildUrl(botToken, 'deleteWebhook'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    const json = (await res.json()) as { ok?: boolean; description?: string };
    if (!res.ok || !json.ok) {
      throw new Error(json.description || 'deleteWebhook thất bại');
    }
    return { ok: true };
  }
}

export function getZaloBotProvider(mode: ZaloProviderMode): IZaloBotProvider {
  return mode === ZaloProviderMode.LIVE ? new LiveZaloBotProvider() : new MockZaloBotProvider();
}
