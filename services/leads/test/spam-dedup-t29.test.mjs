// T29 (F27): automated spam flags at intake (failed Turnstile, honeypot and other spam signals) and automated dedup.
// Spam and duplicates are never routed twice and never billed.
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import './_ts.mjs';
import { d1, acceptCurrentTerms } from './_d1.mjs';
import worker from '../src/index.js';
import { routeLead } from '../src/routing.js';
import { detectSpamSignals } from '../src/spam.js';

let turnstileOk = true;
const realFetch = globalThis.fetch;
beforeEach(() => { turnstileOk = true; globalThis.fetch = async () => new Response(JSON.stringify({ success: turnstileOk })); });
afterEach(() => { globalThis.fetch = realFetch; });

function setup() {
  const x = d1();
  x.db.prepare("UPDATE contractors SET notify_email = 'c@example.com', notify_phone = '+15550001111', active = 1").run(); acceptCurrentTerms(x.db, 1, 1);
  x.env = { DB: x.DB, BOOKING_LINK_SECRET: 'spam-dedup-secret-for-tests', TURNSTILE_SECRET_KEY: 's' };
  x.post = async (body) => {
    const pending = [];
    const res = await worker.fetch(new Request('https://leads.internal/lead', { method: 'POST', body: JSON.stringify({ source: 'hipowerinc', host: 'hipowerinc.com', token: 't', consentVersion: 'v1', consentChecked: true, consentText: 'Yes, email me news.', ...body }) }), x.env, { waitUntil: (p) => pending.push(p) });
    await Promise.all(pending);
    return { status: res.status, body: await res.json() };
  };
  x.lead = (email) => x.db.prepare('SELECT * FROM leads WHERE email = ?').get(email);
  x.count = (sql, ...a) => x.db.prepare(sql).get(...a).n;
  return x;
}
const pilot = (o = {}) => ({ name: 'Ann', phone: '+12025550143', service: 'Lighting', zip: '92101', ...o });
const noRouting = (x, id) => {
  assert.equal(x.count('SELECT COUNT(*) AS n FROM bookings WHERE lead_id = ?', id), 0, 'no booking');
  assert.equal(x.count('SELECT COUNT(*) AS n FROM usage_ledger WHERE lead_id = ?', id), 0, 'no fee');
  assert.equal(x.count("SELECT COUNT(*) AS n FROM lead_events WHERE lead_id = ? AND type IN ('routed', 'notified')", id), 0, 'not routed');
};

test('detectSpamSignals: failed Turnstile, honeypot, disposable email and link spam; a normal submit is clean', () => {
  assert.deepEqual(detectSpamSignals(pilot({ email: 'a@example.com' }), { turnstile: 'pass' }), { spam: false, reasons: [] });
  assert.deepEqual(detectSpamSignals({}, { turnstile: 'fail' }), { spam: true, reasons: ['turnstile_failed'] });
  assert.deepEqual(detectSpamSignals({ honeypot: 'x' }, { turnstile: 'pass' }).reasons, ['honeypot']);
  assert.deepEqual(detectSpamSignals({ website: 'http://spam' }, { turnstile: 'pass' }).reasons, ['honeypot']);
  assert.deepEqual(detectSpamSignals({ honeypot: '  ' }, { turnstile: 'pass' }).reasons, []);
  assert.deepEqual(detectSpamSignals({ email: 'bot@mailinator.com' }, { turnstile: 'pass' }).reasons, ['disposable_email']);
  assert.deepEqual(detectSpamSignals({ interest: 'http://a.co http://b.co www.c.co' }, { turnstile: 'pass' }).reasons, ['link_spam']);
});

test('a failed Turnstile is flagged as spam: 400 verify, no lead row, consent submit recorded as fail, never routed or billed', async () => {
  const x = setup();
  turnstileOk = false;
  const r = await x.post(pilot({ email: 'bot@example.com' }));
  assert.deepEqual([r.status, r.body], [400, { error: 'verify' }]);
  assert.equal(x.lead('bot@example.com'), undefined, 'no lead row');
  const ev = x.db.prepare("SELECT event, turnstile, lead_id FROM consent_events WHERE event = 'submit'").all().map((e) => ({ ...e }));
  assert.deepEqual(ev, [{ event: 'submit', turnstile: 'fail', lead_id: null }]);
  assert.equal(x.count('SELECT COUNT(*) AS n FROM bookings'), 0);
  assert.equal(x.count('SELECT COUNT(*) AS n FROM usage_ledger'), 0);
  assert.equal(x.count('SELECT COUNT(*) AS n FROM lead_events'), 0);
});

test('a missing Turnstile token is flagged as spam the same way', async () => {
  const x = setup();
  const r = await x.post(pilot({ email: 'notoken@example.com', token: '' }));
  assert.deepEqual([r.status, r.body], [400, { error: 'verify' }]);
  assert.equal(x.lead('notoken@example.com'), undefined);
  assert.equal(x.count('SELECT COUNT(*) AS n FROM lead_events'), 0);
});

for (const [label, extra] of [['honeypot', { honeypot: 'filled by bot' }], ['website honeypot', { website: 'http://spam.example' }], ['disposable email', { email: 'bot@mailinator.com' }], ['link spam', { interest: 'buy http://a.co http://b.co http://c.co' }]]) {
  test('spam signal (' + label + ') is stored as status spam, answered ok, never routed or billed', async () => {
    const x = setup();
    const email = extra.email ?? 'spam-' + label.replace(/\W+/g, '-') + '@example.com';
    const ok = await x.post(pilot({ email: 'real@example.com' }));
    assert.equal(ok.status, 200);
    const r = await x.post(pilot({ email, ...extra }));
    assert.deepEqual([r.status, r.body], [200, { ok: true }], 'same response contract as a genuine submit');
    const row = x.lead(email);
    assert.equal(row.status, 'spam');
    noRouting(x, row.id);
    const real = x.lead('real@example.com');
    assert.equal(x.count('SELECT COUNT(*) AS n FROM bookings WHERE lead_id = ?', real.id), 1, 'control: a genuine pilot lead is booked');
    const list = await worker.fetch(new Request('https://leads.internal/leads?format=json'), x.env);
    assert.doesNotMatch(await list.text(), new RegExp(email.replace('.', '\\.')), 'spam is not listed as a lead');
  });
}

test('routeLead refuses a lead flagged spam at intake', async () => {
  const x = setup();
  await x.post(pilot({ email: 'sp@example.com', honeypot: 'x' }));
  const row = x.lead('sp@example.com');
  let sent = 0;
  const r = await routeLead(x.env, { id: row.id, source: 'hipowerinc', host: 'hipowerinc.com', email: row.email, phone: row.phone, service: row.service, zip: row.zip }, { email: async () => { sent++; return { success: true }; } });
  assert.deepEqual([r.routed, r.reason, sent], [false, 'spam', 0]);
  noRouting(x, row.id);
});

test('a genuine submit after an earlier spam flag for the same address is stored and routed', async () => {
  const x = setup();
  await x.post(pilot({ email: 'victim@example.com', honeypot: 'x' }));
  const spamRow = x.lead('victim@example.com');
  assert.equal(spamRow.status, 'spam');
  const r = await x.post(pilot({ email: 'victim@example.com' }));
  assert.equal(r.status, 200);
  const row = x.lead('victim@example.com');
  assert.equal(row.status, 'confirmed');
  assert.equal(x.count('SELECT COUNT(*) AS n FROM leads WHERE email = ?', 'victim@example.com'), 1);
  assert.equal(x.count('SELECT COUNT(*) AS n FROM bookings WHERE lead_id = ?', row.id), 1);
});

test('a spam submit never downgrades an existing genuine lead', async () => {
  const x = setup();
  await x.post(pilot({ email: 'keep@example.com' }));
  await x.post(pilot({ email: 'keep@example.com', honeypot: 'x' }));
  assert.equal(x.lead('keep@example.com').status, 'confirmed');
});

test('dedup: same phone inside the window is flagged duplicate_of, not routed twice, not billed', async () => {
  const x = setup();
  await x.post(pilot({ email: 'one@example.com', phone: '+12025550188' }));
  await x.post(pilot({ email: 'two@example.com', phone: '+12025550188' }));
  const a = x.lead('one@example.com'), d = x.lead('two@example.com');
  assert.equal(d.duplicate_of, a.id);
  assert.equal(x.count('SELECT COUNT(*) AS n FROM bookings WHERE lead_id = ?', a.id), 1);
  noRouting(x, d.id);
  assert.equal(x.count("SELECT COUNT(*) AS n FROM lead_events WHERE lead_id = ? AND type = 'duplicate'", d.id), 1);
});

test('dedup: same email (other site, same tenant host) inside the window with a different phone is flagged duplicate_of and not routed twice', async () => {
  const x = setup();
  await x.post(pilot({ email: 'same@example.com', phone: '+12025550101' }));
  await x.post(pilot({ email: 'same@example.com', phone: '+12025550102', source: 'hipowerinc-b' }));
  const rows = x.db.prepare("SELECT id, tenant_id, duplicate_of FROM leads WHERE email = 'same@example.com' ORDER BY id").all().map((r) => ({ ...r }));
  assert.equal(rows.length, 2);
  assert.equal(rows[1].tenant_id, rows[0].tenant_id);
  assert.equal(rows[1].duplicate_of, rows[0].id);
  assert.equal(x.count('SELECT COUNT(*) AS n FROM bookings WHERE lead_id = ?', rows[0].id), 1);
  noRouting(x, rows[1].id);
});

test('dedup: the same email and site again is a silent duplicate: no second row, not routed twice, not billed', async () => {
  const x = setup();
  await x.post(pilot({ email: 'again@example.com' }));
  const r = await x.post(pilot({ email: 'again@example.com', phone: '+12025550199' }));
  assert.deepEqual([r.status, r.body], [200, { ok: true }]);
  assert.equal(x.count("SELECT COUNT(*) AS n FROM leads WHERE email = 'again@example.com'"), 1);
  const a = x.lead('again@example.com');
  assert.equal(x.count('SELECT COUNT(*) AS n FROM bookings WHERE lead_id = ?', a.id), 1);
  assert.equal(x.count('SELECT COUNT(*) AS n FROM usage_ledger'), 0);
});

test('dedup: outside the window the same phone routes normally', async () => {
  const x = setup();
  await x.post(pilot({ email: 'old@example.com', phone: '+12025550177' }));
  x.db.prepare("UPDATE leads SET created_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-40 days') WHERE email = 'old@example.com'").run();
  await x.post(pilot({ email: 'new@example.com', phone: '+12025550177' }));
  const n = x.lead('new@example.com');
  assert.equal(n.duplicate_of, null);
  assert.equal(x.count('SELECT COUNT(*) AS n FROM bookings WHERE lead_id = ?', n.id), 1);
});

test('an earlier spam flag with the same phone is not treated as the original of a duplicate', async () => {
  const x = setup();
  await x.post(pilot({ email: 'spamphone@example.com', phone: '+12025550166', honeypot: 'x' }));
  x.db.prepare("UPDATE leads SET tenant_id = (SELECT id FROM tenants WHERE slug = 'hipowerinc') WHERE email = 'spamphone@example.com'").run();
  await x.post(pilot({ email: 'goodphone@example.com', phone: '+12025550166' }));
  const g = x.lead('goodphone@example.com');
  assert.equal(g.duplicate_of, null);
  assert.equal(x.count('SELECT COUNT(*) AS n FROM bookings WHERE lead_id = ?', g.id), 1);
});

const DOI = { ttlDays: 7, resendMinSeconds: 60, maxSendsPerAddress: 3 };

test('DOI signup with a spam signal is stored as spam, gets no confirmation token, and is never a lead', async () => {
  const x = setup();
  const r = await x.post({ email: 'doispam@example.com', source: 'demo', host: 'demo.com', doi: DOI, honeypot: 'x' });
  assert.deepEqual([r.status, r.body], [200, { ok: true }]);
  assert.equal(x.lead('doispam@example.com').status, 'spam');
  assert.equal(x.lead('doispam@example.com').doi_nonce, null);
});

test('a genuine DOI signup after an earlier spam flag for the same address starts the opt-in again', async () => {
  const x = setup();
  await x.post({ email: 'doispam@example.com', source: 'demo', host: 'demo.com', doi: DOI, honeypot: 'x' });
  const r = await x.post({ email: 'doispam@example.com', source: 'demo', host: 'demo.com', doi: DOI });
  assert.equal(r.status, 200);
  assert.ok(r.body.doi?.token, 'confirmation token issued');
  assert.equal(x.lead('doispam@example.com').status, 'pending');
});
