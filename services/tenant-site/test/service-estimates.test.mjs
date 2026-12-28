import test from 'node:test';
import assert from 'node:assert/strict';
import { estimateFixture, home, origin, path, replaceEstimate, service } from './_estimates.mjs';

const privateEvidence = /test-business|release-test|review@example|next-fsm|next-rate|next-publication|hourlyRate|private-(?:slug|key|account|error)/;
const fields = (html, answer) => ({
  action: 'next',
  token: html.match(/name="token" value="([0-9a-f]+)"/)[1],
  previous: html.match(/name="previous" value="([^"]*)"/)?.[1] ?? '',
  answer,
});

test('HiPower estimates are opt-in for the primary owner and never open the public site', async t => {
  const { env, get, run, visit, signed, owner, changes } = await estimateFixture(t);
  const before = changes();
  delete env.HIPOWER_ESTIMATES_ENABLED;
  for (const url of ['/services', path]) assert.equal((await visit(url)).status, 404);
  env.HIPOWER_ESTIMATES_ENABLED = 'true';
  const publicHome = await run('hipowerinc.com/');
  assert.equal(publicHome.status, 200);
  const landing = await publicHome.text();
  assert.match(landing, /Coming soon|A new site is on the way/i);
  assert.doesNotMatch(landing, /Sample service|href="\/services/);
  for (const suffix of ['/', '/services', path]) {
    const www = await run('www.hipowerinc.com' + suffix);
    assert.equal(www.status, 301);
    assert.equal(www.headers.get('location'), 'https://hipowerinc.com' + suffix);
  }
  const read = t.mock.method(env.GREENPUT_DB, 'prepare');
  for (const url of ['/services', path]) {
    assert.equal((await run(home + url)).status, 303);
    for (const email of ['other@example.com', 'reader@example.com']) {
      assert.equal((await visit(url, await signed(email))).status, 403);
    }
    for (const host of ['hipowerinc.com', 'admin.basenative.com', 'admin.greenput.com']) {
      assert.equal((await get(host + url)).status, 404);
    }
    assert.equal((await visit(url + '?workspace=other')).status, 404);
  }
  assert.equal((await visit('/services/unknown')).status, 404);
  assert.equal((await run(home + '/services', { method: 'POST', headers: { cookie: owner, origin } })).status, 405);
  env.ALLOW_PREVIEW_HOST = 'true';
  assert.ok([403, 404].includes((await visit()).status));
  delete env.ALLOW_PREVIEW_HOST;
  env.TENANT_WORKSPACES.hipowerinc = 'other';
  assert.equal((await visit()).status, 404);
  env.TENANT_WORKSPACES.hipowerinc = 'test-business';
  assert.equal(read.mock.callCount(), 0);
  const list = await visit('/services');
  assert.equal(list.status, 200);
  const text = await list.text();
  assert.ok(text.includes('href="' + path + '"') && text.includes('Sample service'));
  assert.doesNotMatch(text, privateEvidence);
  assert.deepEqual(changes(), before);
});

test('the published qualification graph drives the range, review and no-price paths without writes', async (t) => {
  const { visit, post, run, owner, signed, changes } = await estimateFixture(t);
  const before = changes();
  const response = await visit();
  assert.match(response.headers.get('cache-control'), /private, no-store/);
  assert.match(response.headers.get('x-robots-tag'), /noindex/);
  assert.equal(response.status, 200);
  const first = await response.text();
  assert.match(first, /Question 1 of 2/);
  assert.doesNotMatch(
    first,
    /<script|iframe|type="email"|name="email"|release-test|review@example|hourlyRate|\$142/,
  );
  const head = await run(home + path, { method: 'HEAD', headers: { cookie: owner } });
  assert.equal(head.status, 200);
  assert.equal(await head.text(), '');
  const next = await (await post(fields(first, 'yes'))).text();
  assert.match(next, /Question 2 of 2/);
  const estimate = await (await post(fields(next, 'no'))).text();
  assert.match(estimate, /\$142\.50 to \$157\.50/);
  assert.doesNotMatch(estimate, /<form|<script|@example|booking confirmed/);
  for (const [html, answer] of [
    [first, 'unknown'],
    [first, 'no'],
    [next, 'yes'],
  ]) {
    const checked = await (await post(fields(html, answer))).text();
    assert.match(checked, /No estimate is available/);
    assert.doesNotMatch(checked, /\$142|\$157/);
  }
  const values = fields(first, 'yes');
  for (const extra of [
    { answer: 'other' },
    { previous: 'no' },
    { email: 'nobody@example.com' },
    { price: '0' },
    { previous: 'yes,no' },
  ]) {
    assert.equal((await post({ ...values, ...extra })).status, 400);
  }
  assert.equal((await post(values, origin, '')).status, 401);
  for (const from of ['https://hipowerinc.com', 'https://www.hipowerinc.com', 'https://example.com']) {
    assert.equal((await post(values, from)).status, 403);
  }
  for (const email of ['other@example.com', 'reader@example.com']) {
    assert.equal((await post(values, undefined, await signed(email))).status, 403);
  }
  assert.match(estimate, /unverified address cannot confirm service area eligibility or availability/i);
  assert.doesNotMatch(estimate, /account\.hipowerinc|\/requests\/estimate|territory (?:verified|confirmed)/i);
  assert.equal((await post({ ...values, token: 'old' })).status, 409);
  const duplicate = new URLSearchParams(values);
  duplicate.append('answer', 'no');
  assert.equal((await post(duplicate)).status, 400);
  assert.equal((await post({ ...values, answer: 'x'.repeat(800) })).status, 413);
  assert.deepEqual(changes(), before);
});

test('75 minutes of work require the rounded 90-minute visit plus travel after a half-hour start', async t => {
  const { portal, visit, post } = await estimateFixture(t, { durationMinutes: 75 });
  portal.exec("UPDATE workspace_availability SET opens_at='09:01',closes_at='11:29'");
  assert.equal((await visit()).status, 404);
  portal.exec("UPDATE workspace_availability SET closes_at='11:30'");
  const first = await (await visit()).text();
  const second = await (await post(fields(first, 'yes'))).text();
  for (const screen of [first, second, await (await post(fields(second, 'yes'))).text()]) {
    assert.doesNotMatch(screen, /75 minutes|90 minutes|Estimated price/);
  }
  const qualified = await (await post(fields(second, 'no'))).text();
  assert.match(qualified, /75 minutes of work · 90 minutes for the appointment/);
  assert.match(qualified, /\$118\.75 to \$131\.25/);
  assert.doesNotMatch(qualified, privateEvidence);
});

test('exactly one current HiPower apex publication is required, even for the owner', async t => {
  const { db, visit, post } = await estimateFixture(t);
  const values = fields(await (await visit()).text(), 'yes');
  const tenant = db.prepare("SELECT id FROM tenants WHERE slug='hipowerinc'").get().id;
  const second = db.prepare(`INSERT INTO tenant_site_configs (tenant_id,version,status,manifest_json,manifest_sha256,published_at)
    SELECT tenant_id,2,status,manifest_json,manifest_sha256,published_at FROM tenant_site_configs WHERE tenant_id=?`);
  const archive = db.prepare("UPDATE tenant_site_configs SET status='archived' WHERE tenant_id=? AND version=1");
  const unavailable = async () => {
    assert.equal((await visit()).status, 404);
    assert.equal((await visit('/services')).status, 404);
  };
  db.exec("UPDATE tenant_hostnames SET ssl_status='pending' WHERE hostname='hipowerinc.com'");
  await unavailable();
  db.exec("UPDATE tenant_hostnames SET ssl_status='active' WHERE hostname='hipowerinc.com'");
  db.exec('SAVEPOINT detached');
  archive.run(tenant);
  await unavailable();
  db.exec('ROLLBACK TO detached; RELEASE detached');
  second.run(tenant);
  await unavailable();
  archive.run(tenant);
  assert.equal((await visit()).status, 200);
  assert.equal((await post(values)).status, 409);
});

test('a superseding revision needs its own explicit release and never prices the old form', async t => {
  const { portal, env, visit, post } = await estimateFixture(t);
  const old = fields(await (await visit()).text(), 'yes');
  replaceEstimate(portal);
  assert.equal((await visit()).status, 404);
  assert.equal((await post(old)).status, 409);
  env.HIPOWER_SERVICE_RELEASES.publications[service] = 'next-publication';
  assert.equal((await post(old)).status, 409);
  const current = await (await visit()).text();
  assert.match(current, /Replacement offer/);
  assert.doesNotMatch(current, privateEvidence);
  const second = await (await post(fields(current, 'yes'))).text();
  assert.match(await (await post(fields(second, 'no'))).text(), /\$285\.00 to \$315\.00/);
});

test('recheck publication, authority, payment, schedule and fees for every request', async t => {
  const { visit, post, portal } = await estimateFixture(t);
  const values = fields(await (await visit()).text(), 'yes');
  const failures = [
    'UPDATE consumer_data_businesses SET suspended_at=1',
    'UPDATE consumer_data_businesses SET tenant_id=999',
    "UPDATE consumer_data_businesses SET source='other'",
    'UPDATE users SET email_verified_at=NULL',
    "UPDATE workspaces SET billing_status='past_due'",
    'UPDATE workspaces SET stripe_customer_id=NULL',
    'UPDATE workspaces SET lead_fee_override_usd=0',
    "UPDATE workspaces SET timezone='Nowhere/None'",
    'UPDATE workspaces SET travel_buffer_minutes=91',
    'UPDATE workspaces SET concurrent_jobs=1.5',
    "UPDATE workspaces SET concurrent_jobs='unknown'",
    "UPDATE workspaces SET travel_buffer_minutes='unknown'",
    "UPDATE workspaces SET booking_lead_hours='unknown'",
    "UPDATE workspaces SET booking_horizon_days='unknown'",
    "UPDATE workspace_availability SET closes_at='24:00'",
    'UPDATE workspaces SET booking_lead_hours=49,booking_horizon_days=2',
    'UPDATE workspace_availability SET is_open=0',
    "UPDATE workspace_service_revisions SET withdrawn_at=datetime('now')",
    "UPDATE workspace_service_revisions SET definition_json=json_set(definition_json,'$.hourlyRateCents',500)",
    "UPDATE pricing_fsm_versions SET status='archived'",
    "UPDATE rate_card_versions SET status='archived'",
    "UPDATE pricing_fsms SET name='Unreviewed'",
  ];
  for (const stamp of ["'not-a-date'", "'2025-02-31T12:00:00Z'", "'123'", "'now'", "datetime('now','+1 day')"]) {
    failures.push('UPDATE users SET email_verified_at=' + stamp,
      'UPDATE workspace_service_revisions SET published_at=' + stamp);
  }
  for (const status of ['failed', 'processing']) {
    failures.push(`INSERT INTO workspace_usage_ledger (id,workspace_id,kind,amount_micro_usd,balance_after_micro_usd,payment_status)
      VALUES ('example','test-business','topup',1,1,'${status}')`);
    failures.push(`INSERT INTO leads(id,workspace_id,first_name,last_name,created_by)
      VALUES ('lead','test-business','Synthetic','Fixture','tester');
      INSERT INTO lead_meter_events (id,workspace_id,lead_id,vertical,status,payment_status)
      VALUES ('fee','test-business','lead','electrical','pending','${status}')`);
  }
  for (const sql of failures) {
    portal.exec('SAVEPOINT ineligible');
    portal.exec(sql);
    assert.equal((await visit()).status, 404, sql);
    assert.equal((await post(values)).status, 409, sql);
    portal.exec('ROLLBACK TO ineligible; RELEASE ineligible');
  }
  assert.equal((await visit()).status, 200);
});

test('database failure and duplicate publication evidence never return a price', async t => {
  const { visit, post, env } = await estimateFixture(t);
  const values = fields(await (await visit()).text(), 'yes');
  const source = env.GREENPUT_DB;
  for (const [result, status] of [
    [results => ({ success: false, results }), 503],
    [results => ({ error: 'private-error', results }), 503],
    [results => ({ results: [...results, ...results] }), 404],
    [results => ({ results: results.map(row => ({ ...row, graph_json: '{}' })) }), 404],
    [results => ({ results: results.map(row => ({ ...row, rates_json: '{}' })) }), 404],
  ]) {
    env.GREENPUT_DB = { prepare: sql => ({ bind: (...args) => ({
      all: () => result(source.prepare(sql).bind(...args).all().results),
    }) }) };
    const response = await visit();
    assert.equal(response.status, status);
    assert.doesNotMatch(await response.text(), /private-error|Sample service|Is the site accessible/);
    assert.equal((await post(values)).status, status === 404 ? 409 : 503);
  }
});
