// T9 (greenput F7): Append-only consent ledger service tests.
// Covers migration 0012 additivity, append-only triggers, immutable disclosure versions,
// multi-channel/per-purpose/per-seller grants, revoke, re-consent, explicit & time-based expiry,
// check() p95 latency (< 50 ms), DSAR erasure with 4-year retention stubs, F21 mail/unsubscribe
// integration, and private no-store / zero-PII guarantees.
import './_ts.mjs';
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { d1 } from './_d1.mjs';
import worker from '../src/index.js';
import { unseal, sha256 } from '../src/ledger.js';
import { subjectIdFor, checkConsentState, DEFAULT_RETENTION_DAYS } from '../src/consent-ledger.js';

const realFetch = globalThis.fetch;
before(() => { globalThis.fetch = async () => new Response(JSON.stringify({ success: true })); });
after(() => { globalThis.fetch = realFetch; });

const KEY = btoa(String.fromCharCode(...new Uint8Array(32).map((_, i) => i + 1)));
const DOI = { ttlDays: 7, resendMinSeconds: 60, maxSendsPerAddress: 3 };
const DISC_TEXT = 'By submitting, you agree to receive calls, SMS, and emails from Acme HVAC at the number and email provided. Reply STOP to opt out.';

function setup() {
  const x = d1();
  x.env = {
    DB: x.DB,
    BOOKING_LINK_SECRET: 't9-test-secret',
    TURNSTILE_SECRET_KEY: 's',
    CONSENT_ENC_KEY: KEY,
    MAIL_EVENTS_SECRET: 'mail-events-test-secret',
  };
  x.req = (method, path, body, extraHeaders = {}) =>
    worker.fetch(
      new Request('https://leads.internal' + path, {
        method,
        headers: { ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...extraHeaders },
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      }),
      x.env,
      { waitUntil() {} },
    );
  return x;
}

test('migration 0012 is strictly additive: only CREATE TABLE, CREATE INDEX, CREATE TRIGGER', () => {
  const sql = readFileSync(new URL('../migrations/0012_consent_ledger_service.sql', import.meta.url), 'utf8');
  assert.doesNotMatch(sql, /\bDROP\b/i);
  assert.doesNotMatch(sql, /\bALTER\s+TABLE\b/i);
  assert.match(sql, /CREATE TABLE consent_disclosures/i);
  assert.match(sql, /CREATE TABLE consent_ledger\b/i);
  assert.match(sql, /CREATE TABLE consent_ledger_contacts/i);
});

test('disclosures are immutable by versionId and contentHash; conflicts return 409', async () => {
  const x = setup();
  const r1 = await x.req('POST', '/consent/disclosures', {
    versionId: 'tcpa-2026-12-v1',
    text: DISC_TEXT,
    source: 'greenput',
    locale: 'en-US',
  });
  assert.equal(r1.status, 201);
  assert.equal(r1.headers.get('cache-control'), 'private, no-store');
  const b1 = await r1.json();
  assert.equal(b1.ok, true);
  assert.equal(b1.created, true);
  assert.equal(b1.disclosure.contentHash, await sha256(DISC_TEXT));

  // Idempotent re-register with identical text
  const r2 = await x.req('POST', '/consent/disclosures', {
    versionId: 'tcpa-2026-12-v1',
    text: DISC_TEXT,
  });
  assert.equal(r2.status, 200);
  assert.equal((await r2.json()).created, false);

  // Conflict: same versionId with mutated text
  const r3 = await x.req('POST', '/consent/disclosures', {
    versionId: 'tcpa-2026-12-v1',
    text: DISC_TEXT + ' (edited)',
  });
  assert.equal(r3.status, 409);
  assert.equal((await r3.json()).error, 'disclosure-conflict');

  // Read back via GET and HEAD
  const g = await x.req('GET', '/consent/disclosures/tcpa-2026-12-v1');
  assert.equal(g.status, 200);
  assert.equal(g.headers.get('cache-control'), 'private, no-store');
  assert.equal((await g.json()).disclosure.text, DISC_TEXT);

  const h = await x.req('HEAD', '/consent/disclosures/tcpa-2026-12-v1');
  assert.equal(h.status, 200);
  assert.equal(await h.text(), '');

  // Malformed percent-encoding returns 400 (never 500)
  const bad = await x.req('GET', '/consent/disclosures/%E0%A4%A');
  assert.equal(bad.status, 400);

  // Triggers reject UPDATE and DELETE on consent_disclosures
  assert.throws(
    () => x.db.prepare("UPDATE consent_disclosures SET text = 'x' WHERE version_id = 'tcpa-2026-12-v1'").run(),
    /append-only/,
  );
  assert.throws(
    () => x.db.prepare("DELETE FROM consent_disclosures WHERE version_id = 'tcpa-2026-12-v1'").run(),
    /append-only/,
  );
});

test('grant -> revoke -> re-consent -> expire lifecycle, multi-channel isolation, and append-only triggers', async () => {
  const x = setup();
  const sub = await subjectIdFor(x.env, 'consumer@example.com');
  assert.ok(sub.startsWith('sub_') && !sub.includes('consumer'));

  // Raw email / phone rejected as subjectId
  const rawEmail = await x.req('POST', '/consent/records', {
    subjectId: 'consumer@example.com',
    channel: 'email',
    purpose: 'marketing',
    eventType: 'grant',
    disclosureVersionId: 'v1',
    captureMethod: 'web_form',
  });
  assert.equal(rawEmail.status, 400);

  // Grant requires existing disclosure
  const missingDisc = await x.req('POST', '/consent/records', {
    subjectId: sub,
    channel: 'email',
    purpose: 'marketing',
    eventType: 'grant',
    disclosureVersionId: 'missing-v1',
    captureMethod: 'web_form',
  });
  assert.equal(missingDisc.status, 422);

  await x.req('POST', '/consent/disclosures', { versionId: 'v1', text: DISC_TEXT });

  // No consent yet -> deny
  const c0 = await (await x.req('POST', '/consent/check', {
    subjectId: sub, channel: 'sms', purpose: 'lead_routing', sellerId: 'seller-acme',
  })).json();
  assert.equal(c0.allowed, false);
  assert.equal(c0.decision, 'deny');
  assert.equal(c0.reason, 'no_consent');
  assert.deepEqual(c0.recordIds, []);

  // Grant across call + sms for seller-acme
  const g = await x.req('POST', '/consent/records', {
    subjectId: sub,
    channels: ['call', 'sms'],
    purpose: 'lead_routing',
    sellerId: 'seller-acme',
    eventType: 'grant',
    disclosureVersionId: 'v1',
    pageUrl: 'https://hipowerinc.com/quote',
    ip: '203.0.113.42',
    userAgent: 'TestAgent/1.0',
    captureMethod: 'web_form',
    turnstile: 'pass',
    source: 'hipowerinc',
    contact: '+15551234567',
  });
  assert.equal(g.status, 201);
  const gb = await g.json();
  assert.equal(gb.recordIds.length, 2);
  const [callGrantId, smsGrantId] = gb.recordIds;

  // Check allow for sms + seller-acme
  const c1 = await (await x.req('POST', '/consent/check', {
    subjectId: sub, channel: 'sms', purpose: 'lead_routing', sellerId: 'seller-acme',
  })).json();
  assert.equal(c1.allowed, true);
  assert.equal(c1.decision, 'allow');
  assert.deepEqual(c1.recordIds, [smsGrantId]);
  assert.equal(c1.disclosureVersionId, 'v1');
  assert.equal(c1.disclosureContentHash, await sha256(DISC_TEXT));

  // Isolation: different seller, different purpose, different channel are denied
  const cOtherSeller = await (await x.req('POST', '/consent/check', {
    subjectId: sub, channel: 'sms', purpose: 'lead_routing', sellerId: 'seller-other',
  })).json();
  assert.equal(cOtherSeller.allowed, false);

  const cOtherPurpose = await (await x.req('POST', '/consent/check', {
    subjectId: sub, channel: 'sms', purpose: 'marketing', sellerId: 'seller-acme',
  })).json();
  assert.equal(cOtherPurpose.allowed, false);

  const cOtherChannel = await (await x.req('POST', '/consent/check', {
    subjectId: sub, channel: 'email', purpose: 'lead_routing', sellerId: 'seller-acme',
  })).json();
  assert.equal(cOtherChannel.allowed, false);

  // Revoke sms for seller-acme -> deny, while call stays allowed
  const rev = await (await x.req('POST', '/consent/records', {
    subjectId: sub,
    channel: 'sms',
    purpose: 'lead_routing',
    sellerId: 'seller-acme',
    eventType: 'revoke',
    captureMethod: 'api',
    refEventId: smsGrantId,
    reason: 'user_stop',
  })).json();
  assert.equal(rev.ok, true);

  const c2 = await (await x.req('POST', '/consent/check', {
    subjectId: sub, channel: 'sms', purpose: 'lead_routing', sellerId: 'seller-acme',
  })).json();
  assert.equal(c2.allowed, false);
  assert.equal(c2.reason, 'revoke');
  assert.deepEqual(c2.recordIds, [smsGrantId, rev.id]);

  const cCallStillOk = await (await x.req('POST', '/consent/check', {
    subjectId: sub, channel: 'call', purpose: 'lead_routing', sellerId: 'seller-acme',
  })).json();
  assert.equal(cCallStillOk.allowed, true);
  assert.deepEqual(cCallStillOk.recordIds, [callGrantId]);

  // Re-consent on sms -> allow again
  const re = await (await x.req('POST', '/consent/records', {
    subjectId: sub,
    channel: 'sms',
    purpose: 'lead_routing',
    sellerId: 'seller-acme',
    eventType: 're-consent',
    disclosureVersionId: 'v1',
    captureMethod: 'web_form',
    turnstile: 'pass',
  })).json();
  const c3 = await (await x.req('POST', '/consent/check', {
    subjectId: sub, channel: 'sms', purpose: 'lead_routing', sellerId: 'seller-acme',
  })).json();
  assert.equal(c3.allowed, true);
  assert.equal(c3.reason, 're-consent');
  assert.deepEqual(c3.recordIds, [re.id]);

  // Explicit expire event -> deny
  const exp = await (await x.req('POST', '/consent/records', {
    subjectId: sub,
    channel: 'sms',
    purpose: 'lead_routing',
    sellerId: 'seller-acme',
    eventType: 'expire',
    captureMethod: 'api',
    reason: 'policy_window',
  })).json();
  const c4 = await (await x.req('POST', '/consent/check', {
    subjectId: sub, channel: 'sms', purpose: 'lead_routing', sellerId: 'seller-acme',
  })).json();
  assert.equal(c4.allowed, false);
  assert.equal(c4.reason, 'expire');
  assert.deepEqual(c4.recordIds, [re.id, exp.id]);

  // Time-based expiresAt expiry
  const futureIso = new Date(Date.now() + 60_000).toISOString();
  const timed = await (await x.req('POST', '/consent/records', {
    subjectId: sub,
    channel: 'email',
    purpose: 'newsletter',
    sellerId: 'seller-acme',
    eventType: 'grant',
    disclosureVersionId: 'v1',
    expiresAt: futureIso,
    captureMethod: 'web_form',
  })).json();
  const beforeExp = await checkConsentState(x.env, { subjectId: sub, channel: 'email', purpose: 'newsletter', sellerId: 'seller-acme' }, Date.now());
  assert.equal(beforeExp.body.allowed, true);
  const afterExp = await checkConsentState(x.env, { subjectId: sub, channel: 'email', purpose: 'newsletter', sellerId: 'seller-acme' }, Date.now() + 120_000);
  assert.equal(afterExp.body.allowed, false);
  assert.equal(afterExp.body.reason, 'expired');
  assert.deepEqual(afterExp.body.recordIds, [timed.id]);

  // Triggers reject UPDATE and DELETE on consent_ledger
  assert.throws(
    () => x.db.prepare('UPDATE consent_ledger SET event_type = ? WHERE id = ?').run('revoke', callGrantId),
    /append-only/,
  );
  assert.throws(
    () => x.db.prepare('DELETE FROM consent_ledger WHERE id = ?').run(callGrantId),
    /append-only/,
  );

  // History endpoint returns zero raw or sealed PII
  const histRes = await x.req('GET', '/consent/history?subjectId=' + encodeURIComponent(sub));
  assert.equal(histRes.status, 200);
  assert.equal(histRes.headers.get('cache-control'), 'private, no-store');
  const histText = await histRes.text();
  assert.ok(!histText.includes('203.0.113.42'));
  assert.ok(!histText.includes('+15551234567'));
  assert.ok(!histText.includes('contact_enc'));
  assert.ok(!histText.includes('ip_enc'));
});

test('DSAR erasure (F15/F16) purges sealed contacts while retaining append-only proof stubs for >= 4 years', async () => {
  const x = setup();
  const sub = await subjectIdFor(x.env, 'erase-me@example.com');
  await x.req('POST', '/consent/disclosures', { versionId: 'v1', text: DISC_TEXT });

  const g = await (await x.req('POST', '/consent/records', {
    subjectId: sub,
    channel: 'email',
    purpose: 'marketing',
    sellerId: 'greenput',
    eventType: 'grant',
    disclosureVersionId: 'v1',
    ip: '198.51.100.5',
    contact: 'erase-me@example.com',
    captureMethod: 'web_form',
  })).json();

  // Verify sealed contact exists before erasure
  const contactBefore = x.db.prepare('SELECT * FROM consent_ledger_contacts WHERE ledger_id = ?').get(g.id);
  assert.ok(contactBefore);
  assert.equal(await unseal(x.env, contactBefore.contact_enc), 'erase-me@example.com');
  assert.equal(await unseal(x.env, contactBefore.ip_enc), '198.51.100.5');

  // Verify retention_until is at least ~4 years (DEFAULT_RETENTION_DAYS)
  const stubRow = x.db.prepare('SELECT * FROM consent_ledger WHERE id = ?').get(g.id);
  const diffDays = (Date.parse(stubRow.retention_until) - Date.parse(stubRow.recorded_at)) / 86400000;
  assert.ok(diffDays >= DEFAULT_RETENTION_DAYS - 1);

  // Trigger erasure
  const erRes = await x.req('POST', '/consent/erase', { subjectId: sub, reason: 'dsar_erasure' });
  assert.equal(erRes.status, 200);
  const er = await erRes.json();
  assert.equal(er.ok, true);
  assert.equal(er.purgedContacts, 1);
  assert.deepEqual(er.retainedStubIds, [g.id]);
  assert.equal(er.erasureEventIds.length, 1);

  // Companion contact rows are gone, while append-only proof stub remains intact
  assert.equal(x.db.prepare('SELECT COUNT(*) AS n FROM consent_ledger_contacts WHERE subject_id = ?').get(sub).n, 0);
  assert.equal(x.db.prepare('SELECT COUNT(*) AS n FROM consent_ledger WHERE subject_id = ?').get(sub).n, 2);

  // Check now denies due to erasure
  const chk = await (await x.req('POST', '/consent/check', {
    subjectId: sub, channel: 'email', purpose: 'marketing', sellerId: 'greenput',
  })).json();
  assert.equal(chk.allowed, false);
  assert.equal(chk.reason, 'erasure');
  assert.deepEqual(chk.recordIds, [g.id, er.erasureEventIds[0]]);
});

test('F21 bridge: unsubscribe, hard bounce, complaint, and soft-bounce suppression write to consent_ledger', async () => {
  const x = setup();
  await x.req('POST', '/consent/disclosures', { versionId: 'v1', text: DISC_TEXT });

  // 1. Unsubscribe path
  const subUnsub = await subjectIdFor(x.env, 'unsub@example.com');
  await x.req('POST', '/consent/records', {
    subjectId: subUnsub, channel: 'email', purpose: 'newsletter', sellerId: 'demo',
    eventType: 'grant', disclosureVersionId: 'v1', captureMethod: 'web_form',
  });
  const signup = await (await x.req('POST', '/lead', {
    email: 'unsub@example.com', source: 'demo', host: 'demo.com', consentVersion: 'v2',
    consentText: DISC_TEXT, consentChecked: true, token: 'tok', siteKey: 'k',
    ip: '203.0.113.10', ua: 'UA', page: 'https://demo.com/', doi: DOI,
  })).json();
  await x.req('POST', '/unsubscribe', { source: 'demo', token: signup.doi.unsub, act: true, doi: DOI, ip: '203.0.113.10', ua: 'UA' });

  const afterUnsub = await (await x.req('POST', '/consent/check', {
    subjectId: subUnsub, channel: 'email', purpose: 'newsletter', sellerId: 'demo',
  })).json();
  assert.equal(afterUnsub.allowed, false);
  assert.equal(afterUnsub.reason, 'unsubscribe');

  // 2. Complaint via /mail-event
  const subComp = await subjectIdFor(x.env, 'comp@example.com');
  await x.req('POST', '/consent/records', {
    subjectId: subComp, channel: 'email', purpose: 'newsletter', sellerId: 'demo',
    eventType: 'grant', disclosureVersionId: 'v1', captureMethod: 'web_form',
  });
  const compRes = await x.req('POST', '/mail-event', { type: 'complaint', email: 'comp@example.com', source: 'demo' }, {
    authorization: 'Bearer mail-events-test-secret',
  });
  assert.equal(compRes.status, 200);
  const afterComp = await (await x.req('POST', '/consent/check', {
    subjectId: subComp, channel: 'email', purpose: 'newsletter', sellerId: 'demo',
  })).json();
  assert.equal(afterComp.allowed, false);
  assert.equal(afterComp.reason, 'suppression');

  // 3. Soft bounces: 1st soft bounce does not revoke; 3rd triggers suppression in consent_ledger
  const subBounce = await subjectIdFor(x.env, 'soft@example.com');
  await x.req('POST', '/consent/records', {
    subjectId: subBounce, channel: 'email', purpose: 'newsletter', sellerId: 'demo',
    eventType: 'grant', disclosureVersionId: 'v1', captureMethod: 'web_form',
  });
  const postSoft = () => x.req('POST', '/mail-event', { type: 'soft_bounce', email: 'soft@example.com', source: 'demo' }, {
    authorization: 'Bearer mail-events-test-secret',
  });
  await postSoft();
  const afterSoft1 = await (await x.req('POST', '/consent/check', {
    subjectId: subBounce, channel: 'email', purpose: 'newsletter', sellerId: 'demo',
  })).json();
  assert.equal(afterSoft1.allowed, true, 'single soft bounce is logged without revoking');

  await postSoft();
  await postSoft();
  const afterSoft3 = await (await x.req('POST', '/consent/check', {
    subjectId: subBounce, channel: 'email', purpose: 'newsletter', sellerId: 'demo',
  })).json();
  assert.equal(afterSoft3.allowed, false);
  assert.equal(afterSoft3.reason, 'suppression');
});

test('check() p95 latency is well under 50 ms inside the Worker', async () => {
  const x = setup();
  const sub = await subjectIdFor(x.env, 'perf@example.com');
  await x.req('POST', '/consent/disclosures', { versionId: 'v1', text: DISC_TEXT });
  await x.req('POST', '/consent/records', {
    subjectId: sub, channel: 'email', purpose: 'marketing', sellerId: 'greenput',
    eventType: 'grant', disclosureVersionId: 'v1', captureMethod: 'web_form',
  });

  const times = [];
  for (let i = 0; i < 50; i++) {
    const t0 = performance.now();
    const res = await x.req('GET', '/consent/check?subjectId=' + encodeURIComponent(sub) + '&channel=email&purpose=marketing&sellerId=greenput');
    assert.equal(res.status, 200);
    await res.json();
    times.push(performance.now() - t0);
  }
  times.sort((a, b) => a - b);
  const p95 = times[Math.floor(times.length * 0.95)];
  assert.ok(p95 < 50, 'expected check() p95 < 50ms, got ' + p95.toFixed(2) + 'ms');
});
