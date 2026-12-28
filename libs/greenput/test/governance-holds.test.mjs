import test from 'node:test';
import assert from 'node:assert/strict';
import { createGovernance } from '../src/governance.js';
import { fixture, start, workspaceId } from './governance-fixture.mjs';
const keep={policyId:'keep',version:'v1',fields:['firstName'],jobId:'job'};
const ref=prefix=>prefix+'_'+crypto.randomUUID().replaceAll('-','');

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
  // An independent mandatory obligation is not released by the reviewed hold.
  db.prepare(`INSERT INTO consumer_data_obligations VALUES
    (?,?,'mandatory','fixture','fixture','v1','fixture',?,?,NULL,NULL)`)
    .run(ref('hold'),grantId,time,time+1000);
  assert.deepEqual(await authority.eraseExpired(),{dryRun:true,count:0});
  time+=1000;
  assert.deepEqual(await authority.eraseExpired(),{dryRun:true,count:1});
  assert.equal(db.prepare("SELECT released_at FROM consumer_data_obligations WHERE kind='mandatory'").get().released_at,null);
  await assert.rejects(authority.eraseExpired({dryRun:false}),/forbidden/);
  await assert.rejects(provider.read({grantId,purpose:'transaction',fields:['firstName']}),/forbidden/);
  const row=db.prepare('SELECT revoked_at,snapshot_json,erased_at FROM consumer_data_grants WHERE id=?').get(grantId);
  assert.equal(row.revoked_at,start);assert.equal(row.erased_at,null);assert.ok(row.snapshot_json);
  const own=JSON.stringify(await account.overview());
  for(const id of [placed.holdId,placed.actorId,placed.reviewId,released.reviewId]) assert.ok(!own.includes(id));
});
