import test from 'node:test';
import assert from 'node:assert/strict';
import { jobFixture, linkedJobFixture, host, jobs } from './_jobs.mjs';
import { choose, requestFixture, submit } from './_service-requests.mjs';

const history = jobs + '?view=history';
const changes = db => db.prepare('SELECT total_changes() AS n FROM jobs LIMIT 1').get().n;
const read = async (x, url = jobs) => {
  const response = await x.get(url);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'private, no-store, no-transform');
  assert.equal(response.headers.get('referrer-policy'), 'no-referrer');
  assert.match(response.headers.get('x-robots-tag'), /noindex/);
  assert.match(response.headers.get('content-security-policy'), /script-src 'none'/);
  assert.equal(response.headers.get('set-cookie'), null);
  const html = await response.text();
  assert.doesNotMatch(html, /<script|<form|Undisclosed|78901234|45678912|restricted-|internal-|private-receipt|customer-a|north-tech|north-admin|example\.com|Synthetic job/);
  return html;
};

test('owner menu and schedule require opt-in, exact admin host, primary owner and trusted operator mapping', async t => {
  const x = await jobFixture(t);
  const { env } = x;
  const operator = env.GREENPUT_PROVIDER_OPERATOR;
  for (const value of [undefined, true, '1', 'false']) {
    env.HIPOWER_JOBS_ENABLED = value;
    assert.equal((await x.get(jobs)).status, 404);
    assert.doesNotMatch(await (await x.get(host)).text(), /href="\/jobs"/);
  }
  env.HIPOWER_JOBS_ENABLED = 'true';
  assert.match(await (await x.get(host)).text(), /href="\/jobs"/);
  const loggedOut = await x.run(jobs);
  assert.equal(loggedOut.status, 303);
  assert.equal(loggedOut.headers.get('location'), '/login');
  for (const email of ['other@example.com', 'reader@example.com']) {
    assert.equal((await x.get(jobs, await x.signed(email))).status, 403);
  }
  assert.equal((await x.run('www.hipowerinc.com/jobs')).headers.get('location'), 'https://hipowerinc.com/jobs');
  const landing = await (await x.run('hipowerinc.com/')).text();
  assert.match(landing, /Coming soon|A new site is on the way/i);
  assert.doesNotMatch(landing, /Job schedule|href="\/jobs"/);
  for (const wrong of [undefined, { ...operator, subject: 'other' }, { ...operator, workspaceId: 'south' },
    { ...operator, actorId: '' }]) {
    env.GREENPUT_PROVIDER_OPERATOR = wrong;
    assert.equal((await x.get(jobs)).status, 404);
  }
  env.GREENPUT_PROVIDER_OPERATOR = operator;
  for (const url of ['admin.greenput.com/jobs','admin.warrenmd.com/jobs','hipowerinc.com/jobs',
    'private.hipowerinc.com/preview/jobs',jobs + '?workspace=north',jobs + '?view=all',jobs + '?view=requests',jobs + '?page=0',
    jobs + '?page=1',jobs + '?page=2',history + '&view=history',jobs + '?actorId=other']) {
    assert.equal((await x.get(url)).status, 404, url);
  }
  assert.equal((await x.run(jobs, { method: 'POST', headers: { cookie: x.owner } })).status, 405);
  const head = await x.run(jobs, { method: 'HEAD', headers: { cookie: x.owner } });
  assert.equal(head.status, 200);
  assert.equal(await head.text(), '');
  env.ALLOW_PREVIEW_HOST = 'true';
  assert.notEqual((await x.get(jobs)).status, 200);
});

test('a live verified workspace owner and active matching business are required on every read', async t => {
  const x = await jobFixture(t);
  const db = x.business;
  for (const change of [
    "UPDATE users SET role='admin' WHERE id='north-admin'",
    "UPDATE users SET email_verified_at=NULL WHERE id='north-admin'",
    "UPDATE users SET email_verified_at='bad' WHERE id='north-admin'",
    "UPDATE users SET email_verified_at='now' WHERE id='north-admin'",
    "UPDATE users SET email_verified_at='2025-02-30T00:00:00Z' WHERE id='north-admin'",
    "UPDATE users SET email_verified_at='2099-01-01' WHERE id='north-admin'",
    "UPDATE users SET workspace_id='south' WHERE id='north-admin'",
    "UPDATE consumer_data_businesses SET source='other' WHERE workspace_id='north'",
    "UPDATE consumer_data_businesses SET tenant_id=999 WHERE workspace_id='north'",
    "UPDATE consumer_data_businesses SET suspended_at=1 WHERE workspace_id='north'",
  ]) {
    db.exec('SAVEPOINT wrong');
    db.exec(change);
    const response = await x.get(history);
    assert.equal(response.status, 403, change);
    assert.doesNotMatch(await response.text(), /Job #1000/);
    db.exec('ROLLBACK TO wrong; RELEASE wrong');
  }
  await read(x);
  x.env.GREENPUT_DB = x.env.DB;
  assert.equal((await x.get(jobs)).status, 503);
  x.env.GREENPUT_DB = { prepare() { throw new Error('Private SQL details'); } };
  const unavailable = await x.get(jobs);
  assert.equal(unavailable.status, 503);
  const body = await unavailable.text();
  assert.match(body, /Job records unavailable/);
  assert.doesNotMatch(body, /Private SQL details|No matching/);
});

test('read-only schedule separates job status, appointments, assignment and linked payment facts', async t => {
  const x = await jobFixture(t);
  assert.match(await read(x), /No matching open jobs/);
  x.sample();
  x.pay(1002, 'succeeded', 'south');
  x.pay(1002, 'refunded', 'north', 'customer-b');
  const before = changes(x.business);
  const siteBefore = x.db.prepare('SELECT total_changes() AS n').get().n;
  const statements = [];
  x.env.GREENPUT_DB = { prepare(sql) {
    statements.push(sql);
    return x.data.env.GREENPUT_DB.prepare(sql);
  } };
  const open = await read(x);
  assert.match(open, /Job #1001 · In progress/);
  assert.match(open, /2026-11-01 05:30 – 06:30 UTC/);
  assert.match(open, /Assigned/);
  assert.match(open, /2026-11-02 23:15 – 2026-11-03 01:45 UTC/);
  assert.match(open, /No assignment recorded/);
  assert.match(open, /Payment records · Processing/);
  assert.match(open, /Payment records · Unknown/);
  assert.doesNotMatch(open, /Succeeded|Refunded|Job #1003|Job #1004/);
  const closed = await read(x, history);
  assert.match(closed, /Job #1003 · Marked paid/);
  assert.match(closed, /This job status does not confirm a payment\./);
  assert.match(closed, /Invoiced 2026-10-10 13:00 UTC · Marked paid 2026-10-10 14:15 UTC/);
  assert.match(closed, /Payment records · Succeeded, Refunded/);
  assert.match(closed, /Job #1004 · Cancelled/);
  assert.match(closed, /Appointment time unknown/);
  assert.doesNotMatch(closed, /Job #1001|Job #1002/);
  assert.equal(statements.length, 2);
  for (const sql of statements) {
    assert.doesNotMatch(sql, /SELECT\s+\*|\b(?:INSERT|DELETE|UPDATE|street|title|amount|total|notes|invoice_token|email|receipt_url|phone)\b/i);
  }
  assert.equal(changes(x.business), before);
  assert.equal(x.db.prepare('SELECT total_changes() AS n').get().n, siteBefore);
});

test('manual status and timestamps cannot establish a payment or override a refund', async t => {
  const x = await jobFixture(t);
  x.add(2001, 'invoiced', '2026-10-09T13:00:00Z', '2026-10-09T14:00:00Z');
  x.business.exec("UPDATE jobs SET paid_at='2026-10-09T14:15:00Z' WHERE job_number='#2001'");
  assert.doesNotMatch(await read(x, history), /Marked paid 2026-10-09/);
  x.business.exec("UPDATE jobs SET status='paid',paid_at=NULL WHERE job_number='#2001'");
  const marked = await read(x, history);
  assert.match(marked, /Job #2001 · Marked paid/);
  assert.match(marked, /This job status does not confirm a payment\./);
  assert.doesNotMatch(marked, /Payment records · (Succeeded|Refunded)/);
  x.pay(2001, 'refunded');
  const refund = await read(x, history);
  assert.match(refund, /Payment records · Refunded/);
  assert.doesNotMatch(refund, /Job #2001 · Paid|Payment records · Succeeded/);
});

async function invoiceFixture(t) {
  const x = await jobFixture(t);
  const db = x.business;
  x.add(3101,'invoiced','2025-01-01T10:00:00Z','2025-01-01T11:00:00Z');
  x.add(3102,'cancelled','2025-01-01T12:00:00Z','2025-01-01T13:00:00Z');
  db.exec(`UPDATE jobs SET invoiced_at='2025-01-02T10:15:00Z',total=30002 WHERE id='internal-3101';
    UPDATE jobs SET invoiced_at='2025-01-02T11:15:00Z',total=8080808 WHERE id='internal-3102';
    INSERT INTO job_line_items(id,job_id,description,quantity,unit_price,total) VALUES
      ('a','internal-3101','Undisclosed A',1.5,10001,15002),
      ('b','internal-3101','Undisclosed B',3,5000,15000),
      ('c','internal-3102','Undisclosed C',1,8080808,8080808);`);
  x.env.HIPOWER_INVOICE_REVIEW_ENABLED='true';
  return x;
}

test('matching job numbers distinguish the two visits and their invoice records', async t => {
  const x = await jobFixture(t);
  x.repeatedNumbers();
  const historyOnly = await read(x, history);
  assert.doesNotMatch(historyOnly, /Invoice details|USD/);
  x.env.HIPOWER_INVOICE_REVIEW_ENABLED = 'true';
  const before = changes(x.business);
  const html = await read(x, history);
  for (const [clock, total] of [['05:30', '20.00'], ['06:30', '21.00']]) {
    const label = 'Job #3101 · 2025-11-02 ' + clock + ' UTC';
    assert.ok(historyOnly.includes(label + ' · Invoiced'));
    const review = html.split('<summary>Invoice details · ' + label + '<svg')[1]?.split('</details>')[0];
    assert.ok(review?.includes('aria-label="Invoice records for ' + label + '"'));
    assert.ok(review.includes('Invoice total · ' + total + ' USD'));
  }
  assert.equal(changes(x.business), before);
});

test('identical or unusable appointment times have a safe visible fallback on the current page', async t => {
  const x = await jobFixture(t);
  x.repeatedNumbers();
  x.env.HIPOWER_INVOICE_REVIEW_ENABLED = 'true';
  x.business.exec(`UPDATE jobs SET scheduled_start='2025-11-02T05:30:00Z', scheduled_end='2025-11-02T05:50:00Z'
    WHERE status='invoiced'`);
  const summaries = html => [...html.matchAll(/<summary>Invoice details · ([^<]+)/g)].map(m => m[1]);
  const tied = await read(x, history);
  const labels = summaries(tied);
  assert.equal(labels.length, 2);
  assert.equal(new Set(labels).size, 2);
  for (const label of labels) {
    assert.match(label, /^Job #3101 · 2025-11-02 05:30 UTC · Page 1, row \d+$/);
    assert.ok(tied.includes(label + ' · Invoiced'));
  }
  x.business.exec(`UPDATE jobs SET scheduled_end=scheduled_start,job_number='Undisclosed number' WHERE status='invoiced'`);
  const invalid = summaries(await read(x, history));
  assert.equal(new Set(invalid).size, 2);
  for (const label of invalid) assert.match(label, /^Job number unknown · Page 1, row \d+$/);
});

test('invoice review requires explicit owner opt-in and correlates the exact job independently of payment or contact permission', async t=>{
  const x = await invoiceFixture(t);
  const db = x.business;
  const statements=[];
  const store=x.env.GREENPUT_DB;
  x.env.GREENPUT_DB={...store,prepare(sql){ statements.push(sql); return store.prepare(sql); }};
  x.pay(3101,'succeeded','south');
  x.pay(3101,'refunded','north','customer-b');
  x.pay(3102,'pending');
  const before=changes(db);
  x.env.HIPOWER_PAYMENT_HISTORY_ENABLED='true';
  for (const value of [undefined, true, 'false', '1']) {
    x.env.HIPOWER_INVOICE_REVIEW_ENABLED=value;
    assert.doesNotMatch(await read(x,history),/Invoice details|USD|<details data-bn="accordion" data-variant="default">/);
  }
  x.env.HIPOWER_INVOICE_REVIEW_ENABLED='true';
  x.env.HIPOWER_PAYMENT_HISTORY_ENABLED='false';
  await read(x);
  for(const sql of statements) assert.doesNotMatch(sql,/\b(?:amount|currency|total|unit_price|job_line_items|payment_counts)\b/);
  statements.length=0;
  const html=await read(x,history);
  assert.equal(statements.length,1);
  assert.doesNotMatch(statements[0],/\b(?:INSERT|DELETE|UPDATE|description|notes|street|title|invoice_token|stripe_invoices|lead_meter_events|receipt_url|payment_method_type|email|phone)\b/i);
  assert.match(html,/<details data-bn="accordion" data-variant="default"><summary>Invoice details · Job #3101<svg [^>]+><use href="#bn-icon-down"\/><\/svg><\/summary>/);
  assert.equal((html.match(/<details data-bn="accordion" data-variant="default">/g) ?? []).length,1);
  assert.match(html,/Invoice total · 300\.02 USD/);
  assert.match(html,/Issued Jan 2, 2025, 10:15 AM UTC/);
  assert.match(html,/Line subtotal · 300\.02 USD/);
  assert.match(html,/2 lines match the invoice total/);
  assert.match(html,/No linked payment records/);
  assert.match(html,/Invoice timestamp unverified/);
  assert.doesNotMatch(html,/80,808\.08|456,789\.12|Succeeded|Refunded|Balance due|invoice\/|<details open/);
  assert.equal(changes(db),before);
  x.env.HIPOWER_JOBS_ENABLED='false';
  assert.equal((await x.get(history)).status,404);
  x.env.HIPOWER_JOBS_ENABLED='true';
  assert.equal((await x.get(history,await x.signed('other@example.com'))).status,403);
  db.exec("UPDATE users SET role='admin' WHERE id='north-admin'");
  assert.equal((await x.get(history)).status,403);
});

test('approved change order credits reconcile signed lines with the invoice using the writer’s rounding', async t=>{
  const x=await invoiceFixture(t);
  const db=x.business;
  // Both signs of 15001.5 cents are present. The writer uses Math.round,
  // which rounds the positive line to 15002 and the credit to -15001.
  db.exec(`INSERT INTO job_line_items(id,job_id,description,quantity,unit_price,total)
      VALUES ('credit','internal-3101','CO-1001: Labor credit',1.5,-10001,-15001);
    UPDATE jobs SET total=15001 WHERE id='internal-3101'`);
  const before=changes(db);
  const html=await read(x,history);
  assert.match(html,/Invoice total · 150\.01 USD/);
  assert.match(html,/Line subtotal · 150\.01 USD/);
  assert.match(html,/3 lines match the invoice total/);
  assert.doesNotMatch(html,/CO-1001|Labor credit|Subtotal unavailable/);
  assert.equal(changes(db),before);
  for (const fields of [
    'quantity=1.5,unit_price=-10001,total=-15002',
    'quantity=1,unit_price=-15001,total=-15000.75',
    'quantity=2,unit_price=-7500.5,total=-15001',
    'quantity=-1,unit_price=15001,total=-15001',
    'quantity=1,unit_price=-30003,total=-30003',
  ]) {
    db.exec("UPDATE job_line_items SET "+fields+" WHERE id='credit'");
    const invalid=await read(x,history);
    assert.match(invalid,/Subtotal unavailable/,fields);
    assert.doesNotMatch(invalid,/lines match the invoice total/,fields);
  }
  db.exec(`UPDATE job_line_items SET unit_price=-30002,total=-30002 WHERE id='credit';
    UPDATE jobs SET total=0 WHERE id='internal-3101'`);
  const credited=await read(x,history);
  assert.match(credited,/Invoice total · 0\.00 USD/);
  assert.match(credited,/3 lines match the invoice total/);
  assert.match(credited,/No linked payment records/);
});

test('invoice totals, inconsistent lines and partial records remain independent of marked paid and recent payment statuses',async t=>{
  const x = await invoiceFixture(t);
  const db=x.business;
  const change=sql=>db.exec('UPDATE jobs SET '+sql+" WHERE id='internal-3101'");
  change("status='paid',paid_at='2025-01-02T11:00:00Z',total=30500");
  const mismatch=await read(x,history);
  assert.match(mismatch,/This job status does not confirm a payment/);
  assert.match(mismatch,/No linked payment records/);
  assert.match(mismatch,/Invoice total · 305\.00 USD/);
  assert.match(mismatch,/Line subtotal · 300\.02 USD/);
  assert.match(mismatch,/Totals differ/);
  db.exec(`INSERT INTO payments(id,workspace_id,job_id,customer_id,amount,status,currency,created_at) VALUES
    ('prior','north','internal-3101','customer-a',88888,'failed','usd','2025-01-01T13:00:00Z'),
    ('payment-one','north','internal-3101','customer-a',1011,'refunded','usd','2025-01-02 11:00:00'),
    ('payment-two','north','internal-3101','customer-a',20550,'succeeded','USD','2025-01-02T14:00:00+02:00');`);
  const result=await read(x,history);
  assert.match(result,/Original payment 10\.11 USD · Refunded/);
  assert.match(result,/Refund amount unavailable/);
  assert.match(result,/205\.50 USD · Succeeded/);
  assert.match(result,/Recorded Jan 2, 2025, 12:00 PM UTC/);
  assert.match(result,/Recorded before this invoice/);
  assert.doesNotMatch(result,/888\.88|payment-one|payment-two|Balance due/);
  db.exec(`UPDATE payments SET currency='eur' WHERE id='payment-one';
    UPDATE payments SET amount=-1 WHERE id='payment-two';
    INSERT INTO payments(id,workspace_id,job_id,customer_id,amount,status,currency,created_at) VALUES
      ('latest','north','internal-3101','customer-a',91919,'processing','usd','2099-01-01T00:00:00Z');
    UPDATE job_line_items SET quantity=2 WHERE id='a'`);
  const partial=await read(x,history);
  assert.match(partial,/Subtotal unavailable/);
  assert.match(partial,/Check line quantities and prices/);
  assert.match(partial,/Only the latest 3 payment records are shown/);
  assert.equal((partial.match(/Payment details unavailable/g) ?? []).length,3);
  assert.doesNotMatch(partial,/(?:10\.11|919\.19|205\.50|888\.88|-0\.01) USD|Line subtotal/);
  change("invoiced_at='2025-01-02 10:15:00',paid_at='2025-01-02T10:00:00Z'");
  assert.match(await read(x,history),/Time marked paid unavailable/);
  change("invoiced_at='2099-01-01T00:00:00Z',paid_at='2099-01-02T00:00:00Z'");
  assert.doesNotMatch(await read(x,history),/2099/);
  db.exec("UPDATE job_line_items SET job_id='internal-3102'");
  for(const value of [0,-1,23.75,9007199254740992]) {
    change("invoiced_at='bad-time',total="+value);
    const unavailable=await read(x,history);
    assert.match(unavailable,/Invoice total unavailable/);
    assert.match(unavailable,/No line items recorded/);
    assert.match(unavailable,/Invoice issue time unknown/);
    assert.doesNotMatch(unavailable,/bad-time| USD/);
  }
  change('total=0');
  db.exec(`INSERT INTO job_line_items(id,job_id,description,quantity,unit_price,total)
    VALUES ('free','internal-3101','Undisclosed zero line',1,0,0)`);
  const zero=await read(x,history);
  assert.match(zero,/Invoice total · 0\.00 USD/);
  assert.match(zero,/1 line matches the invoice total/);
});

test('owner review counts all linked records while limiting details to three and withholding unverified times', async t=>{
  const x = await invoiceFixture(t);
  const db = x.business;
  x.paymentAttempts(3101);
  x.paymentAttempts(3102); // cancelled, with an old timestamp
  x.pay(3101,'succeeded','south');
  x.pay(3101,'succeeded','north','customer-b');
  x.env.HIPOWER_INVOICE_REVIEW_ENABLED='false';
  x.env.HIPOWER_PAYMENT_HISTORY_ENABLED='true';
  const basic=await read(x,history);
  assert.match(basic,/Payment records · Succeeded, Failed/);
  assert.doesNotMatch(basic,/records marked Succeeded|linked payment records|USD|<details\b/);
  x.env.HIPOWER_INVOICE_REVIEW_ENABLED='true';
  const before=changes(db);
  const html=await read(x,history);
  assert.equal(changes(db),before);
  assert.equal((html.match(/2 payment records marked Succeeded/g) ?? []).length,1);
  assert.equal((html.match(/5 linked payment records/g) ?? []).length,1);
  assert.match(html,/Only the latest 3 payment records are shown/);
  assert.equal((html.match(/300\.02 USD · Failed/g) ?? []).length,3);
  assert.doesNotMatch(html,/150\.01 USD|USD · Succeeded|duplicate charge|balance due/i);

  db.exec("UPDATE jobs SET invoiced_at=NULL WHERE id='internal-3101'");
  const missing=await read(x,history);
  assert.match(missing,/2 payment records marked Succeeded/);
  assert.match(missing,/5 linked payment records/);
  assert.match(missing,/Invoice issue time unknown/);
  assert.match(missing,/Payment details unavailable/);
  assert.doesNotMatch(missing,/USD · (Succeeded|Failed)|records are shown|150\.01 USD/);

  db.exec(`UPDATE jobs SET invoiced_at='2025-01-02T10:15:00Z' WHERE id='internal-3101';
    UPDATE payments SET status='failed' WHERE created_at='2025-01-02T11:00:00Z'`);
  const one=await read(x,history);
  assert.doesNotMatch(one,/records marked Succeeded/);
  assert.match(one,/5 linked payment records/);
});

test('incomplete payment evidence never reads as an empty history or a confirmed count',async t=>{
  const x=await invoiceFixture(t);
  x.paymentAttempts(3101);
  const store=x.env.GREENPUT_DB;
  let override;
  x.env.GREENPUT_DB={...store,prepare(sql){
    const statement=store.prepare(sql);
    if (!sql.includes('job_line_items')) return statement;
    return { bind(...args) { return { async all() {
      const result=await statement.bind(...args).all();
      Object.assign(result.results.find(row=>row.job_number==='#3101'),override);
      return result;
    } }; } };
  }};
  for (override of [
    {payments:0}, {payments:'unavailable'}, {payment_counts:'{"linked":5,"succeeded":4}'},
    {payment_counts:null}, {payment_counts:'{'}, {payment_counts:'{"linked":1,"succeeded":2}'},
    {recent:'[]'}, {recent:'[null]'}, {recent:null}, {recent:'['},
  ]) {
    const html=await read(x,history);
    assert.match(html,/Payment details unavailable/);
    assert.match(html,/2 lines match the invoice total/);
    assert.doesNotMatch(html,/No linked payment records|records marked Succeeded|USD · Failed|records are shown/);
  }
});

test('an unavailable invoice source keeps history readable and rechecks the operator before falling back',async t=>{
  const x=await invoiceFixture(t);
  const store=x.env.GREENPUT_DB;
  let demote=false;
  x.env.GREENPUT_DB={...store,prepare(sql){
    if(sql.includes('job_line_items')) {
      if (demote) x.business.exec("UPDATE users SET role='admin' WHERE id='north-admin'");
      throw new Error('Undisclosed data source');
    }
    return store.prepare(sql);
  }};
  const html=await read(x,history);
  assert.match(html,/Invoice review unavailable/);
  assert.match(html,/Job #3101 · Invoiced/);
  assert.doesNotMatch(html,/Invoice details|USD/);
  demote=true;
  assert.equal((await x.get(history)).status,403);
});

test('foreign records and sensitive job numbers are excluded, invalid appointment windows stay unknown', async t => {
  const x = await jobFixture(t);
  const start = '2026-07-01T12:00:00Z';
  const end = '2026-07-01T13:00:00Z';
  for (const number of [201,202,203,204]) x.add(number, 'scheduled', start, end);
  x.business.exec(`
    UPDATE jobs SET workspace_id='south' WHERE id='internal-201';
    UPDATE jobs SET customer_id='customer-b' WHERE id='internal-202';
    UPDATE jobs SET assigned_to='south-admin' WHERE id='internal-203';
    UPDATE jobs SET job_number='Undisclosed private note',scheduled_end=scheduled_start WHERE id='internal-204';
  `);
  x.add(205, 'scheduled', start.replace('Z',''), end);
  x.add(206, 'scheduled', end, start);
  x.add(207, 'scheduled', '2026-13-01T12:00:00Z', end);
  const html = await read(x);
  assert.doesNotMatch(html, /Job #20[1-4]/);
  assert.match(html, /Job number unknown/);
  assert.equal(html.match(/Appointment time unknown/g)?.length, 4);
  x.business.exec("UPDATE opportunities SET workspace_id='south' WHERE id='op'");
  assert.match(await read(x), /No matching open jobs/);
});

test('bounded pages keep job history and open work separate', async t => {
  const x = await jobFixture(t);
  for (let i = 1; i <= 9; i++) {
    const start = '2026-11-0' + i + 'T09:00:00Z';
    const end = '2026-11-0' + i + 'T10:00:00Z';
    x.add(3000 + i, 'scheduled', start, end);
    x.add(4000 + i, 'invoiced', start, end);
  }
  const first = await read(x);
  assert.match(first, /href="\/jobs\?page=2"/);
  assert.doesNotMatch(first, /Job #3009|Job #40/);
  const second = await read(x, jobs + '?page=2');
  assert.match(second, /Job #3009/);
  assert.match(second, /Previous page/);
  assert.doesNotMatch(second, /Job #3008|Next page/);
  const old = await read(x, history);
  assert.match(old, /href="\/jobs\?view=history&amp;page=2"/);
  assert.match(old, /Job #4009 · Invoiced/);
  assert.doesNotMatch(old, /Job #4001/);
  const older = await read(x, history + '&page=2');
  assert.match(older, /Job #4001 · Invoiced/);
  assert.match(older, /href="\/jobs\?view=history"/);
});

test('a stale schedule page keeps the operator on a read-only route back to the current lists', async t => {
  const x = await jobFixture(t);
  for (let i = 1; i <= 9; i++) {
    const date = '2026-11-0' + i;
    x.add(5000 + i, 'scheduled', date + 'T09:00:00Z', date + 'T10:00:00Z');
  }
  const openPage = jobs + '?page=2';
  const historyPage = history + '&page=2';
  assert.match(await read(x, openPage), /Job #5009/);
  const checkMissing = async (url, title) => {
    const before = changes(x.business);
    const res = await x.get(url);
    assert.equal(res.status, 404);
    assert.match(res.headers.get('content-type'), /text\/html/);
    assert.match(res.headers.get('cache-control'), /private, no-store/);
    assert.match(res.headers.get('content-security-policy'), /script-src 'none'/);
    const html = await res.text();
    assert.ok(html.includes(title + ' · Page unavailable'));
    assert.match(html, /href="\/jobs">[^]*?View open jobs/);
    assert.match(html, /href="\/jobs\?view=history">[^]*?View job history/);
    assert.doesNotMatch(html, /Job #|Request reference|View service requests|No matching|Previous page|Next page|<form|<script/);
    const head = await x.run(url, { method: 'HEAD', headers: { cookie: x.owner } });
    assert.equal(head.status, 404);
    assert.equal(await head.text(), '');
    assert.equal(changes(x.business), before);
  };
  x.business.exec("UPDATE jobs SET status='completed' WHERE id='internal-5009'");
  await checkMissing(openPage, 'Open jobs');
  assert.match(await read(x, history), /Job #5009 · Completed/);
  x.business.exec("UPDATE jobs SET status='completed' WHERE workspace_id='north'");
  assert.match(await read(x, historyPage), /Previous page/);
  x.business.exec("UPDATE jobs SET status='in_progress' WHERE id IN ('internal-5001','internal-5002')");
  await checkMissing(historyPage, 'Job history');
  assert.match(await read(x), /Job #5001 · In progress/);
  x.business.exec("UPDATE users SET role='admin' WHERE id='north-admin'");
  const denied = await x.get(historyPage);
  assert.equal(denied.status, 403);
  assert.doesNotMatch(await denied.text(), /Page unavailable|View open jobs/);
});

test('failed reads cannot present a missing schedule page as a change to the job list', async t => {
  const x = await jobFixture(t);
  for (const failure of [{ success: false }, { error: 'private-error' }]) {
    x.env.GREENPUT_DB = { prepare: () => ({ bind: () => ({ all: () => ({ ...failure, results: [{ present: 0 }] }) }) }) };
    const res = await x.get(jobs + '?page=2');
    assert.equal(res.status, 503);
    const html = await res.text();
    assert.match(html, /Job records unavailable/);
    assert.doesNotMatch(html, /Page unavailable|No matching|private-error/);
  }
});

const requests = jobs + '?view=requests';
const reference = /Request reference · [0-9A-F]{4}(?:-[0-9A-F]{4}){2}/;

test('a stored request follows its exact appointment, including withdrawal and the repeated hour', async t => {
  const x = await linkedJobFixture(t);
  const db = x.business;
  let before = changes(db);
  const unbooked = await read(x, requests);
  const label = unbooked.match(reference)?.[0];
  assert.ok(label);
  assert.match(unbooked, /Sample repair/);
  assert.match(unbooked, /Email consent recorded · Sharing grant ended/);
  assert.ok(!unbooked.includes(x.id));
  assert.equal(changes(db), before);
  db.exec("UPDATE leads SET accepted_at='2025-11-01T12:00:30Z'; UPDATE consent_records SET revoked_at='2025-11-01T12:02:00Z'");
  const withdrawn = await read(x, requests);
  assert.match(withdrawn, /Lead status · Accepted/);
  assert.match(withdrawn, /Contact withdrawn/);
  assert.doesNotMatch(withdrawn, /Email consent recorded/);
  x.link();
  before = changes(db);
  assert.match(await read(x, requests), /No requests without a linked booking/);
  const open = await read(x);
  assert.ok(open.includes(label));
  assert.match(open, /Job #1000 · Scheduled/);
  assert.match(open, /Contact withdrawn/);
  assert.match(open, /1:30 AM GMT-4.*1:30 AM GMT-5/);
  assert.match(open, /America\/New_York · 60 minutes · 2025-11-02 05:30 – 06:30 UTC/);
  assert.equal(changes(db), before);
  db.exec("UPDATE jobs SET status='completed',actual_start='2025-11-02T05:40:00Z',actual_end='2025-11-02T06:25:00Z'");
  assert.doesNotMatch(await read(x), reference);
  for (const flag of [undefined, true, '1', 'false']) {
    x.env.HIPOWER_WORK_RECEIPT_ENABLED = flag;
    const closed = await read(x, history);
    assert.ok(closed.includes(label));
    assert.doesNotMatch(closed, /Recorded duration|Recorded work time|Customer acceptance/);
  }
  x.env.HIPOWER_WORK_RECEIPT_ENABLED = 'true';
  before = changes(db);
  const work = await read(x, history);
  assert.match(work, /Contact withdrawn/);
  assert.match(work, /Work in America\/New_York/);
  assert.match(work, /1:40 AM GMT-4.*1:25 AM GMT-5/);
  assert.match(work, /45 minutes/);
  assert.match(work, /Customer acceptance is unverified/);
  assert.doesNotMatch(work, /Invoice details|USD/);
  assert.equal(changes(db), before);
  db.exec('UPDATE jobs SET actual_start=NULL');
  const finish = await read(x, history);
  assert.match(finish, /Recorded finish/);
  assert.match(finish, /No start time was recorded/);
  assert.doesNotMatch(finish, /45 minutes/);
  db.exec("UPDATE consumer_service_bookings SET time_zone='bad-zone'");
  const fallback = await read(x, history);
  assert.match(fallback, /2025-11-02 05:30 – 06:30 UTC/);
  assert.doesNotMatch(fallback, /bad-zone|America\/New_York/);
  delete x.env.HIPOWER_REQUESTS_ENABLED;
  assert.equal((await x.get(requests)).status, 404);
  assert.doesNotMatch(await read(x, history), /Request reference|Contact withdrawn|Recorded finish/);
  x.env.HIPOWER_REQUESTS_ENABLED = 'true';
  db.exec('UPDATE opportunities SET converted_to_job_id=NULL');
  assert.doesNotMatch(await read(x, history), /Request reference|Contact withdrawn|Recorded finish/);
});

test('the operator can page through repeated requests for one service without mixing their disclosures',async t=>{
  const s = await requestFixture(t);
  s.env.HIPOWER_JOBS_ENABLED = 'true';
  s.portal.exec('UPDATE consumer_data_businesses SET access_limit_per_minute=20');
  const paths = [await submit(s)];
  for (let i = 1; i < 9; i++) {
    const { id } = s.portal.prepare('SELECT id FROM consumer_data_grants WHERE revoked_at IS NULL').get();
    await s.customer.revoke(id);
    await s.grant();
    paths.push(await submit(s));
  }
  const oldest = await s.open(paths[0]);
  const oldReference = oldest.html.match(reference)[0];
  const newReference = (await s.open(paths.at(-1))).html.match(reference)[0];
  assert.notEqual(oldReference,newReference);
  assert.equal((await oldest.post('withdraw')).status,303);
  const store = s.env.GREENPUT_DB;
  const plans = [];
  s.env.GREENPUT_DB = { ...store, prepare(sql) {
    assert.doesNotMatch(sql, /SELECT\s+\*|\b(?:INSERT|DELETE|UPDATE|snapshot_json|first_name|email|phone|answers|consumer_email|notes)\b/i);
    return { bind(...args) {
      plans.push(s.portal.prepare('EXPLAIN QUERY PLAN '+sql).all(...args).map(row=>row.detail).join('\n'));
      return store.prepare(sql).bind(...args);
    } };
  } };
  const first = await read(s,requests);
  assert.match(first,/href="\/jobs\?view=requests&amp;page=2"/);
  assert.equal(first.match(/Request reference · /g)?.length,8);
  assert.ok(first.includes(newReference) && !first.includes(oldReference));
  assert.doesNotMatch(first,/Contact withdrawn/);
  const last = await read(s,requests+'&page=2');
  assert.match(last,/href="\/jobs\?view=requests"/);
  assert.equal(last.match(/Request reference · /g)?.length,1);
  assert.ok(last.includes(oldReference) && !last.includes(newReference));
  assert.match(last,/Contact withdrawn · Sharing grant ended/);
  assert.doesNotMatch(last,/Next page/);
  assert.equal(plans.length,2);
  for (const plan of plans) {
    assert.match(plan,/SEARCH s USING INDEX idx_quote_sessions_workspace \(workspace_id=/);
    assert.match(plan,/SEARCH r USING INDEX \S+ \(session_id=/);
  }
  // A booking removes one request, moving the oldest entry back to page one.
  s.env.GREENPUT_DB = store;
  const { book } = await choose(s, paths.at(-1));
  assert.equal((await book()).status, 303);
  const before = changes(s.portal);
  const stale = await s.get(requests + '&page=2');
  assert.equal(stale.status, 404);
  const recovery = await stale.text();
  assert.match(recovery, /Service requests · Page unavailable/);
  assert.match(recovery, /href="\/jobs\?view=requests">[^]*?View service requests/);
  assert.match(recovery, /href="\/jobs">[^]*?View open jobs/);
  assert.doesNotMatch(recovery, /Request reference|No requests without|Sample service|Next page|Previous page/);
  const latest = await read(s, requests);
  assert.ok(latest.includes(oldReference) && !latest.includes(newReference));
  assert.ok((await read(s)).includes(newReference));
  assert.equal(changes(s.portal), before);
});

test('both switches, primary owner and the verified merchant linkage are required on every request review',async t=>{
  const s = await linkedJobFixture(t);
  const label = (await read(s, requests)).match(reference)[0];
  for (const key of ['HIPOWER_REQUESTS_ENABLED','HIPOWER_JOBS_ENABLED']) {
    Object.assign(s.env,{HIPOWER_REQUESTS_ENABLED:'true',HIPOWER_JOBS_ENABLED:'true'});
    for (const disabled of [undefined,true,'1','false']) {
      s.env[key]=disabled;
      assert.equal((await s.get(requests)).status,404);
    }
  }
  s.env.HIPOWER_JOBS_ENABLED='true';
  for (const suffix of ['&page=1','&page=2','&view=requests','&request='+label.slice(-14),'&workspace=north']) {
    assert.equal((await s.get(requests+suffix)).status,404);
  }
  assert.equal((await s.run(requests,{method:'POST',headers:{cookie:s.owner}})).status,405);
  assert.equal((await s.run(requests)).headers.get('location'),'/login');
  for (const [sql,status] of [
    ["UPDATE users SET role='admin' WHERE id='north-admin'",403],
    ["UPDATE users SET email_verified_at=NULL WHERE id='north-admin'",403],
    ["UPDATE consumer_data_businesses SET suspended_at=1",403],
    ["UPDATE consumer_data_grants SET tenant_id=999",200],
    ["UPDATE consumer_data_grants SET contractor_id=999",200],
    ["UPDATE consumer_data_grants SET consumer_id='other'",200],
    ["UPDATE consumer_data_grants SET workspace_id='other'",200],
    ["UPDATE consumer_data_grants SET purpose='other'",200],
    ["UPDATE consumer_provider_links SET id='other' WHERE id='link-n'",200],
    ["UPDATE consent_records SET lead_id=NULL",200],
  ]) {
    s.business.exec('SAVEPOINT mismatch; '+sql);
    const response = await s.get(requests);
    assert.equal(response.status,status,sql);
    const html = await response.text();
    assert.ok(!html.includes(label),sql);
    if (status===200) assert.match(html,/No requests without a linked booking/);
    s.business.exec('ROLLBACK TO mismatch; RELEASE mismatch');
  }
  assert.ok((await read(s,requests)).includes(label));
  s.env.GREENPUT_DB={...s.env.GREENPUT_DB,prepare(){throw new Error('private-error');}};
  const response = await s.get(requests);
  assert.equal(response.status,503);
  const body = await response.text();
  assert.match(body,/Service requests unavailable/);
  assert.doesNotMatch(body,/No requests|private-error/);
});
