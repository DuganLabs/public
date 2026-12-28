// T32 (greenput F29): dl-leads send, bounce and complaint counters and the read-only GET /scorecard aggregate.
import './_ts.mjs';
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { d1 } from './_d1.mjs';
import worker from '../src/index.js';
import { apexOf, domainOf } from '../src/counters.js';
import { buildScorecard } from '../../../libs/greenput/src/scorecard.js';

const realFetch = globalThis.fetch;
before(() => { globalThis.fetch = async () => new Response(JSON.stringify({ success: true })); });
after(() => { globalThis.fetch = realFetch; });

const DOI = { ttlDays: 7, resendMinSeconds: 60, maxSendsPerAddress: 3, unsubscribeTtlDays: 90 };
const setup = (extra = {}) => {
  const x = d1();
  x.env = { DB: x.DB, BOOKING_LINK_SECRET: 'doi-secret-for-tests', TURNSTILE_SECRET_KEY: 's', ...extra };
  x.req = (path, method = 'GET', body, host = 'leads.internal', headers = {}) => worker.fetch(new Request('https://' + host + path, { method, headers: { 'content-type': 'application/json', ...headers }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }), x.env, { waitUntil() {} });
  x.post = (path, body, headers) => x.req(path, 'POST', body, 'leads.internal', headers);
  x.signup = (o = {}) => x.post('/lead', { email: 'a@example.com', source: 'demo', host: 'demo.com', consentVersion: 'v1', consentChecked: true, consentText: 'Yes, email me news.', token: 'tok', siteKey: 'k', ip: '1.2.3.4', ua: 'UA', page: 'https://demo.com/', doi: DOI, ...o });
  x.score = async () => (await x.req('/scorecard')).json();
  x.counters = () => x.db.prepare('SELECT domain, kind, ms FROM mail_counters ORDER BY id').all().map((r) => ({ ...r }));
  return x;
};
const EVENTS = { Authorization: 'Bearer events-secret' };

test('domain keys are apex domains (www. and private. stripped), else the source tag', () => {
  assert.equal(apexOf('WWW.Demo.com:443'), 'demo.com');
  assert.equal(apexOf('private.demo.com'), 'demo.com');
  assert.equal(apexOf('not a host'), '');
  assert.equal(apexOf(null), '');
  assert.equal(domainOf({ host: 'private.demo.com', source: 'demo' }), 'demo.com');
  assert.equal(domainOf({ host: null, source: 'demo' }), 'demo');
  assert.equal(domainOf({ host: '<script>', source: 'Bad Source' }), '');
});

test('GET /scorecard is empty before any event and buildScorecard accepts it', async () => {
  const x = setup();
  const r = await x.req('/scorecard');
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('cache-control'), 'private, no-store');
  const rows = await r.json();
  assert.deepEqual(rows, []);
  assert.deepEqual(buildScorecard(rows).domains, []);
});

test('pending, confirmed, unsubscribed and suppressed are counted per domain from the lead rows', async () => {
  const x = setup();
  await x.signup({ email: 'p@example.com' });
  const { doi } = await (await x.signup({ email: 'c@example.com' })).json();
  await x.post('/doi', { source: 'demo', token: doi.token, act: true, doi: DOI });
  const u = await (await x.signup({ email: 'u@example.com' })).json();
  await x.post('/doi', { source: 'demo', token: u.doi.token, act: true, doi: DOI });
  await x.post('/unsubscribe', { source: 'demo', token: u.doi.unsub, act: true, doi: DOI });
  await x.signup({ email: 'w@example.com', source: 'other', host: 'www.other.com', ip: '5.5.5.5' });
  x.db.prepare("UPDATE leads SET status = 'suppressed' WHERE email = 'w@example.com'").run();
  const rows = await x.score();
  assert.deepEqual(rows.map((r) => [r.domain, r.pending, r.confirmed, r.unsubscribed, r.suppressed]), [['demo.com', 1, 1, 1, 0], ['other.com', 0, 0, 0, 1]]);
});

test('sent and flowErrors come from the site Worker reports (POST /mail-sent); bad reports are rejected', async () => {
  const x = setup();
  assert.equal((await x.post('/mail-sent', { result: 'sent', domain: 'demo.com', source: 'demo' })).status, 200);
  assert.equal((await x.post('/mail-sent', { result: 'sent', domain: 'www.demo.com' })).status, 200);
  assert.equal((await x.post('/mail-sent', { result: 'failed', source: 'demo' })).status, 200);
  assert.equal((await x.post('/mail-sent', { result: 'maybe', domain: 'demo.com' })).status, 400);
  assert.equal((await x.post('/mail-sent', { result: 'sent', domain: 'no host!' })).status, 400);
  assert.equal((await x.post('/mail-sent', null)).status, 400);
  const rows = await x.score();
  assert.deepEqual(rows.map((r) => [r.domain, r.sent, r.flowErrors]), [['demo', 0, 1], ['demo.com', 2, 0]]);
});

test('hard bounces, soft bounces and complaints from /mail-event are counted for every domain holding the address', async () => {
  const x = setup({ MAIL_EVENTS_SECRET: 'events-secret' });
  await x.signup({ email: 'b@example.com' });
  await x.signup({ email: 'b@example.com', source: 'other', host: 'other.com', ip: '5.5.5.5' });
  await x.signup({ email: 's@example.com', ip: '6.6.6.6' });
  const ev = (type, email) => x.post('/mail-event', { type, email }, EVENTS);
  assert.equal((await ev('hard_bounce', 'b@example.com')).status, 200);
  assert.equal((await ev('complaint', 'b@example.com')).status, 200);
  assert.equal((await ev('soft_bounce', 's@example.com')).status, 200);
  assert.equal((await ev('hard_bounce', 'nobody@example.com')).status, 200);
  assert.equal((await x.post('/mail-event', { type: 'complaint', email: 'b@example.com' }, { Authorization: 'Bearer wrong' })).status, 401);
  const rows = await x.score();
  assert.deepEqual(rows.map((r) => [r.domain, r.hardBounces, r.softBounces, r.complaints]), [['demo.com', 1, 1, 1], ['other.com', 1, 0, 1]]);
});

test('the T35 queue consumer feeds the bounce and complaint counters', async () => {
  const x = setup({ MAIL_EVENTS_SECRET: 'events-secret' });
  await x.signup({ email: 'q@example.com' });
  const at = '2026-12-17T10:00:00.000Z';
  const ev = (type, bounce) => ({ type, source: { type: 'email.sending', domain: 'notify.greenput.com' }, payload: { recipient: 'q@example.com', ...(bounce ? { bounce: { type: bounce } } : {}) }, metadata: { eventTimestamp: at } });
  const log = [];
  await worker.queue({ messages: [ev('cf.email.sending.message.bounced', 'hard'), ev('cf.email.sending.message.complained')].map((body, i) => ({ id: String(i), body, ack: () => log.push('ack'), retry: () => log.push('retry') })) }, x.env);
  assert.deepEqual(log, ['ack', 'ack']);
  const [row] = await x.score();
  assert.equal(row.hardBounces, 1);
  assert.equal(row.complaints, 1);
});

test('intake latency is recorded per accepted submit, and not for a rejected one', async () => {
  const x = setup();
  await x.signup();
  await x.signup({ email: 'bad' , token: '' });
  const rows = await x.score();
  assert.equal(rows.length, 1);
  assert.equal(rows[0].intakeMs.length, 1);
  assert.ok(Number.isInteger(rows[0].intakeMs[0]) && rows[0].intakeMs[0] >= 0);
  assert.deepEqual(x.counters().map((c) => [c.domain, c.kind]), [['demo.com', 'intake']]);
});

test('unsubscribe latency is recorded once per real unsubscribe, not for a repeat or a view', async () => {
  const x = setup();
  const { doi } = await (await x.signup()).json();
  await x.post('/doi', { source: 'demo', token: doi.token, act: true, doi: DOI });
  await x.post('/unsubscribe', { source: 'demo', token: doi.unsub, act: false, doi: DOI });
  await x.post('/unsubscribe', { source: 'demo', token: doi.unsub, act: true, doi: DOI });
  await x.post('/unsubscribe', { source: 'demo', token: doi.unsub, act: true, doi: DOI });
  const [row] = await x.score();
  assert.equal(row.unsubscribed, 1);
  assert.equal(row.unsubscribeMs.length, 1);
  assert.ok(Number.isInteger(row.unsubscribeMs[0]) && row.unsubscribeMs[0] >= 0);
});

test('the real /scorecard output goes through buildScorecard unchanged; rates are null (no data) without a denominator', async () => {
  const x = setup({ MAIL_EVENTS_SECRET: 'events-secret' });
  const { doi } = await (await x.signup()).json();
  await x.post('/doi', { source: 'demo', token: doi.token, act: true, doi: DOI });
  await x.post('/mail-sent', { result: 'sent', domain: 'demo.com' });
  await x.post('/mail-sent', { result: 'sent', domain: 'demo.com' });
  await x.post('/mail-event', { type: 'hard_bounce', email: 'a@example.com' }, EVENTS);
  await x.signup({ email: 'z@example.com', source: 'zero', host: 'zero.com', ip: '8.8.8.8' });
  const rows = await x.score();
  const sc = buildScorecard(rows);
  const demo = sc.domains.find((d) => d.domain === 'demo.com');
  assert.equal(demo.confirmed, 0); // the hard bounce suppressed the address (T23)
  assert.equal(demo.suppressed, 1);
  assert.equal(demo.bounceRate, 0.5);
  assert.equal(demo.complaintRate, 0);
  assert.equal(demo.confirmationRate, null); // suppressed: nothing left to confirm
  assert.ok(demo.p95IntakeMs >= 0);
  const zero = sc.domains.find((d) => d.domain === 'zero.com');
  assert.equal(zero.bounceRate, null);
  assert.equal(zero.complaintRate, null);
  assert.equal(zero.p95UnsubscribeMs, null);
  const text = JSON.stringify(rows);
  assert.doesNotMatch(text, /@|example|hash|[0-9a-f]{64}/);
  for (const r of rows) assert.deepEqual(Object.keys(r).sort(), ['complaints', 'confirmed', 'domain', 'firstSendAt', 'flowErrors', 'hardBounces', 'intakeMs', 'pending', 'sent', 'softBounces', 'suppressed', 'unsubscribeFailures', 'unsubscribeMs', 'unsubscribed']);
});

test('a request not made through the LEADS binding gets no scorecard data, and /scorecard never writes', async () => {
  const x = setup();
  await x.signup();
  const before = x.counters().length;
  for (const host of ['dl-leads.example.workers.dev', 'greenput.com', 'leads.internal.evil.com']) {
    const r = await x.req('/scorecard', 'GET', undefined, host);
    assert.equal(r.status, 404);
    assert.doesNotMatch(await r.text(), /demo/);
  }
  assert.equal((await x.req('/scorecard', 'POST', {})).status, 404);
  const head = await x.req('/scorecard', 'HEAD');
  assert.equal(head.status, 200);
  assert.equal(await head.text(), '');
  assert.equal(x.counters().length, before);
  const toml = readFileSync(new URL('../wrangler.toml', import.meta.url), 'utf8');
  assert.match(toml, /workers_dev = false/);
  assert.doesNotMatch(toml, /^\s*(routes?|\[\[routes\]\])/m);
});

test('migration 0011 is additive: one new table, nothing altered or dropped', () => {
  const sql = readFileSync(new URL('../migrations/0011_mail_counters.sql', import.meta.url), 'utf8').replace(/--.*$/gm, '');
  assert.doesNotMatch(sql, /\b(ALTER|DROP|DELETE|UPDATE|INSERT)\b/i);
  assert.equal((sql.match(/CREATE TABLE/g) ?? []).length, 1);
});

test('a counter failure never changes the flow answer', async () => {
  const x = setup({ MAIL_EVENTS_SECRET: 'events-secret' });
  x.db.exec('DROP TABLE mail_counters');
  assert.equal((await x.signup()).status, 200);
  assert.equal((await x.post('/mail-event', { type: 'complaint', email: 'a@example.com' }, EVENTS)).status, 200);
});
