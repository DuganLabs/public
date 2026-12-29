import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { fresh } from './isolated-product-stage.mjs';
import { ledgerQuery, plan, schemaQuery, targets } from './schema-rehearsal.mjs';
import { syntheticDDL } from './synthetic-ddl.mjs';

const schemaSource = '262d902c84a2b91a9a40eece82703a2f93c3b3a2';
const identifier = name => {
  assert.match(name, /^[a-zA-Z_][a-zA-Z_0-9]*$/);
  return '"' + name + '"';
};
const digest = rows => createHash('sha256').update(JSON.stringify(rows.map(({ name, type, sql }) =>
  [name, type, sql?.replace(/\s+/g, ' ').trim() ?? null]))).digest('hex');
const schema = db => db.prepare(schemaQuery).all();
const applicationTables = (rows, ledger) =>
  rows.filter(r => r.type === 'table' && r.name !== ledger).map(r => r.name);
const scalar = value => {
  if (value === null) return 'NULL';
  if (typeof value === 'string') return "'" + value.replaceAll("'", "''") + "'";
  assert.ok(Number.isSafeInteger(value), 'Unexpected baseline fixture value');
  return String(value);
};

export function roleStoreBaselinePlan() {
  return [
    ...targets.map(t => {
      const { baseline, candidates } = plan(t, schemaSource);
      return { id: t.id, name: t.name, ledger: ledgerQuery(t), ledgerTable: t.ledger,
        ddl: [...baseline, ...candidates].map(({ sql }) => sql) };
    }),
    ...fresh.map(([key, id, name]) => ({ id, name, ddl: syntheticDDL(key) })),
  ].map(({ ddl, ...target }) => {
    const local = new DatabaseSync(':memory:');
    try {
      for (const sql of ddl) local.exec(sql);
      const objects = schema(local);
      const tables = applicationTables(objects, target.ledgerTable);
      const seeded = [];
      const empty = [];
      for (const table of tables) {
        const safe = identifier(table);
        const rows = local.prepare('SELECT * FROM ' + safe).all();
        if (!rows.length) {
          empty.push(safe);
          continue;
        }
        assert.ok(target.id === targets[0].id && ['contractors', 'routing_rules', 'tenants'].includes(table),
          'Unexpected seeded table');
        assert.equal(rows.length, 1, 'Unexpected seed count');
        const columns = Object.entries(rows[0]).map(([column, value]) => {
          const field = identifier(column);
          // D1 recorded its own migration time. All non-time seed values must
          // match the reviewed source, and the timestamp must be a date.
          return column === 'created_at' ? 'julianday(' + field + ') IS NOT NULL'
            : field + ' IS ' + scalar(value);
        });
        seeded.push({ table, sql: 'SELECT (SELECT COUNT(*) FROM ' + safe + ') = 1 AND EXISTS (SELECT 1 FROM '
          + safe + ' WHERE ' + columns.join(' AND ') + ') AS matched' });
      }
      const ledgerRows = target.ledger ? local.prepare(target.ledger).all().map(r => r.name) : [];
      return { ...target, schema: digest(objects), objects: objects.length, tables: tables.length,
        seeded, empty, ledgerRows };
    } finally {
      local.close();
    }
  });
}

// The transport receives only exact reviewed D1 IDs and generated SELECTs.
// Keep remote application rows inside D1. Seed predicates return booleans.
export async function verifyRoleStoreBaseline(read) {
  const databases = {};
  for (const target of roleStoreBaselinePlan()) {
    const select = sql => read(target.id, sql);
    assert.equal(digest(await select(schemaQuery)), target.schema, 'Unexpected isolated schema: ' + target.name);
    if (target.ledger) {
      assert.deepEqual((await select(target.ledger)).map(r => r.name), target.ledgerRows,
        'Unexpected isolated migration ledger: ' + target.name);
    }
    for (const { table, sql } of target.seeded) {
      const rows = await select(sql);
      assert.ok(rows.length === 1 && rows[0].matched === 1, 'Unexpected baseline seed: ' + table);
    }
    for (let i = 0; i < target.empty.length; i += 12) {
      const columns = target.empty.slice(i, i + 12).map(table => 'EXISTS (SELECT 1 FROM ' + table + ' LIMIT 1)');
      const rows = await select('SELECT ' + columns.join(' + ') + ' AS populated');
      assert.ok(rows.length === 1 && rows[0].populated === 0,
        'Unexpected records in isolated store: ' + target.name);
    }
    databases[target.name] = { schema: target.schema, objects: target.objects, applicationTables: target.tables,
      ledgerRows: target.ledgerRows.length, migrationSeedTables: target.seeded.map(s => s.table) };
  }
  return { schemaSource, databases };
}
