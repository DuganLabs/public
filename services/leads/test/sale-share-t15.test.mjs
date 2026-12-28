// greenput T15 (brief F13): no-sale/share flag persisted on leads in dl-leads (migration 0022, additive).
// Real migrations on in-memory SQLite; siteverify stubbed. Synthetic addresses only.
import './_ts.mjs';
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { d1 } from './_d1.mjs';
import worker from '../src/index.js';
import { subjectIdFor } from '../src/consent-ledger.js';

const realFetch = globalThis.fetch;
before(() => { globalThis.fetch = async () => new Response(JSON.stringify({ success: true })); });
after(() => { globalThis.fetch = realFetch; });

const DOI = { ttlDays: 7, resendMinSeconds: 60, maxSendsPerAddress: 3 };
const setup = () => {
  const x = d1();
  x.env = { DB: x.DB, BOOKING_LINK_SECRET: 't15-secret-for-tests', TURNSTILE_SECRET_KEY: 's', IP_SALT: 'salt' };
  x.post = (body) => worker.fetch(new Request('https://leads.internal/lead', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }), x.env, { waitUntil() {} });
  x.row = (email, source) => x.db.prepare('SELECT sale_share_opt_out, sale_share_opt_out_source, status FROM leads WHERE email = ? AND source = ?').get(email, source);
  return x;
};
const pilot = (o = {}) => ({ email: 'synthetic+t15-pilot@example.com', name: 'Synthetic', source: 'hipowerinc', host: 'hipowerinc.com', consentVersion: 'v2', consentChecked: true, token: 'tok', siteKey: 'k', ip: '203.0.113.7', phone: '+15555550100', service: 'Panel upgrade', zip: '92101', ...o });
const signup = (o = {}) => ({ email: 'synthetic+t15-doi@example.com', source: 'greenput', host: 'greenput.com', consentVersion: 'v2', consentText: 'Yes, email me news.', consentChecked: true, token: 'tok', siteKey: 'k', ip: '203.0.113.8', doi: DOI, ...o });

test('migration 0022 is additive: leads gains sale_share_opt_out (default 0) and sale_share_opt_out_source', () => {
  const cols = setup().db.prepare('PRAGMA table_info(leads)').all();
  const flag = cols.find((c) => c.name === 'sale_share_opt_out');
  assert.ok(flag);
  assert.equal(Number(flag.dflt_value), 0);
  assert.ok(cols.some((c) => c.name === 'sale_share_opt_out_source'));
  for (const c of ['email', 'source', 'consent_version', 'turnstile', 'status']) assert.ok(cols.some((x) => x.name === c), c);
});

test('a lead submitted with GPC stores sale_share_opt_out = 1 (source gpc)', async () => {
  const x = setup();
  assert.equal((await x.post(pilot({ privacy: { gpc: true, cmpDecided: false, saleShareOptOut: true } }))).status, 200);
  const r = x.row(pilot().email, 'hipowerinc');
  assert.equal(r.sale_share_opt_out, 1);
  assert.equal(r.sale_share_opt_out_source, 'gpc');
});

test('a lead submitted after a CMP reject / advertising-off choice stores the flag (source cmp)', async () => {
  const x = setup();
  assert.equal((await x.post(pilot({ privacy: { gpc: false, cmpDecided: true, saleShareOptOut: true } }))).status, 200);
  const r = x.row(pilot().email, 'hipowerinc');
  assert.equal(r.sale_share_opt_out, 1);
  assert.equal(r.sale_share_opt_out_source, 'cmp');
});

test('a double opt-in signup with GPC stores the flag on its pending row', async () => {
  const x = setup();
  assert.equal((await x.post(signup({ privacy: { gpc: true, cmpDecided: false, saleShareOptOut: true } }))).status, 200);
  const r = x.row(signup().email, 'greenput');
  assert.equal(r.status, 'pending');
  assert.equal(r.sale_share_opt_out, 1);
});

test('a lead with no GPC, no CMP opt-out and no F14 opt-out stays sale_share_opt_out = 0; legacy submits without privacy work', async () => {
  const x = setup();
  assert.equal((await x.post(pilot({ privacy: { gpc: false, cmpDecided: true, saleShareOptOut: false } }))).status, 200);
  assert.equal(x.row(pilot().email, 'hipowerinc').sale_share_opt_out, 0);
  assert.equal((await x.post(pilot({ email: 'synthetic+t15-legacy@example.com' }))).status, 200);
  assert.equal(x.row('synthetic+t15-legacy@example.com', 'hipowerinc').sale_share_opt_out, 0);
});

test('an address with a F14 sale/share opt-out gets the flag on a new lead (source preferences)', async () => {
  const x = setup();
  const sid = await subjectIdFor(x.env, pilot().email);
  x.db.prepare("INSERT INTO consumer_preferences (subject_id, sale_share_opt_out, created_at, updated_at) VALUES (?, 1, 'now', 'now')").run(sid);
  assert.equal((await x.post(pilot())).status, 200);
  const r = x.row(pilot().email, 'hipowerinc');
  assert.equal(r.sale_share_opt_out, 1);
  assert.equal(r.sale_share_opt_out_source, 'preferences');
});

test('a later opted-out duplicate submit sets the flag and a later opted-in submit never clears it', async () => {
  const x = setup();
  assert.equal((await x.post(pilot())).status, 200);
  assert.equal(x.row(pilot().email, 'hipowerinc').sale_share_opt_out, 0);
  assert.equal((await x.post(pilot({ privacy: { gpc: true, cmpDecided: false, saleShareOptOut: true } }))).status, 200);
  assert.equal(x.row(pilot().email, 'hipowerinc').sale_share_opt_out, 1);
  assert.equal((await x.post(pilot({ privacy: { gpc: false, cmpDecided: true, saleShareOptOut: false } }))).status, 200);
  assert.equal(x.row(pilot().email, 'hipowerinc').sale_share_opt_out, 1);
});
