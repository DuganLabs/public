/**
 * VAPID Web Push dispatcher emitting Declarative Web Push JSON
 * (`"web_push": 8030` with `notification` and `navigate`) plus `TTL` headers,
 * compatible with both Declarative Web Push and Service Worker `push` fallback.
 */

import type { Env } from '../env';

export interface PushSubscriptionRow {
  readonly id: string;
  readonly endpoint: string;
  readonly p256dh: string;
  readonly auth: string;
  readonly declarative_supported: number;
}

export interface DeclarativeWebPushMessage {
  readonly web_push: 8030;
  readonly notification: {
    readonly title: string;
    readonly body: string;
    readonly navigate: string;
    readonly tag?: string;
    readonly silent?: boolean;
    readonly app_badge?: number;
    readonly data: {
      readonly roomId: string;
      readonly seq: number;
      readonly navigate: string;
    };
  };
}

export interface WebPushSendResult {
  readonly ok: boolean;
  readonly status: number;
  readonly gone?: boolean;
  readonly error?: string;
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

function base64UrlDecode(input: string): Uint8Array {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/');
  const pad = (4 - (padded.length % 4)) % 4;
  const binary = atob(padded + '='.repeat(pad));
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

/** Build RFC / Safari Declarative Web Push payload (`web_push: 8030`). */
export function buildDeclarativePushPayload(input: {
  readonly title: string;
  readonly body: string;
  readonly navigate: string;
  readonly roomId: string;
  readonly seq: number;
  readonly tag?: string;
  readonly appBadge?: number;
}): DeclarativeWebPushMessage {
  return {
    web_push: 8030,
    notification: {
      title: input.title,
      body: input.body,
      navigate: input.navigate,
      ...(input.tag ? { tag: input.tag } : {}),
      ...(typeof input.appBadge === 'number'
        ? { app_badge: input.appBadge }
        : {}),
      data: {
        roomId: input.roomId,
        seq: input.seq,
        navigate: input.navigate,
      },
    },
  };
}

/**
 * Mint an ES256 VAPID Authorization header (`vapid t=<jwt>, k=<publicKey>`)
 * using Web Crypto (`P-256` / `SHA-256`).
 */
export async function buildVapidAuthorizationHeader(input: {
  readonly audience: string;
  readonly subject: string;
  readonly publicKey: string;
  readonly privateKeyPkcs8Base64Url: string;
  readonly ttlSeconds?: number;
}): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const exp = now + Math.min(input.ttlSeconds ?? 43200, 86400);

  const headerB64 = base64UrlEncode(
    new TextEncoder().encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })),
  );
  const claimsB64 = base64UrlEncode(
    new TextEncoder().encode(
      JSON.stringify({
        aud: input.audience,
        exp,
        sub: input.subject,
      }),
    ),
  );
  const signingInput = `${headerB64}.${claimsB64}`;

  const keyBytes = base64UrlDecode(input.privateKeyPkcs8Base64Url);
  const signingKey = await crypto.subtle.importKey(
    'pkcs8',
    keyBytes.buffer as ArrayBuffer,
    { name: 'ECDSA', namedCurve: 'P-256' },
    false,
    ['sign'],
  );

  const sig = await crypto.subtle.sign(
    { name: 'ECDSA', hash: 'SHA-256' },
    signingKey,
    new TextEncoder().encode(signingInput),
  );

  const jwt = `${signingInput}.${base64UrlEncode(new Uint8Array(sig))}`;
  return `vapid t=${jwt}, k=${input.publicKey}`;
}

export async function dispatchWebPush(
  env: Env,
  subscription: PushSubscriptionRow,
  payload: DeclarativeWebPushMessage,
  ttlSeconds = 86400,
): Promise<WebPushSendResult> {
  if (!env.VAPID_PUBLIC_KEY || !env.VAPID_PRIVATE_KEY) {
    console.log(
      `[WEB-PUSH-DEV] Endpoint: ${subscription.endpoint} | Payload: ${JSON.stringify(payload)}`,
    );
    return { ok: true, status: 201 };
  }

  let audience: string;
  try {
    audience = new URL(subscription.endpoint).origin;
  } catch {
    return { ok: false, status: 400, error: 'Invalid push endpoint URL' };
  }

  let authorization: string;
  try {
    authorization = await buildVapidAuthorizationHeader({
      audience,
      subject: env.VAPID_SUBJECT ?? 'mailto:support@greenput.com',
      publicKey: env.VAPID_PUBLIC_KEY,
      privateKeyPkcs8Base64Url: env.VAPID_PRIVATE_KEY,
    });
  } catch (err: unknown) {
    return {
      ok: false,
      status: 500,
      error: err instanceof Error ? err.message : 'Failed to sign VAPID header',
    };
  }

  const headers: Record<string, string> = {
    Authorization: authorization,
    TTL: String(Math.max(60, Math.min(ttlSeconds, 2419200))),
    Urgency: 'high',
    'Content-Type':
      subscription.declarative_supported === 1
        ? 'application/notification+json'
        : 'application/json',
  };

  try {
    const res = await fetch(subscription.endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
    });

    if (res.status === 404 || res.status === 410) {
      return { ok: false, status: res.status, gone: true };
    }
    if (!res.ok) {
      const text = await res.text();
      return { ok: false, status: res.status, error: text };
    }
    return { ok: true, status: res.status };
  } catch (err: unknown) {
    return {
      ok: false,
      status: 502,
      error: err instanceof Error ? err.message : 'Web Push network error',
    };
  }
}
