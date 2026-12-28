import test from 'node:test';
import assert from 'node:assert/strict';
import { householdFixture } from './_household-integration.mjs';

const host = 'app.theduganhouse.com';
test('maintenance records stay in a separate owner-only store, independent of engineering and publishing', async t => {
  const { get, run, env, signed, owner, home, business } = await householdFixture(t);
  assert.equal((await get(host)).status, 503);
  env.HOUSEHOLD_APP_ENABLED = 'true';
  assert.equal((await run(host)).headers.get('location'), '/owner/login');
  assert.equal((await run(host + '/owner/login')).status, 200);
  assert.equal((await get(host + '/projects', await signed('other@example.com'))).status, 403);
  assert.equal((await get(host + '/projects')).status, 503);
  env.HOUSEHOLD_DB = business.DB;
  assert.equal((await get(host + '/projects')).status, 503);
  env.HOUSEHOLD_DB = home.DB;
  assert.equal((await get(host)).headers.get('location'), '/projects');
  const req = (path, body, origin = 'https://' + host) => run(host + '/api/projects' + path, {
    method: 'POST', body: JSON.stringify(body), headers: { origin, cookie: owner, 'content-type': 'application/json' },
  });
  const draft = { title: 'Synthetic maintenance' };
  assert.equal((await req('', draft, 'https://theduganhouse.com')).status, 403);
  const created = await req('', draft);
  assert.equal(created.status, 201);
  const { project } = await created.json();
  const cards = '/' + project.id + '/cards';
  const task = { title: 'Check progress', priority: 'P2' };
  assert.equal((await req(cards, { ...task, assignee: 'other' })).status, 422);
  assert.equal((await req(cards, { ...task, assignee: env.GREENPUT_OWNER_ID })).status, 201);
  assert.equal((await get('admin.hipowerinc.com/api/projects' + cards)).status, 404);
  const result = await get(host + '/projects');
  assert.match(result.headers.get('cache-control'), /no-store/);
  assert.match(result.headers.get('x-robots-tag'), /noindex/);
  const html = await result.text();
  assert.match(html, /Synthetic maintenance/);
  assert.doesNotMatch(html, /<script|Site publishing|private\./);
  for (const url of ['theduganhouse.com', 'admin.theduganhouse.com/projects', 'admin.duganlabs.com/projects']) {
    assert.doesNotMatch(await (await get(url)).text(), /Synthetic maintenance/);
  }
  assert.equal(business.db.prepare('SELECT count(*) AS n FROM business_projects').get().n, 0);
  env.ALLOW_PREVIEW_HOST = 'true';
  assert.equal((await get(host + '/projects')).status, 403);
});

test('a new owner mapping cannot inherit a maintenance project via lists, saved links, history or stale forms', async t => {
  const { get, run, env, owner, home } = await householdFixture(t, { enable: true });
  const original = env.GREENPUT_OWNER_ID;
  const base = host + '/api/projects';
  const origin = 'https://' + host;
  const write = (path, body, method = 'POST') => run(base + path, {
    method, body: JSON.stringify(body), headers: { origin, cookie: owner, 'content-type': 'application/json' },
  });
  const { project } = await (await write('', { title: 'First project' })).json();
  const path = '/' + project.id + '/cards';
  const { card } = await (await write(path, { title: 'First task' })).json();
  const task = path + '/' + card.id;
  const edit = { version: 1, title: 'First update', assignee: original };
  assert.equal((await write(task, edit, 'PATCH')).status, 200);
  const page = host + '/projects?project=' + project.id;
  const history = page + '&task=' + card.id;
  const opened = await get(page);
  const html = await opened.text();
  assert.match(html, /First update/);
  const token = html.match(/name="token" value="([a-f0-9]+)"/)?.[1];
  assert.ok(token);
  const cookie = owner + '; ' + opened.headers.get('set-cookie').split(';')[0];
  const submit = (data) => run(page, {
    method: 'POST', headers: { origin, cookie },
    body: new URLSearchParams({ token, title: 'Stale form', assignee: 'self', priority: 'P1', ...data }),
  });
  assert.match(await (await get(history)).text(), /First task/);
  env.GREENPUT_OWNER_ID = 'replacement-owner';
  const list = await get(host + '/projects');
  assert.equal(list.status, 200);
  assert.doesNotMatch(await list.text(), /First project/);
  assert.deepEqual(await (await get(base)).json(), { ok: true, projects: [], next: null });
  for (const link of [page, history, history + '&after=1', base + path, base + task + '/history',
    base + task + '/history?after=1', base + task + '/history?after=20']) {
    const response = await get(link);
    assert.equal(response.status, 404, link);
    assert.doesNotMatch(await response.text(), /First project|First task|First update|synthetic-owner/);
  }
  assert.equal((await write(path, { title: 'Extra task' })).status, 404);
  assert.equal((await write(task, { version: 2, assignee: env.GREENPUT_OWNER_ID }, 'PATCH')).status, 404);
  assert.equal((await submit({ command: 'add' })).status, 404);
  assert.equal((await submit({ command: 'edit', id: card.id, version: 2, status: 'idea' })).status, 404);
  assert.equal(home.db.prepare('SELECT count(*) n FROM business_project_cards').get().n, 2);

  const other = await (await write('', { title: 'Second project' })).json();
  assert.equal((await write('/' + other.project.id + '/cards', { title: 'Second task' })).status, 201);
  assert.deepEqual((await (await get(base)).json()).projects, [other.project]);
  env.GREENPUT_OWNER_ID = original;
  assert.deepEqual((await (await get(base)).json()).projects, [project]);
  assert.equal((await get(base + '/' + other.project.id + '/cards')).status, 404);
  const revisions = await (await get(base + task + '/history')).json();
  assert.deepEqual(revisions.history.map(r => r.title), ['First task', 'First update']);
  assert.deepEqual((await (await get(base + task + '/history?after=2')).json()).history, []);
  assert.equal((await submit({ command: 'edit', id: card.id, version: 2, status: 'proposed' })).status, 303);
  assert.equal((await submit({ command: 'edit', id: card.id, version: 2, status: 'proposed' })).status, 409);
});
