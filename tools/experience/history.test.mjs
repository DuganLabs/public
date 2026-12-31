import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { d1 } from '../../services/leads/test/_d1.mjs';
import { buildSeedSql } from '../greenput/seed-all-domains.mjs';
import { createTenantSiteWorker } from '../../services/tenant-site/src/index.js';
import { signOwnerSession,OWNER_SESSION_COOKIE } from '../../libs/basenative/src/index.js';
import { delivery, sourceStatement, eventStatement, recover, queryD1 } from './record.mjs';

const envelope = JSON.parse(readFileSync(process.env.EI_FILE,'utf8'));
const {snapshot:s}=envelope;
const sql = readFileSync('tools/experience/portfolio.sql','utf8');
const uuid='12345678-abcd-abcd-abcd-123456789012';
const item={version:uuid,deployment:uuid,smoke:'passed',status:'verified',moduleSha256:'b'.repeat(64)};
const record={schema:1,source:s.source,mode:'production',recordedAt:'2026-12-31T01:26:16Z',
  run:'12',promotion:'123',attempt:'1',targets:{'gp-tenant-site':item}};
const proof={source:s.source,scope:'tenant-production-offline',schemaVersion:1,sha256:item.moduleSha256,
  run:'12',attempt:'1',total:66,screenshots:132};

test('reconcile an absent successful retry without changing the earlier failure or inferring past content',async t=>{
  const {db}=d1();
  t.after(()=>db.close());
  db.exec(buildSeedSql());
  db.exec(sql);
  const time='2026-12-31T01:21:03Z';
  const query=({sql,params})=>db.prepare(sql).all(...params);
  const failure=delivery({...record,promotion:'122',targets:{'gp-tenant-site':{status:'failed'}}},time);
  query(eventStatement(failure));
  const owner={id:23459839};
  const run={id:123,head_sha:s.source,head_branch:'main',head_repository:{full_name:'DuganLabs/public'},
    path:'.github/workflows/promote.yml',run_attempt:1,actor:owner,triggering_actor:owner,event:'workflow_dispatch',conclusion:'success'};
  const api=async path=>{
    if(path.startsWith('actions/workflows/')) return {workflow_runs:[{...run,id:124,actor:{id:1}},run,{...run,id:122}]};
    if(path==='actions/runs/123/attempts/1/jobs') return {jobs:[{name:'promote',head_sha:s.source,
      steps:[{name:'Record approved portfolio evidence',conclusion:'failure'}]}]};
    if(path.startsWith('actions/runs?event=push')) return {total_count:1,workflow_runs:[{...run,id:12,
      event:'push',path:'.github/workflows/ci.yml',head_commit:{timestamp:time}}]};
    if(path.startsWith('actions/runs/12/jobs')) return {jobs:[],total_count:0};
    assert.fail('Unexpected lookup '+path);
  };
  let calls=0;
  const archive=async (id,name,file)=>{
    calls++;
    if(file==='receipt.json') return proof;
    assert.deepEqual([id,name,file],[123,'release-promote-123-1','release.json']);
    return {...record,buildAttempt:1};
  };
  await assert.rejects(recover(query,api,async()=>({...record,promotion:'122',buildAttempt:1})));
  await recover(query,api,archive);
  await recover(query,api,archive);
  assert.equal(calls,2);
  const rows=db.prepare('SELECT payload FROM ei_receipt ORDER BY event_id').all().map(r=>JSON.parse(r.payload));
  assert.deepEqual(rows.map(r=>r.items[0].status),['failed','verified']);
  assert.equal(rows[1].content,undefined);
  assert.equal(rows[1].items[0].synthetic.journeys,66);
  assert.equal(rows[1].items[0].deployment,item.deployment);
});

test('bounded D1 retry after ambiguous network result preserves exact statement and stops on denial',async()=>{
  const statement=eventStatement(delivery(record,s.committedAt,proof));
  const env={CLOUDFLARE_ACCOUNT_ID:'a'.repeat(32)};
  let calls=0;
  const request=async (_,options)=>{
    assert.equal(options.body,JSON.stringify(statement));
    calls++;
    if(calls===1) throw Error('lost response');
    if(calls===2) return Response.json({},{status:503});
    return Response.json({result:[{success:true,results:[]}]});
  };
  assert.deepEqual(await queryD1(statement,request,async()=>{},env),[]);
  assert.equal(calls,3);
  await assert.rejects(queryD1(statement,async()=>{calls++;return Response.json({},{status:403});},async()=>{},env));
  assert.equal(calls,4);
});

test('queue, green build, timestamp, deployment, failure and synthetic evidence remain distinct',()=>{
  const project=(target=item,data=proof)=>delivery({...record,targets:{'gp-tenant-site':target}},
    '2026-12-31T01:21:03Z',data).items[0];
  assert.equal(project().leadSeconds,313);
  assert.equal(project().synthetic.journeys,66);
  assert.equal(project(item,{...proof,run:'42'}).synthetic,undefined);
  assert.equal(project(item,{...proof,sha256:'a'.repeat(64)}).synthetic,undefined);
  for(const row of [{...item,version:null},{...item,smoke:'failed'},{status:'queued'},{status:'failed'},{status:'held'}]){
    assert.equal(project(row).leadSeconds,undefined);
    assert.equal(project(row).deployment,undefined);
  }
  assert.throws(()=>delivery({...record,mode:'staging'}));
  assert.throws(()=>sourceStatement({...envelope,digest:'a'.repeat(64)},s.source));
});

test('isolated migration, owner-only portfolio, history, graph and immutable replay',async t=>{
  const {db,DB}=d1();
  t.after(()=>db.close());
  db.exec(buildSeedSql());
  const worker=createTenantSiteWorker();
  const env={DB,OWNER_AUTH_SECRET:crypto.randomUUID(),OWNER_EMAILS:'owner@example.com',TEST_OWNER_EMAILS:'read@example.com'};
  const token=await signOwnerSession(env.OWNER_EMAILS,env.OWNER_AUTH_SECRET);
  const reader=await signOwnerSession(env.TEST_OWNER_EMAILS,env.OWNER_AUTH_SECRET);
  const request=(path,auth=token,method='GET',host='private.duganlabs.com')=>
    worker.fetch(new Request('https://'+host+path,{method,headers:auth?{cookie:OWNER_SESSION_COOKIE+'='+auth}:{}}),env);
  const root='/pm/ei';
  assert.equal((await request(root,null)).status,302);
  assert.equal((await request(root,reader)).status,404);
  assert.equal((await request(root,token,'POST')).status,405);
  assert.equal((await request(root)).status,503);
  assert.match(await (await request('/pm')).text(),/href="\/pm\/ei"/);
  assert.doesNotMatch(await (await request('/pm',reader)).text(),/href="\/pm\/ei"/);
  db.exec(sql);
  db.exec(sql);
  assert.match(await (await request(root)).text(),/Awaiting/);
  const write=({sql,params})=>db.prepare(sql).run(...params);
  const source=sourceStatement(envelope,s.source);
  const event=eventStatement(delivery(record,s.committedAt,proof));
  for(const statement of [source,event]){
    assert.equal(write(statement).changes,1);
    assert.equal(write(statement).changes,0);
  }
  assert.equal(JSON.parse(db.prepare('SELECT payload FROM ei_receipt').get().payload).content.duganlabs,1);
  const changed={...s,graph:{projects:0}};
  const digest=createHash('sha256').update(JSON.stringify(changed)).digest('hex');
  assert.throws(()=>write(sourceStatement({snapshot:changed,digest},s.source)),/immutable/);
  assert.throws(()=>db.exec('DELETE FROM ei_receipt'),/immutable/);
  assert.throws(()=>write(eventStatement(delivery({...record,targets:{}},s.committedAt))),/immutable/);
  assert.equal(await (await request(root,token,'HEAD')).text(),'');
  assert.equal((await request(root+'?site=duganlabs&site=greenput')).status,404);
  assert.equal((await request(root+'?site=other')).status,404);
  assert.equal((await request(root+'?revision='+'f'.repeat(40))).status,404);
  // A later verified deployment must never be attached to an earlier hold.
  const heldSource='d'.repeat(40);
  const retained={...s,source:heldSource,committedAt:'2025-01-01T00:00:00Z'};
  write(sourceStatement({snapshot:retained,digest:createHash('sha256').update(JSON.stringify(retained)).digest('hex')},heldSource));
  write(eventStatement(delivery({...record,source:heldSource,promotion:'122',targets:{'gp-tenant-site':{status:'held'}}},retained.committedAt)));
  const pinned=root+'?revision='+heldSource;
  const deliveryPage=await (await request(pinned+'&view=delivery')).text();
  assert.match(deliveryPage,/gp-tenant-site · held/);
  assert.ok(!deliveryPage.includes(uuid),'a historical delivery view included another revision’s deployment');
  const route='&site=greenput&route=greenput.com/';
  const before=await (await request(pinned+route)).text();
  assert.ok(before.includes('view=delivery&amp;revision='+heldSource));
  assert.match(before,/gp-tenant-site · held/);
  assert.ok(!before.includes(uuid));
  const after=await (await request(root+'?revision='+s.source+route)).text();
  assert.ok(after.includes(uuid));
  assert.match(after,/gp-tenant-site · verified/);
  assert.match(after,/token:kit/);
  assert.match(await (await request(root+'?view=delivery')).text(),/gp-tenant-site · held/);
  for(const [query,match] of [
    ['',/layouts per domain/],['?view=history',/Retained revisions/],
    ['?view=delivery',/Verified deployments/],['?view=code',/Matching blocks/],
    ['?site=t4bs',/play\.t4bs\.com/],['?layer=layout',/Used by at least two domains/],
    ['?definition=primitive:kit/bnField',/Observed consumers/],
    ['?site=greenput&route=greenput.com/',/lead-capture-form/],
    ['?issue=layout.responsive-records',/53016918331/],
    ['?issue=control.dual-picker',/52878470153/],['?view=regressions',/Regression history/],
  ]){
    const response=await request(root+query);
    assert.equal(response.status,200,query);
    assert.match(response.headers.get('cache-control'),/private, no-store/);
    const body=await response.text();
    assert.ok(match.test(body),query);
    assert.ok(!body.includes('owner@example.com'));
  }
});
