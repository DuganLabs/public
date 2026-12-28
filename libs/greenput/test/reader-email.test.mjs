import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { sql } from './governance-fixture.mjs';
import { setup, opened } from './_reader-interface.mjs';
import { setupReaderSubscriptions } from '../../../services/leads/test/_reader-subscriptions.mjs';
import { createDsarRequest, verifyDsarRequest, getDsarRequest } from '../../../services/leads/src/dsar.js';
import { readerSubscriptions } from '../../../services/leads/src/reader-subscriptions.js';

async function reviewedLink(x,mail) {
  mail.env.DSAR_SIGNING_SECRET=crypto.randomUUID();
  mail.env.CONSENT_ENC_KEY=btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))));
  const response=await createDsarRequest(mail.env,{requestType:'access',contact:mail.email,source:'greenput',intakeChannel:'web_form'});
  assert.equal(response.status,201);assert.equal(response.body.verification.dispatched,false);
  const {requestUid,subjectId,clock}=response.body.request;
  const verified=await verifyDsarRequest(mail.env,requestUid,{code:'fixture'},Date.now(),{verifier:{checkCode:async({code})=>code==='fixture'}});
  assert.equal(verified.status,200);
  const accountCheck=createHash('sha256').update(JSON.stringify([requestUid,subjectId,mail.email])).digest('hex');
  const verifiedAt='2026-01-01T00:00:00Z';
  x.account.db.prepare('INSERT INTO consumer_data_subject_links VALUES (?,?,?)').run('member',verifiedAt,subjectId);
  x.account.db.prepare('INSERT INTO consumer_data_requests VALUES (?,?,?,?,?,?,?)').run(requestUid,'member',verifiedAt,subjectId,accountCheck,'access',clock.receivedAt);
  x.account.db.prepare('INSERT INTO consumer_data_request_events VALUES (?,?,?,?,?,?,?)').run(crypto.randomUUID(),requestUid,'link','operator','review-fixture',Date.now(),null);
  return {requestUid,subjectId};
}

test('the dormant owner interface only manages a current reviewed verified subject link and actual seller withdrawal',async t=>{
  const x=await setup(t),mail=setupReaderSubscriptions(t);
  x.account.db.exec(sql('migrations/054-consumer-requests.sql'));
  const offer=await mail.subscribe('boxsized');await mail.subscribe('visitnorthwood');
  let calls=0;
  x.scope.lookupReaderSubject=async uid=>{const r=await getDsarRequest(mail.env,uid);return {ok:r.status===200,status:r.status,data:r.body};};
  x.scope.readerTransport=req=>{calls++;return readerSubscriptions(req,mail.env);};
  const unavailable=await x.request('/reader/email');assert.match(await unavailable.text(),/withdrawal are unavailable/);assert.equal(calls,0);
  const {subjectId}=await reviewedLink(x,mail);
  const follow=await opened(x,'/reader/visitnorthwood');assert.equal((await follow.submit()).status,303);
  const saved=await opened(x,'/reader/visitnorthwood/directory/2');assert.equal((await saved.submit()).status,303);
  const oldPreferences=await opened(x,'/reader/email');
  assert.equal((await mail.confirm('boxsized',offer,'code')).status,200);
  assert.equal((await oldPreferences.submit()).status,409);
  const preferences=await opened(x,'/reader/email');assert.match(preferences.html,/Stop BoxSized email/);assert.match(preferences.html,/Stop VisitNorthwood email/);
  assert.doesNotMatch(preferences.html,/@example\.com/);assert.ok(!preferences.html.includes(subjectId));
  assert.equal((await preferences.submit()).status,303);
  assert.deepEqual(mail.rows(),[{source:'boxsized',status:'unsubscribed'},{source:'visitnorthwood',status:'pending'}]);
  assert.equal(x.account.db.prepare('SELECT count(*) n FROM consumer_reader_choices').get().n,2);
  const second=await opened(x,'/reader/email');assert.match(second.html,/Unsubscribed/);assert.doesNotMatch(second.html,/Stop BoxSized email/);
  const previousCalls=calls;x.account.db.exec("UPDATE consumer_accounts SET email_verified_at='2026-01-02T00:00:00Z' WHERE id='member'");
  assert.equal((await second.submit()).status,403);assert.equal(calls,previousCalls);
  const after=await x.request('/reader/email');assert.match(await after.text(),/withdrawal are unavailable/);assert.equal(calls,previousCalls);
});
