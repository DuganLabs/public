/**
 * Federated OAuth routes — Sign in with Google & Sign in with Apple.
 *
 * - Google: Authorization Code + PKCE (S256) + CSRF state/nonce stored in KV.
 * - Apple: Authorization Code (`response_mode=form_post`) + ES256 client secret
 *   JWT + clean handling of `@privaterelay.appleid.com` addresses (keyed by
 *   immutable `(provider, provider_subject)` in `oauth_identities` so private
 *   relay users keep stable identity across logins even when Apple omits email
 *   on subsequent callbacks).
 */

import { IRequest, Router } from 'itty-router';
import type { Env } from '../env';
import { error, json, newId } from '../lib/response';
import { createSession } from '../lib/session';
import { NO_PASSWORD } from '../lib/password';
import { computeTrialEndsAt } from '../lib/billing';
import { workspaceSlugCandidates } from '../../../../libs/shared/utils/src/workspace-slug';
import { DEFAULT_BRAND_PRIMARY_COLOR } from '@greenput/shared/models';

export const oauthRouter = Router({ base: '/api/auth/oauth' });

const STATE_TTL_SECONDS = 600;
const APPLE_PRIVATE_RELAY_DOMAIN = '@privaterelay.appleid.com';

interface StoredOAuthState {
  readonly provider: 'google' | 'apple';
  readonly nonce: string;
  readonly codeVerifier?: string;
  readonly redirectTo: string;
  /** 'consumer' mints a gp_portal cookie and routes to /portal. */
  readonly accountType?: 'contractor' | 'consumer';
}

interface AppleIdTokenClaims {
  readonly iss?: string;
  readonly aud?: string;
  readonly sub?: string;
  readonly email?: string;
  readonly email_verified?: boolean | string;
  readonly is_private_email?: boolean | string;
  readonly nonce?: string;
  readonly exp?: number;
}

function base64UrlEncode(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i] ?? 0);
  }
  return btoa(binary)
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

function base64UrlDecodeToString(input: string): string {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (padded.length % 4)) % 4;
  return atob(padded + '='.repeat(padLen));
}

function randomBase64Url(byteLength = 32): string {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return base64UrlEncode(bytes);
}

async function sha256Base64Url(input: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(input),
  );
  return base64UrlEncode(new Uint8Array(digest));
}

/** Detect Apple Hide My Email / Private Relay addresses cleanly. */
export function isApplePrivateRelayEmail(
  email: string,
  isPrivateEmailClaim?: boolean | string,
): boolean {
  if (isPrivateEmailClaim === true || isPrivateEmailClaim === 'true') {
    return true;
  }
  return email.trim().toLowerCase().endsWith(APPLE_PRIVATE_RELAY_DOMAIN);
}

/** Decode a JWT payload without mutating input (signature verified via token endpoint TLS + claims). */
export function decodeJwtPayload<T>(token: string): T | null {
  const parts = token.split('.');
  if (parts.length !== 3 || !parts[1]) return null;
  try {
    return JSON.parse(base64UrlDecodeToString(parts[1])) as T;
  } catch {
    return null;
  }
}

function resolveCallbackOrigin(req: Request): string {
  return new URL(req.url).origin;
}

function resolveAppOrigin(env: Env): string {
  return (env.APP_ORIGIN ?? 'https://app.greenput.com').replace(/\/+$/, '');
}

function safeRedirectPath(raw: string | null): string {
  if (!raw || !raw.startsWith('/') || raw.startsWith('//')) {
    return '/dashboard';
  }
  return raw;
}

async function importApplePrivateKey(pemOrBase64: string): Promise<CryptoKey> {
  const cleaned = pemOrBase64
    .replace(/-----BEGIN PRIVATE KEY-----/g, '')
    .replace(/-----END PRIVATE KEY-----/g, '')
    .replace(/\s+/g, '')
    .replace(/-/g, '+')
    .replace(/_/g, '/');
  const pad = (4 - (cleaned.length % 4)) % 4;
  const binary = atob(cleaned + '='.repeat(pad));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return crypto.subtle.importKey(
    'pkcs8',
    bytes,
    { name: 'ECDSA', namedCurve: 'P-256' },
    false,
    ['sign'],
  );
}

/** Mint an ES256 client_secret JWT for Apple's `/auth/token` endpoint. */
export async function createAppleClientSecret(env: Env): Promise<string> {
  if (
    !env.APPLE_OAUTH_PRIVATE_KEY ||
    !env.APPLE_OAUTH_TEAM_ID ||
    !env.APPLE_OAUTH_KEY_ID ||
    !env.APPLE_OAUTH_CLIENT_ID
  ) {
    throw new Error('Apple OAuth credentials are not configured');
  }
  const now = Math.floor(Date.now() / 1000);
  const header = base64UrlEncode(
    new TextEncoder().encode(
      JSON.stringify({ alg: 'ES256', kid: env.APPLE_OAUTH_KEY_ID, typ: 'JWT' }),
    ),
  );
  const payload = base64UrlEncode(
    new TextEncoder().encode(
      JSON.stringify({
        iss: env.APPLE_OAUTH_TEAM_ID,
        iat: now,
        exp: now + 300,
        aud: 'https://appleid.apple.com',
        sub: env.APPLE_OAUTH_CLIENT_ID,
      }),
    ),
  );
  const signingInput = `${header}.${payload}`;
  const key = await importApplePrivateKey(env.APPLE_OAUTH_PRIVATE_KEY);
  const signature = await crypto.subtle.sign(
    { name: 'ECDSA', hash: 'SHA-256' },
    key,
    new TextEncoder().encode(signingInput),
  );
  return `${signingInput}.${base64UrlEncode(new Uint8Array(signature))}`;
}

interface ProvisionedUser {
  readonly id: string;
  readonly workspaceId: string;
  readonly email: string;
  readonly firstName: string;
  readonly lastName: string;
  readonly role: string;
  readonly isPrivateRelay: boolean;
  readonly created: boolean;
}

/**
 * Resolve or provision a GreenPut user for a verified Google or Apple identity.
 * Looks up by `(provider, provider_subject)` first so Apple Private Relay users
 * keep a stable account even when Apple omits `email` on subsequent sign-ins.
 */
async function findOrCreateOAuthUser(
  env: Env,
  input: {
    readonly provider: 'google' | 'apple';
    readonly subject: string;
    readonly email: string | null;
    readonly firstName: string;
    readonly lastName: string;
    readonly isPrivateRelay: boolean;
  },
): Promise<ProvisionedUser> {
  const now = new Date().toISOString();

  // 1. Existing link by immutable (provider, provider_subject)
  const existingLink = await env.DB.prepare(
    `SELECT oi.user_id, oi.is_private_relay, u.workspace_id, u.email, u.first_name, u.last_name, u.role
     FROM oauth_identities oi
     JOIN users u ON u.id = oi.user_id
     WHERE oi.provider = ? AND oi.provider_subject = ?`,
  )
    .bind(input.provider, input.subject)
    .first<{
      user_id: string;
      is_private_relay: number;
      workspace_id: string;
      email: string;
      first_name: string;
      last_name: string;
      role: string;
    }>();

  if (existingLink) {
    await env.DB.prepare(
      `UPDATE oauth_identities SET updated_at = ? WHERE provider = ? AND provider_subject = ?`,
    )
      .bind(now, input.provider, input.subject)
      .run();
    return {
      id: existingLink.user_id,
      workspaceId: existingLink.workspace_id,
      email: existingLink.email,
      firstName: existingLink.first_name,
      lastName: existingLink.last_name,
      role: existingLink.role,
      isPrivateRelay: existingLink.is_private_relay === 1,
      created: false,
    };
  }

  const normalizedEmail = input.email?.trim().toLowerCase() || '';
  if (!normalizedEmail) {
    throw new Error('OAuth provider did not supply an email address');
  }

  // 2. Existing user with matching email — link this OAuth identity to them
  const existingUser = await env.DB.prepare(
    `SELECT id, workspace_id, email, first_name, last_name, role
     FROM users WHERE email = ?`,
  )
    .bind(normalizedEmail)
    .first<{
      id: string;
      workspace_id: string;
      email: string;
      first_name: string;
      last_name: string;
      role: string;
    }>();

  if (existingUser) {
    await env.DB.prepare(
      `INSERT INTO oauth_identities (id, user_id, provider, provider_subject, email, is_private_relay, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    )
      .bind(
        newId(),
        existingUser.id,
        input.provider,
        input.subject,
        normalizedEmail,
        input.isPrivateRelay ? 1 : 0,
        now,
        now,
      )
      .run();

    return {
      id: existingUser.id,
      workspaceId: existingUser.workspace_id,
      email: existingUser.email,
      firstName: existingUser.first_name,
      lastName: existingUser.last_name,
      role: existingUser.role,
      isPrivateRelay: input.isPrivateRelay,
      created: false,
    };
  }

  // 3. New account — create workspace, owner user, branding, and OAuth link atomically
  const workspaceId = newId();
  const userId = newId();
  const displayName =
    `${input.firstName} ${input.lastName}`.trim() ||
    normalizedEmail.split('@')[0] ||
    'GreenPut Workspace';
  const slug =
    workspaceSlugCandidates(displayName, workspaceId)[0] ??
    `shop-${workspaceId.slice(0, 8)}`;
  const trialEndsAt = computeTrialEndsAt(new Date(now));

  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO workspaces (
         id, name, slug, trade, phone, email, street, city, state, zip,
         billing_status, trial_started_at, trial_ends_at, created_at
       ) VALUES (?, ?, ?, 'general', '', ?, '', '', '', '', 'trialing', ?, ?, ?)`,
    ).bind(
      workspaceId,
      displayName,
      slug,
      normalizedEmail,
      now,
      trialEndsAt,
      now,
    ),
    env.DB.prepare(
      `INSERT INTO users (id, workspace_id, first_name, last_name, email, role, password_hash, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 'owner', ?, ?, ?)`,
    ).bind(
      userId,
      workspaceId,
      input.firstName || 'GreenPut',
      input.lastName || 'User',
      normalizedEmail,
      NO_PASSWORD,
      now,
      now,
    ),
    env.DB.prepare(
      `INSERT INTO branding (id, workspace_id, primary_color, updated_at)
       VALUES (?, ?, ?, ?)`,
    ).bind(newId(), workspaceId, DEFAULT_BRAND_PRIMARY_COLOR, now),
    env.DB.prepare(
      `INSERT INTO oauth_identities (id, user_id, provider, provider_subject, email, is_private_relay, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    ).bind(
      newId(),
      userId,
      input.provider,
      input.subject,
      normalizedEmail,
      input.isPrivateRelay ? 1 : 0,
      now,
      now,
    ),
  ]);

  return {
    id: userId,
    workspaceId,
    email: normalizedEmail,
    firstName: input.firstName || 'GreenPut',
    lastName: input.lastName || 'User',
    role: 'owner',
    isPrivateRelay: input.isPrivateRelay,
    created: true,
  };
}

// ── Consumer OAuth (global consumer_accounts) ──────────────────────────────

/** Mirror customer-portal.ts's cookie rules — same name, domain, SameSite. */
function buildPortalCookie(token: string, env: Env, maxAge: number): string {
  const parts = [`gp_portal=${token}`, 'HttpOnly', 'Secure', 'Path=/'];
  parts.push(`Max-Age=${maxAge}`);
  if (env.ENVIRONMENT === 'production') {
    parts.push('Domain=.greenput.com');
    parts.push('SameSite=Lax');
  } else if (env.ENVIRONMENT === 'staging') {
    parts.push('Domain=.greenput.site');
    parts.push('SameSite=Lax');
  } else {
    parts.push('SameSite=Lax');
  }
  return parts.join('; ');
}

interface ConsumerIdentity {
  readonly id: string;
  readonly email: string;
  readonly firstName: string;
  readonly lastName: string;
  readonly isPrivateRelay: boolean;
  readonly created: boolean;
}

/**
 * Resolve or provision a global consumer_accounts identity for a verified
 * Google or Apple sign-in. Keyed on immutable `(provider, provider_subject)`
 * first so an Apple Private Relay user keeps a stable account even when Apple
 * omits `email` on subsequent callbacks.
 */
async function findOrCreateConsumerIdentity(
  env: Env,
  input: {
    readonly provider: 'google' | 'apple';
    readonly subject: string;
    readonly email: string | null;
    readonly firstName: string;
    readonly lastName: string;
    readonly isPrivateRelay: boolean;
  },
): Promise<ConsumerIdentity> {
  const now = new Date().toISOString();

  const existingLink = await env.DB.prepare(
    `SELECT coi.consumer_id, coi.is_private_relay, ca.email, ca.first_name, ca.last_name
     FROM consumer_oauth_identities coi
     JOIN consumer_accounts ca ON ca.id = coi.consumer_id
     WHERE coi.provider = ? AND coi.provider_subject = ?`,
  )
    .bind(input.provider, input.subject)
    .first<{
      consumer_id: string;
      is_private_relay: number;
      email: string;
      first_name: string;
      last_name: string;
    }>();

  if (existingLink) {
    await env.DB.prepare(
      `UPDATE consumer_oauth_identities SET updated_at = ?
       WHERE provider = ? AND provider_subject = ?`,
    )
      .bind(now, input.provider, input.subject)
      .run();
    return {
      id: existingLink.consumer_id,
      email: existingLink.email,
      firstName: existingLink.first_name,
      lastName: existingLink.last_name,
      isPrivateRelay: existingLink.is_private_relay === 1,
      created: false,
    };
  }

  const normalizedEmail = input.email?.trim().toLowerCase() || '';
  if (!normalizedEmail) {
    throw new Error('OAuth provider did not supply an email address');
  }

  // A consumer with this email already exists — attach the OAuth identity.
  const existingConsumer = await env.DB.prepare(
    'SELECT id, email, first_name, last_name FROM consumer_accounts WHERE email = ?',
  )
    .bind(normalizedEmail)
    .first<{
      id: string;
      email: string;
      first_name: string;
      last_name: string;
    }>();

  if (existingConsumer) {
    await env.DB.prepare(
      `INSERT INTO consumer_oauth_identities
         (id, consumer_id, provider, provider_subject, email, is_private_relay, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    )
      .bind(
        newId(),
        existingConsumer.id,
        input.provider,
        input.subject,
        normalizedEmail,
        input.isPrivateRelay ? 1 : 0,
        now,
        now,
      )
      .run();

    return {
      id: existingConsumer.id,
      email: existingConsumer.email,
      firstName: existingConsumer.first_name,
      lastName: existingConsumer.last_name,
      isPrivateRelay: input.isPrivateRelay,
      created: false,
    };
  }

  const consumerId = newId();
  const firstName =
    input.firstName || normalizedEmail.split('@')[0] || 'GreenPut';
  const lastName = input.lastName || '';

  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO consumer_accounts (
         id, email, first_name, last_name, email_verified_at, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ).bind(consumerId, normalizedEmail, firstName, lastName, now, now, now),
    env.DB.prepare(
      `INSERT INTO consumer_oauth_identities
         (id, consumer_id, provider, provider_subject, email, is_private_relay, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    ).bind(
      newId(),
      consumerId,
      input.provider,
      input.subject,
      normalizedEmail,
      input.isPrivateRelay ? 1 : 0,
      now,
      now,
    ),
  ]);

  return {
    id: consumerId,
    email: normalizedEmail,
    firstName,
    lastName,
    isPrivateRelay: input.isPrivateRelay,
    created: true,
  };
}

/** Mint a gp_portal session for a global consumer and return the cookie. */
async function createConsumerPortalSession(
  env: Env,
  consumer: ConsumerIdentity,
): Promise<string> {
  const token = newId();
  await env.SESSIONS.put(
    `portal:${token}`,
    JSON.stringify({
      consumerId: consumer.id,
      email: consumer.email,
      firstName: consumer.firstName,
      lastName: consumer.lastName,
    }),
    { expirationTtl: 60 * 60 * 24 * 7 },
  );
  return buildPortalCookie(token, env, 60 * 60 * 24 * 7);
}

// ── GET /api/auth/oauth/google/start ──────────────────────────────────────
oauthRouter.get('/google/start', async (req: IRequest, env: Env) => {
  if (!env.GOOGLE_OAUTH_CLIENT_ID) {
    return error(
      'Google Sign-In is not configured',
      503,
      'OAUTH_NOT_CONFIGURED',
    );
  }

  const reqUrl = new URL(req.url);
  const state = randomBase64Url(24);
  const nonce = randomBase64Url(24);
  const codeVerifier = randomBase64Url(48);
  const codeChallenge = await sha256Base64Url(codeVerifier);
  const redirectTo = safeRedirectPath(reqUrl.searchParams.get('redirect'));
  const accountType =
    reqUrl.searchParams.get('accountType') === 'consumer'
      ? 'consumer'
      : 'contractor';

  const stored: StoredOAuthState = {
    provider: 'google',
    nonce,
    codeVerifier,
    redirectTo,
    accountType,
  };
  await env.SESSIONS.put(`oauth_state:${state}`, JSON.stringify(stored), {
    expirationTtl: STATE_TTL_SECONDS,
  });

  const callbackUri = `${resolveCallbackOrigin(req as unknown as Request)}/api/auth/oauth/google/callback`;
  const authUrl = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  authUrl.searchParams.set('client_id', env.GOOGLE_OAUTH_CLIENT_ID);
  authUrl.searchParams.set('redirect_uri', callbackUri);
  authUrl.searchParams.set('response_type', 'code');
  authUrl.searchParams.set('scope', 'openid email profile');
  authUrl.searchParams.set('state', state);
  authUrl.searchParams.set('nonce', nonce);
  authUrl.searchParams.set('code_challenge', codeChallenge);
  authUrl.searchParams.set('code_challenge_method', 'S256');
  authUrl.searchParams.set('prompt', 'select_account');

  if (reqUrl.searchParams.get('mode') === 'json') {
    return json({ data: { authorizationUrl: authUrl.toString(), state } });
  }

  return new Response(null, {
    status: 302,
    headers: { Location: authUrl.toString() },
  });
});

// ── GET /api/auth/oauth/google/callback ───────────────────────────────────
oauthRouter.get('/google/callback', async (req: IRequest, env: Env) => {
  if (!env.GOOGLE_OAUTH_CLIENT_ID || !env.GOOGLE_OAUTH_CLIENT_SECRET) {
    return error(
      'Google Sign-In is not configured',
      503,
      'OAUTH_NOT_CONFIGURED',
    );
  }

  const reqUrl = new URL(req.url);
  const code = reqUrl.searchParams.get('code');
  const state = reqUrl.searchParams.get('state');
  if (!code || !state) {
    return error('Missing OAuth code or state', 400, 'INVALID_OAUTH_CALLBACK');
  }

  const rawState = await env.SESSIONS.get(`oauth_state:${state}`);
  if (!rawState) {
    return error('OAuth state expired or invalid', 400, 'INVALID_OAUTH_STATE');
  }
  await env.SESSIONS.delete(`oauth_state:${state}`);
  const stored = JSON.parse(rawState) as StoredOAuthState;
  if (stored.provider !== 'google' || !stored.codeVerifier) {
    return error('OAuth state provider mismatch', 400, 'INVALID_OAUTH_STATE');
  }

  const callbackUri = `${resolveCallbackOrigin(req as unknown as Request)}/api/auth/oauth/google/callback`;
  const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code,
      client_id: env.GOOGLE_OAUTH_CLIENT_ID,
      client_secret: env.GOOGLE_OAUTH_CLIENT_SECRET,
      redirect_uri: callbackUri,
      grant_type: 'authorization_code',
      code_verifier: stored.codeVerifier,
    }).toString(),
  });

  if (!tokenRes.ok) {
    return error('Google token exchange failed', 502, 'OAUTH_EXCHANGE_FAILED');
  }

  const tokenData = (await tokenRes.json()) as {
    access_token?: string;
    id_token?: string;
  };
  if (!tokenData.access_token) {
    return error(
      'Google token missing access_token',
      502,
      'OAUTH_EXCHANGE_FAILED',
    );
  }

  const userInfoRes = await fetch(
    'https://openidconnect.googleapis.com/v1/userinfo',
    {
      headers: { Authorization: `Bearer ${tokenData.access_token}` },
    },
  );
  if (!userInfoRes.ok) {
    return error(
      'Failed to fetch Google user profile',
      502,
      'OAUTH_PROFILE_FAILED',
    );
  }

  const profile = (await userInfoRes.json()) as {
    sub?: string;
    email?: string;
    email_verified?: boolean;
    given_name?: string;
    family_name?: string;
  };
  if (!profile.sub || !profile.email || profile.email_verified === false) {
    return error(
      'Google account must have a verified email address',
      403,
      'EMAIL_NOT_VERIFIED',
    );
  }

  if (stored.accountType === 'consumer') {
    const consumer = await findOrCreateConsumerIdentity(env, {
      provider: 'google',
      subject: profile.sub,
      email: profile.email,
      firstName: profile.given_name ?? '',
      lastName: profile.family_name ?? '',
      isPrivateRelay: false,
    });
    const cookie = await createConsumerPortalSession(env, consumer);
    const headers = new Headers({ 'Set-Cookie': cookie });

    if (req.headers.get('accept')?.includes('application/json')) {
      headers.set('Content-Type', 'application/json');
      return new Response(
        JSON.stringify({
          data: {
            consumer: {
              id: consumer.id,
              email: consumer.email,
              firstName: consumer.firstName,
              lastName: consumer.lastName,
            },
            provider: 'google',
            created: consumer.created,
          },
        }),
        { status: 200, headers },
      );
    }

    headers.set('Location', `${resolveAppOrigin(env)}/portal`);
    return new Response(null, { status: 302, headers });
  }

  const user = await findOrCreateOAuthUser(env, {
    provider: 'google',
    subject: profile.sub,
    email: profile.email,
    firstName: profile.given_name ?? '',
    lastName: profile.family_name ?? '',
    isPrivateRelay: false,
  });

  const session = await createSession(env, {
    id: user.id,
    workspaceId: user.workspaceId,
    role: user.role,
    email: user.email,
    firstName: user.firstName,
    lastName: user.lastName,
  });

  const headers = new Headers({
    'Set-Cookie': session.cookie,
  });

  if (req.headers.get('accept')?.includes('application/json')) {
    headers.set('Content-Type', 'application/json');
    return new Response(
      JSON.stringify({
        data: {
          user: {
            id: user.id,
            workspaceId: user.workspaceId,
            email: user.email,
            firstName: user.firstName,
            lastName: user.lastName,
            role: user.role,
          },
          provider: 'google',
          created: user.created,
          conditionalCreateEligible: true,
        },
      }),
      { status: 200, headers },
    );
  }

  headers.set('Location', `${resolveAppOrigin(env)}${stored.redirectTo}`);
  return new Response(null, { status: 302, headers });
});

// ── GET /api/auth/oauth/apple/start ───────────────────────────────────────
oauthRouter.get('/apple/start', async (req: IRequest, env: Env) => {
  if (!env.APPLE_OAUTH_CLIENT_ID) {
    return error(
      'Sign in with Apple is not configured',
      503,
      'OAUTH_NOT_CONFIGURED',
    );
  }

  const reqUrl = new URL(req.url);
  const state = randomBase64Url(24);
  const nonce = randomBase64Url(24);
  const redirectTo = safeRedirectPath(reqUrl.searchParams.get('redirect'));
  const accountType =
    reqUrl.searchParams.get('accountType') === 'consumer'
      ? 'consumer'
      : 'contractor';

  const stored: StoredOAuthState = {
    provider: 'apple',
    nonce,
    redirectTo,
    accountType,
  };
  await env.SESSIONS.put(`oauth_state:${state}`, JSON.stringify(stored), {
    expirationTtl: STATE_TTL_SECONDS,
  });

  const callbackUri = `${resolveCallbackOrigin(req as unknown as Request)}/api/auth/oauth/apple/callback`;
  const authUrl = new URL('https://appleid.apple.com/auth/authorize');
  authUrl.searchParams.set('client_id', env.APPLE_OAUTH_CLIENT_ID);
  authUrl.searchParams.set('redirect_uri', callbackUri);
  authUrl.searchParams.set('response_type', 'code');
  authUrl.searchParams.set('response_mode', 'form_post');
  authUrl.searchParams.set('scope', 'name email');
  authUrl.searchParams.set('state', state);
  authUrl.searchParams.set('nonce', nonce);

  if (reqUrl.searchParams.get('mode') === 'json') {
    return json({ data: { authorizationUrl: authUrl.toString(), state } });
  }

  return new Response(null, {
    status: 302,
    headers: { Location: authUrl.toString() },
  });
});

// ── POST /api/auth/oauth/apple/callback ───────────────────────────────────
oauthRouter.post('/apple/callback', async (req: IRequest, env: Env) => {
  if (
    !env.APPLE_OAUTH_CLIENT_ID ||
    !env.APPLE_OAUTH_TEAM_ID ||
    !env.APPLE_OAUTH_KEY_ID ||
    !env.APPLE_OAUTH_PRIVATE_KEY
  ) {
    return error(
      'Sign in with Apple is not configured',
      503,
      'OAUTH_NOT_CONFIGURED',
    );
  }

  const contentType = req.headers.get('content-type') ?? '';
  let code = '';
  let state = '';
  let userJsonRaw = '';

  if (contentType.includes('application/x-www-form-urlencoded')) {
    const form = new URLSearchParams(await req.text());
    code = form.get('code') ?? '';
    state = form.get('state') ?? '';
    userJsonRaw = form.get('user') ?? '';
  } else if (contentType.includes('application/json')) {
    const body = (await req.json()) as {
      code?: string;
      state?: string;
      user?: string | { name?: { firstName?: string; lastName?: string } };
    };
    code = body.code ?? '';
    state = body.state ?? '';
    userJsonRaw =
      typeof body.user === 'string'
        ? body.user
        : body.user
          ? JSON.stringify(body.user)
          : '';
  }

  if (!code || !state) {
    return error(
      'Missing Apple OAuth code or state',
      400,
      'INVALID_OAUTH_CALLBACK',
    );
  }

  const rawState = await env.SESSIONS.get(`oauth_state:${state}`);
  if (!rawState) {
    return error('OAuth state expired or invalid', 400, 'INVALID_OAUTH_STATE');
  }
  await env.SESSIONS.delete(`oauth_state:${state}`);
  const stored = JSON.parse(rawState) as StoredOAuthState;
  if (stored.provider !== 'apple') {
    return error('OAuth state provider mismatch', 400, 'INVALID_OAUTH_STATE');
  }

  const clientSecret = await createAppleClientSecret(env);
  const callbackUri = `${resolveCallbackOrigin(req as unknown as Request)}/api/auth/oauth/apple/callback`;

  const tokenRes = await fetch('https://appleid.apple.com/auth/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: env.APPLE_OAUTH_CLIENT_ID,
      client_secret: clientSecret,
      code,
      grant_type: 'authorization_code',
      redirect_uri: callbackUri,
    }).toString(),
  });

  if (!tokenRes.ok) {
    return error('Apple token exchange failed', 502, 'OAUTH_EXCHANGE_FAILED');
  }

  const tokenData = (await tokenRes.json()) as { id_token?: string };
  if (!tokenData.id_token) {
    return error('Apple token missing id_token', 502, 'OAUTH_EXCHANGE_FAILED');
  }

  const claims = decodeJwtPayload<AppleIdTokenClaims>(tokenData.id_token);
  if (
    !claims ||
    !claims.sub ||
    claims.iss !== 'https://appleid.apple.com' ||
    claims.aud !== env.APPLE_OAUTH_CLIENT_ID
  ) {
    return error('Invalid Apple ID token claims', 401, 'INVALID_ID_TOKEN');
  }
  if (claims.nonce && claims.nonce !== stored.nonce) {
    return error('Apple ID token nonce mismatch', 401, 'INVALID_ID_TOKEN');
  }

  let firstName = '';
  let lastName = '';
  if (userJsonRaw) {
    try {
      const parsed = JSON.parse(userJsonRaw) as {
        name?: { firstName?: string; lastName?: string };
      };
      firstName = parsed.name?.firstName ?? '';
      lastName = parsed.name?.lastName ?? '';
    } catch {
      // Apple only sends `user` on first consent; ignore malformed optional JSON.
    }
  }

  const email = claims.email ?? null;
  const isPrivateRelay = email
    ? isApplePrivateRelayEmail(email, claims.is_private_email)
    : false;

  const user = await findOrCreateOAuthUser(env, {
    provider: 'apple',
    subject: claims.sub,
    email,
    firstName,
    lastName,
    isPrivateRelay,
  });

  const session = await createSession(env, {
    id: user.id,
    workspaceId: user.workspaceId,
    role: user.role,
    email: user.email,
    firstName: user.firstName,
    lastName: user.lastName,
  });

  const headers = new Headers({
    'Set-Cookie': session.cookie,
  });

  if (req.headers.get('accept')?.includes('application/json')) {
    headers.set('Content-Type', 'application/json');
    return new Response(
      JSON.stringify({
        data: {
          user: {
            id: user.id,
            workspaceId: user.workspaceId,
            email: user.email,
            firstName: user.firstName,
            lastName: user.lastName,
            role: user.role,
          },
          provider: 'apple',
          isPrivateRelay: user.isPrivateRelay,
          created: user.created,
          conditionalCreateEligible: true,
        },
      }),
      { status: 200, headers },
    );
  }

  headers.set('Location', `${resolveAppOrigin(env)}${stored.redirectTo}`);
  return new Response(null, { status: 302, headers });
});
