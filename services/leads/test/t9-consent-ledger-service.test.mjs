// T9 (greenput F7): Append-only consent ledger service integration tests.
import './_ts.mjs';
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { d1 } from './_d1.mjs';
import worker from '../src/index.js';
import { sha256, unseal } from '../src/ledger.js';
import { subjectIdForEmail, checkConsent } from '../src/consent-ledger.js';
import { CONSENT_VERSION, consentStatement } from '../../../libs/greenput/src/consent.js';
import { consentLedgerClient } from '../../../libs/greenput/src/consent-ledger.js';

const realFetch = globalThis.fetch;
before(() => { globalThis.fetch = async () => new Response(JSON.stringify({ success: true })); });
after(() => { globalThis.fetch = realFetch; });

const KEY = btoa(String.fromCharCode(...new Uint8Array(32).map((_, i) => i + 1)));
const DOI = { ttlDays: 7, resendMinSeconds: 60, maxSendsPerAddress: 3 };

function setup(extra = {}) {
  const x = d1();
  x.env = {
    DB: x.DB,
    BOOKING_LINK_SECRET: 't9-test-secret',
    TURNSTILE_SECRET_KEY: 'ts-secret',
    CONSENT_ENC_KEY: KEY,
    MAIL_EVENTS_SECRET: 'mail-events-secret',
    ...extra,
  };
  x.leadsBinding = {
    fetch: (url, init) => worker.fetch(new Request(url, init), x.env, { waitUntil() {} }),
  };
  x.client = consentLedgerClient(x.leadsBinding);
  x.post = (path, body, headers = {}) =>
    worker.fetch(
      new Request('https://leads.internal' + path, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...headers },
        body: JSON.stringify(body),
      }),
      x.env,
      { waitUntil() {} },
    );
  return x;
}

test('migration 0012 is strictly additive and seeds immutable GreenPut v2 disclosure with SHA-256 hash', async () => {
  const sql = readFileSync(new URL('../migrations/0012_consent_ledger_service.sql', import.meta.url), 'utf8');
  assert.doesNotMatch(sql, /\bALTER\s+TABLE\b|\bDROP\s+TABLE\b/i, 'migration 0012 must be additive only');

  const x = setup();
  const v2 = await x.client.getDisclosure('v2');
  const expectedText = consentStatement({ name: 'GreenPut', domain: 'greenput.com' }, 'signup');
  assert.equal(v2.id, 'v2');
  assert.equal(v2.version, CONSENT_VERSION);
  assert.equal(v2.text, expectedText);
  assert.equal(v2.contentHash, await sha256(expectedText));
});

test('disclosure_versions is immutable: rejects conflicting text and blocks UPDATE/DELETE via SQLite triggers', async () => {
  const x = setup();
  const text = consentStatement({ name: 'HiPower Inc', domain: 'hipowerinc.com' }, 'lead');
  const r1 = await x.client.registerDisclosure({ id: 'v2:hipowerinc:lead', version: 'v2', text });
  assert.equal(r1.ok, true);
  assert.equal(r1.contentHash, await sha256(text));

  // Idempotent with identical text
  const r2 = await x.client.registerDisclosure({ id: 'v2:hipowerinc:lead', version: 'v2', text });
  assert.equal(r2.ok, true);
  assert.equal(r2.existing, true);

  // Conflict with mutated text is rejected
  const conflict = await x.post('/consent/disclosures', { id: 'v2:hipowerinc:lead', version: 'v2', text: text + ' mutated' });
  assert.equal(conflict.status, 409);

  // SQL triggers prevent UPDATE and DELETE
  assert.throws(() => x.db.prepare("UPDATE disclosure_versions SET text = 'tampered' WHERE id = 'v2'").run(), /immutable/i);
  assert.throws(() => x.db.prepare("DELETE FROM disclosure_versions WHERE id = 'v2'").run(), /immutable/i);

  // Grant with unknown disclosure_version_id is rejected
  const bad = await x.post('/consent/record', {
    subjectId: 'subj_bad_disc',
    channel: 'email',
    purpose: 'marketing',
    sellerId: 'hipowerinc',
    eventType: 'grant',
    disclosureVersionId: 'does-not-exist',
    captureMethod: 'web_form',
  });
  assert.equal(bad.status, 400);
});

test('append-only consent_ledger: grant, revoke, re_consent, expiry, multi-channel, and trigger enforcement', async () => {
  const x = setup();
  const subj = 'subj_lifecycle_1';
  const t0 = Date.parse('2026-12-10T12:00:00.000Z');
  const t1 = Date.parse('2026-12-11T12:00:00.000Z');
  const t2 = Date.parse('2026-12-12T12:00:00.000Z');
  const tExp = '2026-12-15T00:00:00.000Z';

  // Multi-channel grant (email + sms)
  const g = await x.client.record({
    subjectId: subj,
    channels: ['email', 'sms'],
    purpose: 'lead_contact',
    sellerId: 'hipowerinc',
    eventType: 'grant',
    disclosureVersionId: 'v2',
    pageUrl: 'https://hipowerinc.com/',
    occurredAt: new Date(t0).toISOString(),
    ip: '203.0.113.42',
    userAgent: 'TestAgent/1.0',
    captureMethod: 'web_form',
    turnstileResult: 'pass',
    expiresAt: tExp,
  });
  assert.equal(g.ok, true);
  assert.equal(g.ids.length, 2);

  // Both channels allowed before expiry
  const cEmail = await x.client.check({ subjectId: subj, channel: 'email', purpose: 'lead_contact', sellerId: 'hipowerinc', now: t1 });
  assert.equal(cEmail.allowed, true);
  assert.equal(cEmail.reason, 'granted');
  assert.deepEqual(cEmail.recordIds, [g.ids[0]]);
  assert.equal(cEmail.disclosureVersionId, 'v2');

  const cSms = await x.client.check({ subjectId: subj, channel: 'sms', purpose: 'lead_contact', sellerId: 'hipowerinc', now: t1 });
  assert.equal(cSms.allowed, true);

  // Unrelated channel (call) is denied
  const cCall = await x.client.check({ subjectId: subj, channel: 'call', purpose: 'lead_contact', sellerId: 'hipowerinc', now: t1 });
  assert.equal(cCall.allowed, false);
  assert.equal(cCall.reason, 'no_consent');
  assert.deepEqual(cCall.recordIds, []);

  // Revoke email -> email denied, sms still allowed
  const rev = await x.client.record({
    subjectId: subj,
    channel: 'email',
    purpose: 'lead_contact',
    sellerId: 'hipowerinc',
    eventType: 'revoke',
    occurredAt: new Date(t1).toISOString(),
    captureMethod: 'api',
    refEventId: g.ids[0],
  });
  assert.equal(rev.ok, true);

  const cEmailAfterRev = await x.client.check({ subjectId: subj, channel: 'email', purpose: 'lead_contact', sellerId: 'hipowerinc', now: t1 + 1000 });
  assert.equal(cEmailAfterRev.allowed, false);
  assert.equal(cEmailAfterRev.reason, 'revoked');
  assert.deepEqual(cEmailAfterRev.recordIds, [g.ids[0], rev.id]);

  const cSmsAfterRev = await x.client.check({ subjectId: subj, channel: 'sms', purpose: 'lead_contact', sellerId: 'hipowerinc', now: t1 + 1000 });
  assert.equal(cSmsAfterRev.allowed, true);

  // Re-consent email with expiry -> allowed before expiry, denied after expiry
  const re = await x.client.record({
    subjectId: subj,
    channel: 'email',
    purpose: 'lead_contact',
    sellerId: 'hipowerinc',
    eventType: 're_consent',
    disclosureVersionId: 'v2',
    occurredAt: new Date(t2).toISOString(),
    expiresAt: tExp,
    captureMethod: 'web_form',
    turnstileResult: 'pass',
  });
  assert.equal(re.ok, true);

  const cReOk = await x.client.check({ subjectId: subj, channel: 'email', purpose: 'lead_contact', sellerId: 'hipowerinc', now: t2 + 1000 });
  assert.equal(cReOk.allowed, true);
  assert.equal(cReOk.reason, 're_consented');
  assert.deepEqual(cReOk.recordIds, [re.id]);

  const cExpired = await x.client.check({ subjectId: subj, channel: 'email', purpose: 'lead_contact', sellerId: 'hipowerinc', now: Date.parse(tExp) + 1 });
  assert.equal(cExpired.allowed, false);
  assert.equal(cExpired.reason, 'expired');
  assert.deepEqual(cExpired.recordIds, [re.id]);

  // Append-only SQLite triggers reject UPDATE and DELETE
  assert.throws(() => x.db.prepare("UPDATE consent_ledger SET event_type = 'revoke' WHERE id = ?").run(g.ids[0]), /append-only/i);
  assert.throws(() => x.db.prepare('DELETE FROM consent_ledger WHERE id = ?').run(g.ids[0]), /append-only/i);
});

test('erasure (F15/F16) irreversibly scrubs IP, user_agent and contact fields while preserving proof-of-consent stub', async () => {
  const x = setup();
  const subj = 'subj_erasure_1';
  const g = await x.client.record({
    subjectId: subj,
    channel: 'email',
    purpose: 'marketing',
    sellerId: 'greenput',
    eventType: 'grant',
    disclosureVersionId: 'v2',
    pageUrl: 'https://greenput.com/',
    ip: '198.51.100.25',
    userAgent: 'Mozilla/5.0 SecretBrowser',
    contact: 'person@example.com',
    captureMethod: 'web_form',
    turnstileResult: 'pass',
  });
  assert.equal(g.ok, true);

  // Before erasure: context is present and sealed (never raw email/ip in DB)
  const beforeHist = await x.client.getHistory(subj);
  assert.equal(beforeHist.erased, false);
  assert.equal(beforeHist.events.length, 1);
  assert.equal(beforeHist.events[0].userAgent, 'Mozilla/5.0 SecretBrowser');
  assert.equal(await unseal(x.env, beforeHist.events[0].ipEnc), '198.51.100.25');
  assert.equal(await unseal(x.env, beforeHist.events[0].contactEnc), 'person@example.com');
  assert.ok(!JSON.stringify(beforeHist.events[0]).includes('person@example.com'), 'no raw email in ledger storage');
  assert.ok(!JSON.stringify(beforeHist.events[0]).includes('198.51.100.25'), 'no raw IP in ledger storage');

  // Erase subject
  const erased = await x.client.erase(subj, { reason: 'gdpr_art_17' });
  assert.equal(erased.ok, true);
  assert.equal(erased.scrubbedRows, 1);
  assert.equal(erased.preservedStubs, 1);

  // After erasure: PII fields are gone, proof stub intact
  const afterHist = await x.client.getHistory(subj);
  assert.equal(afterHist.erased, true);
  assert.equal(afterHist.events.length, 1);
  const stub = afterHist.events[0];
  assert.equal(stub.id, g.id);
  assert.equal(stub.subjectId, subj);
  assert.equal(stub.eventType, 'grant');
  assert.equal(stub.channel, 'email');
  assert.equal(stub.purpose, 'marketing');
  assert.equal(stub.sellerId, 'greenput');
  assert.equal(stub.disclosureVersionId, 'v2');
  assert.match(stub.disclosureHash, /^[0-9a-f]{64}$/);
  assert.match(stub.occurredAt, /^\d{4}-\d\d-\d\dT.*Z$/);
  assert.equal(stub.ipHash, null);
  assert.equal(stub.ipEnc, null);
  assert.equal(stub.userAgent, null);
  assert.equal(stub.contactHash, null);
  assert.equal(stub.contactEnc, null);

  // Erasure tombstone itself is append-only
  assert.throws(() => x.db.prepare('DELETE FROM consent_erasures WHERE subject_id = ?').run(subj), /append-only/i);
});

test('F21 follow-up: unsubscribe, bounce, complaint and suppression write to consent_ledger and drive check()', async () => {
  const x = setup();
  const email = 'f21@example.com';
  const subj = await subjectIdForEmail(x.env, email);

  // Seed a grant for demo site
  await x.client.record({
    subjectId: subj,
    channel: 'email',
    purpose: 'marketing',
    sellerId: 'demo',
    eventType: 'grant',
    disclosureVersionId: 'v2',
    captureMethod: 'web_form',
  });
  assert.equal((await x.client.check({ subjectId: subj, channel: 'email', purpose: 'marketing', sellerId: 'demo' })).allowed, true);

  // Signup + one-click unsubscribe via /lead and /unsubscribe
  const text = consentStatement({ name: 'Demo', domain: 'demo.com' }, 'signup');
  const signupRes = await x.post('/lead', {
    email,
    source: 'demo',
    host: 'demo.com',
    consentVersion: 'v2',
    consentText: text,
    consentChecked: true,
    token: 'tok',
    siteKey: 'k',
    ip: '203.0.113.9',
    ua: 'UA',
    page: 'https://demo.com/',
    doi: DOI,
  });
  const { doi } = await signupRes.json();
  const unsubRes = await x.post('/unsubscribe', { token: doi.unsub, act: true, doi: DOI, ip: '203.0.113.9', ua: 'MailUA', page: 'https://demo.com/unsub' });
  assert.equal(unsubRes.status, 200);

  const afterUnsub = await x.client.check({ subjectId: subj, channel: 'email', purpose: 'marketing', sellerId: 'demo' });
  assert.equal(afterUnsub.allowed, false);
  assert.equal(afterUnsub.reason, 'unsubscribed');
  assert.ok(afterUnsub.recordIds.length >= 1);

  // Bounce & complaint via /mail-event and dl-mail-events queue
  const emailBounce = 'bouncer@example.com';
  const subjBounce = await subjectIdForEmail(x.env, emailBounce);
  await x.client.record({
    subjectId: subjBounce,
    channel: 'email',
    purpose: 'marketing',
    sellerId: 'demo',
    eventType: 'grant',
    disclosureVersionId: 'v2',
    captureMethod: 'web_form',
  });
  const bounceRes = await x.post(
    '/mail-event',
    { type: 'hard_bounce', email: emailBounce, source: 'demo' },
    { authorization: 'Bearer mail-events-secret' },
  );
  assert.equal(bounceRes.status, 200);
  const afterBounce = await x.client.check({ subjectId: subjBounce, channel: 'email', purpose: 'marketing', sellerId: 'demo' });
  assert.equal(afterBounce.allowed, false);
  assert.equal(afterBounce.reason, 'suppressed');
  const bounceHist = await x.client.getHistory(subjBounce);
  assert.ok(bounceHist.events.some((e) => e.eventType === 'bounce'));
  assert.ok(bounceHist.events.some((e) => e.eventType === 'suppression'));

  // Complaint via queue consumer
  const emailComp = 'complainer@example.com';
  const subjComp = await subjectIdForEmail(x.env, emailComp);
  await x.client.record({
    subjectId: subjComp,
    channel: 'email',
    purpose: 'marketing',
    sellerId: 'demo',
    eventType: 'grant',
    disclosureVersionId: 'v2',
    captureMethod: 'web_form',
  });
  const msg = {
    id: '1',
    body: {
      type: 'cf.email.sending.message.complained',
      source: { type: 'email.sending', domain: 'notify.greenput.com' },
      payload: { recipient: emailComp },
      metadata: { eventTimestamp: '2026-12-17T10:00:00.000Z' },
    },
    ack() {},
    retry() {},
  };
  await worker.queue({ messages: [msg] }, x.env);
  const afterComp = await x.client.check({ subjectId: subjComp, channel: 'email', purpose: 'marketing', sellerId: 'demo' });
  assert.equal(afterComp.allowed, false);
  assert.equal(afterComp.reason, 'suppressed');
  const compHist = await x.client.getHistory(subjComp);
  assert.ok(compHist.events.some((e) => e.eventType === 'complaint'));
  assert.ok(compHist.events.some((e) => e.eventType === 'suppression'));
});

test('check() p95 stays well under 50 ms across 500 seeded events', async () => {
  const x = setup();
  const insert = x.db.prepare(
    "INSERT INTO consent_ledger (subject_id, channel, purpose, seller_id, event_type, disclosure_version_id, disclosure_hash, occurred_at, capture_method) VALUES (?, 'email', 'marketing', 'demo', 'grant', 'v2', '50ea5013a09488725c619a1ef680d6323e3f33d87bd251514b6e4da979216b17', '2026-12-17T00:00:00.000Z', 'web_form')",
  );
  for (let i = 0; i < 500; i++) insert.run('subj_perf_' + (i % 50));

  const times = [];
  for (let i = 0; i < 100; i++) {
    const t0 = performance.now();
    const res = await checkConsent(x.env, { subjectId: 'subj_perf_' + (i % 50), channel: 'email', purpose: 'marketing', sellerId: 'demo' });
    times.push(performance.now() - t0);
    assert.equal(res.allowed, true);
  }
  times.sort((a, b) => a - b);
  const p95 = times[Math.floor(times.length * 0.95)];
  assert.ok(p95 < 50, 'check() p95 must be < 50 ms, got ' + p95.toFixed(2) + ' ms');
});

test('no raw PII is ever logged during record, check, erase, or error paths', async () => {
  const x = setup();
  const logs = [];
  const origLog = console.log;
  const origErr = console.error;
  const origWarn = console.warn;
  console.log = (...a) => logs.push(a.join(' '));
  console.error = (...a) => logs.push(a.join(' '));
  console.warn = (...a) => logs.push(a.join(' '));
  try {
    await x.client.record({
      subjectId: 'subj_pii_test',
      channel: 'email',
      purpose: 'marketing',
      sellerId: 'demo',
      eventType: 'grant',
      disclosureVersionId: 'v2',
      ip: '198.51.100.77',
      userAgent: 'UniqueSecretAgent999',
      contact: 'secret-user@example.com',
      captureMethod: 'web_form',
    });
    await x.client.check({ subjectId: 'subj_pii_test', channel: 'email', purpose: 'marketing', sellerId: 'demo' });
    await x.client.erase('subj_pii_test');
    await x.post('/consent/record', { subjectId: 'subj_pii_test', channel: 'invalid', contact: 'secret-user@example.com', ip: '198.51.100.77' });
  } finally {
    console.log = origLog;
    console.error = origErr;
    console.warn = origWarn;
  }
  const joined = logs.join('\n');
  assert.ok(!joined.includes('secret-user@example.com'), 'raw email leaked to logs');
  assert.ok(!joined.includes('198.51.100.77'), 'raw IP leaked to logs');
  assert.ok(!joined.includes('UniqueSecretAgent999'), 'raw user agent leaked to logs');
});

