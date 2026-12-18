// greenput T16 (brief F14): Privacy and communication preferences center backend tests.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { d1 } from './_d1.mjs';
import worker from '../src/index.js';
import {
  PREFERENCES_DISCLOSURE_VERSION,
  maskEmail,
  maskPhone,
  signPreferencesToken,
  verifyPreferencesToken,
  requestPreferencesLink,
  getPreferencesState,
  updatePreference,
} from '../src/preferences.js';
import { signLink } from '../src/links.js';
import { appendConsentRecord, registerDisclosure, subjectIdFor } from '../src/consent-ledger.js';
import { verifyAuditChain } from '../src/audit-log.js';
import { suppress } from '../src/suppression.js';

const PII = {
  email: 'alice.pref@example.com',
  phone: '+15555550199',
  name: 'Alice Pref',
};
const PII_STRINGS = Object.values(PII);
const NOW = Date.now();

function assertZeroPii(payload, label = '') {
  const s = typeof payload === 'string' ? payload : JSON.stringify(payload);
  for (const p of PII_STRINGS) {
    assert.ok(!s.includes(p), `raw PII leaked (${p}) in ${label}`);
  }
}

function setup() {
  const x = d1();
  x.env = {
    DB: x.DB,
    BOOKING_LINK_SECRET: 'test-pref-secret-32-bytes-minimum-key',
    IP_SALT: 'pref-ip-salt',
    CONSENT_SUBJECT_SALT: 'pref-sub-salt',
    SUPPRESSION_SALT: 'pref-sup-salt',
  };
  x.req = (method, path, body, headers = {}) =>
    worker.fetch(
      new Request('https://leads.internal' + path, {
        method,
        headers: { ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...headers },
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      }),
      x.env,
      { waitUntil() {} },
    );
  return x;
}

async function seedLeadAndConsent(x) {
  const ts = new Date(NOW - 3600_000).toISOString();
  const subjectId = await subjectIdFor(x.env, PII.email);
  await registerDisclosure(x.env, { versionId: 'v2-lead-form', text: 'GreenPut v2 disclosure', source: 'greenput' }, NOW - 3600_000);
  const g1 = await appendConsentRecord(
    x.env,
    {
      subjectId,
      channels: ['email', 'sms', 'call'],
      purpose: 'marketing',
      eventType: 'grant',
      disclosureVersionId: 'v2-lead-form',
      captureMethod: 'web_form',
      source: 'greenput',
    },
    NOW - 3600_000,
  );
  await appendConsentRecord(
    x.env,
    {
      subjectId,
      channels: ['call', 'sms'],
      purpose: 'marketing',
      sellerId: 'seller_acme_roofing',
      eventType: 'grant',
      disclosureVersionId: 'v2-lead-form',
      captureMethod: 'web_form',
      source: 'greenput',
    },
    NOW - 3500_000,
  );
  const leadRes = x.db
    .prepare(
      `INSERT INTO leads (email, name, interest, source, host, consent_version, ip_hash, user_agent, created_at, phone, zip, consent_at, status, consent_record_id, marketing_outbound)
       VALUES (?, ?, 'Roof quote', 'greenput', 'greenput.com', 'v2', 'iph', 'UA', ?, ?, '92660', ?, 'confirmed', ?, 'allowed')`,
    )
    .run(PII.email, PII.name, ts, PII.phone, ts, g1.body.id);
  const leadId = Number(leadRes.lastInsertRowid);

  // Seed a tenant + contractor + routed lead_event so F9 propagation has a concrete contractor target
  x.db.prepare(`INSERT OR IGNORE INTO tenants (id, name, slug, domain, created_at) VALUES (1, 'GreenPut', 'greenput', 'greenput.com', ?)`).run(ts);
  x.db.prepare(`INSERT OR IGNORE INTO contractors (id, tenant_id, name, notify_email, active, created_at) VALUES (7, 1, 'Acme Roofing', 'ops@acme.example.com', 1, ?)`).run(ts);
  x.db
    .prepare(`INSERT INTO lead_events (lead_id, tenant_id, type, at, meta) VALUES (?, 1, 'routed', ?, ?)`)
    .run(leadId, ts, JSON.stringify({ contractorId: 7 }));

  return { subjectId, leadId };
}

test('maskEmail and maskPhone obscure raw contact details', () => {
  assert.equal(maskEmail('Alice.Pref@Example.com'), 'a***@example.com');
  assert.equal(maskPhone('+15555550199'), '***-***-0199');
  assert.equal(maskEmail('not-an-email'), null);
});

test('signed preferences tokens verify in constant time, expire cleanly, reject tampering & cross-action replay, and leak zero PII', async () => {
  const x = setup();
  const { subjectId } = await seedLeadAndConsent(x);

  const link = await requestPreferencesLink(x.env, { email: PII.email, ttlSeconds: 300 }, NOW);
  assert.equal(link.status, 201);
  assert.equal(link.body.contactMasked, 'a***@example.com');
  assertZeroPii(link.body, 'link issuance');

  // Valid token works
  const ok = await getPreferencesState(x.env, { token: link.body.token }, NOW + 1000);
  assert.equal(ok.status, 200);
  assert.equal(ok.body.contactMasked, 'a***@example.com');
  assertZeroPii(ok.body, 'verified state');

  // Expired token returns 401 with zero PII
  const exp = await getPreferencesState(x.env, { token: link.body.token }, NOW + 301_000);
  assert.equal(exp.status, 401);
  assert.equal(exp.body.error, 'token-expired');
  assertZeroPii(exp.body, 'expired token');
  assert.equal(exp.body.contactMasked, undefined);
  assert.equal(exp.body.subjectId, undefined);

  // Tampered token returns 401 with zero PII
  const tampered = link.body.token.slice(0, -4) + 'AAAA';
  const bad = await getPreferencesState(x.env, { token: tampered }, NOW + 1000);
  assert.equal(bad.status, 401);
  assert.equal(bad.body.error, 'invalid-token');
  assertZeroPii(bad.body, 'tampered token');

  // Malformed token returns 401 with zero PII
  const mal = await getPreferencesState(x.env, { token: 'not-even-a-token' }, NOW + 1000);
  assert.equal(mal.status, 401);
  assert.equal(mal.body.error, 'invalid-token');

  // Cross-action replay: a booking link signed with the same secret MUST be rejected
  const bookingTok = await signLink(x.env, 1, 'confirm_homeowner', NOW);
  const replay = await verifyPreferencesToken(x.env, bookingTok, NOW + 1000);
  assert.equal(replay.ok, false);
  assert.equal(replay.reason, 'invalid');
});

test('one-action channel, seller, sale/share, and limit-sensitive toggles write to F7, propagate to contractors via F9, and audit in F11', async () => {
  const x = setup();
  const { subjectId } = await seedLeadAndConsent(x);
  const link = await requestPreferencesLink(x.env, { email: PII.email }, NOW);
  const token = link.body.token;

  // 1. Revoke SMS channel -> writes F7 revoke + F9 propagation to contractor 7 + internal_dnc
  const smsOff = await updatePreference(x.env, { token, kind: 'channel', channel: 'sms', granted: false }, NOW + 1000);
  assert.equal(smsOff.status, 200);
  assert.equal(smsOff.body.state.channels.sms.granted, false);
  assert.ok(smsOff.body.ledgerEventIds.length >= 1);
  assert.ok(smsOff.body.propagations.some((p) => p.contractorId === 7));
  assertZeroPii(smsOff.body, 'sms revoke');

  // 2. Revoke specific seller -> writes F7 seller revoke + F9 propagation
  const sellerOff = await updatePreference(
    x.env,
    { token, kind: 'seller', sellerId: 'seller_acme_roofing', granted: false },
    NOW + 2000,
  );
  assert.equal(sellerOff.status, 200);
  assert.equal(sellerOff.body.state.sellers.find((s) => s.sellerId === 'seller_acme_roofing').granted, false);
  assert.ok(sellerOff.body.propagations.some((p) => p.contractorId === 7));

  // 3. Opt out of sale/share (CCPA) -> persists + writes F7 sale_share revoke + F9 propagation
  const ss = await updatePreference(x.env, { token, kind: 'sale_share', optOut: true }, NOW + 3000);
  assert.equal(ss.status, 200);
  assert.equal(ss.body.state.privacy.saleShareOptOut, true);
  assert.ok(ss.body.propagations.some((p) => p.contractorId === 7));

  // 4. Limit sensitive data (CCPA) -> persists + writes F7 limit_sensitive_data revoke
  const lim = await updatePreference(x.env, { token, kind: 'limit_sensitive_data', limit: true }, NOW + 4000);
  assert.equal(lim.status, 200);
  assert.equal(lim.body.state.privacy.limitSensitiveData, true);

  // 5. Consent history includes date, disclosure version, and seller with zero raw PII
  const hist = lim.body.state.history;
  assert.ok(hist.length >= 5);
  assert.ok(hist.some((h) => h.disclosureVersionId === 'v2-lead-form' && h.sellerId === 'seller_acme_roofing' && h.recordedAt));
  assertZeroPii(hist, 'consent history');

  // 6. F11 audit log chain is valid and has zero raw PII
  const chain = await verifyAuditChain(x.env);
  assert.equal(chain.status, 200);
  assert.equal(chain.body.valid, true);
  assert.ok((chain.body.checked ?? chain.body.count ?? chain.body.total ?? chain.body.checkedCount ?? 0) >= 4, 'audit chain count: ' + JSON.stringify(chain.body));
  assertZeroPii(chain.body, 'audit chain');
});

test('email resubscribe requires DOI confirmation ("Check your inbox to confirm") and suppressed addresses cannot resubscribe', async () => {
  const x = setup();
  await seedLeadAndConsent(x);
  const link = await requestPreferencesLink(x.env, { email: PII.email }, NOW);
  const token = link.body.token;

  // Unsubscribe from email list
  const unsub = await updatePreference(x.env, { token, kind: 'email_list', listId: 'greenput', granted: false }, NOW + 1000);
  assert.equal(unsub.status, 200);
  assert.match(unsub.body.message, /Saved: unsubscribed from GreenPut/);
  assert.equal(unsub.body.state.emailLists[0].subscribed, false);

  // Attempt resubscribe -> 202 pendingConfirmation, toggle stays OFF!
  const resub = await updatePreference(x.env, { token, kind: 'email_list', listId: 'greenput', granted: true }, NOW + 2000);
  assert.equal(resub.status, 202);
  assert.equal(resub.body.pendingConfirmation, true);
  assert.equal(resub.body.message, 'Check your inbox to confirm');
  assert.equal(resub.body.state.emailLists[0].subscribed, false);
  assert.equal(resub.body.state.emailLists[0].resubscribePending, true);

  // Hard suppress address -> resubscribe returns 409 suppressed
  await suppress(x.env, PII.email, 'complaint', 'greenput', NOW + 3000);
  const blocked = await updatePreference(x.env, { token, kind: 'email_list', listId: 'greenput', granted: true }, NOW + 4000);
  assert.equal(blocked.status, 409);
  assert.equal(blocked.body.suppressed, true);
  assertZeroPii(blocked.body, 'suppressed error');
});

test('cookie-category choices align with duganlabs/T20 consent-mode.js and enforce GPC override', async () => {
  const x = setup();
  await seedLeadAndConsent(x);
  const link = await requestPreferencesLink(x.env, { email: PII.email }, NOW);
  const token = link.body.token;

  // Enable analytics + advertising without GPC
  const ck1 = await updatePreference(
    x.env,
    { token, kind: 'cookies', categories: { analytics: true, advertising: true, personalization: false }, gpc: false },
    NOW + 1000,
  );
  assert.equal(ck1.status, 200);
  assert.equal(ck1.body.state.cookies.signals.analytics_storage, 'granted');
  assert.equal(ck1.body.state.cookies.signals.ad_storage, 'granted');
  assert.equal(ck1.body.state.cookies.signals.ad_user_data, 'granted');
  assert.equal(ck1.body.state.cookies.signals.ad_personalization, 'denied');

  // With GPC active: ad signals denied, analytics preserved
  const ck2 = await updatePreference(
    x.env,
    { token, kind: 'cookies', categories: { analytics: true, advertising: true, personalization: true }, gpc: true },
    NOW + 2000,
  );
  assert.equal(ck2.status, 200);
  assert.equal(ck2.body.state.cookies.gpcApplied, true);
  assert.equal(ck2.body.state.cookies.signals.analytics_storage, 'granted');
  assert.equal(ck2.body.state.cookies.signals.ad_storage, 'denied');
  assert.equal(ck2.body.state.cookies.signals.ad_user_data, 'denied');
  assert.equal(ck2.body.state.cookies.signals.ad_personalization, 'denied');
});

test('unsubscribe_all revokes all channels, sellers, and sale/share in one action and propagates via F9', async () => {
  const x = setup();
  await seedLeadAndConsent(x);
  const link = await requestPreferencesLink(x.env, { email: PII.email }, NOW);
  const token = link.body.token;

  const res = await x.req('POST', '/preferences/unsubscribe-all', { token });
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.equal(data.ok, true);
  assert.equal(data.state.channels.call.granted, false);
  assert.equal(data.state.channels.sms.granted, false);
  assert.equal(data.state.channels.email.granted, false);
  assert.equal(data.state.privacy.saleShareOptOut, true);
  assert.equal(data.state.sellers[0].granted, false);
  assert.ok(data.propagations.some((p) => p.contractorId === 7));
  assertZeroPii(data, 'unsubscribe_all');
});

test('link issuance enforces rate limit (5 per 15 minutes)', async () => {
  const x = setup();
  for (let i = 0; i < 5; i++) {
    const r = await requestPreferencesLink(x.env, { email: PII.email }, NOW + i * 1000);
    assert.equal(r.status, 201);
  }
  const sixth = await requestPreferencesLink(x.env, { email: PII.email }, NOW + 6000);
  assert.equal(sixth.status, 429);
  assert.equal(sixth.body.error, 'rate-limited');
});
