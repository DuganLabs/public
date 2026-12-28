import assert from 'node:assert/strict';
import test from 'node:test';
import { appendConsentRecord, subjectIdFor } from '../../leads/src/consent-ledger.js';
import { createDsarRequest,verifyDsarRequest,createDsarExport,verifyAndDownloadDsarExport,executeDsarErasure } from '../../leads/src/dsar.js';

import { signOwnerSession, OWNER_SESSION_COOKIE } from '@duganlabs/basenative';
import { inquiryFixture } from './_project-inquiry.mjs';
const sample = { slug:'sample', title:'Sample project', author:'Example author', category:'Examples', summary:'Local example.',body:'Synthetic source note.',collection:'project',subjectDate:'2025-01-01',source:'https://example.org/sample' };
const ownerPage='admin.warrendugan.com/inquiries';
test('dormant publication inquiry lifecycle uses only a synthetic retained question and never creates a lead', async t => {
  const {x,data,open,calls,first,pause}=await inquiryFixture(t);
  const submit=await open();
  const saved=await submit(); assert.equal(saved.status,201,await saved.text());
  assert.equal(x.db.prepare('SELECT count(*) AS n FROM project_inquiries').get().n,1);
  assert.equal(x.db.prepare('SELECT count(*) AS n FROM leads').get().n,0);
  assert.equal((await x.run(ownerPage)).status,303);
  const secondary=OWNER_SESSION_COOKIE+'='+await signOwnerSession('other@example.com',x.env.OWNER_AUTH_SECRET);
  assert.equal((await x.run(ownerPage,{headers:{cookie:secondary}})).status,403);
  const queue=await x.get(ownerPage); assert.equal(queue.status,200);
  const queueHtml=await queue.text(); assert.match(queueHtml,/Example question/); assert.match(queueHtml,/View current project/);
  assert.equal(calls.length,1);
  // Publication replacement and rollback preserve the retained question but
  // never present its old project link under an unverified release.
  assert.equal((await x.article({...sample,editing:'sample',title:'Replacement project'})).status,303);
  await x.publish();
  const replaced=await x.get(ownerPage); assert.doesNotMatch(await replaced.text(),/View current project/);
  assert.equal((await x.send('rollback',{version:first})).status,303);
  assert.match(await (await x.get(ownerPage)).text(),/View current project/);
  const other=await open(); assert.equal((await other('other@example.org','Separate question')).status,201);
  await appendConsentRecord(data,{subjectId:await subjectIdFor(data,'reader@example.org'),channel:'email',purpose:'project_inquiry',sellerId:'warrendugan',eventType:'revoke',captureMethod:'web_form',source:'warrendugan'});
  const ownerResponse=await x.get(ownerPage);
  const ownerCookie=ownerResponse.headers.get('set-cookie').split(';')[0];
  const remaining=await ownerResponse.text();
  assert.doesNotMatch(remaining,/Example question/); assert.match(remaining,/Separate question/);
  const reviewForm=remaining.match(/<form[^>]*aria-label="Review inquiry 2"[\s\S]*?<\/form>/)?.[0];
  assert.ok(reviewForm);
  const fields=Object.fromEntries([...reviewForm.matchAll(/name="([^"]+)" value="([^"]+)"/g)].map(([,k,v])=>[k,v]));
  const review=await x.run(ownerPage,{method:'POST',headers:{cookie:x.owner+'; '+ownerCookie,origin:'https://admin.warrendugan.com'},body:new URLSearchParams(fields)});
  assert.equal(review.status,303);
  assert.ok(x.db.prepare('SELECT reviewed_at FROM project_inquiries WHERE id=2').get().reviewed_at);
  assert.equal(x.db.prepare('SELECT reviewed_at FROM project_inquiries WHERE id=1').get().reviewed_at,null);
  const during=await open(); pause();
  assert.equal((await during('paused@example.org','Paused question')).status,409);
  assert.equal(x.db.prepare('SELECT count(*) AS n FROM project_inquiries').get().n,2);
  delete data.WARRENDUGAN_INQUIRIES_ENABLED;
  async function verify(requestType) {
    const {body}=await createDsarRequest(data,{requestType,contact:'reader@example.org'},Date.now(),{returnCodeForTest:true});
    assert.equal((await verifyDsarRequest(data,body.request.requestUid,{code:body.verification.code})).status,200);
    return body.request.requestUid;
  }
  const exported=await createDsarExport(data,await verify('export'));
  assert.equal(exported.status,201);
  const download=await verifyAndDownloadDsarExport(data,exported.body.token);
  const records=JSON.parse(download.raw).stores.project_inquiries;
  assert.equal(records.length,1); assert.equal(records[0].question,'Example question');
  assert.ok(!('ip_hash' in records[0] || 'submission_hash' in records[0]));
  const uid=await verify('erasure');
  x.db.prepare('UPDATE project_inquiries SET legal_hold=1 WHERE id=1').run();
  assert.equal((await executeDsarErasure(data,uid)).status,409);
  assert.ok(x.db.prepare('SELECT email_enc FROM project_inquiries WHERE id=1').get().email_enc);
  x.db.prepare('UPDATE project_inquiries SET legal_hold=0 WHERE id=1').run();
  assert.equal((await executeDsarErasure(data,uid)).status,200);
  assert.equal(x.db.prepare('SELECT email_enc FROM project_inquiries WHERE id=1').get().email_enc,null);
  assert.ok(x.db.prepare('SELECT email_enc FROM project_inquiries WHERE id=2').get().email_enc);
});


test('an open form closes when the listed project is held or removed from its collection', async t=>{
  const {x,open,calls,first}=await inquiryFixture(t);
  const previous=await open();
  assert.equal((await x.send('hold',{slug:sample.slug},x.editor+'/articles')).status,303);
  await x.publish();
  assert.equal((await previous()).status,404);
  assert.equal((await x.run(x.domain+'/inquiries/sample')).status,404);
  assert.equal((await x.send('rollback',{version:first})).status,303);
  const reopened=await open();
  assert.equal((await x.send('resume',{slug:sample.slug},x.editor+'/articles')).status,303);
  assert.equal((await x.article({...sample,editing:sample.slug,collection:'',subjectDate:''})).status,303);
  await x.publish();
  assert.equal((await reopened()).status,404);
  assert.equal((await x.run(x.domain+'/inquiries/sample')).status,404);
  assert.equal(x.db.prepare('SELECT count(*) AS n FROM project_inquiries').get().n,0);
  assert.equal(calls.length,0);
});
