import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { account, targets, ledgerQuery } from '../schema-rehearsal.mjs';
import { authorizeStage, fresh, kv, prepareStage } from '../isolated-product-stage.mjs';

function fixture(t) {
  const scratch = new Map(fresh.map(([, id]) => [id, new DatabaseSync(':memory:')]));
  t.after(() => { for (const db of scratch.values()) db.close(); });
  const calls = [];
  let inventory = 0;
  const request = async (path, sql) => {
    if (path.startsWith('/workers/scripts?')) {
      inventory++;
      return { result: [{ id: 'isolated' }] };
    }
    if (path === '/workers/scripts/isolated/settings') return { result: { bindings: [] } };
    if (path.startsWith('/pages/projects?')) return { result: [{name:'demo',deployment_configs:{ production:{},preview:{} }}] };
    if (path.startsWith('/storage/kv/namespaces?')) return { result: kv.map(([, id, title]) => ({id,title})), result_info: {total_count:2} };
    const [, id, op] = /^\/d1\/database\/([a-f0-9-]+)(\/query)?$/.exec(path);
    const existing = targets.find(t => t.id === id);
    if (!op) return { result: { uuid:id, name:existing?.name ?? fresh.find(x => x[1] === id)[2] } };
    const ok = results => ({result:[{success:true,results}]});
    if (existing) {
      assert.equal(sql, ledgerQuery(existing));
      return ok([...Array.from({length:existing.count},(_,i) => String(i)), ...existing.files].map(name => ({name})));
    }
    const db = scratch.get(id);
    if (sql.startsWith('SELECT ')) {
      assert.ok(sql.split(/\bUNION(?: ALL)?\b/i).length <= 5, 'D1 compound SELECT limit');
      return ok(db.prepare(sql).all());
    }
    calls.push(id);
    assert.ok(sql.trim().split(/;\s*/).slice(0,-1).every(stmt => stmt.startsWith('CREATE ')));
    db.exec(sql);
    return ok([]);
  };
  return { requests:()=>inventory, request, scratch, calls };
}

test('only the reviewed first manual run on current main can prepare synthetic stores', () => {
  const head = 'a'.repeat(40);
  const env = { GITHUB_ACTIONS:'true', GITHUB_EVENT_NAME:'workflow_dispatch', GITHUB_REPOSITORY:'DuganLabs/public',
    GITHUB_REF:'refs/heads/main', GITHUB_ACTOR_ID:'23459839', GITHUB_RUN_ATTEMPT:'1', GITHUB_SHA:head,
    STAGE_SOURCE:head, STAGE_SCOPE:'prepare-empty-synthetic-stores', CLOUDFLARE_ACCOUNT_ID:account };
  authorizeStage(env, head);
  for (const k of Object.keys(env)) assert.throws(() => authorizeStage({...env,[k]:'other'}, head));
  assert.throws(() => authorizeStage(env, 'b'.repeat(40)));
});

test('three exact empty schemas, no row writes, existing ledger reads only, replay is a no-op', async t => {
  const f = fixture(t), report = {};
  await prepareStage(f.request, report);
  assert.equal(report.status, 'verified unbound');
  assert.equal(f.requests(), 2);
  assert.deepEqual(f.calls, fresh.map(([, id]) => id));
  assert.deepEqual(Object.values(report.ledgers), [27,54]);
  assert.deepEqual(Object.values(report.databases).map(d => d.objects), [21,5,24]);
  await prepareStage(f.request, {});
  assert.equal(f.calls.length, 3);
});

test('binding collision, wrong store, unexpected KV, wrong ledger or partial schema stops all writes', async t => {
  for (const bad of ['binding','D1','KV','ledger','partial','missing']) {
    const f = fixture(t);
    if (bad === 'partial') f.scratch.get(fresh.at(-1)[1]).exec('CREATE TABLE unexpected (id INTEGER)');
    await assert.rejects(prepareStage(async (url, sql) => {
      const data = await f.request(url, sql);
      if (bad === 'binding' && url.endsWith('settings')) data.result.bindings.push({type:'d1', id:fresh[0][1]});
      if (bad === 'D1' && url.endsWith(fresh.at(-1)[1])) data.result.name = 'unrelated';
      if (bad === 'KV' && url.startsWith('/storage')) data.result[0].title = 'unrelated';
      if (bad === 'ledger' && sql?.includes('schema_migrations')) data.result[0].results.pop();
      if (bad === 'missing' && sql?.includes('sqlite_schema')) delete data.result[0].results;
      return data;
    }, {}));
    assert.deepEqual(f.calls, []);
  }
});

test('a lost DDL response stops immediately and a new preflight verifies the earlier commit', async t => {
  const f = fixture(t), receipt = {};
  await assert.rejects(prepareStage(async (url, sql) => {
    const result = await f.request(url, sql);
    if (sql?.startsWith('CREATE')) throw Error('lost response');
    return result;
  }, receipt), /lost response/);
  assert.equal(f.calls.length, 1);
  assert.equal(receipt.databases[fresh[0][2]].status, 'unconfirmed');
  await prepareStage(f.request, {});
  assert.deepEqual(f.calls, fresh.map(([, id]) => id));
  f.scratch.get(fresh[0][1]).exec("INSERT INTO puzzles(category,phrase,anchors) VALUES('Testing','OPEN THE BOX','[]')");
  await assert.rejects(prepareStage(f.request, {}), /empty synthetic tables/);
});
