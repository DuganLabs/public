import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { canTransition } from '../../pm/src/fsm.js';
import { createExperienceRegistry, tenantExperience } from '../src/experiences.js';
import { createRegistrationStore } from '../src/invitations.js';
import { createProjectStore, projectRoutes } from '../src/projects.js';
import { registrationDb } from './registration-d1.mjs';

const owner = (siteId) => ({ subject: 'primary', verified: true, owner: true,
  memberships: [{ siteId, role: 'owner', active: true }] });

function caller(store, tenant, principal, label = 'admin') {
  const origin = 'https://' + label + '.' + tenant.domain;
  return async function send(path = '', data, method = data ? 'POST' : 'GET', changes = {}) {
    const request = new Request(origin + '/api/projects' + path, {
      method, headers: { origin, 'content-type': 'application/json', ...changes },
      ...(data ? { body: JSON.stringify(data) } : {}),
    });
    const response = await projectRoutes(request, { tenant, principal, store });
    assert.equal(response.headers.get('cache-control'), 'no-store');
    return { status: response.status, ...await response.json() };
  };
}

test('business boards use the PM state graph without a GitHub dependency and preserve revision history', async (t) => {
  const { DB } = registrationDb(t, ['051-business-projects']);
  const store = createProjectStore(DB, { canTransition });
  const tenant = tenantExperience('hipowerinc');
  const api = caller(store, tenant, owner(tenant.siteId));
  assert.deepEqual((await api()).projects, []);
  assert.equal((await api('', { title: 'Unauthorized' }, 'POST', { origin: 'https://example.com' })).status, 403);
  assert.equal((await api('', { title: 'x', siteId: 'other' })).status, 400);
  const { project } = await api('', { title: 'Inspection' });
  assert.equal((await api()).projects[0].title, 'Inspection');
  const path = '/' + project.id + '/cards';
  assert.equal((await api(path, { title: '<script>' })).status, 400);
  assert.equal((await api(path, { title: 'Assignment', assignee: 'other' })).status, 422);
  const { card } = await api(path, { title: 'Review checklist', priority: 'P1', assignee: 'primary' });
  const cardPath = path + '/' + card.id;
  const edit = (data) => api(cardPath, data, 'PATCH');
  assert.equal(card.status, 'idea');
  assert.equal((await edit({ version: 1, status: 'done' })).status, 422);
  const race = await Promise.all([
    edit({ version: 1, status: 'proposed' }), edit({ version: 1, status: 'proposed' }),
  ]);
  assert.deepEqual(race.map((result) => result.status).sort(), [200, 409]);
  let version = 2;
  for (const status of ['accepted', 'in_progress', 'blocked', 'in_progress', 'review', 'done']) {
    const result = await edit({ version, status });
    assert.equal(result.status, 200);
    assert.equal(result.card.status, status);
    assert.equal(result.card.version, ++version);
  }
  assert.equal((await edit({ version, title: 'Rewrite terminal work' })).status, 409);
  assert.deepEqual((await api(path)).cards.map((c) => c.status), ['done']);
  const { history } = await api(cardPath + '/history');
  assert.equal(history.length, version);
  assert.equal(history.at(-1).updatedBy, 'primary');
  assert.equal((await api(cardPath + '/history?after=7')).history[0].status, 'done');
  assert.equal((await api(path, { title: 'bad', status: 'done' })).status, 400);

  const outsider = caller(store, tenant, owner('greenput'));
  assert.equal((await outsider(path)).status, 403);
  const engineering = caller(store, tenantExperience('duganlabs'), owner('duganlabs'));
  assert.equal((await engineering()).status, 404);
  const privateSite = caller(store, tenant, owner(tenant.siteId), 'private');
  assert.equal((await privateSite(path)).status, 404);
});

test('contributors see only current assignments and cannot approve, reassign or fetch historical data', async (t) => {
  const portal = registrationDb(t, ['051-business-projects']);
  const registry = createExperienceRegistry(['one', 'two'].map((siteId) => ({
    siteId, domain: siteId + '.example.com', registration: 'invite-only',
    subdomains: [{ label: 'work', surface: 'projects', access: 'roles', publication: 'application',
      roles: ['contributor', 'employee'] }],
  })));
  const one = registry.one;
  const two = registry.two;
  const store = createProjectStore(portal.DB, { canTransition, registry });
  const registration = createRegistrationStore(portal.DB, { registry });
  const employee = portal.account('employee');
  const admin = portal.account('manager');
  const outsider = portal.account('external');
  portal.assign('one', employee.subject, 'contributor');
  portal.assign('one', admin.subject, 'admin');
  portal.assign('two', outsider.subject, 'employee');
  const team = await registration.principal(one, employee);
  const manager = caller(store, one, await registration.principal(one, admin));
  const member = caller(store, one, team, 'work');
  assert.equal((await caller(store, one, team)()).status, 403);
  const { project } = await manager('', { title: 'Service check' });
  const path = '/' + project.id + '/cards';
  const other = caller(store, two, owner(two.siteId));
  assert.deepEqual((await other()).projects, []);
  assert.equal((await other(path)).status, 404);
  assert.equal((await other(path, { title: 'Cross-tenant write' })).status, 404);
  assert.equal((await member(path)).status, 404);
  assert.equal((await member('', { title: 'Forbidden' })).status, 403);
  assert.equal((await manager(path, { title: 'Unrelated', assignee: outsider.subject })).status, 422);
  const { card } = await manager(path, { title: 'Assigned', assignee: employee.subject });
  await manager(path, { title: 'Private' });
  assert.equal((await member()).projects.length, 1);
  assert.deepEqual((await member(path)).cards.map((row) => row.title), ['Assigned']);
  const task = path + '/' + card.id;
  assert.equal((await member(task + '/history')).status, 403);
  assert.equal((await member(task, { version: 1, assignee: null }, 'PATCH')).status, 403);
  assert.equal((await member(task, { version: 1, status: 'proposed' }, 'PATCH')).status, 403);
  await manager(task, { version: 1, status: 'proposed' }, 'PATCH');
  await manager(task, { version: 2, status: 'accepted' }, 'PATCH');
  assert.equal((await member(task, { version: 3, status: 'in_progress' }, 'PATCH')).status, 200);
  assert.equal((await member(task, { version: 4, status: 'review' }, 'PATCH')).status, 200);
  assert.equal((await manager(task, { version: 5, status: 'done' }, 'PATCH')).status, 403);
  assert.equal((await manager(task, { version: 5, assignee: null }, 'PATCH')).status, 200);
  assert.equal((await member(path)).status, 404);
  assert.deepEqual((await member()).projects, []);
  assert.equal((await member(task, { version: 6, status: 'in_progress' }, 'PATCH')).status, 404);
});

test('household projects quarantine entire mixed histories, including tasks later reassigned to the creator', async t => {
  const { db, DB } = registrationDb(t, ['051-business-projects']);
  const tenant = tenantExperience('theduganhouse');
  const store = createProjectStore(DB, { canTransition, household: true });
  const primary = owner(tenant.siteId);
  const api = caller(store, tenant, primary, 'app');
  const other = caller(store, tenant, { ...primary, subject: 'second' }, 'app');
  const { project } = await api('', { title: 'Synthetic project' });
  const path = '/' + project.id + '/cards';
  const { card } = await api(path, { title: 'Valid task' });
  const append = db.prepare(`INSERT INTO business_project_cards
    (site_id,project_id,id,version,title,status,priority,assignee,updated_at,updated_by)
    VALUES (?,?,?,?,'Restricted legacy task','idea','P2',?,1,?)`);
  const cases = [
    [[1, 'primary', 'second']],
    [[1, 'second', 'primary']],
    [[1, null, 'second'], [2, 'primary', 'primary']],
    [[1, null, 'primary'], [2, 'second', 'primary'], [3, null, 'primary']],
    [[1, 'primary', 'primary'], [2, null, 'second']],
    [[2, null, 'primary']],
    [[1.5, null, 'primary'], [2, null, 'primary']],
  ];
  for (const revisions of cases) {
    const id = crypto.randomUUID();
    const task = path + '/' + id;
    for (const revision of revisions) append.run(tenant.siteId, project.id, id, ...revision);
    for (const read of [api, other]) {
      assert.equal((await read(task + '/history')).status, 404);
      assert.equal((await read(task + '/history?after=1')).status, 404);
      assert.equal((await read(task, { version: revisions.at(-1)[0], assignee: null }, 'PATCH')).status, 404);
    }
  }
  assert.deepEqual((await api(path)).cards, [card]);
  assert.deepEqual((await api(path + '?after=' + card.id)).cards, []);
  assert.equal((await other(path)).status, 404);
  assert.equal((await api(path + '/' + card.id, { version: 1, assignee: 'primary' }, 'PATCH')).status, 200);
  assert.equal((await api(path, { title: 'New task' })).status, 201);
  assert.equal(db.prepare('SELECT count(*) n FROM business_project_cards').get().n, cases.flat().length + 3);
});

test('household appends recheck the creator and prior revisions inside the write statement', async t => {
  const { db, DB } = registrationDb(t, ['051-business-projects']);
  const tenant = tenantExperience('theduganhouse');
  // The timestamp is requested after the preflight read and before the INSERT.
  let concurrentWrite;
  const clock = () => {
    concurrentWrite?.();
    concurrentWrite = undefined;
    return 1;
  };
  const store = createProjectStore(DB, { canTransition, household: true, clock });
  const api = caller(store, tenant, owner(tenant.siteId), 'app');
  for (const change of ['creator-before-add', 'creator-before-edit', 'author', 'assignee']) {
    const { project } = await api('', { title: 'Separate project' });
    const path = '/' + project.id + '/cards';
    const adding = change === 'creator-before-add';
    const { card } = adding ? {} : await api(path, { title: 'Original task' });
    concurrentWrite = () => {
      if (change.startsWith('creator')) {
        db.prepare("UPDATE business_projects SET created_by='second' WHERE id=?").run(project.id);
      } else if (change === 'author') {
        db.prepare("UPDATE business_project_cards SET updated_by='second' WHERE id=?").run(card.id);
      } else {
        db.prepare("UPDATE business_project_cards SET assignee='second' WHERE id=?").run(card.id);
      }
    };
    const response = adding ? await api(path, { title: 'Unexpected task' })
      : await api(path + '/' + card.id, { version: 1, title: 'Unexpected edit' }, 'PATCH');
    assert.equal(response.status, 409, change);
    assert.equal(concurrentWrite, undefined);
    const rows = db.prepare('SELECT count(*) n FROM business_project_cards WHERE project_id=?').get(project.id);
    assert.equal(rows.n, adding ? 0 : 1, change);
  }
});

test('isolated household store needs only the maintenance schema and preserves each owner history', async t => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const schema = readFileSync(new URL('../../../apps/greenput-platform/workspace/migrations/051-business-projects.sql', import.meta.url), 'utf8');
  db.exec(schema);
  const statement = (sql, args = []) => ({
    bind: (...values) => statement(sql, values),
    all: () => ({ results: db.prepare(sql).all(...args) }),
    first: () => db.prepare(sql).get(...args) ?? null,
    run: () => ({ meta: db.prepare(sql).run(...args) }),
  });
  const home = { prepare: sql => statement(sql) };
  const business = registrationDb(t, ['051-business-projects']);
  const tenant = tenantExperience('theduganhouse');
  const store = createProjectStore(home, { canTransition, household: true });
  const first = caller(store, tenant, owner(tenant.siteId), 'app');
  const second = caller(store, tenant, { ...owner(tenant.siteId), subject: 'secondary-owner' }, 'app');
  const { project } = await first('', { title: 'Synthetic home project' });
  const cardPath = '/' + project.id + '/cards';
  const { card } = await first(cardPath, { title: 'Synthetic task', assignee: 'primary' });
  assert.equal((await first(cardPath + '/' + card.id, { version: 1, title: 'Revised task' }, 'PATCH')).status, 200);
  assert.deepEqual((await second()).projects, []);
  const { project: secondProject } = await second('', { title: 'Another synthetic project' });
  assert.notEqual(secondProject.id, project.id);
  assert.deepEqual((await first()).projects.map(row => row.id), [project.id]);
  assert.equal((await first(cardPath + '/' + card.id + '/history')).history.length, 2);
  assert.equal(business.db.prepare('SELECT count(*) AS n FROM business_projects').get().n, 0);
  assert.equal(db.prepare('SELECT count(*) AS n FROM business_projects').get().n, 2);
});