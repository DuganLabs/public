import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { execFileSync } from 'node:child_process';
import { rehearse, targets, plan, authorize, account } from '../schema-rehearsal.mjs';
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

test('automatic push accepts only exact trusted owner main and changed rehearsal path, with synthetic account guard', () => {
  const sha = 'a'.repeat(40), before = 'b'.repeat(40);
  const env = { REHEARSAL_SOURCE: sha, GITHUB_SHA: sha, GITHUB_ACTIONS: 'true', GITHUB_REPOSITORY: 'DuganLabs/public', GITHUB_REF: 'refs/heads/main', GITHUB_ACTOR_ID: '23459839', GITHUB_EVENT_NAME: 'push', SYNTHETIC_CONFIRMED: 'true', REHEARSAL_BEFORE: before, CLOUDFLARE_ACCOUNT_ID: account };
  const git = cmd => cmd === 'rev-parse' ? sha : cmd === 'diff' ? 'tools/deploy/schema-rehearsal.mjs' : '';
  assert.equal(authorize(env, git), sha);
  for (const [key, bad] of Object.entries({ GITHUB_ACTOR_ID: '42', GITHUB_REF: 'refs/heads/dev', SYNTHETIC_CONFIRMED: 'false', GITHUB_SHA: before, GITHUB_REPOSITORY: 'fork/public', CLOUDFLARE_ACCOUNT_ID: 'wrong', GITHUB_EVENT_NAME: 'pull_request', REHEARSAL_BEFORE: '0'.repeat(40) })) {
    assert.throws(() => authorize({ ...env, [key]: bad }, git));
  }
  assert.throws(() => authorize(env, cmd => cmd === 'rev-parse' ? sha : ''), /No rehearsal source path changed/);
  assert.equal(authorize({ ...env, GITHUB_EVENT_NAME: 'workflow_dispatch' }, git), sha);
});
