import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { production, approve, applyReviewed, verifyRehearsal } from '../production-schema.mjs';
import { applyOwnerSchema } from '../owner-schema.mjs';
import { siteConnection } from '../site-connections.mjs';
import { applySites, siteSource } from '../site-schema.mjs';
import { applyPool } from '../pool-schema.mjs';
import { plan, account } from '../schema-rehearsal.mjs';
const source = execFileSync('git', ['rev-parse','HEAD'], {encoding:'utf8'}).trim();
test('060 and 061 require separate single-attempt main dispatches and a same-source rehearsal', () => {
  const env = { GITHUB_ACTIONS:'true', GITHUB_EVENT_NAME:'workflow_dispatch', GITHUB_RUN_ATTEMPT:'1',
    GITHUB_REPOSITORY:'DuganLabs/public', GITHUB_REF:'refs/heads/main', GITHUB_ACTOR_ID:'23459839',
    PRODUCTION_SCHEMA_APPROVAL:'rehearse-greenput-060-061', CLOUDFLARE_ACCOUNT_ID:account, RELEASE_SOURCE:source, GITHUB_SHA:source };
  const digest = 'sha256:' + '2'.repeat(64);
  const apply = {...env, PRODUCTION_SCHEMA_APPROVAL:'apply-greenput-060-061', REHEARSAL_RUN:'123', REHEARSAL_DIGEST:digest};
  const recheck = {...apply, PRODUCTION_SCHEMA_APPROVAL:'recheck-greenput-060-061'};
  assert.equal(approve(env), source);
  assert.equal(approve(apply), source);
  assert.equal(approve(recheck), source);
  assert.throws(() => approve({...recheck, REHEARSAL_RUN:''}));
  for (const mode of [env, apply, recheck]) {
    for (const bad of [{GITHUB_EVENT_NAME:'push'}, {GITHUB_ACTOR_ID:'42'}, {GITHUB_RUN_ATTEMPT:'2'}, {GITHUB_SHA:'different'}]) {
      assert.throws(() => approve({...mode, ...bad}));
    }
  }
  assert.throws(() => approve({...env, REHEARSAL_RUN:'123'}));
  assert.throws(() => approve({...apply, REHEARSAL_RUN:''}));
  assert.throws(() => approve({...apply, REHEARSAL_DIGEST:'not-a-digest'}));
  const run = { id:123, head_sha:source, head_branch:'main', actor:{id:23459839}, repository:{full_name:env.GITHUB_REPOSITORY},
    path:'.github/workflows/production-schema.yml', conclusion:'success', run_attempt:1, event:'workflow_dispatch',
    display_title:env.PRODUCTION_SCHEMA_APPROVAL+' · '+source };
  const artifact = { name:'pool-rehearsal-'+source, digest, expired:false };
  const evidence = { run, artifacts:[artifact], source, id:'123', digest, pool:true };
  verifyRehearsal(evidence);
  verifyRehearsal({...evidence,run:{...run,display_title:recheck.PRODUCTION_SCHEMA_APPROVAL+' · '+source}});
  for (const bad of [{id:456}, {head_sha:'different'}, {path:'other'}, {conclusion:'failure'}, {run_attempt:2}, {display_title:'other'}]) {
    assert.throws(() => verifyRehearsal({...evidence, run:{...run, ...bad}}));
  }
  for (const bad of [{name:'another-target'}, {expired:true}, {digest:'other'}]) {
    assert.throws(() => verifyRehearsal({...evidence, artifacts:[{...artifact, ...bad}]}));
  }
});
function fixtures() {
  const dbs=new Map(production.map(t=>[t.id,new DatabaseSync(':memory:')]));
  let writes=0;
  for(const t of production) for(const b of plan(t.contract,source).baseline) dbs.get(t.id).exec(b.sql);
  const request=async(t,method,path,body)=>{
    const db=dbs.get(t.id);
    if(method==='GET')return path?{bookmark:'synthetic-'+writes}:{uuid:t.id,name:t.name};
    if(body.sql.startsWith('SELECT '))return [{success:true,results:db.prepare(body.sql).all()}];
    writes++;db.exec(body.sql);return [{success:true,results:[]}];
  };
  return {dbs,request,writes:()=>writes};
}
test('schema-only application validates both exact ledgers and adds exactly fifteen migrations',async()=>{
  const {request,dbs,writes}=fixtures();
  const receipt={databases:{}};
  await applyReviewed({source,request,receipt});
  assert.equal(writes(),15);
  for(const t of production){
    assert.equal(receipt.databases[t.name].finalLedger.length,t.contract.count+t.contract.files.length);
    assert.equal(dbs.get(t.id).prepare('PRAGMA integrity_check').get().integrity_check,'ok');
  }
  await assert.rejects(applyReviewed({source,request,receipt:{databases:{}}}),/Unexpected production baseline/);
  assert.equal(writes(),15);
});
test('unexpected second DB ledger prevents any write in both databases',async()=>{
  const {dbs,request,writes}=fixtures();
  dbs.get(production[1].id).exec("INSERT INTO schema_migrations(name) VALUES ('unexpected')");
  await assert.rejects(applyReviewed({source,request,receipt:{databases:{}}}),/Unexpected production baseline/);
  assert.equal(writes(),0);
});
test('manual production requires explicit owner main dispatch, exact source and approval; unscoped push fails',()=>{
  const env={GITHUB_ACTIONS:'true',GITHUB_EVENT_NAME:'workflow_dispatch',GITHUB_REPOSITORY:'DuganLabs/public',GITHUB_REF:'refs/heads/main',GITHUB_ACTOR_ID:'23459839',PRODUCTION_SCHEMA_APPROVAL:'apply-reviewed-15-schema-only',CLOUDFLARE_ACCOUNT_ID:account,RELEASE_SOURCE:source,GITHUB_SHA:source};
  assert.equal(approve(env),source);
  for(const [key,bad] of Object.entries({GITHUB_EVENT_NAME:'push',GITHUB_ACTOR_ID:'42',GITHUB_REF:'refs/heads/branch',PRODUCTION_SCHEMA_APPROVAL:'hold',CLOUDFLARE_ACCOUNT_ID:'wrong',GITHUB_SHA:'a'.repeat(40)})) assert.throws(()=>approve({...env,[key]:bad}));
});

test('owner push must introduce the exact one-shot approval manifest; modified or repeated runs fail closed',()=>{
  const path='tools/deploy/reviewed-schema-approval-20261228.json';
  const env={GITHUB_ACTIONS:'true',GITHUB_EVENT_NAME:'push',GITHUB_REPOSITORY:'DuganLabs/public',GITHUB_REF:'refs/heads/main',GITHUB_ACTOR_ID:'23459839',PRODUCTION_SCHEMA_APPROVAL:'apply-reviewed-15-schema-only',CLOUDFLARE_ACCOUNT_ID:account,RELEASE_SOURCE:source,GITHUB_SHA:source,GITHUB_RUN_ATTEMPT:'1',APPROVAL_BEFORE:'b'.repeat(40)};
  const git=(cmd,...args)=>cmd==='rev-parse'?source:cmd==='diff'?path:cmd==='show'?readFileSync(path,'utf8'):'';
  assert.equal(approve(env,git),source);
  assert.throws(()=>approve({...env,GITHUB_RUN_ATTEMPT:'2'},git));
  assert.throws(()=>approve({...env,GITHUB_ACTOR_ID:'42'},git));
  assert.throws(()=>approve(env,(cmd,...args)=>cmd==='diff'?'':git(cmd,...args)),/newly added/);
  assert.throws(()=>approve(env,(cmd,...args)=>cmd==='show'?'{}':git(cmd,...args)),/manifest differs/);
});

test('site pair requires dedicated owner dispatch and an exact successful rehearsal',()=>{
  const id='123',digest='sha256:'+'3'.repeat(64);
  const env={GITHUB_ACTIONS:'true',GITHUB_EVENT_NAME:'workflow_dispatch',GITHUB_RUN_ATTEMPT:'1',
    GITHUB_REPOSITORY:'DuganLabs/public',GITHUB_REF:'refs/heads/main',GITHUB_ACTOR_ID:'23459839',
    PRODUCTION_SCHEMA_APPROVAL:'rehearse-sites-0028-062',CLOUDFLARE_ACCOUNT_ID:account,RELEASE_SOURCE:source,GITHUB_SHA:source};
  assert.equal(approve(env),source);
  const apply={...env,PRODUCTION_SCHEMA_APPROVAL:'apply-sites-0028-062',
    SITE_VERSIONS:['1','2','3'].map(n=>'00000000-0000-4000-8000-'+n.repeat(12)).join(','),REHEARSAL_RUN:id,REHEARSAL_DIGEST:digest};
  assert.equal(approve(apply),source);
  for(const bad of [{SITE_VERSIONS:''},{SITE_VERSIONS:'1,2,3'},{GITHUB_EVENT_NAME:'push'},{GITHUB_RUN_ATTEMPT:'2'},{GITHUB_ACTOR_ID:'2'},{REHEARSAL_RUN:''}])
    assert.throws(()=>approve({...apply,...bad}));
  const run={id:123,head_sha:source,head_branch:'main',actor:{id:23459839},repository:{full_name:env.GITHUB_REPOSITORY},
    path:'.github/workflows/production-schema.yml',conclusion:'success',run_attempt:1,event:'workflow_dispatch',
    display_title:env.PRODUCTION_SCHEMA_APPROVAL+' · '+source};
  const evidence={run,artifacts:[{name:'sites-rehearsal-'+source,digest,expired:false}],source,id,digest,sites:true};
  verifyRehearsal(evidence);
  const owner={...evidence,owner:true,run:{...run,display_title:'rehearse-owner-0029-066-067 · '+source},
    artifacts:[{name:'owner-rehearsal-'+source,digest,expired:false}]};
  verifyRehearsal(owner);
  assert.throws(()=>verifyRehearsal({...owner,owner:false}));
  assert.throws(()=>verifyRehearsal({...owner,run}));
  const activate={...apply,PRODUCTION_SCHEMA_APPROVAL:'apply-owner-0029-066-067'};
  assert.equal(approve(activate),source);
  assert.throws(()=>approve({...activate,REHEARSAL_RUN:''}));
  assert.throws(()=>approve({...activate,SITE_VERSIONS:''}));
  assert.equal(approve({...env,PRODUCTION_SCHEMA_APPROVAL:'rehearse-owner-0029-066-067'}),source);
  for(const bad of [{display_title:'rehearse-greenput-060-061 · '+source},{head_sha:'other'},{conclusion:'failure'}])
    assert.throws(()=>verifyRehearsal({...evidence,run:{...run,...bad}}));
});

test('site pair checks both ledgers, preserves triggers, starts empty and refuses partial or repeated writes',async t=>{
  const {dbs,request,writes}=fixtures();
  t.after(()=>{for(const db of dbs.values())db.close();});
  const receipt={databases:{}};
  await applyReviewed({source:siteSource,request,receipt});
  await applyPool({source:siteSource,target:production[1],request,receipt:{databases:{}}});
  const before=writes();
  const args={source,stores:production,request,receipt:{databases:{}}};
  const gp=dbs.get(production[1].id);
  gp.exec('SAVEPOINT drift;CREATE TABLE site_management_grants (id TEXT)');
  await assert.rejects(applySites(args),/Management schema mismatch/);
  gp.exec('ROLLBACK TO drift;RELEASE drift');
  assert.equal(writes(),before);
  await applySites(args);
  assert.equal(writes(),before+2);
  await assert.rejects(applySites(args),/Unexpected site migration ledger/);
  await applySites({...args,rehearsal:true});
  assert.equal(writes(),before+2);
  assert.equal(gp.prepare('SELECT COUNT(*) AS n FROM site_management_grants').get().n,0);
  await checkConnectionOrder(dbs);
  const start=writes();
  gp.exec('SAVEPOINT drift;CREATE TABLE vertical_service_proposals (id TEXT)');
  await assert.rejects(applyOwnerSchema(args),/Owner schema drift/);
  gp.exec('ROLLBACK TO drift; RELEASE drift');
  assert.equal(writes(),start);
  await applyOwnerSchema(args);
  assert.equal(writes(),start+2);
  await assert.rejects(applyOwnerSchema(args),/ledger/);
  await applyOwnerSchema({...args,rehearsal:true});
  assert.equal(writes(),start+2);
  assert.equal(gp.prepare('SELECT COUNT(*) AS n FROM site_management_grants').get().n,0);
  for(const db of dbs.values())assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check,'ok');
});

async function checkConnectionOrder(dbs) {
  const api={TARGET:'greenput-api',RUN_ID:'53010949758',PREVIOUS:'9f677b4c-4bc9-49f1-a041-be3d89f013e0',
    ARCHIVE:'ee5b6b99a95980fb28bc9237216ce1daae7c5458ef93a375135ce36ec8648bbe',SOURCE:siteSource,
    GITHUB_SHA:source,GITHUB_ACTOR_ID:'23459839',GITHUB_REF:'refs/heads/main',GITHUB_REPOSITORY:'DuganLabs/public',
    GITHUB_EVENT_NAME:'workflow_dispatch',GITHUB_RUN_ATTEMPT:'1',CLOUDFLARE_ACCOUNT_ID:account,
    GH_TOKEN:'fixture',CLOUDFLARE_API_TOKEN:'fixture',SITE_SCHEMA_RUN:'123',ENABLE_HIPOWER_RECEIPTS:'false'};
  const tenant={...api,TARGET:'gp-tenant-site',RUN_ID:'53010949892',PREVIOUS:'0fb0b572-87e2-42d0-b2d2-3f09da889073',
    ARCHIVE:'ae8eff5bf8b6c3f2d4552ac47a137b2868627c0405d7ea0a71a105def8191256'};
  const bindings=[];
  const read=async(url,init)=>{
    if(url.endsWith('/git/ref/heads/main'))return Response.json({object:{sha:source}});
    if(url.endsWith('/actions/runs/123'))return Response.json({id:123,path:'.github/workflows/production-schema.yml',
      head_sha:source,head_branch:'main',actor:{id:23459839},event:'workflow_dispatch',run_attempt:1,
      conclusion:'success',display_title:'apply-sites-0028-062 · '+source});
    const reply=result=>Response.json({success:true,result});
    if(init.method==='POST'){
      const sql=JSON.parse(init.body).sql;
      assert.match(sql,/^SELECT /);
      const db=dbs.get(url.split('/').at(-2));
      return reply([{success:true,meta:{changed_db:false},results:db.prepare(sql).all()}]);
    }
    const worker=url.includes('/greenput-api/')?api:tenant;
    if(url.endsWith('/deployments'))return reply({deployments:[{versions:[{percentage:100,version_id:worker.PREVIOUS}],
      annotations:{'workers/message':siteSource}}]});
    assert(url.endsWith('/versions/'+worker.PREVIOUS));
    return reply({annotations:{'workers/message':siteSource},resources:{bindings:worker===api?bindings:[]}});
  };
  for(const bad of [{GITHUB_EVENT_NAME:'workflow_run'},{GITHUB_ACTOR_ID:'1'},{ARCHIVE:'other'},{PREVIOUS:'other'}])
    await assert.rejects(siteConnection({...api,...bad},read));
  await assert.rejects(siteConnection(tenant,read),/directory first/);
  const first=await siteConnection(api,read);
  assert.equal(first.entrypoint,'SiteDirectory');
  bindings.push(first);
  await assert.rejects(siteConnection(api,read),/Unexpected serving/);
  assert.equal((await siteConnection(tenant,read)).entrypoint,'PublicationGrants');
  bindings.push({name:'TENANT_LAUNCH_SITE'});
  await assert.rejects(siteConnection(tenant,read),/Existing launch/);
}
