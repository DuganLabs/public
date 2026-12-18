// A synthetic+ address (the end-to-end signup proof) is stored but never routed, booked or billed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import './_ts.mjs';
import { d1, acceptCurrentTerms } from './_d1.mjs';
import { isSyntheticEmail } from '../src/synthetic.js';
import { routeLead } from '../src/routing.js';
import { recordFee } from '../src/billing.js';
import { signLink } from '../src/links.js';
import { applyLink } from '../src/booking.js';

const SECRET = 'link-secret-for-tests';
const setup = () => {
  const x = d1();
  x.db.prepare("UPDATE contractors SET notify_email = 'c@example.com', notify_phone = '+15550001111', active = 1").run(); acceptCurrentTerms(x.db, 1, 1);
  x.env = { DB: x.DB, BOOKING_LINK_SECRET: SECRET };
  x.mail = [];
  x.deps = { email: async (_e, m) => { x.mail.push(m); return { success: true }; } };
  return x;
};
const seed = (x, email) => Number(x.db.prepare("INSERT INTO leads (email, name, source, host, consent_version, phone, service, zip) VALUES (?, 'Syn', 'hipowerinc', 'hipowerinc.com', 'v1', '+12025550143', 'Lighting', '92101')").run(email).lastInsertRowid);
const lead = (id, email) => ({ id, source: 'hipowerinc', host: 'hipowerinc.com', email, name: 'Syn', phone: '+12025550143', service: 'Lighting', zip: '92101', smsConsent: false });
const count = (x, table) => x.db.prepare('SELECT COUNT(*) AS n FROM ' + table).get().n;

test('isSyntheticEmail matches only the synthetic+ local part', () => {
  for (const e of ['synthetic+e2e-20261215T041213@duganlabs.com', 'Synthetic+x@example.com', ' synthetic+greenput@duganlabs.com ']) assert.equal(isSyntheticEmail(e), true, e);
  for (const e of ['synthetic@duganlabs.com', 'a+synthetic+x@duganlabs.com', 'real@example.com', '', null, undefined]) assert.equal(isSyntheticEmail(e), false, String(e));
});

test('routeLead never routes, tags, books or notifies a synthetic+ lead', async () => {
  const x = setup();
  const id = seed(x, 'synthetic+route@duganlabs.com');
  const r = await routeLead(x.env, lead(id, 'synthetic+route@duganlabs.com'), x.deps);
  assert.deepEqual([r.routed, r.reason], [false, 'synthetic']);
  assert.equal(x.mail.length, 0, 'no contractor email');
  assert.equal(x.db.prepare('SELECT tenant_id FROM leads WHERE id = ?').get(id).tenant_id, null);
  assert.equal(count(x, 'bookings'), 0);
  assert.equal(count(x, 'lead_events'), 0);
  // the same request from a real address still routes (the guard is not a blanket skip)
  const rid = seed(x, 'real@example.org');
  const real = await routeLead(x.env, lead(rid, 'real@example.org'), x.deps);
  assert.equal(real.routed, true);
  assert.equal(x.mail.length, 1);
});

test('recordFee never bills a synthetic+ lead, even if a booking was committed', async () => {
  const x = setup();
  const fee = x.db.prepare('SELECT * FROM tenants').get();
  const sid = seed(x, 'synthetic+bill@duganlabs.com');
  assert.equal(await recordFee(x.env, { id: 1, lead_id: sid }, fee), false);
  assert.equal(count(x, 'usage_ledger'), 0);
  const rid = seed(x, 'real2@example.org');
  assert.equal(await recordFee(x.env, { id: 2, lead_id: rid }, fee), true);
  assert.equal(count(x, 'usage_ledger'), 1);
});

test('a synthetic+ booking that both sides confirm commits with no ledger row', async () => {
  const x = setup();
  const id = seed(x, 'synthetic+commit@duganlabs.com');
  x.db.prepare("INSERT INTO bookings (lead_id, tenant_id, contractor_id) VALUES (?, 1, 1)").run(id);
  await applyLink(x.env, await signLink(x.env, id, 'confirm_contractor'), x.deps);
  const b = await applyLink(x.env, await signLink(x.env, id, 'confirm_homeowner'), x.deps);
  assert.equal(b.status, 'committed');
  assert.equal(count(x, 'usage_ledger'), 0, 'committed but never billed');
});

test('POST /lead with synthetic+ and pilot fields is stored but not routed', async () => {
  const worker = (await import('../src/index.js')).default;
  const x = setup();
  x.env.TURNSTILE_SECRET_KEY = 's';
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (u) => (String(u).includes('siteverify') ? new Response(JSON.stringify({ success: true })) : new Response('{}', { status: 200 }));
  const post = async (email) => {
    const pending = [];
    const res = await worker.fetch(new Request('https://leads.internal/lead', { method: 'POST', body: JSON.stringify({ email, source: 'hipowerinc', host: 'hipowerinc.com', token: 't', consentVersion: 'v1', phone: '+12025550143', service: 'Lighting', zip: '92101' }) }), x.env, { waitUntil: (p) => pending.push(p) });
    await Promise.all(pending);
    return { status: res.status, queued: pending.length };
  };
  try {
    const syn = await post('synthetic+post@duganlabs.com');
    assert.equal(syn.status, 200);
    assert.equal(syn.queued, 1, 'only the owner ping; no routing job');
    assert.equal(x.db.prepare("SELECT COUNT(*) AS n FROM leads WHERE email = 'synthetic+post@duganlabs.com'").get().n, 1, 'stored');
    assert.equal(count(x, 'lead_events'), 0);
    assert.equal(count(x, 'bookings'), 0);
    const real = await post('real3@example.org');
    assert.equal(real.queued, 2, 'a real pilot request is still routed');
  } finally { globalThis.fetch = realFetch; }
});
