import test from 'node:test';
import assert from 'node:assert/strict';
import { routedReader } from './_reader-routed.mjs';
import { readerLifecyclePreview } from '../../../libs/greenput/src/platform-dsar.js';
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
