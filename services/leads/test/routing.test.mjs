import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { d1, acceptCurrentTerms } from './_d1.mjs';
import { routeLead, matchRule, zipMatches, leadEmail, smsHook, SMS_NOTIFY_ENABLED } from '../src/routing.js';

const seedLead = (db, extra = {}) => Number(db.prepare(`INSERT INTO leads (email, name, source, host, consent_version) VALUES ('a@x.io', 'Ann', 'hipowerinc', 'hipowerinc.com', 'v1')`).run().lastInsertRowid) + (extra.n ?? 0);
const lead = (id, o = {}) => ({ id, source: 'hipowerinc', host: 'hipowerinc.com', email: 'a@x.io', name: 'Ann', phone: '+15551230000', service: 'Panel upgrade', zip: '92101', smsConsent: true, ...o });
const activate = (db) => { db.prepare(`UPDATE contractors SET notify_email = 'c@example.com', notify_phone = '+15550001111', active = 1`).run(); acceptCurrentTerms(db, 1, 1); };

test('migration seeds the pilot tenant and an INACTIVE contractor with no contact details', () => {
  const { db } = d1();
  assert.equal(db.prepare(`SELECT slug FROM tenants`).get().slug, 'hipowerinc');
  const c = db.prepare(`SELECT * FROM contractors`).get();
  assert.deepEqual([c.notify_email, c.notify_phone, c.active], [null, null, 0]);
  assert.equal(db.prepare(`SELECT COUNT(*) AS n FROM routing_rules`).get().n, 1);
  const sql = readFileSync(new URL('../migrations/0004_tenants_routing.sql', import.meta.url), 'utf8');
  assert.doesNotMatch(sql, /@[a-z0-9-]+\.[a-z]{2,}|\+1\d{10}/i, 'no email or phone in the migration');
});

test('zip patterns: any, exact, prefix', () => {
  assert.equal(zipMatches('*', ''), true);
  assert.equal(zipMatches('92101', '92101'), true);
  assert.equal(zipMatches('92101', '92102'), false);
  assert.equal(zipMatches('921*', '92109'), true);
  assert.equal(zipMatches('921*', '93109'), false);
  assert.equal(zipMatches('921*', ''), false);
});

test('inactive contractor: lead is tagged and events say routed-less, nothing is sent', async () => {
  const { db, DB } = d1();
  const id = seedLead(db);
  let sent = 0;
  const r = await routeLead({ DB }, lead(id), { email: async () => { sent++; return { success: true }; } });
  assert.deepEqual([r.routed, r.reason], [false, 'no-rule']);
  assert.equal(sent, 0);
  assert.equal(db.prepare(`SELECT tenant_id FROM leads WHERE id = ?`).get(id).tenant_id, 1);
  assert.deepEqual(db.prepare(`SELECT type FROM lead_events ORDER BY id`).all().map((e) => e.type), ['created', 'unrouted']);
});

test('active contractor: routed event, email with summary + private link, notified event', async () => {
  const { db, DB } = d1();
  activate(db);
  const id = seedLead(db);
  let msg;
  const r = await routeLead({ DB }, lead(id), { email: async (_env, m) => { msg = m; return { success: true, messageId: 'm1' }; } });
  assert.deepEqual([r.routed, r.notified], [true, true]);
  assert.equal(msg.to, 'c@example.com');
  assert.match(msg.subject, /Panel upgrade \(92101\)/);
  assert.match(msg.text, /Phone: \+15551230000/);
  assert.match(msg.text, /https:\/\/private\.hipowerinc\.com\/leads/);
  assert.match(msg.text, /opted in to SMS/);
  const ev = db.prepare(`SELECT type, meta FROM lead_events ORDER BY id`).all();
  assert.deepEqual(ev.map((e) => e.type), ['created', 'routed', 'notified']);
  assert.doesNotMatch(JSON.stringify(ev), /c@example\.com|\+1555/, 'events never hold contact details');
});

test('email failure is recorded, never thrown; a throwing sender is contained', async () => {
  const { db, DB } = d1();
  activate(db);
  const id = seedLead(db);
  const r = await routeLead({ DB }, lead(id), { email: async () => ({ success: false, error: 'boom' }) });
  assert.equal(r.notified, false);
  assert.equal(db.prepare(`SELECT type FROM lead_events ORDER BY id DESC`).get().type, 'notify_failed');
  const r2 = await routeLead({ DB }, lead(id), { email: async () => { throw new Error('x'); } });
  assert.equal(r2.reason, 'error');
});

test('rules: service match beats priority order only when it matches; lowest priority wins', async () => {
  const { db, DB } = d1();
  activate(db);
  const bId = Number(db.prepare(`INSERT INTO contractors (tenant_id, name, notify_email, active) VALUES (1, 'B', 'b@example.com', 1)`).run().lastInsertRowid); acceptCurrentTerms(db, bId, 1);
  db.prepare(`INSERT INTO routing_rules (tenant_id, contractor_id, service, zip_pattern, priority) VALUES (1, 2, 'Lighting', '921*', 10)`).run();
  assert.equal((await matchRule({ DB }, 1, { service: 'Lighting', zip: '92101' })).contractor_id, 2);
  assert.equal((await matchRule({ DB }, 1, { service: 'Lighting', zip: '10001' })).contractor_id, 1);
  assert.equal((await matchRule({ DB }, 1, { service: 'Panel upgrade', zip: '92101' })).contractor_id, 1);
});

test('unknown source/host: no tenant, no events', async () => {
  const { db, DB } = d1();
  const id = seedLead(db);
  const r = await routeLead({ DB }, lead(id, { source: 'other', host: 'other.com' }));
  assert.equal(r.reason, 'no-tenant');
  assert.equal(db.prepare(`SELECT COUNT(*) AS n FROM lead_events`).get().n, 0);
});

test('tenant resolves from host when the source differs (www. and private. stripped)', async () => {
  const { db, DB } = d1();
  activate(db);
  const id = seedLead(db);
  const r = await routeLead({ DB }, lead(id, { source: 'other', host: 'www.hipowerinc.com' }), { email: async () => ({ success: true }) });
  assert.equal(r.routed, true);
});

test('sms hook is skipped while notification is email-only (Twilio not approved), even with Twilio vars set', async () => {
  const c = { notify_phone: '+15550001111' };
  assert.equal(SMS_NOTIFY_ENABLED, false);
  assert.deepEqual(await smsHook({}, c, lead(1), async () => { throw new Error('no call'); }), { skipped: true });
  const env = { TWILIO_FROM_NUMBER: '+15559990000', TWILIO_ACCOUNT_SID: 'AC', TWILIO_AUTH_TOKEN: 't' };
  assert.deepEqual(await smsHook(env, c, lead(1), async () => { throw new Error('no sms'); }), { skipped: true });
});

test('email html escapes lead text', () => {
  const m = leadEmail({ name: 'T', domain: null }, { name: '<script>x</script>', email: 'a@x.io' });
  assert.doesNotMatch(m.html, /<script>/);
});

test('addLead end to end: validates, stores consent + sms fields, routes via waitUntil', async () => {
  const { db, DB } = d1();
  activate(db);
  const mod = await import('../src/index.js');
  const waits = [];
  const env = { DB, TURNSTILE_SECRETS: JSON.stringify({ k: 's' }), IP_SALT: 'salt' };
  const realFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify({ success: true }));
  try {
    const post = (body) => mod.default.fetch(new Request('https://leads.internal/lead', { method: 'POST', body: JSON.stringify({ source: 'hipowerinc', host: 'hipowerinc.com', siteKey: 'k', token: 't', ip: '9.9.9.9', ua: 'ua', consentVersion: 'v1', ...body }) }), env, { waitUntil: (p) => waits.push(p) });
    assert.equal((await post({ email: 'n@x.io', phone: '5551230000' })).status, 400, 'phone must be E.164');
    assert.equal((await post({ email: 'n@x.io', zip: '9210' })).status, 400);
    const ok = await post({ email: 'n@x.io', name: 'Nia', phone: '+12025550143', service: 'Lighting', zip: '92101', smsConsent: true, smsConsentVersion: 'sms-v1' });
    assert.equal(ok.status, 200);
    await Promise.all(waits);
    const row = db.prepare(`SELECT * FROM leads WHERE email = 'n@x.io'`).get();
    assert.equal(row.phone, '+12025550143'); assert.equal(row.service, 'Lighting'); assert.equal(row.zip, '92101');
    assert.equal(row.sms_consent, 1); assert.equal(row.sms_consent_version, 'sms-v1'); assert.ok(row.consent_at); assert.ok(row.sms_consent_at);
    assert.equal(row.tenant_id, 1); assert.equal(row.user_agent, 'ua'); assert.notEqual(row.ip_hash, '9.9.9.9');
    assert.ok(db.prepare(`SELECT 1 FROM lead_events WHERE lead_id = ? AND type = 'routed'`).get(row.id));
    const noSms = await post({ email: 'm@x.io', phone: '+12025550143', smsConsent: true });
    assert.equal(noSms.status, 200);
    assert.equal(db.prepare(`SELECT sms_consent FROM leads WHERE email = 'm@x.io'`).get().sms_consent, 0, 'no consent version -> no SMS opt-in recorded');
  } finally { globalThis.fetch = realFetch; }
});

// T26 (greenput F24): email-only notification to the pilot operator, and retries never send a duplicate email.
const events = (db) => db.prepare('SELECT type FROM lead_events ORDER BY id').all().map((e) => e.type);

test('retry after a successful email sends no duplicate email and records no second routed event', async () => {
  const { db, DB } = d1();
  activate(db);
  const id = seedLead(db);
  let sent = 0;
  const ok = async () => { sent++; return { success: true }; };
  await routeLead({ DB }, lead(id), { email: ok });
  const r = await routeLead({ DB }, lead(id), { email: ok });
  const r2 = await routeLead({ DB }, lead(id), { email: ok });
  assert.equal(sent, 1);
  assert.equal(r.reason, 'already-routed');
  assert.equal(r2.notified, true);
  assert.deepEqual(events(db), ['created', 'routed', 'notified']);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM bookings').get().n, 1);
});

test('retry after a failed email sends exactly one more email; once it succeeds, later retries send nothing', async () => {
  const { db, DB } = d1();
  activate(db);
  const id = seedLead(db);
  let sent = 0;
  await routeLead({ DB }, lead(id), { email: async () => { sent++; return { success: false, error: 'boom' }; } });
  const r = await routeLead({ DB }, lead(id), { email: async () => { sent++; return { success: true }; } });
  assert.equal(r.notified, true);
  await routeLead({ DB }, lead(id), { email: async () => { sent++; return { success: true }; } });
  assert.equal(sent, 2);
  assert.deepEqual(events(db), ['created', 'routed', 'notify_failed', 'notified']);
});

test('retry of an unrouted lead (no match) stays unrouted and sends nothing', async () => {
  const { db, DB } = d1();
  const id = seedLead(db);
  let sent = 0;
  const dep = { email: async () => { sent++; return { success: true }; } };
  await routeLead({ DB }, lead(id), dep);
  const r = await routeLead({ DB }, lead(id), dep);
  assert.equal(r.reason, 'already-routed');
  assert.equal(sent, 0);
  assert.deepEqual(events(db), ['created', 'unrouted']);
});

test('routed lead: the email goes to the pilot operator and no SMS is attempted, even with Twilio vars set', async () => {
  const { db, DB } = d1();
  activate(db);
  const id = seedLead(db);
  let emails = 0;
  const env = { DB, TWILIO_FROM_NUMBER: '+15559990000', TWILIO_ACCOUNT_SID: 'AC', TWILIO_AUTH_TOKEN: 't' };
  const r = await routeLead(env, lead(id), { email: async () => { emails++; return { success: true }; }, });
  assert.deepEqual([r.routed, r.notified, emails], [true, true, 1]);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM lead_events WHERE meta LIKE '%sms%'").get().n, 0);
});
