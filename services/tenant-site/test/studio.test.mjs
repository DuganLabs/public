import test from 'node:test';
import assert from 'node:assert/strict';
import { TENANT_EXPERIENCES } from '@duganlabs/greenput/experiences';
import { buildReport, METERS } from '../../../libs/usage/src/collect.js';
import { cacheKey } from '../../../tools/deploy/plan.mjs';
import { fixture } from './_studio-fixture.mjs';
import { studioSource } from './_studio.mjs';
import { engineeringProjects } from '../src/engineering.js';
import { studioView } from '../src/studio.js';
import { engineeringBoardsFor } from '../src/private-hosts.js';

const host = 'admin.duganlabs.com/operations';
const workspaces = 'admin.greenput.com/workspaces';

test('Studio exposes deployment and cost evidence before long review queues, including during outages', async t => {
  const { env, get, db } = await fixture();
  t.after(() => db.close());
  const writes = () => db.prepare('SELECT total_changes() AS n').get().n;
  const before = writes();
  for (const source of [undefined, studioSource().source]) {
    env.STUDIO_USAGE = source;
    const body = await (await get(host)).text();
    for (const [target, label] of [['deployments', 'Deployment markers'], ['costs', 'Compute and cost']]) {
      assert.ok(body.includes('href="#' + target + '"'), target);
      const anchor = 'id="' + target + '" tabindex="-1"';
      assert.equal(body.split(anchor).length, 2);
      assert.ok(body.includes('<h2 ' + anchor + '>' + label + '</h2>'));
      const section = body.slice(body.indexOf(anchor)).split('</section>')[0];
      assert.match(section, /href="#decisions"/, target);
    }
    assert.ok(body.indexOf('id="decisions"') < body.indexOf('id="deployments"'));
    const firstReview = body.indexOf('id="reviews-');
    if (firstReview >= 0) assert.ok(body.indexOf('id="costs"') < firstReview);
    assert.doesNotMatch(body, /<form|<script|<button/);
  }
  assert.equal(writes(), before);
});
const board = (app, status = 'done') => ({
  app, content: { name: app, domain: app + '.com' },
  pm: { app, briefs: [
    { id: 'F1', title: 'Priority brief', status: 'accepted', props: { priority: 'P0' }, sections: [] },
  ], project: { backlog: [
    { id: 'T7', title: 'Decision', status, props: { brief: 'F1' } },
    { id: 'T8', title: 'Lower priority', status, props: { priority: 'P1', brief: 'F1' } },
    { id: 'T9', title: 'Active', status: 'in_progress', props: { priority: 'P0' } },
  ] } },
});

test('P0 decisions link to the exact task on each permitted board even for repeated IDs', async t => {
  const { env, db } = await fixture();
  t.after(() => db.close());
  const { content } = await studioView(env, [board('greenput', 'blocked'), board('duganlabs', 'review')]);
  for (const app of ['greenput', 'duganlabs']) {
    assert.ok(content.s.includes('href="/projects?board=' + app + '&amp;task=T7"'));
    assert.ok(content.s.includes(app + ' · T7'));
  }
  assert.match(content.s, /Incomplete coverage · 2 of 11 boards available/);
  assert.match(content.s, /1 blocked · 1 in review/);
  assert.match(content.s, /greenput · T7 · Blocked[\s\S]*href="#reviews-duganlabs"[\s\S]*id="reviews-duganlabs" tabindex="-1"[\s\S]*duganlabs · T7 · In review/);
  assert.match(content.s, /href="#decisions"/);
  assert.doesNotMatch(content.s, /Lower priority|task=T[89]|board=[a-z]+"/);
});

test('malformed or missing snapshots never hide good decisions or imply a complete queue', async t => {
  const { env, db } = await fixture();
  t.after(() => db.close());
  const render = async boards => (await studioView(env, boards)).content.s;
  const complete = Object.keys(TENANT_EXPERIENCES).map(app => board(app));
  const empty = await render(complete);
  assert.match(empty, /11 of 11 boards available/);
  assert.match(empty, /No P0 tasks in review or blocked/);
  assert.match(await render([]), /0 of 11 boards available[\s\S]*P0 decisions unknown/);
  const rest = complete.filter(b => b.app !== 'greenput');
  assert.match(await render(rest), /10 of 11 boards available[\s\S]*No decisions on available boards[\s\S]*Board unavailable[\s\S]*greenput.com/);
  const good = board('duganlabs', 'review');
  const bad = board('greenput', 'blocked');
  const [card] = bad.pm.project.backlog;
  for (const extra of [
    [null], [bad, bad], [{ ...bad, pm: null }], [{ ...bad, pm: { ...bad.pm, app: 'duganlabs' } }],
    [{ ...bad, content: { name: 'withheld', domain: 'other.com' } }], [board('unlisted', 'review')],
    ...[null, card, { ...card, id: 'T11', status: 'unknown' }, { ...card, id: 'T11', title: '' },
      { ...card, id: 'T11', props: { priority: 0 } }].map(entry =>
      [{ ...bad, pm: { ...bad.pm, project: { backlog: [card, entry] } } }]),
  ]) {
    const html = await render([good, ...extra]);
    assert.match(html, /Incomplete coverage · 1 of 11 boards available/);
    assert.match(html, /0 blocked · 1 in review/);
    assert.match(html, /href="\/projects\?board=duganlabs&amp;task=T7"/);
    assert.doesNotMatch(html, /board=(greenput|unlisted)|withheld|No P0 tasks|<form|<button|<script/);
  }
});

test('missing board descriptors cannot break scoped Studio review links or change tenant scope', async t => {
  const { env, db } = await fixture();
  t.after(() => db.close());
  const good = board('duganlabs', 'review');
  const other = board('greenput', 'blocked');
  const task = new URL('https://admin.duganlabs.com/projects?board=duganlabs&task=T7');
  const blocked = new URL('https://admin.duganlabs.com/projects?board=greenput&task=T7');
  const local = new URL('https://admin.greenput.com/projects?task=T7');
  const expected = engineeringProjects([good], task).content.s;
  for (const broken of [null, undefined, {}, { ...other, content: null },
    { ...other, content: { domain: 'greenput.com', name: ' ' } },
    { ...other, content: { domain: 'other.com', name: 'Wrong' } }]) {
    const scope = [broken, good];
    const { content } = await studioView(env, scope);
    assert.match(content.s, /1 of 11 boards available/);
    assert.match(content.s, /href="\/projects\?board=duganlabs&amp;task=T7"/);
    assert.doesNotMatch(content.s, /board=greenput|Wrong/);
    assert.equal(engineeringProjects(scope, task).content.s, expected);
    assert.equal(engineeringProjects(scope, blocked), null);
    assert.equal(engineeringProjects([broken, other], local), null);
  }
  const duplicates = [good, other, { ...other, content: null }];
  const { content } = await studioView(env, duplicates);
  assert.match(content.s, /1 of 11 boards available/);
  assert.doesNotMatch(content.s, /board=greenput/);
  assert.equal(engineeringProjects(duplicates, blocked), null);
  assert.equal(engineeringProjects(duplicates, task).content.s, expected);
});

test('all generated P0 decisions have exactly one scoped link, with every blocker first', async t => {
  const { env, get, db } = await fixture();
  t.after(() => db.close());
  const boards = engineeringBoardsFor(TENANT_EXPERIENCES.duganlabs, {
    verified: true, owner: true, subject: env.GREENPUT_OWNER_ID,
    memberships: [{ siteId: 'duganlabs', role: 'owner', active: true }],
  }, env.GREENPUT_OWNER_ID);
  const body = await (await get(host)).text();
  assert.match(body, /11 of 11 boards available/);
  const paths = [...body.matchAll(/href="(\/projects\?board=[a-z0-9-]+&amp;task=T\d+)"/g)]
    .map(match => match[1].replace('&amp;', '&'));
  const expected = { blocked: [], review: [] };
  for (const { app, pm } of boards) {
    const briefs = new Map(pm.briefs.map(brief => [brief.id, brief.props.priority]));
    for (const { id, status, props } of pm.project.backlog) {
      if ((props.priority || briefs.get(props.brief)) !== 'P0' || !Object.hasOwn(expected, status)) continue;
      expected[status].push('/projects?board=' + app + '&task=' + id);
    }
  }
  assert.deepEqual(paths.slice(0, expected.blocked.length).sort(), expected.blocked.sort());
  assert.deepEqual(paths.slice(expected.blocked.length).sort(), expected.review.sort());
  assert.equal(new Set(paths).size, paths.length);
  for (const path of paths) {
    const detail = engineeringProjects(boards, new URL('https://admin.duganlabs.com' + path), { showOperations: true });
    assert.ok(detail, path);
    assert.ok(detail.links.some(link => link.href === '/operations'));
    assert.doesNotMatch(detail.content.s, /<form|<script|<button|href="[^"]+\.md"/);
  }
});

test('studio overview is read-only and projects only verified counts and portfolio states', async t => {
  const { env, get, db, owner, signed, run } = await fixture();
  t.after(() => db.close());
  const stamp = '2026-01-01T12:30:00.000Z';
  const report = buildReport(METERS.map((def, i) => ({
    ...def, value: i + 1, status: 'measured', byAgent: [{ agent: 'withheld', value: 1 }],
  })), new Date(stamp));
  let reads = 0;
  env.STUDIO_USAGE = { get(key, type) {
    assert.equal(key, 'usage-report/v1');
    assert.equal(type, 'json');
    reads++;
    return report;
  } };
  env.CF_VERSION_METADATA = { id: 'abcdef01-1234-5678-9abc-000000000000', timestamp: stamp, tag: 'withheld' };
  env.LEADS = { fetch: () => Response.json([
    { domain: 'boxsized.com', confirmed: 1, unexpected: 'withheld' },
    { domain: 'withheld.example.com', confirmed: 5 },
  ], { headers: { 'x-dl-sev1-incidents': '0', 'x-dl-unsubscribe-failures': '1' } }) };
  assert.equal((await get(host, '')).status, 303);
  assert.equal((await get(host, await signed('other@example.com'))).status, 403);
  assert.equal((await get('admin.basenative.com/operations')).status, 404);
  assert.equal((await get(host + '?tenant=boxsized')).status, 404);
  assert.equal((await run(host, { method: 'POST', headers: { cookie: owner } })).status, 405);
  assert.equal(reads, 0);
  const response = await get(host);
  assert.equal(response.status, 200);
  assert.match(response.headers.get('cache-control'), /no-store/);
  const body = await response.text();
  assert.equal(reads, 1);
  assert.match(body, /11 of 11 sites listed/);
  assert.match(body, /href="https:\/\/private\.t4bs\.com\/owner\/pm"/);
  assert.match(body, /href="https:\/\/private\.pendingbusiness\.com\/owner\/pm"/);
  assert.match(body, /P0 decisions/);
  assert.match(body, /5 USD/);
  assert.match(body, /4 tokens/);
  assert.match(body, /abcdef01 · Created/);
  assert.match(body, /1 domain reporting/);
  assert.doesNotMatch(body, /withheld|<script|<form|<button/);
  report.meters[4].unit = 'untrusted';
  assert.doesNotMatch(await (await get(host)).text(), /5 USD|untrusted/);
  report.schema = 'unrecognized';
  assert.match(await (await get(host)).text(), /No verified usage snapshot/);
  env.STUDIO_USAGE = { get() { throw new Error('withheld'); } };
  const fallback = await (await get(host)).text();
  assert.doesNotMatch(fallback, /withheld/);
  assert.match(fallback, /No verified usage snapshot/);
  env.ALLOW_PREVIEW_HOST = 'true';
  assert.equal((await get(host)).status, 403);
});

test('Studio and GreenPut match the actual editor through promotion, launch, rollback and pause', async t => {
  const { get, run, form, db, editor } = await fixture();
  t.after(() => db.close());
  t.mock.method(globalThis, 'fetch', () => assert.fail('unexpected network request'));
  const headlines = { 2: 'Synthetic private copy', 3: 'Synthetic replacement' };
  const writes = () => db.prepare('SELECT total_changes() AS n').get().n;
  async function check(expected, published, draft, visible = false) {
    const before = writes();
    for (const url of [host, workspaces]) {
      const view = await get(url);
      assert.equal(view.status, 200, url);
      const html = await view.text();
      const row = html.match(/href="https:\/\/(private\.boxsized\.com\/publish)"[^>]*>[\s\S]*?class="grouped-detail">([^<]+)</);
      assert.equal(row?.[1], editor);
      assert.equal(row[2], expected + ' · Owner only · Open editor', url);
      assert.doesNotMatch(html, /Synthetic private copy|Synthetic replacement|Live revision/);
      const editorPage = await get(row[1]);
      assert.equal(editorPage.status, 200);
      const body = await editorPage.text();
      assert.ok(body.includes('id="visibility-help">Visitors see ' +
        (visible ? 'revision ' + published : 'the coming-soon page') + '.'), url);
      assert.ok(body.includes('id="publish-help">' +
        (published ? 'Published revision ' + published + '.' : 'No published revisions yet.')), url);
      assert.equal(body.match(/>Preview revision (\d+)</)?.[1], draft ? String(draft) : undefined, url);
      if (published && !visible) assert.ok(body.includes('>Launch revision ' + published + '<'), url);
    }
    const preview = await get('private.boxsized.com/preview');
    assert.equal(preview.status, draft ? 200 : 404);
    if (draft) assert.ok((await preview.text()).includes(headlines[draft]));
    const publicPage = await run('boxsized.com/');
    assert.equal(publicPage.status, 200);
    const home = await publicPage.text();
    for (const [revision, copy] of Object.entries(headlines)) {
      assert.equal(home.includes(copy), visible && Number(revision) === published, expected);
    }
    assert.equal(writes(), before, 'reading publication evidence must not change any record');
  }
  const send = async (action, data) => assert.equal((await (await form())(action, data)).status, 303);
  await check('Coming soon');
  await send('save', { headline: headlines[2], summary: 'Synthetic description.' });
  await check('Coming soon · Draft 2', null, 2);
  await send('publish', { version: 2 });
  await check('Coming soon · Revision 2 held for launch', 2, 2);
  await send('save', { headline: headlines[3], summary: 'Newer description.' });
  await check('Coming soon · Revision 2 held for launch · Draft 3', 2, 3);
  await send('launch');
  await check('Configured public revision 2 · Draft 3', 2, 3, true);
  await send('publish', { version: 3 });
  await check('Configured public revision 3', 3, 3, true);
  await send('rollback', { version: 2 });
  await check('Configured public revision 2 · Draft 3', 2, 3, true);
  await send('pause');
  await check('Coming soon · Revision 2 held for launch · Draft 3', 2, 3);
  await send('launch');
  await check('Configured public revision 2 · Draft 3', 2, 3, true);
});

test('GreenPut Workspaces lists only current sites and available tools for the primary owner', async t => {
  const { get, db, env, run, owner, signed } = await fixture();
  t.after(() => db.close());
  const read = t.mock.fn();
  Object.assign(env, { LEADS: { fetch: read }, GREENPUT_DB: { prepare: read }, STUDIO_USAGE: { get: read } });
  const home = await (await get('admin.greenput.com/')).text();
  assert.match(home, /href="\/workspaces"/);
  assert.equal((await get(workspaces, '')).status, 303);
  assert.equal((await get(workspaces, await signed('other@example.com'))).status, 403);
  for (const path of ['admin.duganlabs.com/workspaces', 'admin.boxsized.com/workspaces', workspaces + '?site=all'])
    assert.equal((await get(path)).status, 404);
  assert.equal((await run(workspaces, { method: 'POST', headers: { cookie: owner } })).status, 405);
  const header = await run(workspaces, { method: 'HEAD', headers: { cookie: owner } });
  assert.equal(header.status, 200);
  assert.equal(await header.text(), '');
  const response = await get(workspaces);
  assert.equal(response.status, 200);
  assert.match(response.headers.get('cache-control'), /private, no-store/);
  assert.match(response.headers.get('x-robots-tag'), /noindex/);
  const body = await response.text();
  assert.match(body, /aria-label="DuganLabs sites"/);
  assert.match(body, /href="https:\/\/admin\.greenput\.com\/projects"/);
  assert.match(body, /href="https:\/\/admin\.duganlabs\.com\/operations"/);
  assert.match(body, /href="https:\/\/private\.t4bs\.com\/owner\/pm"/);
  assert.doesNotMatch(body, /example\.com|synthetic-owner|<form|<script|\/provision|\/overview|\/grant-review/);
  assert.equal((body.match(/Open editor|Open board/g) ?? []).length, 11);
  env.GREENPUT_ENGINEERING_ENABLED = 'false';
  env.GREENPUT_PROVISIONING_ENABLED = 'true';
  const limited = await (await get(workspaces)).text();
  assert.match(limited, /href="https:\/\/admin\.greenput\.com\/provision"/);
  assert.doesNotMatch(limited, /href="https:\/\/admin\.greenput\.com\/projects"/);
  db.prepare("UPDATE tenant_hostnames SET hostname='offline.example.org' WHERE hostname='duganlabs.com'").run();
  const changed = await (await get(workspaces)).text();
  assert.doesNotMatch(changed, /admin\.duganlabs\.com|offline\.example\.org|DuganLabs operations/);
  assert.equal((changed.match(/Open editor|Open board/g) ?? []).length, 10);
  assert.equal(read.mock.callCount(), 0);
});

test('a failed site catalog preserves other Studio evidence without inventing zero coverage', async t => {
  const { get, run, signed, owner, db, env } = await fixture();
  t.after(() => db.close());
  env.STUDIO_USAGE = studioSource().source;
  const { DB } = env;
  // Only the portfolio query fails. Resolve and authorize the current site normally.
  let result, reads = 0;
  env.DB = { ...DB, prepare(sql) {
    if (!sql.includes('t.marketing_version, a.version AS active')) return DB.prepare(sql);
    reads++;
    if (result === 'throw') throw new Error('withheld failure');
    return { bind: () => ({ all: async () => result }) };
  } };
  const other = await signed('other@example.com');
  assert.equal((await get(host, other)).status, 403);
  assert.equal((await run(host, { method: 'POST', headers: { cookie: owner } })).status, 405);
  assert.equal(reads, 0);
  const box = { slug:'boxsized', active:1, coming_soon:1, draft_version:null, signup_version:null, marketing_version:null };
  for (result of ['throw', { success:false, results:[] }, { success:false, results:[box] },
    { results:null }, { results:[box, null] }, { results:[box, box] }]) {
    const response = await get(host);
    assert.equal(response.status, 200, host);
    assert.match(response.headers.get('cache-control'), /no-store/);
    const html = await response.text();
    assert.match(html, /Site catalog unavailable/);
    const retry = html.match(/href="([^"]+)"><div class="grouped-copy"><b>Retry site catalog<\/b>/);
    assert.equal(retry?.[1], new URL('https://' + host).pathname, host);
    assert.doesNotMatch(html, /sites listed|No sites are available|Read from the site database|withheld failure|<script|<form/);
    assert.doesNotMatch(html, /Open editor|Open board/);
    assert.match(html, /11 of 11 boards available/);
    assert.match(html, /2 of 4 markers available/);
    assert.match(html, /Meter coverage/);
    assert.match(html, /Tenant catalog<\/b><span class="grouped-detail">Unknown/);
    const failed = await (await get(workspaces)).text();
    assert.match(failed, /Site catalog unavailable/);
    assert.match(failed, /href="\/workspaces"[^>]*><div class="grouped-copy"><b>Retry site catalog<\/b>/);
    assert.doesNotMatch(failed, /Open editor|Open board|No sites are available|withheld failure|admin\.duganlabs\.com/);
  }
  const writes = () => db.prepare('SELECT total_changes() AS n').get().n;
  const before = writes();
  result = { success:true, results:[] };
  const emptyDirectory = await (await get(workspaces)).text();
  assert.match(emptyDirectory, /No sites are available for this account/);
  assert.doesNotMatch(emptyDirectory, /Retry site catalog|Site catalog unavailable|Open editor|Open board/);
  const empty = await (await get(host)).text();
  assert.match(empty, /0 of 11 sites listed/);
  assert.doesNotMatch(empty, /Site catalog unavailable|Retry site catalog/);
  env.DB = DB;
  const directory = await (await get(workspaces)).text();
  assert.equal((directory.match(/Open editor|Open board/g) ?? []).length, 11);
  assert.doesNotMatch(directory, /Retry site catalog|Site catalog unavailable/);
  const restored = await (await get(host)).text();
  assert.equal((restored.match(/Open editor|Open board/g) ?? []).length, 11);
  assert.doesNotMatch(restored, /Retry site catalog|Site catalog unavailable/);
  assert.equal(writes(), before);
});

test('a conflicting publication or missing workspace cannot be presented as a release', async t => {
  const { get, form, db } = await fixture();
  t.after(() => db.close());
  const send = async (action, data) => assert.equal((await (await form())(action, data)).status, 303);
  await send('save', { headline: 'Withheld', summary: 'Do not read the body.' });
  await send('publish', { version: 2 });
  const update = db.prepare(`UPDATE tenant_site_configs SET status=?
      WHERE tenant_id=(SELECT id FROM tenants WHERE slug='boxsized') AND version=?`);
  const check = async expected => {
    const body = await (await get(host)).text();
    const link = body.match(/href="https:\/\/private\.boxsized\.com\/publish"[^>]*>[\s\S]*?class="grouped-detail">([^<]+)</);
    if (expected) assert.equal(link?.[1], expected + ' · Owner only · Open editor', host);
    else {
      assert.equal(link, null);
      assert.match(body, /10 of 11 sites listed[\s\S]*Publication unavailable[\s\S]*boxsized\.com\. Check the apex mapping/);
      assert.match(body, /11 of 11 boards available/);
    }
    assert.match(body, /href="https:\/\/private\.hipowerinc\.com\/pm"/);
    assert.doesNotMatch(body, /Withheld|Do not read the body|private-pointer|Live revision/);
  };
  const unknown = 'Publication unknown · Check the active and selected revisions before release';
  update.run('published', 2);
  await check(null); // ambiguous
  update.run('archived', 1);
  await check(unknown); // the launch page is expected, but marketing is active
  update.run('archived', 2);
  await check(null); // no publication
  update.run('published', 1);
  await check('Coming soon · Revision 2 held for launch');
  await send('launch');
  update.run('archived', 2);
  update.run('published', 1);
  await check(unknown); // the marketing pointer is set, but signup is active
  update.run('archived', 1);
  update.run('published', 2);
  db.exec("UPDATE tenants SET draft_version='private-pointer' WHERE slug='boxsized'");
  await check('Configured public revision 2 · Draft unknown · Check the saved revision');
  db.exec(`UPDATE tenant_site_configs SET published_at=NULL
    WHERE tenant_id=(SELECT id FROM tenants WHERE slug='boxsized') AND version=2`);
  await check(unknown);
});

test('only the studio owner sees dated CI markers and aggregate PM runs, independent of domain publication', async t => {
  const { env, get, db, signed, run, owner } = await fixture();
  t.after(() => db.close());
  const { source, report, ledger, markers, reads } = studioSource();
  env.STUDIO_USAGE = source;
  ledger.agent = 'withheld';
  markers.actions_caches[0].url = 'https://withheld.example';
  report.meters[4].metrics.label = 'withheld';
  assert.equal((await get(host, '')).status, 303);
  assert.equal((await get(host, await signed('other@example.com'))).status, 403);
  assert.equal((await get('admin.greenput.com/operations')).status, 404);
  assert.equal((await get(host + '?source=override')).status, 404);
  assert.equal((await run(host, { method: 'POST', headers: { cookie: owner } })).status, 405);
  assert.deepEqual(reads, []);

  const response = await get(host);
  assert.equal(response.status, 200);
  assert.match(response.headers.get('cache-control'), /no-store/);
  const body = await response.text();
  assert.deepEqual(reads, [
    ['usage-report/v1', 'json'], ['pm-usage/v1', 'text'], ['deployment-markers/v1', 'text'],
  ]);
  assert.match(body, /2 total · 1 on Gemma 4/);
  assert.match(body, /Input 84 · Output 35/);
  assert.match(body, /0\.0042 USD/);
  assert.match(body, /5 USD · Monthly usage 1\.25 USD · Capture time unknown/);
  assert.match(body, /4 tokens · 2024-03-15 12:30 UTC · Stale/);
  assert.match(body, /PM ledger snapshot.{1,120}2024-03-15 12:30 UTC · Stale/s);
  assert.match(body, /GitHub Actions · Main branch.{1,120}Captured 2024-03-15 12:30 UTC · Stale/s);
  assert.match(body, /Tenant sites · Production.{1,120}2024-03-14 01:22 UTC/s);
  assert.match(body, /Leads · Production.{1,120}Unknown/s);
  assert.match(body, /Leads · Staging.{1,120}2024-03-14 03:44 UTC/s);
  assert.match(body, /Current deployment health.{1,120}Unknown/s);
  assert.doesNotMatch(body, /withheld|deployed-v1|[ab]{64}|<script|<button|<form/);
  const head = await run(host, { method: 'HEAD', headers: { cookie: owner } });
  assert.equal(head.status, 200);
  assert.equal(await head.text(), '');
});

test('owner compares only complete CI fingerprint pairs for the same service at capture', async t => {
  const { env, get, db } = await fixture();
  t.after(() => db.close());
  const { source, markers } = studioSource();
  env.STUDIO_USAGE = source;
  const view = async () => (await get(host)).text();
  const missing = await view();
  assert.ok(missing.includes('2 of 4 markers available'));
  assert.equal((missing.match(/Comparison unavailable/g) ?? []).length, 2);
  const [sites, leads] = markers.actions_caches;
  // Same dates, different attempts and a one-character difference in the last digit.
  markers.actions_caches.push(
    { ...sites, key: cacheKey('staging', 'tenant-site-worker', 'a'.repeat(64), '321-2') },
    { ...leads, key: cacheKey('production', 'leads', 'b'.repeat(63) + 'a', '654-1') },
  );
  markers.actions_caches.reverse();
  const paired = await view();
  assert.ok(paired.includes('4 of 4 markers available'));
  assert.ok(/Tenant sites · Staging vs production.{1,120}Fingerprints matched at capture/s.test(paired));
  assert.ok(/Leads · Staging vs production.{1,120}Fingerprints differed at capture/s.test(paired));
  assert.ok(/Captured 2024-03-15 12:30 UTC · Stale/.test(paired));
  assert.ok(/Current deployment health.{1,120}Unknown/s.test(paired));
  assert.ok(!/deployed-v1|[ab]{8}|321-2|654-1|<script|<button|<form/.test(paired));
  markers.actions_caches[0].ref = 'refs/heads/other';
  const invalid = await view();
  assert.ok(invalid.includes('deployment history is unknown'));
  assert.ok(!/Fingerprints|markers available/.test(invalid));
  assert.ok(invalid.includes('0.0042 USD'));
});

test('report generation and partial PM totals cannot imply complete compute coverage', async t => {
  const { env, get, db } = await fixture();
  t.after(() => db.close());
  const { source, report } = studioSource(new Date().toISOString());
  env.STUDIO_USAGE = source;
  const view = async () => (await get(host)).text();
  const initial = await view();
  assert.ok(initial.includes('4 of 5 within cadence · 0 stale · 1 undated · 0 unknown'));
  assert.ok(initial.includes('Some runs may omit tokens or cost.'));
  assert.ok(initial.includes('PM and F16 amounts may overlap.'));
  // Ignore report.summary. Duplicates, missing meters and malformed values lack evidence.
  report.meters[2].capturedAt = '2024-03-14T12:00:00Z';
  report.meters[3].value = -1;
  report.meters[1] = report.meters[0];
  const partial = await view();
  assert.ok(partial.includes('0 of 5 within cadence · 1 stale · 1 undated · 3 unknown'));
  assert.ok(!partial.includes('1 minute'));
  assert.ok(partial.includes('5 USD · Monthly usage 1.25 USD · Capture time unknown'));
  report.meters = [];
  const empty = await view();
  assert.ok(empty.includes('0 of 5 within cadence · 0 stale · 0 undated · 5 unknown'));
  assert.ok(empty.includes('0.0042 USD'));
});

test('rejects malformed, oversized and contradictory evidence without masking independent sources', async t => {
  const { env, get, db } = await fixture();
  t.after(() => db.close());
  const body = async () => (await get(host)).text();
  for (const bad of [
    { ref: 'refs/heads/preview' }, { created_at: '2024-02-31T00:00:00Z' },
    { created_at: '2024-03-16T00:00:00Z' }, { key: 'withheld' },
  ]) {
    const { source, markers } = studioSource();
    env.STUDIO_USAGE = source;
    Object.assign(markers.actions_caches[0], bad);
    const html = await body();
    assert.match(html, /deployment history is unknown/);
    assert.match(html, /0\.0042 USD/);
    assert.doesNotMatch(html, /withheld|2024-03-14/);
  }
  const { source, markers, ledger } = studioSource();
  env.STUDIO_USAGE = source;
  markers.actions_caches.push(markers.actions_caches[0]);
  assert.match(await body(), /deployment history is unknown/);
  markers.actions_caches.pop();
  for (const bad of [{ gemma4Runs: 3 }, { runs: 0.5 }, { inputTokens: 1e20 }, { costUsd: -1 }, { outputTokens: '35' }]) {
    const before = { ...ledger };
    Object.assign(ledger, bad);
    const html = await body();
    assert.match(html, /PM ledger totals are unknown/);
    assert.match(html, /2024-03-14 01:22/);
    Object.assign(ledger, before);
  }
  ledger.costUsd = 0;
  assert.match(await body(), /Recorded cost.{1,120}Unknown/s);
  for (const read of [
    () => { throw Error('withheld'); },
    () => ({ value: JSON.stringify(ledger), metadata: { capturedAt: '2099-01-01T00:00:00Z' } }),
    () => ({ value: JSON.stringify(ledger), metadata: {} }),
    () => ({ value: JSON.stringify(ledger).padEnd(4097), metadata: { capturedAt: '2024-01-01T00:00:00Z' } }),
    () => ({ value: '{', metadata: { capturedAt: '2024-01-01T00:00:00Z' } }),
  ]) {
    source.getWithMetadata = read;
    const html = await body();
    assert.match(html, /PM ledger totals are unknown/);
    assert.match(html, /deployment history is unknown/);
    assert.match(html, /5 USD/);
    assert.doesNotMatch(html, /withheld/);
  }
});

test('a fresh report cannot refresh older meter captures or validate impossible readings', async t => {
  const { env, get, db } = await fixture();
  t.after(() => db.close());
  const { source, report } = studioSource(new Date().toISOString());
  env.STUDIO_USAGE = source;
  const yesterday = new Date(Date.now() - 20 * 60 * 60 * 1000).toISOString();
  report.meters[0].capturedAt = yesterday;
  report.meters[1].capturedAt = '2024-02-31T00:00:00Z';
  report.meters[2].capturedAt = yesterday;
  report.meters[3].value = 2.5;
  report.meters[4].metrics.usageUsd = 99;
  const html = await (await get(host)).text();
  assert.match(html, /1 minute · [^<]+ UTC</);
  assert.match(html, /3 percent · [^<]+ UTC · Stale/);
  assert.doesNotMatch(html, /2 credits|2\.5 tokens|Monthly usage/);
  assert.equal((html.match(/· Stale/g) ?? []).length, 1);
  report.generatedAt = '2024-02-31T00:00:00Z';
  assert.match(await (await get(host)).text(), /No verified usage snapshot/);
});

test('Studio and costs stay closed without the explicit switch and primary owner', async t => {
  const { env, get, db, signed } = await fixture();
  t.after(() => db.close());
  const { source, reads } = studioSource();
  env.STUDIO_USAGE = source;
  const paths = [host, host + '/costs', 'admin.greenput.com/costs', workspaces];
  for (const value of [undefined, false, true, 'false', 'enabled']) {
    env.STUDIO_OPERATIONS_ENABLED = value;
    for (const path of paths) assert.equal((await get(path)).status, 404);
  }
  env.STUDIO_OPERATIONS_ENABLED = 'true';
  const id = env.GREENPUT_OWNER_ID;
  delete env.GREENPUT_OWNER_ID;
  for (const path of paths) assert.equal((await get(path)).status, 404);
  env.GREENPUT_OWNER_ID = id;
  const reader = await signed('reader@example.com');
  for (const path of paths) assert.equal((await get(path, reader)).status, 403);
  assert.deepEqual(reads, []);
  env.GREENPUT_ENGINEERING_ENABLED = 'false';
  const response = await get(host);
  assert.equal(response.status, 200);
  const page = await response.text();
  assert.doesNotMatch(page, /href="\/projects\?|example\.com/);
  assert.match(page, /11 of 11 boards available/);
  assert.match(page, /href="https:\/\/private\.duganlabs\.com\/pm\/duganlabs"/);
  assert.equal(response.headers.get('referrer-policy'), 'no-referrer');
  assert.match(response.headers.get('content-security-policy'), /script-src 'none'/);
  assert.equal(response.headers.get('set-cookie'), null);
});
