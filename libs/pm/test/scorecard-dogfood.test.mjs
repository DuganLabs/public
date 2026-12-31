// duganlabs T27 (brief F25): dogfooding scorecard metrics, acceptance gate thresholds, and the /scorecard route behind
// the private.duganlabs.com passkey gate, on the real Worker entry (apps/duganlabs/www/src/index.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { signOwnerSession, OWNER_SESSION_COOKIE } from '../../basenative/src/auth/webauthn.js';
import { buildDogfoodReport, flowGate, sanitizeRows, dogfoodIssues, weeklyMarkdown } from '../src/scorecard.js';

registerHooks({
  resolve(specifier, context, next) {
    const r = next(specifier, context);
    return r.url.endsWith('.json') ? { ...r, importAttributes: { type: 'json' } } : r;
  },
});

const NOW = new Date('2026-12-17T20:00:00Z');
const tenant = (domain, doi = true) => ({ app: domain.split('.')[0], content: { domain, signup: { enabled: true, doubleOptIn: { enabled: doi } } } });
const TENANTS = ['a.com', 'b.com', 'c.com', 'd.com'].map((d) => tenant(d));
const row = (domain, o = {}) => ({ domain, sent: 1000, pending: 20, confirmed: 80, unsubscribed: 5, suppressed: 1, hardBounces: 5, softBounces: 2, complaints: 0, flowErrors: 1, intakeMs: [10, 20, 30], unsubscribeMs: [100, 200], ...o });
const ago = (days) => new Date(NOW.getTime() - days * 86400000).toISOString();
const crit = (g, id) => g.criteria.find((c) => c.id === id);

test('metrics: per-domain rates, delivery rate, p95 intake and unsubscribe latency from the dl-leads rows', () => {
  const m = buildDogfoodReport({ leadsRows: [row('a.com', { intakeMs: [100, 200, 300, 400, 900], unsubscribeMs: [50, 70, 90] })], tenants: TENANTS, now: NOW });
  const a = m.domains.find((d) => d.domain === 'a.com');
  assert.equal(a.confirmationRate, 0.8);
  assert.equal(a.deliveryRate, 0.995);
  assert.equal(a.bounceRate, 0.005);
  assert.equal(a.complaintRate, 0);
  assert.equal(a.p95IntakeMs, 900);
  assert.equal(a.unsubscribeLatencyP95Ms, 90);
  assert.equal(a.flowErrors, 1);
  assert.equal(a.migrated, true);
  assert.equal(m.totals.p95IntakeMs, 900);
});

test('metrics: p95 is nearest-rank over the pooled samples, not an average of per-domain p95s', () => {
  const m = buildDogfoodReport({ leadsRows: [row('a.com', { intakeMs: [1, 2, 3] }), row('b.com', { intakeMs: Array.from({ length: 17 }, (_, i) => 100 + i) })], tenants: TENANTS, now: NOW });
  // 20 samples sorted: rank ceil(0.95*20) = 19 -> 115
  assert.equal(m.totals.p95IntakeMs, 115);
});

test('metrics: zero events everywhere gives "no data" (null) rates, never 0 or NaN, and lists every migrated domain', () => {
  const m = buildDogfoodReport({ leadsRows: [], tenants: TENANTS, now: NOW });
  assert.deepEqual(m.domains.map((d) => d.domain), ['a.com', 'b.com', 'c.com', 'd.com']);
  for (const d of m.domains) {
    assert.equal(d.confirmationRate, null);
    assert.equal(d.deliveryRate, null);
    assert.equal(d.bounceRate, null);
    assert.equal(d.complaintRate, null);
    assert.equal(d.p95IntakeMs, null);
    assert.equal(d.unsubscribeLatencyP95Ms, null);
  }
  assert.equal(m.totals.bounceRate, null);
  assert.equal(m.totals.deliveryRate, null);
  assert.equal(m.migrated.count, 4);
  const md = weeklyMarkdown(m);
  assert.match(md, /Bounce rate: no data/);
  assert.doesNotMatch(md, /NaN|undefined/);
});

test('gate rates use the sends of migrated domains even when some migrated domains have no events yet', () => {
  const m = buildDogfoodReport({ leadsRows: [row('a.com', { sent: 120, hardBounces: 1, complaints: 0 })], tenants: TENANTS, now: NOW });
  const g = m.gates[0];
  assert.equal(crit(g, 'bounce').status, 'pass');
  assert.match(crit(g, 'bounce').detail, /1 hard bounces \/ 120 sends/);
  assert.equal(crit(g, 'complaint').status, 'pass');
});

test('migrated domains: only tenants with signup and double opt-in enabled count', () => {
  const m = buildDogfoodReport({ leadsRows: [row('x.org')], tenants: [tenant('a.com'), tenant('b.com', false), { app: 'c', content: { domain: 'c.com' } }], now: NOW });
  assert.deepEqual(m.migrated, { count: 1, domains: ['a.com'] });
  assert.equal(m.domains.find((d) => d.domain === 'x.org').migrated, false);
});

test('PII exclusion: addresses, names, IPs, hashes and tokens in upstream rows never reach the model, page data or roll-up', () => {
  const dirty = [
    { ...row('a.com'), email: 'person@example.com', name: 'Jane Doe', ip: '203.0.113.9', ip_hash: 'deadbeefhash', token: 'tok_secret_123' },
    { ...row('<script>alert(1)<\/script>'), email: 'x@example.com' },
    { ...row('bad domain with spaces') },
    { ...row('b.com', { sent: 'lots' }) },
  ];
  const s = sanitizeRows(dirty);
  assert.equal(s.dropped, 3);
  assert.deepEqual(Object.keys(s.rows[0]).sort(), ['complaints', 'confirmed', 'domain', 'flowErrors', 'hardBounces', 'intakeMs', 'migrated', 'pending', 'sent', 'softBounces', 'suppressed', 'unsubscribeMs', 'unsubscribed']);
  const m = buildDogfoodReport({ leadsRows: dirty, tenants: TENANTS, now: NOW });
  const all = JSON.stringify(m) + weeklyMarkdown(m);
  for (const leak of ['person@example.com', 'Jane Doe', '203.0.113.9', 'deadbeefhash', 'tok_secret_123', 'x@example.com', '<script>', 'bad domain']) assert.ok(!all.includes(leak), leak);
  assert.equal(m.droppedRows, 3);
});

test('unavailable dl-leads: error is reported and nothing is estimated', () => {
  const m = buildDogfoodReport({ leadsRows: null, leadsError: 'dl-leads /scorecard answered HTTP 500', tenants: TENANTS, now: NOW });
  assert.equal(m.source, 'unavailable');
  assert.equal(m.error, 'dl-leads /scorecard answered HTTP 500');
  assert.equal(m.totals.sent, 0);
  assert.equal(m.gates[0].pass, false);
  const bad = buildDogfoodReport({ leadsRows: { nope: true }, tenants: TENANTS, now: NOW });
  assert.match(bad.error, /did not return a list/);
});

// Gate: a passing baseline where every input is recorded.
const passRows = () => ['a.com', 'b.com', 'c.com'].map((d) => ({ ...row(d), migrated: true, firstSendAt: ago(31), unsubscribeFailures: 0 }));
const MIG = new Set(['a.com', 'b.com', 'c.com', 'd.com']);
const gate = (rows, sev1 = 0) => flowGate({ rows, migratedDomains: MIG, sev1Incidents: sev1, now: NOW.getTime() });

test('gate: passes only when all five criteria pass', () => {
  const g = gate(passRows());
  assert.equal(g.pass, true);
  assert.deepEqual(g.criteria.map((c) => c.status), ['pass', 'pass', 'pass', 'pass', 'pass']);
});

test('gate days/domains: 29 days fails, 30 days passes; 2 mature domains fail, 3 pass', () => {
  const r29 = passRows().map((r) => ({ ...r, firstSendAt: ago(29) }));
  assert.equal(crit(gate(r29), 'days').status, 'fail');
  assert.equal(gate(r29).pass, false);
  const r30 = passRows().map((r) => ({ ...r, firstSendAt: ago(30) }));
  assert.equal(crit(gate(r30), 'days').status, 'pass');
  const two = passRows(); two[2].firstSendAt = ago(10);
  assert.equal(crit(gate(two), 'days').status, 'fail');
  assert.match(crit(gate(two), 'days').detail, /^2 of 3 domains/);
  const undated = passRows().map(({ firstSendAt, ...r }) => r);
  assert.equal(crit(gate(undated), 'days').status, 'unknown');
  assert.equal(gate(undated).pass, false);
});

test('gate bounce: 2% fails, just under 2% passes, no sends is not enough data', () => {
  const at = passRows(); for (const r of at) r.hardBounces = 0; at[0].hardBounces = 60; // 50 / 3000 = 1.67%; make it exactly 2%: 60/3000
  at[0].hardBounces = 60;
  assert.equal(crit(gate(at), 'bounce').status, 'fail');
  const under = passRows().map((r) => ({ ...r, hardBounces: 0 })); under[0].hardBounces = 59;
  assert.equal(crit(gate(under), 'bounce').status, 'pass');
  const none = passRows().map((r) => ({ ...r, sent: 0, hardBounces: 0 }));
  assert.equal(crit(gate(none), 'bounce').status, 'unknown');
});

test('gate complaint: 0.1% fails, just under passes', () => {
  const at = passRows(); at[1].complaints = 3; // 3/3000 = 0.1%
  assert.equal(crit(gate(at), 'complaint').status, 'fail');
  assert.equal(gate(at).pass, false);
  const under = passRows(); under[1].complaints = 2;
  assert.equal(crit(gate(under), 'complaint').status, 'pass');
});

test('gate unsubscribe failures: >0 fails, 0 passes, not recorded is unknown and cannot pass', () => {
  const f = passRows(); f[0].unsubscribeFailures = 1;
  assert.equal(crit(gate(f), 'unsubscribe').status, 'fail');
  assert.equal(crit(gate(passRows()), 'unsubscribe').status, 'pass');
  const nr = passRows().map(({ unsubscribeFailures, ...r }) => r);
  assert.equal(crit(gate(nr), 'unsubscribe').status, 'unknown');
  assert.equal(gate(nr).pass, false);
});

test('gate Sev-1: >0 fails, 0 passes, no record is unknown and cannot pass', () => {
  assert.equal(crit(gate(passRows(), 1), 'sev1').status, 'fail');
  assert.equal(gate(passRows(), 1).pass, false);
  assert.equal(crit(gate(passRows(), 0), 'sev1').status, 'pass');
  const g = flowGate({ rows: passRows(), migratedDomains: MIG, now: NOW.getTime() });
  assert.equal(crit(g, 'sev1').status, 'unknown');
  assert.equal(g.pass, false);
});

test('gate: non-migrated domains do not count toward the gate', () => {
  const rows = [...passRows().slice(0, 2), { ...row('other.org'), migrated: false, firstSendAt: ago(90), unsubscribeFailures: 0 }];
  assert.equal(crit(gate(rows), 'days').status, 'fail');
});

test('dogfood issues: counts cards tagged source: dogfood, opened and closed', () => {
  const boards = [
    { app: 'greenput', pm: { project: { backlog: [{ id: 'T32', title: 'counters', status: 'done', props: { why: 'source: dogfood (duganlabs brief F25)' } }, { id: 'T1', title: 'other', status: 'done', props: {} }] } } },
    { app: 'basenative', pm: { project: { backlog: [{ id: 'T9', title: 'gap', status: 'accepted', props: { source: 'dogfood' } }] } } },
  ];
  const d = dogfoodIssues(boards);
  assert.equal(d.opened, 2);
  assert.equal(d.closed, 1);
  assert.deepEqual(d.items.map((i) => i.board + '/' + i.id), ['greenput/T32', 'basenative/T9']);
});

// ---- route and auth, on the real duganlabs Worker ----
const LEADS_ROWS = [
  { ...row('greenput.com'), email: 'leak@example.com' },
  row('duganlabs.com', { sent: 0, pending: 0, confirmed: 0, hardBounces: 0, complaints: 0, flowErrors: 0, intakeMs: [], unsubscribeMs: [] }),
];
function envWith(rows = LEADS_ROWS, status = 200) {
  const calls = [];
  return {
    calls,
    env: {
      OWNER_AUTH_SECRET: 'unit-test-secret-value-1234567890',
      OWNER_EMAILS: 'owner@example.org',
      TEST_OWNER_EMAILS: 'svc-test-owner@example.org',
      LEADS: { fetch: async (u) => { calls.push(String(u)); if (!String(u).startsWith('https://leads.internal/scorecard')) return new Response(JSON.stringify({ leads: [], stats: { total: 3, last7: 1, last1: 0, sources: 0 }, sourceList: [] })); return new Response(JSON.stringify(rows), { status, headers: { 'content-type': 'application/json' } }); } },
      UPSTREAM_DUGANLABS: { fetch: async () => new Response('LEGACY') },
    },
  };
}
const loadWorker = async () => (await import('../../../services/tenant-site/src/private-hosts.js')).getPrivateHandler('duganlabs');
const cookieFor = async (email, env) => OWNER_SESSION_COOKIE + '=' + (await signOwnerSession(email, env.OWNER_AUTH_SECRET));
const PII = [/leak@example\.com/, /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[a-z]{2,}/, /\b\d{1,3}(?:\.\d{1,3}){3}\b/];

test('/scorecard signed out: GET is 302 to /login, POST is 403, and dl-leads is never called', async () => {
  const w = await loadWorker();
  for (const p of ['/scorecard', '/scorecard.json', '/scorecard.md']) {
    const { env, calls } = envWith();
    const res = await w.fetch(new Request('https://private.duganlabs.com' + p), env);
    assert.equal(res.status, 302, p);
    assert.equal(res.headers.get('location'), '/login');
    assert.equal(calls.length, 0);
  }
  const { env } = envWith();
  assert.equal((await w.fetch(new Request('https://private.duganlabs.com/scorecard', { method: 'POST', body: 'x' }), env)).status, 403);
});

test('/scorecard signed in as owner: 200 HTML with metrics, gate breakdown and no PII; hub links to it', async () => {
  const w = await loadWorker();
  const { env, calls } = envWith();
  const cookie = await cookieFor('owner@example.org', env);
  const res = await w.fetch(new Request('https://private.duganlabs.com/scorecard', { headers: { cookie } }), env);
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type'), /text\/html/);
  assert.match(res.headers.get('cache-control'), /no-store/);
  assert.match(res.headers.get('content-security-policy'), /script-src 'nonce-/);
  const body = await res.text();
  assert.match(body, /<h1>Email subscription scorecard<\/h1>/);
  assert.match(body, /id="record-greenput.com"/);
  assert.match(body, /<strong>Not passed/);
  for (const id of ['days', 'bounce', 'complaint', 'unsubscribe', 'sev1']) assert.match(body, new RegExp('data-criterion="' + id + '"'));
  assert.match(body, /Migrated domains<\/dt><dd>11 \/ 11/);
  for (const re of PII) assert.doesNotMatch(body, re);
  assert.ok(calls.some((u) => u === 'https://leads.internal/scorecard'));
  const hub = await w.fetch(new Request('https://private.duganlabs.com/', { headers: { cookie } }), env);
  assert.match(await hub.text(), /href="\/scorecard"/);
});

test('/scorecard signed in as svc-test-owner (read-only reader): 200 on HTML, JSON and Markdown, no PII', async () => {
  const w = await loadWorker();
  const { env } = envWith();
  const cookie = await cookieFor('svc-test-owner@example.org', env);
  for (const [p, type] of [['/scorecard', /text\/html/], ['/scorecard.json', /application\/json/], ['/scorecard.md', /text\/markdown/]]) {
    const res = await w.fetch(new Request('https://private.duganlabs.com' + p, { headers: { cookie } }), env);
    assert.equal(res.status, 200, p);
    assert.match(res.headers.get('content-type'), type);
    const body = await res.text();
    assert.doesNotMatch(body, /href="\/pm\/ei"/);
    for (const re of PII) assert.doesNotMatch(body, re, p);
  }
  const j = await (await w.fetch(new Request('https://private.duganlabs.com/scorecard.json', { headers: { cookie } }), env)).json();
  assert.equal(j.gates[0].flow, 'email-subscribe');
  assert.equal(j.migrated.count, 11);
  assert.equal(j.domains.find((d) => d.domain === 'greenput.com').sent, 1000);
  assert.equal((await w.fetch(new Request('https://private.duganlabs.com/scorecard', { method: 'POST', headers: { cookie }, body: 'x' }), env)).status, 403, 'read-only reader cannot POST');
  const head = await w.fetch(new Request('https://private.duganlabs.com/scorecard', { method: 'HEAD', headers: { cookie } }), env);
  assert.equal(head.status, 200);
  assert.equal(await head.text(), '');
});

test('/scorecard when dl-leads fails: 200 with an honest unavailable notice', async () => {
  const w = await loadWorker();
  const { env } = envWith({}, 500);
  const cookie = await cookieFor('owner@example.org', env);
  const res = await w.fetch(new Request('https://private.duganlabs.com/scorecard', { headers: { cookie } }), env);
  assert.equal(res.status, 200);
  assert.match(await res.text(), /Counters unavailable: dl-leads \/scorecard answered HTTP 500/);
});

test('/scorecard is not served on the public apex, and /pm still works behind the gate', async () => {
  const w = await loadWorker();
  const { env } = envWith();
  const cookie = await cookieFor('owner@example.org', env);
  const apex = await w.fetch(new Request('https://duganlabs.com/scorecard', { headers: { cookie } }), env);
  assert.notEqual(apex.status, 200);
  assert.doesNotMatch(await apex.text(), /Email subscription scorecard/);
  const pm = await w.fetch(new Request('https://private.duganlabs.com/pm', { headers: { cookie } }), env);
  assert.equal(pm.status, 200);
  const legacy = await w.fetch(new Request('https://private.duganlabs.com/site', { headers: { cookie } }), env);
  assert.equal(await legacy.text(), 'LEGACY');
});

// greenput T418923: the duganlabs T27 gate reads firstSendAt / unsubscribeFailures from dl-leads rows and the flow-wide
// Sev-1 and unsubscribe failure totals from the dl-leads /scorecard response headers.
import { fetchLeadsScorecard } from '../src/scorecard.js';

const NEW_ROWS = ['a.com', 'b.com', 'c.com'].map((d) => ({ ...row(d), firstSendAt: ago(31), unsubscribeFailures: 0 }));
const bind = (body, headers = {}, status = 200) => ({ LEADS: { fetch: async () => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } }) } });
const report = async (env, extra = {}) => {
  const f = await fetchLeadsScorecard(env);
  return buildDogfoodReport({ leadsRows: f.rows, leadsError: f.error, tenants: TENANTS, sev1Incidents: f.sev1Incidents ?? null, unsubscribeFailures: f.unsubscribeFailures ?? null, now: NOW, ...extra });
};

test('T418923: fetchLeadsScorecard reads the flow-wide headers; absent or malformed headers mean not recorded', async () => {
  const f = await fetchLeadsScorecard(bind(NEW_ROWS, { 'x-dl-sev1-incidents': '2', 'x-dl-unsubscribe-failures': '0' }));
  assert.equal(f.sev1Incidents, 2);
  assert.equal(f.unsubscribeFailures, 0);
  const old = await fetchLeadsScorecard(bind(NEW_ROWS));
  assert.equal(old.sev1Incidents, null);
  assert.equal(old.unsubscribeFailures, null);
  const bad = await fetchLeadsScorecard(bind(NEW_ROWS, { 'x-dl-sev1-incidents': 'lots', 'x-dl-unsubscribe-failures': '-1' }));
  assert.equal(bad.sev1Incidents, null);
  assert.equal(bad.unsubscribeFailures, null);
});

test('T418923: new dl-leads output lets all three previously unknown gate checks pass', async () => {
  const m = await report(bind(NEW_ROWS, { 'x-dl-sev1-incidents': '0', 'x-dl-unsubscribe-failures': '0' }));
  assert.equal(m.error, null);
  for (const id of ['days', 'unsubscribe', 'sev1']) assert.equal(crit(m.gates[0], id).status, 'pass', id);
  assert.equal(m.gates[0].pass, true);
  assert.equal(m.totals.unsubscribeFailures, 0);
  assert.equal(m.domains.find((d) => d.domain === 'a.com').firstSendAt, ago(31));
});

test('T418923: recorded failures and Sev-1 incidents fail their checks', async () => {
  const rows = NEW_ROWS.map((r, i) => (i === 0 ? { ...r, unsubscribeFailures: 2 } : r));
  const m = await report(bind(rows, { 'x-dl-sev1-incidents': '1', 'x-dl-unsubscribe-failures': '2' }));
  assert.equal(crit(m.gates[0], 'unsubscribe').status, 'fail');
  assert.equal(crit(m.gates[0], 'sev1').status, 'fail');
  assert.equal(m.gates[0].pass, false);
  const young = await report(bind(NEW_ROWS.map((r) => ({ ...r, firstSendAt: ago(5) })), { 'x-dl-sev1-incidents': '0', 'x-dl-unsubscribe-failures': '0' }));
  assert.equal(crit(young.gates[0], 'days').status, 'fail');
});

test('T418923: an unattributed unsubscribe failure (only in the flow-wide total) still fails the gate', async () => {
  const m = await report(bind(NEW_ROWS, { 'x-dl-sev1-incidents': '0', 'x-dl-unsubscribe-failures': '1' }));
  assert.equal(crit(m.gates[0], 'unsubscribe').status, 'fail');
});

test('T418923: with no dl-leads rows at all, recorded zero totals still evaluate unsubscribe and Sev-1', async () => {
  const m = await report(bind([], { 'x-dl-sev1-incidents': '0', 'x-dl-unsubscribe-failures': '0' }));
  assert.equal(crit(m.gates[0], 'unsubscribe').status, 'pass');
  assert.equal(crit(m.gates[0], 'sev1').status, 'pass');
  assert.equal(crit(m.gates[0], 'days').status, 'unknown');
});

test('T418923: older dl-leads (no new fields, no headers) keeps the three checks "Not enough data"', async () => {
  const m = await report(bind(['a.com', 'b.com', 'c.com'].map((d) => row(d))));
  for (const id of ['days', 'unsubscribe', 'sev1']) assert.equal(crit(m.gates[0], id).status, 'unknown', id);
  assert.equal(m.totals.unsubscribeFailures, null);
});

test('T418923: rows carrying firstSendAt and unsubscribeFailures still build (no unexpected-field error)', () => {
  const m = buildDogfoodReport({ leadsRows: NEW_ROWS, tenants: TENANTS, now: NOW });
  assert.equal(m.error, null);
  assert.equal(m.domains.find((d) => d.domain === 'a.com').sent, 1000);
  assert.equal(crit(m.gates[0], 'unsubscribe').status, 'pass'); // per-domain counts, no header needed
});

test('private navigation follows the owner route and never advertises EI to a reader or another tenant', async()=>{
  const w=await loadWorker();
  const {env}=envWith();
  const owner=await cookieFor('owner@example.org',env);
  const reader=await cookieFor('svc-test-owner@example.org',env);
  const visit=(path,cookie)=>w.fetch(new Request('https://private.duganlabs.com'+path,{headers:{cookie}}),env);
  for(const [path,active] of [['/','/'],['/pm','/pm'],['/pm/duganlabs','/pm'],['/pm/duganlabs/briefs/F1','/pm'],['/scorecard','/scorecard']]){
    const res=await visit(path,owner);
    assert.equal(res.status,200,path);
    const page=await res.text();
    const nav=page.match(/<nav data-bn="owner-navigation"[^>]*>(.*?)<\/nav>/s)?.[1];
    assert.ok(nav,path);
    for(const label of ['Hub','PM Boards','Experience Intelligence','Email scorecard']) assert.ok(nav.includes(label));
    assert.ok(nav.includes('href="'+active+'" aria-current="'));
    assert.equal(nav.match(/aria-current=/g).length,1);
    assert.doesNotMatch(await (await visit(path,reader)).text(),/href="\/pm\/ei"/);
  }
  const {getPrivateHandler}=await import('../../../services/tenant-site/src/private-hosts.js');
  const other=getPrivateHandler('basenative');
  const response=await other.fetch(new Request('https://private.basenative.com/pm',{headers:{cookie:owner}}),env);
  assert.doesNotMatch(await response.text(),/href="\/pm\/ei"|data-bn="owner-navigation"/);
});
