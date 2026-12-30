import type { NotificationEnv as Env } from './env';

/**
 * Twilio's published US long-code outbound SMS list price, per segment,
 * in micro-USD (1 USD = 1_000_000). Carrier fees are not in this number;
 * a status-callback Price reconciles them. Cents cannot represent $0.0083.
 */
export { TWILIO_US_SMS_SEGMENT_MICRO_USD } from '../../models/src/sms-rate.mjs';

/** 1 cent = 10_000 micro-USD. Top-ups are Stripe charges, so they stay in cents. */
export const MICRO_USD_PER_CENT = 10_000;

/** Default auto top-up. $10 is above Stripe's $0.50 minimum. */
export const DEFAULT_USAGE_TOPUP_CENTS = 1000;

/** Default balance that triggers a top-up. $2. */
export const DEFAULT_USAGE_THRESHOLD_CENTS = 200;

export interface SmsPayload {
  to: string;
  body: string;
  /**
   * Twilio status callback. Contractor SMS requires a verified callback
   * before the sender can reserve funds.
   */
  statusCallback?: string;
}

export interface SmsResult {
  success: boolean;
  error?: string;
  /** Twilio MessageSid when the API returned one. */
  sid?: string;
}

/** Credentials are a readiness prerequisite, not proof of sender approval. */
export function smsSenderConfigured(env: Env): boolean {
  return Boolean(
    env.TWILIO_ACCOUNT_SID?.trim() &&
      env.TWILIO_AUTH_TOKEN?.trim() &&
      env.TWILIO_FROM_NUMBER?.trim(),
  );
}

/** Send an SMS via Twilio REST API. Missing credentials never simulate delivery. */
export async function sendSms(
  env: Env,
  payload: SmsPayload,
): Promise<SmsResult> {
  const account = env.TWILIO_ACCOUNT_SID?.trim();
  const token = env.TWILIO_AUTH_TOKEN?.trim();
  const from = env.TWILIO_FROM_NUMBER?.trim();
  if (!account || !token || !from) {
    return { success: false, error: 'SMS is not configured.' };
  }

  try {
    const twilioUrl = `https://api.twilio.com/2010-04-01/Accounts/${account}/Messages.json`;
    const twilioAuth = btoa(`${account}:${token}`);

    const formBody = new URLSearchParams({
      To: payload.to,
      From: from,
      Body: payload.body,
    });
    if (payload.statusCallback) {
      formBody.set('StatusCallback', payload.statusCallback);
    }

    const response = await fetch(twilioUrl, {
      method: 'POST',
      headers: {
        Authorization: `Basic ${twilioAuth}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: formBody.toString(),
    });

    if (!response.ok) {
      // Provider error bodies can contain phone numbers or message content.
      // Retain the numeric Twilio error code without exposing that body.
      const failure = (await response.json().catch(() => null)) as {
        code?: unknown;
      } | null;
      const code = typeof failure?.code === 'number' ? failure.code : null;
      const error = `Twilio ${response.status}${code === null ? '' : ` (${code})`}`;
      console.error('Twilio SMS failed:', error);
      return { success: false, error };
    }

    let sid: string | undefined;
    try {
      const data = (await response.json()) as { sid?: unknown };
      if (typeof data.sid === 'string' && data.sid.length > 0) sid = data.sid;
    } catch {
      sid = undefined;
    }
    return { success: true, sid };
  } catch {
    console.error('Twilio SMS request failed');
    return { success: false, error: 'SMS request failed' };
  }
}
