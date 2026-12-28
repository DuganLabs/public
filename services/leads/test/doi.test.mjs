// Double opt-in in dl-leads (T21 / greenput F19): pending is not a lead, tokens are signed, single-use and expiring,
// resends are rate limited, suppression is never bypassed, the ledger records every step, pilot routing is untouched.
import './_ts.mjs';
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { d1 } from './_d1.mjs';
import worker from '../src/index.js';
import { signDoi, verifyDoi, signLink, verifyLink } from '../src/links.js';

const realFetch = globalThis.fetch;
before(() => { globalThis.fetch = async () => new Response(JSON.stringify({ success: true })); });
after(() => { globalThis.fetch = realFetch; });

const DOI = { ttlDays: 7, resendMinSeconds: 60, maxSendsPerAddress: 3 };
const setup = (extra = {}) => {
  const x = d1();
  x.env = { DB: x.DB, BOOKING_LINK_SECRET: 'doi-secret-for-tests', TURNSTILE_SECRET_KEY: 's', ...extra };
  x.post = (path, body) => worker.fetch(new Request('https://leads.internal' + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }), x.env, { waitUntil() {} });
  x.list = async () => (await worker.fetch(new Request('https://leads.internal/leads?source=demo&format=json'), x.env, { waitUntil() {} })).json();
  x.row = (email = 'a@example.com') => x.db.prepare('SELECT * FROM leads WHERE email = ?').get(email);
  x.events = (id) => x.db.prepare('SELECT event FROM consent_events WHERE lead_id = ? ORDER BY id').all(id).map((e) => e.event);
  x.signup = (o = {}) => x.post('/lead', { email: 'a@example.com', source: 'demo', host: 'demo.com', consentVersion: 'v1', consentChecked: true, consentText: 'Yes, email me news.', token: 'tok', siteKey: 'k', ip: '1.2.3.4', ua: 'UA', page: 'https://demo.com/', doi: DOI, ...o });
  x.age = (email = 'a@example.com') => x.db.prepare("UPDATE leads SET doi_last_sent_at = '2020-01-01T00:00:00.000Z' WHERE email = ?").run(email);
  return x;
};

test('email signups require the exact checkbox, statement and version even over the binding', async () => {
  const x = setup();
  for (const doi of [undefined, DOI]) {
    for (const invalid of [
      { consentChecked: undefined }, { consentChecked: false }, { consentChecked: 'true' },
      { consentText: undefined }, { consentText: '  ' }, { consentText: 'a'.repeat(2001) },
      { consentVersion: undefined }, { consentVersion: ' ' }, { consentVersion: 'v'.repeat(21) },
    ]) {
      const response = await x.signup({ doi, ...invalid });
      assert.equal(response.status, 400);
      assert.deepEqual(await response.json(), { error: 'consent' });
    }
  }
  assert.equal(x.row(), undefined);
  assert.equal(x.db.prepare('SELECT COUNT(*) AS n FROM consent_events').get().n, 0);
  const first = await (await x.signup({ email: '  A@EXAMPLE.com  ' })).json();
  assert.equal(first.doi.email, 'a@example.com');
  assert.deepEqual(await (await x.signup()).json(), { ok: true });
  assert.equal(x.db.prepare('SELECT COUNT(*) AS n FROM leads').get().n, 1);
});

test('a double opt-in signup is stored pending, returns a token to the site Worker, and is not a lead', async () => {
  const x = setup();
  const r = await x.signup();
  const d = await r.json();
  assert.equal(r.status, 200);
  assert.equal(d.ok, true);
  assert.equal(d.doi.email, 'a@example.com');
  assert.ok(d.doi.token);
  const row = x.row();
  assert.equal(row.status, 'pending');
  assert.equal(row.doi_sends, 1);
  const list = await x.list();
  assert.equal(list.leads.length, 0);
  assert.equal(list.stats.total, 0);
  assert.deepEqual(list.states, { pending: 1 });
  assert.deepEqual(list.sourceList, []);
  const csv = await (await worker.fetch(new Request('https://leads.internal/leads?source=demo&format=csv'), x.env, {})).text();
  assert.doesNotMatch(csv, /a@example.com/);
});

test('a plain signup without doi is stored pending (unconfirmed, T26) and not listed as a lead', async () => {
  const x = setup();
  const r = await x.signup({ doi: undefined, email: 'plain@example.com' });
  assert.deepEqual(await r.json(), { ok: true });
  assert.equal(x.row('plain@example.com').status, 'pending');
  assert.equal((await x.list()).stats.total, 0);
});

test('a pilot-style request (phone, service, ZIP) never takes the double opt-in path', async () => {
  const x = setup();
  const r = await x.signup({ email: 'pilot@example.com', phone: '+12025550143', service: 'Lighting', zip: '92101' });
  const d = await r.json();
  assert.equal(d.doi, undefined);
  assert.equal(x.row('pilot@example.com').status, 'confirmed');
});

test('GET-style describe does not confirm; POST act confirms once; the link is single-use', async () => {
  const x = setup();
  const { doi } = await (await x.signup()).json();
  const view = await x.post('/doi', { source: 'demo', token: doi.token, act: false, doi: DOI });
  assert.deepEqual(await view.json(), { ok: true, state: 'ready' });
  assert.equal(x.row().status, 'pending');
  const act = await x.post('/doi', { source: 'demo', token: doi.token, act: true, doi: DOI, ip: '1.2.3.4', ua: 'UA', page: 'https://demo.com/' });
  assert.deepEqual(await act.json(), { ok: true, state: 'confirmed' });
  const row = x.row();
  assert.equal(row.status, 'confirmed');
  assert.ok(row.confirmed_at);
  assert.equal(row.doi_nonce, null);
  assert.equal((await x.list()).stats.total, 1);
  const again = await x.post('/doi', { source: 'demo', token: doi.token, act: true, doi: DOI });
  assert.equal(again.status, 409);
  assert.equal((await again.json()).code, 'used');
});

test('an expired token is refused, and the expiry is written to the ledger once', async () => {
  const x = setup();
  await x.signup();
  const row = x.row();
  const old = await signDoi(x.env, row.id, row.doi_nonce, 1, Date.now() - 3 * 86400000);
  for (let i = 0; i < 2; i++) {
    const r = await x.post('/doi', { source: 'demo', token: old, act: true, doi: DOI });
    assert.equal(r.status, 410);
    assert.equal((await r.json()).code, 'expired');
  }
  assert.equal(x.row().status, 'pending');
  assert.deepEqual(x.events(row.id), ['submit', 'request', 'expire']);
});

test('tokens are bound to one purpose: tampered, wrong-secret and booking tokens all fail', async () => {
  const x = setup();
  const { doi } = await (await x.signup()).json();
  const [body, sig] = doi.token.split('.');
  assert.equal((await x.post('/doi', { source: 'demo', token: body + '.' + sig.slice(0, -2) + 'AA', act: true })).status, 404);
  assert.equal((await x.post('/doi', { source: 'demo', token: 'nope', act: true })).status, 404);
  const booking = await signLink(x.env, x.row().id, 'spam');
  assert.equal((await x.post('/doi', { source: 'demo', token: booking, act: true })).status, 404);
  assert.equal(await verifyLink(x.env, doi.token), null, 'a confirmation token is not a booking link');
  assert.equal(await verifyDoi({ BOOKING_LINK_SECRET: 'other' }, doi.token), null);
  assert.equal(x.row().status, 'pending');
});

test('repeat signups are throttled per address; a new link retires the old one; the send cap holds', async () => {
  const x = setup();
  const first = (await (await x.signup()).json()).doi;
  const again = await (await x.signup()).json();
  assert.deepEqual(again, { ok: true }, 'inside the throttle: same answer, no token');
  x.age();
  const second = (await (await x.signup()).json()).doi;
  assert.ok(second.token && second.token !== first.token);
  assert.equal((await x.post('/doi', { source: 'demo', token: first.token, act: true })).status, 409, 'the replaced link is dead');
  x.age();
  assert.deepEqual(await (await x.post('/doi', { source: 'demo', token: first.token, resend: true, doi: DOI })).json(),
    { ok: true }, 'a retired link cannot replace the current issuance');
  assert.ok((await (await x.signup()).json()).doi, 'third send');
  x.age();
  assert.deepEqual(await (await x.signup()).json(), { ok: true }, 'maxSendsPerAddress (3) reached');
  assert.equal(x.row().doi_sends, 3);
});

test('resend by link: throttled, issues a new token, and says nothing for a confirmed address', async () => {
  const x = setup();
  const { doi } = await (await x.signup()).json();
  const early = await x.post('/doi', { source: 'demo', token: doi.token, resend: true, doi: DOI });
  assert.equal(early.status, 429);
  assert.equal((await early.json()).code, 'rate');
  x.age();
  const ok = await (await x.post('/doi', { source: 'demo', token: doi.token, resend: true, doi: DOI })).json();
  assert.ok(ok.doi.token && ok.doi.token !== doi.token);
  assert.equal(ok.doi.email, 'a@example.com');
  const view = await x.post('/doi', { source: 'demo', token: ok.doi.token, act: true, doi: DOI });
  assert.equal((await view.json()).state, 'confirmed');
  const after = await (await x.post('/doi', { source: 'demo', token: ok.doi.token, resend: true, doi: DOI })).json();
  assert.deepEqual(after, { ok: true });
});

test('a confirmed or suppressed address gets no token; an unsubscribed one starts opt-in again', async () => {
  const x = setup();
  const { doi } = await (await x.signup()).json();
  await x.post('/doi', { source: 'demo', token: doi.token, act: true });
  assert.deepEqual(await (await x.signup()).json(), { ok: true });
  x.db.prepare("UPDATE leads SET status = 'suppressed' WHERE email = 'a@example.com'").run();
  assert.deepEqual(await (await x.signup()).json(), { ok: true });
  assert.equal(x.row().status, 'suppressed');
  x.db.prepare("UPDATE leads SET status = 'unsubscribed' WHERE email = 'a@example.com'").run();
  x.age();
  const re = await (await x.signup({ consentVersion: 'v2' })).json();
  assert.ok(re.doi.token);
  assert.equal(x.row().status, 'pending');
  assert.equal(x.row().consent_version, 'v2');
  assert.equal(x.row().doi_sends, 1);
  assert.equal((await x.list()).stats.total, 0, 'pending again, not a lead');
});

test('an unsubscribed address cannot be mail-bombed: inside the throttle there is no second link', async () => {
  const x = setup();
  const { doi } = await (await x.signup()).json();
  await x.post('/doi', { source: 'demo', token: doi.token, act: true });
  x.db.prepare("UPDATE leads SET status = 'unsubscribed', doi_last_sent_at = ? WHERE email = 'a@example.com'").run(new Date().toISOString());
  assert.deepEqual(await (await x.signup()).json(), { ok: true });
  assert.equal(x.row().status, 'unsubscribed', 'a recent send blocks a restart');
  x.age();
  assert.ok((await (await x.signup()).json()).doi.token, 'after a day it restarts');
  assert.deepEqual(await (await x.signup()).json(), { ok: true }, 'and the next one is throttled again');
});

test('a duplicate cannot change which disclosure was verified or withdrawn', async () => {
  const x = setup();
  const { doi } = await (await x.signup({ consentText: 'First disclosure' })).json();
  const { id } = x.db.prepare("SELECT id FROM consent_events WHERE event = 'submit'").get();
  await x.signup({ consentVersion: 'v2', consentText: 'Later disclosure' });
  assert.equal((await x.post('/doi', { token: doi.token, act: true })).status, 404);
  assert.equal((await x.post('/doi', { source: 'demo', token: doi.token, act: true })).status, 200);
  await x.signup({ consentVersion: 'v3', consentText: 'Another submission' });
  assert.equal((await x.post('/unsubscribe', { token: doi.unsub, act: true })).status, 404);
  await Promise.all([1, 2].map(() => x.post('/unsubscribe', { source: 'demo', token: doi.unsub, act: true })));
  const history = x.db.prepare("SELECT event, ref_event_id FROM consent_events WHERE event != 'submit' ORDER BY id").all();
  assert.deepEqual(history.map((r) => [r.event, r.ref_event_id]), [['request', id], ['confirm', id], ['unsubscribe', id]]);
});

test('simultaneous resends issue one replacement and preserve the rate limit', async () => {
  const x = setup();
  const { doi } = await (await x.signup()).json();
  x.age();
  const responses = await Promise.all([1, 2, 3].map(async () => (await x.post('/doi', {
    source: 'demo', token: doi.token, resend: true, doi: DOI,
  })).json()));
  assert.equal(responses.filter((r) => r.doi).length, 1);
  assert.equal(x.row().doi_sends, 2);
  assert.deepEqual(x.events(x.row().id), ['submit', 'request', 'resend']);
});

test('the ledger records request and confirm with site, disclosure version, page, user agent and a hashed IP', async () => {
  const x = setup();
  const { doi } = await (await x.signup()).json();
  await x.post('/doi', { source: 'demo', token: doi.token, act: true, ip: '9.9.9.9', ua: 'Mail UA', page: 'https://demo.com/', doi: DOI });
  const rows = x.db.prepare("SELECT * FROM consent_events WHERE event != 'submit' ORDER BY id").all();
  assert.deepEqual(rows.map((r) => r.event), ['request', 'confirm']);
  assert.equal(rows[0].source, 'demo');
  assert.equal(rows[0].consent_version, 'v1');
  assert.equal(rows[0].page_url, 'https://demo.com/');
  assert.equal(rows[0].user_agent, 'UA');
  assert.match(rows[0].ip_hash, /^[0-9a-f]{64}$/);
  assert.notEqual(rows[0].ip_hash, '1.2.3.4');
  assert.equal(rows[1].user_agent, 'Mail UA');
  assert.notEqual(rows[1].ip_hash, rows[0].ip_hash);
  assert.ok(rows.every((r) => r.created_at && r.nonce));
});

test('per-IP limit across signups and resends', async () => {
  const x = setup();
  for (let i = 0; i < 5; i++) assert.equal((await x.signup({ email: 'u' + i + '@example.com' })).status, 200);
  const r = await x.signup({ email: 'u9@example.com' });
  assert.equal(r.status, 429);
  assert.equal((await r.json()).error, 'rate');
});

test('with no signing secret the signup fails closed and stores nothing', async () => {
  const x = setup({ BOOKING_LINK_SECRET: undefined });
  const r = await x.signup();
  assert.equal(r.status, 500);
  assert.equal(x.row(), undefined);
});

test('a failed Turnstile check stores nothing and mints no token', async () => {
  const x = setup();
  globalThis.fetch = async () => new Response(JSON.stringify({ success: false }));
  try {
    const r = await x.signup();
    assert.equal(r.status, 400);
    assert.equal(x.row(), undefined);
  } finally { globalThis.fetch = async () => new Response(JSON.stringify({ success: true })); }
});

test('the migration is additive: pre-existing rows default to confirmed', () => {
  const x = d1();
  x.db.prepare("INSERT INTO leads (email, source, consent_version) VALUES ('old@example.com', 'demo', 'v1')").run();
  assert.equal(x.db.prepare("SELECT status FROM leads WHERE email = 'old@example.com'").get().status, 'confirmed');
});
