/**
 * Twilio Verify v2 client — strictly scoped to one-time onboarding and
 * account phone verification codes (no SMS marketing or outbound SMS chat).
 *
 * Prefers a scoped Twilio API Key (TWILIO_API_KEY_SID + TWILIO_API_KEY_SECRET)
 * over the master Account Auth Token when both are configured.
 */

import type { Env } from '../env';

const TWILIO_VERIFY_BASE = 'https://verify.twilio.com/v2/Services';

export interface VerifyStartResult {
  readonly ok: boolean;
  readonly status?: string;
  readonly sid?: string;
  readonly error?: string;
}

export interface VerifyCheckResult {
  readonly ok: boolean;
  readonly approved: boolean;
  readonly status?: string;
  readonly error?: string;
}

/**
 * Validate and normalize a U.S. mobile phone number to E.164 (`+1NXXNXXXXXX`).
 * Returns null for non-U.S. or malformed numbers.
 */
export function normalizeUsMobileE164(raw: string): string | null {
  const trimmed = raw.trim();
  const digits = trimmed.replace(/\D/g, '');
  const ten =
    digits.length === 11 && digits.startsWith('1') ? digits.slice(1) : digits;
  if (!/^[2-9]\d{2}[2-9]\d{6}$/.test(ten)) return null;
  return `+1${ten}`;
}

function buildTwilioAuthHeader(env: Env): string | null {
  if (env.TWILIO_API_KEY_SID && env.TWILIO_API_KEY_SECRET) {
    return `Basic ${btoa(`${env.TWILIO_API_KEY_SID}:${env.TWILIO_API_KEY_SECRET}`)}`;
  }
  if (env.TWILIO_ACCOUNT_SID && env.TWILIO_AUTH_TOKEN) {
    return `Basic ${btoa(`${env.TWILIO_ACCOUNT_SID}:${env.TWILIO_AUTH_TOKEN}`)}`;
  }
  return null;
}

export async function startTwilioVerification(
  env: Env,
  toE164: string,
): Promise<VerifyStartResult> {
  const serviceSid = env.TWILIO_VERIFY_SERVICE_SID;
  const authHeader = buildTwilioAuthHeader(env);

  if (!serviceSid || !authHeader) {
    console.log(`[TWILIO-VERIFY-DEV] Start SMS verification for ${toE164}`);
    return { ok: true, status: 'pending', sid: 'VE_DEV_LOCAL' };
  }

  const body = new URLSearchParams({
    To: toE164,
    Channel: 'sms',
  });

  try {
    const res = await fetch(
      `${TWILIO_VERIFY_BASE}/${serviceSid}/Verifications`,
      {
        method: 'POST',
        headers: {
          Authorization: authHeader,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: body.toString(),
      },
    );

    if (!res.ok) {
      const text = await res.text();
      return {
        ok: false,
        error: `Twilio Verify start failed (${res.status}): ${text}`,
      };
    }

    const data = (await res.json()) as { sid?: string; status?: string };
    return {
      ok: true,
      sid: data.sid,
      status: data.status ?? 'pending',
    };
  } catch (err: unknown) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Twilio Verify network error',
    };
  }
}

export async function checkTwilioVerification(
  env: Env,
  toE164: string,
  code: string,
): Promise<VerifyCheckResult> {
  const serviceSid = env.TWILIO_VERIFY_SERVICE_SID;
  const authHeader = buildTwilioAuthHeader(env);

  if (!serviceSid || !authHeader) {
    const approved = /^\d{6}$/.test(code);
    return {
      ok: true,
      approved,
      status: approved ? 'approved' : 'pending',
    };
  }

  const body = new URLSearchParams({
    To: toE164,
    Code: code,
  });

  try {
    const res = await fetch(
      `${TWILIO_VERIFY_BASE}/${serviceSid}/VerificationCheck`,
      {
        method: 'POST',
        headers: {
          Authorization: authHeader,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: body.toString(),
      },
    );

    if (!res.ok) {
      const text = await res.text();
      return {
        ok: false,
        approved: false,
        error: `Twilio Verify check failed (${res.status}): ${text}`,
      };
    }

    const data = (await res.json()) as { status?: string; valid?: boolean };
    const approved = data.status === 'approved' || data.valid === true;
    return {
      ok: true,
      approved,
      status: data.status ?? (approved ? 'approved' : 'pending'),
    };
  } catch (err: unknown) {
    return {
      ok: false,
      approved: false,
      error: err instanceof Error ? err.message : 'Twilio Verify network error',
    };
  }
}
