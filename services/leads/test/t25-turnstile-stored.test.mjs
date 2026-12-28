// greenput T25 (F23): the server-side Turnstile result is stored with each lead row in D1 (migration 0009, additive).
// A missing or failed token is rejected and writes no lead. Real migrations on in-memory SQLite; siteverify stubbed.
import './_ts.mjs';
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { d1 } from './_d1.mjs';
import worker from '../src/index.js';

const realFetch = globalThis.fetch;
let turnstileOk = true;
before(() => { globalThis.fetch = async () => new Response(JSON.stringify({ success: turnstileOk })); });
after(() => { globalThis.fetch = realFetch; });

const DOI = { ttlDays: 7, resendMinSeconds: 60, maxSendsPerAddress: 3 };
const setup = () => {
  const x = d1();
  x.env = { DB: x.DB, BOOKING_LINK_SECRET: 't25-secret-for-tests', TURNSTILE_SECRET_KEY: 's', IP_SALT: 'salt' };
  x.post = (body) => worker.fetch(new Request('https://leads.internal/lead', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }), x.env, { waitUntil() {} });
  x.leads = () => x.db.prepare('SELECT id, email, source, status, turnstile, turnstile_verified_at FROM leads ORDER BY id').all();
  return x;
};
const pilot = (o = {}) => ({ email: 'synthetic+t25-pilot@example.com', name: 'Synthetic', source: 'hipowerinc', host: 'private.hipowerinc.com', consentVersion: 'v1', consentChecked: true, token: 'tok', siteKey: 'k', ip: '203.0.113.7', phone: '+15555550100', service: 'Panel upgrade', zip: '92101', ...o });
const signup = (o = {}) => ({ email: 'synthetic+t25-doi@example.com', source: 'demo', host: 'demo.com', consentVersion: 'v1', consentText: 'Yes, email me news.', consentChecked: true, token: 'tok', siteKey: 'k', ip: '203.0.113.8', doi: DOI, ...o });

test('migration 0009 is additive: leads gains turnstile and turnstile_verified_at, older columns stay', () => {
  const cols = setup().db.prepare('PRAGMA table_info(leads)').all().map((c) => c.name);
  for (const c of ['turnstile', 'turnstile_verified_at', 'email', 'source', 'consent_text_hash', 'status']) assert.ok(cols.includes(c), c);
});

test('a verified pilot lead stores turnstile = pass with the verification time', async () => {
  turnstileOk = true;
  const x = setup();
  assert.equal((await x.post(pilot())).status, 200);
  const [row] = x.leads();
  assert.equal(row.turnstile, 'pass');
  assert.match(row.turnstile_verified_at, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/);
});

test('a verified double opt-in signup stores turnstile = pass on its pending row', async () => {
  turnstileOk = true;
  const x = setup();
  assert.equal((await x.post(signup())).status, 200);
  const [row] = x.leads();
  assert.equal(row.status, 'pending');
  assert.equal(row.turnstile, 'pass');
  assert.ok(row.turnstile_verified_at);
});

for (const [name, body] of [['pilot lead', pilot], ['double opt-in signup', signup]]) {
  test(`a failed Turnstile token on a ${name} is rejected with 400 and writes no lead`, async () => {
    turnstileOk = false;
    const x = setup();
    const r = await x.post(body());
    turnstileOk = true;
    assert.equal(r.status, 400);
    assert.equal((await r.json()).error, 'verify');
    assert.equal(x.leads().length, 0);
  });
  test(`a missing Turnstile token on a ${name} is rejected and writes no lead`, async () => {
    turnstileOk = true;
    const x = setup();
    const r = await x.post(body({ token: '' }));
    assert.equal(r.status, 400);
    assert.equal(x.leads().length, 0);
  });
}

test('a repeat submit does not rewrite the stored result of the original row', async () => {
  turnstileOk = true;
  const x = setup();
  await x.post(pilot());
  const [first] = x.leads();
  await x.post(pilot());
  const rows = x.leads();
  assert.equal(rows.length, 1);
  assert.deepEqual(rows[0], first);
});
