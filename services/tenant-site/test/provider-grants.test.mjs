import test from 'node:test';
import assert from 'node:assert/strict';
import { providerFixture, path, actorId } from './_provider-grants.mjs';

test('only the mapped primary HiPowerInc owner with an eligible verified business user sees the reader', async t => {
  const { get, run, env, signed, data, owner } = await providerFixture(t);
  const root = 'admin.hipowerinc.com';
  const mapping = env.GREENPUT_PROVIDER_OPERATOR;
  delete env.GREENPUT_PROVIDER_GRANTS_ENABLED;
  assert.equal((await get(path)).status, 404);
  assert.ok(!(await (await get(root)).text()).includes('href="/provider-grants"'));
  env.GREENPUT_PROVIDER_GRANTS_ENABLED = 'true';
  assert.ok((await (await get(root)).text()).includes('href="/provider-grants"'));
  assert.equal((await run(path)).headers.get('location'), '/login');
  assert.equal((await get(path, await signed('other@example.com'))).status, 403);
  for (const url of ['admin.greenput.com/provider-grants', 'admin.basenative.com/provider-grants',
    'hipowerinc.com/provider-grants', path + '?grantId=anything']) assert.equal((await get(url)).status, 404);
  assert.equal((await run(path, { method: 'PUT', headers: { cookie: owner } })).status, 405);
  for (const operator of [undefined, { ...mapping, subject: 'other' }, { ...mapping, workspaceId: 'south' }]) {
    env.GREENPUT_PROVIDER_OPERATOR = operator;
    assert.equal((await get(path)).status, 404);
  }
  env.GREENPUT_PROVIDER_OPERATOR = mapping;
  for (const other of ['north-tech','south-admin']) {
    data.db.prepare("UPDATE users SET email_verified_at = '2026-01-01' WHERE id=?").run(other);
    env.GREENPUT_PROVIDER_OPERATOR = { ...mapping, actorId: other };
    assert.equal((await get(path)).status, 403);
  }
  env.GREENPUT_PROVIDER_OPERATOR = mapping;
  data.db.prepare('UPDATE users SET email_verified_at = NULL WHERE id=?').run(actorId);
  assert.equal((await get(path)).status, 403);
  env.GREENPUT_DB = env.DB;
  assert.equal((await get(path)).status, 503);
});

test('one reviewed ordinary grant returns only selected live fields and records the actor without profile values', async t => {
  const { grant, review, read, data, events, env } = await providerFixture(t);
  const { grantId } = await grant();
  const checks = [];
  env.LEADS = { fetch(url, init) {
    checks.push(new URL(url).pathname);
    return data.env.LEADS.fetch(url, init);
  } };
  const form = await review(grantId);
  assert.equal(form.response.status, 200);
  assert.ok(form.html.includes('Prepare a quote') && form.html.includes('Select the details needed'));
  assert.ok(form.html.includes('name="fields"') && !form.html.includes('member@example.com'));
  assert.deepEqual(events().map(e => e.action), ['grant']);
  data.db.exec("UPDATE consumer_accounts SET first_name='Sample <b>value</b>' WHERE id='member'");
  const result = await read(form);
  assert.equal(result.response.status, 200);
  assert.ok(result.html.includes('Sample &lt;b&gt;value&lt;/b&gt;'));
  for (const hidden of [grantId, actorId, 'member@example.com', '<form', '<script', 'Sample <b>']) {
    assert.ok(!result.html.includes(hidden));
  }
  assert.match(result.response.headers.get('cache-control'), /no-store/);
  assert.match(result.response.headers.get('x-robots-tag'), /noindex/);
  assert.match(result.response.headers.get('set-cookie'), /Max-Age=0/);
  assert.deepEqual(checks, ['/compliance/terms/status','/compliance/terms/status']);
  assert.deepEqual(events().map(e => e.action), ['grant','read']);
  assert.equal(events()[1].actor_id, actorId);
  assert.deepEqual(JSON.parse(events()[1].fields_json), ['firstName']);
  assert.doesNotMatch(JSON.stringify(events()), /Sample|example.com|<b>|value/);
  const history = (await data.account.overview()).history;
  assert.ok(history.some(e => e.action === 'read' && e.grantId === grantId));
});

test('a reviewed grant can be revoked before read, with a recorded denial and no fields disclosed', async t => {
  const { grant, review, read, data, events } = await providerFixture(t);
  const { grantId } = await grant();
  const form = await review(grantId);
  await data.account.revoke(grantId);
  const denied = await read(form, ['email']);
  assert.equal(denied.response.status, 403);
  assert.ok(!denied.html.includes('member@example.com'));
  assert.deepEqual(events().map(e => e.action), ['grant','revoke','deny']);
  assert.equal((await review(grantId)).response.status, 403);
});

test('purpose, operator, tenant and consent boundaries survive each review and form submission', async t => {
  const { open, grant, post, review, read, owner, data, events, env } = await providerFixture(t);
  const { grantId } = await grant();
  const start = await open();
  assert.equal((await post(start, { grantId }, { origin: 'https://example.com' })).response.status, 403);
  assert.equal((await post(start, { grantId }, { cookie: owner })).response.status, 403);
  assert.equal((await post(start, { grantId, actorId: 'other' })).response.status, 400);
  assert.equal((await post(start, { grantId, workspaceId: 'south' })).response.status, 400);
  assert.equal((await post(start, { grantId: 'invalid' })).response.status, 422);
  assert.equal((await review(crypto.randomUUID())).response.status, 403);
  data.db.prepare('UPDATE jobs SET actual_end=?').run(new Date(Date.now() - 10000).toISOString());
  const retained = await data.account.grant({
    policyId: 'keep', version: 'v1', jobId: 'job', fields: ['firstName'],
  });
  assert.equal((await review(retained.grantId)).response.status, 403);
  const form = await review(grantId);
  const values = { action: 'read', fields: ['firstName'] };
  assert.equal((await post(form, { ...values, purpose: 'service' })).response.status, 403);
  assert.equal((await post(form, { ...values, grantId: retained.grantId })).response.status, 403);
  assert.equal((await post(form, { ...values, operation: 'export' })).response.status, 400);
  const invalid = await read(form, []);
  assert.equal(invalid.response.status, 422);
  assert.ok(invalid.html.includes('Choose at least one detail') && invalid.html.includes('aria-invalid="true"'));
  assert.equal((await read(form, ['phone'])).response.status, 403);
  assert.equal((await read(form, ['email','email'])).response.status, 403);
  env.GREENPUT_PROVIDER_OPERATOR = { ...env.GREENPUT_PROVIDER_OPERATOR, actorId: 'north-tech' };
  assert.equal((await read(form)).response.status, 403);
  assert.deepEqual(events().map(e => e.action), ['grant','grant','deny','deny']);
});

test('a stale operator, scope, relationship or grant during terms verification denies and audits the read', async t => {
  for (const change of [
    "UPDATE users SET role='tech' WHERE id='north-admin'",
    "UPDATE users SET email_verified_at=NULL WHERE id='north-admin'",
    "UPDATE consumer_data_businesses SET source='other'",
    'UPDATE consumer_data_businesses SET suspended_at=1',
    'UPDATE consumer_accounts SET email_verified_at=NULL',
    'UPDATE consumer_data_grants SET expires_at=granted_at+1',
    "UPDATE consumer_data_grants SET purpose='service'",
    "UPDATE consumer_data_grants SET fields_json='[\"email\"]'",
    "UPDATE consumer_provider_links SET id='changed' WHERE id='link-n'",
  ]) {
    const { grant, review, read, data, env, events } = await providerFixture(t);
    const { grantId } = await grant();
    const form = await review(grantId);
    env.LEADS = { async fetch(url, init) {
      const reply = await data.env.LEADS.fetch(url, init);
      data.db.exec(change);
      return reply;
    } };
    const response = await read(form);
    assert.equal(response.response.status, 403, change);
    assert.ok(!response.html.includes('Access recorded'));
    assert.deepEqual(events().map(e => e.action), ['grant','deny']);
  }
});

test('rate limits and terms failures block profile delivery and remain visible in the access log', async t => {
  const { grant, review, read, data, env, events } = await providerFixture(t);
  data.db.exec('UPDATE consumer_data_businesses SET access_limit_per_minute=1');
  const { grantId } = await grant();
  const allowed = await read(await review(grantId), ['email']);
  assert.equal(allowed.response.status, 200);
  assert.ok(allowed.html.includes('member@example.com'));
  const blocked = await read(await review(grantId), ['email']);
  assert.equal(blocked.response.status, 429);
  assert.ok(!blocked.html.includes('member@example.com'));
  const before = await review(grantId);
  env.LEADS = { fetch() { throw new Error('private synthetic error'); } };
  const denied = await read(before, ['email']);
  assert.equal(denied.response.status, 403);
  assert.ok(!denied.html.includes('member@example.com') && !denied.html.includes('private synthetic error'));
  assert.deepEqual(events().map(e => e.action), ['grant','read','rate_limit','deny']);
});

test('withdrawal during the terms lookup suppresses the field choices too', async t => {
  const { grant, review, data, env } = await providerFixture(t);
  const { grantId } = await grant();
  env.LEADS = { async fetch(url, init) {
    const reply = await data.env.LEADS.fetch(url, init);
    await data.account.revoke(grantId);
    return reply;
  } };
  const result = await review(grantId);
  assert.equal(result.response.status, 403);
  assert.doesNotMatch(result.html, /name="fields"/);
});

test('an invalid stored field list cannot authorize a profile read', async t => {
  const { grant, review, read, data, events } = await providerFixture(t);
  const { grantId } = await grant();
  const form = await review(grantId);
  for (const invalid of ['email', ['email','email'], ['unknown','email']]) {
    data.db.prepare('UPDATE consumer_data_grants SET fields_json=? WHERE id=?').run(JSON.stringify(invalid), grantId);
    const result = await read(form, ['email']);
    assert.equal(result.response.status, 403);
    assert.doesNotMatch(result.html, /member@example\.com/);
  }
  assert.deepEqual(events().map(e => e.action), ['grant','deny','deny','deny']);
});
