import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempDisposableSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync, constants } from 'node:sqlite';
import { requestFixture, submit, choose } from '../../services/tenant-site/test/_service-requests.mjs';
import { replaceEstimate } from '../../services/tenant-site/test/_estimates.mjs';
import { checkPilotSettlement, checkStageFeeSchema } from './pilot-settlement.mjs';

const schema = readFileSync(new URL('../../apps/greenput-platform/workspace/schema.sql', import.meta.url), 'utf8');
const named = ['--workspace-id=fixture-workspace', '--platform-lead-id=fixture-lead',
  '--created-at=2026-01-01T00:00:00.000Z', '--job-id=fixture-job', '--revision-id=fixture-revision', '--fee-cents=500'];
const receipt = '--fee-receipt=fixture';
function feeReceipt() {
  return {
    source: 'hipowerinc', environment: 'staging', reviewId: 'fixture-review',
    reviewedAt: '2026-01-01T00:00:04.000Z', platformCreatedAt: '2026-01-01T00:00:00.000Z',
    jobId: 'fixture-job', revisionId: 'fixture-revision', bookedAt: '2026-01-01T00:00:01.250Z',
    refundedCents: 0,
    intent: {
      object: 'payment_intent', id: 'pi_FixtureFee', livemode: false, status: 'succeeded',
      customer: 'cus_FixtureShop', currency: 'usd', amount: 500, amount_received: 500,
      created: Date.parse('2026-01-01T00:00:01.000Z') / 1000,
      metadata: { kind: 'lead_fee', workspace_id: 'fixture-workspace', lead_id: 'fixture-lead', meter_event_id: 'fixture-meter' },
    },
  };
}

test('missing or ambiguous references never query a store', async () => {
  let reads = 0;
  const check = () => { reads++; throw Error('unexpected query'); };
  assert.equal((await checkPilotSettlement([], { check })).status, 'SKIPPED');
  assert.equal((await checkPilotSettlement(undefined, { check })).status, 'SKIPPED');
  assert.equal((await checkPilotSettlement(named, { check })).status, 'SKIPPED');
  for (const args of [null, [null], ['--live'], ['--lead-id=3'], ['--workspace-id=x', '--workspace-id=y'],
    named.slice(0, 5), [...named, named[0]], [...named, '--extra'], [...named.slice(0, 5), '--fee-cents=0'],
    [...named, receipt, receipt], [...named, '--fee-receipt='], [...named, '--settlement-receipt=wrong'],
    named.map(a => a.startsWith('--created-at=') ? '--created-at=not-a-time' : a)]) {
    assert.equal((await checkPilotSettlement(args, { check })).status, 'FAIL');
  }
  assert.equal(reads, 0);
  assert.notEqual((await checkStageFeeSchema()).status, 'PASS');
  assert.equal((await checkStageFeeSchema({ db: 'unapproved' })).status, 'FAIL');
});

test('F25 rejects live, partial, stale, conflicting or unredacted evidence before any lookup', async () => {
  let calls = 0;
  const check = () => { calls++; throw Error('unexpected lookup'); };
  const rejected = async readReceipt => {
    const result = await checkPilotSettlement([...named, receipt], { readReceipt, check });
    assert.equal(result.status, 'FAIL');
    assert.doesNotMatch(result.detail, /fixture|pi_|cus_|private marker/i);
  };
  await rejected(() => { throw Error('private marker'); });
  await rejected(() => null);
  await rejected(() => ({ ...feeReceipt(), intent: null }));
  for (const [part, changes] of [
    ['review', { source: 'other', environment: 'production', reviewId: '', jobId: 'other',
      revisionId: 'other', platformCreatedAt: '2025-01-01T00:00:00.000Z', bookedAt: 'invalid',
      reviewedAt: '2026-01-01T00:00:01.000Z', refundedCents: 1, extra: 'private marker' }],
    ['intent', { object: 'invoice', id: 'pi_FixtureFee_secret_value', customer: 'other',
      status: 'processing', currency: 'eur', amount: 501, amount_received: 499, livemode: true,
      created: 1, client_secret: 'private marker', metadata: null }],
    ['metadata', { kind: 'job_payment', meter_event_id: '', lead_id: 'other', workspace_id: 'other',
      extra: 'private marker' }],
  ]) {
    for (const [key, value] of Object.entries(changes)) {
      const record = feeReceipt();
      const target = part === 'review' ? record : part === 'intent' ? record.intent : record.intent.metadata;
      target[key] = value;
      await rejected(() => record);
    }
  }
  for (const livemode of [undefined, null, 'false', 0]) {
    const record = feeReceipt();
    record.intent.livemode = livemode;
    await rejected(() => record);
  }
  const late = feeReceipt();
  late.intent.created += 5;
  await rejected(() => late);
  assert.equal(calls, 0);
});

test('F25 schema check projects only required metadata including deposit and payment exclusions', async () => {
  using db = new DatabaseSync(':memory:');
  db.exec(schema);
  const reads = new Set();
  db.setAuthorizer((action, table) => {
    if (action === constants.SQLITE_READ) reads.add(table);
    return constants.SQLITE_OK;
  });
  let projection;
  const result = await checkStageFeeSchema({ db: 'fixture-stage', check(sql, judge, params, store) {
    const rows = db.prepare(sql).all(...params);
    projection = { sql, params, store, rows };
    return judge(rows);
  } });
  assert.equal(result.status, 'PASS');
  assert.equal(projection.store, 'fixture-stage');
  assert.match(projection.sql, /^SELECT /);
  assert.doesNotMatch(JSON.stringify(projection.params), /fixture|2026-01-01/);
  assert.deepEqual([...reads].sort(), ['json_each', 'pragma_table_info', 'sqlite_master']);
  const required = JSON.parse(projection.params[0]);
  assert.equal(Object.keys(required).length, 16);
  assert.deepEqual(required.workspaces, ['id', 'stripe_customer_id']);
  assert.deepEqual(required.deposits, ['job_id', 'stripe_payment_intent_id']);
  assert.deepEqual(required.workspace_usage_ledger, ['stripe_payment_intent_id']);
  assert.deepEqual(required.payments, ['stripe_payment_intent_id']);
  assert.ok(required.lead_meter_events.includes('payment_status'));
  assert.ok(required.workspace_service_revisions.includes('withdrawn_at'));
  for (const field of ['purpose', 'granted_at', 'expires_at', 'revoked_at', 'erased_at']) {
    assert.ok(required.consumer_data_grants.includes(field));
  }
  for (const row of projection.rows) {
    assert.deepEqual(Object.keys(row), ['table_name', 'column_name']);
    assert.ok(required[row.table_name].includes(row.column_name));
  }
});

test('F25 reports only missing required tables and columns, never attempting an incompatible booking read', async () => {
  using db = new DatabaseSync(':memory:');
  db.exec(schema);
  db.exec(`ALTER TABLE consumer_service_bookings RENAME TO private_bookings;
    CREATE VIEW consumer_service_bookings AS SELECT * FROM private_bookings;
    ALTER TABLE consent_records RENAME TO private_consent;
    ALTER TABLE lead_meter_events RENAME COLUMN payment_status TO private_status;
    ALTER TABLE deposits RENAME COLUMN job_id TO private_job;`);
  const calls = [];
  const result = await checkPilotSettlement([...named, receipt], { readReceipt: feeReceipt, check(sql, judge, params) {
    calls.push(sql);
    return judge(db.prepare(sql).all(...params));
  } });
  assert.deepEqual(result, { status: 'FAIL', detail: 'F25 staging schema missing tables consent_records, consumer_service_bookings; columns deposits.job_id, lead_meter_events.payment_status' });
  assert.equal(calls.length, 1);
  assert.doesNotMatch(calls[0], / AS collected/);
});

test('unavailable F25 metadata stops the lookup and redacts query exceptions', async () => {
  for (const status of ['FAIL', 'SKIPPED']) {
    let calls = 0;
    const result = await checkPilotSettlement([...named, receipt], { readReceipt: feeReceipt, check() {
      calls++;
      if (status === 'FAIL') throw Error('private marker');
      return { status, detail: 'unavailable' };
    } });
    assert.equal(calls, 1);
    assert.equal(result.status, status);
    assert.doesNotMatch(result.detail, /private marker/);
  }
});

// Exercise the actual account flow and schema. Simulate only the subsequent
// ledger/processor states. No D1, merchant account or payment API is contacted.
async function fixture(t) {
  const site = await requestFixture(t);
  const db = site.portal;
  Object.assign(site.env, { ENVIRONMENT: 'staging', SELF_BOOKING_COLLECTION_WORKSPACE_ID: 'test-business' });
  const { book } = await choose(site, await submit(site));
  db.exec("UPDATE workspaces SET stripe_customer_id='cus_FixtureShop' WHERE id='test-business'");
  assert.equal((await book()).status, 303);
  assert.equal((await book()).status, 303);
  const lead = db.prepare('SELECT id,created_at FROM leads').get();
  const job = db.prepare('SELECT id,total FROM jobs').get();
  const base = ['--workspace-id=test-business', '--platform-lead-id=' + lead.id, '--created-at=' + lead.created_at,
    '--job-id=' + job.id, '--revision-id=version', '--fee-cents=500'];
  const args = [...base, receipt];
  const proof = {
    source: 'hipowerinc', environment: 'production', reviewId: 'synthetic-review', attribution: 'direct',
    receiverId: 1, leadId: 12, createdAt: lead.created_at, workspaceId: 'test-business', platformLeadId: lead.id,
    channel: 'email', routeEventId: 20, routingRuleId: 1, notificationEventId: 21, receivedAt: lead.created_at,
    jobId: job.id, revisionId: 'version', feeCents: 500, paymentId: 'fixture-payment',
    method: 'provider', currency: 'usd', grossCents: job.total, processingCents: 100, refundedCents: 0,
    netCents: job.total - 100, bookedAt: db.prepare('SELECT booked_at FROM consumer_service_bookings').get().booked_at,
    changes: [],
  };
  const fee = { ...feeReceipt(), platformCreatedAt: lead.created_at, jobId: job.id, revisionId: 'version',
    bookedAt: proof.bookedAt, reviewedAt: proof.bookedAt };
  fee.intent.created = Math.floor(Date.parse(fee.bookedAt) / 1000);
  fee.intent.metadata = { kind: 'lead_fee', workspace_id: 'test-business', lead_id: lead.id,
    meter_event_id: db.prepare('SELECT id FROM lead_meter_events').get().id };
  const check = async (sql, judge, params) => {
    assert.match(sql, /^SELECT /);
    const rows = db.prepare(sql).all(...params);
    assert.doesNotMatch(JSON.stringify(rows), /@|pi_FixtureFee|cus_FixtureShop|intent-fixture|receipt\.invalid/);
    return judge(rows);
  };
  const leads = async (sql, params) => {
    assert.match(sql, /^\s*SELECT /);
    if (params[0] !== 12 || params[1] !== lead.created_at) return { rows: [] };
    if (params.length === 2) return { rows: [{ id: 12, created_at: lead.created_at }] };
    if (params[2] !== 1) return { rows: [] };
    const pilot = { lead_id: 12, created_at: lead.created_at };
    return { rows: [{ ...pilot, id: 20, rule_id: 1, outcome: 'route', retry: null, at: lead.created_at },
      { ...pilot, id: 21, outcome: 'accepted', retry: null, at: lead.created_at }] };
  };
  const paid = () => [...base, '--payment-id=fixture-payment', '--invoice-cents=' + proof.grossCents, '--settlement-receipt=mock'];
  const verify = async (invoice = false, input = invoice ? paid() : args) =>
    (await checkPilotSettlement(input, { invoice, check, leads, readReceipt: () => invoice ? proof : fee })).status;
  // The real Worker stamps the booking with Node's clock. SQLite can trail
  // it on Windows. Wait only for the database clock to reach the booking.
  const reached = db.prepare("SELECT julianday('now') >= julianday(?) AS ready");
  for (let n = 0; n < 50 && !reached.get(proof.bookedAt).ready; n++) {
    await new Promise(resolve => setTimeout(resolve, 2));
  }
  assert.equal(reached.get(proof.bookedAt).ready, 1);
  function collect() {
    db.prepare(`UPDATE lead_meter_events SET status='invoiced',payment_status='paid',
      stripe_payment_intent_id='pi_FixtureFee',invoiced_at=?`).run(proof.bookedAt);
  }
  function invoice() {
    // Construct the test timeline with the same clock as the approvals.
    proof.completedAt = new Date().toISOString();
    proof.settledAt = proof.completedAt;
    db.prepare("UPDATE jobs SET status='paid',actual_end=?,invoiced_at=?,paid_at=?")
      .run(proof.completedAt, proof.completedAt, proof.settledAt);
  }
  function pay() {
    db.prepare(`INSERT INTO payments(id,workspace_id,job_id,customer_id,amount,status,
      stripe_payment_intent_id,receipt_url,created_at)
      SELECT 'fixture-payment',workspace_id,id,customer_id,total,'succeeded',
        'intent-fixture-customer','https://receipt.invalid/',? FROM jobs`).run(proof.settledAt);
  }
  return { db, verify, args, collect, invoice, pay, paid, proof, fee };
}

test('F26 refuses incomplete routing references before either receipt lookup', async t => {
  const { paid, proof, invoice } = await fixture(t);
  invoice();
  let reads = 0;
  const check = () => { reads++; throw Error('unexpected query'); };
  for (const change of [{ routingRuleId: undefined }, { routingRuleId: 0 }, { routingRuleId: '1' },
    { routeEventId: undefined }, { routeEventId: proof.notificationEventId }]) {
    const result = await checkPilotSettlement(paid(), { invoice: true, leads: check, check,
      readReceipt: () => ({ ...proof, ...change }) });
    assert.equal(result.status, 'FAIL');
  }
  assert.equal(reads, 0);
});

test('independent offline receipt, never a manual status or conflicting provider payment', async t => {
  const { verify, collect, invoice, pay, proof } = await fixture(t);
  collect();
  invoice();
  proof.method = 'manual';
  assert.equal(await verify(true), 'FAIL');
  proof.method = 'verified-offline';
  assert.equal(await verify(true), 'PASS');
  for (const [key, value] of Object.entries({
    netCents: 5, refundedCents: 1, receiverId: 42, platformLeadId: 'other',
    leadId: 99, createdAt: '2000-01-01T00:00:00.000Z', routeEventId: 18, routingRuleId: 2,
    notificationEventId: 99, channel: 'sms',
    environment: 'staging', changes: [{}], attribution: null, settledAt: 'yesterday',
  })) {
    const original = proof[key];
    proof[key] = value;
    assert.equal(await verify(true), 'FAIL', key);
    proof[key] = original;
  }
  pay();
  assert.equal(await verify(true), 'FAIL');
});

test('one matching receiver fee only after collection, preserved after subsequent withdrawal', async t => {
  const { db, verify, args, collect } = await fixture(t);
  assert.equal(await verify(), 'FAIL');
  collect();
  assert.equal(await verify(), 'PASS');
  for (const [i, field] of ['workspace-id', 'platform-lead-id', 'created-at', 'job-id', 'revision-id', 'fee-cents'].entries()) {
    const other = [...args];
    other[i] = '--' + field + '=' + (i === 2 ? '2020-01-01T00:00:00.000Z' : '100');
    assert.equal(await verify(false, other), 'FAIL', field);
  }
  db.exec("UPDATE consent_records SET revoked_at=datetime('now','+1 day')");
  assert.equal(await verify(), 'PASS');
  db.exec("UPDATE consent_records SET revoked_at=datetime('now','-1 day')");
  assert.equal(await verify(), 'FAIL');
});

test('F25 and F26 require the quote grant through booking, never reauthorizing with a later grant', async t => {
  const { db, verify, collect, invoice, pay, fee } = await fixture(t);
  collect();
  invoice();
  pay();
  const booked = Date.parse(fee.bookedAt);
  const quoted = Date.parse(fee.platformCreatedAt);
  // Ensure the grant predates both events even on clocks with coarse ticks.
  db.prepare('UPDATE consumer_data_grants SET granted_at=?').run(quoted - 1000);
  for (const [update, expected] of [
    ["purpose='other'", 'FAIL'], ['granted_at=' + (quoted + 1), 'FAIL'],
    ["revoked_at='invalid'", 'FAIL'], ['revoked_at=' + (booked - 1), 'FAIL'],
    ['revoked_at=' + booked, 'FAIL'], ['revoked_at=' + (booked + 1), 'PASS'],
    ['expires_at=' + booked, 'FAIL'], ['expires_at=' + (booked + 1), 'PASS'],
    ['snapshot_json=NULL,erased_at=' + booked, 'FAIL'],
    ['snapshot_json=NULL,erased_at=' + (booked + 1), 'PASS'],
  ]) {
    db.exec('SAVEPOINT grant_change');
    db.exec('UPDATE consumer_data_grants SET ' + update);
    for (const withInvoice of [false, true]) assert.equal(await verify(withInvoice), expected, update);
    db.exec('ROLLBACK TO grant_change; RELEASE grant_change');
  }
});

test('F25 checks the historical service through booking without requiring it to remain published', async t => {
  const { db, verify, collect, proof } = await fixture(t);
  collect();
  const later = new Date(Date.parse(proof.bookedAt) + 1).toISOString();
  for (const [withdrawn, expected] of [[proof.bookedAt, 'FAIL'], ['invalid', 'FAIL'], [later, 'PASS']]) {
    db.prepare('UPDATE workspace_service_revisions SET withdrawn_at=?').run(withdrawn);
    assert.equal(await verify(), expected);
  }
  replaceEstimate(db);
  const publish = db.prepare("UPDATE workspace_service_revisions SET published_at=? WHERE id='next-fsm'");
  publish.run(later);
  assert.equal(await verify(), 'PASS');
  publish.run(proof.bookedAt);
  assert.equal(await verify(), 'FAIL');
  publish.run('invalid');
  assert.equal(await verify(), 'FAIL');
});

test('F25 binds a single reviewed test intent to the exact merchant, meter, booking and time', async t => {
  const { db, args, verify, collect, fee } = await fixture(t);
  collect();
  assert.equal(await verify(false, args.slice(0, -1)), 'SKIPPED', 'a paid ledger alone is incomplete');
  assert.equal(await verify(), 'PASS');
  for (const mutation of [
    "UPDATE workspaces SET stripe_customer_id='cus_AnotherShop'",
    "UPDATE lead_meter_events SET stripe_payment_intent_id='pi_AnotherIntent'",
    "UPDATE lead_meter_events SET refund_reason='platform_fault'",
    "UPDATE lead_meter_events SET payment_status='processing'",
    "UPDATE lead_meter_events SET price_usd=price_usd+1",
    "UPDATE consumer_service_bookings SET booked_at=datetime(booked_at,'+1 second')",
    `INSERT INTO payments(id,workspace_id,job_id,customer_id,amount,status,stripe_payment_intent_id)
      SELECT 'customer-payment',workspace_id,id,customer_id,total,'succeeded','pi_FixtureFee' FROM jobs`,
    `INSERT INTO deposits(id,workspace_id,job_id,amount_cents,fee_cents)
      SELECT 'deposit',workspace_id,id,2000,500 FROM jobs`,
    `INSERT INTO workspace_usage_ledger(id,workspace_id,kind,amount_micro_usd,balance_after_micro_usd,stripe_payment_intent_id)
      VALUES('topup','test-business','topup',100,100,'pi_FixtureFee')`,
  ]) {
    db.exec('SAVEPOINT mismatch');
    db.exec(mutation);
    assert.equal(await verify(), 'FAIL', mutation);
    db.exec('ROLLBACK TO mismatch; RELEASE mismatch');
  }
  fee.intent.metadata.meter_event_id = 'other';
  assert.equal(await verify(), 'FAIL');
});

test('F25 reads the minimal private projection and binds provider fields without printing them', async () => {
  const evidence = feeReceipt();
  using temp = mkdtempDisposableSync(join(tmpdir(), 'fee-fixture-'));
  const path = join(temp.path, 'receipt.json');
  writeFileSync(path, JSON.stringify(evidence));
  const calls = [];
  using db = new DatabaseSync(':memory:');
  db.exec(schema);
  const check = (sql, judge, params) => {
    if (sql.includes('sqlite_master')) return judge(db.prepare(sql).all(...params));
    calls.push(params);
    assert.doesNotMatch(sql, /pi_FixtureFee|cus_FixtureShop/);
    return judge([{ collected: 1 }]);
  };
  const run = file => checkPilotSettlement([...named, '--fee-receipt=' + file], { check });
  const result = await run(path);
  assert.equal(result.status, 'PASS');
  writeFileSync(path, '{invalid');
  for (const file of [path, 'relative.json', path + '.missing', join(import.meta.dirname, 'verify-cards.json')]) {
    const invalid = await run(file);
    assert.equal(invalid.status, 'FAIL');
    assert.ok(!invalid.detail.includes(file));
  }
  assert.deepEqual(calls.map(params => params.slice(6)), [['fixture-meter', 'pi_FixtureFee',
    'cus_FixtureShop', evidence.bookedAt, evidence.intent.created, evidence.reviewedAt]]);
  assert.doesNotMatch(result.detail, /fixture|pi_|cus_/i);
});

test('a signed credit requires the exact approved change on the agreed price', async t => {
  const { db, verify, collect, invoice, pay, proof } = await fixture(t);
  collect();
  const decided = new Date().toISOString();
  db.prepare(`INSERT INTO change_orders(id,workspace_id,job_id,number,title,status,price_delta,total_before,
    decided_by,decided_at,created_by)
    SELECT 'credit',workspace_id,id,'1','Credit','approved',-100,total,'tester',?,'tester' FROM jobs`).run(decided);
  db.exec(`INSERT INTO job_line_items(id,job_id,description,quantity,unit_price,total)
    SELECT 'credit-item',id,'Credit',1,-100,-100 FROM jobs;
    UPDATE jobs SET total=total-100`);
  proof.grossCents -= 100;
  proof.netCents -= 100;
  invoice();
  pay();
  assert.equal(await verify(true), 'FAIL');
  proof.changes.push({ id: 'credit', consentId: 'review', deltaCents: -100, approvedAt: decided, provenance: 'homeowner' });
  assert.equal(await verify(true), 'PASS');
  proof.changes[0].deltaCents = 100;
  assert.equal(await verify(true), 'FAIL');
});

test('require the same customer, booking, independent intent, exact invoice and receipt', async t => {
  const { db, verify, collect, invoice, pay } = await fixture(t);
  collect();
  assert.equal(await verify(true), 'FAIL');
  invoice();
  assert.equal(await verify(true), 'FAIL', 'a staff mark alone is insufficient');
  pay();
  assert.equal(await verify(true), 'PASS');
  for (const mutation of [
    "UPDATE payments SET status='refunded'",
    "UPDATE payments SET status='processing'",
    "UPDATE payments SET job_id=NULL",
    "UPDATE payments SET customer_id=NULL",
    "UPDATE payments SET receipt_url=NULL",
    "UPDATE payments SET stripe_payment_intent_id='pi_FixtureFee'",
    "UPDATE payments SET currency='eur'",
    "UPDATE payments SET amount=amount+1",
    "UPDATE job_line_items SET total=total+1",
    "UPDATE lead_meter_events SET payment_status='failed'",
    "UPDATE lead_meter_events SET status='waived'",
    "UPDATE lead_meter_events SET job_id='different'",
    "UPDATE pricing_quote_sessions SET quote_high=quote_high+1",
    "UPDATE consent_records SET purpose='other'",
    "UPDATE consumer_data_businesses SET source='unrelated'",
    `INSERT INTO deposits(id,workspace_id,job_id,amount_cents,fee_cents)
      SELECT 'deposit',workspace_id,id,2000,500 FROM jobs`,
    `INSERT INTO payments(id,workspace_id,job_id,customer_id,amount,status)
      SELECT 'second',workspace_id,id,customer_id,total,'succeeded' FROM jobs`,
  ]) {
    db.exec('SAVEPOINT mismatch');
    db.exec(mutation);
    assert.equal(await verify(true), 'FAIL', mutation);
    db.exec('ROLLBACK TO mismatch; RELEASE mismatch');
  }
});
