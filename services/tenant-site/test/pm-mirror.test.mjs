import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { importPmMirror, comparePmMirror } from '../src/pm-mirror.js';
const sql=readFileSync(new URL('../migrations/pm/0001-authority.sql',import.meta.url),'utf8');
const f=()=>{
 const db=new DatabaseSync(':memory:'); db.exec("PRAGMA foreign_keys=ON; CREATE TABLE tenants(id INTEGER PRIMARY KEY,slug TEXT UNIQUE); INSERT INTO tenants VALUES(1,'duganlabs'),(2,'other');"); db.exec(sql);
 // Local D1 counts writes performed by triggers as well as the event insert.
 const totalChanges = () => db.prepare('SELECT total_changes() AS n').get().n;
 const stmt = (sql, args = []) => ({
   bind: (...args) => stmt(sql, args),
   all: async () => ({ results: db.prepare(sql).all(...args) }),
   run: async () => {
     const before = totalChanges();
     db.prepare(sql).run(...args);
     return { success: true, meta: { changes: totalChanges() - before } };
   },
 });
 const DB={prepare:sql=>stmt(sql)};
 const boards=[{app:'greenput',pm:{app:'greenput',project:{backlog:[{id:'T1',title:'Example',status:'accepted',props:{after:'T2',priority:'P1',verify:'Expected outcome'}}]}}},{app:'duganlabs',pm:{app:'duganlabs',project:{backlog:[{id:'T2',title:'Plan',status:'done',props:{priority:'P0'}}]}}}];
 const context={tenant:{siteId:'duganlabs',domain:'duganlabs.com'},entry:{tenantId:1,slug:'duganlabs',hostname:'duganlabs.com',canonicalOrigin:'https://duganlabs.com',role:'public_apex',config:{tenantId:1,slug:'duganlabs',status:'published',manifest:{siteId:'duganlabs'}}},principal:{verified:true,owner:true,subject:'owner',memberships:[{active:true,siteId:'duganlabs',role:'owner'}]},ownerId:'owner',boards};
 const imp=(sourceSha,expectedVersion)=>importPmMirror(DB,context,{sourceSha,expectedVersion});
 const cmp=()=>comparePmMirror(DB,context);
 const counts=()=>['pm_authority','pm_task','pm_task_event'].map(t=>db.prepare('SELECT count(*) AS n FROM '+t).get().n);
 return {db,DB,context,imp,cmp,counts};
};
const A='a'.repeat(40),B='b'.repeat(40),C='c'.repeat(40);
test('a positive change count cannot substitute for the imported snapshot', async t => {
  const { db, DB, imp, counts } = f();
  t.after(() => db.close());
  const prepare = DB.prepare;
  DB.prepare = sql => sql.startsWith('INSERT INTO pm_task_event')
    ? { bind: () => ({ run: async () => ({ success: true, meta: { changes: 4 } }) }) }
    : prepare(sql);
  await assert.rejects(imp(A, 0), /import verification mismatch/);
  assert.deepEqual(counts(), [0, 0, 0]);
});
test('initial two project import, exact retry one immutable event, compare and stale',async t=>{const {db,context,imp,cmp,counts}=f(); t.after(()=>db.close()); assert.deepEqual(await cmp(),{state:'missing'}); const first=await imp(A,0);assert.equal(first.version,1);assert.equal(first.count,2);assert.deepEqual(counts(),[1,2,1]);assert.equal((await imp(A,0)).noOp,true);assert.deepEqual(counts(),[1,2,1]);assert.equal((await cmp()).state,'matching'); context.boards[0].pm.project.backlog[0].title='New title'; assert.equal((await cmp()).state,'stale'); await assert.rejects(imp(A,1),/same revision conflict/);await assert.rejects(imp(B,0),/stale import/);assert.deepEqual(counts(),[1,2,1]);assert.equal((await imp(B,1)).version,2);assert.equal((await cmp()).state,'matching');assert.deepEqual(counts(),[1,2,2]);await assert.rejects(imp(A,2),/already exists/);assert.deepEqual(counts(),[1,2,2]);});
test('immutable event and legacy-only mode; tampered row detected',async t=>{const {db,imp,cmp}=f();t.after(()=>db.close());await imp(A,0);assert.throws(()=>db.exec("UPDATE pm_task_event SET actor='x'"),/immutable/);assert.throws(()=>db.exec("DELETE FROM pm_task_event"),/immutable/);assert.throws(()=>db.exec("UPDATE pm_authority SET mode='d1'"),/CHECK/);db.exec("UPDATE pm_task SET definition_json=json_set(definition_json,'$.title','changed')");await assert.rejects(cmp(),/digest mismatch/);});
test('wrong principal, membership, tenant scope, invalid card and source all denied',async t=>{const {db,DB,context,imp,counts}=f();t.after(()=>db.close());const base=structuredClone(context);for (const principal of [{...base.principal,owner:false},{...base.principal,verified:false},{...base.principal,subject:'sibling'},{...base.principal,memberships:[{siteId:'other',active:true,role:'owner'}]}]) { await assert.rejects(importPmMirror(DB,{...context,principal},{sourceSha:A,expectedVersion:0}),/owner required/);await assert.rejects(comparePmMirror(DB,{...context,principal}),/owner required/); }const sibling={...context,entry:{...context.entry,tenantId:2,config:{...context.entry.config,tenantId:2}}};await assert.rejects(importPmMirror(DB,sibling,{sourceSha:A,expectedVersion:0}),/scope/);await assert.rejects(imp('badsha',0),/provenance/);context.boards[0].pm.project.backlog.push({...context.boards[0].pm.project.backlog[0]});await assert.rejects(imp(A,0),/task definition/);assert.deepEqual(counts(),[0,0,0]);});
test('competing import attempts require CAS; one succeeds, no partial rows',async t=>{const {db,imp,cmp,counts}=f();t.after(()=>db.close());const settled=await Promise.allSettled([imp(A,0),imp(B,0)]);assert.equal(settled.filter(r=>r.status==='fulfilled').length,1);assert.deepEqual(counts(),[1,2,1]);assert.equal((await cmp()).state,'matching');});
test('historical snapshot is retained after later import; includes empty board and all props',async t=>{const {db,context,imp,cmp}=f();t.after(()=>db.close());await imp(A,0);context.boards[0].pm.project.backlog=[];await imp(B,1);assert.equal((await cmp()).count,1);const events=db.prepare('SELECT snapshot_json FROM pm_task_event ORDER BY new_version').all();assert.equal(JSON.parse(events[0].snapshot_json).find(b=>b.app==='greenput').tasks[0].props.verify,'Expected outcome');assert.deepEqual(JSON.parse(events[1].snapshot_json).find(b=>b.app==='greenput').tasks,[]);});
