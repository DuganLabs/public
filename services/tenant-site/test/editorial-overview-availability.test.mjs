import test from 'node:test';
import assert from 'node:assert/strict';
import { articleAvailability } from '@duganlabs/greenput/editorial-collections';
import { articleOverviewFixture, availability, boundary, counts } from './_editorial-overview.mjs';

for(const site of ['boxsized','visitnorthwood','warrenmd','warrendugan'])test('verified article mix and next release count reflect exact '+site+' marketing revision',async t=>{
  const clock=t.mock.method(Date,'now',()=>boundary-120000),x=await articleOverviewFixture(t,site);
  assert.match(await x.report(),/Articles stay offline/);assert.deepEqual(availability(await x.report()),{});await x.launch();
  const before=x.db.prepare('SELECT total_changes() AS count').get().count;
  const report=await x.report();assert.deepEqual(availability(report),counts);assert.match(report,/2099-05-17 09:30 UTC/);assert.doesNotMatch(report,/Private synthetic article|Synthetic owner|example.org\/synthetic|Never expose the body|<script|<form/);assert.equal(x.db.prepare('SELECT total_changes() AS count').get().count,before);
  assert.equal((await x.send('hold',{slug:'listed'},x.editor+'/articles')).status,303);assert.deepEqual(availability(await x.report()),counts);
  await x.publish();assert.deepEqual(availability(await x.report()),{...counts,'Readable now':1,'Listed now':0,'On hold':2});assert.equal((await x.run(x.domain+'/articles/listed')).status,404);
  assert.equal((await x.send('rollback',{version:x.version})).status,303);assert.deepEqual(availability(await x.report()),counts);
  clock.mock.mockImplementation(()=>boundary);const released=await x.report();assert.deepEqual(availability(released),{...counts,'Readable now':3,'Listed now':2,Scheduled:1});assert.match(released,/2099-06-01 09:00 UTC/);
  assert.equal((await x.send('pause')).status,303);assert.deepEqual(availability(await x.report()),{});await x.launch();assert.equal(availability(await x.report()).Scheduled,1);
  const allBefore=x.calls.length;const head=await x.run(x.path,{method:'HEAD',headers:{cookie:x.owner}});assert.equal(head.status,200);assert.equal(head.body,null);assert.equal(x.calls.length,allBefore);
});

test('invalid credit is withheld independently, stale read and corrupt active evidence never show false zeroes',async t=>{
  t.mock.method(Date,'now',()=>boundary-120000);const x=await articleOverviewFixture(t,'warrenmd');await x.launch();
  const tenant=x.db.prepare('SELECT id FROM tenants WHERE slug=?').get(x.site).id;
  const raw=x.db.prepare('SELECT manifest_json FROM tenant_site_configs WHERE tenant_id=? AND version=?').get(tenant,x.version).manifest_json;
  const changed=JSON.parse(raw);changed.pages.find(p=>p.path==='/articles/listed').sections[0].props.authorSlug='missing-profile';
  const imported=JSON.stringify(changed),hash=Buffer.from(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(imported))).toString('hex');
  const importRow=(version,manifest,sha)=>x.db.prepare("INSERT INTO tenant_site_configs(tenant_id,version,status,manifest_json,manifest_sha256,published_at) VALUES(?,?,'archived',?,?,'2099-05-17T09:29:00Z')").run(tenant,version,manifest,sha);
  const active=version=>x.db.prepare('UPDATE tenants SET marketing_version=?,site_generation=site_generation+1 WHERE id=?').run(version,tenant);
  importRow(x.version+1,imported,hash);active(x.version+1);
  const report=await x.report();assert.deepEqual(availability(report),{...counts,'Readable now':1,'Listed now':0,'Withheld from discovery or reading':1});assert.equal((await x.run(x.domain+'/articles/listed')).status,404);assert.equal((await x.run(x.domain+'/articles/direct')).status,200);assert.doesNotMatch(report,/missing-profile|example.org\/synthetic/);
  const db=x.env.DB;let reads=0;
  x.env.DB={...db,prepare(sql){const statement=db.prepare(sql);if(!sql.startsWith('SELECT t.site_generation,c.version,c.manifest_json,c.manifest_sha256'))return statement;return{...statement,bind(...args){const bound=statement.bind(...args);return{...bound,async first(){if(++reads===2)x.db.prepare('UPDATE tenants SET site_generation=site_generation+1 WHERE id=?').run(tenant);return bound.first();}};}};}};
  const stale=await x.report();assert.equal(reads,2);assert.match(stale,/Article counts are unavailable/);assert.deepEqual(availability(stale),{});
  x.env.DB=db;importRow(x.version+2,raw,'0'.repeat(64));active(x.version+2);
  const corrupted=await x.report();assert.match(corrupted,/Article counts are unavailable/);assert.deepEqual(availability(corrupted),{});assert.match(corrupted,/Marketing release/);
  // A duplicate or multi-section imported article cannot authorize a partial report.
  const malformed=JSON.parse(raw);malformed.pages.find(p=>p.path==='/articles/listed').sections.push({type:'hero',id:'extra',props:{headline:'Untrusted'}});assert.equal(articleAvailability(malformed),null);
});
