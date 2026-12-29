import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { pathToFileURL } from 'node:url';
import { test } from 'node:test';
import { readerConfigs } from '../isolated-reader-deploy.mjs';
import { leadsRequest, tenantRequest, verifyReaderPrivacy } from '../isolated-reader-journey.mjs';
import { fixtureAccount, fixtureKey, signup } from '../isolated-reader-fixtures.mjs';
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
