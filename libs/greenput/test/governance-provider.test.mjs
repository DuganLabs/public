import test from 'node:test';
import assert from 'node:assert/strict';
import { createGovernance, providerGrantsReader } from '../src/governance.js';
import { TENANT_EXPERIENCES } from '../src/experiences.js';
import { fixture, seedAccountJobs, start, workspaceId } from './governance-fixture.mjs';

const source = 'hipowerinc';
const tenant = TENANT_EXPERIENCES[source];
const principal = { subject:'mapped-primary', owner:true, verified:true,
  memberships:[{siteId:source, role:'owner',active:true}] };
function setup(t) {
  const state = fixture(t);
  const { db, env } = state;
  db.exec("UPDATE consumer_data_businesses SET source='hipowerinc' WHERE workspace_id='north'; UPDATE users SET email_verified_at='2026-01-01' WHERE id='north-admin'");
  Object.assign(env,{GREENPUT_OWNER_ID:principal.subject,TENANT_WORKSPACES:{hipowerinc:workspaceId},
    GREENPUT_PROVIDER_OPERATOR:{subject:principal.subject,actorId:'north-admin',workspaceId}});
  const scope = {tenant,registry:TENANT_EXPERIENCES,principal,now:()=>start};
  const reader = () => providerGrantsReader(env,scope);
  return {...state,scope,reader};
}
const select = (grantId,fields=['firstName']) => ({grantId,purpose:'quote',fields});
const quote = { policyId:'quote',version:'v1',fields:['firstName','email'] };
const keep = { policyId:'keep',version:'v1',fields:['firstName'],jobId:'job' };
const ref = prefix => prefix + '_' + crypto.randomUUID().replaceAll('-','');

test('provider core is unavailable unless the exact mapped primary owner and verified business operator are eligible', async t => {
  const {env,scope,reader,db} = setup(t);
  assert.throws(reader,/forbidden/);
  env.GREENPUT_PROVIDER_GRANTS_ENABLED='true';
  await reader().authorize();
  for (const candidate of [{...scope,principal:{...principal,owner:false}},{...scope,principal:{...principal,subject:'other'}},
    {...scope,tenant:TENANT_EXPERIENCES.greenput},{...scope,registry:{...TENANT_EXPERIENCES}}]) {
    assert.throws(()=>providerGrantsReader(env,candidate),/forbidden/);
  }
  const original=env.GREENPUT_PROVIDER_OPERATOR;
  for(const operator of [{...original,subject:'other'},{...original,workspaceId:'south'}]) {
    env.GREENPUT_PROVIDER_OPERATOR=operator;assert.throws(reader,/forbidden/);
  }
  env.GREENPUT_PROVIDER_OPERATOR=original;
  env.ALLOW_PREVIEW_HOST='true';assert.throws(reader,/forbidden/);delete env.ALLOW_PREVIEW_HOST;
  const distinct=env.GREENPUT_DB;env.HOUSEHOLD_DB=distinct;assert.throws(reader,/business-unavailable/);delete env.HOUSEHOLD_DB;
  db.exec("UPDATE users SET email_verified_at=NULL WHERE id='north-admin'");await assert.rejects(reader().authorize(),/forbidden/);
  db.exec("UPDATE users SET email_verified_at='2026-01-01',role='tech' WHERE id='north-admin'");await assert.rejects(reader().authorize(),/forbidden/);
});

test('ordinary grant field selection, revocation and denial audit are scoped and contain no profile values', async t => {
  const {account,reader,env,db} = setup(t);
  env.GREENPUT_PROVIDER_GRANTS_ENABLED='true';
  const {grantId}=await account.grant(quote);
  const provider=reader();
  assert.deepEqual(await provider.review(grantId),{purpose:'quote',fields:['firstName','email'],expiresAt:start+90000});
  assert.deepEqual(await provider.read(select(grantId)),{firstName:'First'});
  for (const request of [select(grantId,['phone']),{...select(grantId),purpose:'warranty'},{...select(grantId),operation:'export'}]) {
    await assert.rejects(provider.read(request),/forbidden/);
  }
  const held=await account.grant(keep);
  await assert.rejects(provider.review(held.grantId),/forbidden/);
  await assert.rejects(provider.read({grantId:held.grantId,purpose:'transaction',fields:['firstName']}),/forbidden/);
  await account.revoke(grantId);
  await assert.rejects(provider.read(select(grantId)),/forbidden/);
  await assert.rejects(provider.review(grantId),/forbidden/);
  const events=db.prepare("SELECT actor_id,action,fields_json FROM consumer_data_events WHERE actor_id='north-admin' ORDER BY rowid").all();
  assert.deepEqual(events.map(row=>row.action),['read','deny','deny','deny','deny','deny']);
  assert.doesNotMatch(JSON.stringify(events),/First|example\.com|pending/);
});

test('the grant transaction explicitly selects one eligible completed job and stores only requested fields', async t => {
  const {account,db}=setup(t);
  const policy=(await account.overview()).policies.find(row=>row.policyId==='keep');
  assert.deepEqual(policy.eligibleJobs.map(row=>row.jobId),['job']);
  await assert.rejects(account.grant({...keep,jobId:null}),/job-required/);
  await assert.rejects(account.grant({...keep,jobId:'missing'}),/forbidden/);
  db.exec("UPDATE jobs SET actual_end='2026-01-01T12:01:00Z' WHERE id='job'");
  assert.deepEqual((await account.overview()).policies.find(row=>row.policyId==='keep').eligibleJobs,[]);
  await assert.rejects(account.grant(keep),/forbidden/);
  db.exec("UPDATE jobs SET actual_end='2026-01-01T11:59:00Z' WHERE id='job'");
  const {grantId,retainUntil} = await account.grant(keep);
  assert.equal(retainUntil,start+120000);
  const row=db.prepare('SELECT job_id,trigger_at,fields_json,snapshot_json FROM consumer_data_grants WHERE id=?').get(grantId);
  assert.equal(row.job_id,'job');assert.equal(row.trigger_at,start-60000);
  assert.deepEqual(JSON.parse(row.fields_json),['firstName']);assert.deepEqual(JSON.parse(row.snapshot_json),{firstName:'First'});
});

test('reviewed hold release cannot restore access; retention remains dry-run only', async t => {
  const {db,env,account,reader}=setup(t);
  env.GREENPUT_PROVIDER_GRANTS_ENABLED='true';
  const {grantId}=await account.grant(keep);await account.revoke(grantId);
  let time=start;
  const evidence=new Map();
  const service=createGovernance({db:env.GREENPUT_DB,leads:env.LEADS,now:()=>time,resolveHoldReview:id=>evidence.get(id)});
  const review={approved:true,reviewId:ref('review'),actorId:ref('operator'),action:'place',holdId:ref('hold'),grantId,
    workspaceId,tenantId:1,contractorId:1,jurisdiction:'fixture',policyVersion:'v1',trigger:'fixture',retainUntil:null,reviewedAt:time,expiresAt:time+10000};
  evidence.set(review.reviewId,review);await service.recordHold(review.reviewId);
  time+=120000;
  assert.deepEqual(await service.eraseExpired(),{dryRun:true,count:0});
  const release={...review,reviewId:ref('review'),action:'release',placementReviewId:review.reviewId,reviewedAt:time,expiresAt:time+10000};
  evidence.set(release.reviewId,release);await service.recordHold(release.reviewId);
  assert.deepEqual(await service.eraseExpired(),{dryRun:true,count:1});
  await assert.rejects(service.eraseExpired({dryRun:false}),/forbidden/);
  await assert.rejects(reader().read({grantId,purpose:'transaction',fields:['firstName']}),/forbidden/);
  const row=db.prepare('SELECT revoked_at,snapshot_json,erased_at FROM consumer_data_grants WHERE id=?').get(grantId);
  assert.equal(row.revoked_at,start);assert.equal(row.erased_at,null);assert.ok(row.snapshot_json);
});

test('membership, link and revocation changes during terms verification deny before profile projection', async t => {
  for (const change of ['member','link','revocation']) {
    await t.test(change, async t => {
      const {account,reader,env,db} = setup(t);
      env.GREENPUT_PROVIDER_GRANTS_ENABLED='true';
      const {grantId}=await account.grant(quote);
      const provider=reader();
      await provider.review(grantId);
      const fetch=env.LEADS.fetch;
      env.LEADS.fetch=async (...args)=>{
        const response=await fetch(...args);
        if(change==='member') db.exec("UPDATE users SET email_verified_at=NULL WHERE id='north-admin'");
        else if(change==='link') db.exec("DELETE FROM consumer_provider_links WHERE id='link-n'");
        else db.prepare('UPDATE consumer_data_grants SET revoked_at=? WHERE id=?').run(start,grantId);
        return response;
      };
      await assert.rejects(provider.read(select(grantId)),/forbidden/);
      assert.equal(db.prepare("SELECT action FROM consumer_data_events WHERE actor_id='north-admin' ORDER BY rowid DESC LIMIT 1").get().action,'deny');
    });
  }
});

test('a completed job that changes between selection and grant insert cannot set a stale retention deadline', async t => {
  const {account,env,db}=setup(t);
  const batch=env.GREENPUT_DB.batch;
  env.GREENPUT_DB.batch=async operations=>{
    db.exec("UPDATE jobs SET actual_end='2026-01-01T11:58:00Z' WHERE id='job'");
    return batch(operations);
  };
  await assert.rejects(account.grant(keep),/forbidden/);
  assert.equal(db.prepare('SELECT count(*) n FROM consumer_data_grants').get().n,0);
  assert.equal(db.prepare('SELECT count(*) n FROM consumer_data_events').get().n,0);
});
test('retained job choices omit foreign work, future completions and elapsed windows', async t=>{
  const {account,db,tick}=setup(t);
  seedAccountJobs(t,db);
  tick(Date.now()-start);
  const policy=(await account.overview()).policies.find(row=>row.policyId==='keep');
  assert.deepEqual(policy.eligibleJobs.map(row=>row.jobId).sort(),['recent','settled']);
  for (const jobId of ['foreign','upcoming','future','elapsed']) await assert.rejects(account.grant({...keep,jobId}),/forbidden/);
  assert.equal(db.prepare('SELECT count(*) n FROM consumer_data_grants').get().n,0);
});

test('a stale scoped reader cannot survive an opt-out or primary operator remapping; rate limits are audited', async t=>{
  const {account,reader,env,db}=setup(t);
  env.GREENPUT_PROVIDER_GRANTS_ENABLED='true';
  const provider=reader();const {grantId}=await account.grant(quote);
  db.exec("UPDATE consumer_data_businesses SET access_limit_per_minute=1 WHERE workspace_id='north'");
  assert.deepEqual(await provider.read(select(grantId)),{firstName:'First'});
  await assert.rejects(provider.read(select(grantId)),/access-limit/);
  assert.equal(db.prepare("SELECT action FROM consumer_data_events WHERE actor_id='north-admin' ORDER BY rowid DESC LIMIT 1").get().action,'rate_limit');
  env.GREENPUT_PROVIDER_GRANTS_ENABLED='false';await assert.rejects(provider.review(grantId),/forbidden/);
  env.GREENPUT_PROVIDER_GRANTS_ENABLED='true';env.GREENPUT_PROVIDER_OPERATOR.actorId='north-tech';
  await assert.rejects(provider.read(select(grantId)),/forbidden/);
});
