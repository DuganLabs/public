// Empty scratch schemas only. This module has no remote client and never reads
// a database, seed directory, migration ledger, or environment configuration.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';

// Pin the ordered inputs (LF normalized). Review changes before accepting a
// different digest. Never discover files by globbing a migrations directory.
const sources = {
  game: {
    root: 'apps/t4bs/private/',
    files: [
      'schema.sql',
      'migrations/0001_roles_and_share_cards.sql',
      'migrations/0002_share_cards_puzzle_id.sql',
      'migrations/0003_daily_and_anchors.sql',
      'migrations/0004_v2_engine.sql',
      'migrations/0005_daily_schedule.sql',
      'migrations/0006_submission_reason.sql',
      'migrations/0007_refile_utc_daily_results.sql',
      'migrations/0008_credentials_rp_id.sql',
    ],
    digest: 'e7f565f1166c46d5855cfc3c64b3c9267639467986cdfe22f7e7b84709afae31',
  },
  household: {
    root: '',
    files: [
      'apps/greenput-platform/workspace/migrations/051-business-projects.sql',
      'services/tenant-site/migrations/household/0001-renewals.sql',
    ],
    digest: '81e7ee4869d0f91bded7f5d4e5eb1e941e3ed69f01ed001a6a0a34edb2f34ba9',
  },
  treasury: {
    root: 'apps/pendingbusiness/private/workspace/migrations/',
    // 0002 contains personal data. Do not read it, even in the local fixture.
    files: [
      '0001_init.sql',
      '0003_plaid.sql',
      '0004_webauthn.sql',
      '0005_credential_nickname.sql',
      '0006_household_profile.sql',
      '0007_credentials_rp_id.sql',
    ],
    digest: 'af835983c7663f4b604060ad3c2e4e1c8fa90bb99b79dc0babaa828fc9092514',
  },
};

function emptySchema(statements) {
  const db = new DatabaseSync(':memory:');
  try {
    for (const sql of statements) db.exec(sql);
    assert.equal(db.prepare('SELECT total_changes() AS n').get().n, 0);
    assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
    // Preserve parent-before-child table order, then recreate explicit indexes.
    // SQLite supplies autoindexes and sequence storage itself.
    const rows = db.prepare(`SELECT sql FROM sqlite_schema
      WHERE name NOT GLOB 'sqlite_*' AND sql IS NOT NULL
      ORDER BY CASE type WHEN 'table' THEN 1 WHEN 'index' THEN 2
        WHEN 'view' THEN 3 WHEN 'trigger' THEN 4 END, rowid`).all();
    assert.ok(rows.length);
    return rows.map(({ sql }) => {
      const statement = sql.replace(/\s+/g, ' ').trim();
      assert.match(statement, /^CREATE (?:TABLE|(?:UNIQUE )?INDEX|VIEW|TRIGGER) [a-z_]+ [^;]+$/);
      return statement;
    });
  } finally {
    db.close();
  }
}

export function syntheticDDL(key) {
  assert.ok(typeof key === 'string' && Object.hasOwn(sources, key), 'Unknown synthetic schema');
  const { root, files, digest } = sources[key];
  const inputs = files.map(name => {
    const file = new URL('../../' + root + name, import.meta.url);
    assert.ok(fs.lstatSync(file).isFile(), 'Expected a regular migration file');
    return fs.readFileSync(file, 'utf8').replaceAll('\r\n', '\n');
  });
  assert.equal(createHash('sha256').update(JSON.stringify(inputs)).digest('hex'), digest,
    'Review synthetic schema inputs before use');
  // These pinned files use line comments and simple semicolon delimiters.
  // Discard historical row rewrites, including treasury profile backfills,
  // before SQLite sees the SQL. Only schema defaults survive.
  const ddl = [];
  for (const input of inputs) {
    for (const fragment of input.replace(/--[^\n]*/g, '').split(';')) {
      const sql = fragment.trim();
      if (!sql || /^(?:UPDATE |DELETE FROM )/.test(sql)) continue;
      assert.match(sql, /^(?:CREATE (?:TABLE|(?:UNIQUE )?INDEX) |ALTER TABLE [a-z_]+ ADD COLUMN )/);
      ddl.push(sql);
    }
  }
  const result = emptySchema(ddl);
  assert.deepEqual(emptySchema(result), result, 'Scratch schema did not round-trip');
  return result;
}
