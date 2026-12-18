// T9 (greenput F7): Consent ledger helper and pure state derivation tests.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  CONSENT_CHANNELS,
  CONSENT_EVENT_TYPES,
  sha256Hex,
  disclosureVersionId,
  deriveConsentState,
  consentLedgerClient,
} from '../src/consent-ledger.js';

test('exports canonical channels and event types', () => {
  assert.deepEqual([...CONSENT_CHANNELS], ['call', 'sms', 'email']);
  for (const t of ['grant', 'revoke', 'expire', 're_consent', 'unsubscribe', 'suppression', 'bounce', 'complaint']) {
    assert.ok(CONSENT_EVENT_TYPES.includes(t), 'missing event type: ' + t);
  }
});

test('sha256Hex and disclosureVersionId produce deterministic immutable IDs', async () => {
  const h = await sha256Hex('hello disclosure');
  assert.match(h, /^[0-9a-f]{64}$/);
  assert.equal(await sha256Hex('hello disclosure'), h);
  assert.equal(disclosureVersionId('v2', h), 'v2:' + h.slice(0, 16));
});

test('deriveConsentState handles grant, revoke, re_consent, expiry, unsubscribe, suppression, bounce, complaint', () => {
  const t0 = Date.parse('2026-12-01T00:00:00.000Z');
  const t1 = Date.parse('2026-12-02T00:00:00.000Z');
  const t2 = Date.parse('2026-12-03T00:00:00.000Z');
  const t3 = Date.parse('2026-12-04T00:00:00.000Z');

  // No events -> deny
  assert.deepEqual(deriveConsentState([], t0), {
    allowed: false,
    reason: 'no_consent',
    recordIds: [],
    disclosureVersionId: null,
    disclosureHash: null,
    expiresAt: null,
    occurredAt: null,
  });

  // Grant -> allow
  const grant = {
    id: 1,
    event_type: 'grant',
    disclosure_version_id: 'v2',
    disclosure_hash: 'abc',
    occurred_at: '2026-12-01T00:00:00.000Z',
    expires_at: '2026-12-10T00:00:00.000Z',
    seller_id: 'hipowerinc',
    purpose: 'marketing',
  };
  const r1 = deriveConsentState([grant], t1);
  assert.equal(r1.allowed, true);
  assert.equal(r1.reason, 'granted');
  assert.deepEqual(r1.recordIds, [1]);
  assert.equal(r1.disclosureVersionId, 'v2');

  // Expired by expires_at -> deny
  const rExp = deriveConsentState([grant], Date.parse('2026-12-10T00:00:00.000Z'));
  assert.equal(rExp.allowed, false);
  assert.equal(rExp.reason, 'expired');
  assert.deepEqual(rExp.recordIds, [1]);

  // Grant -> revoke -> deny
  const revoke = { id: 2, event_type: 'revoke', occurred_at: '2026-12-02T00:00:00.000Z', seller_id: 'hipowerinc', purpose: 'marketing' };
  const r2 = deriveConsentState([grant, revoke], t2);
  assert.equal(r2.allowed, false);
  assert.equal(r2.reason, 'revoked');
  assert.deepEqual(r2.recordIds, [1, 2]);

  // Grant -> revoke -> re_consent -> allow
  const reConsent = {
    id: 3,
    event_type: 're_consent',
    disclosure_version_id: 'v2',
    disclosure_hash: 'abc',
    occurred_at: '2026-12-03T00:00:00.000Z',
    expires_at: null,
    seller_id: 'hipowerinc',
    purpose: 'marketing',
  };
  const r3 = deriveConsentState([grant, revoke, reConsent], t3);
  assert.equal(r3.allowed, true);
  assert.equal(r3.reason, 're_consented');
  assert.deepEqual(r3.recordIds, [3]);

  // Explicit expire event -> deny
  const expEv = { id: 4, event_type: 'expire', occurred_at: '2026-12-04T00:00:00.000Z', seller_id: 'hipowerinc', purpose: 'marketing' };
  const r4 = deriveConsentState([grant, expEv], t3);
  assert.equal(r4.allowed, false);
  assert.equal(r4.reason, 'expired');
  assert.deepEqual(r4.recordIds, [1, 4]);

  // Unsubscribe -> deny, then re_consent -> allow
  const unsub = { id: 5, event_type: 'unsubscribe', occurred_at: '2026-12-02T00:00:00.000Z', seller_id: 'hipowerinc', purpose: '*' };
  const r5 = deriveConsentState([grant, unsub], t2);
  assert.equal(r5.allowed, false);
  assert.equal(r5.reason, 'unsubscribed');
  assert.deepEqual(r5.recordIds, [1, 5]);
  const r5b = deriveConsentState([grant, unsub, reConsent], t3);
  assert.equal(r5b.allowed, true);
  assert.equal(r5b.reason, 're_consented');

  // Global suppression always denies even if a re_consent exists
  const supp = { id: 6, event_type: 'suppression', occurred_at: '2026-12-02T12:00:00.000Z', seller_id: '*', purpose: '*' };
  const r6 = deriveConsentState([grant, supp, reConsent], t3);
  assert.equal(r6.allowed, false);
  assert.equal(r6.reason, 'suppressed');
  assert.deepEqual(r6.recordIds, [6]);

  // Complaint and bounce deny
  const comp = { id: 7, event_type: 'complaint', occurred_at: '2026-12-02T00:00:00.000Z', seller_id: '*', purpose: '*' };
  const r7 = deriveConsentState([grant, comp], t2);
  assert.equal(r7.allowed, false);
  assert.equal(r7.reason, 'complaint');
  assert.deepEqual(r7.recordIds, [1, 7]);

  const bounce = { id: 8, event_type: 'bounce', occurred_at: '2026-12-02T00:00:00.000Z', seller_id: '*', purpose: '*' };
  const r8 = deriveConsentState([grant, bounce], t2);
  assert.equal(r8.allowed, false);
  assert.equal(r8.reason, 'bounce');
  assert.deepEqual(r8.recordIds, [1, 8]);
});

test('consentLedgerClient calls the expected LEADS service-binding endpoints', async () => {
  const calls = [];
  const leads = {
    async fetch(url, init) {
      calls.push({ url, method: init?.method ?? 'GET', body: init?.body ? JSON.parse(init.body) : null });
      return new Response(JSON.stringify({ ok: true, allowed: true, reason: 'granted', recordIds: [1] }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    },
  };
  const client = consentLedgerClient(leads);
  await client.registerDisclosure({ id: 'v2:test', version: 'v2', text: 'Disclosure' });
  await client.getDisclosure('v2:test');
  await client.record({ subjectId: 'subj_1', channel: 'email', purpose: 'marketing', sellerId: 'demo', eventType: 'grant', disclosureVersionId: 'v2:test', captureMethod: 'web_form' });
  await client.check({ subjectId: 'subj_1', channel: 'email', purpose: 'marketing', sellerId: 'demo' });
  await client.getHistory('subj_1');
  await client.erase('subj_1', { reason: 'gdpr' });

  assert.deepEqual(calls.map((c) => [c.method, new URL(c.url).pathname]), [
    ['POST', '/consent/disclosures'],
    ['GET', '/consent/disclosures/v2%3Atest'],
    ['POST', '/consent/record'],
    ['POST', '/consent/check'],
    ['GET', '/consent/subject/subj_1'],
    ['POST', '/consent/erase'],
  ]);
});

