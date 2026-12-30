import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { production, approve, applyReviewed, verifyRehearsal } from '../production-schema.mjs';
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
