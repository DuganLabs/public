import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { routedReader } from './_reader-routed.mjs';
import { readerLifecycleCoveragePlan } from '../../../libs/greenput/src/reader-lifecycle-plan.js';
import { createDsarRequest, verifyDsarRequest, createDsarExport, verifyAndDownloadDsarExport, executeDsarErasure } from '../../leads/src/dsar.js';
import { readerLifecycleBatchStatement } from '../../../libs/greenput/src/platform-dsar.js';
import { suppress } from '../../leads/src/suppression.js';
import { verifyAuditChain } from '../../leads/src/audit-log.js';
import { addInternalDnc } from '../../leads/src/opt-out.js';

async function caseFixture(t) {
  const x=await routedReader(t,{count:1});x.env.GREENPUT_READER_ENABLED='true';
  x.env.GREENPUT_READER_EMAIL_ENABLED='true';x.mail.env.GREENPUT_READER_EMAIL_ENABLED='true';
  const {subjectId}=await x.link();
  const follow=await x.open('/reader/visitnorthwood','Follow');assert.equal((await follow.submit()).status,303);
  const save=await x.open('/reader/visitnorthwood','Save');assert.equal((await save.submit()).status,303);
  const first=await x.mail.subscribe('boxsized');await x.mail.subscribe('visitnorthwood');
  assert.equal((await x.mail.confirm('boxsized',first,'code')).status,200);
  const stop=await x.open('/reader/email','Stop VisitNorthwood email');assert.equal((await stop.submit()).status,303);
  x.mail.env.DNC_SALT='independent-synthetic-dnc-salt';
  await addInternalDnc(x.mail.env,{email:x.member.email,subjectId,channels:['email'],source:'fixture'});
  const db=x.portal.db,account=x.portal.DB;
  async function request(type,review=false) {
    const r=await createDsarRequest(x.mail.env,{requestType:type,contact:x.member.email,source:'greenput',intakeChannel:'web_form'});
    assert.equal(r.status,201);assert.equal(r.body.verification.dispatched,false);
    const {requestUid,subjectId,clock}=r.body.request;
    assert.equal((await verifyDsarRequest(x.mail.env,requestUid,{code:'fixture'},Date.now(),{verifier:{checkCode:async({code})=>code==='fixture'}})).status,200);
    const verified=db.prepare('SELECT email_verified_at FROM consumer_accounts WHERE id=?').get(x.member.subject).email_verified_at;
    const hash=createHash('sha256').update(JSON.stringify([requestUid,subjectId,x.member.email])).digest('hex');
    db.prepare('INSERT INTO consumer_data_requests VALUES (?,?,?,?,?,?,?)').run(requestUid,x.member.subject,verified,subjectId,hash,type,clock.receivedAt);
    if(review){const at=Date.now();db.prepare('INSERT INTO consumer_data_request_events VALUES (?,?,?,?,?,?,?)').run(crypto.randomUUID(),requestUid,'release','operator','synthetic-review',at,at+60000);}
    return requestUid;
  }
  const plan=(requestUid,leads=x.env.LEADS)=>readerLifecycleCoveragePlan({db:account,leads,consumerId:x.member.subject,requestUid});
  const counts=()=>({choices:db.prepare('SELECT count(*) n FROM consumer_reader_choices').get().n,
    actions:db.prepare('SELECT count(*) n FROM consumer_data_request_events').get().n,
    leads:x.mail.rows(),dnc:x.mail.db.prepare('SELECT count(*) n FROM internal_dnc').get().n,
    ledger:x.mail.db.prepare('SELECT count(*) n FROM consent_ledger').get().n});
  return {x,db,account,request,plan,counts};
}

test('cross-store reader lifecycle plan uses actual F15 receipt, map and linked delivery evidence without exporting or erasing',async t=>{
  const f=await caseFixture(t);const unreviewed=await f.request('export');await assert.rejects(f.plan(unreviewed));
  const exported=await f.request('export',true),erased=await f.request('erasure');
  const before=f.counts();f.x.reads.length=0;
  const exportPlan=await f.plan(exported),erasurePlan=await f.plan(erased);
  for(const plan of [exportPlan,erasurePlan]) {
    assert.equal(plan.readerChoiceCount,2);assert.deepEqual(plan.subscriptionCounts,{confirmed:0,pending:0,unsubscribed:1,blocked:1,unknown:0});
    assert.equal(plan.leadsPolicy.lawyerReviewPending,true);assert.equal(plan.releaseReady,false);
    assert.equal(plan.requiresFullAccountExecutor,true);assert.equal(plan.requiresPlatformDataMapReview,true);assert.equal(plan.requiresCrossStoreReconciliation,true);
    assert.equal(plan.leadsPolicy.readerRelatedStores.find(row=>row.store==='suppressions').declaredErasureAction,'retain_opt_out_hash');
    assert.equal(plan.leadsPolicy.readerRelatedStores.find(row=>row.store==='internal_dnc').declaredErasureAction,'retain_dnc_hash');
    assert.doesNotMatch(JSON.stringify(plan),/@example\.com|sub_[a-f0-9]{64}|dsar_[a-f0-9]+|branch-0|\/articles\//);
  }
  assert.equal(exportPlan.mode,'export-preview');assert.equal(erasurePlan.mode,'erasure-dry-run');assert.equal(erasurePlan.requiresReviewedErasureAuthority,true);
  assert.deepEqual(f.counts(),before);assert.ok(f.x.reads.includes('/dsar/data-map'));assert.ok(f.x.reads.includes('/reader/email'));
  assert.ok(f.x.reads.every(path=>path==='/dsar/data-map'||path==='/reader/email'||path.startsWith('/dsar/requests/')));
});

test('missing policy and a consumed review during the separate store read both fail closed',async t=>{
  const f=await caseFixture(t),uid=await f.request('export',true);
  const binding=f.x.env.LEADS;
  const partial={fetch:async(input,init)=>{
    const url=new URL(input instanceof Request?input.url:input);const res=await binding.fetch(input,init);
    if(url.pathname!=='/dsar/data-map')return res;
    const payload=await res.json();payload.dataMap.stores=payload.dataMap.stores.filter(row=>row.id!=='internal_dnc');
    return Response.json(payload,{status:200});
  }};
  await assert.rejects(f.plan(uid,partial),/reader-lifecycle-coverage-unavailable/);
  let raced=false;
  const race={fetch:async(input,init)=>{
    const url=new URL(input instanceof Request?input.url:input);const res=await binding.fetch(input,init);
    if(!raced && url.pathname==='/reader/email') {
      raced=true;f.db.prepare('INSERT INTO consumer_data_request_events VALUES (?,?,?,?,?,?,?)')
        .run(crypto.randomUUID(),uid,'download','self',null,Date.now(),null);
    }
    return res;
  }};
  await assert.rejects(f.plan(uid,race));assert.equal(raced,true);
  assert.equal(f.db.prepare('SELECT count(*) n FROM consumer_reader_choices').get().n,2);
});
test('synthetic F15 signed Leads export and reviewed reader account batch reconcile without a live recipient or erasure',async t=>{
  const f=await caseFixture(t),{x,db}=f;
  // This disposable account is separate from the reviewed test subject.
  db.prepare('INSERT INTO consumer_reader_choices VALUES (?,?,?,?,?)').run('other-choice',x.player.subject,'boxsized','save','other-article');
  const scope=uid=>{
    const row=db.prepare(`SELECT r.*,a.email FROM consumer_data_requests r JOIN consumer_accounts a ON a.id=r.consumer_id
      WHERE r.request_uid=? AND r.consumer_id=?`).get(uid,x.member.subject);
    return {requestUid:uid,consumerId:row.consumer_id,subjectId:row.subject_id,verifiedAt:row.verified_at,
      email:row.email,accountCheck:row.account_check,requestType:row.request_type};
  };
  // Real SQLite transaction with D1-shaped results, entirely on the existing
  // in-memory account fixture. Reader statement is one component, not a
  // substitute for the missing production whole-account executor.
  const tx={prepare(sql){function stmt(values){return {bind:(...values)=>stmt(values),execute:()=>{const p=db.prepare(sql);return p.columns().length?{results:p.all(...values)}:{meta:p.run(...values)};}};}return stmt([]);},
    batch(statements){db.exec('BEGIN');try{const rows=statements.map(statement=>statement.execute());db.exec('COMMIT');return rows;}catch(error){db.exec('ROLLBACK');throw error;}}};
  const exportUid=await f.request('export',true);const before=await f.plan(exportUid);
  // Exercise the existing signed, expiring F15 Leads export implementation,
  // not a mock. Its synthetic raw response is never returned or logged.
  const signed=await createDsarExport(x.mail.env,exportUid,{format:'json',ttlSeconds:60},Date.now());
  assert.equal(signed.status,201);assert.equal(signed.body.ok,true);
  const downloaded=await verifyAndDownloadDsarExport(x.mail.env,signed.body.token,{},Date.now());
  assert.equal(downloaded.status,200);assert.match(downloaded.headers['cache-control'],/no-store/);
  const leadsExport=JSON.parse(downloaded.raw);assert.equal(leadsExport.stores.leads.length,2);
  assert.ok(leadsExport.stores.internal_dnc.length>0);
  assert.equal(leadsExport.subjectId,scope(exportUid).subjectId);
  // The separate account release remains unused until the exact local claim.
  const at=Date.now(),id=crypto.randomUUID(),exportClaim={id,action:'download',at};
  const claim=tx.prepare(`INSERT INTO consumer_data_request_events (id,request_uid,action,actor_id,review_id,occurred_at,expires_at)
    SELECT ?,request_uid,'download','self',NULL,?,NULL FROM consumer_data_requests r WHERE request_uid=?
      AND EXISTS (SELECT 1 FROM consumer_data_request_events a WHERE a.request_uid=r.request_uid AND a.action='release' AND a.expires_at>?)
      AND NOT EXISTS (SELECT 1 FROM consumer_data_request_events d WHERE d.request_uid=r.request_uid AND d.action='download')`)
    .bind(id,at,exportUid,at);
  const [claimed,readerRows]=await tx.batch([claim,readerLifecycleBatchStatement(tx,scope(exportUid),exportClaim)]);
  assert.equal(claimed.meta.changes,1);assert.equal(readerRows.results.length,before.readerChoiceCount);
  assert.equal(readerRows.results.some(row=>row.article==='other-article'),false);
  await assert.rejects(f.plan(exportUid));
  // Preserve both types of independent suppression and exact reviewed scope.
  // A synthetic provider-style hard bounce adds a hashed suppression, not an
  // outbound message. Actual erasure below operates only on the fixture.
  await suppress(x.mail.env,x.member.email,'hard_bounce','fixture');
  const erasureUid=await f.request('erasure');const plan=await f.plan(erasureUid);
  assert.equal(plan.releaseReady,false);assert.equal(plan.readerChoiceCount,2);
  const suppressions=x.mail.db.prepare('SELECT count(*) n FROM suppressions').get().n;
  const dnc=x.mail.db.prepare('SELECT count(*) n FROM internal_dnc').get().n;
  const auditBefore=x.mail.db.prepare('SELECT count(*) n FROM compliance_audit_log').get().n;
  const eraseAt=Date.now(),eraseId=crypto.randomUUID(),reviewed={id:eraseId,action:'erase',at:eraseAt};
  const receipt=scope(erasureUid);
  const checked=readerLifecycleBatchStatement(tx,receipt,reviewed).execute();assert.equal(checked.meta.changes,0);
  const reviewedClaim=tx.prepare('INSERT INTO consumer_data_request_events VALUES (?,?,?,?,?,?,?)')
    .bind(eraseId,erasureUid,'erase','operator','synthetic-existing-review',eraseAt,null);
  const [used,removed]=await tx.batch([reviewedClaim,readerLifecycleBatchStatement(tx,receipt,reviewed)]);
  assert.equal(used.meta.changes,1);assert.equal(removed.meta.changes,plan.readerChoiceCount);
  const erased=await executeDsarErasure(x.mail.env,erasureUid,{},Date.now(),{contractorNotifier:()=>assert.fail('no external notice')});
  assert.equal(erased.status,200);assert.equal(erased.body.summary.contractorNoticesSent,0);
  assert.ok(erased.body.summary.appliedExceptions.includes('can_spam_suppression'));
  assert.ok(erased.body.summary.appliedExceptions.includes('tcpa_internal_dnc'));
  assert.equal(x.mail.db.prepare('SELECT count(*) n FROM suppressions').get().n,suppressions);
  assert.equal(x.mail.db.prepare('SELECT count(*) n FROM internal_dnc').get().n,dnc);
  assert.ok(x.mail.db.prepare('SELECT count(*) n FROM compliance_audit_log').get().n>auditBefore);
  assert.equal((await verifyAuditChain(x.mail.env)).body.ok,true);
  assert.deepEqual(db.prepare('SELECT consumer_id,slug FROM consumer_reader_choices').all().map(row=>({...row})),[{consumer_id:x.player.subject,slug:'other-article'}]);
  // Local rehearsal intentionally does not claim whole-account external
  // completion: the signed Leads export and platform claim are separate.
  assert.equal(plan.requiresFullAccountExecutor,true);assert.equal(plan.leadsPolicy.lawyerReviewPending,true);
});
