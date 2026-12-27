import crypto from 'crypto';
import { ZaloProviderMode } from '@prisma/client';

export interface ZaloTextMessageRequest {
  zaloUserId: string;
  text: string;
  accessToken?: string;
}

export interface ZaloZbsTemplateRequest {
  zaloUserId: string;
  templateId: string;
  templateData: Record<string, string>;
  accessToken?: string;
}

export interface ZaloDeliveryResult {
  success: boolean;
  providerName: 'ZALO_OA_MOCK' | 'ZALO_OA_LIVE';
  externalMessageId?: string;
  errorCode?: string;
  errorMessage?: string;
}

export interface ZaloOAuthTokenResult {
  accessToken: string;
  refreshToken: string;
  expiresInSeconds: number;
}

export interface IZaloNotificationProvider {
  readonly providerName: 'ZALO_OA_MOCK' | 'ZALO_OA_LIVE';
  sendTextMessage(req: ZaloTextMessageRequest): Promise<ZaloDeliveryResult>;
  sendZbsTemplate(req: ZaloZbsTemplateRequest): Promise<ZaloDeliveryResult>;
  refreshAccessToken(params: {
    appId: string;
    appSecret: string;
    refreshToken: string;
  }): Promise<ZaloOAuthTokenResult>;
  exchangeOAuthCode(params: {
    appId: string;
    appSecret: string;
    code: string;
  }): Promise<ZaloOAuthTokenResult>;
}

/**
 * Mock provider for development and automated testing.
 * Clearly identifies itself as ZALO_OA_MOCK and never pretends to be a live Zalo API call.
 * Use zaloUserId === 'SIMULATE_FAIL' to test resilience against Zalo API outages.
 */
export class MockZaloProvider implements IZaloNotificationProvider {
  public readonly providerName = 'ZALO_OA_MOCK' as const;

  async sendTextMessage(req: ZaloTextMessageRequest): Promise<ZaloDeliveryResult> {
    if (req.zaloUserId === 'SIMULATE_FAIL') {
      return {
        success: false,
        providerName: this.providerName,
        errorCode: 'MOCK_SIMULATED_ERROR',
        errorMessage: 'Simulated Zalo OA API outage for resilience testing',
      };
    }

    return {
      success: true,
      providerName: this.providerName,
      externalMessageId: `mock_oa_${crypto.randomUUID().slice(0, 12)}`,
    };
  }

  async sendZbsTemplate(req: ZaloZbsTemplateRequest): Promise<ZaloDeliveryResult> {
    if (req.zaloUserId === 'SIMULATE_FAIL') {
      return {
        success: false,
        providerName: this.providerName,
        errorCode: 'MOCK_ZBS_ERROR',
        errorMessage: 'Simulated ZBS template error',
      };
    }

    return {
      success: true,
      providerName: this.providerName,
      externalMessageId: `mock_zbs_${crypto.randomUUID().slice(0, 12)}`,
    };
  }

  async refreshAccessToken(): Promise<ZaloOAuthTokenResult> {
    return {
      accessToken: `mock_access_${crypto.randomUUID()}`,
      refreshToken: `mock_refresh_${crypto.randomUUID()}`,
      expiresInSeconds: 90000,
    };
  }

  async exchangeOAuthCode(): Promise<ZaloOAuthTokenResult> {
    return {
      accessToken: `mock_access_${crypto.randomUUID()}`,
      refreshToken: `mock_refresh_${crypto.randomUUID()}`,
      expiresInSeconds: 90000,
    };
  }
}

/**
 * Official Zalo OA OpenAPI v3 & ZBS Template Provider.
 * Requires valid company OA credentials configured via environment variables & OAuth.
 */
export class LiveZaloOAProvider implements IZaloNotificationProvider {
  public readonly providerName = 'ZALO_OA_LIVE' as const;

  async sendTextMessage(req: ZaloTextMessageRequest): Promise<ZaloDeliveryResult> {
    if (!req.accessToken) {
      return {
        success: false,
        providerName: this.providerName,
        errorCode: 'MISSING_ACCESS_TOKEN',
        errorMessage: 'Zalo OA access token chưa được kết nối qua OAuth.',
      };
    }

    try {
      const response = await fetch('https://openapi.zalo.me/v3.0/oa/message/cs', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          access_token: req.accessToken,
        },
        body: JSON.stringify({
          recipient: { user_id: req.zaloUserId },
          message: { text: req.text },
        }),
      });

      const json = (await response.json()) as {
        error?: number;
        message?: string;
        data?: { message_id?: string };
      };

      if (response.ok && json.error === 0) {
        return {
          success: true,
          providerName: this.providerName,
          externalMessageId: json.data?.message_id,
        };
      }

      return {
        success: false,
        providerName: this.providerName,
        errorCode: String(json.error ?? response.status),
        errorMessage: json.message ?? 'Zalo OA OpenAPI rejected request',
      };
    } catch (err) {
      return {
        success: false,
        providerName: this.providerName,
        errorCode: 'NETWORK_ERROR',
        errorMessage: err instanceof Error ? err.message : 'Network error calling Zalo OA API',
      };
    }
  }

  async sendZbsTemplate(req: ZaloZbsTemplateRequest): Promise<ZaloDeliveryResult> {
    if (!req.accessToken) {
      return {
        success: false,
        providerName: this.providerName,
        errorCode: 'MISSING_ACCESS_TOKEN',
        errorMessage: 'Zalo OA access token chưa được kết nối.',
      };
    }

    try {
      const response = await fetch('https://business.openapi.zalo.me/message/template', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          access_token: req.accessToken,
        },
        body: JSON.stringify({
          phone: req.zaloUserId,
          template_id: req.templateId,
          template_data: req.templateData,
        }),
      });

      const json = (await response.json()) as {
        error?: number;
        message?: string;
        data?: { msg_id?: string };
      };

      if (response.ok && json.error === 0) {
        return {
          success: true,
          providerName: this.providerName,
          externalMessageId: json.data?.msg_id,
        };
      }

      return {
        success: false,
        providerName: this.providerName,
        errorCode: String(json.error ?? response.status),
        errorMessage: json.message ?? 'Zalo ZBS API rejected template',
      };
    } catch (err) {
      return {
        success: false,
        providerName: this.providerName,
        errorCode: 'NETWORK_ERROR',
        errorMessage: err instanceof Error ? err.message : 'Network error calling Zalo ZBS API',
      };
    }
  }

  async refreshAccessToken(params: {
    appId: string;
    appSecret: string;
    refreshToken: string;
  }): Promise<ZaloOAuthTokenResult> {
    const body = new URLSearchParams({
      refresh_token: params.refreshToken,
      app_id: params.appId,
      grant_type: 'refresh_token',
    });

    const response = await fetch('https://oauth.zaloapp.com/v4/oa/access_token', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        secret_key: params.appSecret,
      },
      body,
    });

    const json = (await response.json()) as {
      access_token?: string;
      refresh_token?: string;
      expires_in?: string | number;
      error_name?: string;
      error_description?: string;
    };

    if (!response.ok || !json.access_token || !json.refresh_token) {
      throw new Error(json.error_description || json.error_name || 'Failed to refresh Zalo OA token');
    }

    return {
      accessToken: json.access_token,
      refreshToken: json.refresh_token,
      expiresInSeconds: Number(json.expires_in) || 90000,
    };
  }

  async exchangeOAuthCode(params: {
    appId: string;
    appSecret: string;
    code: string;
  }): Promise<ZaloOAuthTokenResult> {
    const body = new URLSearchParams({
      code: params.code,
      app_id: params.appId,
      grant_type: 'authorization_code',
    });

    const response = await fetch('https://oauth.zaloapp.com/v4/oa/access_token', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        secret_key: params.appSecret,
      },
      body,
    });

    const json = (await response.json()) as {
      access_token?: string;
      refresh_token?: string;
      expires_in?: string | number;
      error_description?: string;
    };

    if (!response.ok || !json.access_token || !json.refresh_token) {
      throw new Error(json.error_description || 'Failed to exchange Zalo OAuth code');
    }

    return {
      accessToken: json.access_token,
      refreshToken: json.refresh_token,
      expiresInSeconds: Number(json.expires_in) || 90000,
    };
  }
}

export function getZaloProvider(mode: ZaloProviderMode): IZaloNotificationProvider {
  return mode === ZaloProviderMode.LIVE ? new LiveZaloOAProvider() : new MockZaloProvider();
}
