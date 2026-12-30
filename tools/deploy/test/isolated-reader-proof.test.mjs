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
import { verifyAuditChain } from '../../../services/leads/src/audit-log.js';
import { createDsarRequest, executeDsarErasure, getDsarRequest, verifyDsarRequest } from '../../../services/leads/src/dsar.js';
import { sha256 } from '../../../services/leads/src/ledger.js';
import { addInternalDnc } from '../../../services/leads/src/opt-out.js';
import { suppress } from '../../../services/leads/src/suppression.js';
import { plan, targets } from '../schema-rehearsal.mjs';
import { buildSeedSql, loadAllDomainConfigs } from '../../greenput/seed-all-domains.mjs';
import { recoverFixtureErasure, recoveryFixtureSchema } from './_isolated-privacy-recovery.mjs';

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

async function erasureFixture(t) {
  t.mock.method(globalThis, 'fetch', () => assert.fail('external transport attempted'));
  const account = preparedDb(t, 'account');
  const DB = preparedDb(t, 'leads');
  const leads = { DB, DSAR_SIGNING_SECRET: fixtureKey(), CONSENT_ENC_KEY: fixtureKey(), BOOKING_LINK_SECRET: fixtureKey() };
  const consumerId = 'reader-proof-lost-1';
  const email = consumerId + '@example.com';
  const review = { id: crypto.randomUUID(), actorId: 'fixture-operator', reviewId: 'fixture-review', at: Date.now() };
  await signup(leads, email, 'boxsized', { confirm: true });
  const created = await createDsarRequest(leads, {
    requestType: 'erasure', contact: email, source: 'greenput', intakeChannel: 'web_form',
  }, review.at);
  assert.equal(created.status, 201);
  assert.equal(created.body.verification.dispatched, false);
  const { requestUid, subjectId, clock: { receivedAt } } = created.body.request;
  const verified = await verifyDsarRequest(leads, requestUid, { code: 'fixture' }, review.at, {
    verifier: { checkCode: async ({ code }) => code === 'fixture' },
  });
  assert.equal(verified.status, 200);
  const { verifiedAt } = verified.body.request;
  const accountCheck = await sha256(JSON.stringify([requestUid, subjectId, email]));
  const receipt = { requestUid, subjectId, consumerId, email, verifiedAt, accountCheck, receivedAt, requestType: 'erasure' };
  const accountSql = (sql, ...values) => account.prepare(sql).bind(...values);
  const peerChoice = `INSERT INTO consumer_reader_choices VALUES ('choice-peer','fixture-peer','boxsized','save','peer-article')`;
  await account.batch([
    accountSql(recoveryFixtureSchema),
    accountSql("INSERT INTO consumer_accounts (id,email,email_verified_at,first_name,last_name) VALUES (?,?,?,'','')",
      consumerId, email, verifiedAt),
    accountSql("INSERT INTO consumer_accounts (id,email,email_verified_at,first_name,last_name) VALUES ('fixture-peer','fixture-peer@example.com',?,'','')",
      verifiedAt),
    accountSql('INSERT INTO consumer_data_requests VALUES (?,?,?,?,?,?,?)',
      requestUid, consumerId, verifiedAt, subjectId, accountCheck, receipt.requestType, receivedAt),
    accountSql('INSERT INTO consumer_data_subject_links (consumer_id,verified_at,subject_id) VALUES (?,?,?)',
      consumerId, verifiedAt, subjectId),
    accountSql("INSERT INTO consumer_reader_choices VALUES ('choice-primary',?,'boxsized','save','fixture-article')", consumerId),
    accountSql(peerChoice),
  ]);
  await suppress(leads, email, 'hard_bounce', 'boxsized');
  await addInternalDnc(leads, { email, subjectId, source: 'boxsized' });
  let leadsCalls = 0;
  async function eraseLeads(uid) {
    leadsCalls++;
    const response = await executeDsarErasure(leads, uid, { actorId: review.actorId }, Date.now(), {
      contractorNotifier: () => assert.fail('external notice attempted'),
    });
    assert.equal(response.status, 200);
    assert.equal(response.body.summary.scrubbedLeads, 1);
    assert.ok(response.body.summary.retainedConsentStubCount > 0);
    assert.ok(response.body.summary.appliedExceptions.includes('can_spam_suppression'));
    assert.ok(response.body.summary.appliedExceptions.includes('tcpa_internal_dnc'));
  }
  return {
    account, leads, receipt, review, eraseLeads, accountSql, peerChoice, leadsCalls: () => leadsCalls,
    leadsCase: async () => (await getDsarRequest(leads, requestUid)).body.request,
    choices: async () => (await accountSql('SELECT id FROM consumer_reader_choices ORDER BY id').all()).results.map(x => x.id),
    completion: () => accountSql("SELECT id FROM consumer_data_request_events WHERE request_uid=? AND action='erase'", requestUid).first(),
  };
}

test('a committed Leads erasure resumes after an account transaction failure without replaying Leads', async t => {
  const f = await erasureFixture(t);
  const count = async table => (await f.leads.DB.prepare(`SELECT count(*) AS n FROM ${table}`).first()).n;
  const suppressionCount = await count('suppressions');
  const dncCount = await count('internal_dnc');
  const batch = f.account.batch;
  const failAccount = t.mock.method(f.account, 'batch', async statements => {
    assert.equal((await f.leadsCase()).status, 'fulfilled');
    return batch([...statements, f.accountSql(f.peerChoice)]);
  });
  await assert.rejects(recoverFixtureErasure(f), /UNIQUE constraint failed/);
  assert.equal(await f.completion(), null);
  assert.deepEqual(await f.choices(), ['choice-peer', 'choice-primary']);
  assert.equal(f.leadsCalls(), 1);
  failAccount.mock.restore();

  await f.accountSql('DELETE FROM consumer_data_subject_links WHERE consumer_id=?', f.receipt.consumerId).run();
  await assert.rejects(recoverFixtureErasure(f), /Account linkage changed/);
  assert.equal(await f.completion(), null);
  await f.accountSql('INSERT INTO consumer_data_subject_links (consumer_id,verified_at,subject_id) VALUES (?,?,?)',
    f.receipt.consumerId, f.receipt.verifiedAt, f.receipt.subjectId).run();

  assert.deepEqual(await recoverFixtureErasure(f), { account: 'completed', removed: 1 });
  assert.equal((await f.completion()).id, f.review.id);
  assert.deepEqual(await f.choices(), ['choice-peer']);
  await f.accountSql("INSERT INTO consumer_reader_choices VALUES ('choice-new',?,'boxsized','save','new-article')",
    f.receipt.consumerId).run();
  assert.deepEqual(await recoverFixtureErasure(f), { account: 'already-completed', removed: 0 });
  assert.deepEqual(await f.choices(), ['choice-new', 'choice-peer']);
  assert.equal(f.leadsCalls(), 1);
  assert.equal(await count('suppressions'), suppressionCount);
  assert.equal(await count('internal_dnc'), dncCount);
  assert.equal((await verifyAuditChain(f.leads)).body.ok, true);
});

test('an ambiguous Leads attempt pauses retries until a matching fulfillment audit is readable', async t => {
  const f = await erasureFixture(t);
  const { promise: started, resolve: signalStarted } = Promise.withResolvers();
  const { promise: proceed, resolve: allowCommit } = Promise.withResolvers();
  const first = recoverFixtureErasure({ ...f, async eraseLeads(uid) {
    signalStarted();
    await proceed;
    await f.eraseLeads(uid);
    throw new Error('fixture lost the Leads reply');
  } });
  try {
    await Promise.race([started, first]);
    await assert.rejects(recoverFixtureErasure(f), /Leads requires reconciliation/);
    assert.equal(await f.completion(), null);
    assert.equal(f.leadsCalls(), 0);
  } finally {
    allowCommit();
  }
  await assert.rejects(first, /fixture lost the Leads reply/);
  assert.equal(await f.completion(), null);
  await assert.rejects(recoverFixtureErasure({ ...f, review: { ...f.review, reviewId: 'fixture-other-review' } }),
    /Erasure checkpoint conflicts/);
  assert.deepEqual(await recoverFixtureErasure(f), { account: 'completed', removed: 1 });
  assert.equal(f.leadsCalls(), 1);
  assert.deepEqual(await f.choices(), ['choice-peer']);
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
