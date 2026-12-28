import test from 'node:test';
import assert from 'node:assert/strict';
import { createGovernance } from '../src/governance.js';
import { fixture, start, workspaceId } from './governance-fixture.mjs';

const keep = {policyId:'keep',version:'v1',fields:['firstName'],jobId:'job'};
const ref = prefix => prefix + '_' + crypto.randomUUID().replaceAll('-','');

function seedJobs(t,db) {
  t.mock.timers.enable({apis:['Date'],now:Date.parse('2096-03-02T10:45:30Z')});
  db.exec(`INSERT INTO leads(id,workspace_id,first_name,last_name,created_by)
      VALUES ('lead-s','south','First','Last','south-admin');
    INSERT INTO opportunities(id,workspace_id,lead_id,customer_id,title,created_by)
      VALUES ('op-s','south','lead-s','customer-b','Synthetic job','south-admin');`);
  const now=Date.now();
  const insert=db.prepare(`INSERT INTO jobs (id,workspace_id,opportunity_id,customer_id,job_number,title,status,
    scheduled_start,scheduled_end,actual_end,created_by) VALUES (?,?,?,?,?,'Synthetic job',?,?,?,?,?)`);
  for (const [id,number,status,offset,south] of [
    ['recent','101','completed',-10000],['settled','102','paid',-70000],['foreign','103','invoiced',-30000,true],
    ['upcoming','104','scheduled',10000],['future','105','completed',3600000],['elapsed','106','completed',-180000],
  ]) {
    const end=new Date(now+offset).toISOString();
    insert.run(id,south?'south':'north',south?'op-s':'op',south?'customer-b':'customer-a',number,status,
      new Date(now+offset-3600000).toISOString(),end,status==='scheduled'?null:end,south?'south-admin':'north-admin');
  }
}

test('job-based retention requires explicit selection and stores the bound completion and requested fields only',async t=>{
  const {account,db}=fixture(t);
  assert.deepEqual((await account.overview()).policies.find(row=>row.policyId==='keep').eligibleJobs.map(row=>row.jobId),['job']);
  await assert.rejects(account.grant({...keep,jobId:null}),/job-required/);
  await assert.rejects(account.grant({...keep,jobId:'missing'}),/forbidden/);
  db.exec("UPDATE jobs SET actual_end='2026-01-01T12:01:00Z' WHERE id='job'");
  assert.deepEqual((await account.overview()).policies.find(row=>row.policyId==='keep').eligibleJobs,[]);
  await assert.rejects(account.grant(keep),/forbidden/);
  db.exec("UPDATE jobs SET actual_end='2026-01-01T11:59:00Z' WHERE id='job'");
  const {grantId,retainUntil}=await account.grant(keep);
  assert.equal(retainUntil,start+120000);
  const row=db.prepare('SELECT job_id,trigger_at,fields_json,snapshot_json FROM consumer_data_grants WHERE id=?').get(grantId);
  assert.equal(row.job_id,'job');assert.equal(row.trigger_at,start-60000);
  assert.deepEqual(JSON.parse(row.fields_json),['firstName']);assert.deepEqual(JSON.parse(row.snapshot_json),{firstName:'First'});
});

test('eligible job choices omit unrelated workspaces, future completions and elapsed retention windows',async t=>{
  const {account,db,tick}=fixture(t);
  seedJobs(t,db);tick(Date.now()-start);
  const policy=(await account.overview()).policies.find(row=>row.policyId==='keep');
  assert.deepEqual(policy.eligibleJobs.map(row=>row.jobId).sort(),['recent','settled']);
  for(const jobId of ['foreign','upcoming','future','elapsed']) await assert.rejects(account.grant({...keep,jobId}),/forbidden/);
  assert.equal(db.prepare('SELECT count(*) n FROM consumer_data_grants').get().n,0);
});

test('a completion changed between selection and grant insertion cannot set a stale retention deadline',async t=>{
  const {account,env,db}=fixture(t);
  const batch=env.GREENPUT_DB.batch;
  env.GREENPUT_DB.batch=async operations=>{
    db.exec("UPDATE jobs SET actual_end='2026-01-01T11:58:00Z' WHERE id='job'");return batch(operations);
  };
  await assert.rejects(account.grant(keep),/forbidden/);
  assert.equal(db.prepare('SELECT count(*) n FROM consumer_data_grants').get().n,0);
  assert.equal(db.prepare('SELECT count(*) n FROM consumer_data_events').get().n,0);
});

test('reviewed hold placement and release integrate with retention without restoring access or enabling erasure',async t=>{
  const {db,env,account,service}=fixture(t);
  db.exec("UPDATE users SET email_verified_at='2026-01-01' WHERE id='north-admin'");
  const {grantId}=await account.grant(keep);await account.revoke(grantId);
  const provider=service.provider({actorId:'north-admin',workspaceId,source:'basenative'});
  await assert.rejects(service.recordHold(ref('review')),/review-required/);
  let time=start;
  const reviews=new Map();
  const authority=createGovernance({db:env.GREENPUT_DB,leads:env.LEADS,now:()=>time,resolveHoldReview:id=>reviews.get(id)});
  const placed={approved:true,reviewId:ref('review'),actorId:ref('operator'),action:'place',holdId:ref('hold'),grantId,
    workspaceId,tenantId:1,contractorId:1,jurisdiction:'fixture',policyVersion:'v1',trigger:'fixture',retainUntil:null,reviewedAt:time,expiresAt:time+10000};
  reviews.set(placed.reviewId,placed);await authority.recordHold(placed.reviewId);
  time+=120000;
  assert.deepEqual(await authority.eraseExpired(),{dryRun:true,count:0});
  const released={...placed,reviewId:ref('review'),action:'release',placementReviewId:placed.reviewId,reviewedAt:time,expiresAt:time+10000};
  reviews.set(released.reviewId,released);await authority.recordHold(released.reviewId);
  assert.deepEqual(await authority.eraseExpired(),{dryRun:true,count:1});
  await assert.rejects(authority.eraseExpired({dryRun:false}),/forbidden/);
  await assert.rejects(provider.read({grantId,purpose:'transaction',fields:['firstName']}),/forbidden/);
  const row=db.prepare('SELECT revoked_at,snapshot_json,erased_at FROM consumer_data_grants WHERE id=?').get(grantId);
  assert.equal(row.revoked_at,start);assert.equal(row.erased_at,null);assert.ok(row.snapshot_json);
  const own=JSON.stringify(await account.overview());
  for(const id of [placed.holdId,placed.actorId,placed.reviewId,released.reviewId]) assert.ok(!own.includes(id));
});
