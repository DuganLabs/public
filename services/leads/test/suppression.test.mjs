// Unsubscribe and suppression in dl-leads (T23 / greenput F21).
import './_ts.mjs';
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { d1 } from './_d1.mjs';
import worker from '../src/index.js';
import { signUnsub, verifyUnsub, signDoi, verifyDoi, verifyLink } from '../src/links.js';
import { hashEmail, isSuppressed, SOFT_BOUNCE_LIMIT } from '../src/suppression.js';

const realFetch = globalThis.fetch;
before(() => { globalThis.fetch = async () => new Response(JSON.stringify({ success: true })); });
after(() => { globalThis.fetch = realFetch; });

const DOI = { ttlDays: 7, resendMinSeconds: 60, maxSendsPerAddress: 3, unsubscribeTtlDays: 90 };
const setup = (extra = {}) => {
  const x = d1();
  x.env = { DB: x.DB, BOOKING_LINK_SECRET: 'doi-secret-for-tests', TURNSTILE_SECRET_KEY: 's', ...extra };
  x.post = (path, body, headers = {}) => worker.fetch(new Request('https://leads.internal' + path, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) }), x.env, { waitUntil() {} });
  x.signup = (o = {}) => x.post('/lead', { email: 'a@example.com', source: 'demo', host: 'demo.com', consentVersion: 'v1', consentChecked: true, consentText: 'Yes, email me news.', token: 'tok', siteKey: 'k', ip: '1.2.3.4', ua: 'UA', page: 'https://demo.com/', doi: DOI, ...o });
  x.row = (email = 'a@example.com', source = 'demo') => x.db.prepare('SELECT * FROM leads WHERE email = ? AND source = ?').get(email, source);
  x.events = (id) => x.db.prepare('SELECT event FROM consent_events WHERE lead_id = ? ORDER BY id').all(id).map((e) => e.event);
  x.age = () => x.db.prepare("UPDATE leads SET doi_last_sent_at = '2020-01-01T00:00:00.000Z'").run();
  x.confirmed = async (email = 'a@example.com') => {
    const { doi } = await (await x.signup({ email })).json();
    await x.post('/doi', { source: 'demo', token: doi.token, act: true, doi: DOI });
    return doi;
  };
  return x;
};
const EVENTS = { Authorization: 'Bearer events-secret' };

test('the mail payload carries a one-click unsubscribe token valid for the tenant lifetime, tied to one lead', async () => {
  const x = setup();
  const { doi } = await (await x.signup()).json();
  assert.ok(doi.unsub);
  const id = x.row().id;
  assert.deepEqual(await verifyUnsub(x.env, doi.unsub), { leadId: id });
  assert.deepEqual(await verifyUnsub(x.env, doi.unsub, Date.now() + 89 * 86400000), { leadId: id }, 'still works 89 days later (CAN-SPAM needs 30)');
  assert.equal(await verifyUnsub(x.env, doi.unsub, Date.now() + 91 * 86400000), null);
  const short = (await (await setup().signup({ doi: { ...DOI, unsubscribeTtlDays: 30 } })).json()).doi.unsub;
  assert.ok(await verifyUnsub(x.env, short, Date.now() + 29 * 86400000));
});

test('unsubscribe tokens are not interchangeable with confirmation or booking tokens', async () => {
  const x = setup();
  const { doi } = await (await x.signup()).json();
  const id = x.row().id;
  assert.equal(await verifyDoi(x.env, doi.unsub), null);
  assert.equal(await verifyLink(x.env, doi.unsub), null);
  assert.equal(await verifyUnsub(x.env, doi.token), null);
  assert.equal(await verifyUnsub(x.env, await signDoi(x.env, id, 'n', 7)), null);
  assert.equal(await verifyUnsub({ BOOKING_LINK_SECRET: 'other' }, doi.unsub), null);
  const [b, s] = doi.unsub.split('.');
  // A fixed replacement could leave the synthetic sample unchanged.
  const changed = (s.startsWith('A') ? 'B' : 'A') + s.slice(1);
  assert.notEqual(changed, s);
  assert.equal(await verifyUnsub(x.env, b + '.' + changed), null);
  assert.equal((await x.post('/unsubscribe', { source: 'demo', token: doi.token, act: true })).status, 404);
});

test('act=false only describes; act=true unsubscribes immediately, is idempotent and is written to the ledger', async () => {
  const x = setup();
  const { unsub } = await x.confirmed();
  const view = await (await x.post('/unsubscribe', { source: 'demo', token: unsub, act: false, doi: DOI })).json();
  assert.deepEqual(view, { ok: true, state: 'ready', site: 'demo' });
  assert.equal(x.row().status, 'confirmed');
  const done = await x.post('/unsubscribe', { source: 'demo', token: unsub, act: true, doi: DOI, ip: '9.9.9.9', ua: 'Mail UA', page: 'https://demo.com/' });
  assert.equal(done.status, 200);
  assert.deepEqual(await done.json(), { ok: true, state: 'unsubscribed', site: 'demo' });
  assert.equal(x.row().status, 'unsubscribed');
  const again = await (await x.post('/unsubscribe', { source: 'demo', token: unsub, act: true, doi: DOI })).json();
  assert.equal(again.state, 'unsubscribed');
  assert.deepEqual(x.events(x.row().id), ['submit', 'request', 'confirm', 'unsubscribe'], 'one unsubscribe event, not two');
  const view2 = await (await x.post('/unsubscribe', { source: 'demo', token: unsub, act: false })).json();
  assert.equal(view2.state, 'unsubscribed');
  const list = await (await worker.fetch(new Request('https://leads.internal/leads?source=demo&format=json'), x.env, {})).json();
  assert.equal(list.stats.total, 0);
  assert.deepEqual(list.states, { unsubscribed: 1 });
});

test('unsubscribing a pending signup kills its confirmation link', async () => {
  const x = setup();
  const { doi } = await (await x.signup()).json();
  await x.post('/unsubscribe', { source: 'demo', token: doi.unsub, act: true });
  assert.equal(x.row().status, 'unsubscribed');
  assert.equal(x.row().doi_nonce, null);
  assert.equal((await x.post('/doi', { source: 'demo', token: doi.token, act: true })).status, 409);
});

test('resubscribe starts a fresh double opt-in and never re-adds silently', async () => {
  const x = setup();
  const { unsub } = await x.confirmed();
  await x.post('/unsubscribe', { source: 'demo', token: unsub, act: true });
  x.age();
  const re = await (await x.post('/unsubscribe', { source: 'demo', token: unsub, resubscribe: true, doi: DOI, ip: '1.2.3.4', ua: 'UA', page: 'https://demo.com/' })).json();
  assert.ok(re.doi.token && re.doi.unsub);
  assert.equal(x.row().status, 'pending');
  assert.equal((await (await worker.fetch(new Request('https://leads.internal/leads?source=demo&format=json'), x.env, {})).json()).stats.total, 0);
  assert.equal((await (await x.post('/doi', { source: 'demo', token: re.doi.token, act: true })).json()).state, 'confirmed');
});

test('resubscribe is throttled, and says nothing for a live or suppressed address', async () => {
  const x = setup();
  const { unsub } = await x.confirmed();
  assert.deepEqual(await (await x.post('/unsubscribe', { source: 'demo', token: unsub, resubscribe: true, doi: DOI })).json(), { ok: true }, 'still subscribed: nothing to send');
  await x.post('/unsubscribe', { source: 'demo', token: unsub, act: true });
  x.db.prepare("UPDATE leads SET doi_last_sent_at = ?").run(new Date().toISOString());
  assert.deepEqual(await (await x.post('/unsubscribe', { source: 'demo', token: unsub, resubscribe: true, doi: DOI })).json(), { ok: true }, 'inside the throttle');
  x.age();
  assert.ok((await (await x.post('/unsubscribe', { source: 'demo', token: unsub, resubscribe: true, doi: DOI })).json()).doi.token);
});

test('hard bounces, complaints and repeated soft bounces suppress globally by hash; the list holds no addresses', async () => {
  const x = setup({ MAIL_EVENTS_SECRET: 'events-secret' });
  await x.confirmed('a@example.com');
  await x.signup({ email: 'a@example.com', source: 'other' });
  const hard = await x.post('/mail-event', { type: 'hard_bounce', email: 'A@Example.com', at: '2026-12-14T10:00:00.000Z' }, EVENTS);
  assert.deepEqual(await hard.json(), { ok: true, suppressed: true, changed: 2 });
  assert.equal(x.row().status, 'suppressed');
  assert.equal(x.row('a@example.com', 'other').status, 'suppressed');
  assert.equal(await isSuppressed(x.env, 'a@example.com'), true);
  const rows = x.db.prepare('SELECT * FROM suppressions').all();
  assert.equal(rows.length, 1);
  assert.equal(rows[0].reason, 'hard_bounce');
  assert.match(rows[0].email_hash, /^[0-9a-f]{64}$/);
  assert.equal(JSON.stringify(rows).includes('example.com'), false, 'hashed only');
  assert.equal(rows[0].email_hash, await hashEmail(x.env, 'a@example.com'));
  assert.ok(x.events(x.row().id).includes('suppress'));
  await x.post('/mail-event', { type: 'complaint', email: 'c@example.com' }, EVENTS);
  assert.equal((await x.db.prepare("SELECT reason FROM suppressions WHERE reason = 'complaint'").all()).length, 1);
  for (let i = 1; i <= SOFT_BOUNCE_LIMIT; i++) {
    const r = await (await x.post('/mail-event', { type: 'soft_bounce', email: 's@example.com' }, EVENTS)).json();
    assert.equal(r.suppressed, i >= SOFT_BOUNCE_LIMIT, 'soft bounce ' + i);
  }
  assert.equal(await isSuppressed(x.env, 's@example.com'), true);
  assert.equal(x.db.prepare("SELECT reason FROM suppressions WHERE email_hash = ?").get(await hashEmail(x.env, 's@example.com')).reason, 'soft_bounce_limit');
});

test('a suppressed address is never mailed: no token on signup, resend, resubscribe or confirm, and no row is stored', async () => {
  const x = setup({ MAIL_EVENTS_SECRET: 'events-secret' });
  const { doi } = await (await x.signup({ email: 'p@example.com' })).json();
  await x.post('/mail-event', { type: 'complaint', email: 'p@example.com' }, EVENTS);
  assert.equal(x.row('p@example.com').status, 'suppressed');
  assert.equal((await x.post('/doi', { source: 'demo', token: doi.token, act: true })).status, 409, 'the pending link died');
  assert.deepEqual(await (await x.signup({ email: 'p@example.com' })).json(), { ok: true });
  x.age();
  assert.deepEqual(await (await x.post('/doi', { source: 'demo', token: doi.token, resend: true, doi: DOI })).json(), { ok: true });
  assert.deepEqual(await (await x.post('/unsubscribe', { source: 'demo', token: doi.unsub, resubscribe: true, doi: DOI })).json(), { ok: true });
  const fresh = await (await x.signup({ email: 'never@example.com' })).json();
  await x.post('/mail-event', { type: 'hard_bounce', email: 'never@example.com' }, EVENTS);
  assert.deepEqual(await (await x.signup({ email: 'never@example.com', source: 'second' })).json(), { ok: true });
  assert.equal(x.row('never@example.com', 'second'), undefined, 'a suppressed address is not stored on another site either');
  assert.ok(fresh.doi.token);
  const check = await (await x.post('/suppression/check', { email: 'P@example.com' })).json();
  assert.deepEqual(check, { suppressed: true });
  assert.deepEqual(await (await x.post('/suppression/check', { email: 'ok@example.com' })).json(), { suppressed: false });
  assert.deepEqual(await (await x.post('/suppression/check', {})).json(), { suppressed: true }, 'malformed asks fail closed');
});

test('suppression survives an erasure request that deletes the lead rows', async () => {
  const x = setup({ MAIL_EVENTS_SECRET: 'events-secret' });
  await x.confirmed();
  await x.post('/mail-event', { type: 'hard_bounce', email: 'a@example.com' }, EVENTS);
  x.db.prepare('DELETE FROM leads').run();
  assert.equal(await isSuppressed(x.env, 'a@example.com'), true);
  assert.deepEqual(await (await x.signup()).json(), { ok: true });
  assert.equal(x.row(), undefined);
});

test('bounce and complaint intake is inert until a secret exists, and then needs it', async () => {
  const off = setup();
  const r = await off.post('/mail-event', { type: 'hard_bounce', email: 'a@example.com' }, EVENTS);
  assert.equal(r.status, 404);
  assert.deepEqual(await r.json(), { error: 'not-enabled' });
  assert.equal(off.db.prepare('SELECT COUNT(*) AS n FROM suppressions').get().n, 0);
  const on = setup({ MAIL_EVENTS_SECRET: 'events-secret' });
  assert.equal((await on.post('/mail-event', { type: 'hard_bounce', email: 'a@example.com' })).status, 401);
  assert.equal((await on.post('/mail-event', { type: 'hard_bounce', email: 'a@example.com' }, { Authorization: 'Bearer nope' })).status, 401);
  assert.equal((await on.post('/mail-event', { type: 'open', email: 'a@example.com' }, EVENTS)).status, 400);
  assert.equal(on.db.prepare('SELECT COUNT(*) AS n FROM suppressions').get().n, 0);
});

test('owner counts: states and the suppression list by reason', async () => {
  const x = setup({ MAIL_EVENTS_SECRET: 'events-secret' });
  await x.confirmed('a@example.com');
  await x.signup({ email: 'b@example.com', ip: '5.5.5.5' });
  await x.post('/mail-event', { type: 'hard_bounce', email: 'z@example.com' }, EVENTS);
  await x.post('/mail-event', { type: 'complaint', email: 'y@example.com' }, EVENTS);
  const list = await (await worker.fetch(new Request('https://leads.internal/leads?source=demo&format=json'), x.env, {})).json();
  assert.deepEqual(list.states, { confirmed: 1, pending: 1 });
  assert.deepEqual(list.suppression, { total: 2, hard_bounce: 1, complaint: 1 });
  assert.equal(list.stats.total, 1);
});

test('the migration is additive and a plain signup without doi is stored pending (T26), unaffected by the suppression list', async () => {
  const x = setup();
  const r = await x.signup({ doi: undefined, email: 'plain@example.com' });
  assert.deepEqual(await r.json(), { ok: true });
  assert.equal(x.row('plain@example.com').status, 'pending');
  const tables = x.db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name IN ('suppressions', 'soft_bounces')").all().map((t) => t.name).sort();
  assert.deepEqual(tables, ['soft_bounces', 'suppressions']);
});
