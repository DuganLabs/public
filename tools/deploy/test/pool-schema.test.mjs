import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { targets, plan } from '../schema-rehearsal.mjs';
import { production, productionPoolProof, recheckPool } from '../production-schema.mjs';
import { applyPool, poolPaths } from '../pool-schema.mjs';
import { runAutomatic } from '../auto-release.mjs';

const source = 'ca029d4d8270ff6aaff445814343b4a2cf200def';
const baseline = plan(targets[1], source);
function fixture(t, target = targets[1]) {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  for (const migration of [...baseline.baseline, ...baseline.candidates]) db.exec(migration.sql);
  const writes = [], receipt = { databases: {} };
  const request = async (dbTarget, method, path, body) => {
    assert.equal(dbTarget, target);
    if (method === 'GET') {
      if (!path) return { uuid: target.id, name: target.name };
      assert.equal(path, '/time_travel/bookmark');
      return { bookmark: 'fixture-' + writes.length };
    }
    assert.equal(method, 'POST');
    assert.equal(path, '/query');
    const { sql } = body;
    if (sql.startsWith('SELECT ')) {
      assert.match(sql, / FROM (schema_migrations|sqlite_schema) /);
      return [{ success: true, results: db.prepare(sql).all() }];
    }
    writes.push(sql);
    db.exec(sql);
    return [{ success: true, results: [] }];
  };
  return { db, writes, args: { source, target, request, receipt } };
}

async function releaseFixture(t) {
  const revision = '886eb810d8e1662f98fd2c306af93aee5a31c0d2';
  const { db, args } = fixture(t, production[1]);
  await applyPool({ ...args, source:revision });
  const owner = { id:23459839 }, repository = { full_name:'DuganLabs/public' };
  const run = { id:23, actor:owner, triggering_actor:owner, repository, head_repository:repository,
    head_branch:'main', head_sha:revision, event:'workflow_dispatch', status:'completed', conclusion:'success',
    path:'.github/workflows/production-schema.yml', run_attempt:1, display_title:'apply-greenput-060-061 · '+revision };
  const archive = { name:'production-schema-'+revision, expired:false, id:24, digest:'sha256:'+'a'.repeat(64),
    size_in_bytes:1024, expires_at:new Date(Date.now()+86400000).toISOString(), workflow_run:run };
  const receipt = { ...args.receipt, source:revision, complete:true, scope:'apply-greenput-060-061',
    rehearsalRun:'21', rehearsalDigest:'sha256:'+'b'.repeat(64) };
  const routes = {
    'actions/workflows/production-schema.yml/runs?branch=main&event=workflow_dispatch&per_page=1': { workflow_runs:[run] },
    'actions/runs/23/artifacts': { total_count:1, artifacts:[archive] },
    'actions/runs/21': { ...run, id:21, display_title:'rehearse-greenput-060-061 · '+revision },
    'actions/runs/21/artifacts': { artifacts:[{name:'pool-rehearsal-'+revision, digest:receipt.rehearsalDigest, expired:false}] },
  };
  const verify = { source:revision, gh:async path=>routes[path], ancestor:async (a,b)=>a===revision && b===revision,
    readReceipt:async (id,hash)=>{ assert.equal(id,24); assert.equal(hash,archive.digest); return receipt; },
    query:async sql=>db.prepare(sql).all() };
  const calls = [], evidence = {};
  const opts = { context:{source:revision,root:false}, mode:'production', current:async()=>true, evidence,
    schema:()=>productionPoolProof(verify), pin:async()=>({source:'955036eb42f116b59e96f8e02a137776dc89c1a4', previous:'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'}),
    artifact:async()=>'e'.repeat(64), health:async()=>calls.push('health'),
    release:async ({target})=>{calls.push(target); return {status:'verified',version:'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',deployment:'dddddddd-dddd-dddd-dddd-dddddddddddd'};} };
  return { run, archive, receipt, db, calls, evidence, verify,
    queue:extra=>runAutomatic({...opts, changes:async()=>[...poolPaths, ...extra]}) };
}

test('only the applied pair is reconciled and the compatible client still needs API health', async t => {
  const { queue, calls, evidence } = await releaseFixture(t);
  await queue(['apps/greenput-platform/workspace/apps/platform/src/app/shell.css']);
  assert.deepEqual(calls,['health','greenput-app']);
  assert.equal(evidence['greenput-api'].status,'unchanged');
  assert.equal(evidence['greenput-app'].appliedSchema.run,23);
});

test('a later main can check the original synthetic store using metadata only, without replaying 060 or 061', async t => {
  const { db, args, writes } = fixture(t);
  const { verify, receipt, archive } = await releaseFixture(t);
  await applyPool(args);
  const run = await verify.gh('actions/runs/21');
  const count = writes.length;
  const options = { source:verify.source, run,
    artifacts:[{...archive,...(await verify.gh('actions/runs/21/artifacts')).artifacts[0], workflow_run:run}],
    receipt:{rehearsalRun:receipt.rehearsalRun, rehearsalDigest:receipt.rehearsalDigest},
    readReceipt:async()=>({...args.receipt, source:run.head_sha, complete:true, scope:'rehearse-greenput-060-061'}),
    query:async sql=>{assert.match(sql,/^SELECT [^;]+ FROM (?:schema_migrations|sqlite_schema) [^;]+$/); return db.prepare(sql).all();} };
  await recheckPool(options);
  assert.equal(options.receipt.revalidated.database, targets[1].id);
  assert.equal(writes.length, count);
  await assert.rejects(recheckPool({...options,readReceipt:async()=>receipt}));
  db.exec('DROP TRIGGER trg_pool_offer_binding');
  await assert.rejects(recheckPool(options));
});

test('absent, stale, partial, wrong-store and rolled-back proofs retain both migration holds', async t => {
  const { queue, calls, evidence, archive, run, receipt, db, verify } = await releaseFixture(t);
  const store = receipt.databases.greenput;
  for (const [object,key,value] of [[verify,'readReceipt',()=>null],[verify,'ancestor',()=>false],
    [run,'conclusion','failure'],[run,'run_attempt',2],[run,'actor',{id:1}],[archive,'expired',true],
    [archive,'expires_at','2000-01-01'],[receipt,'source',source],[receipt,'complete',false],[receipt,'scope','rehearse-greenput-060-061'],
    [receipt,'rehearsalRun','22'],[store,'id',targets[1].id],[store,'applied',store.applied.slice(0,1)],
    [store.applied[1],'sha256','0'.repeat(64)],[store,'finalLedger',store.beforeLedger],[store,'finalBookmark',store.beforeBookmark]]) {
    const old = object[key];
    object[key] = value;
    assert.deepEqual((await queue([])).map(x=>x.status),['hold','hold'],key);
    object[key] = old;
  }
  db.exec('DROP TRIGGER trg_pool_transfer_receipt');
  await queue([]);
  assert.deepEqual(evidence['greenput-api'].inputs,poolPaths);
  assert.deepEqual(calls,[]);
});

test('a successful apply cannot clear Stripe, fee, other schema or protected route changes', async t => {
  const { queue, calls, evidence } = await releaseFixture(t);
  const base = 'apps/greenput-platform/workspace/';
  const blocked = ['apps/api/src/lib/stripe.ts','apps/api/src/lib/lead-fee-billing.ts','apps/api/src/lib/lead-meter.ts',
    'apps/api/src/lib/usage-balance.ts','apps/api/src/routes/invitations.ts','schema.sql','migrations/062-next.sql'].map(p=>base+p);
  await queue([...blocked,base+'apps/platform/src/api/billing.ts']);
  assert.deepEqual(evidence['greenput-api'].inputs,blocked);
  assert.deepEqual(evidence['greenput-app'].inputs,blocked.slice(-2).concat(base+'apps/platform/src/api/billing.ts'));
  await queue([blocked[0],base+'apps/platform/src/app/shell.css']);
  assert.equal(evidence['greenput-app'].status,'held');
  assert.deepEqual(calls,[]);
});

test('GreenPut 059 to 061 applies columns individually and leaves compound triggers intact', async t => {
  for (const target of [targets[1], production[1]]) {
    const { args, db, writes } = fixture(t, target);
    await applyPool(args);
    const entry = args.receipt.databases[target.name];
    assert.equal(entry.beforeLedger.length, 54);
    assert.equal(entry.finalLedger.length, 56);
    assert.deepEqual(entry.applied.map(x => x.name), entry.finalLedger.slice(-2));
    assert.deepEqual([entry.beforeBookmark, entry.finalBookmark], ['fixture-0', 'fixture-12']);
    assert.equal(writes.length, 12);
    assert(writes.slice(0, 9).every(line => /^ALTER TABLE [^;]+;$/.test(line)));
    assert.equal(writes[10].match(/CREATE TRIGGER/g).length, 2);
    assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check, 'ok');
    await assert.rejects(applyPool({ ...args, receipt: { databases: {} } }), /ledger/);
    assert.equal(writes.length, 12);
  }
});

test('forbidden targets, metadata changes, ledger substitution and partial schema prevent any write', async t => {
  const { args } = fixture(t);
  for (const target of [targets[0], production[0], { ...production[1] }]) {
    await assert.rejects(applyPool({ ...args, target }), /Unexpected pool target/);
  }
  await assert.rejects(applyPool({ ...args, request: async () => ({ uuid: args.target.id, name: 'other' }) }), /Wrong GreenPut/);
  for (const [sql, reason] of [
    ["UPDATE schema_migrations SET name='059-other.sql' WHERE name LIKE '059-%'", /ledger/],
    ['ALTER TABLE lead_transfers ADD COLUMN receiver_consent_id TEXT', /pool field/],
    ['CREATE TRIGGER trg_pool_offer_binding BEFORE UPDATE ON lead_offers BEGIN SELECT 1; END;', /pool schema/],
  ]) {
    const { db, args, writes } = fixture(t);
    db.exec(sql);
    await assert.rejects(applyPool(args), reason);
    assert.equal(writes.length, 0);
  }
});

test('lost acknowledgement stops after one column, wrong trigger body prevents ledger entry', async t => {
  for (const failAt of [1, 11]) {
    const { args, writes, db } = fixture(t);
    const request = async (...call) => {
      const result = await args.request(...call);
      if (writes.length === failAt && call[3]?.sql === writes[failAt - 1]) {
        if (failAt === 1) throw Error('lost response');
        db.exec('DROP TRIGGER trg_pool_transfer_receipt; CREATE TRIGGER trg_pool_transfer_receipt BEFORE UPDATE ON lead_transfers BEGIN SELECT 1; END;');
      }
      return result;
    };
    await assert.rejects(applyPool({ ...args, request }), failAt === 1 ? /lost response/ : /pool trigger/);
    assert.equal(writes.length, failAt);
    const entry = args.receipt.databases[args.target.name];
    assert.equal(entry.beforeBookmark, 'fixture-0');
    assert.equal(entry.finalBookmark, undefined);
    assert.equal(entry.applied.length, failAt === 1 ? 0 : 1);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM schema_migrations').get().n, 54 + entry.applied.length);
  }
});
