#!/usr/bin/env node
// Inspect the tracked GreenPut D1 schema for candidate account joins.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { pathToFileURL } from 'node:url';

const platformSchema = new URL('../../apps/greenput-platform/workspace/schema.sql', import.meta.url);
const identityTables = ['consumer_accounts', 'consumers', 'customers'];
const identityColumns = new Set(['consumer_account_id', 'consumer_id', 'customer_id', 'subject_id']);

export function accountSchemaCandidates(schema = readFileSync(platformSchema, 'utf8')) {
  const db = new DatabaseSync(':memory:');
  try {
    db.exec(schema);
    const catalog = db.prepare("SELECT name FROM sqlite_schema WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all();
    const columns = db.prepare('SELECT name FROM pragma_table_xinfo(?) ORDER BY name');
    const foreignKeys = db.prepare('SELECT "table" AS parent FROM pragma_foreign_key_list(?) ORDER BY "table"');
    const tables = catalog.map(({ name }) => ({
      table: name,
      identityColumns: columns.all(name).map(row => row.name).filter(column => identityColumns.has(column)),
      parents: [...new Set(foreignKeys.all(name).map(row => row.parent))],
    }));
    const names = new Set(tables.map(({ table }) => table));
    assert.ok(identityTables.every(table => names.has(table)), 'Missing platform identity table');
    const candidates = new Set([...identityTables, ...tables.filter(table => table.identityColumns.length).map(table => table.table)]);
    // A foreign-key descendant may contain account data without carrying an
    // identity column itself. Traversal follows only declared child links.
    let size;
    do {
      size = candidates.size;
      for (const { table, parents } of tables) {
        if (parents.some(parent => candidates.has(parent))) candidates.add(table);
      }
    } while (size !== candidates.size);
    return {
      store: 'greenput-platform-d1',
      coverage: 'schema-candidates',
      tables: tables.filter(({ table }) => candidates.has(table)).map(({ table, identityColumns, parents }) => ({
        table, identityRoot: identityTables.includes(table), identityColumns,
        candidateParents: parents.filter(parent => candidates.has(parent)),
      })),
    };
  } finally {
    db.close();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  console.log(JSON.stringify(accountSchemaCandidates(), null, 2));
}
