import test from 'node:test';
import assert from 'node:assert/strict';
import { gzipSync } from 'node:zlib';
import { TENANT_EXPERIENCES } from '@duganlabs/greenput/experiences';
import { engineeringBoardsFor } from '../src/private-hosts.js';
import { engineeringProjects } from '../src/engineering.js';
import { d1 } from '../../leads/test/_d1.mjs';
import { buildSeedSql } from '../../../tools/greenput/seed-all-domains.mjs';
import { signOwnerSession, OWNER_SESSION_COOKIE } from '@duganlabs/basenative';
import { createTenantSiteWorker } from '../src/index.js';

async function fixture(t) {
  const { db, DB } = d1();
  t.after(() => db.close());
  db.exec(buildSeedSql());
  t.mock.method(globalThis, 'fetch', () => assert.fail('unexpected network request'));
  const env = {
    DB, OWNER_AUTH_SECRET: crypto.randomUUID(), OWNER_EMAILS: 'owner@example.com,other@example.com',
    TEST_OWNER_EMAILS: 'reader@example.com', GREENPUT_OWNER_ID: 'synthetic-owner', GREENPUT_ENGINEERING_ENABLED: 'true',
  };
  const worker = createTenantSiteWorker();
  const signed = async (email) => OWNER_SESSION_COOKIE + '=' + await signOwnerSession(email, env.OWNER_AUTH_SECRET);
  const owner = await signed('owner@example.com');
  const run = (url, init) => worker.fetch(new Request('https://' + url, init), env);
  const get = (host, cookie = owner) => run(host, { headers: { cookie } });
  return { run, get, owner, signed, db, env };
}

// The shared footer owns the theme switch. The engineering workspace
// itself is read-only, including long archived boards.
function readOnly(html) {
  const main = html.match(/<main\b[\s\S]+?<\/main>/)?.[0];
  assert.ok(main);
  assert.doesNotMatch(main, /<form|<script|<button|<input|<textarea|<select/);
  assert.doesNotMatch(html, /<form|href="https:\/\/github|owner@example.com/);
  assert.match(html, /Engineering · Read only/);
  return main;
}

const portfolio = 'admin.duganlabs.com/projects';

test('repository boards require the verified primary owner and a matching tenant', async (t) => {
  const { get, signed, env } = await fixture(t);
  const secondary = await signed('other@example.com');
  for (const host of [portfolio, 'admin.basenative.com/projects']) {
    assert.equal((await get(host, '')).status, 403);
    assert.equal((await get(host, await signed('reader@example.com'))).status, 403);
    assert.equal((await get(host, secondary)).status, 403);
  }
  const owner = {
    verified: true, owner: true, subject: env.GREENPUT_OWNER_ID,
    memberships: [{ siteId: 'duganlabs', role: 'owner', active: true }],
  };
  const scope = principal => engineeringBoardsFor(TENANT_EXPERIENCES.duganlabs, principal, env.GREENPUT_OWNER_ID);
  assert.equal(scope({ ...owner, verified: false }), null);
  assert.equal(scope({ ...owner, owner: false }), null);
  assert.equal(scope({ ...owner, subject: 'other' }), null);
  assert.equal(scope({ ...owner, memberships: [] }), null);
  assert.ok(Object.isFrozen(scope(owner)));
  delete env.GREENPUT_OWNER_ID;
  assert.equal((await get(portfolio)).status, 403);
});

test('the opt-in binds read-only projects to the exact registered application and published site', async t => {
  const { get, run, env, owner, db } = await fixture(t);
  const changes = () => db.prepare('SELECT total_changes() AS n').get().n;
  const before = changes();
  delete env.GREENPUT_ENGINEERING_ENABLED;
  assert.equal((await get(portfolio)).status, 404);
  env.GREENPUT_ENGINEERING_ENABLED = 'true';
  for (const host of ['admin.duganlabs.com:8443', 'app.greenput.com', 'admin.example.org']) {
    assert.equal((await get(host + '/projects')).status, 404);
  }
  const response = await get(portfolio);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('set-cookie'), null);
  assert.doesNotMatch(await response.text(), /href="\/operations"/);
  const task = portfolio + '?board=greenput&task=T940202';
  assert.doesNotMatch(await (await get(task)).text(), /href="\/operations"/);
  env.STUDIO_OPERATIONS_ENABLED = 'true';
  for (const path of [portfolio, task]) assert.match(await (await get(path)).text(), /href="\/operations"/);
  assert.doesNotMatch(await (await get('admin.greenput.com/projects?task=T940202')).text(), /href="\/operations"/);
  for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
    assert.equal((await run(task, { method, headers: { cookie: owner } })).status, 405);
  }
  assert.equal(changes(), before);
  db.prepare('UPDATE tenant_hostnames SET hostname=? WHERE hostname=?').run('offline.example.org', 'duganlabs.com');
  assert.equal((await get(portfolio)).status, 404);
  assert.equal((await get('admin.greenput.com/projects')).status, 200);
  delete env.DB;
  const fetch = t.mock.fn();
  env.LEADS = { fetch };
  assert.equal((await get(portfolio)).status, 503);
  assert.equal(fetch.mock.callCount(), 0);
});

test('portfolio links to all generated boards and preserves the authenticated original boards', async (t) => {
  const { get, run, owner } = await fixture(t);
  const list = await get(portfolio);
  assert.equal(list.status, 200);
  assert.match(list.headers.get('cache-control'), /private, no-store/);
  assert.match(list.headers.get('x-robots-tag'), /noindex/);
  assert.equal(list.headers.get('referrer-policy'), 'same-origin');
  const body = await list.text();
  assert.match(body, /<h1>Engineering portfolio<\/h1>/);
  readOnly(body);
  const head = await run(portfolio, { headers: { cookie: owner }, method: 'HEAD' });
  assert.equal(head.status, 200);
  assert.equal(await head.text(), '');
  for (const tenant of Object.values(TENANT_EXPERIENCES)) {
    const product = portfolio + '?board=' + tenant.siteId;
    assert.ok(body.includes('href="/projects?board=' + tenant.siteId + '"'));
    const row = await get(product);
    assert.equal(row.status, 200, product);
    const open = await row.text();
    const archive = await (await get(product + '&view=closed')).text();
    assert.match(archive, /<h2>Done<\/h2>/);
    assert.doesNotMatch(open, /<h2>(Done|Dropped)<\/h2>/);
    const { default: board } = await import('../../../apps/' + tenant.siteId + '/pm/pm.generated.js');
    assert.equal(archive.includes('<h2>Dropped</h2>'), board.project.backlog.some(c => c.status === 'dropped'));
    assert.ok(gzipSync(archive).byteLength < 35 * 1024);
    readOnly(open);
    readOnly(archive);
    for (const name of ['roadmap', 'briefs']) {
      const response = await get(product + '&view=' + name);
      assert.equal(response.status, 200, product);
      const html = await response.text();
      assert.ok(gzipSync(html).byteLength < 35 * 1024);
      readOnly(html);
      if (name === 'briefs') {
        const href = html.match(/href="(\/projects\?board=[^"]+&amp;brief=F\d+)"/)?.[1];
        assert.ok(href?.startsWith('/projects?board=' + tenant.siteId + '&amp;'), tenant.siteId);
        const brief = await get('admin.duganlabs.com' + href.replace('&amp;', '&'));
        assert.equal(brief.status, 200);
        assert.match(await brief.text(), /<h2>Acceptance criteria<\/h2>/);
      }
    }
    const original = open.match(/href="https:\/\/(private\.[^"]+\/pm(?:\/duganlabs)?)"/)?.[1];
    assert.ok(original?.startsWith('private.' + tenant.domain + '/'), tenant.siteId);
    assert.equal((await get(original)).status, 200, original);
    if (tenant.siteId === 'duganlabs' || tenant.projectMode !== 'engineering') continue;
    const path = 'admin.' + tenant.domain + '/projects';
    const single = await get(path);
    assert.equal(single.status, 200, path);
    const html = await single.text();
    assert.ok(html.includes(original));
    assert.doesNotMatch(html, /\?board=|Engineering portfolio/);
    assert.equal((await get(path + '?board=duganlabs')).status, 404);
  }
});

test('engineering board rejects unrecognized filters and mutations', async (t) => {
  const { run, get, owner } = await fixture(t);
  for (const suffix of ['?board=unknown', '?view=closed', '?board=greenput&board=duganlabs',
    '?board=greenput&view=draft', '?owner=true', '?board=greenput&view=closed&view=briefs',
    '?board=greenput&brief=F41&task=T940203', '?board=greenput&task=T940203&task=T940203',
    '?board=greenput&brief=', '?board=greenput&task=duganlabs/T940301', '?board=greenput&task=T940301']) {
    assert.equal((await get(portfolio + suffix)).status, 404);
  }
  assert.equal((await run(portfolio, { method: 'POST', headers: { cookie: owner } })).status, 405);
  assert.equal((await get('admin.duganlabs.com/api/projects')).status, 404);
  assert.equal((await get('admin.hipowerinc.com/projects')).status, 404);
});

test('tasks lead to dependencies and acceptance within the same read-only scope', async (t) => {
  const { get, signed } = await fixture(t);
  const secondary = await signed('other@example.com');
  for (const base of ['admin.greenput.com/projects?', portfolio + '?board=greenput&']) {
    const prefix = base.slice(base.indexOf('/')).replace('&', '&amp;');
    const detail = base + 'task=T940203';
    assert.equal((await get(detail, secondary)).status, 403);
    const task = await (await get(detail)).text();
    assert.match(task, /<h2>Dependencies<\/h2>/);
    assert.ok(task.includes('href="' + prefix + 'task=T940202"'));
    assert.ok(task.includes('href="' + prefix + 'brief=F41"'));
    const brief = await (await get(base + 'brief=F41')).text();
    assert.match(brief, /\d+ of \d+ criteria met/);
    assert.ok(brief.includes('href="' + prefix + 'task=T940203"'));
    const past = await (await get(base + 'task=T7')).text();
    assert.match(past, /Pull requests/);
    assert.ok(past.includes('https://github.com/DuganLabs/public/pull/63'));
    assert.ok(past.includes('href="' + prefix + 'view=roadmap#R6"'));
    const roadmap = await (await get(base + 'view=roadmap')).text();
    assert.match(roadmap, /<h2 id="R6" tabindex="-1">R6 · Unified consumer identity<\/h2>/);
    assert.ok(roadmap.includes('href="' + prefix + 'task=T7"'));
    for (const html of [task, brief, past, roadmap]) readOnly(html);
  }
  assert.equal((await get('admin.greenput.com/projects?task=T940301')).status, 404);
  assert.equal((await get('admin.greenput.com/projects?task=T940203&board=greenput')).status, 404);
});

test('studio follows explicit and unique P0 dependencies in both directions, including closed work', async t => {
  const { get, signed } = await fixture(t);
  const read = async query => {
    const result = await get(portfolio + '?' + query);
    assert.equal(result.status, 200, query);
    const body = await result.text();
    assert.match(result.headers.get('cache-control'), /private, no-store/);
    assert.ok(gzipSync(body).byteLength < 35 * 1024);
    readOnly(body);
    return body;
  };
  const source = await read('board=greenput&task=T940202');
  assert.match(source, /href="\/projects\?board=duganlabs&amp;task=T940101"/);
  assert.match(source, /DuganLabs · T940101/);
  const target = await read('board=duganlabs&task=T940101');
  assert.match(target, /<h2>Depends on this task<\/h2>[\s\S]*href="\/projects\?board=greenput&amp;task=T940202"/);
  assert.match(target, /GreenPut · T940202/);
  const completed = await read('board=duganlabs&task=T904318');
  assert.match(completed, /href="\/projects\?board=basenative&amp;task=T419204"/);
  assert.match(completed, /Original board/);
  assert.match(await read('board=basenative&task=T419204'), /board=duganlabs&amp;task=T904318/);
  const brief = await read('board=duganlabs&brief=F17');
  assert.match(brief, /href="\/projects\?board=greenput&amp;brief=F7"/);
  assert.match(await read('board=greenput&brief=F7'), /board=duganlabs&amp;brief=F17/);
  assert.match(await read('board=pendingbusiness&brief=F7'), /board=greenput&amp;task=T31/);
  assert.match(await read('board=greenput&task=T940202'), /href="\/projects\?epic=E22"/);
  const epic = await read('epic=E22');
  assert.match(epic, /<h1>Epic E22<\/h1>/);
  assert.match(epic, /board=greenput&amp;task=T940203/);
  assert.match(epic, /<h2>Depends on this epic<\/h2>/);
  for (const query of ['epic=E999999','epic=E22&board=greenput','epic=E22&epic=E23','epic=T940203']) {
    assert.equal((await get(portfolio + '?' + query)).status, 404);
  }
  assert.equal((await get(portfolio + '?epic=E22', await signed('other@example.com'))).status, 403);
  assert.equal((await get('admin.greenput.com/projects?epic=E22')).status, 404);
  const product = await (await get('admin.greenput.com/projects?task=T940203')).text();
  assert.doesNotMatch(product, /\?board=|\?epic=/);
  assert.match(product, /href="\/projects\?task=T940202"/);
});

test('legacy task IDs keep local precedence and unresolved references never add reverse edges', () => {
  const card = (id, title, props = {}) => ({ id, title, status: 'done', props });
  const board = (app, ...backlog) => ({
    app, content: { name: app, domain: app + '.com' },
    pm: { app, briefs: [], product: { roadmap: [] }, project: { backlog } },
  });
  const boards = [
    board('first', card('T1', 'Local one'), card('T20', 'Main task', {
      after: 'T1, T2, T3, T99, outside/T3, T20, <unknown>',
      depends_on: 'first/T1, second/T3, second T4',
    })),
    board('second', card('T1', 'Remote one'), card('T2', 'One possible task'),
      card('T3', 'Unique target'), card('T4', 'Explicit target', { after: 'first/T20' })),
    board('third', card('T2', 'Other possible task'), card('T4', 'Ambiguous without board')),
  ];
  const snapshot = structuredClone(boards);
  const view = (query, scope = boards) =>
    engineeringProjects(scope, new URL('https://' + portfolio + '?' + query)).content.s;
  const main = view('board=first&task=T20');
  assert.match(main, /Local one/);
  assert.match(main, /Explicit target/);
  assert.doesNotMatch(main, /Remote one|possible task|Ambiguous without board|<unknown>/);
  for (const text of ['T2','T99','outside/T3','T20','&lt;unknown&gt;']) assert.ok(main.includes('<b>' + text + '</b>'));
  assert.equal(main.match(/board=first&amp;task=T1"/g).length, 1);
  assert.equal(main.match(/board=second&amp;task=T3"/g).length, 1);
  assert.match(view('board=first&task=T1'), /Main task/);
  assert.equal(view('board=second&task=T3').match(/Main task/g).length, 1);
  for (const reference of ['second&task=T1','second&task=T2','third&task=T2','third&task=T4']) {
    assert.doesNotMatch(view('board=' + reference), /Main task/);
  }
  const limited = view('board=first&task=T20', [boards[0]]);
  assert.doesNotMatch(limited, /Remote one|Unique target|Explicit target|board=second/);
  const partial = [boards[0], { app: 'second', content: boards[1].content, pm: null }];
  assert.equal(view('board=first&task=T20', partial), limited);
  assert.equal(engineeringProjects(partial, new URL('https://' + portfolio + '?board=second&task=T3')), null);
  // Even if the caller passes extra snapshots, a tenant view remains local.
  const local = engineeringProjects(boards, new URL('https://admin.first.com/projects?task=T20'));
  assert.match(local.content.s, /href="\/projects\?task=T1"/);
  assert.doesNotMatch(local.content.s, /\?board=|Remote one|Unique target|Explicit target/);
  assert.deepEqual(boards, snapshot);
});

test('owner task and brief details show scoped notes and measures as escaped, optional text', () => {
  const task = { id: 'T1', title: 'Task', status: 'review', props: { scope_note: 'Review <draft> & decide' } };
  const brief = { id: 'F1', title: 'Brief', status: 'accepted', props: {}, sections: [
    { name: 'Scope', text: 'Include <sample>' },
    { name: 'Metrics', text: '### First <review>\n\nMeasure A & B\n\n### Next review\n\nRepeat' },
    { name: 'Acceptance criteria', text: '- [ ] Retain evidence' },
  ] };
  const board = { app: 'greenput', content: { name: 'GreenPut', domain: 'greenput.com' },
    pm: { app: 'greenput', briefs: [brief], project: { backlog: [task] } } };
  const views = query => [portfolio + '?board=greenput&', 'admin.greenput.com/projects?']
    .map(base => engineeringProjects([board], new URL('https://' + base + query)).content.s);
  for (const html of views('task=T1')) {
    assert.match(html, /<b>Scope<\/b>.*Review &lt;draft&gt; &amp; decide/);
    assert.doesNotMatch(html, /<draft>|scope_note/);
  }
  for (const html of views('brief=F1')) {
    assert.match(html, /<b>Scope<\/b>.*Include &lt;sample&gt;/);
    assert.match(html, /<b>Metrics · First &lt;review&gt;<\/b>.*Measure A &amp; B/);
    assert.match(html, /<b>Metrics · Next review<\/b>.*Repeat/);
    assert.doesNotMatch(html, /###|<review>/);
    assert.match(html, /0 of 1 criteria met[\s\S]*Retain evidence/);
  }
  delete task.props.scope_note;
  brief.sections = [{ name: 'Metrics', text: '  ' }];
  for (const html of [...views('task=T1'), ...views('brief=F1')]) {
    assert.doesNotMatch(html, /<b>(Scope|Metrics)<\/b>|undefined/);
  }
});

test('task verification references stay plain text and only permit repository documentation', () => {
  const view = (doc, organization) => {
    const board = { app: 'greenput', content: { name: 'GreenPut', domain: 'greenput.com' },
      pm: { app: 'greenput', briefs: [], project: { backlog: [
        { id: 'T1', title: 'Task', status: 'review', props: { verify: 'Inspect evidence', doc } },
      ] } } };
    const path = organization ? portfolio + '?board=greenput&task=T1' : 'admin.greenput.com/projects?task=T1';
    return engineeringProjects([board], new URL('https://' + path), { showOperations: true });
  };
  for (const organization of [true, false]) {
    for (const doc of ['docs/greenput/consumer-governance.md', 'docs/architecture/ecosystem.md',
      'docs/design-system/package-guides.md', 'apps/basenative-framework/workspace/docs/api/components.md']) {
      const { content, links } = view(doc, organization);
      assert.equal(links.some(({ href }) => href === '/operations'), organization);
      assert.match(content.s, /Verification document/);
      assert.ok(content.s.includes('>' + doc + '<'));
      assert.doesNotMatch(content.s, /href="[^"]*\.md|github\.com|<form|<script|<button/);
    }
    for (const doc of ['docs/greenput/../notes.md', '/docs/greenput/notes.md', 'docs/greenput/notes.md#x',
      'docs/greenput/notes.md?x', 'docs/greenput/.hidden.md', 'docs/greenput/notes.md\n',
      'docs/greenput/%2e%2e/notes.md', 'docs/architecture/notes.txt', 'docs/greenput/notes.md<script>',
      'docs/private/notes.md', 'docs\\greenput\\notes.md', 'https://example.com/notes.md',
      'apps/other/workspace/docs/api/components.md', 'docs/greenput/' + 'x'.repeat(200) + '.md']) {
      const { content } = view(doc, organization);
      assert.match(content.s, /Inspect evidence/);
      assert.doesNotMatch(content.s, /Verification document|notes\.|<script/);
    }
  }
});

test('missing or malformed roadmap evidence preserves the authorized tasks and the empty state', () => {
  const item = { id: 'R1', title: 'Incomplete entry', status: 'accepted', props: {} };
  const board = { app: 'greenput', content: { name: 'GreenPut', domain: 'greenput.com' },
    pm: { app: 'greenput', briefs: [], project: { backlog: [
      { id: 'T1', title: 'Healthy task', status: 'review', props: { roadmap: 'R1' } },
    ] } } };
  for (const base of [portfolio + '?board=greenput&', 'admin.greenput.com/projects?']) {
    const view = query => engineeringProjects([board], new URL('https://' + base + query)).content.s;
    for (const product of [undefined, {}, { roadmap: [item, null] }, { roadmap: [item, item] },
      { roadmap: [{ ...item, props: null }] }]) {
      board.pm.product = product;
      assert.match(view('task=T1'), /Healthy task/);
      assert.doesNotMatch(view('task=T1'), /roadmap#R1/);
      const roadmap = view('view=roadmap');
      assert.match(roadmap, /Roadmap unavailable/);
      assert.doesNotMatch(roadmap, /Incomplete entry|No roadmap items recorded/);
    }
    board.pm.product = { roadmap: [] };
    assert.match(view('view=roadmap'), /No roadmap items recorded/);
    board.pm.product = { roadmap: [item] };
    assert.match(view('view=roadmap'), /Incomplete entry[\s\S]*Healthy task/);
  }
});

test('a malformed product snapshot cannot break unrelated task, brief or epic navigation', () => {
  const task = { id: 'T1', title: 'Independent task', status: 'accepted',
    props: { epic: 'E1', after: 'second/T2', brief: 'F1' } };
  const brief = { id: 'F1', title: 'Independent brief', status: 'accepted', props: { epic: 'E1' }, sections: [] };
  const first = { app: 'first', content: { name: 'First', domain: 'first.com' },
    pm: { app: 'first', project: { backlog: [task] }, briefs: [brief] } };
  const partial = { id: 'T2', title: 'Partial task', status: 'review',
    props: { epic: 'E1', after: 'first/T1, first/F1' } };
  const view = (boards, query) => engineeringProjects(boards, new URL('https://' + portfolio + '?' + query));
  for (const pm of [
    { project: { backlog: [partial, null] } },
    { project: { backlog: [partial, partial] } },
    { project: { backlog: [partial, { ...task, status: 'constructor' }] } },
    { project: { backlog: [partial, { ...task, title: '  ' }] } },
    { project: { backlog: [partial, { ...task, id: 3 }] } },
    { project: { backlog: [partial, { ...task, props: null }] } },
    { project: { backlog: [partial, { ...task, props: { after: ['T2'] } }] } },
    { briefs: [null] },
    { briefs: [brief, brief] },
    { briefs: [{ ...brief, props: { depends_on: 3 } }] },
    { briefs: [{ ...brief, sections: [null] }] },
    { app: 'first' },
  ]) {
    const second = { app: 'second', content: { name: 'Second', domain: 'second.com' },
      pm: { app: 'second', project: { backlog: [partial] }, briefs: [], ...pm } };
    const boards = [first, second];
    assert.match(view(boards, '').content.s, /Board unavailable/);
    for (const query of ['board=first&task=T1', 'board=first&brief=F1', 'epic=E1']) {
      assert.equal(view(boards, query).content.s, view([first], query).content.s);
    }
    assert.match(view(boards, 'board=first&task=T1').content.s, /<b>second\/T2<\/b>/);
    assert.equal(view(boards, 'board=second&task=T2'), null);
    assert.equal(engineeringProjects([second, first], new URL('https://admin.second.com/projects?task=T1')), null);
  }
});

test('opt-in D1 mirror compares the exact owner portfolio without changing the legacy writer', async t => {
  const { get, run, env, owner, signed, db } = await fixture(t);
  const { readFileSync } = await import('node:fs');
  const { createD1TenantConfigStore } = await import('../src/index.js');
  const { importPmMirror } = await import('../src/pm-mirror.js');
  assert.doesNotMatch(await (await get(portfolio)).text(), /D1 mirror/);
  env.GREENPUT_PM_MIRROR_ENABLED = 'true';
  assert.match(await (await get(portfolio)).text(), /D1 mirror unavailable/);
  db.exec(readFileSync(new URL('../migrations/pm/0001-authority.sql', import.meta.url), 'utf8'));
  assert.match(await (await get(portfolio)).text(), /D1 mirror missing/);
  const tenant = TENANT_EXPERIENCES.duganlabs;
  const entry = await createD1TenantConfigStore(env.DB).getActiveByHostname(tenant.domain);
  const principal = { verified:true,owner:true,subject:env.GREENPUT_OWNER_ID,
    memberships:[{siteId:tenant.siteId,role:'owner',active:true}] };
  const boards = engineeringBoardsFor(tenant, principal, env.GREENPUT_OWNER_ID);
  const result = await importPmMirror(env.DB, { tenant,entry,principal,ownerId:env.GREENPUT_OWNER_ID,boards },
    { sourceSha:'a'.repeat(40),expectedVersion:0 });
  assert.ok(result.count > 0);
  const before = db.prepare('SELECT total_changes() AS n').get().n;
  const response = await get(portfolio);
  assert.equal(response.status, 200);
  assert.match(await response.text(), /D1 mirror matches Git/);
  assert.equal(response.headers.get('cache-control'), 'private, no-store, no-transform');
  assert.equal((await get(portfolio, await signed('other@example.com'))).status,403);
  assert.equal((await get(portfolio, '')).status,403);
  assert.equal((await run(portfolio, {method:'POST',headers:{cookie:owner}})).status,405);
  assert.doesNotMatch(await(await get('admin.greenput.com/projects')).text(),/D1 mirror/);
  assert.equal(db.prepare('SELECT total_changes() AS n').get().n, before);
});
