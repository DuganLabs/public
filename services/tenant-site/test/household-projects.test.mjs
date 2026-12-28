import test from 'node:test';
import assert from 'node:assert/strict';
import { householdFixture, origin } from './_household-projects.mjs';

test('household dispatch requires the exact application gate, a primary owner and a separate database', async t => {
  const { env, get, run, owner, signed, db, writes } = await householdFixture(t);
  const before = writes(db);
  for (const value of [undefined, 'false', true, 'enabled']) {
    env.HOUSEHOLD_APP_ENABLED = value;
    assert.equal((await get('/projects')).status, 404);
  }
  env.HOUSEHOLD_APP_ENABLED = 'true';
  assert.equal((await run('/')).headers.get('location'), '/owner/login');
  assert.equal((await run('/api/projects')).status, 401);
  assert.match(await (await run('/owner/login')).text(), /Sign in with passkey/);
  for (const role of ['second', 'reader']) {
    const cookie = await signed(role);
    assert.equal((await get('/projects', cookie)).status, 403);
    assert.equal((await get('/api/projects', cookie)).status, 403);
  }
  assert.equal((await get('/')).headers.get('location'), '/projects');
  assert.equal((await get('/owner')).headers.get('location'), '/projects');
  assert.equal((await get('/renewals')).status, 404);
  assert.equal((await get('/pm')).status, 404);
  assert.equal((await get('/owner/api/auth/register/options')).status, 404);
  const isolated = env.HOUSEHOLD_DB;
  delete env.HOUSEHOLD_DB;
  assert.equal((await get('/projects')).status, 503);
  for (const binding of ['DB', 'GREENPUT_DB', 'GAME_DB']) {
    if (binding !== 'DB') env[binding] = isolated;
    env.HOUSEHOLD_DB = env[binding];
    assert.equal((await get('/projects')).status, 503);
    assert.equal((await get('/api/projects')).status, 503);
    if (binding !== 'DB') delete env[binding];
  }
  env.HOUSEHOLD_DB = isolated;
  env.ALLOW_PREVIEW_HOST = 'true';
  assert.equal((await get('/projects')).status, 403);
  delete env.ALLOW_PREVIEW_HOST;
  const logout = await run('/owner/logout', { method: 'POST', headers: { origin, cookie: owner } });
  assert.equal(logout.headers.get('location'), '/owner/login');
  assert.match(logout.headers.get('set-cookie'), /Max-Age=0/);
  assert.equal(writes(db), before);
});

test('owner maintenance UI and scoped API share history, reject stale forms and isolate prior owner records', async t => {
  const { env, get, run, owner, db, catalog, writes } = await householdFixture(t);
  const initial = writes(catalog);
  const first = await get('/projects');
  assert.equal(first.status, 200);
  assert.match(first.headers.get('cache-control'), /private, no-store/);
  assert.match(first.headers.get('content-security-policy'), /form-action 'self'/);
  assert.match(first.headers.get('x-robots-tag'), /noindex/);
  const html = await first.text();
  assert.match(html, /Maintenance projects/);
  assert.doesNotMatch(html, /Site publishing|\/renewals|cloudflareinsights|<iframe/);
  const token = html.match(/name="token" value="([a-f0-9]{32})"/)?.[1];
  assert.ok(token);
  const cookie = owner + '; ' + first.headers.get('set-cookie').split(';')[0];
  const submit = (path, input, overrides) => run(path, {
    method: 'POST', headers: { cookie, origin, ...overrides }, body: new URLSearchParams({ token, ...input }),
  });
  const project = { command: 'project', title: 'Synthetic maintenance' };
  assert.equal((await submit('/projects', project, { origin: 'https://theduganhouse.com' })).status, 403);
  assert.equal((await submit('/projects', project, { cookie: owner })).status, 403);
  const created = await submit('/projects', project);
  assert.equal(created.status, 303);
  const link = created.headers.get('location');
  const list = await (await get('/api/projects')).json();
  assert.equal(list.projects.length, 1);
  const id = list.projects[0].id;
  assert.equal(link, '/projects?project=' + id);
  const task = { command: 'add', title: 'Replace filter', priority: 'P2', assignee: 'self' };
  assert.equal((await submit(link, task)).status, 303);
  const cards = '/api/projects/' + id + '/cards';
  const card = (await (await get(cards)).json()).cards[0];
  const append = (from, assignee) => run(cards, {
    method: 'POST', headers: { cookie: owner, origin: from, 'content-type': 'application/json' },
    body: JSON.stringify({ title: 'Unused request', assignee }),
  });
  assert.equal((await append('https://theduganhouse.com', null)).status, 403);
  assert.equal((await append(origin, 'second')).status, 422);
  assert.equal((await (await get(cards)).json()).cards.length, 1);
  const edit = { ...task, command: 'edit', title: 'Replace kitchen filter', id: card.id, status: 'proposed', version: 1 };
  assert.equal((await submit(link, edit)).status, 303);
  assert.equal((await submit(link, edit)).status, 409);
  const revisions = cards + '/' + card.id + '/history';
  const history = link + '&task=' + card.id;
  const page = await (await get(history)).text();
  assert.match(page, /Task history[\s\S]*1 · Replace filter[\s\S]*2 · Replace kitchen filter/);
  assert.doesNotMatch(page, /<form|Site publishing|@example\.com/);
  assert.deepEqual((await (await get(revisions)).json()).history.map(r => r.title), [task.title, edit.title]);
  const after = writes(db);
  for (const path of ['https://theduganhouse.com/', 'https://admin.theduganhouse.com/projects',
    'https://private.theduganhouse.com/pm', 'https://admin.duganlabs.com/projects']) {
    assert.doesNotMatch(await (await get(path)).text(), /Synthetic maintenance|Replace kitchen filter/);
  }
  env.GREENPUT_OWNER_ID = 'replacement';
  assert.deepEqual((await (await get('/api/projects')).json()).projects, []);
  for (const path of [link, history, cards, revisions]) {
    const hidden = await get(path);
    assert.equal(hidden.status, 404);
    assert.doesNotMatch(await hidden.text(), /Synthetic maintenance|Replace kitchen filter/);
  }
  assert.equal((await submit(link, task)).status, 404);
  assert.equal(writes(db), after);
  assert.equal(writes(catalog), initial);
});

test('verified owner transfer and restoration retain separate maintenance projects and histories', async t => {
  const { env, run, get, owner, signed, db, catalog, writes } = await householdFixture(t);
  const formerEmails = env.OWNER_EMAILS;
  const second = await signed('second');
  const root = '/api/projects';
  const send = (cookie, path, data, method = 'POST') => run(path, {
    method, headers: { cookie, origin, 'content-type': 'application/json' }, body: JSON.stringify(data),
  });
  const create = async (cookie, title, task) => {
    const created = await send(cookie, root, { title });
    assert.equal(created.status, 201);
    const { project } = await created.json();
    const cards = `${root}/${project.id}/cards`;
    const added = await send(cookie, cards, { title: task });
    assert.equal(added.status, 201);
    const { card } = await added.json();
    const detail = `${cards}/${card.id}`;
    assert.equal((await send(cookie, detail, { version: 1, title: task + ' revised' }, 'PATCH')).status, 200);
    return { project, cards, detail, history: detail + '/history' };
  };
  const assertOwn = async (cookie, record, task) => {
    assert.deepEqual((await (await get(root, cookie)).json()).projects.map(row => row.id), [record.project.id]);
    assert.equal((await (await get(record.cards, cookie)).json()).cards.length, 1);
    assert.deepEqual((await (await get(record.history, cookie)).json()).history.map(row => row.title), [task, task + ' revised']);
  };
  const assertOther = async (cookie, record) => {
    const before = writes(db);
    for (const path of [record.cards, record.history, '/projects?project=' + record.project.id]) {
      assert.equal((await get(path, cookie)).status, 404);
    }
    assert.equal((await send(cookie, record.cards, { title: 'Unauthorized addition' })).status, 404);
    assert.equal((await send(cookie, record.detail, { version: 2, title: 'Unauthorized change' }, 'PATCH')).status, 404);
    assert.equal(writes(db), before);
  };
  const siteWrites = writes(catalog);
  const firstRecord = await create(owner, 'First home project', 'First task');
  assert.equal((await get(root, second)).status, 403);
  env.OWNER_EMAILS = 'second@example.com,primary@example.com';
  env.GREENPUT_OWNER_ID = 'replacement';
  assert.equal((await get(root, owner)).status, 403);
  assert.deepEqual((await (await get(root, second)).json()).projects, []);
  await assertOther(second, firstRecord);
  const nextRecord = await create(second, 'Second home project', 'Second task');
  await assertOwn(second, nextRecord, 'Second task');
  await assertOther(second, firstRecord);
  env.OWNER_EMAILS = formerEmails;
  env.GREENPUT_OWNER_ID = 'primary';
  assert.equal((await get(root, second)).status, 403);
  await assertOwn(owner, firstRecord, 'First task');
  await assertOther(owner, nextRecord);
  assert.equal(writes(catalog), siteWrites);
  assert.equal(db.prepare('SELECT count(*) n FROM business_projects').get().n, 2);
  assert.equal(db.prepare('SELECT count(*) n FROM business_project_cards').get().n, 4);
});
