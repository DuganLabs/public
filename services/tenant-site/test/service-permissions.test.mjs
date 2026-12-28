import test from 'node:test';
import assert from 'node:assert/strict';
import { TENANT_EXPERIENCES as registry } from '@duganlabs/greenput/experiences';
import { fixture, consumerId, workspaceId } from '../../../libs/greenput/test/governance-fixture.mjs';
import { loadAllDomainConfigs } from '../../../tools/greenput/seed-all-domains.mjs';
import { servicePermissionsPage } from '../src/service-permissions.js';

const origin = 'https://account.hipowerinc.com';
const offer = 'inspection/' + 'b'.repeat(64);
const query = '?estimate=' + offer;
const tenant = registry.hipowerinc;
const manifest = loadAllDomainConfigs().find(site => site.slug === tenant.siteId).manifest;

function setup(t) {
  const { db, env } = fixture(t);
  Object.assign(env, { HIPOWER_REQUESTS_ENABLED: 'true', GREENPUT_OWNER_ID: consumerId,
    TENANT_WORKSPACES: { hipowerinc: workspaceId } });
  db.exec("UPDATE consumer_data_businesses SET source='hipowerinc' WHERE workspace_id='north'");
  db.exec("UPDATE consumer_data_policies SET mode='grant_keep', retention_trigger='granted', retention_ms=180000 WHERE id='quote'");
  const identity = { owner: true, subject: consumerId, verified: true,
    memberships: [{ siteId: tenant.siteId, role: 'owner', active: true }] };
  const scope = { tenant, registry, identity, nonce: 'fixture', manifest,
    entry: { slug: tenant.siteId, tenantId: 1, config: { tenantId: 1 } } };
  const visit = (path = '/', init) => servicePermissionsPage(new Request(origin + path, init), env, scope);
  async function open(search = query) {
    const response = await visit('/' + search);
    assert.equal(response.status, 200);
    const html = await response.text();
    const cookie = response.headers.get('set-cookie').split(';')[0];
    const token = html.match(/name="token" value="([^"]+)"/)?.[1];
    assert.ok(token);
    const body = new URLSearchParams({ token, workspaceId, action: 'grant', policyId: 'quote', version: 'v1' });
    body.append('fields', 'firstName');
    body.append('fields', 'email');
    const post = (form = body, headers) => visit('/actions' + search,
      { method: 'POST', headers: { cookie, origin, ...headers }, body: form });
    return { html, response, post, body, token };
  }
  return { db, env, scope, visit, open };
}

test('HiPower carries only the local estimate reference through grant and revocation', async t => {
  const { open, db } = setup(t);
  const { html, response, post } = await open();
  assert.ok(html.includes('href="/requests/estimate/' + offer + '"'));
  assert.ok(html.includes('action="/actions' + query + '"'));
  assert.doesNotMatch(html, /South|member@example|name="consumerId"/);
  assert.match(response.headers.get('set-cookie'), /^__Host-service-permission=[a-f0-9]{64}; Path=\/; HttpOnly; Secure; SameSite=Strict; Max-Age=900$/);
  assert.match(response.headers.get('cache-control'), /private, no-store/);
  assert.equal(response.headers.get('referrer-policy'), 'same-origin');
  assert.match(response.headers.get('content-security-policy'), /script-src 'none'; style-src 'nonce-fixture'/);
  assert.doesNotMatch(html, /href="\/_bn\/glass\.css"/);
  assert.match(html, /<style nonce="fixture">[^<]*\.workspace-grid/);
  const saved = await post();
  assert.equal(saved.status, 303);
  assert.equal(saved.headers.get('location'), '/' + query);
  assert.match(saved.headers.get('set-cookie'), /Max-Age=0/);
  const row = db.prepare('SELECT * FROM consumer_data_grants').get();
  assert.equal(row.workspace_id, workspaceId);
  assert.deepEqual(JSON.parse(row.fields_json), ['firstName', 'email']);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM consumer_service_requests').get().n, 0);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM consent_records').get().n, 0);
  const active = await open();
  const revoked = await active.post(new URLSearchParams({ token: active.token, action: 'revoke', workspaceId, grantId: row.id }));
  assert.equal(revoked.status, 303);
  assert.ok(db.prepare('SELECT revoked_at FROM consumer_data_grants').get().revoked_at);
  for (const invalid of ['?estimate=//example.test', query + '&extra=1', query + '/more']) {
    const page = await open(invalid);
    assert.doesNotMatch(page.html, /Return to estimate/);
    assert.ok(page.html.includes('action="/actions"'));
  }
});

test('a customer relink during the terms check invalidates a submitted grant', async t => {
  const { db, env, open } = setup(t);
  const { post } = await open();
  const terms = env.LEADS;
  env.LEADS = { async fetch(...args) {
    const response = await terms.fetch(...args);
    db.exec("INSERT INTO customers(id,workspace_id,first_name,last_name,created_by) VALUES ('another','north','Other','Client','north-admin')");
    db.exec("UPDATE consumer_provider_links SET customer_id='another' WHERE id='link-n'");
    return response;
  } };
  assert.equal((await post()).status, 403);
  assert.equal(db.prepare('SELECT count(*) AS n FROM consumer_data_grants').get().n, 0);
});

test('the primary owner and verified link must still match the submitted permission', async t => {
  const { db, env, scope, visit, open } = setup(t);
  const { body, post } = await open();
  assert.equal((await visit('/actions')).status, 405);
  assert.equal((await visit('/api/account')).status, 404);
  const primary = env.GREENPUT_OWNER_ID;
  env.GREENPUT_OWNER_ID = 'other';
  assert.equal((await post()).status, 403);
  env.GREENPUT_OWNER_ID = primary;
  assert.equal((await post(body, { origin: 'https://account.greenput.com' })).status, 403);
  assert.equal((await post(body, { cookie: '' })).status, 403);
  const other = new URLSearchParams(body);
  other.set('workspaceId', 'south');
  assert.equal((await post(other)).status, 403);
  scope.identity.owner = false;
  assert.equal((await visit()).status, 403);
  assert.equal((await post()).status, 403);
  scope.identity.owner = true;
  scope.identity.memberships[0].active = false;
  assert.equal((await post()).status, 403);
  scope.identity.memberships[0].active = true;
  env.HIPOWER_REQUESTS_ENABLED = 'false';
  assert.equal((await visit()).status, 404);
  env.HIPOWER_REQUESTS_ENABLED = 'true';
  db.exec("UPDATE consumer_accounts SET email_verified_at='2026-02-01' WHERE id='member'");
  assert.equal((await post()).status, 403);
  const refreshed = await open();
  db.exec("UPDATE consumer_provider_links SET id='replacement' WHERE id='link-n'");
  assert.equal((await refreshed.post()).status, 403);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM consumer_data_grants').get().n, 0);
});

test('job retention needs an explicit completed-job choice on the tenant account too', async t => {
  const { db, open } = setup(t);
  db.prepare("UPDATE jobs SET actual_end=? WHERE id='job'").run(new Date(Date.now() - 1000).toISOString());
  const { html, post, token } = await open('');
  assert.match(html, /Completed job \(required\)/);
  assert.match(html, /name="jobId" value="job"/);
  const body = new URLSearchParams({ token, workspaceId, action: 'grant', policyId: 'keep', version: 'v1', fields: 'firstName' });
  const missing = await post(body);
  assert.equal(missing.status, 400);
  assert.match(await missing.text(), /Choose a completed job/);
  const retry = await open('');
  body.set('token', retry.token);
  body.set('jobId', 'job');
  assert.equal((await retry.post(body)).status, 303);
  assert.equal(db.prepare('SELECT job_id FROM consumer_data_grants').get().job_id, 'job');
});
