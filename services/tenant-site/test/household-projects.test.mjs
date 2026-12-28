import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registrationDb } from '../../../libs/greenput/test/registration-d1.mjs';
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

test('verified owner transfer and restoration retain separate maintenance and renewal histories', async t => {
  const { env, run, get, owner, signed, db, catalog, writes } = await householdFixture(t);
  db.exec(readFileSync(new URL('../migrations/household/0001-renewals.sql', import.meta.url), 'utf8'));
  env.HOUSEHOLD_RENEWALS_ENABLED = 'true';
  const business = registrationDb(t, ['051-business-projects']);
  env.GREENPUT_DB = business.DB;
  const businessWrites = writes(business.db);
  const renewal = async cookie => {
    const res = await get('/renewals', cookie);
    assert.equal(res.status, 200);
    const html = await res.text();
    const csrf = res.headers.get('set-cookie').split(';')[0];
    const forms = [...html.matchAll(/<form[^>]*>([\s\S]*?)<\/form>/g)].map(([,fragment]) =>
      Object.fromEntries([...fragment.matchAll(/<input type="hidden"[^>]*name="([^"]+)" value="([^"]+)"/g)]
        .map(([,key,value]) => [key,value])));
    const submit = (command, values, actor = cookie) => {
      const fields = forms.find(form => form.command === command);
      assert.ok(fields, command);
      return run('/renewals', { method: 'POST', headers: { cookie: actor + '; ' + csrf, origin },
        body: new URLSearchParams({...fields,...values}) });
    };
    return {html,submit};
  };
  const recordRenewal = async (cookie,label) => {
    const empty = await renewal(cookie);
    assert.equal((await empty.submit('add', {label,date:'2028-03-01'})).status,303);
    const created = await renewal(cookie);
    assert.match(created.html,new RegExp(label));
    assert.equal((await created.submit('update',{date:'2028-04-01'})).status,303);
    return renewal(cookie);
  };
  const assertCalendar = async (cookie, own, foreign) => {
    for (const path of ['/renewals','/renewals?history=1']) {
      const result = await get(path,cookie);
      assert.equal(result.status,200);
      const html = await result.text();
      assert.match(html,new RegExp(own));
      assert.doesNotMatch(html,new RegExp(foreign));
    }
  };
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
  const firstRenewal = await recordRenewal(owner,'First subscription');
  assert.equal((await get(root, second)).status, 403);
  env.OWNER_EMAILS = 'second@example.com,primary@example.com';
  env.GREENPUT_OWNER_ID = 'replacement';
  assert.equal((await get(root, owner)).status, 403);
  assert.deepEqual((await (await get(root, second)).json()).projects, []);
  assert.doesNotMatch((await renewal(second)).html,/First subscription/);
  const beforeOtherRenewal = writes(db);
  assert.equal((await firstRenewal.submit('confirm',{},second)).status,409);
  assert.equal(writes(db),beforeOtherRenewal);
  await assertOther(second, firstRecord);
  const nextRecord = await create(second, 'Second home project', 'Second task');
  await recordRenewal(second,'Second subscription');
  await assertCalendar(second,'Second subscription','First subscription');
  await assertOwn(second, nextRecord, 'Second task');
  await assertOther(second, firstRecord);
  env.OWNER_EMAILS = formerEmails;
  env.GREENPUT_OWNER_ID = 'primary';
  assert.equal((await get(root, second)).status, 403);
  await assertCalendar(owner,'First subscription','Second subscription');
  await assertOwn(owner, firstRecord, 'First task');
  await assertOther(owner, nextRecord);
  assert.equal(writes(catalog), siteWrites);
  assert.equal(db.prepare('SELECT count(*) n FROM business_projects').get().n, 2);
  assert.equal(db.prepare('SELECT count(*) n FROM business_project_cards').get().n, 4);
  assert.deepEqual(db.prepare('SELECT owner_id, count(*) n FROM household_renewals GROUP BY owner_id ORDER BY owner_id').all().map(row=>[row.owner_id,row.n]),[['primary',2],['replacement',2]]);
  assert.equal(writes(business.db),businessWrites);
  assert.equal(business.db.prepare('SELECT count(*) n FROM business_projects').get().n,0);
  assert.equal(business.db.prepare("SELECT count(*) n FROM sqlite_master WHERE name='household_renewals'").get().n,0);
});
