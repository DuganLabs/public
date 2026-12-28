import test from 'node:test';
import assert from 'node:assert/strict';
import { origin, path as servicePath, replaceEstimate, service } from './_estimates.mjs';
import { account, bookedRequest, choose, requestFixture, submit, value } from './_service-requests.mjs';

const totals = s => ['pricing_quote_sessions','leads','form_submissions','consent_records',
  'consumer_service_requests','jobs','lead_meter_events','consumer_service_bookings']
  .map(table=>s.portal.prepare('SELECT count(*) AS n FROM '+table).get().n);
const none = [0,0,0,0,0,0,0,0];
const pending = [1,1,1,1,1,0,0,0];
const booked = [1,1,1,1,1,1,1,1];
const consent = {agree:'yes'};

test('a qualifying estimate leads to a verified account, never to an anonymous write',async t=>{
  const s=await requestFixture(t);
  const {target,token,html}=await s.estimate();
  assert.match(target,/^\/requests\/estimate\/[a-z-]+\/[a-f0-9]{64}$/);
  assert.doesNotMatch(html,/sample@example|test-business|member|dl_owner_session/);
  const declined=await s.post({token,action:'next',previous:'',answer:'no'});
  assert.doesNotMatch(await declined.text(),/Review in your HiPower account/);
  const landing=await s.run('hipowerinc.com/');
  assert.match(await landing.text(), /Coming soon|A new site is on the way/i);
  assert.equal((await s.get('hipowerinc.com'+servicePath)).status,404);
  assert.equal((await s.run('www.hipowerinc.com'+servicePath)).headers.get('location'),'https://hipowerinc.com'+servicePath);
  assert.equal((await s.run('admin.hipowerinc.com'+servicePath)).status,303);
  const mark = await s.run(account+'/favicon.svg');
  assert.equal(mark.status,200);
  assert.equal(mark.headers.get('set-cookie'),null);
  assert.match(mark.headers.get('content-type'),/image\/svg/);
  const login=await s.run(account+target);
  assert.equal(login.status,303);
  assert.equal(login.headers.get('location'),'/login?next='+encodeURIComponent(target));
  for (const next of ['//elsewhere.invalid', '/actions', '/requests?user=other', target + '/edit', '/services']) {
    const rejected = await s.run(account+'/login?next='+encodeURIComponent(next));
    assert.equal(rejected.headers.get('location'),'/login');
  }
  assert.equal((await s.run(account+login.headers.get('location'))).status,200);
  for (const email of ['other@example.com','reader@example.com']) {
    assert.equal((await s.get(account+target,await s.signed(email))).status,403);
  }
  for(const host of ['hipowerinc.com','admin.hipowerinc.com','account.greenput.com','account.boxsized.com']){
    assert.notEqual((await s.get(host+target)).status,200);
  }
  const screen=await s.open(target);
  assert.match(screen.html,/Is the site accessible/);
  assert.match(screen.html,/No marketing or referrals/);
  assert.match(screen.html,/type="checkbox"[^>]+required/);
  assert.doesNotMatch(screen.html,/sample@example|test-business|quoteSessionId|<script/);
  assert.match(screen.response.headers.get('cache-control'),/no-store/);
  assert.equal((await screen.post('request')).status,400);
  assert.equal((await screen.post('request',{...consent,workspace:'elsewhere'})).status,400);
  assert.equal((await screen.post('request',{...consent,stamp:'old'})).status,409);
  assert.equal((await screen.post('request',{...consent,token:'not-csrf'})).status,403);
  assert.equal((await screen.post('request',consent,{origin:'https://hipowerinc.com'})).status,403);
  assert.equal((await screen.post('request',consent,{cookie:s.owner})).status,403);
  assert.equal((await screen.post('request',consent,{'content-type':'application/json'})).status,415);
  s.env.HIPOWER_REQUESTS_ENABLED='false';
  assert.equal((await s.open(target)).response.status,404);
  assert.equal((await s.estimate()).target,undefined);
  assert.deepEqual(totals(s),none);
});

test('review is possible without a grant, but submission needs the exact verified snapshot', async t=>{
  const s=await requestFixture(t,{approved:false});
  const {target}=await s.estimate();
  const screen=await s.open(target);
  assert.equal(screen.response.status,200);
  assert.match(screen.html,/permission|grant/i);
  assert.ok(!screen.form('request'));
  await s.grant();
  const active=await s.open(target);
  s.portal.exec("UPDATE consumer_accounts SET email='changed@example.invalid'");
  assert.equal((await active.post('request',consent)).status,409);
  assert.deepEqual(totals(s),none);
});

test('permission forms carry only a local service reference and never confer authority', async t=>{
  const s=await requestFixture(t,{approved:false});
  const target=(await s.estimate()).target;
  const query='?estimate='+target.slice('/requests/estimate/'.length);
  const page=await s.open('/'+query);
  assert.ok(page.html.includes('href="'+target+'"'));
  const grant=page.form('grant');
  assert.ok(grant.includes('action="/actions'+query+'"'));
  for(const invalid of ['?estimate=//example.org','?estimate=%2F%2Fexample.org',query+'&extra=1',query+'/more']){
    const other=await s.open('/'+invalid);
    assert.ok(!other.html.includes('Return to estimate'));
    assert.ok(other.form('grant').includes('action="/actions"'));
  }
  const body=new URLSearchParams({action:'grant'});
  for(const name of ['workspaceId','policyId','version','token']) body.append(name,value(grant,name));
  for(const field of ['firstName','email']){
    assert.ok(grant.includes('name="fields" value="'+field+'"'));
    body.append('fields',field);
  }
  const result=await s.run(account+'/actions'+query,{method:'POST',headers:{origin:'https://'+account,cookie:page.cookie},body});
  assert.equal(result.status,303);
  assert.equal(result.headers.get('location'),'/'+query);
  assert.deepEqual(totals(s),none);
  const consentPage=await s.open(target);
  assert.equal((await consentPage.post('request',consent)).status,303);
  assert.deepEqual(totals(s),pending);
  const row=s.portal.prepare('SELECT r.grant_id,g.id FROM consumer_service_requests r JOIN consumer_data_grants g ON g.id=r.grant_id').get();
  assert.equal(row.grant_id,row.id);
});

test('atomic submission persists the exact quote, limited grant and consent once even on retry',async t=>{
  const s=await requestFixture(t);
  const screen=await s.open((await s.estimate()).target);
  const replies=await Promise.all([screen.post('request',consent),screen.post('request',consent)]);
  assert.deepEqual(replies.map(r=>r.status),[303,303]);
  const path=replies[0].headers.get('location');
  assert.equal(path,replies[1].headers.get('location'));
  const quote=s.portal.prepare('SELECT * FROM pricing_quote_sessions').get();
  assert.equal(quote.fsm_version_id,'version');
  assert.equal(quote.rate_card_version_id,'rate');
  assert.deepEqual([quote.quote_low,quote.quote_high],[142.5,157.5]);
  assert.deepEqual(JSON.parse(quote.answers),{qualification_0:'yes',qualification_1:'no',first_name:'Sample',email:'sample@example.invalid'});
  assert.equal(s.portal.prepare('SELECT count(*) AS n FROM pricing_quote_events').get().n,3);
  const allowed=s.portal.prepare('SELECT * FROM consent_records').get();
  assert.equal(allowed.lead_id,quote.lead_id);
  assert.equal(allowed.allow_network_reroute,0);
  assert.equal(allowed.purpose,'quote-and-schedule');
  assert.equal(allowed.consumer_phone,'');
  assert.deepEqual(JSON.parse(allowed.fields),['name','email','job_details']);
  assert.ok(screen.html.includes(allowed.consent_text));
  const accountPage=(await s.open('/requests')).html;
  assert.ok(accountPage.includes(path));
  for (const privateValue of [quote.id,allowed.id,allowed.consumer_email,quote.lead_id]) {
    assert.ok(!accountPage.includes(privateValue) && !path.includes(privateValue));
  }
  assert.deepEqual(totals(s),pending);
  assert.equal((await s.open(path+'?page=1')).response.status,200);
  assert.equal((await s.open(path+'?page=900')).response.status,404);
});

test('operator replacement during terms review denies the audited read before intake', async t => {
  const s = await requestFixture(t);
  const screen = await s.open((await s.estimate()).target);
  const terms = s.env.LEADS;
  s.env.LEADS = { async fetch(...args) {
    const response = await terms.fetch(...args);
    s.portal.exec("UPDATE users SET email_verified_at='now' WHERE id='tester'");
    return response;
  } };
  assert.equal((await screen.post('request', consent)).status, 403);
  assert.deepEqual(totals(s), none);
  assert.equal(s.portal.prepare("SELECT count(*) AS n FROM consumer_data_events WHERE action='deny'").get().n, 1);
});

test('failure writing consent rolls back the whole request but keeps its grant access audit',async t=>{
  const s=await requestFixture(t);
  const screen=await s.open((await s.estimate()).target);
  s.portal.exec("CREATE TRIGGER no_consent BEFORE INSERT ON consent_records BEGIN SELECT RAISE(ABORT,'offline'); END");
  assert.equal((await screen.post('request',consent)).status,503);
  assert.deepEqual(totals(s),none);
  assert.equal(s.portal.prepare('SELECT count(*) AS n FROM pricing_quote_events').get().n,0);
  assert.equal(s.portal.prepare("SELECT count(*) AS n FROM consumer_data_events WHERE action='read'").get().n,1);
});

test('schedule fit is rechecked after issue and within the quote transaction', async t => {
  const s = await requestFixture(t);
  const { target } = await s.estimate();
  const review = await s.open(target);
  s.portal.exec("UPDATE workspace_availability SET closes_at='10:30'");
  assert.equal((await review.post('request', consent)).status, 409);
  assert.equal((await s.open(target)).response.status, 409);
  assert.deepEqual(totals(s), none);
  s.portal.exec(`UPDATE workspace_availability SET closes_at='11:00';
    CREATE TEMP TRIGGER schedule_changed BEFORE INSERT ON pricing_quote_sessions
    BEGIN UPDATE workspaces SET travel_buffer_minutes=31; END`);
  const fresh = await s.open(target);
  assert.equal(fresh.response.status, 200);
  assert.equal((await fresh.post('request', consent)).status, 503);
  assert.deepEqual(totals(s), none);
  assert.equal(s.portal.prepare('SELECT count(*) AS n FROM pricing_quote_events').get().n, 0);
});

test('reduced crew capacity removes a conflicting time and reopens the same request', async t => {
  const s = await requestFixture(t);
  s.portal.exec('UPDATE workspaces SET concurrent_jobs=2');
  const first = await submit(s);
  const appointment = await choose(s, first, 1);
  assert.equal((await appointment.book()).status, 303);
  const grant = s.portal.prepare('SELECT id FROM consumer_data_grants WHERE revoked_at IS NULL').get();
  await s.customer.revoke(grant.id);
  await s.grant();
  const path = await submit(s);
  const second = await s.open(path);
  const confirmation = await second.post('review', { start: appointment.start });
  assert.equal(confirmation.status, 200);
  const html = await confirmation.text();
  s.portal.exec('UPDATE workspaces SET concurrent_jobs=1');
  const declined = await s.run(account + path, {method:'POST',headers:{origin:'https://'+account,cookie:second.cookie},
    body:new URLSearchParams({token:value(html,'token'),stamp:value(html,'stamp'),action:'book',start:appointment.start})});
  assert.equal(declined.status, 409);
  const retry = await declined.text();
  assert.ok(retry.includes('href="' + path + '"'));
  assert.ok(!retry.includes(first));
  assert.match(retry, /Reopen this request/);
  const reopened = await s.open(path);
  assert.ok(reopened.form('review'));
  assert.ok(!reopened.html.includes(appointment.start));
  assert.equal((await reopened.post('withdraw')).status, 303);
  assert.match((await s.open(path)).html, /Contact withdrawn/);
  assert.match((await s.open(first)).html, /Scheduled/);
  assert.deepEqual(totals(s), [2,2,2,2,2,1,1,1]);
});

test('reviewing a later appointment returns to its current page without retaining an old selection', async t => {
  const s = await requestFixture(t);
  const path = await submit(s);
  for (const page of [1, 2, 0]) {
    const target = page ? path + '?page=' + page : path;
    const list = await s.open(target);
    assert.equal(list.response.status, 200);
    const start = value(list.html,'start');
    assert.ok(start);
    const review = await list.post('review', { start });
    assert.equal(review.status, 200);
    const html = await review.text();
    assert.match(html, /Choose another time/);
    assert.ok(html.includes('href="' + target + '"'), 'Return to page ' + (page+1));
    const latest = await s.open(target);
    assert.doesNotMatch(latest.form('review'), / checked/);
    assert.deepEqual(totals(s), pending);
  }
});

test('a superseded quote restarts only at a verified replacement for the same service', async t => {
  const s = await requestFixture(t);
  const original = await submit(s);
  const stale = await s.open(original);
  const { book, start } = await choose(s, original);
  const destination = origin + servicePath;
  const changes = () => s.portal.prepare('SELECT total_changes() AS n').get().n;
  replaceEstimate(s.portal);
  // A new merchant publication alone cannot redirect an old customer.
  const held = await s.open(original);
  assert.match(held.html, /Scheduling unavailable/);
  assert.ok(!held.html.includes(destination));
  assert.ok(held.form('withdraw'));
  s.env.HIPOWER_SERVICE_RELEASES.publications = { 'other-service': 'next-publication' };
  const unrelated = await s.open(original);
  assert.match(unrelated.html, /Scheduling unavailable/);
  assert.doesNotMatch(unrelated.html, /Start a new estimate|other-service/);

  s.env.HIPOWER_SERVICE_RELEASES.publications = { [service]: 'next-publication' };
  const before = changes();
  for (const refused of [await stale.post('review', { start }), await book()]) {
    assert.equal(refused.status, 409);
    assert.ok((await refused.text()).includes('href="' + original + '"'));
  }
  for (const url of [original, original + '?page=1']) {
    const prior = await s.open(url);
    assert.equal(prior.response.status, 200);
    assert.equal(prior.response.headers.get('referrer-policy'), 'same-origin');
    assert.match(prior.html, /This offer has changed/);
    assert.match(prior.html, /Sample service/);
    assert.match(prior.html, /\$142\.50 to \$157\.50/);
    assert.match(prior.html, /Start a new estimate/);
    assert.ok(prior.html.includes('href="' + destination + '"'));
    assert.doesNotMatch(prior.html, /Check availability again|Replacement offer|\$285|next-fsm|next-publication|next-rate/);
    assert.ok(prior.form('withdraw') && !prior.form('book') && !prior.form('review'));
  }
  assert.equal(changes(), before);
  assert.deepEqual(totals(s), pending);

  // Restating the quote and accepting the new disclosure is explicit.
  const latest = await submit(s);
  assert.notEqual(latest, original);
  assert.match((await s.open(latest)).html, /\$285\.00 to \$315\.00/);
  assert.equal((await (await choose(s, latest)).book()).status, 303);
  assert.equal((await (await s.open(original)).post('withdraw')).status, 303);
  const old = await s.open(original);
  assert.match(old.html, /Contact withdrawn/);
  assert.doesNotMatch(old.html, /Start a new estimate|Book appointment/);
  assert.match((await s.open(latest)).html, /Scheduled/);
  assert.deepEqual(totals(s), [2,2,2,2,2,1,1,1]);
  assert.equal(s.portal.prepare(`SELECT j.total FROM jobs j
    JOIN consumer_service_bookings b ON b.job_id=j.id
    JOIN consumer_service_requests r ON r.id=b.request_id
    JOIN consent_records c ON c.id=r.consent_id
    WHERE r.revision_id='next-fsm' AND c.revoked_at IS NULL`).get().total, 30000);
});

test('a shorter booking horizon preserves access to a request behind a stale times page', async t => {
  const s = await requestFixture(t);
  const path = await submit(s);
  assert.equal((await s.open(path + '?page=1')).response.status, 200);
  s.portal.exec(`UPDATE workspaces SET booking_lead_hours=0,booking_horizon_days=1;
    UPDATE workspace_availability SET closes_at='11:00'`);
  const missing = await s.open(path + '?page=1');
  assert.equal(missing.response.status, 404);
  assert.ok(missing.html.includes('href="' + path + '"'));
  assert.match(missing.html, /Check availability again/);
  assert.ok(!missing.form('review'));
  assert.equal((await missing.post('withdraw')).status, 303);
  assert.deepEqual(totals(s), pending);
});

for (const state of ['booked', 'withdrawn']) test('a saved times page returns to its own ' + state + ' receipt', async t => {
  const s = await requestFixture(t);
  const path = await submit(s);
  const target = path + '?page=1';
  const stale = await s.open(target);
  const start = value(stale.html, 'start');
  assert.ok(start && stale.form('review'));
  if (state === 'booked') {
    const other = await choose(s, path);
    assert.notEqual(other.start, start);
    assert.equal((await other.book()).status, 303);
  } else {
    assert.equal((await (await s.open(path)).post('withdraw')).status, 303);
  }
  const changes = () => s.portal.prepare('SELECT total_changes() AS n').get().n;
  const before = changes();
  for (const method of ['GET', 'HEAD']) {
    const result = await s.run(account + target, { method, headers: { cookie:s.owner } });
    assert.equal(result.status, 303);
    assert.equal(result.headers.get('location'), path);
    assert.match(result.headers.get('cache-control'), /private, no-store/);
    assert.match(result.headers.get('x-robots-tag'), /noindex/);
    assert.equal(result.body, null);
  }
  const conflict = await stale.post('review', { start });
  assert.equal(conflict.status, 409);
  const html = await conflict.text();
  assert.match(html, /Reopen this request/);
  assert.match(html, state === 'booked' ? /appointment record/ : /Online booking is closed/);
  assert.ok(html.includes('href="' + path + '"'));
  assert.doesNotMatch(html, /Check the latest estimate|Book appointment|name="start"/);
  const current = await s.open(path);
  assert.equal(current.response.status, 200);
  assert.match(current.html, state === 'booked' ? /Scheduled/ : /Contact withdrawn/);
  assert.ok(!current.form('review') && !current.form('book'));
  assert.equal(changes(), before);
  assert.deepEqual(totals(s), state === 'booked' ? booked : pending);
});

test('linked appointment has a separate confirmation, one job and one receiver fee under concurrent requests',async t=>{
  const s=await requestFixture(t);
  const path=await submit(s);
  const a=await choose(s,path);
  const b=await choose(s,path,1);
  assert.notEqual(a.start,b.start);
  assert.equal((await a.book({start:b.start})).status,409);
  assert.deepEqual(totals(s),pending);
  const replies=await Promise.all([a.book(),b.book()]);
  assert.ok(replies.some(r=>r.status===303));
  assert.deepEqual(totals(s),booked);
  assert.equal((await a.book()).status,303);
  assert.deepEqual(totals(s),booked);
  assert.equal(s.portal.prepare('SELECT count(*) AS n FROM customers').get().n,1);
  assert.equal(s.portal.prepare('SELECT customer_id FROM jobs').get().customer_id,'linked');
  const job=s.portal.prepare('SELECT id,title,total FROM jobs').get();
  const lines=s.portal.prepare('SELECT job_id,description,quantity,unit_price,total FROM job_line_items').all();
  assert.equal(lines.length,1);
  assert.deepEqual({...lines[0]},{job_id:job.id,description:job.title,quantity:1,unit_price:job.total,total:job.total});
  const fee=s.portal.prepare('SELECT * FROM lead_meter_events').get();
  assert.equal(fee.workspace_id,'test-business');
  assert.equal(fee.price_usd,5);
  assert.equal(fee.status,'pending');
  assert.equal(fee.job_id,job.id);
  assert.equal(fee.lead_id,s.portal.prepare('SELECT lead_id FROM pricing_quote_sessions').get().lead_id);
  assert.equal(fee.stripe_payment_intent_id,null);
  assert.equal(s.portal.prepare('SELECT count(*) AS n FROM payments').get().n,0);
  assert.match((await s.open(path)).html,/Scheduled/);
  assert.ok((await s.open('/requests')).html.includes(path));
  const status=await s.open(path);
  assert.equal((await status.post('withdraw')).status,303);
  assert.deepEqual(totals(s),booked);
  assert.match((await s.open(path)).html,/withdrew permission/);
});

test('an unknown request date preserves history, estimate replay, eligible booking and other receipts', async t=>{
  const s=await requestFixture(t);
  const path=await submit(s);
  const {target}=await s.estimate();
  const update=s.portal.prepare('UPDATE consumer_service_requests SET created_at=?');
  for(const date of ['private-date','2025-02-29T12:00:00Z','2099-12-01 00:00:00']) {
    update.run(date);
    for(const route of [path,'/requests',target]) {
      const view=await s.open(route);
      assert.equal(view.response.status,200);
      assert.match(view.html,/Request date unavailable/);
      assert.doesNotMatch(view.html,/private-date|Mar 1, 2025|Dec 1, 2099/);
      if(route===path) assert.ok(view.form('review') && view.form('withdraw'));
      else assert.ok(view.html.includes(path));
    }
  }
  const {book}=await choose(s,path);
  assert.equal((await book()).status,303);
  const grant=s.portal.prepare('SELECT id FROM consumer_data_grants WHERE revoked_at IS NULL').get();
  await s.customer.revoke(grant.id);
  await s.grant();
  const other=await submit(s);
  s.portal.prepare('UPDATE consumer_service_requests SET created_at=? WHERE id=?').run('2024-02-29 15:00:00',other.split('/').at(-1));
  const history=await s.open('/requests');
  assert.match(history.html,/Scheduled · Appointment in America\/Chicago · [^<]+ · 90 minutes · Request date unavailable/);
  assert.match(history.html,/Quote requested · Requested Feb 29, 2024/);
  assert.ok(history.html.includes(path) && history.html.includes(other));
  assert.equal((await (await s.open(path)).post('withdraw')).status,303);
  const healthy=await s.open(other);
  assert.ok(healthy.form('withdraw') && healthy.form('review'));
});

test('incomplete price evidence cannot show a made-up estimate or book a saved choice', async t=>{
  const s=await requestFixture(t);
  const path=await submit(s);
  const {book}=await choose(s,path);
  const update=s.portal.prepare('UPDATE pricing_quote_sessions SET quote_low=?,quote_high=?');
  update.run(0.30000000000000004,1);
  s.portal.exec("UPDATE pricing_quote_sessions SET quote_json=json_set(quote_json,'$.low',0.30000000000000004,'$.high',1)");
  const changed=await s.open(path);
  assert.match(changed.html,/\$0\.30 to \$1\.00/);
  assert.ok(!changed.form('review'));
  for(const [low,high] of [[null,null],[null,157.5],[142.5,null],[0,157.5],[-1,5],[154,130],
    ['private-price',55],[0.001,1],[1,1e22]]) {
    update.run(low,high);
    const view=await s.open(path);
    assert.equal(view.response.status,200);
    assert.match(view.html,/Estimated price unavailable/);
    assert.match(view.html,/Scheduling unavailable/);
    assert.doesNotMatch(view.html,/\$0\.00|private-price|NaN/);
    assert.ok(view.form('withdraw') && !view.form('review'));
  }
  assert.equal((await book()).status,409);
  assert.deepEqual(totals(s),pending);
  assert.equal((await (await s.open(path)).post('withdraw')).status,303);
  assert.deepEqual(totals(s),pending);
});

test('an evening booking keeps its local day across confirmation, history and the operator schedule', async t => {
  const s = await requestFixture(t);
  s.env.HIPOWER_JOBS_ENABLED = 'true';
  s.portal.exec("UPDATE workspace_availability SET opens_at='20:00',closes_at='22:00'");
  const path = await submit(s);
  const list = await s.open(path);
  const {start, book} = await choose(s, path);
  const confirmation = await (await list.post('review', {start})).text();
  assert.equal((await book()).status, 303);
  const job = s.portal.prepare('SELECT scheduled_start,scheduled_end FROM jobs').get();
  assert.equal(job.scheduled_start, start);
  assert.equal(Date.parse(job.scheduled_end) - Date.parse(start), 90 * 60000);
  const day = (stamp, timeZone) => new Date(stamp).toLocaleDateString('en-US',
    {timeZone, weekday:'short', month:'short', day:'numeric', year:'numeric'});
  const zone = 'America/Chicago';
  const bookedDay = day(start, zone);
  const utcDay = day(start, 'UTC');
  assert.notEqual(bookedDay, utcDay);
  const {target} = await s.estimate();
  const schedule = async () => (await s.get('admin.hipowerinc.com/jobs')).text();
  const before = s.portal.prepare('SELECT total_changes() AS n').get().n;
  const receipt = await s.open(path);
  const history = await s.open('/requests');
  const operator = await schedule();
  const firstLabel = list.html.match(/<label class="choice-detail"[^>]*>(.*?)<\/label>/)?.[1];
  assert.equal(firstLabel?.replace(/<[^>]+>/g, ''), bookedDay + ' · 8:00–9:30 PM ' +
    new Intl.DateTimeFormat('en-US', {timeZone:zone, timeZoneName:'shortOffset'}).formatToParts(new Date(start))
      .find(part => part.type === 'timeZoneName').value);
  for (const html of [confirmation, receipt.html, history.html, (await s.open(target)).html, operator]) {
    assert.ok(html.includes(bookedDay + ' · 8:00–9:30 PM GMT-'));
    assert.match(html, /America\/Chicago/);
    assert.match(html, /90 minutes/);
  }
  assert.match(history.html, /Scheduled · Appointment in America\/Chicago · [^<]+ · 90 minutes · Requested /);
  assert.equal(history.html.split(bookedDay).length, 2);
  assert.equal(history.html.match(/GMT-[56]/g)?.length, 1);
  assert.ok(operator.includes('<b>' + bookedDay + ' · 8:00–9:30 PM GMT-'));
  assert.ok(receipt.html.includes(utcDay));
  assert.ok(operator.includes(start.slice(0,10) + ' ' + start.slice(11,16) + ' – ' + job.scheduled_end.slice(11,16) + ' UTC'));
  assert.doesNotMatch(operator, /Sample Client|Sample service|sample@example|test-business/);
  assert.equal(s.portal.prepare('SELECT total_changes() AS n').get().n, before);
  // Current business settings cannot rewrite the zone saved at confirmation.
  s.portal.exec("UPDATE workspaces SET timezone='Asia/Tokyo'");
  for (const html of [(await s.open(path)).html, (await s.open('/requests')).html, await schedule()]) {
    assert.match(html, /America\/Chicago/);
    assert.doesNotMatch(html, /Tokyo/);
  }
  // An operator can still read their job, but orphaned booking metadata
  // must never contribute a local date or a zone.
  for (const sql of ["UPDATE consumer_data_grants SET job_id='unrelated'",
    'UPDATE opportunities SET converted_to_job_id=NULL', 'UPDATE leads SET converted_to_opportunity_id=NULL',
    "UPDATE consumer_data_grants SET link_id='unrelated'"]) {
    s.portal.exec('SAVEPOINT mismatch');
    s.portal.exec(sql);
    const jobs = await schedule();
    assert.match(jobs, /Job #1001 · Scheduled/);
    assert.ok(jobs.includes(start.slice(0,10)));
    assert.doesNotMatch(jobs, /Chicago|Tokyo|8:00 PM/);
    s.portal.exec('ROLLBACK TO mismatch; RELEASE mismatch');
  }
  assert.deepEqual(totals(s), booked);
});

test('receipt and operator use the current job instants across midnight and clock changes', async t => {
  const {s,path} = await bookedRequest(t);
  s.env.HIPOWER_JOBS_ENABLED = 'true';
  const views = async () => [(await s.open(path)).html, (await s.open('/requests')).html,
    await (await s.get('admin.hipowerinc.com/jobs')).text()];
  const update = s.portal.prepare('UPDATE jobs SET scheduled_start=?,scheduled_end=?');
  for (const [start,end,label,duration] of [
    ['2026-11-01T01:30:00-05:00','2026-11-01T01:30:00-06:00',
      'Sun, Nov 1, 2026, 1:30 AM GMT-5 – Sun, Nov 1, 2026, 1:30 AM GMT-6','60 minutes'],
    ['2026-03-08T07:30:00Z','2026-03-08T08:30:00Z',
      'Sun, Mar 8, 2026, 1:30 AM GMT-6 – Sun, Mar 8, 2026, 3:30 AM GMT-5','60 minutes'],
    ['2026-12-31T23:45:00-06:00','2027-01-01T00:30:00-06:00',
      'Thu, Dec 31, 2026, 11:45 PM GMT-6 – Fri, Jan 1, 2027, 12:30 AM GMT-6','45 minutes'],
    ['2026-12-28T17:30:00Z','2026-12-28T18:30:00Z','Mon, Dec 28, 2026 · 11:30 AM–12:30 PM GMT-6','60 minutes'],
    ['2026-12-29T03:00:05.250Z','2026-12-29T03:00:05.750Z',
      'Mon, Dec 28, 2026 · 9:00:05.250–9:00:05.750 PM GMT-6','0.5 seconds'],
    ['2026-12-29T03:00:05Z','2026-12-29T03:00:35Z','Mon, Dec 28, 2026 · 9:00:05–9:00:35 PM GMT-6','30 seconds'],
  ]) {
    update.run(start,end);
    for (const html of await views()) {
      assert.ok(html.includes(label), label);
      assert.ok(html.includes(duration));
      assert.doesNotMatch(html, /90 minutes/);
    }
  }
  s.portal.exec("UPDATE consumer_service_bookings SET time_zone='private-zone'");
  for (const html of await views()) {
    assert.match(html, /UTC/);
    assert.match(html, /30 seconds/);
    assert.doesNotMatch(html, /private-zone|America\/Chicago/);
  }
  update.run('invalid-time', '2027-01-01T00:30:00-06:00');
  for (const html of await views()) {
    assert.match(html, /Appointment time (unknown|unavailable)/);
    assert.doesNotMatch(html, /invalid-time|private-zone|30 seconds/);
  }
});

test('a disabled contractor cannot book a reviewed time or prevent contact withdrawal', async t => {
  const s = await requestFixture(t);
  const path = await submit(s);
  const {book} = await choose(s,path);
  s.db.exec('UPDATE contractors SET active=0 WHERE id=1');
  assert.equal((await book()).status,409);
  const held = await s.open(path);
  assert.ok(!held.form('review'));
  assert.equal((await held.post('withdraw')).status,303);
  assert.deepEqual(totals(s),pending);
});

test('a paused domain prevents a new request and booking while withdrawal stays available', async t => {
  const s = await requestFixture(t);
  const {target} = await s.estimate();
  const first = await s.open(target);
  const suspend = "UPDATE tenant_hostnames SET ssl_status='pending' WHERE hostname='hipowerinc.com'";
  s.db.exec('SAVEPOINT domain');
  s.db.exec(suspend);
  assert.equal((await first.post('request',consent)).status,409);
  assert.deepEqual(totals(s),none);
  s.db.exec('ROLLBACK TO domain; RELEASE domain');
  const path = await submit(s);
  const {book} = await choose(s,path);
  s.db.exec(suspend);
  assert.equal((await book()).status,409);
  const screen = await s.open(path);
  assert.match(screen.html,/Scheduling unavailable/);
  assert.equal((await screen.post('withdraw')).status,303);
  assert.ok(s.portal.prepare('SELECT revoked_at FROM consent_records').get().revoked_at);
  assert.deepEqual(totals(s),pending);
});

test('a lost service or unavailable terms binding cannot prevent a scoped withdrawal',async t=>{
  const s=await requestFixture(t);
  const path=await submit(s);
  const {book}=await choose(s,path);
  s.env.HIPOWER_ESTIMATES_ENABLED='false';
  delete s.env.LEADS;
  const screen=await s.open(path);
  assert.match(screen.html,/Scheduling unavailable/);
  assert.equal((await screen.post('withdraw')).status,303);
  assert.ok(s.portal.prepare('SELECT revoked_at FROM consent_records').get().revoked_at);
  assert.equal((await book()).status,409);
  assert.deepEqual(totals(s),pending);
});

for(const [label,sql] of Object.entries({
  revocation:'UPDATE consumer_data_grants SET revoked_at=granted_at',
  suspension:'UPDATE consumer_data_businesses SET suspended_at=1',
  withdrawal:"UPDATE workspace_service_revisions SET withdrawn_at=datetime('now')",
  operator:"UPDATE users SET role='admin'",
  'invalid operator verification':"UPDATE users SET email_verified_at='now'",
  'future operator verification':"UPDATE users SET email_verified_at='2099-01-01T00:00:00Z'",
  consent:"UPDATE consent_records SET revoked_at=datetime('now')",
  disclosure:"UPDATE consent_records SET consumer_email='other@example.invalid'",
  terms:"UPDATE consumer_data_policies SET retired_at=1",
  'policy fields':`UPDATE consumer_data_policies SET fields_json='["firstName"]'`,
  availability:"UPDATE workspace_availability SET is_open=0",
  billing:"UPDATE workspaces SET billing_status='past_due'",
})) test('booking rechecks '+label+' after choosing a time',async t=>{
  const s=await requestFixture(t);
  const path=await submit(s);
  const {book}=await choose(s,path);
  s.portal.exec(sql);
  assert.equal((await book()).status,409);
  assert.deepEqual(totals(s),pending);
});

for (const [failure,trigger] of Object.entries({
  'a revocation':"BEFORE INSERT ON jobs BEGIN UPDATE consent_records SET revoked_at=datetime('now'); END",
  'a missing service line':'BEFORE INSERT ON job_line_items BEGIN SELECT RAISE(IGNORE); END',
  'new operator verification':"BEFORE INSERT ON jobs BEGIN UPDATE users SET email_verified_at='now'; END",
})) test(failure+' at booking commit rolls back capacity, customer changes, and the meter',async t=>{
  const s=await requestFixture(t);
  const path=await submit(s);
  const {book}=await choose(s,path);
  s.portal.exec('CREATE TRIGGER closing '+trigger);
  assert.notEqual((await book()).status,303);
  assert.deepEqual(totals(s),pending);
  for(const table of ['job_slots','opportunities','job_line_items']) assert.equal(s.portal.prepare('SELECT count(*) AS n FROM '+table).get().n,0);
  assert.equal(s.portal.prepare('SELECT status FROM leads').get().status,'qualified');
});
test('revisiting a withdrawn estimate shows its receipt without offering a duplicate request',async t=>{
  const s=await requestFixture(t);
  const target=(await s.estimate()).target;
  const path=await submit(s);
  const receipt=await s.open(path);
  assert.equal((await receipt.post('withdraw')).status,303);
  const prior=await s.open(target);
  assert.match(prior.html,/View existing request/);
  assert.match(prior.html,/Contact withdrawn/);
  assert.ok(!prior.form('request'));
  assert.ok(prior.html.includes(path));
  assert.deepEqual(totals(s),pending);
});

test('changing the linked CRM customer cannot transfer a service request or consent',async t=>{
  const s=await requestFixture(t);
  const path=await submit(s);
  const {book}=await choose(s,path);
  s.portal.exec(`INSERT INTO customers (id,workspace_id,first_name,last_name,created_by)
    VALUES ('changed','test-business','Different','Client','tester');
    UPDATE consumer_provider_links SET customer_id='changed'`);
  assert.equal((await s.open(path)).response.status,404);
  assert.equal((await book()).status,404);
  assert.equal((await s.open('/requests')).html.includes(path),false);
  assert.deepEqual(totals(s),pending);
});

for(const [change, sql] of Object.entries({
  'date closure': `INSERT INTO workspace_availability_exceptions(id,workspace_id,date,is_open)
      VALUES ('closure','test-business',substr(new.scheduled_start,1,10),0)`,
  'buffer change': 'UPDATE workspaces SET travel_buffer_minutes=120',
  'staff change': 'UPDATE workspaces SET concurrent_jobs=2',
  'hours change': "UPDATE workspace_availability SET opens_at='11:00'",
  'loss of price evidence': 'UPDATE pricing_quote_sessions SET quote_low=NULL',
  'quote snapshot change': "UPDATE pricing_quote_sessions SET quote_json=json_set(quote_json,'$.low',120)",
})) test('a concurrent '+change+' cannot book or meter a stale slot',async t=>{
  const s=await requestFixture(t);
  const path=await submit(s);
  const {book}=await choose(s,path);
  s.portal.exec('CREATE TRIGGER changed BEFORE INSERT ON jobs BEGIN '+sql+'; END');
  assert.notEqual((await book()).status,303);
  assert.deepEqual(totals(s),pending);
  assert.equal(s.portal.prepare('SELECT count(*) AS n FROM job_slots').get().n,0);
});

test('a verified linked account is required before review and again at submission', async t => {
  const s = await requestFixture(t);
  const {target} = await s.estimate();
  const before = await s.open(target);
  assert.ok(before.form('request'));
  for (const date of [null, 'now', '2025-02-30T12:00:00Z', '2099-01-01T00:00:00Z']) {
    s.portal.prepare("UPDATE consumer_accounts SET email_verified_at=? WHERE id='member'").run(date);
    const review = await s.open(target);
    assert.equal(review.response.status, 403, String(date));
    assert.ok(!review.form('request'));
    assert.equal((await before.post('request',consent)).status, 403, String(date));
    assert.deepEqual(totals(s), none);
  }
});

test('revoking the exact grant after estimate review blocks submission and replay', async t => {
  const s = await requestFixture(t);
  const {target} = await s.estimate();
  const before = await s.open(target);
  const prior = s.portal.prepare('SELECT id FROM consumer_data_grants').get().id;
  await s.customer.revoke(prior);
  assert.equal((await before.post('request',consent)).status,409);
  assert.ok(!(await s.open(target)).form('request'));
  await s.grant();
  assert.equal((await before.post('request',consent)).status,409);
  assert.deepEqual(totals(s), none);
  const next = await s.open(target);
  assert.equal((await next.post('request',consent)).status,303);
  assert.notEqual(s.portal.prepare('SELECT grant_id FROM consumer_service_requests').get().grant_id,prior);
  assert.deepEqual(totals(s), pending);
});

test('the same display reference moves from the merchant request list to the exact appointment and its history', async t => {
  const s = await requestFixture(t);
  const jobs = 'admin.hipowerinc.com/jobs';
  const requests = jobs + '?view=requests';
  const history = jobs + '?view=history';
  const reference = /Request reference · [0-9A-F]{4}(?:-[0-9A-F]{4}){2}/;
  const read = async (x, route = jobs) => {
    const response = await x.get(route);
    assert.equal(response.status, 200);
    return response.text();
  };
  s.env.HIPOWER_JOBS_ENABLED = 'true';
  const path = await submit(s);
  const label = (await s.open(path)).html.match(reference)?.[0];
  assert.ok(label);
  const db = s.portal;
  const receipts = db.prepare(`SELECT r.id,r.grant_id,r.consent_id,r.session_id,s.lead_id FROM consumer_service_requests r
    JOIN pricing_quote_sessions s ON s.id=r.session_id`).get();
  const writes = () => db.prepare('SELECT total_changes() AS n').get().n;
  const before = writes();
  assert.match(await read(s), /href="\/jobs\?view=requests"/);
  const list = await read(s,requests);
  assert.ok(list.includes(label));
  assert.match(list, /Sample service/);
  assert.match(list, /Lead status · Qualified/);
  assert.match(list, /Email consent recorded/);
  assert.doesNotMatch(list, /Sample Client|sample@example|test-business|Is the site accessible|\$142|consent_text|No marketing/);
  for (const value of Object.values(receipts)) assert.ok(!list.includes(value));
  assert.equal(writes(),before);
  for (const table of ['jobs','consumer_service_bookings','lead_meter_events']) {
    assert.equal(db.prepare('SELECT count(*) AS n FROM '+table).get().n,0);
  }
  const { book } = await choose(s,path);
  assert.equal((await book()).status,303);
  assert.match(await read(s,requests),/No requests without a linked booking/);
  assert.ok((await read(s)).includes(label));
  assert.ok((await s.open(path)).html.includes(label));
  assert.equal((await (await s.open(path)).post('withdraw')).status,303);
  const linked = await read(s);
  assert.ok(linked.includes(label));
  assert.match(linked,/Contact withdrawn/);
  assert.match(linked,/Job #1001 · Scheduled/);
  assert.doesNotMatch(linked,/Email consent recorded/);
  db.exec("UPDATE jobs SET status='completed'");
  assert.doesNotMatch(await read(s),reference);
  assert.ok((await read(s,history)).includes(label));
  assert.match(await read(s,history),/Contact withdrawn/);
  s.env.HIPOWER_REQUESTS_ENABLED = 'false';
  assert.doesNotMatch(await read(s,history), /Request reference|Contact withdrawn|View service requests/);
  s.env.HIPOWER_REQUESTS_ENABLED = 'true';
  db.exec('UPDATE opportunities SET converted_to_job_id=NULL');
  assert.doesNotMatch(await read(s,history),/Request reference|Contact withdrawn/);
  assert.match(await read(s,requests),/No requests without a linked booking/);
  assert.equal(db.prepare('SELECT count(*) AS n FROM lead_meter_events').get().n,1);
});
