import test from 'node:test';
import assert from 'node:assert/strict';
import { accountPermissions, origin, page } from './_account-permissions.mjs';

const ordinary = { action: 'grant', workspaceId: 'north', policyId: 'quote', version: 'v1', fields: ['firstName', 'email'] };
const keep = { ...ordinary, policyId: 'keep', fields: ['firstName'] };

async function controls({ get, owner, run }) {
  const response = await get(page);
  assert.equal(response.status, 200);
  const html = await response.text();
  const token = html.match(/name="token" value="([^"]+)"/)?.[1];
  const cookie = response.headers.get('set-cookie')?.split(';')[0];
  assert.ok(token && cookie?.startsWith('__Host-account-form='));
  const submit = (values, headers = {}) => {
    const body = new URLSearchParams({ token });
    for (const [name, value] of Object.entries(values)) {
      if (Array.isArray(value)) value.forEach(item => body.append(name, item));
      else body.set(name, value);
    }
    return run(page + 'actions', {
      method: 'POST', headers: { cookie: owner + '; ' + cookie, origin, ...headers }, body,
    });
  };
  return { html, response, submit, cookie };
}

function saved(response) {
  assert.equal(response.status, 303);
  assert.equal(response.headers.get('location'), '/');
  assert.match(response.headers.get('set-cookie'), /__Host-account-form=.*Max-Age=0/);
}

test('the account grants a scoped read, sees its receipt and revokes the reviewed access', async t => {
  const ctx = await accountPermissions(t);
  const { data, review, read, post, events, get } = ctx;
  const { html, response, submit } = await controls(ctx);
  assert.match(response.headers.get('cache-control'), /private, no-store/);
  assert.match(response.headers.get('content-security-policy'), /script-src 'none'/);
  assert.match(response.headers.get('set-cookie'), /HttpOnly; Secure; SameSite=Strict/);
  assert.equal(response.headers.get('referrer-policy'), 'same-origin');
  assert.match(html, /Refresh status/);
  assert.match(html, /Request status/);
  assert.match(html, /Sharing permissions/);
  assert.doesNotMatch(html, /owner@example|name="consumerId"|name="purpose"/);
  const status = await get(page + 'api/account');
  assert.equal(status.status, 200);
  assert.doesNotMatch(await status.text(), /grants|connections|transactions|firstName/);

  saved(await submit(ordinary));
  const grantId = events()[0].grant_id;
  const form = await review(grantId);
  assert.equal(form.response.status, 200);
  assert.equal((await post(form, { action: 'read', fields: ['firstName'], purpose: 'service' })).response.status, 403);
  data.db.exec("UPDATE consumer_accounts SET first_name='Live sample' WHERE id='member'");
  const selected = await read(form, ['firstName']);
  assert.equal(selected.response.status, 200);
  assert.match(selected.html, /Live sample/);
  assert.doesNotMatch(selected.html, /owner@example/);
  assert.deepEqual(JSON.parse(events()[1].fields_json), ['firstName']);

  const pending = await review(grantId);
  const active = await controls(ctx);
  assert.match(active.html, /Information accessed · North/);
  assert.ok(active.html.includes('name="grantId" value="' + grantId + '"'));
  saved(await active.submit({ action: 'revoke', workspaceId: 'north', grantId }));
  const denied = await read(pending);
  assert.equal(denied.response.status, 403);
  assert.doesNotMatch(denied.html, /Live sample|owner@example/);
  assert.equal((await review(grantId)).response.status, 403);
  assert.deepEqual(events().map(row => row.action), ['grant', 'read', 'revoke', 'deny']);
  assert.match((await controls(ctx)).html, /Access revoked · North/);
});

test('one completed job still requires an explicit choice and revocation survives unlink', async t => {
  const ctx = await accountPermissions(t);
  const { data, completedAt, events } = ctx;
  const { html, submit } = await controls(ctx);
  const jobs = html.match(/<input[^>]+name="jobId"[^>]+>/g);
  assert.equal(jobs.length, 1);
  assert.match(jobs[0], /type="radio".*value="job".* required/);
  assert.doesNotMatch(jobs[0], / checked/);
  const missing = await submit(keep);
  assert.equal(missing.status, 400);
  assert.match(await missing.text(), /Choose a completed job/);
  assert.equal((await submit({ ...keep, jobId: 'other' })).status, 403);
  assert.equal((await submit({ ...keep, jobId: 'job', fields: ['firstName', 'firstName'] })).status, 400);
  assert.equal((await submit({ ...keep, jobId: ['job', 'job'] })).status, 400);
  assert.equal((await submit({ ...keep, jobId: 'job', workspaceId: 'south' })).status, 403);
  assert.deepEqual(events(), []);

  saved(await submit({ ...keep, jobId: 'job' }));
  const grant = data.db.prepare('SELECT * FROM consumer_data_grants').get();
  assert.equal(grant.job_id, 'job');
  assert.equal(grant.trigger_at, completedAt);
  assert.equal(grant.retain_until, completedAt + 3600000);
  assert.deepEqual(JSON.parse(grant.snapshot_json), { firstName: 'First' });
  data.db.exec("DELETE FROM consumer_provider_links WHERE id='link-n'");
  const former = await controls(ctx);
  assert.match(former.html, /Former connection · transaction/);
  saved(await former.submit({ action: 'revoke', workspaceId: 'north', grantId: grant.id }));
  assert.deepEqual(events().map(row => row.action), ['grant', 'revoke']);
  const revoked = await controls(ctx);
  assert.match(revoked.html, /Retained information/);
  assert.doesNotMatch(revoked.html, /Revoke access/);
});

test('account controls require the enabled route, verified owner, form and origin', async t => {
  const ctx = await accountPermissions(t);
  const { env, data, owner, signed, events, get } = ctx;
  const { submit, cookie } = await controls(ctx);
  const other = await signed('other@example.com');
  assert.equal((await get(page, other)).status, 403);
  assert.equal((await submit(ordinary, { cookie: other + '; ' + cookie })).status, 403);
  assert.equal((await submit(ordinary, { origin: 'https://example.com' })).status, 403);
  assert.equal((await submit(ordinary, { cookie: owner })).status, 403);
  assert.equal((await submit({ ...ordinary, token: crypto.randomUUID() })).status, 403);
  assert.equal((await submit({ ...ordinary, consumerId: 'other' })).status, 400);
  data.db.exec("UPDATE consumer_accounts SET email_verified_at='2026-01-02T00:00:00Z' WHERE id='member'");
  assert.equal((await submit(ordinary)).status, 403);
  delete env.GREENPUT_ACCOUNT_PERMISSIONS_ENABLED;
  assert.equal((await submit(ordinary)).status, 404);
  const only = await get(page);
  assert.equal(only.status, 200);
  const html = await only.text();
  assert.match(html, /Request status/);
  assert.doesNotMatch(html, /Sharing permissions|action="\/actions"/);
  assert.deepEqual(events(), []);
});

test('verification must still match at the grant write, even if the terms lookup succeeded', async t => {
  const ctx = await accountPermissions(t);
  const { submit } = await controls(ctx);
  const { env, data, events } = ctx;
  const leads = env.LEADS;
  env.LEADS = { async fetch(...args) {
    const response = await leads.fetch(...args);
    data.db.exec("UPDATE consumer_accounts SET email_verified_at='2026-01-02T00:00:00Z' WHERE id='member'");
    return response;
  } };
  assert.equal((await submit(ordinary)).status, 403);
  assert.deepEqual(events(), []);
  assert.equal(data.db.prepare('SELECT COUNT(*) AS n FROM consumer_data_grants').get().n, 0);
});

test('request status and permissions degrade independently', async t => {
  const ctx = await accountPermissions(t);
  const { data, get } = ctx;
  const current = await controls(ctx);
  assert.match(current.html, /No requests to show/);
  data.db.exec('ALTER TABLE consumer_data_requests RENAME TO unavailable_requests');
  assert.match((await controls(ctx)).html, /Some statuses are unavailable/);
  data.db.exec('ALTER TABLE unavailable_requests RENAME TO consumer_data_requests');
  data.db.exec('ALTER TABLE consumer_data_grants RENAME TO unavailable_grants');
  const failed = await get(page);
  assert.equal(failed.status, 503);
  const body = await failed.text();
  assert.match(body, /Sharing permissions are unavailable/);
  assert.match(body, /No requests to show/);
  assert.doesNotMatch(body, /No active permissions|action="\/actions"/);
});

function seedAccountJobs(db, now) {
  db.exec(`
    INSERT INTO leads(id,workspace_id,first_name,last_name,created_by)
    VALUES ('lead-s','south','First','Last','south-admin');
    INSERT INTO opportunities(id,workspace_id,lead_id,customer_id,title,created_by)
    VALUES ('op-s','south','lead-s','customer-b','Synthetic job','south-admin');
  `);
  const insert = db.prepare(`INSERT INTO jobs
    (id,workspace_id,opportunity_id,customer_id,job_number,title,status,scheduled_start,scheduled_end,actual_end,created_by)
    VALUES (?,?,?,?,?,'Synthetic job',?,?,?,?,?)`);
  for (const [id, number, status, offset, south] of [
    ['recent', '101', 'completed', -10000], ['settled', '102', 'paid', -70000],
    ['foreign', '103', 'invoiced', -30000, true], ['upcoming', '104', 'scheduled', 10000],
    ['future', '105', 'completed', 3600000], ['elapsed', '106', 'completed', -180000],
  ]) {
    const end = new Date(now + offset).toISOString();
    insert.run(id, south ? 'south' : 'north', south ? 'op-s' : 'op', south ? 'customer-b' : 'customer-a',
      number, status, new Date(now + offset - 3600000).toISOString(), end,
      status === 'scheduled' ? null : end, south ? 'south-admin' : 'north-admin');
  }
}


test('the Worker offers only eligible jobs for the current business and retention window', async t => {
  const ctx = await accountPermissions(t);
  const { db } = ctx.data;
  db.exec("UPDATE consumer_data_policies SET retention_ms=180000 WHERE id='keep'");
  seedAccountJobs(db, Date.now());
  const { html, submit } = await controls(ctx);
  const offered = Array.from(html.matchAll(/<input[^>]+name="jobId"[^>]+value="([^"]+)"/g), m => m[1]);
  assert.deepEqual(offered.sort(), ['job', 'recent', 'settled']);
  for (const jobId of ['foreign', 'upcoming', 'future', 'elapsed']) {
    assert.equal((await submit({ ...keep, jobId })).status, 403);
  }
  saved(await submit({ ...keep, jobId: 'settled' }));
  assert.equal(db.prepare('SELECT job_id FROM consumer_data_grants').get().job_id, 'settled');
});
