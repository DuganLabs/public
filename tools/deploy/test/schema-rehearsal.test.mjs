import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { execFileSync } from 'node:child_process';
import { rehearse, targets, plan } from '../schema-rehearsal.mjs';
const source = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
function fake() {
  const dbs = new Map(targets.map(t => [t.id, new DatabaseSync(':memory:')]));
  let writes = 0;
  const request = async (t, method, path, body) => {
    const db = dbs.get(t.id);
    if (method === 'GET') return path ? { bookmark: 'synthetic-' + writes } : { uuid: t.id, name: t.name };
    const sql = body.sql;
    if (sql.startsWith('SELECT ')) return [{ success: true, results: db.prepare(sql).all() }];
    writes++;
    db.exec(sql);
    return [{ success: true, results: [] }];
  };
  return { dbs, request, writes: () => writes };
}
test('exact baseline and all fifteen reviewed migrations execute in separate empty SQLite databases', async () => {
  const { dbs, request } = fake();
  const receipt = { databases: {} };
  await rehearse({ source, request, receipt });
  for (const t of targets) {
    const entry = receipt.databases[t.name];
    assert.equal(entry.candidates.length, t.files.length);
    assert.equal(entry.finalLedger.length, t.count + t.files.length);
    assert(entry.finalSchema.length > entry.baselineSchema.length);
    assert(entry.baselineBookmark && entry.finalBookmark);
    assert.equal(dbs.get(t.id).prepare('PRAGMA integrity_check').get().integrity_check, 'ok');
    assert.equal(plan(t, source).candidates.length, t.files.length);
  }
});
test('unexpected nonempty target prevents writes to either and disallows implicit reruns', async () => {
  const { dbs, request, writes } = fake();
  dbs.get(targets[1].id).exec('CREATE TABLE unexpected (id INTEGER)');
  await assert.rejects(rehearse({ source, request, receipt: { databases: {} } }), /Scratch is not empty/);
  assert.equal(writes(), 0);
});
