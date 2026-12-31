import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { signOwnerSession, OWNER_SESSION_COOKIE } from '../../basenative/src/auth/webauthn.js';
import { createPrivateGate } from '../../basenative/src/auth/gate.js';
import { createTenant as createSite } from '../../greenput/src/tenant.js';
import { loadPm } from '../src/model.js';
import { buildPortfolio, portfolioUpstream, priorityRank, boardHref, PORTFOLIO_LINK } from '../src/portfolio.js';
import { product, board, brief } from './fixtures.mjs';
import { verify } from '../../../tools/pm/verify-t7-portfolio.mjs';
import { deliveryView } from '../src/intelligence.js';

test('owner delivery preserves a failed preflight and a verified retry for one source and counts a serving deployment once',()=>{
  const event={source:'a'.repeat(40),recordedAt:'2026-12-31T01:26:16Z',build:'12',attempt:'1'};
  const item={name:'gp-tenant-site',status:'verified',deployment:'same-deployment',leadSeconds:314};
  const {groups,sidebarGroups}=deliveryView([
    {...event,promotion:'124',items:[item],recovered:true},
    {...event,promotion:'123',items:[item]},
    {...event,promotion:'122',items:[{name:item.name,status:'failed'}],content:{duganlabs:1}},
  ]).state;
  assert.deepEqual(groups[0].items.map(i=>i.title),['gp-tenant-site · verified','gp-tenant-site · verified','gp-tenant-site · failed']);
  assert.match(groups[0].items[2].href,/runs\/122$/);
  assert.match(groups[0].items[0].detail,/content revision unknown/);
  assert.match(sidebarGroups[1].items[0].detail,/Revision 1 · 2026-12-31/);
  assert.match(sidebarGroups[0].items[1].detail,/^1 distinct/);
  assert.equal(sidebarGroups[0].items[2].detail,'5m 14s · 1 matched');
});

const content = { name: 'Demo', domain: 'demo.com', source: 'demo', status: 'coming-soon', headline: 'Hello', idea: 'An idea.', theme: { accent: '#2255aa' } };
const env = { OWNER_AUTH_SECRET: 'unit-test-secret-value-1234567890', OWNER_EMAILS: 'owner@example.org', LEADS: { fetch: async () => new Response(JSON.stringify({ leads: [], stats: { total: 3, last7: 1, last1: 0, sources: 0 }, sourceList: [] })) } };
const cookie = async () => OWNER_SESSION_COOKIE + '=' + (await signOwnerSession('owner@example.org', env.OWNER_AUTH_SECRET));
const mk = (app, b = board) => loadPm({ app, product, board: b, briefs: { 'F1-thing.md': brief } });
const withPriority = board.replace('- T1 — Build it\n', '- T1 — Build it\n  - priority: P1\n  - epic: E1\n');
const epics = [{ id: 'E1', kind: 'epic', status: 'accepted', title: 'Epic one', props: { apps: 'all', priority: 'P0' } }];
const apps = [
  { app: 'beta', content: { name: 'Beta', domain: 'beta.com', brand: { mark: 'no-such-mark' } }, pm: mk('beta') },
  { app: 'demo', content, pm: mk('demo', withPriority) },
  { app: 'alpha', content: { name: 'Alpha', domain: 'alpha.com' }, pm: mk('alpha', withPriority), mount: '/owner' },
];
const NOW = new Date('2026-12-14T17:41:00-08:00');

test('priorityRank: P0 is highest, anything else is last', () => {
  assert.deepEqual(['P0', 'p2', 'P10', '', 'x', undefined].map(priorityRank), [0, 2, 10, 99, 99, 99]);
});

test('boardHref: this host app stays on /pm/<app>, others open their private host', () => {
  assert.equal(boardHref({ app: 'demo', domain: 'demo.com' }, 'demo'), '/pm/demo');
  assert.equal(boardHref({ app: 'beta', domain: 'beta.com' }, 'demo'), 'https://private.beta.com/pm');
  assert.equal(boardHref({ app: 'alpha', domain: 'alpha.com', mount: '/owner' }, 'demo'), 'https://private.alpha.com/owner/pm');
});

test('buildPortfolio: distinct lifecycle counts per app, sorted by highest open priority then name, epics rolled up like the root board', () => {
  const m = buildPortfolio({ apps, epics, own: 'demo', now: NOW });
  assert.deepEqual(m.columns, ['Backlog', 'Ready', 'In Progress', 'Blocked', 'Review', 'Done', 'Dropped']);
  assert.deepEqual(m.apps.map((a) => a.app), ['alpha', 'demo', 'beta']);
  assert.deepEqual(m.apps.map((a) => a.openPriority), ['P1', 'P1', '']);
  assert.deepEqual(m.apps[0].columns, { Backlog: 1, Ready: 1, 'In Progress': 0, Blocked: 1, Review: 1, Done: 1, Dropped: 0 });
  assert.equal(m.apps[0].href, 'https://private.alpha.com/owner/pm');
  assert.equal(m.apps[1].href, '/pm/demo');
  assert.deepEqual(m.apps[0].work.map((w) => w.id), ['T4', 'T1', 'T3', 'T2']);
  assert.equal(m.apps[0].briefs[0].id, 'F1');
  assert.deepEqual(m.apps[0].briefs[0].acceptance, { done: 1, total: 2 });
  assert.deepEqual(m.epics, [{ id: 'E1', title: 'Epic one', status: 'accepted', apps: 'all', priority: 'P0', cards: { done: 0, dropped: 0, open: 2, total: 2 }, openBriefs: 0, briefs: [] }]);
  assert.deepEqual(m.totals, { apps: 3, failed: 0, Backlog: 3, Ready: 3, 'In Progress': 0, Blocked: 3, Review: 3, Done: 3, Dropped: 0, open: 12, active: 6, openBriefs: 3 });
  assert.equal(m.generatedAt, '2026-12-15T01:41:00.000Z');
});

test('a board that fails to load becomes an error tile; the other tiles and the page still render', async () => {
  const broken = [...apps, { app: 'zed', content: { name: 'Zed', domain: 'zed.com' }, pm: { app: 'zed', project: {} } }, { app: 'nul', content: { name: 'Nul', domain: 'nul.com' }, pm: null }];
  const m = buildPortfolio({ apps: broken, epics, own: 'demo', now: NOW });
  assert.equal(m.totals.failed, 2);
  assert.equal(m.apps.length, 5);
  const bad = m.apps.find((a) => a.app === 'zed');
  assert.match(bad.error, /^Board data could not be read/);
  assert.equal(bad.columns, null);
  assert.deepEqual(m.epics[0].cards, { done: 0, dropped: 0, open: 2, total: 2 }, 'broken boards add nothing to the epic rollup');
  const up = portfolioUpstream({ content, apps: broken, epics, own: 'demo' });
  const res = await up(new Request('https://private.demo.com/pm'), env, { email: 'owner@example.org' });
  assert.equal(res.status, 200);
  const html = await res.text();
  assert.equal((html.match(/class="tile-err" role="alert"/g) ?? []).length, 2);
  assert.match(html, /<li class="tile" data-app="zed">/);
  assert.match(html, /<li class="tile" data-app="alpha">/);
  assert.match(html, /<dt>Review<\/dt><dd>1<\/dd>/);
});

test('portfolioUpstream: read-only, nonce CSP, no style attributes, PT time, own board under /pm/<own>, rest goes to next', async () => {
  const seen = [];
  const next = async (req) => { seen.push(new URL(req.url).pathname); return new Response('NEXT'); };
  const up = portfolioUpstream({ content, apps, epics, own: 'demo', next });
  const who = { email: 'owner@example.org' };
  const res = await up(new Request('https://private.demo.com/pm'), env, who);
  const html = await res.text();
  assert.equal(res.headers.get('cache-control'), 'private, no-store');
  assert.match(res.headers.get('x-robots-tag'), /noindex/);
  assert.match(res.headers.get('content-security-policy'), /style-src 'nonce-[^']+'/);
  assert.match(html, /<h1>Portfolio<\/h1>/);
  assert.doesNotMatch(html, /\sstyle=/);
  assert.match(html, /Board source time unavailable/);
  assert.match(html, /Tenant release receipt unavailable/);
  assert.doesNotMatch(html, /Rendered <time/);
  assert.match(html, /href="\/pm\/demo"/);
  assert.match(html, /href="\/pm\/demo\/briefs\/F1"/);
  assert.match(html, /href="https:\/\/private\.alpha\.com\/owner\/pm"/);
  assert.equal((await (await up(new Request('https://private.demo.com/pm.json'), env, who)).json()).apps.length, 3);
  assert.equal((await up(new Request('https://private.demo.com/pm/demo'), env, who)).status, 200);
  assert.equal((await up(new Request('https://private.demo.com/pm/demo.json'), env, who)).status, 200);
  assert.equal((await up(new Request('https://private.demo.com/pm/demo/briefs/F1'), env, who)).status, 200);
  assert.equal(seen.length, 0);
  const post = await up(new Request('https://private.demo.com/pm', { method: 'POST', body: 'x' }), env, who);
  assert.equal(post.status, 405);
  assert.equal(post.headers.get('allow'), 'GET, HEAD');
  for (const path of ['/pm/other', '/pm-old', '/pm/demo2', '/docs', '/pm/demo/briefs/F99x/y']) {
    assert.equal(await (await up(new Request('https://private.demo.com' + path), env, who)).text() === 'NEXT', path !== '/pm/demo/briefs/F99x/y' || seen.at(-1) === path, path);
  }
  assert.deepEqual(seen.slice(0, 4), ['/pm/other', '/pm-old', '/pm/demo2', '/docs']);
});

test('behind createPrivateGate: signed out is 302 /login with no upstream call; signed in sees the portfolio; apex is not the portfolio', async () => {
  const calls = [];
  const site = createSite(content, undefined, { links: [PORTFOLIO_LINK] });
  const next = async (req) => { calls.push(new URL(req.url).pathname); return new Response('LEGACY'); };
  const gate = createPrivateGate(site, { domain: 'demo.com', upstream: portfolioUpstream({ content, apps, epics, own: 'demo', next }) });
  for (const path of ['/pm', '/pm.json', '/pm/demo', '/pm/demo/briefs/F1']) {
    const res = await gate.fetch(new Request('https://private.demo.com' + path), env);
    assert.equal(res.status, 302, path);
    assert.equal(res.headers.get('location'), '/login');
  }
  assert.equal((await gate.fetch(new Request('https://private.demo.com/pm', { method: 'POST', body: 'x' }), env)).status, 403);
  assert.equal(calls.length, 0);
  const c = await cookie();
  const ok = await gate.fetch(new Request('https://private.demo.com/pm', { headers: { cookie: c } }), env);
  assert.equal(ok.status, 200);
  assert.match(await ok.text(), /<li class="tile" data-app="alpha">/);
  assert.equal(await (await gate.fetch(new Request('https://private.demo.com/docs', { headers: { cookie: c } }), env)).text(), 'LEGACY');
  const apex = await gate.fetch(new Request('https://demo.com/pm', { headers: { cookie: c } }), env);
  assert.notEqual(apex.status, 200);
  assert.doesNotMatch(await apex.text(), /Portfolio|data-app/);
  const hub = await gate.fetch(new Request('https://private.demo.com/', { headers: { cookie: c } }), env);
  assert.match(await hub.text(), /href="\/pm"/);
});

test('receipt freshness is independent of source and ignores unrelated, held and mismatched events',async t=>{
  const db = new DatabaseSync(':memory:');
  t.after(()=>db.close());
  db.exec('CREATE TABLE ei_receipt(event_id,source,recorded_at,payload); CREATE TABLE ei_source(source)');
  const source = 'b'.repeat(40);
  db.prepare('INSERT INTO ei_source VALUES(?)').run(source);
  const emit = (day,name,status,revision=source) => db.prepare('INSERT INTO ei_receipt VALUES(?,?,?,?)')
    .run(day,source,'2026-12-0'+day+'T16:00:00Z',JSON.stringify({source:revision,promotion:day,
      items:[{name,status,version:'worker',deployment:'one'}]}));
  emit(1,'gp-tenant-site','verified');
  emit(2,'gp-tenant-site','held');
  emit(3,'greenput-app','verified');
  emit(4,'gp-tenant-site','verified','c'.repeat(40));
  const DB={prepare:sql=>({first:()=>db.prepare(sql).get()})};
  const pm=mk('duganlabs');
  pm.snapshot={revision:'a'.repeat(40),at:'2026-12-05T15:30:00Z'};
  const app={app:pm.app,pm,content:{...content,domain:'duganlabs.com'}};
  const up=portfolioUpstream({content:app.content,apps:[app]});
  const request=new Request('https://private.duganlabs.com/pm');
  const body=await (await up(request,{DB},{role:'owner'})).text();
  assert.match(body,/aaaaaaaa/);
  assert.match(body,/bbbbbbbb/);
  assert.match(body,/Different source revisions/);
  assert.match(body,/2026-12-01T16:00:00Z/);
  assert.doesNotMatch(await (await up(request,{DB},{})).text(),/bbbbbbbb/);
  db.exec('DROP TABLE ei_receipt');
  assert.match(await (await up(request,{DB},{role:'owner'})).text(),/Tenant release receipt unavailable/);
});

test('portfolioUpstream needs content and apps', () => {
  assert.throws(() => portfolioUpstream({ content }), /needs/);
  assert.throws(() => portfolioUpstream({ content, apps: [] }), /needs/);
});

test('the real duganlabs Worker meets every offline-checkable AC of duganlabs T7 against the real boards (tools/pm/verify-t7-portfolio.mjs)', async () => {
  const results = await verify();
  const failed = results.filter((r) => r.ok === false);
  assert.deepEqual(failed, [], failed.map((r) => r.ac + ': ' + r.detail).join('\n'));
  assert.ok(results.filter((r) => r.ok === true).length >= 8);
  assert.equal(results.find((r) => /Lighthouse/.test(r.ac)).ok, null, 'Lighthouse is never reported as met offline');
});
