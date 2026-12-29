import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { setupEnrollment } from './_enrollment.mjs';
import { story } from './_editorial-collections.mjs';
import { setupReaderSubscriptions } from '../../leads/test/_reader-subscriptions.mjs';
import leads from '../../leads/src/index.js';
import { createDsarRequest, verifyDsarRequest } from '../../leads/src/dsar.js';
import { compiledWorker, fingerprint } from './_compiled-worker.mjs';

export const origin='https://account.greenput.com';
export async function routedReader(t, { siteId = 'visitnorthwood', count = 8 } = {}) {
  const x=await setupEnrollment(t,['049-consumer-governance','054-consumer-requests','058-reader-choices']);
  const sha=process.env.TEST_READER_WORKER_SHA256;
  const leadsSha=process.env.TEST_READER_LEADS_SHA256;
  const readerLeads=leadsSha ? await compiledWorker(leadsSha,'leads') : leads;
  if(leadsSha) t.after(()=>assert.equal(fingerprint('leads').sha256,leadsSha));
  if(sha) {
    const worker=await compiledWorker(sha);
    x.run=(host,init)=>worker.fetch(new Request('https://'+host,init),x.env);
    x.get=(host,cookie=x.owner)=>x.run(host,{headers:{cookie}});
    t.after(()=>assert.equal(fingerprint().sha256,sha));
  }
  const member=x.portal.account('owner');x.env.GREENPUT_OWNER_ID=member.subject;
  x.env.GREENPUT_DSAR_MODE='reviewed';x.env.GREENPUT_ACCOUNT_PERMISSIONS_ENABLED='true';
  x.env.TENANT_PUBLICATION_SITE=siteId;
  const editor='private.'+siteId+'.com/publish';
  async function send(action,fields={},host=editor) {
    const page=await x.get(host);assert.equal(page.status,200);
    const cookie=page.headers.get('set-cookie')?.split(';')[0];const html=await page.text();
    const generation=html.match(/name="generation" value="(\d+)"/)?.[1];const token=html.match(/name="token" value="([^\"]+)"/)?.[1];
    return x.run(host,{method:'POST',headers:{origin:'https://private.'+siteId+'.com',cookie:x.owner+'; '+cookie},
      body:new URLSearchParams({generation,token,action,...fields})});
  }
  async function publish() {const version=x.db.prepare("SELECT draft_version FROM tenants WHERE slug=?").get(siteId).draft_version;
    assert.equal((await send('publish',{version})).status,303);return version;}
  const sample=siteId==='visitnorthwood'?story:{title:'Weekly roundup',author:'Example desk',category:'Reviews',summary:'Local sample.',body:'Example text.',source:'https://example.org/story'};
  for(let i=0;i<count;i++) assert.equal((await send('article',{...sample,slug:'branch-'+i,...(siteId==='visitnorthwood'?{place:'Area '+i}:{})},editor+'/articles')).status,303);
  const first=await publish();x.env.TENANT_LAUNCH_SITE=siteId;assert.equal((await send('launch')).status,303);
  // Separate synthetic Leads store with real migrations, receipt creation and
  // existing internal binding dispatcher. No email sender or remote provider.
  const mail=setupReaderSubscriptions(t,member.email,readerLeads);
  mail.env.DSAR_SIGNING_SECRET=crypto.randomUUID();mail.env.CONSENT_ENC_KEY=btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))));
  const reads=[];
  x.env.LEADS={fetch:(input,init)=>{const req=new Request(input,init);reads.push(new URL(req.url).pathname);return readerLeads.fetch(req,mail.env,{waitUntil(){}});}};
  const link=async()=>{
    const response=await createDsarRequest(mail.env,{requestType:'access',contact:member.email,source:'greenput',intakeChannel:'web_form'});
    assert.equal(response.status,201);assert.equal(response.body.verification.dispatched,false);
    const {requestUid,subjectId,clock}=response.body.request;
    assert.equal((await verifyDsarRequest(mail.env,requestUid,{code:'fixture'},Date.now(),{verifier:{checkCode:async({code})=>code==='fixture'}})).status,200);
    const verified=x.portal.db.prepare('SELECT email_verified_at FROM consumer_accounts WHERE id=?').get(member.subject).email_verified_at;
    const hash=createHash('sha256').update(JSON.stringify([requestUid,subjectId,member.email])).digest('hex');
    x.portal.db.prepare('INSERT INTO consumer_data_requests VALUES (?,?,?,?,?,?,?)').run(requestUid,member.subject,verified,subjectId,hash,'access',clock.receivedAt);
    x.portal.db.prepare('INSERT INTO consumer_data_subject_links VALUES (?,?,?)').run(member.subject,verified,subjectId);
    x.portal.db.prepare('INSERT INTO consumer_data_request_events VALUES (?,?,?,?,?,?,?)').run(crypto.randomUUID(),requestUid,'link','operator','review-fixture',Date.now(),null);
    return {subjectId,requestUid};
  };
  const get=(path,cookie=x.owner)=>x.get('account.greenput.com'+path,cookie);
  const open=async (path,formLabel)=>{
    const res=await get(path);assert.equal(res.status,200,path);const html=await res.text();
    const cookie=res.headers.get('set-cookie')?.split(';')[0];const csrf=html.match(/name="csrf" value="([^\"]+)"/)?.[1];
    const matching=formLabel ? [...html.matchAll(/<form[^>]*aria-label="([^"]*)"[^>]*>[\s\S]*?<\/form>/g)].find(match=>match[1].startsWith(formLabel))?.[0] : html;
    const command=matching?.match(/name="command" value="([^\"]+)"/)?.[1];
    return {html,res,submit:(opts={})=>x.run('account.greenput.com'+path,{method:'POST',headers:{origin,cookie:x.owner+'; '+cookie,...opts.headers},
      body:new URLSearchParams({csrf,command,...opts.body})})};
  };
  return {...x,mail,member,reads,link,get,open,send,publish,editor,first};
}
