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
