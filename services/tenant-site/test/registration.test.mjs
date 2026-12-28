import '../../leads/test/_ts.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import leads from '../../leads/src/index.js';
import { registrationDb } from '../../../libs/greenput/test/registration-d1.mjs';
import { d1 } from '../../leads/test/_d1.mjs';
import { memoryTenantConfigStore } from '@duganlabs/greenput';
import { loadAllDomainConfigs } from '../../../tools/greenput/seed-all-domains.mjs';
import { registrationRoute } from '../src/registration-routes.js';

import { createTenantSiteWorker } from '../src/index.js';

function setup(t, useWorker = false) {
  const store = memoryTenantConfigStore(loadAllDomainConfigs().map((site, index) => ({
    ...site, tenantId: index + 1,
  })));
  const source = d1();
  t.after(() => source.db.close());
  const portal = registrationDb(t, ['053-tenant-handoffs']);
  const env = {
    GREENPUT_DB: portal.DB, GREENPUT_SESSIONS: portal.SESSIONS, INVITATION_KEY: crypto.randomUUID(),
    LEADS: { fetch: (url, init) => leads.fetch(new Request(url, init), { DB: source.DB }, { waitUntil() {} }) },
  };
  const worker = createTenantSiteWorker({ store, enablePrivateApps: true });
  const run = (path, init = {}) => {
    const request = new Request('https://' + path, init);
    return useWorker ? worker.fetch(request, env) : registrationRoute(request, env, { store });
  };
  const get = (path, cookie) => run(path, { headers: { cookie } });
  const post = (host, path, cookie, body) => run(host + path, {
    method: 'POST', headers: { origin: 'https://' + host, cookie, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  return { run, get, post, portal, env, store };
}

test('only intended session and registration paths match, with published tenant and trusted bindings', async t => {
  const { run, get, post, portal, env, store } = setup(t);
  assert.equal(await run('greenput.com/api/registration/t4bs/register'), null);
  assert.equal(await run('private.greenput.com/api/auth/login/options'), null);
  assert.equal(await run('account.greenput.com/login'), null);
  assert.equal((await get('account.t4bs.com/api/registration/t4bs/list', '')).status, 404);
  assert.equal((await post('account.greenput.com', '/api/registration/t4bs/list', '', {})).status, 401);
  const person = portal.account('member');
  const list = () => post('api.greenput.com', '/api/registration/t4bs/list', person.cookie, {});
  assert.equal((await list()).status, 403);
  const active = store.getActiveByHostname('greenput.com');
  for (const entry of [
    null, { ...active, role: 'private' }, { ...active, hostname: 'other.example.com' },
    { ...active, canonicalOrigin: 'https://example.com' },
    { ...active, config: { ...active.config, status: 'archived' } },
    { ...active, config: { ...active.config, manifest: { siteId: 't4bs' } } },
  ]) {
    store.getActiveByHostname = () => entry;
    assert.equal((await list()).status, 404);
  }
  store.getActiveByHostname = () => { throw new Error('offline'); };
  assert.equal((await list()).status, 503);
  store.getActiveByHostname = () => active;
  delete env.GREENPUT_SESSIONS;
  assert.equal((await list()).status, 503);
  assert.equal(portal.db.prepare('SELECT COUNT(*) n FROM tenant_invitations').get().n, 0);
});

test('registration adapter verifies portal membership, closed registration, import review and one-use enrollment', async (t) => {
  const { portal, post, get, run, env } = setup(t, true);
  const admin = portal.account('manager');
  const visitor = portal.account('visitor');
  portal.assign('t4bs', admin.subject, 'admin');
  const action = (who, path, body = {}) =>
    post('account.greenput.com', '/api/registration/' + path, who.cookie, body);
  assert.equal((await action(visitor, 'pendingbusiness/register')).status, 403);
  assert.equal((await action(visitor, 't4bs/register')).status, 403);
  assert.equal((await action(visitor, 'basenative/register')).status, 403);
  assert.equal(portal.db.prepare('SELECT COUNT(*) AS n FROM tenant_memberships WHERE consumer_id=?').get(visitor.subject).n, 0);
  assert.equal((await action(visitor, 't4bs/list')).status, 403);
  const review = await action(admin, 't4bs/review', { emails: [visitor.email] });
  assert.equal(review.status, 200);
  const [{ id }] = (await review.json()).result;
  const approval = await action(admin, 't4bs/approve', { id, email: visitor.email });
  assert.equal(approval.status, 200);
  const { token } = (await approval.json()).result;
  const enrollment = await action(visitor, 't4bs/accept', { token });
  assert.equal(enrollment.status, 200);
  assert.deepEqual((await enrollment.json()).memberships, [
    { siteId: 't4bs', role: 'player', active: true },
  ]);
  assert.equal((await action(visitor, 't4bs/accept', { token })).status, 409);
  // gp_portal is scoped to GreenPut. A different origin must perform a
  // separate authorized handoff, never read the supplied cookie directly.
  const issue = () => post('account.greenput.com', '/api/session/authorize', visitor.cookie, { hostname: 'play.t4bs.com' });
  assert.equal((await issue()).status, 503);
  env.GREENPUT_HANDOFF_KEY = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))));
  assert.equal((await get('play.t4bs.com/api/session/current', visitor.cookie)).status, 401);
  const { action: target, proof } = await (await issue()).json();
  assert.equal(target, 'https://play.t4bs.com/api/session/claim');
  const claim = () => run('play.t4bs.com/api/session/claim', {
    method: 'POST', headers: { origin: 'https://account.greenput.com' }, body: new URLSearchParams({ proof }),
  });
  const session = await claim();
  assert.equal(session.status, 303);
  assert.equal((await claim()).status, 403);
  const local = session.headers.get('set-cookie').split(';')[0];
  assert.equal((await get('play.t4bs.com/api/session/current', local)).status, 200);
  assert.equal((await get('account.t4bs.com/api/session/current', local)).status, 401);
  assert.equal((await get('admin.t4bs.com/api/session/current', local)).status, 403);
  portal.tokens.delete('portal:' + visitor.token);
  assert.equal((await get('play.t4bs.com/api/session/current', local)).status, 401);
  env.ALLOW_PREVIEW_HOST = 'true';
  assert.equal((await action(admin, 't4bs/review', { emails: [visitor.email] })).status, 403);
});
