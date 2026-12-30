import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { targets, plan } from '../schema-rehearsal.mjs';
import { production } from '../production-schema.mjs';
import { applyPool } from '../pool-schema.mjs';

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
