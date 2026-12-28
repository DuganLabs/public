import test from 'node:test';
import assert from 'node:assert/strict';
import { fixture, path } from './_grant-review.mjs';

function counts(body, values) {
  for (const [name, value] of Object.entries(values)) {
    assert.match(body,new RegExp(name + '[\\s\\S]{0,180}<strong>' + value + '</strong>'), name);
  }
}

test('exact owner and canonical admin gate before the aggregate projection, default-off and no writes', async t => {
  const { env, get, run, owner, signed, queries, serviceCalls }=await fixture(t);
  delete env.GREENPUT_GRANT_REVIEW_ENABLED;
  assert.equal((await get()).status,404);
  env.GREENPUT_GRANT_REVIEW_ENABLED='true';
  assert.equal((await get(path,'')).status,303);
  assert.equal((await get(path,'')).headers.get('location'),'/login?next=%2Fgrant-review');
  assert.equal((await get(path,await signed('other@example.test'))).status,403);
  assert.equal((await get(path,await signed('reader@example.test'))).status,403);
  for(const host of ['admin.basenative.com','app.greenput.com','greenput.com','admin.greenput.com:8443']){
    const res=await get(host+'/grant-review');
    assert.notEqual(res.status,200);
    assert.doesNotMatch(await res.text(),/Grant activity/);
  }
  assert.equal((await get(path+'?workspace=north')).status,404);
  for(const method of ['POST','PUT','PATCH','DELETE'])assert.equal((await run(path,{method,headers:{cookie:owner}})).status,405);
  env.ALLOW_PREVIEW_HOST='true';
  assert.notEqual((await get()).status,200);
  delete env.ALLOW_PREVIEW_HOST;
  assert.equal(queries(),0);
  assert.equal(serviceCalls(),0);
  const home=await get('admin.greenput.com/');
  assert.equal(home.status,200);
  assert.match(await home.text(),/href="\/grant-review"/);
});

test('aggregate-only scoped event counts include earlier same-workspace revocations and repeated-minute denials', async t=>{
  const { get, run, owner, data, event, projected, queries, serviceCalls }=await fixture(t);
  const now=Date.now(), minute=Math.floor(now/60000)*60000-120000;
  event('grant',minute);
  event('revoke',now-25*3600000); // earlier revocation still bounds today's read
  event('read',minute+1000);
  event('grant',minute,'second-grant');
  event('revoke',minute+2000,'second-grant');
  event('deny',minute+3000);
  event('deny',minute+4000);
  event('deny',minute+60000);
  event('rate_limit',minute+5000);
  event('read',minute+6000,'third-grant');
  event('revoke',minute-1000,'third-grant','south'); // not same workspace
  event('read',minute+7000,'private-unmapped-marker','south');
  event('deny',now+60000); // future excluded
  event('read',now-26*3600000); // old access excluded
  const before=data.prepare('SELECT total_changes() AS n').get().n;
  const res=await get();
  assert.equal(res.status,200);
  assert.match(res.headers.get('cache-control'),/private, no-store/);
  assert.match(res.headers.get('x-robots-tag'),/noindex/);
  assert.equal(res.headers.get('set-cookie'),null);
  const body=await res.text();
  counts(body,{'Reads after recorded revocation':'1','Minutes with repeated denials per workspace':'1',
    'Attempts blocked by rate limits':'1','Authorized reads':'2','Denied attempts':'3','Grants issued':'2',
    'Grants revoked':'1','Mapped first-party workspaces':'1'});
  assert.match(body,/Review the sequence of reads and revocations/);
  assert.doesNotMatch(body,/private-grant-marker|private-actor-marker|private-field-marker|private-unmapped-marker|owner@example.test|<form|<script|<button/);
  assert.deepEqual(Object.keys(projected[0]).sort(),['after_revoke','covered','denied','issued','reads','repeats','revoked','throttled']);
  assert.ok(Object.values(projected[0]).every(Number.isSafeInteger));
  assert.equal(queries(),1);
  assert.equal(data.prepare('SELECT total_changes() AS n').get().n,before);
  const head=await run(path,{method:'HEAD',headers:{cookie:owner}});
  assert.equal(head.status,200);
  assert.equal(await head.text(),'');
  assert.equal(serviceCalls(),0);
});

test('unknown data is never rendered as zero; known empty logs do not claim safety',async t=>{
  const { env, get, binding }=await fixture(t);
  const good=await get();
  assert.equal(good.status,200);
  assert.match(await good.text(),/No access attempts were recorded. Access risk is unknown/);
  for(const workspace of [undefined,{}, {hipowerinc:'south'}, {hipowerinc:'not-present'}, {hipowerinc:'bad value'}, {hipowerinc:'north',greenput:'north'}]){
    env.TENANT_WORKSPACES=workspace;
    const res=await get();assert.equal(res.status,503);
    const body=await res.text();
    assert.match(body,/The event log or the configured workspace scope could not be verified/);
    counts(body,{'Authorized reads':'Unknown','Mapped first-party workspaces':'Unknown'});
  }
  env.TENANT_WORKSPACES={hipowerinc:'north'};
  for(const db of [undefined,env.DB,{prepare(){throw new Error('missing schema');}},
    { prepare(){ return { bind(){return {first:async()=>({covered:1,issued:0,revoked:0,reads:1,denied:0,throttled:0,repeats:0,after_revoke:2})};} };} }]){
    env.GREENPUT_DB=db;
    const res=await get();assert.equal(res.status,503);
    assert.match(await res.text(),/Unknown/);
  }
  env.GREENPUT_DB=binding;
  assert.equal((await get()).status,200);
});
