import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { pathToFileURL } from 'node:url';
import { test } from 'node:test';
import { readerConfigs, verifiedReaderStep } from '../isolated-reader-deploy.mjs';
import { leadsRequest, tenantRequest, verifyReaderPrivacy } from '../isolated-reader-journey.mjs';
import { fixtureAccount, fixtureKey, signup } from '../isolated-reader-fixtures.mjs';
import { readerLifecycleBatchStatement } from '../../../libs/greenput/src/platform-dsar.js';
import { plan, targets } from '../schema-rehearsal.mjs';
import { buildSeedSql, loadAllDomainConfigs } from '../../greenput/seed-all-domains.mjs';

const ids = {
  site: '00000000-0000-0000-0000-000000000001',
  account: '00000000-0000-0000-0000-000000000002',
  leads: '00000000-0000-0000-0000-000000000003',
};

test('private reader roles have only intended stores and internal bindings', () => {
  const configs = readerConfigs(ids, '1');
  assert.throws(() => readerConfigs({ ...ids, account: ids.site }, '1'), /distinct/);
  assert.deepEqual(Object.keys(configs), ['gp-reader-proof-leads', 'gp-reader-proof-tenant', 'gp-reader-proof-runner']);
  for (const config of Object.values(configs)) {
    assert.equal(config.workers_dev, false);
    assert.equal(config.preview_urls, false);
    assert.deepEqual(config.routes, []);
    assert.equal(config.send_email, undefined);
    assert.ok(config.compatibility_flags.includes('fetch_redirect_error'));
  }
  assert.deepEqual(configs['gp-reader-proof-leads'].d1_databases.map(x => x.database_id), [ids.leads]);
  assert.deepEqual(configs['gp-reader-proof-tenant'].d1_databases.map(x => x.database_id), [ids.site, ids.account]);
});

test('the stored Workflow step supplies the asserted HTTP codes rather than normalized instance status', () => {
  const common = { sellerAudits: 1, otherSeller: 'pending', outboundDelivery: 'blocked' };
  const output = {
    lost: { ...common, status: 503, retry: 409, selectedSeller: 'confirmed' },
    revoked: { ...common, status: 409, retry: 403, selectedSeller: 'unsubscribed' },
  };
  const results = verifiedReaderStep({ status: 'complete', error: null, output });
  assert.deepEqual(results, {
    lost: { ...common, withdrawalHttpStatus: 503, retryHttpStatus: 409, selectedSeller: 'confirmed' },
    revoked: { ...common, withdrawalHttpStatus: 409, retryHttpStatus: 403, selectedSeller: 'unsubscribed' },
  });
  const normalized = { ...output, lost: { ...output.lost, status: 'unknown' } };
  assert.throws(() => verifiedReaderStep({ status: 'complete', output: normalized }), /unexpected outcome/);
  assert.throws(() => verifiedReaderStep({ status: 'running', output }), /did not complete/);
});

function preparedDb(t, type) {
  const source = 'a20a7f298fe602b0871370699c7d15077f77997e';
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const { baseline, candidates } = plan(targets[type === 'account' ? 1 : 0], source);
  for (const { sql } of [...baseline, ...candidates]) db.exec(sql);
  if (type === 'site') db.exec(buildSeedSql(loadAllDomainConfigs().filter(site => site.slug === 'greenput')));
  const stmt = (sql, values = []) => ({
    bind: (...args) => stmt(sql, args),
    first: async () => db.prepare(sql).get(...values) ?? null,
    all: async () => ({ results: db.prepare(sql).all(...values) }),
    run: async () => execute(sql, values),
    execute: () => execute(sql, values),
  });
  function execute(sql, values) {
    const { changes, lastInsertRowid } = db.prepare(sql).run(...values);
    return { meta: { changes, last_row_id: lastInsertRowid } };
  }
  return {
    prepare: stmt,
    async batch(statements) {
      db.exec('BEGIN');
      try {
        const rows = statements.map(statement => statement.execute());
        db.exec('COMMIT');
        return rows;
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    },
  };
}

const compiled = resolve(process.env.READER_PROOF_DIR ?? 'dist/isolated-reader');
const retained = existsSync(resolve(compiled, 'tenant-site-worker.mjs'));
test('a later account batch failure rolls back both the reviewed claim and the reader deletion', async t => {
  const db = preparedDb(t, 'account');
  const at = Date.now();
  const verifiedAt = new Date(at).toISOString();
  const receipt = {
    consumerId: 'fixture-primary', email: 'fixture-primary@example.com', verifiedAt,
    requestUid: 'dsar_' + 'a'.repeat(16), subjectId: 'sub_' + 'b'.repeat(64),
    accountCheck: 'c'.repeat(64), requestType: 'erasure',
  };
  const reviewed = { id: crypto.randomUUID(), action: 'erase', at };
  const sql = (text, ...bindings) => db.prepare(text).bind(...bindings);
  await db.batch([
    sql("INSERT INTO consumer_accounts (id,email,email_verified_at,first_name,last_name) VALUES (?,?,?,'','')",
      receipt.consumerId, receipt.email, verifiedAt),
    sql("INSERT INTO consumer_accounts (id,email,email_verified_at,first_name,last_name) VALUES ('fixture-peer','fixture-peer@example.com',?,'','')",
      verifiedAt),
    sql('INSERT INTO consumer_data_requests VALUES (?,?,?,?,?,?,?)',
      receipt.requestUid, receipt.consumerId, verifiedAt, receipt.subjectId, receipt.accountCheck, receipt.requestType, verifiedAt),
    sql("INSERT INTO consumer_reader_choices VALUES ('choice-primary',?,'boxsized','save','fixture-article')", receipt.consumerId),
    sql("INSERT INTO consumer_reader_choices VALUES ('choice-peer','fixture-peer','boxsized','save','peer-article')"),
  ]);
  const claim = sql("INSERT INTO consumer_data_request_events VALUES (?,?,'erase','fixture-operator','fixture-review',?,NULL)",
    reviewed.id, receipt.requestUid, at);
  const reader = readerLifecycleBatchStatement(db, receipt, reviewed);
  const conflict = sql("INSERT INTO consumer_reader_choices VALUES ('choice-peer','fixture-peer','boxsized','save','duplicate')");
  await assert.rejects(db.batch([claim, reader, conflict]), /UNIQUE constraint failed/);
  assert.equal(await sql('SELECT id FROM consumer_data_request_events WHERE id=?', reviewed.id).first(), null);
  assert.equal((await sql('SELECT count(*) AS n FROM consumer_reader_choices').first()).n, 2);

  const [committed, removed] = await db.batch([claim, reader]);
  assert.equal(committed.meta.changes, 1);
  assert.equal(removed.meta.changes, 1);
  assert.deepEqual((await sql('SELECT id FROM consumer_reader_choices').all()).results.map(row => row.id), ['choice-peer']);
});

test('reader rehearsal uses the paired application handlers with separate transactional stores',
  { skip: !retained && 'the dedicated workflow supplies the verified compiled pair' }, async t => {
    t.mock.method(globalThis, 'fetch', () => assert.fail('external transport attempted'));
    const load = async file => (await import(pathToFileURL(resolve(compiled, file)).href)).default;
    const [tenant, leads] = await Promise.all([load('tenant-site-worker.mjs'), load('leads.mjs')]);
    const site = preparedDb(t, 'site');
    const account = preparedDb(t, 'account');
    const DB = preparedDb(t, 'leads');
    const env = { DB, DSAR_SIGNING_SECRET: fixtureKey(), CONSENT_ENC_KEY: fixtureKey(), BOOKING_LINK_SECRET: fixtureKey() };
    const ctx = { waitUntil() {} };
    const result = await verifyReaderPrivacy({
      account, leads: DB, run: '1', ownerSecret: fixtureKey(),
      create: options => fixtureAccount({ ...options, leads: env }),
      signup: (email, source, options) => signup(env, email, source, options),
      tenant: (request, fixture, secret, failure) => tenantRequest(tenant, request, {
        site, account, ctx, leads: (call, value) => leadsRequest(leads, call, { DB, ctx }, value),
      }, fixture, secret, failure),
    });
    assert.deepEqual(result, {
      lost: { status: 503, retry: 409, sellerAudits: 1, otherSeller: 'pending', selectedSeller: 'confirmed', outboundDelivery: 'blocked' },
      revoked: { status: 409, retry: 403, sellerAudits: 1, otherSeller: 'pending', selectedSeller: 'unsubscribed', outboundDelivery: 'blocked' },
    });
  });
