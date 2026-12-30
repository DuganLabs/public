import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { syntheticDDL } from '../synthetic-ddl.mjs';

// Hash the normalized statements, not local checkout bytes. This covers every
// column, constraint, default and index in addition to the table inventory.
const expected = {
  game: {
    tables: 'puzzles sessions users credentials challenges user_sessions submissions daily_results share_cards daily_schedule',
    indexes: 11,
    digest: '100d29edb3fff6a585e61a9c7fe10104df6fb905801ecc821a2b33a230bc7fc5',
  },
  household: {
    tables: 'business_projects business_project_cards household_renewals',
    indexes: 2,
    digest: '0238828bb1de15e183bf4feadb7e98129120150b085a93a1d4e1c3208995da9b',
  },
  treasury: {
    tables: 'waitlist members users income_sources liabilities tax_brackets scenarios plaid_credentials plaid_items accounts credentials challenges user_sessions',
    indexes: 11,
    digest: 'bd326b4d001b33d36c24a770bae5ced42dc26c2562878441b2763e7a59eaa5bc',
  },
};

for (const [key, { tables, indexes, digest }] of Object.entries(expected)) {
  test(key + ' rebuilds the exact reviewed empty schema from standalone creates', t => {
    const db = new DatabaseSync(':memory:');
    t.after(() => db.close());
    const statements = syntheticDDL(key);
    assert.equal(createHash('sha256').update(JSON.stringify(statements)).digest('hex'), digest);
    const names = tables.split(' ');
    assert.equal(statements.length, names.length + indexes);
    for (const [i, sql] of statements.entries()) {
      if (i < names.length) assert.ok(sql.startsWith('CREATE TABLE ' + names[i] + ' '));
      else assert.match(sql, /^CREATE (?:UNIQUE )?INDEX [a-z_]+ ON /);
      // Household has a literal 'update' action. Foreign keys use ON DELETE.
      assert.doesNotMatch(sql, /;|--|\/\*|\s{2}|@|\b(?:INSERT|UPDATE|REPLACE|ALTER|DROP|ATTACH|DELETE FROM)\s/i);
      db.exec(sql);
    }
    for (const name of names) assert.equal(db.prepare('SELECT count(*) AS n FROM ' + name).get().n, 0);
    assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check, 'ok');
    assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
    if (key === 'treasury') {
      const defaults = new Map(db.prepare('PRAGMA table_info(users)').all().map(c => [c.name, c.dflt_value]));
      assert.equal(defaults.get('handle'), null);
      assert.equal(defaults.get('role'), "'user'");
      for (const column of ['monthly_living_expenses', 'liquidity_floor_monthly', 'kids_count', 'augusta_days', 'augusta_daily_rate']) {
        assert.equal(defaults.get(column), '0');
      }
      assert.equal(defaults.get('scorp_salary_split'), '0.5');
    }
  });
}

test('only selected SQL is read, with no seed or personal migration access', t => {
  const read = fs.readFileSync;
  const files = [];
  t.mock.method(fs, 'readFileSync', (file, encoding) => {
    assert.doesNotMatch(file.pathname, /seed|pendingbusiness\/private\/workspace\/migrations\/0002/i);
    files.push(file.pathname);
    return read(file, encoding);
  });
  for (const key of ['__proto__', 'constructor', '../game', ['game'], null]) {
    assert.throws(() => syntheticDDL(key), /Unknown synthetic schema/);
  }
  assert.equal(files.length, 0);
  for (const key of Object.keys(expected)) syntheticDDL(key);
  assert.equal(files.length, 9 + 2 + 6);
  assert.equal(new Set(files).size, files.length);
});

test('unreviewed schema changes fail closed before SQL evaluation', t => {
  t.mock.method(fs, 'readFileSync', () => 'CREATE TABLE surprise (value TEXT);');
  assert.throws(() => syntheticDDL('game'), /Review synthetic schema inputs/);
});
