// T11 (greenput F9): Owner-free unit & integration tests for opt-out, STOP webhook, DNC list, review queue,
// contractor propagation + ack log, and authenticated manual/API revoke.
import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/index.js';
import { d1 } from './_d1.mjs';
import {
  OPT_OUT_CONFIRMATION_TEXT,
  STOP_KEYWORDS,
  addBusinessDays,
  checkInternalDnc,
  classifyInboundSms,
  computeTwilioSignature,
  normalizeEmail,
  normalizePhone,
} from '../src/opt-out.js';
import {
  appendConsentRecord,
  checkConsentState,
  registerDisclosure,
  subjectIdFor,
} from '../src/consent-ledger.js';
import { suppress } from '../src/suppression.js';

const TEST_TWILIO_TOKEN = 'test-twilio-auth-token-fixture-0001';
const TEST_API_SECRET = 'test-opt-out-api-secret-fixture-0001';
const TEST_SEAL_KEY = Buffer.from('0123456789abcdef0123456789abcdef').toString('base64');

function makeEnv(overrides = {}) {
  const { db, DB } = d1();
  const env = {
    DB,
    TWILIO_AUTH_TOKEN: TEST_TWILIO_TOKEN,
    OPT_OUT_API_SECRET: TEST_API_SECRET,
    CONSENT_SUBJECT_SALT: 'test-subject-salt',
    DNC_SALT: 'test-dnc-salt',
    SUPPRESSION_SALT: 'test-supp-salt',
    CONSENT_ENC_KEY: TEST_SEAL_KEY,
    IP_SALT: 'test-ip-salt',
    ...overrides,
  };
  return { db, env };
}

async function seedGrant(env, { contact, channels = ['sms', 'call', 'email'], purpose = 'lead_followup', sellerId = '' }) {
  await registerDisclosure(env, {
    versionId: 'gp-v2-test',
    text: 'Test disclosure text for consent grant.',
    source: 'greenput',
  });
  const subjectId = await subjectIdFor(env, contact);
  const res = await appendConsentRecord(env, {
    subjectId,
    channels,
    purpose,
    sellerId,
    eventType: 'grant',
    disclosureVersionId: 'gp-v2-test',
    captureMethod: 'web_form',
    source: 'greenput',
  });
  assert.equal(res.status, 201);
  return subjectId;
}

async function postTwilio(env, params, { url = 'https://leads.internal/opt-out/twilio/inbound', signature, token = TEST_TWILIO_TOKEN, accept } = {}) {
  const body = new URLSearchParams(params).toString();
  const sig = signature !== undefined ? signature : await computeTwilioSignature(token, url, params);
  const headers = { 'content-type': 'application/x-www-form-urlencoded' };
  if (sig !== null) headers['x-twilio-signature'] = sig;
  if (accept) headers['accept'] = accept;
  return await worker.fetch(new Request(url, { method: 'POST', headers, body }), env);
}

test('T11: normalization and business-day deadline helpers', () => {
  assert.equal(normalizePhone('5551234567'), '+15551234567');
  assert.equal(normalizePhone('(555) 123-4567'), '+15551234567');
  assert.equal(normalizePhone('1-555-123-4567'), '+15551234567');
  assert.equal(normalizePhone('+15551234567'), '+15551234567');
  assert.equal(normalizePhone('+442079460958'), '+442079460958');
  assert.equal(normalizePhone('12345'), null);
  assert.equal(normalizePhone(''), null);

  assert.equal(normalizeEmail('  Alice@Example.COM '), 'alice@example.com');
  assert.equal(normalizeEmail('not-an-email'), null);

  // Friday 2026-12-18 + 10 business days = Friday 2027-01-01 (skips 2 weekends = 14 calendar days)
  const fri = Date.parse('2026-12-18T18:00:00.000Z');
  assert.equal(addBusinessDays(fri, 10), '2027-01-01T18:00:00.000Z');
});

test('T11: SMS classifier detects exact STOP keywords, free-text revocation, and non-opt-out', () => {
  for (const kw of STOP_KEYWORDS) {
    const r = classifyInboundSms(kw);
    assert.equal(r.classification, 'keyword_opt_out', `expected keyword_opt_out for ${kw}`);
  }
  assert.equal(classifyInboundSms('  stop!!  ').classification, 'keyword_opt_out');
  assert.equal(classifyInboundSms('Opt out.').classification, 'keyword_opt_out');

  for (const phrase of [
    'Please stop texting me',
    'Take me off your list please',
    'Do not contact me again',
    "Don't call or text this number",
    'Wrong number',
    'Remove my number immediately',
    'No more messages',
    'Please opt me out',
  ]) {
    assert.equal(classifyInboundSms(phrase).classification, 'free_text_opt_out', `expected free_text_opt_out for "${phrase}"`);
  }

  for (const benign of ['YES', 'What time is my appointment?', 'Thanks!', '']) {
    assert.equal(classifyInboundSms(benign).classification, 'not_opt_out', `expected not_opt_out for "${benign}"`);
  }
});

test('T11: Twilio webhook HMAC-SHA1 verification fails closed on missing secret, missing sig, or tampered payload', async () => {
  const { env } = makeEnv();
  const params = { MessageSid: 'SM0001', From: '+15551234567', To: '+15559990000', Body: 'STOP' };

  // Missing TWILIO_AUTH_TOKEN -> 503
  const noSecretEnv = { ...env, TWILIO_AUTH_TOKEN: '' };
  const r503 = await postTwilio(noSecretEnv, params);
  assert.equal(r503.status, 503);
  assert.equal((await r503.json()).error, 'twilio-unconfigured');

  // Missing signature header -> 401
  const rNoSig = await postTwilio(env, params, { signature: null });
  assert.equal(rNoSig.status, 401);
  assert.equal((await rNoSig.json()).error, 'missing-signature');

  // Wrong signature -> 401
  const rBadSig = await postTwilio(env, params, { signature: 'AAAAAAAAAAAAAAAAAAAAAAAAAAA=' });
  assert.equal(rBadSig.status, 401);
  assert.equal((await rBadSig.json()).error, 'invalid-signature');

  // Signature computed for different URL -> 401
  const wrongUrlSig = await computeTwilioSignature(TEST_TWILIO_TOKEN, 'https://other.example/webhook', params);
  const rWrongUrl = await postTwilio(env, params, { signature: wrongUrlSig });
  assert.equal(rWrongUrl.status, 401);

  // TWILIO_WEBHOOK_URL override matches external URL signature -> 200
  const extUrl = 'https://api.greenput.com/webhooks/twilio/sms';
  const extSig = await computeTwilioSignature(TEST_TWILIO_TOKEN, extUrl, params);
  const rExt = await postTwilio({ ...env, TWILIO_WEBHOOK_URL: extUrl }, params, { signature: extSig });
  assert.equal(rExt.status, 200);
  const body = await rExt.json();
  assert.equal(body.ok, true);
  assert.equal(body.revoked, true);
});

test('T11: STOP keyword revokes in F7 consent ledger, adds internal DNC, returns single non-marketing confirmation, and is idempotent', async () => {
  const { db, env } = makeEnv();
  const phone = '+15552223333';
  const subjectId = await seedGrant(env, { contact: phone });

  // Verify initially allowed
  const before = await checkConsentState(env, { subjectId, channel: 'sms', purpose: 'lead_followup' });
  assert.equal(before.body.allowed, true);

  // Assert zero outbound network calls
  const origFetch = globalThis.fetch;
  let outboundCalls = 0;
  globalThis.fetch = async () => {
    outboundCalls++;
    throw new Error('Unexpected outbound network call');
  };

  try {
    const params = { MessageSid: 'SM_STOP_1', From: phone, To: '+15559990000', Body: 'STOP' };
    const res = await postTwilio(env, params);
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.ok, true);
    assert.equal(data.duplicate, false);
    assert.equal(data.classification, 'keyword_opt_out');
    assert.equal(data.matchedKeyword, 'STOP');
    assert.equal(data.revoked, true);
    assert.equal(data.queuedForReview, false);
    assert.equal(data.confirmationSent, true);
    assert.equal(data.confirmationText, OPT_OUT_CONFIRMATION_TEXT);
    assert.ok(data.twiml.includes('<Message>'));
    assert.equal(outboundCalls, 0);

    // F7 consent ledger now denies sms, call, and email
    for (const ch of ['sms', 'call', 'email']) {
      const check = await checkConsentState(env, { subjectId, channel: ch, purpose: 'lead_followup' });
      assert.equal(check.body.allowed, false, `expected ${ch} denied after STOP`);
    }

    // Internal DNC blocks normalized variants of phone with zero raw PII in response
    const dnc = await checkInternalDnc(env, { phone: '(555) 222-3333', channel: 'sms' });
    assert.equal(dnc.status, 200);
    assert.equal(dnc.body.blocked, true);
    assert.equal(dnc.body.matches[0].reason, 'sms_stop_keyword');
    assert.ok(!JSON.stringify(dnc.body).includes('5552223333'));

    // Duplicate MessageSid is idempotent: no second confirmation, no extra ledger rows
    const countBefore = db.prepare('SELECT COUNT(*) AS n FROM consent_ledger WHERE subject_id = ?').get(subjectId).n;
    const dupRes = await postTwilio(env, params);
    assert.equal(dupRes.status, 200);
    const dupData = await dupRes.json();
    assert.equal(dupData.duplicate, true);
    assert.equal(dupData.confirmationSent, false);
    assert.equal(dupData.confirmationText, null);
    assert.equal(dupData.twiml, '<?xml version="1.0" encoding="UTF-8"?><Response/>');
    const countAfter = db.prepare('SELECT COUNT(*) AS n FROM consent_ledger WHERE subject_id = ?').get(subjectId).n;
    assert.equal(countAfter, countBefore);

    // TwiML XML response mode
    const xmlRes = await postTwilio(
      env,
      { MessageSid: 'SM_STOP_XML', From: '+15552224444', To: '+15559990000', Body: 'UNSUBSCRIBE' },
      { accept: 'application/xml' },
    );
    assert.equal(xmlRes.status, 200);
    assert.ok(xmlRes.headers.get('content-type').includes('application/xml'));
    const xmlText = await xmlRes.text();
    assert.ok(xmlText.includes('<Message>' + OPT_OUT_CONFIRMATION_TEXT + '</Message>'));
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('T11: free-text opt-out is immediately revoked in F7 + DNC, queued for 24h review with sealed excerpt, and review resolve guards read-only actors', async () => {
  const { db, env } = makeEnv();
  const phone = '+15553334444';
  const subjectId = await seedGrant(env, { contact: phone });
  const rawMessage = 'Please take me off your list, wrong person 555-333-4444';

  const res = await postTwilio(env, {
    MessageSid: 'SM_FREE_1',
    From: phone,
    To: '+15559990000',
    Body: rawMessage,
  });
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.equal(data.classification, 'free_text_opt_out');
  assert.equal(data.revoked, true);
  assert.equal(data.queuedForReview, true);
  assert.ok(Number.isInteger(data.reviewQueueId));
  assert.equal(data.confirmationSent, true);

  // Immediately revoked BEFORE any owner review
  const check = await checkConsentState(env, { subjectId, channel: 'sms', purpose: 'lead_followup' });
  assert.equal(check.body.allowed, false);
  const dnc = await checkInternalDnc(env, { phone, channel: 'sms' });
  assert.equal(dnc.body.blocked, true);

  // Stored message excerpt is sealed (ciphertext), never plaintext PII
  const row = db.prepare('SELECT message_excerpt_enc, status, due_at, created_at FROM opt_out_review_queue WHERE id = ?').get(data.reviewQueueId);
  assert.equal(row.status, 'pending');
  assert.ok(row.message_excerpt_enc && !row.message_excerpt_enc.includes('take me off'));
  const slaHours = (Date.parse(row.due_at) - Date.parse(row.created_at)) / 3600000;
  assert.equal(Math.round(slaHours), 24);

  // GET /opt-out/review-queue lists pending item without raw PII
  const listRes = await worker.fetch(new Request('https://leads.internal/opt-out/review-queue?status=pending'), env);
  assert.equal(listRes.status, 200);
  const listBody = await listRes.json();
  assert.equal(listBody.items.length, 1);
  assert.equal(listBody.items[0].id, data.reviewQueueId);
  assert.ok(!JSON.stringify(listBody).includes('555-333-4444'));
  assert.ok(!JSON.stringify(listBody).includes('take me off'));

  // svc-test-owner / reader CANNOT resolve review queue item -> 403
  const roRes = await worker.fetch(
    new Request(`https://leads.internal/opt-out/review-queue/${data.reviewQueueId}/resolve`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${TEST_API_SECRET}`,
        'x-owner-role': 'reader',
        'x-actor': 'svc-test-owner',
      },
      body: JSON.stringify({ decision: 'confirmed_opt_out' }),
    }),
    env,
  );
  assert.equal(roRes.status, 403);
  assert.equal((await roRes.json()).error, 'read-only-actor');

  // Authorized owner resolves item -> 200
  const okRes = await worker.fetch(
    new Request(`https://leads.internal/opt-out/review-queue/${data.reviewQueueId}/resolve`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${TEST_API_SECRET}`,
        'x-owner-role': 'owner',
        'x-actor': 'owner',
      },
      body: JSON.stringify({ decision: 'confirmed_opt_out', note: 'Clear opt-out request' }),
    }),
    env,
  );
  assert.equal(okRes.status, 200);
  const okBody = await okRes.json();
  assert.equal(okBody.status, 'confirmed_opt_out');
});

test('T11: non-opt-out inbound SMS does not revoke consent or add to DNC', async () => {
  const { env } = makeEnv();
  const phone = '+15554445555';
  const subjectId = await seedGrant(env, { contact: phone });

  const res = await postTwilio(env, {
    MessageSid: 'SM_BENIGN_1',
    From: phone,
    To: '+15559990000',
    Body: 'What time is my appointment?',
  });
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.equal(data.classification, 'not_opt_out');
  assert.equal(data.revoked, false);
  assert.equal(data.confirmationSent, false);

  const check = await checkConsentState(env, { subjectId, channel: 'sms', purpose: 'lead_followup' });
  assert.equal(check.body.allowed, true);
  const dnc = await checkInternalDnc(env, { phone, channel: 'sms' });
  assert.equal(dnc.body.blocked, false);
});

test('T11: contractor propagation fans out to every contractor that received the lead and logs acknowledgements', async () => {
  const { db, env } = makeEnv();
  const phone = '+15556667777';
  const email = 'homeowner@example.com';

  // Seed tenant + 2 contractors + 2 leads (one via bookings, one via lead_events routed meta)
  const tenant = db.prepare("SELECT id FROM tenants WHERE slug = 'hipowerinc'").get();
  const c1 = db.prepare("INSERT INTO contractors (tenant_id, name, active) VALUES (?, 'Contractor One', 1)").run(tenant.id).lastInsertRowid;
  const c2 = db.prepare("INSERT INTO contractors (tenant_id, name, active) VALUES (?, 'Contractor Two', 1)").run(tenant.id).lastInsertRowid;

  const lead1 = db.prepare(
    "INSERT INTO leads (email, name, source, consent_version, tenant_id, phone) VALUES (?, 'Lead One', 'hipowerinc', 'v2', ?, ?)",
  ).run(email, tenant.id, phone).lastInsertRowid;
  db.prepare("INSERT INTO bookings (lead_id, tenant_id, contractor_id, status) VALUES (?, ?, ?, 'open')").run(lead1, tenant.id, c1);

  const lead2 = db.prepare(
    "INSERT INTO leads (email, name, source, consent_version, tenant_id, phone) VALUES (?, 'Lead Two', 'greenput', 'v2', ?, ?)",
  ).run(email, tenant.id, phone).lastInsertRowid;
  db.prepare("INSERT INTO lead_events (lead_id, tenant_id, type, meta) VALUES (?, ?, 'routed', ?)").run(
    lead2,
    tenant.id,
    JSON.stringify({ contractorId: Number(c2) }),
  );

  // Consumer replies STOP via Twilio
  const res = await postTwilio(env, {
    MessageSid: 'SM_PROP_1',
    From: phone,
    To: '+15559990000',
    Body: 'STOP',
  });
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.equal(data.propagations.length, 2);
  const contractorIds = data.propagations.map((p) => p.contractorId).sort((a, b) => a - b);
  assert.deepEqual(contractorIds, [Number(c1), Number(c2)].sort((a, b) => a - b));

  // Linked lead email is also automatically added to internal DNC!
  const emailDnc = await checkInternalDnc(env, { email, channel: 'email' });
  assert.equal(emailDnc.body.blocked, true);

  // GET /opt-out/propagations lists both
  const listRes = await worker.fetch(new Request(`https://leads.internal/opt-out/propagations?contractorId=${c1}`), env);
  assert.equal(listRes.status, 200);
  const listData = await listRes.json();
  assert.equal(listData.propagations.length, 1);
  assert.equal(listData.propagations[0].status, 'notified');
  const propId = listData.propagations[0].id;

  // svc-test-owner cannot ack -> 403
  const roAck = await worker.fetch(
    new Request(`https://leads.internal/opt-out/propagations/${propId}/ack`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${TEST_API_SECRET}`,
        'x-actor': 'svc-test-owner',
      },
      body: JSON.stringify({ ackBy: 'svc-test-owner' }),
    }),
    env,
  );
  assert.equal(roAck.status, 403);

  // Authorized ack succeeds and is idempotent
  const ackRes = await worker.fetch(
    new Request(`https://leads.internal/opt-out/propagations/${propId}/ack`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${TEST_API_SECRET}`,
        'x-owner-role': 'owner',
      },
      body: JSON.stringify({ ackBy: 'contractor-1-portal', note: 'Removed from dialer' }),
    }),
    env,
  );
  assert.equal(ackRes.status, 200);
  const ackData = await ackRes.json();
  assert.equal(ackData.status, 'acknowledged');
  assert.equal(ackData.alreadyAcknowledged, false);
  assert.equal(ackData.ackBy, 'contractor-1-portal');

  const ackDup = await worker.fetch(
    new Request(`https://leads.internal/opt-out/propagations/${propId}/ack`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${TEST_API_SECRET}`,
      },
      body: JSON.stringify({ ackBy: 'contractor-1-portal' }),
    }),
    env,
  );
  assert.equal(ackDup.status, 200);
  assert.equal((await ackDup.json()).alreadyAcknowledged, true);

  // lead_events logged both revocation_propagated and revocation_acknowledged without PII
  const evs = db.prepare("SELECT type, meta FROM lead_events WHERE lead_id = ? AND type LIKE 'revocation_%' ORDER BY id ASC").all(lead1);
  assert.deepEqual(evs.map((e) => e.type), ['revocation_propagated', 'revocation_acknowledged']);
  assert.ok(!JSON.stringify(evs).includes('5556667777'));
  assert.ok(!JSON.stringify(evs).includes('homeowner@example.com'));
});

test('T11: manual/API revoke endpoint enforces auth + read-only guard and updates ledger, DNC, and propagations', async () => {
  const { env } = makeEnv();
  const email = 'voice-revoke@example.com';
  const subjectId = await seedGrant(env, { contact: email });

  // Unconfigured secret -> 503
  const r503 = await worker.fetch(
    new Request('https://leads.internal/opt-out/revoke', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${TEST_API_SECRET}` },
      body: JSON.stringify({ email, captureMethod: 'voice_manual' }),
    }),
    { ...env, OPT_OUT_API_SECRET: '' },
  );
  assert.equal(r503.status, 503);

  // Bad bearer token -> 401
  const r401 = await worker.fetch(
    new Request('https://leads.internal/opt-out/revoke', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: 'Bearer wrong-token' },
      body: JSON.stringify({ email, captureMethod: 'voice_manual' }),
    }),
    env,
  );
  assert.equal(r401.status, 401);

  // Read-only role -> 403
  const r403 = await worker.fetch(
    new Request('https://leads.internal/opt-out/revoke', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${TEST_API_SECRET}`,
        'x-owner-role': 'member',
      },
      body: JSON.stringify({ email, captureMethod: 'voice_manual' }),
    }),
    env,
  );
  assert.equal(r403.status, 403);

  // Valid manual voice revoke -> 201
  const r201 = await worker.fetch(
    new Request('https://leads.internal/opt-out/revoke', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${TEST_API_SECRET}`,
        'x-owner-role': 'owner',
      },
      body: JSON.stringify({
        email,
        captureMethod: 'voice_manual',
        reason: 'consumer_called_support',
        source: 'greenput',
      }),
    }),
    env,
  );
  assert.equal(r201.status, 201);
  const data = await r201.json();
  assert.equal(data.ok, true);
  assert.equal(data.subjectId, subjectId);
  assert.equal(data.ledgerEventIds.length, 3);
  assert.equal(data.dncRecorded, 1);

  // Check F7 consent ledger + HTTP GET /opt-out/dnc/check
  const check = await checkConsentState(env, { subjectId, channel: 'email', purpose: 'lead_followup' });
  assert.equal(check.body.allowed, false);

  const dncHttp = await worker.fetch(
    new Request(`https://leads.internal/opt-out/dnc/check?email=${encodeURIComponent(email)}&channel=email`),
    env,
  );
  assert.equal(dncHttp.status, 200);
  const dncBody = await dncHttp.json();
  assert.equal(dncBody.blocked, true);
  assert.equal(dncBody.matches[0].reason, 'consumer_called_support');
});

test('T11: internal DNC check also honors legacy email suppressions table', async () => {
  const { env } = makeEnv();
  const email = 'bounced@example.com';
  await suppress(env, email, 'hard_bounce', 'greenput');

  const dncRes = await worker.fetch(
    new Request('https://leads.internal/opt-out/dnc/check', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email, channel: 'email' }),
    }),
    env,
  );
  assert.equal(dncRes.status, 200);
  const body = await dncRes.json();
  assert.equal(body.blocked, true);
  assert.equal(body.matches[0].reason, 'email_suppression');
});
