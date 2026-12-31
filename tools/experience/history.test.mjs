import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { d1 } from '../../services/leads/test/_d1.mjs';
import { buildSeedSql } from '../greenput/seed-all-domains.mjs';
import { createTenantSiteWorker } from '../../services/tenant-site/src/index.js';
import { signOwnerSession,OWNER_SESSION_COOKIE } from '../../libs/basenative/src/index.js';
import { delivery, sourceStatement, eventStatement } from './record.mjs';

const envelope = JSON.parse(readFileSync(process.env.EI_FILE,'utf8'));
const {snapshot:s}=envelope;
const sql = readFileSync('tools/experience/portfolio.sql','utf8');
const uuid='12345678-abcd-abcd-abcd-123456789012';
const item={version:uuid,deployment:uuid,smoke:'passed',status:'verified',moduleSha256:'b'.repeat(64)};
const record={schema:1,source:s.source,mode:'production',recordedAt:'2026-12-31T01:26:16Z',
  run:'12',promotion:'123',attempt:'1',targets:{'gp-tenant-site':item}};
const proof={source:s.source,scope:'tenant-production-offline',schemaVersion:1,sha256:item.moduleSha256,
  run:'12',attempt:'1',total:66,screenshots:132};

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
  for(const [query,match] of [
    ['',/layouts per domain/],['?view=history',/Retained revisions/],
    ['?view=delivery',/Verified deployments/],['?view=code',/Matching blocks/],
    ['?site=t4bs',/play\.t4bs\.com/],['?layer=layout',/Used by at least two domains/],
    ['?definition=primitive:kit/bnField',/Observed consumers/],
    ['?site=greenput&route=greenput.com/',/lead-capture-form/],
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
