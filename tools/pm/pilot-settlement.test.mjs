import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync, constants } from 'node:sqlite';
import { requestFixture, submit, choose } from '../../services/tenant-site/test/_service-requests.mjs';
import { checkPilotSettlement, checkStageFeeSchema } from './pilot-settlement.mjs';

const schema = readFileSync(new URL('../../apps/greenput-platform/workspace/schema.sql', import.meta.url), 'utf8');
const named = ['--workspace-id=fixture-workspace', '--platform-lead-id=fixture-lead',
  '--created-at=2026-01-01T00:00:00.000Z', '--job-id=fixture-job', '--revision-id=fixture-revision', '--fee-cents=500'];

test('missing or ambiguous references never query a store', async () => {
  let reads = 0;
  const check = () => { reads++; throw Error('unexpected query'); };
  assert.equal((await checkPilotSettlement([], { check })).status, 'SKIPPED');
  assert.equal((await checkPilotSettlement(undefined, { check })).status, 'SKIPPED');
  for (const args of [null, [null], ['--live'], ['--lead-id=3'], ['--workspace-id=x', '--workspace-id=y'],
    named.slice(0, 5), [...named, named[0]], [...named, '--extra'], [...named.slice(0, 5), '--fee-cents=0'],
    named.map(a => a.startsWith('--created-at=') ? '--created-at=not-a-time' : a)]) {
    assert.equal((await checkPilotSettlement(args, { check })).status, 'FAIL');
  }
  assert.equal(reads, 0);
  assert.notEqual((await checkStageFeeSchema()).status, 'PASS');
  assert.equal((await checkStageFeeSchema({ db: 'unapproved' })).status, 'FAIL');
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
  assert.equal(Object.keys(required).length, 14);
  assert.deepEqual(required.deposits, ['job_id']);
  assert.deepEqual(required.payments, ['stripe_payment_intent_id']);
  assert.ok(required.lead_meter_events.includes('payment_status'));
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
  const result = await checkPilotSettlement(named, { check(sql, judge, params) {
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
    const result = await checkPilotSettlement(named, { check() {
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
  assert.equal((await book()).status, 303);
  assert.equal((await book()).status, 303);
  const lead = db.prepare('SELECT id,created_at FROM leads').get();
  const job = db.prepare('SELECT id,total FROM jobs').get();
  const args = ['--workspace-id=test-business', '--platform-lead-id=' + lead.id, '--created-at=' + lead.created_at,
    '--job-id=' + job.id, '--revision-id=version', '--fee-cents=500'];
  const proof = {
    source: 'hipowerinc', environment: 'production', reviewId: 'synthetic-review', attribution: 'direct',
    receiverId: 1, leadId: 12, createdAt: lead.created_at, workspaceId: 'test-business', platformLeadId: lead.id,
    channel: 'email', notificationEventId: 21, receivedAt: lead.created_at,
    jobId: job.id, revisionId: 'version', feeCents: 500, paymentId: 'fixture-payment',
    method: 'provider', currency: 'usd', grossCents: job.total, processingCents: 100, refundedCents: 0,
    netCents: job.total - 100, bookedAt: db.prepare('SELECT booked_at FROM consumer_service_bookings').get().booked_at,
    changes: [],
  };
  const check = async (sql, judge, params) => {
    assert.match(sql, /^SELECT /);
    const rows = db.prepare(sql).all(...params);
    assert.doesNotMatch(JSON.stringify(rows), /@|intent-fixture|receipt\.invalid/);
    return judge(rows);
  };
  const leads = async (sql, params) => {
    assert.match(sql, /^\s*SELECT /);
    if (params[0] !== 12 || params[1] !== lead.created_at) return { rows: [] };
    if (params.length === 2) return { rows: [{ id: 12, created_at: lead.created_at }] };
    if (params[2] !== 1) return { rows: [] };
    const pilot = { lead_id: 12, created_at: lead.created_at };
    return { rows: [{ ...pilot, id: 20, outcome: 'route', retry: null, at: lead.created_at },
      { ...pilot, id: 21, outcome: 'accepted', retry: null, at: lead.created_at }] };
  };
  const paid = () => [...args, '--payment-id=fixture-payment', '--invoice-cents=' + proof.grossCents, '--settlement-receipt=mock'];
  const verify = async (invoice = false, input = invoice ? paid() : args) =>
    (await checkPilotSettlement(input, { invoice, check, leads, readReceipt: () => proof })).status;
  // The real Worker stamps the booking with Node's clock. SQLite can trail
  // it on Windows. Wait only for the database clock to reach the booking.
  const reached = db.prepare("SELECT julianday('now') >= julianday(?) AS ready");
  for (let n = 0; n < 50 && !reached.get(proof.bookedAt).ready; n++) {
    await new Promise(resolve => setTimeout(resolve, 2));
  }
  assert.equal(reached.get(proof.bookedAt).ready, 1);
  function collect() {
    db.prepare(`UPDATE lead_meter_events SET status='invoiced',payment_status='paid',
      stripe_payment_intent_id='intent-fixture-fee',invoiced_at=?`).run(proof.bookedAt);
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
  return { db, verify, args, collect, invoice, pay, proof };
}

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
    leadId: 99, createdAt: '2000-01-01T00:00:00.000Z', notificationEventId: 99, channel: 'sms',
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
    "UPDATE payments SET stripe_payment_intent_id='intent-fixture-fee'",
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
