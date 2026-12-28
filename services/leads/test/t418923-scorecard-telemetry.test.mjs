// greenput T418923 (duganlabs F25, greenput F29): first send date per domain, unsubscribe failure count and Sev-1
// incidents recorded by dl-leads and reported by GET /scorecard.
import './_ts.mjs';
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { d1 } from './_d1.mjs';
import worker from '../src/index.js';
import { buildScorecard } from '../../../libs/greenput/src/scorecard.js';
import { buildDogfoodReport } from '../../../libs/pm/src/scorecard.js';

const realFetch = globalThis.fetch;
before(() => { globalThis.fetch = async () => new Response(JSON.stringify({ success: true })); });
after(() => { globalThis.fetch = realFetch; });

const DOI = { ttlDays: 7, resendMinSeconds: 60, maxSendsPerAddress: 3, unsubscribeTtlDays: 90 };
const setup = () => {
  const x = d1();
  x.env = { DB: x.DB, BOOKING_LINK_SECRET: 'doi-secret-for-tests', TURNSTILE_SECRET_KEY: 's' };
  x.req = (path, method = 'GET', body, host = 'leads.internal') => worker.fetch(new Request('https://' + host + path, { method, headers: { 'content-type': 'application/json' }, ...(body === undefined ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) }) }), x.env, { waitUntil() {} });
  x.post = (path, body) => x.req(path, 'POST', body);
  x.signup = (o = {}) => x.post('/lead', { email: 'a@example.com', source: 'demo', host: 'demo.com', consentVersion: 'v1', consentChecked: true, consentText: 'Yes, email me news.', token: 'tok', siteKey: 'k', ip: '1.2.3.4', ua: 'UA', page: 'https://demo.com/', doi: DOI, ...o });
  x.scoreRes = () => x.req('/scorecard');
  return x;
};
const hdr = (r, n) => r.headers.get(n);

test('migration 0013 is additive: one new table and its index, nothing altered or dropped, no personal-data columns', () => {
  const sql = readFileSync(new URL('../migrations/0013_dogfood_events.sql', import.meta.url), 'utf8').replace(/--.*$/gm, '');
  assert.doesNotMatch(sql, /\b(ALTER|DROP|DELETE|UPDATE|INSERT)\b/i);
  assert.equal((sql.match(/CREATE TABLE/g) ?? []).length, 1);
  assert.doesNotMatch(sql, /email|name|hash|token|ip_/i);
  const x = setup();
  const cols = x.db.prepare('PRAGMA table_info(dogfood_events)').all().map((c) => c.name);
  assert.deepEqual(cols, ['id', 'domain', 'kind', 'created_at']);
  assert.throws(() => x.db.prepare("INSERT INTO dogfood_events (domain, kind, created_at) VALUES ('', 'other', 'x')").run(), /CHECK/);
});

test('firstSendAt per domain is the earliest recorded send, null for a domain with no sends', async () => {
  const x = setup();
  await x.signup();
  await x.signup({ email: 'z@example.com', source: 'zero', host: 'zero.com', ip: '8.8.8.8' });
  await x.post('/mail-sent', { result: 'sent', domain: 'demo.com' });
  await x.post('/mail-sent', { result: 'sent', domain: 'demo.com' });
  await x.post('/mail-sent', { result: 'failed', domain: 'demo.com' });
  x.db.prepare("UPDATE mail_counters SET created_at = '2026-11-01T10:00:00.000Z' WHERE id = (SELECT MIN(id) FROM mail_counters WHERE kind = 'sent')").run();
  x.db.prepare("UPDATE mail_counters SET created_at = '2026-12-01T10:00:00.000Z' WHERE kind = 'sent' AND created_at <> '2026-11-01T10:00:00.000Z'").run();
  x.db.prepare("UPDATE mail_counters SET created_at = '2026-10-01T10:00:00.000Z' WHERE kind = 'flow_error'").run();
  const rows = await (await x.scoreRes()).json();
  const demo = rows.find((r) => r.domain === 'demo.com');
  assert.equal(demo.firstSendAt, '2026-11-01T10:00:00.000Z');
  assert.equal(demo.sent, 2);
  assert.equal(rows.find((r) => r.domain === 'zero.com').firstSendAt, null);
});

test('unsubscribe failures: a POST /unsubscribe that throws is counted for its domain and still answers 500', async () => {
  const x = setup();
  const { doi } = await (await x.signup()).json();
  await x.post('/doi', { source: 'demo', token: doi.token, act: true, doi: DOI });
  let r = await x.scoreRes();
  assert.equal(hdr(r, 'x-dl-unsubscribe-failures'), '0');
  assert.equal((await r.json())[0].unsubscribeFailures, 0);
  // Break the consent ledger write so the unsubscribe action throws after the token resolved to the demo.com lead.
  x.db.exec('DROP TABLE consent_events');
  const bad = await x.post('/unsubscribe', { source: 'demo', token: doi.unsub, act: true, doi: DOI });
  assert.equal(bad.status, 500);
  r = await x.scoreRes();
  assert.equal(hdr(r, 'x-dl-unsubscribe-failures'), '1');
  const rows = await r.json();
  assert.equal(rows.find((d) => d.domain === 'demo.com').unsubscribeFailures, 1);
  const stored = x.db.prepare('SELECT domain, kind FROM dogfood_events').all().map((e) => ({ ...e }));
  assert.deepEqual(stored, [{ domain: 'demo.com', kind: 'unsubscribe_failure' }]);
});

test('unsubscribe failures: invalid tokens and successful unsubscribes are not failures', async () => {
  const x = setup();
  const { doi } = await (await x.signup()).json();
  await x.post('/doi', { source: 'demo', token: doi.token, act: true, doi: DOI });
  assert.equal((await x.post('/unsubscribe', { source: 'demo', token: 'not-a-token', act: true, doi: DOI })).status, 404);
  assert.equal((await x.post('/unsubscribe', { source: 'demo', token: doi.unsub, act: true, doi: DOI })).status, 200);
  assert.equal((await x.post('/unsubscribe', { source: 'demo', token: doi.unsub, act: true, doi: DOI })).status, 200);
  const r = await x.scoreRes();
  assert.equal(hdr(r, 'x-dl-unsubscribe-failures'), '0');
  assert.equal(x.db.prepare('SELECT COUNT(*) AS n FROM dogfood_events').get().n, 0);
});

test('unsubscribe failures: a failure whose domain is unknown still counts in the flow-wide total', async () => {
  const x = setup();
  await x.signup();
  x.db.prepare("INSERT INTO dogfood_events (domain, kind, created_at) VALUES ('', 'unsubscribe_failure', '2026-12-17T00:00:00.000Z')").run();
  const r = await x.scoreRes();
  assert.equal(hdr(r, 'x-dl-unsubscribe-failures'), '1');
  assert.equal((await r.json()).find((d) => d.domain === 'demo.com').unsubscribeFailures, 0);
});

test('Sev-1 incidents: POST /sev1 records one (binding only), GET /scorecard reports the count in a header', async () => {
  const x = setup();
  await x.signup();
  let r = await x.scoreRes();
  assert.equal(hdr(r, 'x-dl-sev1-incidents'), '0');
  assert.equal((await x.post('/sev1', {})).status, 200);
  assert.equal((await x.post('/sev1', { domain: 'WWW.demo.com' })).status, 200);
  assert.equal((await x.req('/sev1', 'POST', '')).status, 200); // empty body is fine
  assert.equal((await x.post('/sev1', { domain: 'no host!' })).status, 400);
  assert.equal((await x.post('/sev1', [])).status, 400);
  assert.equal((await x.req('/sev1', 'POST', {}, 'dl-leads.example.workers.dev')).status, 404);
  r = await x.scoreRes();
  assert.equal(hdr(r, 'x-dl-sev1-incidents'), '3');
  const rows = await r.json();
  assert.doesNotMatch(JSON.stringify(rows), /@|sev1/i);
  const head = await x.req('/scorecard', 'HEAD');
  assert.equal(head.headers.get('x-dl-sev1-incidents'), '3');
  assert.equal(await head.text(), '');
});

test('GET /scorecard JSON stays an array buildScorecard accepts, with the new fields, and leaks nothing', async () => {
  const x = setup();
  const { doi } = await (await x.signup()).json();
  await x.post('/doi', { source: 'demo', token: doi.token, act: true, doi: DOI });
  await x.post('/mail-sent', { result: 'sent', domain: 'demo.com' });
  await x.post('/sev1', {});
  const rows = await (await x.scoreRes()).json();
  assert.ok(Array.isArray(rows));
  assert.equal(buildScorecard(rows).domains[0].sent, 1);
  assert.equal(typeof rows[0].firstSendAt, 'string');
  assert.equal(rows[0].unsubscribeFailures, 0);
  assert.doesNotMatch(JSON.stringify(rows), /@|example\.com|hash/);
});

test('unmigrated DB (no 0013 table): /scorecard still answers, new fields and headers are absent, flows unaffected', async () => {
  const x = setup();
  await x.signup();
  await x.post('/mail-sent', { result: 'sent', domain: 'demo.com' });
  x.db.exec('DROP TABLE dogfood_events');
  const r = await x.scoreRes();
  assert.equal(r.status, 200);
  assert.equal(hdr(r, 'x-dl-sev1-incidents'), null);
  assert.equal(hdr(r, 'x-dl-unsubscribe-failures'), null);
  const [row] = await r.json();
  assert.equal(typeof row.firstSendAt, 'string');
  assert.equal('unsubscribeFailures' in row, false);
  const { doi } = await (await x.signup({ email: 'b@example.com', ip: '4.4.4.4' })).json();
  assert.equal((await x.post('/unsubscribe', { source: 'demo', token: doi.unsub, act: true, doi: DOI })).status, 200);
});

test('unmigrated DB (no 0011 mail_counters): /scorecard still answers without firstSendAt', async () => {
  const x = setup();
  await x.signup();
  x.db.exec('DROP TABLE mail_counters');
  const r = await x.scoreRes();
  assert.equal(r.status, 200);
  assert.equal('firstSendAt' in (await r.json())[0], false);
});

// ---- end to end: real dl-leads output -> duganlabs T27 gate ----
const NOW = new Date('2026-12-17T20:00:00Z');
const tenant = (domain) => ({ app: domain, content: { domain, signup: { enabled: true, doubleOptIn: { enabled: true } } } });
async function feed(x) {
  const r = await x.scoreRes();
  const h = (n) => (r.headers.get(n) === null ? null : Number(r.headers.get(n)));
  return buildDogfoodReport({ leadsRows: await r.json(), tenants: ['a.com', 'b.com', 'c.com'].map(tenant), sev1Incidents: h('x-dl-sev1-incidents'), unsubscribeFailures: h('x-dl-unsubscribe-failures'), now: NOW });
}
const crit = (m, id) => m.gates[0].criteria.find((c) => c.id === id);

test('T27 gate: the three previously "Not enough data" checks evaluate from real dl-leads output', async () => {
  const x = setup();
  for (const [i, d] of ['a.com', 'b.com', 'c.com'].entries()) {
    await x.signup({ email: 'p' + i + '@example.com', source: d.split('.')[0], host: d, ip: '9.9.9.' + i });
    await x.post('/mail-sent', { result: 'sent', domain: d });
  }
  let m = await feed(x);
  assert.equal(crit(m, 'days').status, 'fail'); // recorded, but sent today: 0 of 30 days
  assert.equal(crit(m, 'unsubscribe').status, 'pass');
  assert.equal(crit(m, 'sev1').status, 'pass');
  x.db.prepare("UPDATE mail_counters SET created_at = '2026-11-01T00:00:00.000Z' WHERE kind = 'sent'").run();
  m = await feed(x);
  assert.equal(crit(m, 'days').status, 'pass');
  assert.equal(m.gates[0].pass, true);
  x.db.prepare("INSERT INTO dogfood_events (domain, kind, created_at) VALUES ('a.com', 'unsubscribe_failure', '2026-12-01T00:00:00.000Z')").run();
  await x.post('/sev1', {});
  m = await feed(x);
  assert.equal(crit(m, 'unsubscribe').status, 'fail');
  assert.equal(crit(m, 'sev1').status, 'fail');
  assert.equal(m.gates[0].pass, false);
  assert.equal(m.totals.unsubscribeFailures, 1);
});
