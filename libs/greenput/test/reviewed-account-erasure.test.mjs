import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { d1 } from '../../../services/leads/test/_d1.mjs';
import { verifyAuditChain } from '../../../services/leads/src/audit-log.js';
import { appendConsentRecord, registerDisclosure } from '../../../services/leads/src/consent-ledger.js';
import { createDsarRequest, verifyDsarRequest } from '../../../services/leads/src/dsar.js';
import leadsWorker from '../../../services/leads/src/index.js';
import { addInternalDnc } from '../../../services/leads/src/opt-out.js';
import { suppress } from '../../../services/leads/src/suppression.js';
import { ACCOUNT_ERASURE_VERSION, leadsErasurePolicy, platformErasurePolicy } from '../src/account-erasure-policy.js';
import { leadsExportFields } from '../src/account-export-contract.js';
import { platformExportTables } from '../src/account-export-map.js';
import { reviewAccountErasure } from '../src/reviewed-account-erasure.js';
import { accountCheck } from '../src/platform-dsar.js';
import { assertPoolRefusals } from './account-pool-fixture.mjs';

const email = 'synthetic+whole-account@example.com';
const consumerId = 'fixture-member';
const reviewId = 'review_' + 'a'.repeat(16);
const actorId = 'operator_' + 'b'.repeat(16);
const root = new URL('../../../', import.meta.url);
const sqlFile = file => readFileSync(new URL(file, root), 'utf8');
const iso = now => new Date(now).toISOString();

async function fixture(t) {
  t.mock.method(globalThis, 'fetch', () => assert.fail('external transport attempted'));
  const leads = d1();
  const account = d1(db => {
    db.exec(sqlFile('apps/greenput-platform/workspace/schema.sql'));
    db.exec(sqlFile('services/tenant-site/rehearsal/001-account-export-snapshots.sql'));
    db.exec(sqlFile('services/tenant-site/rehearsal/002-account-erasure.sql'));
  });
  t.after(() => { account.db.close(); leads.db.close(); });
  leads.db.exec(sqlFile('services/leads/rehearsal/001-reviewed-dsar-erasure.sql'));
  const secret = () => btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))));
  const env = { DB: leads.DB, DSAR_ERASURE_SCOPE: 'isolated-synthetic', DSAR_SIGNING_SECRET: secret(), CONSENT_ENC_KEY: secret() };
  const now = Date.now();
  const at = iso(now);
  const created = await createDsarRequest(env, { contact: email, requestType: 'erasure', source: 'greenput', intakeChannel: 'web_form' }, now);
  assert.equal(created.status, 201);
  assert.equal(created.body.verification.dispatched, false);
  const { id, requestUid, subjectId } = created.body.request;
  assert.equal((await verifyDsarRequest(env, requestUid, { code: 'fixture' }, now,
    { verifier: { checkCode: async ({ code }) => code === 'fixture' } })).status, 200);
  const digest = await accountCheck(requestUid, subjectId, email);
  leads.db.prepare('INSERT INTO dsar_erasure_reviews VALUES (?,?,?,?,?,?,?,NULL,?,?)')
    .run(reviewId, id, subjectId, at, actorId, at, iso(now + 120_000), ACCOUNT_ERASURE_VERSION, digest);
  leads.db.prepare("INSERT INTO leads (email,source,consent_version,name) VALUES (?,'boxsized','fixture','Synthetic Lead')").run(email);
  leads.db.exec("INSERT INTO leads (email,source,consent_version) VALUES ('synthetic+peer@example.com','boxsized','fixture')");
  await registerDisclosure(env, { versionId: 'fixture', text: 'Fixture consent.', source: 'boxsized' }, now);
  assert.equal((await appendConsentRecord(env, { subjectId, channel: 'email', purpose: 'marketing', sellerId: 'boxsized',
    eventType: 'grant', disclosureVersionId: 'fixture', captureMethod: 'web_form', source: 'boxsized', contact: email }, now)).status, 201);
  await addInternalDnc(env, { email, subjectId, source: 'boxsized' }, now);
  await suppress(env, email, 'hard_bounce', 'boxsized', now);
  leads.db.prepare(`INSERT INTO preferences_link_requests
    (subject_id,contact_hash,contact_channel,contact_masked,nonce,issued_at,expires_at)
    VALUES (?,'fixture','email','fixture','fixture',?,?)`).run(subjectId, at, iso(now + 120_000));
  leads.db.prepare(`INSERT INTO opt_out_review_queue
    (subject_id,contact_hash,message_excerpt_enc,classification,status,due_at,created_at)
    VALUES (?,'fixture','fixture sealed text','free_text_opt_out','confirmed_opt_out',?,?)`).run(subjectId, at, at);

  const { db } = account;
  db.prepare(`INSERT INTO consumer_accounts (id,email,first_name,last_name,phone,verified_phone,phone_verified_at,email_verified_at,last_seen_at)
    VALUES (?,?,'Fixture','Member','5550100','5550100',?,?,?)`).run(consumerId, email, at, at, at);
  db.prepare(`INSERT INTO consumer_accounts (id,email,first_name,last_name,email_verified_at)
    VALUES ('fixture-peer','synthetic+peer@example.com','Peer','Account',?)`).run(at);
  db.prepare(`INSERT INTO consumer_data_requests VALUES (?,?,?,?,?,'erasure',?)`).run(requestUid, consumerId, at, subjectId, digest, at);
  db.prepare('INSERT INTO consumer_data_subject_links (consumer_id,verified_at,subject_id) VALUES (?,?,?)').run(consumerId, at, subjectId);
  db.prepare('INSERT INTO account_erasure_reviews VALUES (?,?,?,?,?,?,?,?,?,?,NULL)')
    .run(reviewId, requestUid, consumerId, subjectId, at, digest, actorId, ACCOUNT_ERASURE_VERSION, now, now + 120_000);
  db.prepare(`INSERT INTO consumer_reader_choices VALUES
    ('fixture-choice',?,'boxsized','save','fixture-article'),('peer-choice','fixture-peer','boxsized','save','peer-article')`).run(consumerId);
  db.prepare(`INSERT INTO consumer_passkeys (id,consumer_id,credential_id,public_key) VALUES
    ('fixture-passkey',?,'fixture-credential','fixture-key'),('peer-passkey','fixture-peer','peer-credential','peer-key')`).run(consumerId);
  db.prepare(`INSERT INTO consumer_oauth_identities (id,consumer_id,provider,provider_subject,email)
    VALUES ('fixture-oauth',?,'apple','fixture-subject',?)`).run(consumerId, email);
  db.prepare(`INSERT INTO email_verification_tokens VALUES ('fixture-check','consumer',?,?,'fixture-hash',?,NULL,?)`)
    .run(consumerId, email, iso(now + 120_000), at);
  db.prepare(`INSERT INTO tenant_memberships VALUES ('boxsized',?,'consumer','open',?,'fixture',NULL,NULL)`).run(consumerId, now);
  db.exec(`INSERT INTO workspaces (id,name) VALUES ('fixture-workspace','Fixture tenant');
    INSERT INTO users (id,workspace_id,first_name,last_name,email,role,password_hash)
      VALUES ('fixture-user','fixture-workspace','Fixture','Staff','synthetic+staff@example.com','owner','');
    INSERT INTO customers (id,workspace_id,first_name,last_name,email,created_by) VALUES
      ('fixture-customer','fixture-workspace','Tenant','Customer','synthetic+whole-account@example.com','fixture-user'),
      ('peer-customer','fixture-workspace','Tenant','Peer','synthetic+peer@example.com','fixture-user');
    INSERT INTO payments (id,workspace_id,customer_id,amount,currency,status)
      VALUES ('fixture-payment','fixture-workspace','fixture-customer',4500,'usd','succeeded');
    INSERT INTO consumer_data_businesses VALUES ('fixture-workspace',1,1,'boxsized',10,NULL);`);
  db.prepare(`INSERT INTO consumer_provider_links (id,consumer_id,workspace_id,customer_id)
    VALUES ('fixture-link',?,'fixture-workspace','fixture-customer'),('peer-link','fixture-peer','fixture-workspace','peer-customer')`).run(consumerId);
  db.prepare(`INSERT INTO portal_tokens (id,workspace_id,customer_id,token,expires_at) VALUES
    ('fixture-portal','fixture-workspace','fixture-customer','fixture-capability',?),
    ('peer-portal','fixture-workspace','peer-customer','peer-capability',?)`).run(iso(now + 120_000), iso(now + 120_000));
  db.prepare(`INSERT INTO consumer_data_policies (id,workspace_id,version,purpose,explanation,mode,
    fields_json,access_ms,retention_ms,retention_trigger,approved_at)
    VALUES ('fixture-policy','fixture-workspace','v1','transaction','Fixture only','grant_keep','["email"]',1000,2000,'granted',?)`)
    .run(now - 20_000);
  db.prepare(`INSERT INTO consumer_data_grants (id,consumer_id,link_id,workspace_id,tenant_id,contractor_id,policy_id,
    version,explanation,purpose,mode,fields_json,granted_at,expires_at,retention_trigger,trigger_at,retain_until,snapshot_json)
    VALUES ('fixture-grant',?,'fixture-link','fixture-workspace',1,1,'fixture-policy','v1','Fixture only','transaction',
      'grant_keep','["email"]',?,?,'granted',?,?,?)`).run(consumerId, now - 10_000, now - 9_000,
  now - 10_000, now - 8_000, JSON.stringify({ email }));
  const exportUid = 'dsar_' + 'c'.repeat(16);
  db.prepare(`INSERT INTO consumer_data_requests VALUES (?,?,?,?,?,'export',?)`).run(exportUid, consumerId, at, subjectId, digest, at);
  db.prepare(`INSERT INTO account_export_snapshots VALUES (?,?,?,?,?,?,?,?,'export',?,?,?,?,?,?,?)`)
    .run('fixture-snapshot', 'fixture-release', exportUid, consumerId, subjectId, digest, at, at,
      reviewId, now, 'synthetic-account-export-v1', now + 120_000, 'fixture-digest', new Uint8Array(12), new Uint8Array(17));
  const calls = [];
  const leadsBinding = { fetch: request => {
    calls.push(new URL(request.url).pathname.split('/').at(-1));
    return leadsWorker.fetch(request, env, { waitUntil() {} });
  } };
  const input = { scope: 'isolated-synthetic', db: account.DB, leads: leadsBinding, consumerId, requestUid, reviewId, actorId };
  const leadState = () => leads.db.prepare('SELECT status,contact_enc,fulfillment_summary_json FROM dsar_requests WHERE id=?').get(id);
  const count = (db, table) => db.prepare(`SELECT count(*) AS n FROM ${table}`).get().n;
  const hold = (kind, holdId, due) => db.prepare(`INSERT INTO consumer_data_obligations VALUES
    (?,'fixture-grant',?,'fixture retention','fixture','v1','fixture',?,?,NULL,NULL)`).run(holdId, kind, now - 500, due);
  return { input, calls, leads, account, leadState, count, now, at, env, hold };
}

test('the approved erasure actions cover the exact 41 platform tables and 18 Leads projections', () => {
  assert.deepEqual(Object.values(platformErasurePolicy).flat().sort(), platformExportTables);
  assert.deepEqual(Object.values(leadsErasurePolicy).flat().sort(), Object.keys(leadsExportFields).sort());
});

test('a read-only plan precedes an audited erasure that preserves tenant work, financial evidence and peers', async t => {
  const f = await fixture(t);
  const db = f.account.db;
  const leads = f.leads.db;
  const profile = () => db.prepare('SELECT * FROM consumer_accounts WHERE id=?').get(consumerId);
  const retained = () => ({ customer: db.prepare("SELECT * FROM customers WHERE id='fixture-customer'").get(),
    payment: db.prepare("SELECT * FROM payments WHERE id='fixture-payment'").get(),
    peer: db.prepare("SELECT * FROM consumer_accounts WHERE id='fixture-peer'").get() });
  const baseline = retained();
  const audits = f.count(leads, 'compliance_audit_log');
  assert.equal((await reviewAccountErasure({ ...f.input, scope: 'disabled' })).status, 404);
  const subjectId = leads.prepare('SELECT subject_id FROM dsar_requests').get().subject_id;
  const readerAction = await leadsWorker.fetch(new Request(`https://leads.internal/dsar/requests/${f.input.requestUid}/reviewed-erasure`, {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-dsar-actor-id': actorId },
    body: JSON.stringify({ reviewId, subjectId }),
  }), f.env, { waitUntil() {} });
  assert.equal(readerAction.status, 409);
  assert.deepEqual(await reviewAccountErasure(f.input), { status: 200, state: 'ready', dryRun: true, stores: { platform: 41, leads: 18 } });
  assert.equal(f.count(db, 'account_erasure_commits'), 0);
  assert.equal(f.count(leads, 'dsar_erasure_commits'), 0);
  assert.equal(f.count(leads, 'compliance_audit_log'), audits);
  assert.equal(profile().email, email);
  assert.equal((await reviewAccountErasure({ ...f.input, dryRun: false })).state, 'completed');
  assert.match(profile().email, /^erased\+[a-f0-9-]+@example\.com$/);
  assert.equal(profile().first_name, '');
  assert.equal(profile().phone, '');
  assert.equal(profile().verified_phone, null);
  assert.equal(profile().email_verified_at, null);
  assert.deepEqual(retained(), baseline);
  assert.deepEqual(db.prepare('SELECT id FROM consumer_passkeys').all().map(x => x.id), ['peer-passkey']);
  assert.deepEqual(db.prepare('SELECT id FROM consumer_reader_choices').all().map(x => x.id), ['peer-choice']);
  assert.deepEqual(db.prepare('SELECT id FROM consumer_provider_links').all().map(x => x.id), ['peer-link']);
  assert.deepEqual(db.prepare('SELECT id FROM portal_tokens').all().map(x => x.id), ['peer-portal']);
  for (const table of ['consumer_oauth_identities', 'consumer_data_subject_links', 'email_verification_tokens']) {
    assert.equal(f.count(db, table), 0);
  }
  assert.equal(db.prepare('SELECT ciphertext FROM account_export_snapshots').get().ciphertext, null);
  assert.equal(db.prepare('SELECT revoked_by FROM tenant_memberships').get().revoked_by, actorId);
  assert.deepEqual({ ...db.prepare('SELECT snapshot_json IS NULL AS removed,erased_at IS NOT NULL AS receipt FROM consumer_data_grants').get() },
    { removed: 1, receipt: 1 });
  assert.equal(leads.prepare('SELECT count(*) AS n FROM leads WHERE email=?').get(email).n, 0);
  assert.equal(leads.prepare("SELECT count(*) AS n FROM leads WHERE email='synthetic+peer@example.com'").get().n, 1);
  assert.equal(f.count(leads, 'suppressions'), 1);
  assert.equal(f.count(leads, 'internal_dnc'), 1);
  assert.equal(f.count(leads, 'consent_ledger_contacts'), 0);
  assert.ok(leads.prepare('SELECT revoked_at FROM preferences_link_requests').get().revoked_at);
  assert.equal(leads.prepare('SELECT message_excerpt_enc FROM opt_out_review_queue').get().message_excerpt_enc, null);
  assert.equal(f.leadState().status, 'fulfilled');
  assert.equal(JSON.parse(f.leadState().fulfillment_summary_json).accountErasureCommitted, true);
  assert.equal(f.count(leads, 'dsar_account_erasure_receipts'), 1);
  assert.equal((await verifyAuditChain(f.env)).body.ok, true);
  assert.throws(() => db.exec('DELETE FROM account_erasure_commits'), /append-only/);
  assert.throws(() => leads.exec('DELETE FROM dsar_account_erasure_receipts'), /append-only/);
});

test('unresolved pool records stop erasure before either store is changed', async t => {
  const f = await fixture(t);
  await assertPoolRefusals(f, consumerId, async stage => {
    for (const dryRun of [true, false]) {
      assert.deepEqual(await reviewAccountErasure({ ...f.input, dryRun }),
        { status: 409, state: 'coverage-review-required', dryRun }, stage);
    }
    assert.deepEqual(f.calls, [], stage);
    assert.equal(f.leadState().status, 'verified', stage);
  });
});

test('a dated hold, independent retention, or unknown identity blocks writes to both stores', async t => {
  const f = await fixture(t);
  const db = f.account.db;
  const execute = () => reviewAccountErasure({ ...f.input, dryRun: false });
  f.hold('legal_hold', 'fixture-expired-hold', f.now - 1);
  assert.equal((await execute()).state, 'retention-hold');
  db.prepare("UPDATE consumer_data_obligations SET released_at=? WHERE id='fixture-expired-hold'").run(f.now);
  f.hold('mandatory', 'fixture-independent', f.now + 120_000);
  assert.equal((await execute()).state, 'retention-hold');
  db.prepare("UPDATE consumer_data_obligations SET released_at=? WHERE id='fixture-independent'").run(f.now);
  db.exec("INSERT INTO consumers (id,email) VALUES ('unmapped','synthetic+unknown@example.com')");
  assert.equal((await execute()).state, 'coverage-review-required');
  assert.deepEqual(f.calls, []);
  db.exec("DELETE FROM consumers WHERE id='unmapped'; UPDATE consumer_provider_links SET customer_id='fixture-customer' WHERE id='peer-link'");
  assert.equal((await execute()).state, 'coverage-review-required');
  assert.deepEqual(f.calls, []);
  db.exec("UPDATE consumer_provider_links SET customer_id='peer-customer' WHERE id='peer-link'");
  f.leads.db.exec("UPDATE opt_out_review_queue SET status='pending'");
  assert.equal((await execute()).state, 'leads-review-required');
  assert.deepEqual(f.calls, ['account-erasure-plan']);
  assert.equal(f.count(f.leads.db, 'dsar_erasure_commits'), 0);
  assert.equal(f.count(db, 'account_erasure_commits'), 0);
  assert.equal(f.leadState().status, 'verified');
  assert.ok(f.leadState().contact_enc);
});

test('account rollback, a later hold and an F11 interruption resume the same two durable receipts', async t => {
  const f = await fixture(t);
  const db = f.account.db;
  const leads = f.leads.db;
  const execute = () => reviewAccountErasure({ ...f.input, dryRun: false });
  db.exec(`CREATE TRIGGER fixture_profile_failure BEFORE UPDATE ON consumer_accounts
    BEGIN SELECT RAISE(ABORT,'fixture interrupted account batch'); END`);
  assert.equal((await execute()).status, 503);
  assert.equal(f.leadState().status, 'in_progress');
  assert.equal(f.count(leads, 'dsar_erasure_commits'), 1);
  assert.equal(f.count(db, 'account_erasure_commits'), 0);
  assert.equal(f.count(db, 'consumer_passkeys'), 2);
  db.exec('DROP TRIGGER fixture_profile_failure');
  const holdDuringRecovery = { fetch: async request => {
    const response = await f.input.leads.fetch(request);
    if (new URL(request.url).pathname.endsWith('/account-erasure-plan')) f.hold('legal_hold', 'fixture-late-hold', null);
    return response;
  } };
  assert.deepEqual(await reviewAccountErasure({ ...f.input, leads: holdDuringRecovery, dryRun: false }),
    { status: 409, state: 'retention-hold', leadsCommitted: true });
  assert.equal(f.leadState().status, 'in_progress');
  db.prepare("UPDATE consumer_data_obligations SET released_at=? WHERE id='fixture-late-hold'").run(f.now);
  leads.exec(`CREATE TRIGGER fixture_audit_failure BEFORE INSERT ON compliance_audit_log
    WHEN NEW.event_action='dsar_account_erasure_fulfilled' BEGIN SELECT RAISE(ABORT,'fixture interrupted completion audit'); END`);
  assert.equal((await execute()).status, 503);
  assert.equal(f.leadState().status, 'in_progress');
  assert.equal(f.count(leads, 'dsar_account_erasure_receipts'), 0);
  assert.equal(f.count(db, 'account_erasure_commits'), 1);
  leads.exec('DROP TRIGGER fixture_audit_failure');
  db.prepare("INSERT INTO consumer_reader_choices VALUES ('later-choice',?,'boxsized','save','later-article')").run(consumerId);
  assert.equal((await execute()).state, 'completed');
  assert.equal((await execute()).state, 'completed');
  assert.equal(f.calls.filter(x => x === 'account-erasure-apply').length, 1);
  assert.equal(f.count(leads, 'dsar_account_erasure_receipts'), 1);
  assert.equal(leads.prepare("SELECT count(*) AS n FROM compliance_audit_log WHERE event_action='dsar_account_erasure_fulfilled'").get().n, 1);
  assert.deepEqual(db.prepare('SELECT id FROM consumer_reader_choices ORDER BY id').all().map(x => x.id), ['later-choice', 'peer-choice']);
});
