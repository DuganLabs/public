import assert from 'node:assert/strict';
import { test } from 'node:test';
import { accountSchemaCandidates } from '../consumer-account-schema.mjs';

test('account inventory includes declarations, indirect account joins and soft identity keys', () => {
  const report = accountSchemaCandidates();
  const candidates = new Map(report.tables.map(table => [table.table, table]));
  assert.equal(report.coverage, 'schema-candidates');
  assert.equal(candidates.get('consumer_accounts').identityRoot, true);
  assert.ok(candidates.get('consumer_reader_choices').candidateParents.includes('consumer_accounts'));
  assert.ok(candidates.get('consumer_data_requests').identityColumns.includes('subject_id'));
  assert.ok(candidates.get('consumer_data_request_events').candidateParents.includes('consumer_data_requests'));
  assert.ok(candidates.get('consumer_service_bookings').candidateParents.includes('consumer_service_requests'));
  assert.equal(candidates.has('workspaces'), false);
});

test('account inventory walks descendants and ignores rows even when the schema inserts a synthetic record', () => {
  const report = accountSchemaCandidates(`
    CREATE TABLE consumer_accounts(id TEXT PRIMARY KEY, email TEXT);
    CREATE TABLE consumers(id TEXT PRIMARY KEY);
    CREATE TABLE customers(id TEXT PRIMARY KEY);
    CREATE TABLE a_detail(child_id TEXT REFERENCES z_child(id));
    CREATE TABLE z_child(id TEXT PRIMARY KEY, foreign_id TEXT REFERENCES soft_link(id));
    CREATE TABLE soft_link(id TEXT PRIMARY KEY, subject_id TEXT);
    CREATE TABLE provider_workspace(id TEXT PRIMARY KEY, connected_account_id TEXT);
    INSERT INTO consumer_accounts VALUES ('fixture', 'synthetic@example.com');
  `);
  assert.deepEqual(report.tables.map(row => row.table),
    ['a_detail', 'consumer_accounts', 'consumers', 'customers', 'soft_link', 'z_child']);
  assert.doesNotMatch(JSON.stringify(report), /synthetic@example\.com/);
  assert.throws(() => accountSchemaCandidates('CREATE TABLE consumers(id TEXT PRIMARY KEY)'), /Missing platform identity table/);
});
