import test from 'node:test';
import assert from 'node:assert/strict';
import { canTransition } from '../../pm/src/fsm.js';
import { tenantExperience } from '../src/experiences.js';
import { createProjectStore } from '../src/projects.js';
import { projectPage } from '../src/project-page.js';
import { registrationDb } from './registration-d1.mjs';

const tenant = tenantExperience('theduganhouse');
const origin = 'https://app.' + tenant.domain;
const manifest = { siteName: 'TheDuganHouse', brand: { mark: tenant.siteId, primary: '#7d9a7e' } };
const owner = { subject: 'synthetic-owner', verified: true, owner: true,
  memberships: [{ siteId: tenant.siteId, role: 'owner', active: true }] };

async function pageFixture(t) {
  t.mock.method(globalThis, 'fetch', () => assert.fail('unexpected external request'));
  const { DB, db } = registrationDb(t, ['051-business-projects']);
  const store = createProjectStore(DB, { canTransition, household: true });
  const send = (path, init, principal = owner) => projectPage(new Request(new URL(path, origin), init),
    { principal, tenant, store, manifest, nonce: 'example', household: true });
  const start = await send('/projects');
  assert.equal(start.status, 200);
  assert.match(start.headers.get('cache-control'), /private, no-store/);
  assert.match(start.headers.get('x-robots-tag'), /noindex/);
  assert.match(start.headers.get('content-security-policy'), /form-action 'self'/);
  const setCookie = start.headers.get('set-cookie');
  assert.match(setCookie, /^__Host-project-form=[a-f0-9]{32}; HttpOnly; Secure; SameSite=Strict; Path=\//);
  const cookie = setCookie.split(';')[0];
  const html = await start.text();
  const token = html.match(/name="token" value="([a-f0-9]{32})"/)?.[1];
  assert.equal(cookie, '__Host-project-form=' + token);
  assert.match(html, /Maintenance projects/);
  assert.match(html, /href="\/owner\/logout"/);
  assert.match(html, /method="post" action="\/projects" aria-label="New project"/);
  assert.doesNotMatch(html, /Site publishing|\/renewals|\/pm\b|synthetic-owner|<iframe|cloudflareinsights/);
  const submit = (path, fields, headers, principal) => send(path, {
    method: 'POST', headers: { origin, cookie, ...headers }, body: new URLSearchParams({ token, ...fields }),
  }, principal);
  const changes = () => db.prepare('SELECT total_changes() AS writes').get().writes;
  return { send, submit, changes, cookie };
}

test('household project forms write one revision at a time and completed tasks keep read-only history', async t => {
  const { send, submit, changes, cookie } = await pageFixture(t);
  const created = await submit('/projects', { command: 'project', title: 'Seasonal checks' });
  assert.equal(created.status, 303);
  const page = created.headers.get('location');
  assert.match(page, /^\/projects\?project=[a-f0-9-]{36}$/);
  const result = created.headers.get('set-cookie').split(';')[0];
  const opened = await send(page, { headers: { cookie: cookie + '; ' + result } });
  assert.match(opened.headers.get('set-cookie'), /__Host-project-result=; Max-Age=0/);
  const html = await opened.text();
  assert.match(html, /Project created\./);
  assert.match(html, /New task/);
  const add = { command: 'add', title: 'Replace filter', priority: 'P2', assignee: 'self' };
  assert.equal((await submit(page, add)).status, 303);
  const task = await (await send(page)).text();
  const id = task.match(/name="id" value="([a-f0-9-]{36})"/)?.[1];
  assert.ok(id);
  assert.ok(task.includes('href="' + page + '&amp;task=' + id + '"'));
  assert.match(task, /<summary[^>]*>[\s\S]*?Replace filter[\s\S]*?Normal[\s\S]*?Me[\s\S]*?<\/summary>/);
  assert.match(task, /name="version" value="1"/);
  assert.doesNotMatch(task, /synthetic-owner|<select|name="status" value="done"/);
  const edit = { ...add, id, title: 'Replace kitchen filter', command: 'edit', version: 1, status: 'proposed' };
  assert.equal((await submit(page, edit)).status, 303);
  const before = changes();
  const stale = await submit(page, { ...edit, title: 'Stale task' });
  assert.equal(stale.status, 409);
  const conflict = await stale.text();
  assert.match(conflict, /This task changed/);
  assert.match(conflict, /Replace kitchen filter/);
  assert.doesNotMatch(conflict, /Stale task/);
  assert.equal(changes(), before);
  let version = edit.version;
  for (const status of ['accepted', 'in_progress', 'review', 'done']) {
    version++;
    assert.equal((await submit(page, { ...edit, status, version })).status, 303);
  }
  const done = await (await send(page)).text();
  assert.match(done, /<h2>Done<\/h2>/);
  assert.doesNotMatch(done, /Save changes|command" value="edit"/);
  const history = page + '&task=' + id;
  const log = await (await send(history)).text();
  assert.match(log, /Task history[\s\S]*1 · Replace filter[\s\S]*6 · Replace kitchen filter/);
  assert.doesNotMatch(log, /<form|synthetic-owner/);
  const back = log.match(/<a[^>]+href="([^"]+)"[^>]*>Return to project<\/a>/);
  assert.equal(back?.[1], page);
  assert.equal((await submit(history, edit)).status, 400);
  assert.equal((await submit(page, { ...edit, version: 6 })).status, 409);
  assert.equal(changes(), before + 4);
});

test('household writes require the rendered form and current owner, including saved links after reassignment', async t => {
  const { send, submit, changes } = await pageFixture(t);
  const create = { command: 'project', title: 'Seasonal checks' };
  const start = changes();
  for (const override of [{ cookie: '' }, { origin: 'https://' + tenant.domain }]) {
    assert.equal((await submit('/projects', create, override)).status, 403);
  }
  assert.equal((await submit('/projects', { ...create, token: '' })).status, 403);
  assert.equal((await submit('/projects', { ...create, extra: 'unused' })).status, 400);
  const invalid = await submit('/projects', { ...create, title: 'Check <name>' });
  assert.equal(invalid.status, 400);
  const alert = await invalid.text();
  assert.match(alert, /aria-invalid="true"/);
  assert.match(alert, /Check &lt;name&gt;/);
  assert.doesNotMatch(alert, /Check <name>/);
  assert.equal(changes(), start);
  const path = (await submit('/projects', create)).headers.get('location');
  const add = { command: 'add', priority: 'P1', title: 'Service furnace', assignee: 'none' };
  assert.equal((await submit(path, add)).status, 303);
  const id = (await (await send(path)).text()).match(/name="id" value="([a-f0-9-]{36})"/)?.[1];
  assert.ok(id);
  const before = changes();
  const replacement = { ...owner, subject: 'replacement-owner' };
  const list = await send('/projects', {}, replacement);
  assert.equal(list.status, 200);
  assert.doesNotMatch(await list.text(), /Seasonal checks|Service furnace/);
  for (const saved of [path, path + '&task=' + id]) {
    const denied = await send(saved, {}, replacement);
    assert.equal(denied.status, 404);
    assert.doesNotMatch(await denied.text(), /Seasonal checks|Service furnace|<form/);
  }
  assert.equal((await submit(path, add, {}, replacement)).status, 404);
  assert.equal((await send(path, {}, { ...owner, owner: false })).status, 403);
  assert.equal((await send(path, { method: 'HEAD' })).body, null);
  assert.equal((await send(path, { method: 'DELETE' })).status, 405);
  assert.equal((await send('https://admin.' + tenant.domain + path)).status, 404);
  assert.equal(changes(), before);
});
