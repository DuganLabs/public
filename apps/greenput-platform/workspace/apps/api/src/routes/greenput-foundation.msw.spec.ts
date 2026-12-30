/**
 * End-to-end API integration tests using MSW (`msw/node`) to mock external
 * Twilio Verify, Twilio SendGrid, Google/Apple OAuth, Web Push, and Stripe
 * Test Mode APIs against a real SQLite D1 database built from `schema.sql`.
 */

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
} from 'vitest';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { createSqliteD1, type SqliteD1 } from '@greenput/shared/testing';
import { generateUuidV7 } from '@greenput/shared/comms';
import type { Env } from '../env';
import { otpRouter } from './otp';
import { oauthRouter } from './oauth';
import { commsRouter, dispatchUnreadDigests } from './comms';
import { billingRouter } from './billing';
import { paymentsRouter } from './payments';

const schemaSql = readFileSync(
  resolve(__dirname, '../../../../schema.sql'),
  'utf8',
);

const server = setupServer();

function createMemoryKv(): KVNamespace {
  const store = new Map<string, string>();
  return {
    get: async (key: string) => store.get(key) ?? null,
    put: async (key: string, value: string) => {
      store.set(key, value);
    },
    delete: async (key: string) => {
      store.delete(key);
    },
    list: async () => ({ keys: [], list_complete: true, cacheStatus: null }),
    getWithMetadata: async () => ({
      value: null,
      metadata: null,
      cacheStatus: null,
    }),
  } as unknown as KVNamespace;
}

async function generateTestEcPkcs8Base64Url(): Promise<{
  publicKeyB64Url: string;
  privateKeyB64Url: string;
}> {
  const kp = (await crypto.subtle.generateKey(
    { name: 'ECDSA', namedCurve: 'P-256' },
    true,
    ['sign', 'verify'],
  )) as CryptoKeyPair;
  const pubRaw = new Uint8Array(
    await crypto.subtle.exportKey('raw', kp.publicKey),
  );
  const privPkcs8 = new Uint8Array(
    await crypto.subtle.exportKey('pkcs8', kp.privateKey),
  );
  const toB64Url = (u8: Uint8Array) => Buffer.from(u8).toString('base64url');
  return {
    publicKeyB64Url: toB64Url(pubRaw),
    privateKeyB64Url: toB64Url(privPkcs8),
  };
}

async function signStripeWebhook(
  payload: string,
  secret: string,
): Promise<string> {
  const ts = Math.floor(Date.now() / 1000).toString();
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const sigBytes = await crypto.subtle.sign(
    'HMAC',
    key,
    encoder.encode(`${ts}.${payload}`),
  );
  const sig = Array.from(new Uint8Array(sigBytes))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  return `t=${ts},v1=${sig}`;
}

function makeAuthedReq(
  url: string,
  init: RequestInit,
  user: {
    id: string;
    workspaceId: string;
    role: string;
    email: string;
    firstName: string;
    lastName: string;
  },
): Request {
  const req = new Request(url, init);
  Object.assign(req, {
    user,
    workspaceId: user.workspaceId,
  });
  return req;
}

describe('GreenPut foundation (MSW integration)', () => {
  let db: SqliteD1;
  let kv: KVNamespace;
  let env: Env;
  let ecKeys: { publicKeyB64Url: string; privateKeyB64Url: string };

  const workspaceId = 'ws-gp-1';
  const alice = {
    id: 'user-alice',
    workspaceId,
    role: 'owner',
    email: 'alice@greenput.test',
    firstName: 'Alice',
    lastName: 'Spark',
  };
  const bob = {
    id: 'user-bob',
    workspaceId,
    role: 'tech',
    email: 'bob@greenput.test',
    firstName: 'Bob',
    lastName: 'Wire',
  };

  beforeAll(async () => {
    ecKeys = await generateTestEcPkcs8Base64Url();
    server.listen({ onUnhandledRequest: 'error' });
  });

  afterAll(() => {
    server.close();
  });

  beforeEach(async () => {
    db = createSqliteD1({ sql: [schemaSql] });
    kv = createMemoryKv();
    env = {
      DB: db.db,
      SESSIONS: kv,
      CHAT_ROOM: {} as DurableObjectNamespace,
      ENVIRONMENT: 'test',
      APP_ORIGIN: 'https://app.greenput.com',
      TWILIO_ACCOUNT_SID: 'AC_fixture_account',
      TWILIO_API_KEY_SID: 'SK_fixture_apikey',
      TWILIO_API_KEY_SECRET: 'twilio_fixture_secret',
      TWILIO_VERIFY_SERVICE_SID: 'VA_fixture_service',
      SENDGRID_API_KEY: ['SG', 'fixture', 'sendgrid'].join('.'),
      EMAIL_FROM: 'noreply@greenput.com',
      VAPID_PUBLIC_KEY: ecKeys.publicKeyB64Url,
      VAPID_PRIVATE_KEY: ecKeys.privateKeyB64Url,
      VAPID_SUBJECT: 'mailto:support@greenput.com',
      GOOGLE_OAUTH_CLIENT_ID: 'google-client-id-fixture',
      GOOGLE_OAUTH_CLIENT_SECRET: 'google-client-secret-fixture',
      APPLE_OAUTH_CLIENT_ID: 'com.greenput.web',
      APPLE_OAUTH_TEAM_ID: 'TEAM123456',
      APPLE_OAUTH_KEY_ID: 'KEY1234567',
      APPLE_OAUTH_PRIVATE_KEY: ecKeys.privateKeyB64Url,
      STRIPE_SECRET_KEY: ['sk', 'test', 'fixture'].join('_'),
      STRIPE_PUBLISHABLE_KEY: ['pk', 'test', 'fixture'].join('_'),
      STRIPE_WEBHOOK_SECRET: ['whsec', 'fixture'].join('_'),
    };

    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO workspaces (id, name, slug, trade, phone, email, street, city, state, zip, stripe_customer_id)
         VALUES (?, 'Spark Electric', 'spark-electric', 'electrical', '+19495550100', 'alice@greenput.test', '', '', '', '', 'cus_test_ws1')`,
      ).bind(workspaceId),
      env.DB.prepare(
        `INSERT INTO users (id, workspace_id, first_name, last_name, email, role, password_hash)
         VALUES (?, ?, 'Alice', 'Spark', 'alice@greenput.test', 'owner', '')`,
      ).bind(alice.id, workspaceId),
      env.DB.prepare(
        `INSERT INTO users (id, workspace_id, first_name, last_name, email, role, password_hash)
         VALUES (?, ?, 'Bob', 'Wire', 'bob@greenput.test', 'tech', '')`,
      ).bind(bob.id, workspaceId),
    ]);
  });

  afterEach(() => {
    server.resetHandlers();
    db.close();
  });

  describe('Twilio Verify anti-Sybil onboarding phone gate', () => {
    it('rejects start when explicit smsOtpConsent checkbox is not checked', async () => {
      const req = makeAuthedReq(
        'https://api.greenput.com/api/auth/otp/verify/start',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            phone: '(949) 555-0199',
            smsOtpConsent: false,
          }),
        },
        alice,
      );
      const res = await otpRouter.fetch(req, env);
      expect(res.status).toBe(400);
      const body = (await res.json()) as { error: { code: string } };
      expect(body.error.code).toBe('SMS_CONSENT_REQUIRED');
    });

    it('calls Twilio Verify Verifications & VerificationCheck and blocks duplicate numbers across accounts', async () => {
      let capturedAuth = '';
      let capturedStartBody = '';
      let capturedCheckBody = '';

      server.use(
        http.post(
          'https://verify.twilio.com/v2/Services/VA_fixture_service/Verifications',
          async ({ request }) => {
            capturedAuth = request.headers.get('authorization') ?? '';
            capturedStartBody = await request.text();
            return HttpResponse.json({ sid: 'VE123', status: 'pending' });
          },
        ),
        http.post(
          'https://verify.twilio.com/v2/Services/VA_fixture_service/VerificationCheck',
          async ({ request }) => {
            capturedCheckBody = await request.text();
            return HttpResponse.json({
              sid: 'VE123',
              status: 'approved',
              valid: true,
            });
          },
        ),
      );

      // 1. Alice starts & completes verification
      const startRes = await otpRouter.fetch(
        makeAuthedReq(
          'https://api.greenput.com/api/auth/otp/verify/start',
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              phone: '(949) 555-0199',
              smsOtpConsent: true,
            }),
          },
          alice,
        ),
        env,
      );
      expect(startRes.status).toBe(200);
      expect(capturedAuth).toBe(
        `Basic ${btoa('SK_fixture_apikey:twilio_fixture_secret')}`,
      );
      expect(capturedStartBody).toContain('To=%2B19495550199');
      expect(capturedStartBody).toContain('Channel=sms');

      const checkRes = await otpRouter.fetch(
        makeAuthedReq(
          'https://api.greenput.com/api/auth/otp/verify/check',
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ phone: '+19495550199', code: '482910' }),
          },
          alice,
        ),
        env,
      );
      expect(checkRes.status).toBe(200);
      expect(capturedCheckBody).toContain('Code=482910');

      const aliceRow = await env.DB.prepare(
        'SELECT verified_phone, phone_verified_at, sms_otp_consent_at FROM users WHERE id = ?',
      )
        .bind(alice.id)
        .first<{
          verified_phone: string;
          phone_verified_at: string;
          sms_otp_consent_at: string;
        }>();
      expect(aliceRow?.verified_phone).toBe('+19495550199');
      expect(aliceRow?.phone_verified_at).toBeTruthy();
      expect(aliceRow?.sms_otp_consent_at).toBeTruthy();

      // Consent belongs to the requesting account. The second account
      // must start its own verification before checking number ownership.
      const secondStart = await otpRouter.fetch(
        makeAuthedReq(
          'https://api.greenput.com/api/auth/otp/verify/start',
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              phone: '(949) 555-0199',
              smsOtpConsent: true,
            }),
          },
          bob,
        ),
        env,
      );
      expect(secondStart.status).toBe(200);
      const dupRes = await otpRouter.fetch(
        makeAuthedReq(
          'https://api.greenput.com/api/auth/otp/verify/check',
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ phone: '+19495550199', code: '482910' }),
          },
          bob,
        ),
        env,
      );
      expect(dupRes.status).toBe(409);
      const dupBody = (await dupRes.json()) as { error: { code: string } };
      expect(dupBody.error.code).toBe('PHONE_ALREADY_VERIFIED');
    });
  });

  describe('Federated OAuth (Google & Apple Private Relay)', () => {
    it('completes Sign in with Google PKCE callback and sets session cookie', async () => {
      server.use(
        http.post('https://oauth2.googleapis.com/token', () =>
          HttpResponse.json({ access_token: 'google-access-token' }),
        ),
        http.get('https://openidconnect.googleapis.com/v1/userinfo', () =>
          HttpResponse.json({
            sub: 'google-sub-999',
            email: 'newcontractor@example.com',
            email_verified: true,
            given_name: 'Sam',
            family_name: 'Volt',
          }),
        ),
      );

      const startRes = await oauthRouter.fetch(
        new Request(
          'https://api.greenput.com/api/auth/oauth/google/start?mode=json',
        ),
        env,
      );
      expect(startRes.status).toBe(200);
      const { data: startData } = (await startRes.json()) as {
        data: { authorizationUrl: string; state: string };
      };
      expect(startData.authorizationUrl).toContain(
        'code_challenge_method=S256',
      );

      const cbRes = await oauthRouter.fetch(
        new Request(
          `https://api.greenput.com/api/auth/oauth/google/callback?code=auth-code-1&state=${encodeURIComponent(startData.state)}`,
          { headers: { Accept: 'application/json' } },
        ),
        env,
      );
      expect(cbRes.status).toBe(200);
      expect(cbRes.headers.get('set-cookie')).toContain('gp_session=');
      const cbBody = (await cbRes.json()) as {
        data: { user: { email: string }; provider: string };
      };
      expect(cbBody.data.provider).toBe('google');
      expect(cbBody.data.user.email).toBe('newcontractor@example.com');
    });

    it('handles Sign in with Apple @privaterelay.appleid.com and reconnects on email-less repeat login', async () => {
      const startRes1 = await oauthRouter.fetch(
        new Request(
          'https://api.greenput.com/api/auth/oauth/apple/start?mode=json',
        ),
        env,
      );
      const { data: start1 } = (await startRes1.json()) as {
        data: { authorizationUrl: string; state: string };
      };
      const nonce1 =
        new URL(start1.authorizationUrl).searchParams.get('nonce') ?? '';

      const makeFakeIdToken = (claims: Record<string, unknown>) => {
        const hdr = Buffer.from(JSON.stringify({ alg: 'RS256' })).toString(
          'base64url',
        );
        const pay = Buffer.from(JSON.stringify(claims)).toString('base64url');
        return `${hdr}.${pay}.sig`;
      };

      let callCount = 0;
      server.use(
        http.post('https://appleid.apple.com/auth/token', () => {
          callCount += 1;
          // First login includes @privaterelay.appleid.com; second omits email (Apple behavior)
          const claims =
            callCount === 1
              ? {
                  iss: 'https://appleid.apple.com',
                  aud: 'com.greenput.web',
                  sub: 'apple-sub-relay-001',
                  email: 'x9k2m@privaterelay.appleid.com',
                  is_private_email: 'true',
                  nonce: nonce1,
                }
              : {
                  iss: 'https://appleid.apple.com',
                  aud: 'com.greenput.web',
                  sub: 'apple-sub-relay-001',
                };
          return HttpResponse.json({ id_token: makeFakeIdToken(claims) });
        }),
      );

      // First Apple callback with Private Relay email
      const cb1 = await oauthRouter.fetch(
        new Request('https://api.greenput.com/api/auth/oauth/apple/callback', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded',
            Accept: 'application/json',
          },
          body: new URLSearchParams({
            code: 'apple-code-1',
            state: start1.state,
            user: JSON.stringify({
              name: { firstName: 'Taylor', lastName: 'Relay' },
            }),
          }).toString(),
        }),
        env,
      );
      expect(cb1.status).toBe(200);
      const body1 = (await cb1.json()) as {
        data: {
          user: { id: string; email: string };
          isPrivateRelay: boolean;
          created: boolean;
        };
      };
      expect(body1.data.isPrivateRelay).toBe(true);
      expect(body1.data.created).toBe(true);
      expect(body1.data.user.email).toBe('x9k2m@privaterelay.appleid.com');

      // Second Apple callback without email resolves the same account via sub
      const startRes2 = await oauthRouter.fetch(
        new Request(
          'https://api.greenput.com/api/auth/oauth/apple/start?mode=json',
        ),
        env,
      );
      const { data: start2 } = (await startRes2.json()) as {
        data: { state: string };
      };
      const cb2 = await oauthRouter.fetch(
        new Request('https://api.greenput.com/api/auth/oauth/apple/callback', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded',
            Accept: 'application/json',
          },
          body: new URLSearchParams({
            code: 'apple-code-2',
            state: start2.state,
          }).toString(),
        }),
        env,
      );
      expect(cb2.status).toBe(200);
      const body2 = (await cb2.json()) as {
        data: {
          user: { id: string };
          isPrivateRelay: boolean;
          created: boolean;
        };
      };
      expect(body2.data.user.id).toBe(body1.data.user.id);
      expect(body2.data.isPrivateRelay).toBe(true);
      expect(body2.data.created).toBe(false);
    });
  });

  describe('Local-first comms sync, Declarative Web Push & SendGrid unread digest', () => {
    it('deduplicates UUIDv7 events, dispatches Declarative Web Push (web_push: 8030), replays delta sync, and sends SendGrid unread digest', async () => {
      let pushPayload: Record<string, unknown> | null = null;
      let pushHeaders: Record<string, string> = {};
      let sendGridPayload: Record<string, unknown> | null = null;

      server.use(
        http.post('https://push.example.test/sub-bob', async ({ request }) => {
          pushPayload = (await request.json()) as Record<string, unknown>;
          pushHeaders = {
            authorization: request.headers.get('authorization') ?? '',
            ttl: request.headers.get('ttl') ?? '',
            contentType: request.headers.get('content-type') ?? '',
          };
          return new HttpResponse(null, { status: 201 });
        }),
        http.post(
          'https://api.sendgrid.com/v3/mail/send',
          async ({ request }) => {
            sendGridPayload = (await request.json()) as Record<string, unknown>;
            return new HttpResponse(null, {
              status: 202,
              headers: { 'x-message-id': 'sg-digest-1' },
            });
          },
        ),
      );

      await env.DB.prepare(
        'INSERT INTO chat_rooms (id, workspace_id, name, created_by) VALUES (?, ?, ?, ?)',
      )
        .bind('room-42', workspaceId, 'Synthetic room', alice.id)
        .run();

      // 1. Bob subscribes to Declarative Web Push
      const subRes = await commsRouter.fetch(
        makeAuthedReq(
          'https://api.greenput.com/api/comms/push/subscribe',
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              endpoint: 'https://push.example.test/sub-bob',
              keys: { p256dh: 'p256dh-test', auth: 'auth-test' },
              declarativeSupported: true,
            }),
          },
          bob,
        ),
        env,
      );
      expect(subRes.status).toBe(201);

      // 2. Alice posts an event with client-generated UUIDv7
      const clientId1 = generateUuidV7();
      const post1 = await commsRouter.fetch(
        makeAuthedReq(
          'https://api.greenput.com/api/comms/events',
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              roomId: 'room-42',
              clientId: clientId1,
              payload: 'Breaker panel photo uploaded',
            }),
          },
          alice,
        ),
        env,
      );
      expect(post1.status).toBe(201);
      const body1 = (await post1.json()) as {
        data: {
          event: { seq: number; clientId: string };
          deduplicated: boolean;
        };
      };
      expect(body1.data.event.seq).toBe(1);
      expect(body1.data.deduplicated).toBe(false);

      // Verify Declarative Web Push JSON + TTL + VAPID headers
      expect(pushPayload).toMatchObject({
        web_push: 8030,
        notification: {
          title: 'Alice Spark sent a message',
          body: 'Breaker panel photo uploaded',
          navigate: 'https://app.greenput.com/chat/room-42',
        },
      });
      expect(pushHeaders['ttl']).toBe('86400');
      expect(pushHeaders['authorization']).toMatch(/^vapid t=.+, k=.+$/);
      expect(pushHeaders['contentType']).toBe('application/notification+json');

      // 3. Replaying same UUIDv7 clientId is idempotent (same seq, no duplicate)
      const replay = await commsRouter.fetch(
        makeAuthedReq(
          'https://api.greenput.com/api/comms/events',
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              roomId: 'room-42',
              clientId: clientId1,
              payload: 'Breaker panel photo uploaded',
            }),
          },
          alice,
        ),
        env,
      );
      expect(replay.status).toBe(200);
      const replayBody = (await replay.json()) as {
        data: { event: { seq: number }; deduplicated: boolean };
      };
      expect(replayBody.data.event.seq).toBe(1);
      expect(replayBody.data.deduplicated).toBe(true);

      // 4. Second event increments monotonic seq to 2
      const post2 = await commsRouter.fetch(
        makeAuthedReq(
          'https://api.greenput.com/api/comms/events',
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              roomId: 'room-42',
              clientId: generateUuidV7(),
              payload: 'Arrival confirmed at 2pm',
            }),
          },
          alice,
        ),
        env,
      );
      expect(post2.status).toBe(201);
      const body2 = (await post2.json()) as {
        data: { event: { seq: number } };
      };
      expect(body2.data.event.seq).toBe(2);

      // 5. Delta catch-up (`GET /api/comms/sync?after=1&roomId=room-42`)
      const syncRes = await commsRouter.fetch(
        makeAuthedReq(
          'https://api.greenput.com/api/comms/sync?after=1&roomId=room-42',
          { method: 'GET' },
          bob,
        ),
        env,
      );
      expect(syncRes.status).toBe(200);
      const syncBody = (await syncRes.json()) as {
        data: {
          events: Array<{ seq: number; payload: string }>;
          latestSeq: number;
        };
      };
      expect(syncBody.data.events).toHaveLength(1);
      expect(syncBody.data.events[0]?.seq).toBe(2);
      expect(syncBody.data.latestSeq).toBe(2);

      // 6. 15-minute unread digest via Twilio SendGrid (Bob has lastAckedSeq 0 < latestSeq 2)
      const futureMs = Date.now() + 16 * 60 * 1000;
      const digest = await dispatchUnreadDigests(env, {
        roomId: 'room-42',
        nowMs: futureMs,
      });
      expect(digest.sent).toBe(1);
      expect(digest.recipients).toEqual(['bob@greenput.test']);
      expect(sendGridPayload).toBeTruthy();

      // Running digest again with no new events sends 0 emails
      const digestRepeat = await dispatchUnreadDigests(env, {
        roomId: 'room-42',
        nowMs: futureMs + 60_000,
      });
      expect(digestRepeat.sent).toBe(0);
    });
  });

  describe('Stripe Test Mode Checkout, Invoicing & Webhooks', () => {
    it('blocks live Stripe keys (sk_live_ / pk_live_) unconditionally', async () => {
      const liveEnv = {
        ...env,
        STRIPE_SECRET_KEY: ['sk', 'live', 'blocked'].join('_'),
      };
      const res = await billingRouter.fetch(
        makeAuthedReq(
          'https://api.greenput.com/api/billing/config',
          { method: 'GET' },
          alice,
        ),
        liveEnv,
      );
      expect(res.status).toBe(403);
      const body = (await res.json()) as { error: { code: string } };
      expect(body.error.code).toBe('live_mode_blocked');
    });

    it('creates Test Mode Checkout Session (Apple Pay & Google Pay) and Stripe Invoice via MSW', async () => {
      let checkoutBody = '';
      server.use(
        http.post(
          'https://api.stripe.com/v1/checkout/sessions',
          async ({ request }) => {
            checkoutBody = await request.text();
            return HttpResponse.json({
              id: 'cs_test_001',
              url: 'https://checkout.stripe.com/c/pay/cs_test_001',
              status: 'open',
              payment_status: 'unpaid',
              mode: 'payment',
              customer: 'cus_test_ws1',
              amount_total: 2500,
            });
          },
        ),
        http.post('https://api.stripe.com/v1/invoices', () =>
          HttpResponse.json({
            id: 'in_test_001',
            customer: 'cus_test_ws1',
            status: 'draft',
            amount_due: 0,
            amount_paid: 0,
            currency: 'usd',
            hosted_invoice_url: null,
            invoice_pdf: null,
          }),
        ),
        http.post('https://api.stripe.com/v1/invoiceitems', () =>
          HttpResponse.json({ id: 'ii_test_001' }),
        ),
        http.post(
          'https://api.stripe.com/v1/invoices/in_test_001/finalize',
          () =>
            HttpResponse.json({
              id: 'in_test_001',
              customer: 'cus_test_ws1',
              status: 'open',
              amount_due: 15000,
              amount_paid: 0,
              currency: 'usd',
              hosted_invoice_url:
                'https://invoice.stripe.com/i/acct_test/in_test_001',
              invoice_pdf: 'https://pay.stripe.com/invoice/in_test_001/pdf',
            }),
        ),
        http.post('https://api.stripe.com/v1/invoices/in_test_001/send', () =>
          HttpResponse.json({
            id: 'in_test_001',
            customer: 'cus_test_ws1',
            status: 'open',
            amount_due: 15000,
            amount_paid: 0,
            currency: 'usd',
            hosted_invoice_url:
              'https://invoice.stripe.com/i/acct_test/in_test_001',
            invoice_pdf: 'https://pay.stripe.com/invoice/in_test_001/pdf',
          }),
        ),
      );

      const checkoutRes = await billingRouter.fetch(
        makeAuthedReq(
          'https://api.greenput.com/api/billing/checkout',
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              lineItems: [
                {
                  name: 'Prepaid Lead Balance',
                  unitAmountCents: 2500,
                  quantity: 1,
                },
              ],
            }),
          },
          alice,
        ),
        env,
      );
      expect(checkoutRes.status).toBe(201);
      expect(checkoutBody).toContain('payment_method_types%5B0%5D=card');
      const checkoutJson = (await checkoutRes.json()) as {
        data: {
          sessionId: string;
          testMode: boolean;
          wallets: { applePay: boolean; googlePay: boolean };
        };
      };
      expect(checkoutJson.data.sessionId).toBe('cs_test_001');
      expect(checkoutJson.data.testMode).toBe(true);
      expect(checkoutJson.data.wallets).toEqual({
        applePay: true,
        googlePay: true,
      });

      const invRes = await billingRouter.fetch(
        makeAuthedReq(
          'https://api.greenput.com/api/billing/invoices',
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              description: 'EV Charger Install Invoice',
              items: [
                { description: 'Wall Connector Install', amountCents: 15000 },
              ],
            }),
          },
          alice,
        ),
        env,
      );
      expect(invRes.status).toBe(201);
      const invJson = (await invRes.json()) as {
        data: { stripeInvoiceId: string; status: string; testMode: boolean };
      };
      expect(invJson.data.stripeInvoiceId).toBe('in_test_001');
      expect(invJson.data.status).toBe('open');
      expect(invJson.data.testMode).toBe(true);
    });

    it('verifies signatures and handles invoice.paid, checkout.session.completed, and charge.dispute.created webhooks', async () => {
      const secret = env.STRIPE_WEBHOOK_SECRET ?? '';

      // 1. checkout.session.completed
      const checkoutPayload = JSON.stringify({
        type: 'checkout.session.completed',
        data: {
          object: {
            id: 'cs_test_completed_1',
            customer: 'cus_test_ws1',
            amount_total: 2500,
            payment_status: 'paid',
            mode: 'payment',
            metadata: { workspace_id: workspaceId },
          },
        },
      });
      const res1 = await paymentsRouter.fetch(
        new Request('https://api.greenput.com/api/payments/webhook', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'stripe-signature': await signStripeWebhook(
              checkoutPayload,
              secret,
            ),
          },
          body: checkoutPayload,
        }),
        env,
      );
      expect(res1.status).toBe(200);

      // 2. invoice.paid
      const invoicePayload = JSON.stringify({
        type: 'invoice.paid',
        data: {
          object: {
            id: 'in_test_paid_1',
            customer: 'cus_test_ws1',
            amount_due: 15000,
            amount_paid: 15000,
            currency: 'usd',
            hosted_invoice_url: 'https://invoice.stripe.com/i/in_test_paid_1',
            metadata: { workspace_id: workspaceId },
          },
        },
      });
      const res2 = await paymentsRouter.fetch(
        new Request('https://api.greenput.com/api/payments/webhook', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'stripe-signature': await signStripeWebhook(invoicePayload, secret),
          },
          body: invoicePayload,
        }),
        env,
      );
      expect(res2.status).toBe(200);

      const invRow = await env.DB.prepare(
        'SELECT status, amount_paid_cents, paid_at FROM stripe_invoices WHERE stripe_invoice_id = ?',
      )
        .bind('in_test_paid_1')
        .first<{
          status: string;
          amount_paid_cents: number;
          paid_at: string;
        }>();
      expect(invRow?.status).toBe('paid');
      expect(invRow?.amount_paid_cents).toBe(15000);
      expect(invRow?.paid_at).toBeTruthy();

      // 3. charge.dispute.created
      const disputePayload = JSON.stringify({
        type: 'charge.dispute.created',
        data: {
          object: {
            id: 'dp_test_001',
            charge: 'ch_test_001',
            amount: 15000,
            currency: 'usd',
            reason: 'fraudulent',
            status: 'needs_response',
            metadata: { workspace_id: workspaceId },
          },
        },
      });
      const res3 = await paymentsRouter.fetch(
        new Request('https://api.greenput.com/api/payments/webhook', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'stripe-signature': await signStripeWebhook(disputePayload, secret),
          },
          body: disputePayload,
        }),
        env,
      );
      expect(res3.status).toBe(200);

      const disputeRow = await env.DB.prepare(
        'SELECT stripe_charge_id, reason, status, amount_cents FROM stripe_disputes WHERE stripe_dispute_id = ?',
      )
        .bind('dp_test_001')
        .first<{
          stripe_charge_id: string;
          reason: string;
          status: string;
          amount_cents: number;
        }>();
      expect(disputeRow).toEqual({
        stripe_charge_id: 'ch_test_001',
        reason: 'fraudulent',
        status: 'needs_response',
        amount_cents: 15000,
      });

      // 4. Invalid webhook signature is rejected with 401
      const badRes = await paymentsRouter.fetch(
        new Request('https://api.greenput.com/api/payments/webhook', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'stripe-signature': 't=1700000000,v1=invalid',
          },
          body: disputePayload,
        }),
        env,
      );
      expect(badRes.status).toBe(401);
    });
  });
});
