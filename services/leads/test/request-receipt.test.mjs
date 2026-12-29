import './_ts.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { d1, acceptCurrentTerms } from './_d1.mjs';
import worker from '../src/index.js';
import { hashEmail } from '../src/ledger.js';
import { addInternalDnc } from '../src/opt-out.js';
import { subjectIdFor, recordF21Event } from '../src/consent-ledger.js';
import { renderedConsent, CONSENT_VERSION } from '../../../libs/greenput/src/consent.js';
import { contentToSiteManifest, memoryTenantConfigStore } from '../../../libs/greenput/src/tenant-config.js';
import { createTenantSiteWorker } from '../../tenant-site/src/index.js';
import site from '../../tenant-site/tenants/hipowerinc/content.json' with { type: 'json' };

const host = 'private.hipowerinc.com';
const pilot = {
  email: 'request@example.com', source: site.source, host, page: 'https://' + host + '/lead-form',
  name: 'Fixture only', phone: '+12025550144', service: site.leadForm.services[0], zip: '90001',
  token: 'fixture', consentChecked: true, consentVersion: CONSENT_VERSION, consentText: renderedConsent(site, 'lead'),
};

function fixture(t, proof = {}) {
  const { db, DB } = d1();
  t.after(() => db.close());
  const sent = [];
  const env = {
    DB, TURNSTILE_SECRET_KEY: 'fixture', BOOKING_LINK_SECRET: 'fixture',
    HIPOWER_RECEIPTS_ENABLED: 'true', EMAIL_FROM: 'sender@example.com',
    EMAIL: { send: async msg => { sent.push(msg); return { messageId: 'stub' }; } },
  };
  const unexpected = [];
  t.mock.method(globalThis, 'fetch', async url => {
    if (url !== 'https://challenges.cloudflare.com/turnstile/v0/siteverify') {
      unexpected.push('blocked');
      throw new Error('unexpected external call');
    }
    return Response.json({ success: true, hostname: host, action: 'lead', ...proof });
  });
  t.after(() => assert.deepEqual(unexpected, []));
  const post = async (overrides = {}) => {
    const pending = [];
    const response = await worker.fetch(new Request('https://leads.internal/lead', {
      method: 'POST', body: JSON.stringify({ ...pilot, ...overrides }),
    }), env, { waitUntil: p => pending.push(p) });
    await Promise.all(pending);
    return response;
  };
  const events = () => db.prepare('SELECT type FROM lead_events ORDER BY id').all().map(r => r.type);
  return { db, env, sent, post, events };
}

test('a fresh private request receives a neutral receipt even when no operator is available', async t => {
  const { sent, db, post, events } = fixture(t);
  assert.deepEqual(await (await post()).json(), { ok: true });
  assert.deepEqual(events(), ['created', 'unrouted', 'receipt_claimed', 'receipt_accepted']);
  assert.equal(sent.length, 1);
  const { to, subject, text, html } = sent[0];
  assert.equal(to, pilot.email);
  assert.match(subject, /HiPowerInc request received/);
  assert.match(text, /No appointment has been booked/);
  assert.ok(html.includes(text.split('\n')[0]));
  for (const v of [pilot.email, pilot.name, pilot.phone, pilot.service, pilot.zip]) assert.ok(!(subject + html).includes(v));
  const original = db.prepare("SELECT id FROM consent_events WHERE event = 'submit'").get();
  const audit = db.prepare("SELECT meta FROM lead_events WHERE type LIKE 'receipt_%'").all();
  for (const row of audit) assert.deepEqual(JSON.parse(row.meta), { submitId: original.id, channel: 'email' });
  await post();
  await post({ email: 'second@example.com' }); // Same phone, distinct primary key.
  assert.ok(events().includes('duplicate'));
  assert.equal(sent.length, 1);
});

test('the receipt carries a working unsubscribe link for exactly this request on the public apex', async t => {
  const { post, sent, db, env } = fixture(t);
  await post();
  await post({ email: 'other@example.com', phone: '+12025550147' });
  const link = sent[0].text.match(/https:\/\/hipowerinc\.com\/unsubscribe\/[\w.-]+/)[0];
  assert.ok(sent[0].html.includes('href="' + link + '">Unsubscribe</a>'));
  const store = memoryTenantConfigStore();
  store.publishVersion(1, contentToSiteManifest(site, site.source), { slug: site.source });
  store.registerHostname({ hostname: site.domain, tenantId: 1, role: 'public_apex', customDomainActive: true });
  const tenant = createTenantSiteWorker({ store });
  const LEADS = { fetch: (url, init) => worker.fetch(new Request(url, init), env) };
  const statuses = () => db.prepare('SELECT status FROM leads ORDER BY id').all().map(r => r.status);
  assert.equal((await tenant.fetch(new Request(link), { LEADS })).status, 200);
  assert.deepEqual(statuses(), ['confirmed', 'confirmed']);
  assert.equal((await tenant.fetch(new Request(link, { method: 'POST' }), { LEADS })).status, 200);
  assert.deepEqual(statuses(), ['unsubscribed', 'confirmed']);
  assert.equal(sent.length, 2);
});

test('without a signing key no receipt can leave the Worker', async t => {
  const { env, post, events, sent } = fixture(t);
  delete env.BOOKING_LINK_SECRET;
  await post();
  assert.deepEqual(sent, []);
  assert.deepEqual(events(), ['created', 'unrouted', 'receipt_claimed', 'receipt_failed']);
});

test('concurrent identical submissions notify the operator and acknowledge the submitter once each', async t => {
  const { db, post, events, sent } = fixture(t);
  db.exec("UPDATE contractors SET active = 1, notify_email = 'operator@example.com'");
  acceptCurrentTerms(db);
  await Promise.all([post(), post(), post()]);
  assert.deepEqual(sent.map(m => m.to), ['operator@example.com', pilot.email]);
  assert.deepEqual(events(), ['created', 'routed', 'notified', 'receipt_claimed', 'receipt_accepted']);
  assert.equal(db.prepare('SELECT count(*) AS n FROM bookings').get().n, 1);
});

test('disabled by default, private consent, source, complete pilot and non-synthetic human input are required', async t => {
  const { post, env, sent, events } = fixture(t);
  delete env.HIPOWER_RECEIPTS_ENABLED;
  await post();
  env.HIPOWER_RECEIPTS_ENABLED = 'true';
  await post(); // Enabling must not send on replay.
  const invalid = [
    { host: site.domain }, { source: 'boxsized' }, { page: 'https://' + host + '/' },
    { consentChecked: false }, { consentVersion: 'other' }, { consentText: renderedConsent(site, 'signup') },
    { service: null }, { phone: null }, { zip: null }, { name: '' }, { email: 'synthetic+request@example.com' },
    { honeypot: 'filled' }, { email: 'invalid' }, { doi: {} },
  ];
  for (const [i, fields] of invalid.entries()) {
    await post({ email: 'case' + i + '@example.com', phone: '+120255501' + String(i).padStart(2, '0'), ...fields });
  }
  assert.deepEqual(sent, []);
  assert.equal(events().some(e => e.startsWith('receipt_')), false);
});

for (const proof of [{ success: false }, { hostname: site.domain }, { action: 'signup' }]) {
  test('no acknowledgement for a failed or unrelated challenge ' + JSON.stringify(proof), async t => {
    const { post, sent } = fixture(t, proof);
    assert.equal((await post()).status, proof.success === false ? 400 : 200);
    assert.deepEqual(sent, []);
  });
}

test('global suppression, local do-not-contact and withdrawn email consent each veto receipts', async t => {
  const { db, env, sent, post, events } = fixture(t);
  db.prepare("INSERT INTO suppressions(email_hash, reason, created_at) VALUES (?, 'complaint', datetime('now'))")
    .run(await hashEmail(env, pilot.email));
  await post();
  const email = 'blocked@example.com';
  await addInternalDnc(env, { email, subjectId: await subjectIdFor(env, email), channels: ['email'] });
  await post({ email, phone: '+12025550145' });
  await recordF21Event(env, { email: 'withdrawn@example.com', eventType: 'unsubscribe', sellerId: site.source });
  await post({ email: 'withdrawn@example.com', phone: '+12025550146' });
  assert.equal(events().filter(e => e === 'receipt_suppressed').length, 3);
  assert.deepEqual(sent, []);
});

test('lost provider response is auditable and never retried or logged verbatim', async t => {
  const { env, post, events, db } = fixture(t);
  const log = t.mock.method(console, 'error', () => undefined);
  let attempts = 0;
  env.EMAIL.send = async () => { attempts++; throw new Error('sensitive fixture'); };
  assert.equal((await post()).status, 200);
  await post();
  assert.equal(attempts, 1);
  assert.deepEqual(events(), ['created', 'unrouted', 'receipt_claimed', 'receipt_unknown']);
  assert.doesNotMatch(JSON.stringify(log.mock.calls.map(c => c.arguments)), /sensitive fixture/);
  assert.doesNotMatch(JSON.stringify(db.prepare('SELECT meta FROM lead_events').all()), /sensitive fixture|@/);
});

test('a waitlist signup and a conflicting private request never receive a pilot acknowledgement', async t => {
  const { post, sent, events, db } = fixture(t);
  const signup = await post({
    host: site.domain, page: 'https://' + site.domain + '/', name: null, phone: null, service: null, zip: null,
    consentText: renderedConsent(site, 'signup'), doi: {},
  });
  assert.ok((await signup.json()).doi?.token);
  await post();
  assert.equal(db.prepare('SELECT status FROM leads').get().status, 'pending');
  assert.deepEqual(sent, []);
  assert.deepEqual(events(), []);
});

test('missing email binding or an unavailable suppression check fails closed without disturbing intake', async t => {
  const { post, sent, events, env } = fixture(t);
  const binding = env.EMAIL;
  delete env.EMAIL;
  assert.equal((await post()).status, 200);
  env.EMAIL = binding;
  const prepare = env.DB.prepare;
  env.DB.prepare = sql => {
    if (sql.includes('FROM suppressions')) throw new Error('fixture lookup unavailable');
    return prepare(sql);
  };
  assert.equal((await post({ email: 'other@example.com', phone: '+12025550147' })).status, 200);
  assert.equal(events().filter(e => e === 'receipt_failed').length, 2);
  assert.deepEqual(sent, []);
});

// Queue messages carry only a single-use reference. No recipient data comes
// from the queue, and the existing suppression and receipt checks still apply.
async function authorized(t) {
  const f = fixture(t);
  const { env, post, db } = f;
  delete env.HIPOWER_RECEIPTS_ENABLED;
  await post({ smsConsent: true, smsConsentVersion: 'sms-v1' });
  env.HIPOWER_RECEIPTS_ENABLED = 'true';
  const body = { kind: 'hipower.request-receipt.v1', ticket: 'a'.repeat(64) };
  const approve = () => db.prepare(`INSERT INTO lead_events (lead_id,tenant_id,type,meta)
    SELECT l.id,l.tenant_id,'private_email_authorized',json_object('submitId',e.id,'channel','email','ticket',?)
    FROM leads l JOIN consent_events e ON e.lead_id = l.id AND e.event='submit'`).run(body.ticket);
  const run = async (payload = body, queue = 'dl-mail-events') => {
    let ack = 0;
    await worker.queue({ queue, messages: [{ body: payload, ack: () => ack++, retry: () => assert.fail() }] }, env);
    assert.equal(ack, 1);
  };
  return { ...f, approve, run, body };
}

test('a scoped prior request gets one email, even after concurrent queue and form replays', async t => {
  const { sent, approve, run, events, post } = await authorized(t);
  approve();
  await Promise.all([run(), run()]);
  await post();
  await run();
  assert.deepEqual(events(), ['created', 'unrouted', 'private_email_authorized', 'receipt_claimed', 'receipt_accepted']);
  assert.deepEqual(sent.map(m => m.to), [pilot.email]);
});

test('queue cannot choose recipient, override the sender, or send without a fresh matching approval', async t => {
  const { db, env, sent, approve, run, body } = await authorized(t);
  await run();
  approve();
  await run({ ...body, email: 'other@example.com' });
  await run({ ...body, ticket: 'b'.repeat(64) });
  await run(body, 'wrong-queue');
  env.HIPOWER_RECEIPTS_ENABLED = 'false';
  await run();
  env.HIPOWER_RECEIPTS_ENABLED = 'true';
  db.exec("UPDATE lead_events SET at=datetime('now','-11 minutes') WHERE type='private_email_authorized'");
  await run();
  approve();
  approve();
  await run();
  assert.deepEqual(sent, []);
});

for (const reason of ['withdrawal','contact change','duplicate','booking','suppression']) {
  test('approved receipt still checks ' + reason, async t => {
    const { db, env, sent, approve, run } = await authorized(t);
    approve();
    if (reason === 'withdrawal') db.exec("UPDATE leads SET status='unsubscribed'");
    if (reason === 'contact change') db.exec("UPDATE leads SET email='changed@example.com'");
    if (reason === 'duplicate') db.exec("INSERT INTO lead_events (lead_id,tenant_id,type) SELECT id,tenant_id,'duplicate' FROM leads");
    if (reason === 'booking') db.exec("INSERT INTO bookings (lead_id,tenant_id,contractor_id) SELECT id,tenant_id,1 FROM leads");
    if (reason === 'suppression') await addInternalDnc(env, { email: pilot.email, channels: ['email'] });
    await run();
    assert.deepEqual(sent, []);
  });
}

test('email remains independent if a new opt-in has no verified SMS sender', async t => {
  const { sent, events, post } = fixture(t);
  await post({ smsConsent: true, smsConsentVersion: 'sms-v1' });
  assert.ok(events().includes('sms_receipt_unavailable'));
  assert.equal(events().includes('sms_receipt_accepted'), false);
  assert.equal(sent.length, 1);
});

test('only an explicit current text opt-in produces one separate SMS request', async t => {
  const { env, sent, post, events } = fixture(t);
  const expected = 'AC' + '1'.repeat(32);
  const service = 'MG' + '2'.repeat(32);
  env.TWILIO_ACCOUNT_SID = expected;
  env.TWILIO_AUTH_TOKEN = 'a'.repeat(32);
  env.HIPOWER_SMS_SENDER = JSON.stringify({
    accountSid: expected, messagingServiceSid: service, source: site.source, purpose: 'request_receipt',
    registration: 'a2p-10dlc', verified: true, optOutReady: true, verifiedAt: new Date().toISOString(),
  });
  const texts = [];
  const challenge = globalThis.fetch;
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    if (url !== 'https://api.twilio.com/2010-04-01/Accounts/' + expected + '/Messages.json') return challenge(url, options);
    texts.push(options.body.get('To'));
    return Response.json({ account_sid: expected, messaging_service_sid: service, to: pilot.phone,
      sid: 'SM' + '3'.repeat(32), status: 'queued' }, { status: 201 });
  });
  const grant = { smsConsent: true, smsConsentVersion: 'sms-v1' };
  await post(grant);
  await post(grant);
  await post({ email: 'no@example.com', phone: '+12025550145', smsConsent: false });
  await post({ email: 'old@example.com', phone: '+12025550146', ...grant, smsConsentVersion: 'old' });
  assert.deepEqual(texts, [pilot.phone]);
  assert.equal(sent.length, 3);
  assert.equal(events().filter(e => e === 'sms_receipt_accepted').length, 1);
});
