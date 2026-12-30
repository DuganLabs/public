// DDL only. The caller authorizes the environment and persists partial receipts.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { targets, ledgerQuery } from './schema-rehearsal.mjs';

const reviewed = 'ca029d4d8270ff6aaff445814343b4a2cf200def';
const greenput = targets[1];
export const greenputProduction = Object.freeze({ id: 'ec38a8c4-b992-4a92-b809-27554ae806af', name: 'greenput', contract: greenput });
const files = ['060-pool-authorization.sql', '061-pool-receipt-triggers.sql'];
export const poolPaths = Object.freeze(files.map(name => greenput.dir + '/' + name));
const git = (...args) => execFileSync('git', args, { encoding: 'utf8' });
const compact = sql => sql.replace(/\s+/g, ' ').trim();
const metadata = "SELECT name,type,sql FROM sqlite_schema WHERE lower(name) IN " +
  "('consent_records','workspaces','lead_offers','lead_transfers','trg_pool_offer_binding','trg_pool_transfer_receipt')";
export const poolMetadata = Object.freeze([ledgerQuery(greenput), metadata]);

export function metadataRows(rows) {
  assert(rows.length === 1 && rows[0].success === true && rows[0].meta?.changed_db === false);
  return rows[0].results;
}

function poolPlan(source) {
  assert.match(source, /^[a-f0-9]{40}$/);
  const names = git('ls-tree', '--name-only', reviewed + ':' + greenput.dir).trim().split('\n').filter(n => n.endsWith('.sql'));
  assert.equal(names.length, 56);
  assert.deepEqual(names.slice(54), files);
  const candidates = files.map(name => {
    const path = greenput.dir + '/' + name;
    const sql = git('show', reviewed + ':' + path);
    assert(git('show', source + ':' + path) === sql, 'Pool migration differs from reviewed Git blob');
    return { name, sql, sha256: createHash('sha256').update(sql).digest('hex') };
  });
  return { names, candidates };
}

function checkSchema(rows, candidates, step) {
  const tables = rows.filter(r => r.type === 'table');
  assert(isDeepStrictEqual(tables.map(t => t.name).sort(), ['consent_records', 'lead_offers', 'lead_transfers', 'workspaces'])
    && rows.length === (step === 2 ? 6 : 4), 'Unexpected pool schema');
  const fields = [...candidates[0].sql.matchAll(/^ALTER TABLE (\w+) ADD COLUMN (\w+)([^;]+);/gm)];
  assert.equal(fields.length, 9);
  for (const [, table, field, definition] of fields) {
    const ddl = compact(tables.find(t => t.name === table)?.sql ?? '');
    assert(ddl && (step ? ddl.includes(field + definition) : !ddl.toLowerCase().includes(field)),
      'Unexpected pool field: ' + table + '.' + field);
  }
  if (step !== 2) return;
  const triggers = [...candidates[1].sql.matchAll(/^CREATE TRIGGER IF NOT EXISTS (\w+)[\s\S]*?^END;/gm)];
  assert.equal(triggers.length, 2);
  for (const [sql, name] of triggers) {
    const actual = rows.find(r => r.type === 'trigger' && r.name === name);
    assert(actual && compact(actual.sql) === compact(sql.replace('IF NOT EXISTS ', '').slice(0, -1)),
      'Unexpected pool trigger: ' + name);
  }
}

// A receipt proves a past apply. Recheck current metadata in case of a restore.
export async function confirmPool({ source, receipt, query, target = greenputProduction }) {
  assert(target === greenputProduction || target === greenput);
  const { names, candidates } = poolPlan(source);
  assert(receipt.complete === true && receipt.scope === (target === greenputProduction ? 'apply-greenput-060-061' : 'rehearse-greenput-060-061'));
  assert.deepEqual(Object.keys(receipt.databases), [target.name]);
  const db = receipt.databases[target.name];
  assert.equal(db.id, target.id);
  assert.deepEqual(db.beforeLedger, names.slice(0, 54));
  assert.deepEqual(db.finalLedger, names);
  assert.deepEqual(db.applied, candidates.map(({ name, sha256 }) => ({ name, sha256 })));
  for (const bookmark of [db.beforeBookmark, db.finalBookmark]) assert.match(bookmark, /^[a-zA-Z0-9-]+$/);
  assert.notEqual(db.beforeBookmark, db.finalBookmark);
  assert.deepEqual((await query(ledgerQuery(greenput))).map(r => r.name), names);
  checkSchema(await query(metadata), candidates, 2);
}

export async function applyPool({ source, target, request, receipt }) {
  assert(target === greenput || target === greenputProduction, 'Unexpected pool target');
  assert(!Object.hasOwn(receipt.databases, target.name), 'Receipt already started');
  const { names, candidates } = poolPlan(source);
  const meta = await request(target, 'GET', '');
  assert(meta.uuid === target.id && meta.name === target.name, 'Wrong GreenPut database');
  const query = async sql => {
    const batch = await request(target, 'POST', '/query', { sql });
    assert(Array.isArray(batch) && batch.length && batch.every(r => r.success === true), 'Pool SQL batch failed');
    return batch.flatMap(r => r.results ?? []);
  };
  const bookmark = async () => {
    const { bookmark } = await request(target, 'GET', '/time_travel/bookmark');
    assert.match(bookmark, /^[a-zA-Z0-9-]+$/);
    return bookmark;
  };
  const verify = async step => {
    const actual = (await query(ledgerQuery(greenput))).map(r => r.name);
    assert(isDeepStrictEqual(actual, names.slice(0, 54 + step)), 'Unexpected GreenPut ledger');
    checkSchema(await query(metadata), candidates, step);
    return actual;
  };

  const entry = { id: target.id, beforeLedger: await verify(0), beforeBookmark: await bookmark(), applied: [] };
  receipt.databases[target.name] = entry;
  for (const [index, { name, sql, sha256 }] of candidates.entries()) {
    // Respect 060's per-statement directive. Never resume an ambiguous partial write.
    if (index === 0) {
      assert(sql.startsWith('-- @apply: per-statement'));
      const columns = sql.split(/\r?\n/).filter(line => line && !line.startsWith('--'));
      assert(columns.length === 9 && columns.every(line => /^ALTER TABLE \w+ ADD COLUMN [^;]+;$/.test(line)));
      for (const column of columns) await query(column);
    } else {
      // Keep the compound trigger bodies intact.
      await query(sql);
    }
    checkSchema(await query(metadata), candidates, index + 1);
    await query("INSERT INTO schema_migrations(name) VALUES ('" + name + "');");
    const ledger = await verify(index + 1);
    entry.applied.push({ name, sha256 });
    if (index === 1) entry.finalLedger = ledger;
  }
  entry.finalBookmark = await bookmark();
  assert.notEqual(entry.beforeBookmark, entry.finalBookmark, 'Rollback bookmark did not advance');
}
