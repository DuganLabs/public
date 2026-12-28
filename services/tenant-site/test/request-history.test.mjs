import test from 'node:test';
import assert from 'node:assert/strict';
import { account, bookedRequest } from './_service-requests.mjs';

const totals = s => ['pricing_quote_sessions','leads','form_submissions','consent_records',
  'consumer_service_requests','jobs','lead_meter_events','consumer_service_bookings']
  .map(table=>s.portal.prepare('SELECT count(*) AS n FROM '+table).get().n);
const booked = [1,1,1,1,1,1,1,1];

function recordPayment(db, {
  workspace='test-business', customer='linked', job=db.prepare('SELECT job_id FROM consumer_service_bookings').get().job_id,
  amount=12345, currency='usd', status='succeeded', created='2026-02-03T12:45:00.000Z',
}={}) {
  const id = 'private-payment-' + crypto.randomUUID();
  db.prepare(`INSERT INTO payments(id,workspace_id,customer_id,job_id,amount,currency,status,created_at,
      stripe_payment_intent_id,receipt_url,description,payment_method_type)
    VALUES(?,?,?,?,?,?,?,?,?,'https://example.invalid/private-receipt','private-note','private-method')`)
    .run(id,workspace,customer,job,amount,currency,status,created,'private-reference-' + id);
}

test('appointment windows require explicit increasing instants and preserve payment scope and withdrawal', async t=>{
  const {s,path}=await bookedRequest(t);
  s.env.HIPOWER_PAYMENT_HISTORY_ENABLED='true';
  recordPayment(s.portal);
  const update=s.portal.prepare('UPDATE jobs SET scheduled_start=?,scheduled_end=?');
  const start='2026-11-01T01:30:00-05:00';
  const end='2026-11-01T01:30:00-06:00';
  update.run(start,end);
  const repeatedHour=await s.open(path);
  assert.match(repeatedHour.html,/1:30 AM GMT-5 .*1:30 AM GMT-6/);
  assert.match(repeatedHour.html,/Sun, Nov 1, 2026 · 6:30–7:30 AM GMT(?:\+0)?/);
  s.portal.exec("UPDATE consumer_service_bookings SET time_zone='private-zone'");
  const zone=await s.open(path);
  assert.match(zone.html,/Local appointment time unavailable/);
  assert.match(zone.html,/Appointment in UTC/);
  assert.match(zone.html,/Sun, Nov 1, 2026 · 6:30–7:30 AM GMT(?:\+0)?/);
  assert.doesNotMatch(zone.html,/private-zone|America\/Chicago/);
  assert.ok(zone.form('withdraw'));
  s.portal.exec("UPDATE consumer_service_requests SET created_at='private-date'; UPDATE pricing_quote_sessions SET quote_high=NULL");
  for(const [a,b] of [[start,start],[end,start],['2026-02-30T01:30:00Z',end],
    ['2026-10-31T01:30:00',end],[start,'private-end']]) {
    update.run(a,b);
    const view=await s.open(path);
    assert.equal(view.response.status,200);
    assert.match(view.html,/Appointment time unavailable/);
    assert.match(view.html,/Estimated price unavailable/);
    assert.match(view.html,/Request date unavailable/);
    assert.match(view.html,/123\.45 USD · Succeeded/);
    assert.doesNotMatch(view.html,/Appointment in UTC|private-(?:date|zone|end)|\$0\.00/);
    assert.ok(view.form('withdraw') && !view.form('review'));
  }
  assert.equal((await (await s.open(path)).post('withdraw')).status,303);
  const after=await s.open(path);
  assert.match(after.html,/You withdrew permission/);
  assert.doesNotMatch(after.html,/Recorded payments|123\.45 USD/);
  assert.deepEqual(totals(s),booked);
  assert.equal(s.portal.prepare('SELECT scheduled_end FROM jobs').get().scheduled_end,'private-end');
});

test('payment history is optional, scoped to a linked booking, and read-only', async t=>{
  const {s,path}=await bookedRequest(t);
  const db=s.portal;
  t.mock.method(globalThis,'fetch',()=>assert.fail('unexpected network request'));
  for(const flag of [undefined,true,'1']) {
    s.env.HIPOWER_PAYMENT_HISTORY_ENABLED=flag;
    assert.doesNotMatch((await s.open(path)).html,/Recorded payments/);
    assert.equal((await s.open(path+'?payments=2')).response.status,404);
  }
  s.env.HIPOWER_PAYMENT_HISTORY_ENABLED='true';
  assert.match((await s.open(path)).html,/No payment records are linked/);
  db.exec(`INSERT INTO customers (id,workspace_id,first_name,last_name,created_by)
    VALUES ('other','test-business','Other','Example','tester');
    INSERT INTO workspaces (id,slug,name) VALUES ('different','different','Separate test');
    INSERT INTO jobs(id,workspace_id,opportunity_id,customer_id,job_number,title,scheduled_start,scheduled_end,created_by)
      SELECT 'other-job',workspace_id,opportunity_id,customer_id,'unrelated','Other job',scheduled_start,scheduled_end,created_by FROM jobs`);
  for(const scope of [{workspace:'different'},{customer:'other'},{job:'other-job'},{customer:null},{job:null}]) {
    recordPayment(db,{...scope,amount:870001});
  }
  recordPayment(db);
  recordPayment(db,{amount:100009,status:'refunded',created:'2026-02-05 17:30:00'});
  const before=db.prepare('SELECT total_changes() AS n').get().n;
  const screen=await s.open(path);
  assert.equal(screen.response.status,200);
  assert.match(screen.response.headers.get('cache-control'),/no-store/);
  assert.match(screen.response.headers.get('x-robots-tag'),/noindex/);
  assert.match(screen.html,/1,000\.09 USD · Refunded[\s\S]*Feb 5, 2026[\s\S]*123\.45 USD · Succeeded[\s\S]*Feb 3, 2026/);
  assert.doesNotMatch(screen.html,/8,700\.01|private-(?:receipt|reference|note|payment|method)|<script/i);
  assert.doesNotMatch(screen.html.split(/<body\b[^>]*>/)[1],/stripe|pay now|balance/i);
  assert.equal((screen.html.match(/<form /g)??[]).length,1);
  assert.ok(screen.form('withdraw'));
  assert.doesNotMatch((await s.open('/requests')).html,/Recorded payments|123\.45/);
  const head=await s.run(account+path,{method:'HEAD',headers:{cookie:s.owner}});
  assert.equal(head.status,200);
  assert.equal(await head.text(),'');
  assert.equal((await s.get(account+path,await s.signed('other@example.com'))).status,403);
  assert.equal(db.prepare('SELECT total_changes() AS n').get().n,before);
  assert.deepEqual(totals(s),[1,1,1,1,1,2,1,1]);
  s.env.HIPOWER_PAYMENT_HISTORY_ENABLED='false';
  assert.doesNotMatch((await s.open(path)).html,/Recorded payments|1,000\.09 USD|123\.45 USD/);
  s.env.HIPOWER_PAYMENT_HISTORY_ENABLED='true';
  db.exec(`UPDATE jobs SET status='paid',scheduled_start='2034-04-09T10:00:00Z',scheduled_end='2034-04-09T12:00:00Z'
      WHERE id='other-job';
    UPDATE consumer_service_bookings SET job_id='other-job'`);
  const moved=await s.open(path);
  assert.match(moved.html,/Payment history is unavailable/);
  assert.doesNotMatch(moved.html,/8,700\.01|1,000\.09 USD|123\.45 USD/);
  for (const view of [moved,await s.open('/requests')]) {
    // A nonce, form token or request ID can contain the digits 2034.
    // Check the actual date everywhere and the displayed year in the receipt.
    assert.doesNotMatch(view.html,/\bpaid\b|2034-04-09|Apr(?:il)? 9, 2034|Review time|Book appointment/i);
    assert.doesNotMatch(view.html.replace(/<[^>]+>/g,''),/2034/);
    assert.match(view.html,/Check appointment status/);
  }
  assert.match(moved.html,/Appointment time unavailable/);
  assert.equal((await moved.post('withdraw')).status,303);
  assert.match((await s.open(path)).html,/You withdrew permission/);
  assert.equal(db.prepare('SELECT count(*) AS n FROM jobs').get().n,2);
});

test('a job status alone is distinct from payment evidence on the receipt and in history',async t=>{
  const {s,path}=await bookedRequest(t);
  const db=s.portal;
  db.exec("UPDATE jobs SET status='paid'");
  for (const flag of ['false','true']) {
    s.env.HIPOWER_PAYMENT_HISTORY_ENABLED=flag;
    const {html}=await s.open(path);
    assert.match(html,/Job marked paid/);
    assert.match(html,/This job status does not confirm a payment/);
    assert.equal(html.includes('No payment records are linked'),flag==='true');
    assert.match((await s.open('/requests')).html,/Job marked paid/);
  }
  recordPayment(db,{status:'refunded'});
  const recorded=await s.open(path);
  assert.match(recorded.html,/Original payment[^<]*123\.45 USD · Refunded/);
  assert.match(recorded.html,/Refund amount unavailable/);
  for (const sql of ["UPDATE consumer_data_grants SET job_id='other-job'",
    'UPDATE opportunities SET converted_to_job_id=NULL','UPDATE leads SET converted_to_opportunity_id=NULL']) {
    db.exec('SAVEPOINT broken');
    db.exec(sql);
    const partial=await s.open(path);
    assert.match(partial.html,/Check appointment status/);
    assert.match(partial.html,/Appointment time unavailable/);
    assert.doesNotMatch(partial.html,/Job marked paid|Refunded|confirm a payment|Review time|Book appointment/);
    assert.ok(partial.form('withdraw'));
    db.exec('ROLLBACK TO broken; RELEASE broken');
  }
});

test('recorded payment pages are bounded, chronological, and show unknowns for invalid data',async t=>{
  const {s,path}=await bookedRequest(t);
  s.env.HIPOWER_PAYMENT_HISTORY_ENABLED='true';
  recordPayment(s.portal,{status:'pending',amount:405,created:'2026-01-01 13:45:00'});
  for(let i=2;i<=9;i++) recordPayment(s.portal,{status:i===9?'failed':'processing',amount:100*i,
    created:'2026-01-0'+i+'T00:00:00Z'});
  const first=await s.open(path);
  assert.match(first.html,/9\.00 USD · Failed/);
  assert.match(first.html,/8\.00 USD · Processing/);
  assert.doesNotMatch(first.html,/4\.05 USD/);
  assert.ok(first.html.includes('href="'+path+'?payments=2"'));
  const next=await s.open(path+'?payments=2');
  assert.match(next.html,/4\.05 USD · Pending/);
  assert.match(next.html,/Newer payments/);
  assert.doesNotMatch(next.html,/9\.00 USD|Older payments/);
  for(const suffix of ['?payments=1','?payments=3','?payments=02','?payments=2&payments=3','?job=other','?payments=2&workspace=other']) {
    assert.equal((await s.open(path+suffix)).response.status,404,suffix);
  }
  assert.equal((await s.open('/requests?payments=2')).response.status,404);
  for(const row of [{currency:'other'},{amount:-1},{amount:1.5},{created:'2026-02-30 12:00:00'},
    {created:'2099-01-01T12:00:00Z'},{created:'not a date'}]) {
    s.portal.prepare('UPDATE payments SET amount=?, currency=?, created_at=?')
      .run(row.amount??99901,row.currency??'usd',row.created??'2026-01-01 10:00:00');
    const invalid=await s.open(path);
    assert.match(invalid.html,/Payment details unavailable/);
    assert.doesNotMatch(invalid.html,/999\.01 USD|USD · |not a date/);
  }
});

test('payment history rechecks the grant, operator and booking chain on each read',async t=>{
  const {s,path}=await bookedRequest(t);
  s.env.HIPOWER_PAYMENT_HISTORY_ENABLED='true';
  const db=s.portal;
  recordPayment(db);
  const hidden=async label=>{
    const screen=await s.open(path);
    assert.doesNotMatch(screen.html,/123\.45 USD|private-payment|Succeeded/,label);
  };
  for(const [label,sql] of Object.entries({
    'withdrawn contact':"UPDATE consent_records SET revoked_at=datetime('now')",
    'retired policy':'UPDATE consumer_data_policies SET retired_at=1',
    'restricted provider':'UPDATE consumer_data_businesses SET suspended_at=1',
    'inactive operator':"UPDATE users SET role='admin'",
    'unverified operator':'UPDATE users SET email_verified_at=NULL',
    'unverified customer':'UPDATE consumer_accounts SET email_verified_at=NULL',
    'changed account':"UPDATE consumer_accounts SET first_name='Another'",
    'replaced customer link':"UPDATE consumer_provider_links SET id='replacement'",
    'different grant job':"UPDATE consumer_data_grants SET job_id='other-job'",
    'withdrawn service':"UPDATE workspace_service_revisions SET withdrawn_at=datetime('now')",
    'withdrawn lead':"UPDATE leads SET status='withdrawn'",
    'unlinked opportunity':'UPDATE opportunities SET converted_to_job_id=NULL',
    'unlinked lead':'UPDATE leads SET converted_to_opportunity_id=NULL',
    'expired grant':"UPDATE consumer_data_grants SET granted_at=1, expires_at=3600001, retain_until=7200001",
  })) {
    db.exec('SAVEPOINT scoped');
    db.exec(sql);
    await hidden(label);
    db.exec('ROLLBACK TO scoped; RELEASE scoped');
  }
  for(const [key,replacement] of Object.entries({
    GREENPUT_PROVIDER_OPERATOR:{...s.env.GREENPUT_PROVIDER_OPERATOR,subject:'wrong'},
    HIPOWER_REQUEST_POLICY:{...s.env.HIPOWER_REQUEST_POLICY,version:'wrong'},
    LEADS:{fetch:async()=>new Response(null,{status:503})},
  })) {
    const prior=s.env[key];
    s.env[key]=replacement;
    await hidden(key);
    s.env[key]=prior;
  }
  // Pausing new estimates does not erase records for completed work.
  s.env.HIPOWER_ESTIMATES_ENABLED='false';
  assert.match((await s.open(path)).html,/123\.45 USD/);
  const grant=db.prepare('SELECT id FROM consumer_data_grants').get();
  await s.customer.revoke(grant.id);
  const restricted=await s.open(path);
  assert.match(restricted.html,/Payment history is unavailable/);
  assert.doesNotMatch(restricted.html,/123\.45 USD/);
  assert.equal((await restricted.post('withdraw')).status,303);
  assert.doesNotMatch((await s.open(path)).html,/Recorded payments|123\.45 USD/);
  assert.equal(db.prepare('SELECT count(*) AS n FROM payments').get().n,1);
});

test('an unavailable payment store leaves the appointment and withdrawal available',async t=>{
  const {s,path}=await bookedRequest(t);
  s.env.HIPOWER_PAYMENT_HISTORY_ENABLED='true';
  recordPayment(s.portal);
  const db=s.env.GREENPUT_DB;
  s.env.GREENPUT_DB={...db,prepare(sql){
    if(sql.includes('JOIN payments')) throw new Error('private-storage');
    return db.prepare(sql);
  }};
  const screen=await s.open(path);
  assert.equal(screen.response.status,200);
  assert.match(screen.html,/Appointment in UTC/);
  assert.match(screen.html,/Payment history is unavailable/);
  assert.doesNotMatch(screen.html,/private-storage|123\.45 USD/);
  assert.equal((await screen.post('withdraw')).status,303);
});

test('payment read rechecks withdrawal after the account preflight and before returning any rows',async t=>{
  const {s,path}=await bookedRequest(t);
  s.env.HIPOWER_PAYMENT_HISTORY_ENABLED='true';
  recordPayment(s.portal);
  const binding=s.env.LEADS;
  s.env.LEADS={fetch: async (...args)=>{
    const result=await binding.fetch(...args);
    s.portal.exec("UPDATE consent_records SET revoked_at=datetime('now')");
    return result;
  }};
  const receipt=await s.open(path);
  assert.match(receipt.html,/Payment history is unavailable/);
  assert.doesNotMatch(receipt.html,/123\.45 USD/);
  assert.doesNotMatch((await s.open(path)).html,/Recorded payments/);
});

async function workFixture(t) {
  const {s,path}=await bookedRequest(t);
  // The owner recorded a shorter visit across the repeated hour. The original
  // appointment, quote and credit are intentionally different records.
  s.portal.exec(`
    UPDATE consumer_service_bookings SET time_zone='America/New_York',booked_at='2025-10-30T16:00:00Z';
    UPDATE pricing_quote_sessions SET quote_low=135,quote_high=165,quote_json=json_set(quote_json,'$.low',135,'$.high',165);
    UPDATE jobs SET status='invoiced', scheduled_start='2025-11-02T05:00:00Z',scheduled_end='2025-11-02T07:00:00Z',
      actual_start='2025-11-02T05:30:00Z', actual_end='2025-11-02T06:30:00Z',
      job_number='#4801',invoiced_at='2025-11-02T07:10:00Z',total=13001;
    UPDATE job_line_items SET unit_price=15000,quantity=1,total=15000;
    INSERT INTO job_line_items(id,job_id,description,quantity,unit_price,total)
      SELECT 'credit',id,'private-credit-description',1.5,-1333,-1999 FROM jobs;`);
  return {s,path};
}

test('work review distinguishes actual time, appointment, credit and estimate without assuming acceptance',async t=>{
  const {s,path}=await workFixture(t);
  const history='admin.hipowerinc.com/jobs?view=history';
  s.env.HIPOWER_JOBS_ENABLED='true';
  const operator=async()=> (await s.get(history)).text();
  const before=s.portal.prepare('SELECT total_changes() AS n').get().n;
  for (const flag of [true,undefined,'1','false']) {
    s.env.HIPOWER_WORK_RECEIPT_ENABLED=flag;
    assert.doesNotMatch((await s.open(path)).html,/Recorded work time|130\.01 USD|Invoice number|#4801|Issued Nov/);
    assert.doesNotMatch(await operator(),/Recorded work time/);
  }
  s.env.HIPOWER_WORK_RECEIPT_ENABLED='true';
  const view=await s.open(path);
  assert.equal(view.response.status,200);
  assert.equal(view.response.headers.get('cache-control'),'private, no-store, no-transform');
  const owner=await operator();
  for(const html of [view.html,owner]) {
    assert.match(html,/Recorded work time/);
    assert.match(html,/1:30 AM GMT-4.*1:30 AM GMT-5/s);
    assert.match(html,/Recorded duration.*1 hour|Recorded duration.*60 minutes/s);
    assert.match(html,/120 minutes/);
    assert.match(html,/Customer acceptance is unverified\./);
    assert.doesNotMatch(html,/private-credit-description|private-payment|Sample Client|<script/i);
  }
  assert.match(view.html,/Invoice total · 130\.01 USD/);
  assert.match(view.html,/Invoice number · #4801.*Issued Nov 2, 2025, 7:10 AM UTC/s);
  assert.match(view.html,/4\.99 USD below the estimate/);
  assert.doesNotMatch(view.html,/Recorded payments/);
  assert.doesNotMatch(owner,/130\.01 USD|Invoice details/);
  assert.doesNotMatch((await s.open('/requests')).html,/Recorded work time|130\.01 USD|Invoice number|#4801|Issued Nov/);
  assert.equal(s.portal.prepare('SELECT total_changes() AS n').get().n,before);
  assert.equal((await view.post('withdraw')).status,303);
  assert.doesNotMatch((await s.open(path)).html,/Recorded work time|130\.01 USD|Invoice number|#4801|Issued Nov/);
  assert.match(await operator(),/Recorded work time/);
});

test('a payment with an explicit UTC offset matches the operator record on a credited visit', async t => {
  const { s, path } = await workFixture(t);
  Object.assign(s.env, {
    HIPOWER_JOBS_ENABLED:'true', HIPOWER_INVOICE_REVIEW_ENABLED:'true',
    HIPOWER_WORK_RECEIPT_ENABLED:'true', HIPOWER_PAYMENT_HISTORY_ENABLED:'true',
  });
  recordPayment(s.portal, { amount:13001, status:'succeeded', created:'2025-11-02T02:20:00-05:00' });
  const update = s.portal.prepare('UPDATE payments SET created_at=?');
  const writes = () => s.portal.prepare('SELECT total_changes() AS n').get().n;
  const before = writes();
  const owner = await (await s.get('admin.hipowerinc.com/jobs?view=history')).text();
  assert.match(owner, /130\.01 USD · Succeeded.*Recorded Nov 2, 2025, 7:20 AM UTC/s);
  const receipt = await s.open(path);
  assert.match(receipt.html, /Recorded duration.*60 minutes.*Invoice total · 130\.01 USD.*4\.99 USD below the estimate/s);
  assert.match(receipt.html, /130\.01 USD · Succeeded.*Recorded Nov 2, 2025, 7:20 AM GMT/s);
  assert.doesNotMatch(receipt.html, /Payment details unavailable|private-payment|private-credit-description|Job marked paid/);
  assert.equal(writes(), before);
  for (const same of ['2025-11-02T07:20:00Z', '2025-11-02T12:50:00+05:30', '2025-11-02 07:20:00']) {
    update.run(same);
    assert.match((await s.open(path)).html, /130\.01 USD · Succeeded.*Recorded Nov 2, 2025, 7:20 AM GMT/s);
  }
  for (const invalid of ['2025-11-02T02:20:00', '2025-11-02T02:20:00-05:60', '2025-02-30T02:20:00-05:00', '2099-11-02T02:20:00-05:00']) {
    update.run(invalid);
    const view = await s.open(path);
    assert.match(view.html, /Invoice total · 130\.01 USD.*Payment details unavailable/s);
    assert.doesNotMatch(view.html, /Succeeded/);
    assert.ok(view.form('withdraw'));
  }
});

test('the receipt identifies only its own unambiguous invoice, even for equally priced jobs',async t=>{
  const {s,path}=await workFixture(t);
  s.env.HIPOWER_WORK_RECEIPT_ENABLED='true';
  const db=s.portal;
  db.exec("UPDATE jobs SET status='paid',job_number='4801',invoiced_at='2025-11-02T02:10:00-05:00',paid_at='2025-11-02T09:40:00Z'");
  db.exec("INSERT INTO jobs(id,workspace_id,opportunity_id,customer_id,job_number,title,status,scheduled_start,scheduled_end,created_by,total,invoiced_at) "+
    "SELECT 'other-job',workspace_id,opportunity_id,customer_id,'#4802','Other job','invoiced',scheduled_start,scheduled_end,created_by,total,'2025-11-03 18:00:00' FROM jobs");
  const receipt=(await s.open(path)).html;
  assert.match(receipt,/Invoice number · 4801.*Issued Nov 2, 2025, 7:10 AM UTC/s);
  assert.match(receipt,/This job status does not confirm a payment/);
  assert.doesNotMatch(receipt,/#4801|4802|9:40 AM UTC|Issued Nov 3|other-job|\/invoice\//);
  for (const [target,other] of [
    ['#4801','#4801'],['#4801','4801'],['4801','#4801'],['4801','4801'],
    ['private-number','#4802'],['#123456789','#4802'],['##4801','#4802'],['4801 ','#4802'],
  ]) {
    db.prepare("UPDATE jobs SET job_number=CASE WHEN id='other-job' THEN ? ELSE ? END").run(other,target);
    const view=await s.open(path);
    assert.match(view.html,/Invoice total · 130\.01 USD/);
    assert.doesNotMatch(view.html,/Invoice number|Issued Nov|private-number|#123456789|other-job/);
    assert.ok(view.form('withdraw'));
  }
  db.exec("INSERT INTO customers (id,workspace_id,first_name,last_name,created_by) VALUES ('other','test-business','Other','Example','tester'); "+
    "UPDATE jobs SET job_number='#4801'; UPDATE jobs SET customer_id='other' WHERE id='other-job'");
  const separate=await s.open(path);
  assert.match(separate.html,/Invoice number · #4801.*Issued Nov 2, 2025, 7:10 AM UTC/s);
  assert.doesNotMatch(separate.html,/Issued Nov 3|other-job/);
});

test('invalid work or invoice evidence cannot turn into confirmed work or a price comparison',async t=>{
  const {s,path}=await workFixture(t);
  s.env.HIPOWER_WORK_RECEIPT_ENABLED='true';
  for (const change of [
    "actual_start='invalid'", "actual_start='2025-11-02T07:00:00Z'", "actual_end='2099-01-01T00:00:00Z'",
    "actual_end='2025-11-02 06:30:00'", "actual_start='2025-10-29T12:00:00Z'",
  ]) {
    s.portal.exec('SAVEPOINT time_check; UPDATE jobs SET '+change);
    const view=await s.open(path);
    assert.ok(view.form('withdraw'));
    assert.match(view.html,/Recorded work time unavailable/,change);
    assert.doesNotMatch(view.html,/Recorded duration|below the estimate|130\.01 USD|Invoice number|#4801|Issued Nov/);
    s.portal.exec('ROLLBACK TO time_check; RELEASE time_check');
  }
  for(const statement of [
    'UPDATE jobs SET total=0', 'UPDATE job_line_items SET total=10',
    "UPDATE jobs SET invoiced_at='2025-11-02T06:00:00Z'", 'UPDATE jobs SET invoiced_at=NULL',
    "UPDATE jobs SET invoiced_at='2099-01-01T00:00:00Z'",
  ]) {
    s.portal.exec('SAVEPOINT price_check; '+statement);
    const view=await s.open(path);
    assert.ok(view.form('withdraw'));
    assert.match(view.html,/Recorded duration/);
    assert.match(view.html,/Invoice total unavailable/,statement);
    assert.doesNotMatch(view.html,/below the estimate|130\.01 USD|0\.00 USD|Invoice number|#4801|Issued Nov/);
    s.portal.exec('ROLLBACK TO price_check; RELEASE price_check');
  }
  s.portal.exec("UPDATE jobs SET status='completed',invoiced_at=NULL");
  assert.doesNotMatch((await s.open(path)).html,/130\.01 USD|below the estimate|Invoice number|#4801|Issued Nov/);
  s.portal.exec("UPDATE jobs SET status='cancelled'");
  assert.doesNotMatch((await s.open(path)).html,/Recorded work time|130\.01 USD/);
});

test('a direct finish supports a dated invoice without inventing a start or duration',async t=>{
  const {s,path}=await workFixture(t);
  s.env.HIPOWER_WORK_RECEIPT_ENABLED='true';
  s.env.HIPOWER_JOBS_ENABLED='true';
  s.portal.exec('UPDATE jobs SET actual_start=NULL');
  const receipt=(await s.open(path)).html;
  assert.match(receipt,/Invoice total · 130\.01 USD/);
  assert.match(receipt,/Invoice number · #4801/);
  for (const page of [receipt,await (await s.get('admin.hipowerinc.com/jobs?view=history')).text()]) {
    assert.match(page,/Recorded finish.*2025-11-02 06:30:00 UTC/s);
    assert.match(page,/No start time was recorded/);
    assert.doesNotMatch(page,/Recorded duration/);
  }
  s.portal.exec('UPDATE jobs SET actual_end=NULL');
  const missing=(await s.open(path)).html;
  assert.match(missing,/Recorded work time unavailable/);
  assert.doesNotMatch(missing,/130\.01 USD|Recorded finish/);
});

test('work compares integer cents at both estimate boundaries and requires evidence even for zero',async t=>{
  const {s,path}=await workFixture(t);
  s.env.HIPOWER_WORK_RECEIPT_ENABLED='true';
  for(const [cents,expected] of [
    [13500,'Within the estimate'],[16500,'Within the estimate'],[16501,'0.01 USD above the estimate'],
    [13499,'0.01 USD below the estimate'],[0,'135.00 USD below the estimate'],
  ]) {
    s.portal.prepare('UPDATE jobs SET total=?').run(cents);
    s.portal.prepare("UPDATE job_line_items SET unit_price=?,total=? WHERE id!='credit'").run(cents+1999,cents+1999);
    const {html}=await s.open(path);
    assert.ok(html.includes(expected),expected);
    assert.ok(html.includes('Invoice total · '+(cents/100).toFixed(2)+' USD'));
  }
  s.portal.exec('UPDATE pricing_quote_sessions SET quote_low=170');
  const invalid=await s.open(path);
  assert.match(invalid.html,/Estimated price unavailable/);
  assert.match(invalid.html,/Estimate comparison unavailable/);
  assert.doesNotMatch(invalid.html,/below the estimate|above the estimate|Within the estimate/);
  s.portal.exec('UPDATE pricing_quote_sessions SET quote_low=135; DELETE FROM job_line_items');
  const missing=await s.open(path);
  assert.match(missing.html,/Invoice total unavailable/);
  assert.doesNotMatch(missing.html,/0\.00 USD|below the estimate/);
});

test('a conflicting or unusable quote cannot establish savings against an otherwise valid invoice',async t=>{
  const {s,path}=await workFixture(t);
  s.env.HIPOWER_WORK_RECEIPT_ENABLED='true';
  for(const change of [
    'quote_low=140', "quote_json='private-broken-quote'",
    "quote_json=json_set(quote_json,'$.high','165')", "quote_json=json_remove(quote_json,'$.low')",
  ]) {
    s.portal.exec('SAVEPOINT original_price; UPDATE pricing_quote_sessions SET '+change);
    const view=await s.open(path);
    assert.ok(view.form('withdraw'));
    assert.match(view.html,/Estimated price unavailable/);
    assert.match(view.html,/Invoice total · 130\.01 USD/);
    assert.match(view.html,/Estimate comparison unavailable/);
    assert.doesNotMatch(view.html,/private-broken-quote|below the estimate|above the estimate|Within the estimate|Invoice number|#4801|Issued Nov/);
    s.portal.exec('ROLLBACK TO original_price; RELEASE original_price');
  }
});

test('a missing invoice source preserves scoped work, transaction history and withdrawal',async t=>{
  const {s,path}=await workFixture(t);
  s.env.HIPOWER_WORK_RECEIPT_ENABLED='true';
  s.env.HIPOWER_PAYMENT_HISTORY_ENABLED='true';
  recordPayment(s.portal);
  const db=s.env.GREENPUT_DB;
  s.env.GREENPUT_DB={...db,prepare(sql){
    if(sql.includes('FROM job_line_items')) throw new Error('private-invoice-source');
    return db.prepare(sql);
  }};
  const screen=await s.open(path);
  assert.equal(screen.response.status,200);
  assert.match(screen.html,/Recorded duration/);
  assert.match(screen.html,/Invoice total unavailable/);
  assert.match(screen.html,/123\.45 USD/);
  assert.doesNotMatch(screen.html,/private-invoice-source|130\.01 USD|below the estimate|Invoice number|#4801|Issued Nov/);
  assert.equal((await screen.post('withdraw')).status,303);
});

test('work evidence requires the current linked grant and a consistent receipt on the final read',async t=>{
  const {s,path}=await workFixture(t);
  s.env.HIPOWER_WORK_RECEIPT_ENABLED='true';
  const binding=s.env.LEADS;
  for(const sql of [
    "UPDATE consent_records SET revoked_at=datetime('now')",
    'UPDATE consumer_data_grants SET revoked_at=1',
    "UPDATE workspace_service_revisions SET withdrawn_at='2025-11-03T00:00:00Z'",
    'UPDATE opportunities SET converted_to_job_id=NULL',
    'UPDATE pricing_quote_sessions SET quote_low=120',
    "UPDATE pricing_quote_sessions SET quote_json=json_set(quote_json,'$.low',120)",
    "UPDATE jobs SET status='cancelled'",
    "UPDATE consumer_service_bookings SET time_zone='UTC'",
  ]) {
    s.portal.exec('SAVEPOINT evidence');
    s.env.LEADS={fetch:async(...args)=>{
      const result=await binding.fetch(...args);
      s.portal.exec(sql);
      return result;
    }};
    const view=await s.open(path);
    assert.equal(view.response.status,200);
    assert.ok(view.form('withdraw'));
    assert.match(view.html,/Work record unavailable/,sql);
    assert.doesNotMatch(view.html,/Recorded duration|below the estimate|130\.01 USD|Invoice number|#4801|Issued Nov/);
    s.portal.exec('ROLLBACK TO evidence; RELEASE evidence');
  }
});
