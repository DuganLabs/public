/**
 * Strict email validation and address verification.
 *
 * - Rejects malformed syntax, whitespace, consecutive dots, missing/invalid TLDs,
 *   and known disposable/throwaway email domains.
 * - Only local development creates a verification preview. No mail is sent.
 * - Previously issued tokens remain redeemable until expiry or first use.
 */

import type { Env } from '../env';
import { newId } from './response';

const EMAIL_PATTERN =
  /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]{1,64}@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/i;

const DISPOSABLE_DOMAINS = new Set([
  'mailinator.com',
  'guerrillamail.com',
  '10minutemail.com',
  'tempmail.com',
  'temp-mail.org',
  'yopmail.com',
  'sharklasers.com',
  'trashmail.com',
  'throwawaymail.com',
  'dispostable.com',
]);

const VERIFY_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours

export interface EmailValidationResult {
  readonly valid: boolean;
  readonly email: string;
  readonly reason?: string;
}

export function validateEmailAddress(raw: string): EmailValidationResult {
  const email = String(raw ?? '')
    .trim()
    .toLowerCase();
  if (!email || email.length > 254) {
    return {
      valid: false,
      email,
      reason: 'Please enter a valid email address.',
    };
  }
  if (!EMAIL_PATTERN.test(email)) {
    return {
      valid: false,
      email,
      reason: 'Please enter a valid email address.',
    };
  }
  const [local, domain] = email.split('@');
  if (
    !local ||
    !domain ||
    local.startsWith('.') ||
    local.endsWith('.') ||
    local.includes('..') ||
    domain.includes('..')
  ) {
    return {
      valid: false,
      email,
      reason: 'Please enter a valid email address.',
    };
  }
  const labels = domain.split('.');
  const tld = labels[labels.length - 1] ?? '';
  if (tld.length < 2 || !/^[a-z]+$/i.test(tld)) {
    return {
      valid: false,
      email,
      reason: 'Please enter a valid email domain.',
    };
  }
  if (DISPOSABLE_DOMAINS.has(domain)) {
    return {
      valid: false,
      email,
      reason:
        'Please use a permanent email address rather than a disposable inbox.',
    };
  }
  return { valid: true, email };
}

export async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(value),
  );
  return Array.from(new Uint8Array(digest), (b) =>
    b.toString(16).padStart(2, '0'),
  ).join('');
}

function generateToken(): string {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  let bin = '';
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i] ?? 0);
  }
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export async function sendEmailVerification(
  env: Env,
  input: {
    readonly subjectType: 'user' | 'customer' | 'consumer';
    readonly subjectId: string;
    readonly email: string;
    readonly firstName?: string;
  },
): Promise<{ readonly sent: false; readonly devVerifyUrl?: string }> {
  // A configured sender does not authorize issuing tokens during private rollout.
  if (env.ENVIRONMENT !== 'development') return { sent: false };
  const checked = validateEmailAddress(input.email);
  if (!checked.valid) return { sent: false };

  const rawToken = generateToken();
  const tokenHash = await sha256Hex(rawToken);
  const now = new Date();
  const expiresAt = new Date(now.getTime() + VERIFY_TTL_MS).toISOString();

  await env.DB.prepare(
    `INSERT INTO email_verification_tokens (
       id, subject_type, subject_id, email, token_hash, expires_at, created_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(
      newId(),
      input.subjectType,
      input.subjectId,
      checked.email,
      tokenHash,
      expiresAt,
      now.toISOString(),
    )
    .run();

  return {
    sent: false,
    devVerifyUrl: `/verify-email?token=${encodeURIComponent(rawToken)}`,
  };
}

export async function verifyEmailToken(
  env: Env,
  rawToken: string,
): Promise<
  | {
      readonly ok: true;
      readonly email: string;
      readonly subjectType: 'user' | 'customer' | 'consumer';
    }
  | {
      readonly ok: false;
      readonly code: 'MISSING_TOKEN' | 'INVALID_TOKEN' | 'TOKEN_EXPIRED';
      readonly message: string;
    }
> {
  const token = String(rawToken ?? '').trim();
  if (!token) {
    return {
      ok: false,
      code: 'MISSING_TOKEN',
      message: 'Verification token is required.',
    };
  }

  const tokenHash = await sha256Hex(token);
  const record = await env.DB.prepare(
    `SELECT id, subject_type, subject_id, email, expires_at
     FROM email_verification_tokens
     WHERE token_hash = ? AND used_at IS NULL`,
  )
    .bind(tokenHash)
    .first<{
      id: string;
      subject_type: 'user' | 'customer' | 'consumer';
      subject_id: string;
      email: string;
      expires_at: string;
    }>();

  if (!record) {
    return {
      ok: false,
      code: 'INVALID_TOKEN',
      message: 'This verification link is invalid or has already been used.',
    };
  }

  if (Date.parse(record.expires_at) < Date.now()) {
    return {
      ok: false,
      code: 'TOKEN_EXPIRED',
      message: 'This verification link has expired. Request a new one.',
    };
  }

  const now = new Date().toISOString();
  const table =
    record.subject_type === 'customer'
      ? 'customers'
      : record.subject_type === 'consumer'
        ? 'consumer_accounts'
        : 'users';
  await env.DB.batch([
    env.DB.prepare(
      'UPDATE email_verification_tokens SET used_at = ? WHERE id = ?',
    ).bind(now, record.id),
    env.DB.prepare(
      `UPDATE ${table} SET email_verified_at = ?, updated_at = ? WHERE id = ?`,
    ).bind(now, now, record.subject_id),
  ]);

  return {
    ok: true,
    email: record.email,
    subjectType: record.subject_type,
  };
}
