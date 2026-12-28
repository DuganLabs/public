import test from 'node:test';
import assert from 'node:assert/strict';
import { routedReader } from './_reader-routed.mjs';
import { readerLifecyclePreview, readerLifecycleBatchStatement } from '../../../libs/greenput/src/platform-dsar.js';
import { createHash } from 'node:crypto';
import { createDsarRequest, verifyDsarRequest, getDsarRequest } from '../../leads/src/dsar.js';

test('reader lifecycle preview requires a current verified case and reviewed full-account release, without consuming or erasing',async t=>{
  const x=await routedReader(t);x.env.GREENPUT_READER_ENABLED='true';await x.link();
  const choice=await x.open('/reader/visitnorthwood/directory/2');assert.equal((await choice.submit()).status,303);
  const db=x.portal.db;
  const account=x.portal.DB;
  const lookup=async uid=>{const r=await getDsarRequest(x.mail.env,uid);return {ok:r.status===200,status:r.status,data:r.body};};
  async function request(type) {
    const r=await createDsarRequest(x.mail.env,{requestType:type,contact:x.member.email,source:'greenput',intakeChannel:'web_form'});
    assert.equal(r.status,201);assert.equal(r.body.verification.dispatched,false);
    const {requestUid,subjectId,clock}=r.body.request;
    assert.equal((await verifyDsarRequest(x.mail.env,requestUid,{code:'fixture'},Date.now(),{verifier:{checkCode:async({code})=>code==='fixture'}})).status,200);
    const verified=db.prepare('SELECT email_verified_at FROM consumer_accounts WHERE id=?').get(x.member.subject).email_verified_at;
    const hash=createHash('sha256').update(JSON.stringify([requestUid,subjectId,x.member.email])).digest('hex');
    db.prepare('INSERT INTO consumer_data_requests VALUES (?,?,?,?,?,?,?)').run(requestUid,x.member.subject,verified,subjectId,hash,type,clock.receivedAt);
    return requestUid;
  }
  const requestUid=await request('export');const args={consumerId:x.member.subject,requestUid};
  await assert.rejects(readerLifecyclePreview(account,lookup,args));
  const at=Date.now();db.prepare('INSERT INTO consumer_data_request_events VALUES (?,?,?,?,?,?,?)').run(crypto.randomUUID(),requestUid,'release','operator','synthetic-review',at,at+60000);
  const result=await readerLifecyclePreview(account,lookup,args);
  assert.equal(result.preview,true);assert.equal(result.requiresFullAccountRelease,true);assert.equal(result.readerChoices.length,1);
  assert.deepEqual(Object.keys(result.readerChoices[0]),['publication','choice','article']);
  assert.equal(db.prepare("SELECT count(*) n FROM consumer_data_request_events WHERE action='download'").get().n,0);
  await assert.rejects(readerLifecyclePreview(account,lookup,{...args,consumerId:x.player.subject}));
  const erasure=await request('erasure');const plan=await readerLifecyclePreview(account,lookup,{consumerId:x.member.subject,requestUid:erasure});
  assert.deepEqual(plan,{dryRun:true,requiresReviewedErasureAuthority:true,readerChoiceCount:1});
  assert.equal(db.prepare('SELECT count(*) n FROM consumer_reader_choices').get().n,1);
  assert.equal(db.prepare("SELECT count(*) n FROM consumer_data_request_events WHERE action='erase'").get().n,0);
  // A concurrent consumer of the complete export invalidates the preview.
  const racingLookup=async uid=>{const hit=await lookup(uid);db.prepare('INSERT INTO consumer_data_request_events VALUES (?,?,?,?,?,?,?)')
    .run(crypto.randomUUID(),requestUid,'download','self',null,Date.now(),null);return hit;};
  await assert.rejects(readerLifecyclePreview(account,racingLookup,args));
});
test('reader data joins the existing claimed full-account export and reviewed erasure batches, only in synthetic storage',async t=>{
  const x=await routedReader(t);x.env.GREENPUT_READER_ENABLED='true';const {subjectId}=await x.link();
  await (await x.open('/reader/visitnorthwood/directory/2','Save')).submit();
  const sqlite=x.portal.db,db=x.portal.DB,consumerId=x.member.subject;
  // A separate synthetic account's choice must not disclose or be removed.
  sqlite.prepare('INSERT INTO consumer_reader_choices VALUES (?,?,?,?,?)').run('other-choice',x.player.subject,'boxsized','save','other-article');
  async function receipt(requestType) {
    const response=await createDsarRequest(x.mail.env,{requestType,contact:x.member.email,source:'greenput',intakeChannel:'web_form'});
    assert.equal(response.status,201);assert.equal(response.body.verification.dispatched,false);
    const {requestUid,clock}=response.body.request;assert.equal(response.body.request.subjectId,subjectId);
    assert.equal((await verifyDsarRequest(x.mail.env,requestUid,{code:'fixture'},Date.now(),{verifier:{checkCode:async({code})=>code==='fixture'}})).status,200);
    const email=x.member.email,verifiedAt=sqlite.prepare('SELECT email_verified_at FROM consumer_accounts WHERE id=?').get(consumerId).email_verified_at;
    const accountCheck=createHash('sha256').update(JSON.stringify([requestUid,subjectId,email])).digest('hex');
    sqlite.prepare('INSERT INTO consumer_data_requests VALUES (?,?,?,?,?,?,?)').run(requestUid,consumerId,verifiedAt,subjectId,accountCheck,requestType,clock.receivedAt);
    return {requestUid,consumerId,verifiedAt,subjectId,email,accountCheck,requestType};
  }
  // Extend the existing in-memory D1 shim to support read statements inside
  // batches, as D1 does. No production connection or real account is present.
  const transaction={prepare(sql){function stmt(values){return {bind:(...values)=>stmt(values),execute:()=>{const p=sqlite.prepare(sql);return p.columns().length?{results:p.all(...values)}:{meta:p.run(...values)};}};}return stmt([]);},
    batch(statements){sqlite.exec('BEGIN');try{const rows=statements.map(statement=>statement.execute());sqlite.exec('COMMIT');return rows;}catch(error){sqlite.exec('ROLLBACK');throw error;}}};
  const exportReceipt=await receipt('export');const exportAt=Date.now(),release=crypto.randomUUID(),downloadId=crypto.randomUUID();
  sqlite.prepare('INSERT INTO consumer_data_request_events VALUES (?,?,?,?,?,?,?)').run(release,exportReceipt.requestUid,'release','operator','synthetic-review',exportAt-1,exportAt+60000);
  const e={id:downloadId,action:'download',at:exportAt};
  // Fixture reproduces the existing reviewed release and single-use claim
  // for a *complete* account transaction; the product helper only supplies
  // its reader-specific statement, never a partial-export endpoint.
  const claim=transaction.prepare(`INSERT INTO consumer_data_request_events (id,request_uid,action,actor_id,review_id,occurred_at,expires_at)
    SELECT ?,request_uid,'download','self',NULL,?,NULL FROM consumer_data_requests r WHERE request_uid=?
    AND EXISTS (SELECT 1 FROM consumer_data_request_events a WHERE a.request_uid=r.request_uid AND a.action='release' AND a.expires_at>?)
    AND NOT EXISTS (SELECT 1 FROM consumer_data_request_events d WHERE d.request_uid=r.request_uid AND d.action='download')`)
    .bind(downloadId,exportAt,exportReceipt.requestUid,exportAt);
  const [used,exported]=await transaction.batch([claim,readerLifecycleBatchStatement(transaction,exportReceipt,e)]);
  assert.equal(used.meta.changes,1);assert.equal(exported.results.length,1);assert.deepEqual(Object.keys(exported.results[0]),['publication','choice','article']);
  assert.notEqual(exported.results[0].article,'other-article');
  const [unclaimed,empty]=await transaction.batch([transaction.prepare("SELECT 0 AS absent"),readerLifecycleBatchStatement(transaction,{...exportReceipt,consumerId:x.player.subject},e)]);
  assert.equal(unclaimed.results.length,1);assert.deepEqual(empty.results,[]);
  const erasureReceipt=await receipt('erasure');const eraseAt=Date.now(),eraseId=crypto.randomUUID();
  const reviewed={id:eraseId,action:'erase',at:eraseAt};
  const noReview=readerLifecycleBatchStatement(transaction,erasureReceipt,reviewed).execute();assert.equal(noReview.meta.changes,0);
  // The existing reviewed operator claim and reader-only deletion are in
  // one local fixture transaction. This is not a new live review authority.
  const reviewedClaim=transaction.prepare(`INSERT INTO consumer_data_request_events VALUES (?,?,?,?,?,?,?)`)
    .bind(eraseId,erasureReceipt.requestUid,'erase','operator','synthetic-review',eraseAt,null);
  const [approved,removed]=await transaction.batch([reviewedClaim,readerLifecycleBatchStatement(transaction,erasureReceipt,reviewed)]);
  assert.equal(approved.meta.changes,1);assert.equal(removed.meta.changes,1);
  assert.deepEqual(sqlite.prepare('SELECT consumer_id,slug FROM consumer_reader_choices').all().map(row=>({...row})),[{consumer_id:x.player.subject,slug:'other-article'}]);
  assert.throws(()=>readerLifecycleBatchStatement(transaction,erasureReceipt,{...reviewed,action:'download'}));
  // A repeat of the complete reviewed batch fails at its single-use claim;
  // it must not remove a choice created after that review.
  sqlite.prepare('INSERT INTO consumer_reader_choices VALUES (?,?,?,?,?)').run('new-choice',consumerId,'boxsized','save','new-article');
  assert.throws(()=>transaction.batch([reviewedClaim,readerLifecycleBatchStatement(transaction,erasureReceipt,reviewed)]));
  assert.equal(sqlite.prepare("SELECT count(*) n FROM consumer_reader_choices WHERE id='new-choice'").get().n,1);
});
