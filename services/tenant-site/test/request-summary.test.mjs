import test from 'node:test';
import assert from 'node:assert/strict';
import { sql } from '../../../libs/greenput/test/governance-fixture.mjs';
import { account, choose, requestFixture, submit } from './_service-requests.mjs';

const universal = 'account.greenput.com';
const summary = /View HiPower requests|account\.hipowerinc\.com\/requests|without an appointment/;

async function summaryFixture(t) {
  const s = await requestFixture(t, { approved: false });
  s.portal.exec(sql('migrations/054-consumer-requests.sql'));
  // The verified consumer must match the universal account's primary owner.
  s.portal.prepare("UPDATE consumer_accounts SET email='owner@example.com' WHERE id='member'").run();
  await s.grant();
  s.env.GREENPUT_DSAR_MODE = 'reviewed';
  s.env.GREENPUT_ACCOUNT_PERMISSIONS_ENABLED = 'true';
  const universalOwner = await s.signed('owner@example.com');
  return { ...s, greenput: path => s.get(universal + path, universalOwner) };
}

async function overview(site) {
  const response = await site.greenput('/');
  assert.equal(response.status, 200);
  assert.match(response.headers.get('cache-control'), /no-store/);
  assert.match(response.headers.get('x-robots-tag'), /noindex/);
  const html = await response.text();
  assert.match(html, /Connected businesses/);
  return html;
}

test('GreenPut links one connected request history without exporting receipts or starting a HiPower session', async t => {
  const s = await summaryFixture(t);
  const external = t.mock.method(globalThis, 'fetch', () => assert.fail('unexpected external request'));
  s.env.HIPOWER_REQUEST_SUMMARY_ENABLED = 'true';
  assert.doesNotMatch(await overview(s), summary);
  const path = await submit(s);
  for (const flag of [undefined, true, '1', 'false']) {
    s.env.HIPOWER_REQUEST_SUMMARY_ENABLED = flag;
    assert.doesNotMatch(await overview(s), summary);
  }
  const api = async () => {
    const response = await s.greenput('/api/account');
    assert.equal(response.status, 200);
    return response.json();
  };
  const original = await api();
  // The reviewed account API exposes request status only.
  assert.deepEqual(original.data.requests, []);
  assert.equal(original.data.requestsUnavailable, false);
  assert.equal(Object.hasOwn(original.data, 'transactions'), false);
  s.env.HIPOWER_REQUEST_SUMMARY_ENABLED = 'true';
  const changes = () => [s.portal, s.db].map(db => db.prepare('SELECT total_changes() AS n').get().n);
  const before = changes();
  const html = await overview(s);
  assert.match(html, /Connected businesses[\s\S]*Recent activity/);
  assert.match(html, /View HiPower requests · 1 without an appointment/);
  assert.match(html, /Data request status.*No requests about your account data/s);
  s.env.GREENPUT_ACCOUNT_PERMISSIONS_ENABLED = 'false';
  assert.doesNotMatch(await (await s.greenput('/')).text(), summary);
  s.env.GREENPUT_ACCOUNT_PERMISSIONS_ENABLED = 'true';
  assert.equal(html.match(/href="https:\/\/account\.hipowerinc\.com\/requests" rel="noreferrer"/g)?.length, 1);
  assert.doesNotMatch(html, /Sample service|142\.50|157\.50|ev-charger-install|Is the site accessible/);
  const row = s.portal.prepare('SELECT id,session_id,consent_id FROM consumer_service_requests').get();
  for (const id of Object.values(row)) assert.ok(!html.includes(id));
  assert.deepEqual(await api(), original);
  assert.deepEqual(changes(), before);
  for (const suffix of ['/requests', path]) assert.equal((await s.greenput(suffix)).status, 404);
  assert.doesNotMatch((await s.open('/')).html, summary);
  assert.match((await s.open('/')).html, /href="\/requests"/);
  const login = await s.run(account + '/requests');
  assert.equal(login.status, 303);
  assert.equal(login.headers.get('location'), '/login?next=%2Frequests');
  assert.equal(login.headers.has('set-cookie'), false);
  assert.match(await (await s.get(account + '/requests', s.owner)).text(), /Quote requested/);
  assert.equal(external.mock.callCount(), 0);
  const { book } = await choose(s, path);
  assert.equal((await book()).status, 303);
  const booked = await overview(s);
  assert.match(booked, /View HiPower requests/);
  assert.doesNotMatch(booked, /without an appointment/);
  assert.deepEqual(await api(), original);
});

test('the count covers every history page and excludes withdrawals even when estimates are paused', async t => {
  const s = await summaryFixture(t);
  s.env.HIPOWER_REQUEST_SUMMARY_ENABLED = 'true';
  s.portal.exec('UPDATE consumer_data_businesses SET access_limit_per_minute=20');
  const first = await submit(s);
  for (let i = 1; i < 10; i++) {
    // A new sharing grant is distinct from an earlier request's contact consent.
    const grant = s.portal.prepare('SELECT id FROM consumer_data_grants WHERE revoked_at IS NULL').get();
    await s.customer.revoke(grant.id);
    await s.grant();
    await submit(s);
  }
  s.env.HIPOWER_ESTIMATES_ENABLED = 'false';
  assert.match(await overview(s), /10 without an appointment/);
  assert.match((await s.open('/requests?page=1')).html, /Quote requested/);
  assert.equal((await (await s.open(first)).post('withdraw')).status, 303);
  assert.match(await overview(s), /9 without an appointment/);
});

test('summary and history start with account grants even in a workspace with many anonymous sessions', async t => {
  const s = await summaryFixture(t);
  await submit(s);
  s.env.HIPOWER_REQUEST_SUMMARY_ENABLED = 'true';
  s.portal.exec('WITH RECURSIVE n(i) AS (VALUES(1) UNION ALL SELECT i+1 FROM n WHERE i<1000) ' +
    'INSERT INTO pricing_quote_sessions (id,workspace_id,fsm_id,fsm_version_id,rate_card_version_id) ' +
    "SELECT 'anonymous-' || n.i,q.workspace_id,q.fsm_id,q.fsm_version_id,q.rate_card_version_id " +
    'FROM n CROSS JOIN pricing_quote_sessions q WHERE q.lead_id IS NOT NULL');
  assert.equal(s.portal.prepare('SELECT count(*) AS n FROM pricing_quote_sessions WHERE lead_id IS NULL').get().n, 1000);

  // Explain the statements and parameters the Worker actually sends, without
  // duplicating the account scope or relying on a wall-clock threshold.
  const plans = [];
  const store = s.env.GREENPUT_DB;
  s.env.GREENPUT_DB = { ...store, prepare(sql) {
    const query = store.prepare(sql);
    if (!sql.includes('consumer_service_requests r')) return query;
    return { bind(...args) {
      const rows = s.portal.prepare('EXPLAIN QUERY PLAN ' + sql).all(...args);
      plans.push(rows.map(row => row.detail).join('\n'));
      return query.bind(...args);
    } };
  } };
  assert.match(await overview(s), /1 without an appointment/);
  assert.match((await s.open('/requests')).html, /Quote requested/);
  assert.equal(plans.length, 2);
  for (const plan of plans) {
    assert.match(plan, /SEARCH g .*consumer_id=\? AND workspace_id=\?[\s\S]*SEARCH r .*grant_id=\?[\s\S]*SEARCH s .*\(id=\?/);
    assert.doesNotMatch(plan, /SCAN [grs]\b|idx_quote_sessions_workspace/);
  }
});

test('the GreenPut summary fails closed for changed authority, unavailable stores and unrelated hosts', async t => {
  const s = await summaryFixture(t);
  await submit(s);
  s.env.HIPOWER_REQUEST_SUMMARY_ENABLED = 'true';
  assert.match(await overview(s), summary);
  assert.equal((await s.run(universal)).status, 403);
  assert.equal((await s.get(universal, await s.signed('other@example.com'))).status, 403);
  assert.doesNotMatch(await (await s.get('admin.greenput.com')).text(), summary);
  for (const [key, value] of Object.entries({
    HIPOWER_REQUESTS_ENABLED: 'false', TENANT_WORKSPACES: { hipowerinc: 'other' }, ALLOW_PREVIEW_HOST: 'true',
  })) {
    const old = s.env[key];
    s.env[key] = value;
    if (key === 'ALLOW_PREVIEW_HOST') assert.equal((await s.greenput('/')).status, 403);
    else assert.doesNotMatch(await overview(s), summary);
    s.env[key] = old;
  }
  for (const [db, sql] of [
    [s.db, "UPDATE tenant_hostnames SET ssl_status='pending' WHERE hostname='hipowerinc.com'"],
    [s.portal, "UPDATE consumer_data_businesses SET source='other'"],
    [s.portal, 'UPDATE consumer_data_businesses SET tenant_id=tenant_id+100'],
    [s.portal, 'UPDATE consumer_data_businesses SET contractor_id=contractor_id+100'],
    [s.portal, 'UPDATE consumer_data_businesses SET suspended_at=1'],
    [s.portal, "UPDATE consumer_data_grants SET link_id='changed'"],
    [s.portal, "UPDATE consumer_data_grants SET consumer_id='other'"],
    [s.portal, "UPDATE consumer_data_grants SET workspace_id='other'"],
    [s.portal, "UPDATE consumer_provider_links SET id='replaced'"],
    [s.portal, "INSERT INTO customers (id,workspace_id,first_name,last_name,created_by) VALUES ('other','test-business','Other','Client','tester'); UPDATE consumer_provider_links SET customer_id='other'"],
  ]) {
    db.exec('SAVEPOINT scoped');
    db.exec(sql);
    assert.doesNotMatch(await overview(s), summary);
    db.exec('ROLLBACK TO scoped; RELEASE scoped');
  }
  const store = s.env.GREENPUT_DB;
  s.env.GREENPUT_DB = { ...store, prepare(sql) {
    if (sql.includes('consumer_service_requests')) throw new Error('private-storage');
    return store.prepare(sql);
  }};
  const unavailable = await overview(s);
  assert.doesNotMatch(unavailable, summary);
  assert.doesNotMatch(unavailable, /private-storage/);
  assert.match(unavailable, /Revoke access/);
  s.env.GREENPUT_DB = store;
  assert.match(await overview(s), summary);
  s.portal.exec('UPDATE consumer_accounts SET email_verified_at=NULL');
  assert.equal((await s.greenput('/')).status, 403);
});
