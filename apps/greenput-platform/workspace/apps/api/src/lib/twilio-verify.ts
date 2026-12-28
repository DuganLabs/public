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

/** A partial Verify setup must never select a different delivery channel.
 * Recovery via Messages is available only when no Verify settings exist. */
export function otpTransport(env: Env): 'verify' | 'sms' | 'unavailable' {
  const key = env.TWILIO_API_KEY_SID;
  const secret = env.TWILIO_API_KEY_SECRET;
  const hasKeySetting = key !== undefined || secret !== undefined;
  const accountReady = Boolean(
    env.TWILIO_ACCOUNT_SID?.trim() && env.TWILIO_AUTH_TOKEN?.trim(),
  );
  if (env.TWILIO_VERIFY_SERVICE_SID !== undefined || hasKeySetting) {
    if (!env.TWILIO_VERIFY_SERVICE_SID?.trim()) return 'unavailable';
    const ready = hasKeySetting
      ? Boolean(key?.trim() && secret?.trim())
      : accountReady;
    return ready ? 'verify' : 'unavailable';
  }
  return accountReady && env.TWILIO_FROM_NUMBER?.trim() ? 'sms' : 'unavailable';
}

/** Local onboarding uses fictional NANP numbers only. No provider bindings
 * are permitted, even partially configured ones. */
export function phoneVerificationMode(env: Env, phone: string) {
  if (otpTransport(env) === 'verify') return 'verify';
  if (
    env.ENVIRONMENT === 'development' &&
    env.TWILIO_VERIFY_SERVICE_SID === undefined &&
    env.TWILIO_API_KEY_SID === undefined &&
    env.TWILIO_API_KEY_SECRET === undefined &&
    env.TWILIO_ACCOUNT_SID === undefined &&
    env.TWILIO_AUTH_TOKEN === undefined &&
    env.TWILIO_FROM_NUMBER === undefined &&
    /^\+1[2-9]\d{2}55501\d{2}$/.test(phone)
  )
    return 'simulation';
  return 'unavailable';
}

function buildTwilioAuthHeader(env: Env): string {
  if (env.TWILIO_API_KEY_SID && env.TWILIO_API_KEY_SECRET) {
    return `Basic ${btoa(`${env.TWILIO_API_KEY_SID}:${env.TWILIO_API_KEY_SECRET}`)}`;
  }
  return `Basic ${btoa(`${env.TWILIO_ACCOUNT_SID}:${env.TWILIO_AUTH_TOKEN}`)}`;
}

export async function startTwilioVerification(
  env: Env,
  toE164: string,
): Promise<VerifyStartResult> {
  const mode = phoneVerificationMode(env, toE164);
  if (mode === 'unavailable') return { ok: false };
  if (mode === 'simulation') {
    return { ok: true, status: 'pending', sid: 'VE_DEV_LOCAL' };
  }

  const body = new URLSearchParams({
    To: toE164,
    Channel: 'sms',
  });

  try {
    const res = await fetch(
      `${TWILIO_VERIFY_BASE}/${env.TWILIO_VERIFY_SERVICE_SID}/Verifications`,
      {
        method: 'POST',
        headers: {
          Authorization: buildTwilioAuthHeader(env),
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: body.toString(),
      },
    );

    if (!res.ok) {
      return {
        ok: false,
        error: `Twilio Verify start failed (${res.status})`,
      };
    }

    const data = (await res.json()) as { sid?: string; status?: string };
    return {
      ok: true,
      sid: data.sid,
      status: data.status ?? 'pending',
    };
  } catch {
    return {
      ok: false,
      error: 'Twilio Verify request failed',
    };
  }
}

export async function checkTwilioVerification(
  env: Env,
  toE164: string,
  code: string,
): Promise<VerifyCheckResult> {
  const mode = phoneVerificationMode(env, toE164);
  if (mode === 'unavailable') return { ok: false, approved: false };
  if (mode === 'simulation') {
    const approved = code === toE164.slice(-6);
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
      `${TWILIO_VERIFY_BASE}/${env.TWILIO_VERIFY_SERVICE_SID}/VerificationCheck`,
      {
        method: 'POST',
        headers: {
          Authorization: buildTwilioAuthHeader(env),
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: body.toString(),
      },
    );

    if (!res.ok) {
      return {
        ok: false,
        approved: false,
        error: `Twilio Verify check failed (${res.status})`,
      };
    }

    const data = (await res.json()) as { status?: string; valid?: boolean };
    const approved =
      data.status === undefined
        ? data.valid === true
        : data.status === 'approved' && data.valid !== false;
    return {
      ok: true,
      approved,
      status: data.status ?? (approved ? 'approved' : 'pending'),
    };
  } catch {
    return {
      ok: false,
      approved: false,
      error: 'Twilio Verify request failed',
    };
  }
}
