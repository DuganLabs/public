// greenput T16 (brief F14): Preferences center HTML view, consumer API, and svc-test-owner (#283) role gate tests.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { signOwnerSession, OWNER_SESSION_COOKIE } from '../../basenative/src/auth/webauthn.js';
import { preferencesRoute } from '../src/preferences.js';

const CONTENT = {
  name: 'GreenPut',
  domain: 'greenput.com',
  privateHost: 'private.greenput.com',
  source: 'greenput',
  brand: { primary: '#1f6f43' },
};

const SECRET = 'test-session-secret-for-preferences-route';
const MOCK_STATE = {
  ok: true,
  subjectId: 'sub_abc123',
  contactMasked: 'a***@example.com',
  suppressed: false,
  emailLists: [{ id: 'greenput', name: 'GreenPut', subscribed: true, resubscribePending: false, suppressed: false }],
  channels: {
    call: { granted: true, suppressed: false, dnc: false },
    sms: { granted: true, suppressed: false, dnc: false },
    email: { granted: true, suppressed: false, dnc: false, resubscribePending: false },
  },
  sellers: [{ sellerId: 'seller_acme', granted: true, channels: ['call', 'sms'] }],
  privacy: { saleShareOptOut: false, limitSensitiveData: false },
  cookies: {
    categories: { necessary: true, analytics: true, advertising: false, personalization: false },
    signals: { analytics_storage: 'granted', ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied' },
    gpcApplied: false,
    region: 'US',
  },
  history: [
    {
      id: 1,
      recordedAt: '2026-12-18T21:00:00.000Z',
      channel: 'email',
      purpose: 'marketing',
      sellerId: 'seller_acme',
      eventType: 'grant',
      disclosureVersionId: 'v2-lead-form',
    },
  ],
};

function mockLeads(handler) {
  return {
    fetch: async (url, init = {}) => {
      const u = new URL(url);
      const body = init.body ? JSON.parse(init.body) : null;
      const out = await handler(init.method || 'GET', u.pathname + u.search, body, init.headers || {});
      return new Response(JSON.stringify(out.body), {
        status: out.status ?? 200,
        headers: { 'content-type': 'application/json' },
      });
    },
  };
}

async function sessionCookie(email, role = 'owner') {
  const tok = await signOwnerSession(email, SECRET);
  return OWNER_SESSION_COOKIE + '=' + tok;
}

test('GET /preferences/:invalid renders branded zero-PII expired/invalid page with Send a new link, noindex, no-store, zero GTM', async () => {
  const env = {
    LEADS: mockLeads(() => ({ status: 401, body: { ok: false, error: 'token-expired' } })),
  };
  const res = await preferencesRoute(new Request('https://greenput.com/preferences/expired.tok'), env, { content: CONTENT });
  assert.equal(res.status, 401);
  assert.equal(res.headers.get('x-robots-tag'), 'noindex, nofollow');
  assert.equal(res.headers.get('cache-control'), 'private, no-store');
  const html = await res.text();
  assert.ok(html.includes('name="robots" content="noindex,nofollow"'));
  assert.ok(html.includes('Send a new link'));
  assert.ok(/expired/i.test(html));
  assert.ok(!html.includes('a***@example.com'));
  assert.ok(!html.includes('sub_abc123'));
  assert.ok(!/googletagmanager|gtag/i.test(html));
});

test('GET /preferences/:valid renders masked contact, all 6 fieldsets, native switches, unsubscribe-all, aria-live, and consent history', async () => {
  const env = {
    LEADS: mockLeads(() => ({ status: 200, body: MOCK_STATE })),
  };
  const res = await preferencesRoute(
    new Request('https://greenput.com/preferences/valid.tok', { headers: { 'sec-gpc': '1' } }),
    env,
    { content: CONTENT },
  );
  assert.equal(res.status, 200);
  const html = await res.text();
  for (const snippet of [
    'a***@example.com',
    '<legend>Email lists</legend>',
    '<legend>Channels</legend>',
    '<legend>Sellers</legend>',
    '<legend>Sale or share of personal information</legend>',
    '<legend>Limit sensitive personal information</legend>',
    '<legend>Cookie choices</legend>',
    '<legend>Consent history</legend>',
    'Unsubscribe from all',
    'role="switch"',
    'aria-live="polite"',
    'v2-lead-form',
    'seller_acme',
    'Global Privacy Control active',
    'Built on <a href="https://basenative.com">BaseNative</a>, Grown on <a href="https://greenput.com">GreenPut</a>',
  ]) {
    assert.ok(html.includes(snippet), 'missing snippet: ' + snippet);
  }
  assert.ok(!/googletagmanager|google-analytics|fbevents/i.test(html));
});

test('no-JS POST /preferences/:token saves preference and renders inline confirmation', async () => {
  let received = null;
  const env = {
    LEADS: mockLeads((method, path, body) => {
      if (path === '/preferences/update') {
        received = body;
        return { status: 200, body: { ok: true, message: 'Saved: opted out of sms', state: MOCK_STATE } };
      }
      return { status: 200, body: MOCK_STATE };
    }),
  };
  const fd = new FormData();
  fd.set('kind', 'channel');
  fd.set('channel', 'sms');
  const res = await preferencesRoute(
    new Request('https://greenput.com/preferences/valid.tok', { method: 'POST', body: fd }),
    env,
    { content: CONTENT },
  );
  assert.equal(res.status, 200);
  assert.equal(received.kind, 'channel');
  assert.equal(received.channel, 'sms');
  assert.equal(received.granted, false);
  const html = await res.text();
  assert.ok(html.includes('Saved: opted out of sms'));
});

test('POST /api/preferences/link is anti-enumeration and never returns token or PII to public callers', async () => {
  const env = {
    LEADS: mockLeads(() => ({
      status: 201,
      body: { ok: true, token: 'secret.token', subjectId: 'sub_abc', contactMasked: 'a***@example.com' },
    })),
  };
  const res = await preferencesRoute(
    new Request('https://greenput.com/api/preferences/link', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ contact: 'alice@example.com' }),
    }),
    env,
    { content: CONTENT },
  );
  assert.equal(res.status, 202);
  const data = await res.json();
  assert.equal(data.ok, true);
  assert.equal(data.token, undefined);
  assert.equal(data.subjectId, undefined);
  assert.equal(data.contactMasked, undefined);
});

test('private-host /api/preferences/owner/* enforces 404 on apex, 401 signed out, reader (svc-test-owner #283) GET-only / 403 on write, owner write allowed', async () => {
  let lastUpdate = null;
  const env = {
    OWNER_AUTH_SECRET: SECRET,
    OWNER_EMAILS: 'owner@example.com',
    TEST_OWNER_EMAILS: 'svc-test-owner@greenput.com',
    LEADS: mockLeads((method, path, body, headers) => {
      if (path.startsWith('/preferences/update')) {
        lastUpdate = { body, headers };
        return { status: 200, body: { ok: true, message: 'Saved.', state: MOCK_STATE } };
      }
      return { status: 200, body: MOCK_STATE };
    }),
  };

  const apex = await preferencesRoute(
    new Request('https://greenput.com/api/preferences/owner/state?subjectId=sub_abc123'),
    env,
    { content: CONTENT },
  );
  assert.equal(apex.status, 404);

  const unauth = await preferencesRoute(
    new Request('https://private.greenput.com/api/preferences/owner/state?subjectId=sub_abc123'),
    env,
    { content: CONTENT },
  );
  assert.equal(unauth.status, 401);

  const readerCookie = await sessionCookie('svc-test-owner@greenput.com', 'reader');
  const readerGet = await preferencesRoute(
    new Request('https://private.greenput.com/api/preferences/owner/state?subjectId=sub_abc123', {
      headers: { cookie: readerCookie },
    }),
    env,
    { content: CONTENT },
  );
  assert.equal(readerGet.status, 200);

  const readerPost = await preferencesRoute(
    new Request('https://private.greenput.com/api/preferences/owner/update', {
      method: 'POST',
      headers: { cookie: readerCookie, 'content-type': 'application/json' },
      body: JSON.stringify({ subjectId: 'sub_abc123', kind: 'sale_share', optOut: true }),
    }),
    env,
    { content: CONTENT },
  );
  assert.equal(readerPost.status, 403);
  assert.equal((await readerPost.json()).error, 'read-only');

  const ownerCookie = await sessionCookie('owner@example.com', 'owner');
  const ownerPost = await preferencesRoute(
    new Request('https://private.greenput.com/api/preferences/owner/update', {
      method: 'POST',
      headers: { cookie: ownerCookie, 'content-type': 'application/json' },
      body: JSON.stringify({ subjectId: 'sub_abc123', kind: 'sale_share', optOut: true }),
    }),
    env,
    { content: CONTENT },
  );
  assert.equal(ownerPost.status, 200);
  assert.equal(lastUpdate.body.actorType, undefined);
  assert.match(lastUpdate.headers['x-preferences-actor-id'], /^owner_[0-9a-f]{16}$/);
});
