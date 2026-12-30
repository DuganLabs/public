import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { d1 } from '../../../services/leads/test/_d1.mjs';
import { createDsarRequest, DSAR_DATA_MAP, verifyDsarRequest } from '../../../services/leads/src/dsar.js';
import leadsWorker from '../../../services/leads/src/index.js';
import { accountSchemaCandidates } from '../../../tools/deploy/consumer-account-schema.mjs';
import { ACCOUNT_EXPORT_VERSION, leadsExportFields, leadsSubjectExportFields } from '../src/account-export-contract.js';
import { platformExportTables } from '../src/account-export-map.js';
import { downloadSignedAccountExport, prepareSignedAccountExport } from '../src/account-export-release.js';
import { accountCheck } from '../src/platform-dsar.js';
import { assertPoolRefusals } from './account-pool-fixture.mjs';

const schema = new URL('../../../apps/greenput-platform/workspace/schema.sql', import.meta.url);
const rehearsal = new URL('../../../services/tenant-site/rehearsal/001-account-export-snapshots.sql', import.meta.url);
const email = 'synthetic+account-export@example.com';
const consumerId = 'fixture-account';
const reviewId = 'review_' + 'a'.repeat(16);

async function fixture(t) {
  t.mock.method(globalThis, 'fetch', () => assert.fail('external transport attempted'));
  const leads = d1();
  const account = d1(db => {
    db.exec(readFileSync(schema, 'utf8'));
    db.exec(readFileSync(rehearsal, 'utf8'));
  });
  t.after(() => { account.db.close(); leads.db.close(); });
  const key = () => btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))));
  const env = { DB: leads.DB, DSAR_EXPORT_SCOPE: 'isolated-synthetic', DSAR_SIGNING_SECRET: key(), CONSENT_ENC_KEY: key() };
  let clock = Date.now();
  const at = new Date(clock).toISOString();
  const created = await createDsarRequest(env, { contact: email, requestType: 'export', source: 'greenput', intakeChannel: 'web_form' }, clock);
  assert.equal(created.status, 201);
  assert.equal(created.body.verification.dispatched, false);
  const { requestUid, subjectId } = created.body.request;
  const verified = await verifyDsarRequest(env, requestUid, { code: 'fixture' }, clock,
    { verifier: { checkCode: async ({ code }) => code === 'fixture' } });
  assert.equal(verified.status, 200);
  leads.db.prepare(`INSERT INTO leads (email,source,consent_version,name) VALUES (?,'boxsized','fixture','Lead snapshot')`).run(email);
  leads.db.prepare('INSERT INTO consumer_preferences (subject_id,sale_share_opt_out,created_at,updated_at) VALUES (?,1,?,?)')
    .run(subjectId, at, at);
  const { db } = account;
  db.prepare(`INSERT INTO consumer_accounts (id,email,email_verified_at,first_name,last_name) VALUES (?,?,?,'Original','Profile')`)
    .run(consumerId, email, at);
  db.prepare(`INSERT INTO consumer_accounts (id,email,email_verified_at,first_name,last_name) VALUES
    ('fixture-peer','synthetic+peer@example.com',?,'Other','Account')`).run(at);
  db.prepare(`INSERT INTO consumer_data_requests VALUES (?,?,?,?,?,'export',?)`)
    .run(requestUid, consumerId, at, subjectId, await accountCheck(requestUid, subjectId, email), at);
  db.prepare('INSERT INTO consumer_data_subject_links (consumer_id,verified_at,subject_id) VALUES (?,?,?)').run(consumerId, at, subjectId);
  db.prepare(`INSERT INTO consumer_data_request_events VALUES ('fixture-release',?,'release','fixture-operator',?,?,?)`)
    .run(requestUid, reviewId, clock, clock + 120_000);
  db.prepare(`INSERT INTO consumer_reader_choices VALUES
    ('own-choice',?,'boxsized','save','initial-article'),('peer-choice','fixture-peer','boxsized','save','peer-article')`).run(consumerId);
  db.prepare(`INSERT INTO consumer_passkeys (id,consumer_id,credential_id,public_key,name) VALUES
    ('fixture-passkey',?,'credential-fixture-value','fixture-credential-key','Fixture device')`).run(consumerId);
  db.exec(`INSERT INTO workspaces (id,name) VALUES ('business-a','Fixture business'),('business-b','Other business');
    INSERT INTO users (id,workspace_id,first_name,last_name,email,role,password_hash)
      VALUES ('fixture-user','business-a','Fixture','Operator','synthetic+operator@example.com','owner','');
    INSERT INTO customers (id,workspace_id,first_name,last_name,email,created_by) VALUES
      ('linked-customer','business-a','Linked','Customer','synthetic+account-export@example.com','fixture-user'),
      ('unlinked-customer','business-b','Tenant','Peer','synthetic+account-export@example.com','fixture-user');
    INSERT INTO leads (id,workspace_id,first_name,last_name,created_by)
      VALUES ('platform-lead','business-a','Fixture','Lead','fixture-user');
    INSERT INTO opportunities (id,workspace_id,lead_id,customer_id,title,created_by)
      VALUES ('fixture-opportunity','business-a','platform-lead','linked-customer','Linked opportunity','fixture-user');
    INSERT INTO jobs (id,workspace_id,opportunity_id,customer_id,job_number,title,scheduled_start,scheduled_end,created_by,invoice_token)
      VALUES ('fixture-job','business-a','fixture-opportunity','linked-customer','job-1','Linked job','2027-01-04T09:00:00Z',
        '2027-01-04T10:00:00Z','fixture-user','fixture-invoice-capability');`);
  db.prepare(`INSERT INTO consumer_provider_links (id,consumer_id,workspace_id,customer_id)
    VALUES ('valid-link',?,'business-a','linked-customer')`).run(consumerId);

  const principal = { consumerId, verifiedAt: at };
  const [signingKey, encryptionKey] = await Promise.all([
    crypto.subtle.generateKey({ name: 'HMAC', hash: 'SHA-256', length: 256 }, false, ['sign', 'verify']),
    crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']),
  ]);
  const options = { db: account.DB, leads: { fetch: request => leadsWorker.fetch(request, env, { waitUntil() {} }) },
    scope: 'isolated-synthetic', principal, requestUid, signingKey, encryptionKey, now: () => clock };
  return { account, leads, env, options, at, advance: ms => { clock += ms; },
    snapshot: () => db.prepare('SELECT * FROM account_export_snapshots').get(),
    claimed: () => db.prepare("SELECT count(*) AS n FROM consumer_data_request_events WHERE action='download'").get().n };
}

async function issue(options) {
  const response = await prepareSignedAccountExport(options);
  assert.equal(response.status, 201);
  assert.equal(response.headers.get('cache-control'), 'private, no-store');
  return (await response.json()).token;
}

test('unresolved pool records prevent issuing a new signed export without writing either store', async t => {
  const f = await fixture(t);
  await assertPoolRefusals(f, consumerId, async stage => {
    const response = await prepareSignedAccountExport(f.options);
    assert.equal(response.status, 409, stage);
    assert.deepEqual(await response.json(), { error: 'coverage-review-required' }, stage);
    assert.equal(f.snapshot(), undefined, stage);
    assert.equal(f.claimed(), 0, stage);
  });
});

test('both export maps account for the tracked schema inventory and declared Leads stores', () => {
  assert.deepEqual(platformExportTables, [...accountSchemaCandidates().tables.map(x => x.table), 'consumer_data_events',
    'leads', 'pricing_quote_sessions', 'pricing_quote_events', 'pricing_photo_reviews'].sort());
  assert.deepEqual(Object.keys(leadsExportFields).sort(), [...DSAR_DATA_MAP.stores.filter(x => x.exportable).map(x => x.id),
    'contractor_notices', ...Object.keys(leadsSubjectExportFields)].sort());
});

test('a signed two-store release returns the encrypted snapshot once to its exact verified account', async t => {
  const f = await fixture(t);
  const token = await issue(f.options);
  const row = f.snapshot();
  assert.equal(row.map_version, ACCOUNT_EXPORT_VERSION);
  assert.ok(row.ciphertext.byteLength > 16);
  assert.equal(Buffer.from(row.ciphertext).includes(Buffer.from(email)), false);
  assert.equal(row.iv.byteLength, 12);
  f.account.db.exec("UPDATE consumer_accounts SET first_name='Later profile' WHERE id='fixture-account'");
  f.leads.db.exec("UPDATE leads SET name='Later Leads version'");
  assert.equal(await issue(f.options), token);

  const peer = { ...f.options, principal: { consumerId: 'fixture-peer', verifiedAt: f.at } };
  assert.equal((await downloadSignedAccountExport(peer, token)).status, 409);
  const [prefix, id, signature] = token.split('.');
  assert.equal((await downloadSignedAccountExport(f.options,
    `${prefix}.${id}.${signature[0] === 'A' ? 'B' : 'A'}${signature.slice(1)}`)).status, 404);
  assert.equal(f.claimed(), 0);
  const responses = await Promise.all([downloadSignedAccountExport(f.options, token), downloadSignedAccountExport(f.options, token)]);
  assert.deepEqual(responses.map(x => x.status).sort(), [200, 409]);
  const content = responses.find(x => x.status === 200);
  assert.equal(content.headers.get('cache-control'), 'private, no-store');
  assert.equal(content.headers.get('content-disposition'), 'attachment; filename="account-export.json"');
  const bytes = await content.arrayBuffer();
  assert.equal(Buffer.from(await crypto.subtle.digest('SHA-256', bytes)).toString('hex'), row.digest);
  const payload = JSON.parse(new TextDecoder().decode(bytes));
  assert.deepEqual(Object.keys(payload.stores.platform).sort(), platformExportTables);
  assert.equal(payload.stores.platform.consumer_accounts[0].first_name, 'Original');
  assert.deepEqual(payload.stores.platform.customers.map(x => x.id), ['linked-customer']);
  assert.deepEqual(payload.stores.platform.leads.map(x => x.id), ['platform-lead']);
  assert.deepEqual(payload.stores.platform.jobs.map(x => x.id), ['fixture-job']);
  assert.equal(Object.hasOwn(payload.stores.platform.jobs[0], 'invoice_token'), false);
  assert.deepEqual(payload.stores.platform.consumer_reader_choices.map(x => x.slug), ['initial-article']);
  assert.equal(payload.stores.platform.consumer_passkeys[0].name, 'Fixture device');
  assert.equal(Object.hasOwn(payload.stores.platform.consumer_passkeys[0], 'credential_id'), false);
  assert.equal(Object.hasOwn(payload.stores.platform.consumer_passkeys[0], 'public_key'), false);
  assert.equal(payload.stores.leads.leads[0].name, 'Lead snapshot');
  assert.equal(payload.stores.leads.consumer_preferences[0].sale_share_opt_out, 1);
  assert.equal(f.leads.db.prepare('SELECT count(*) AS n FROM dsar_export_tokens').get().n, 0);
  assert.equal(f.claimed(), 1);
  assert.equal(f.snapshot().ciphertext, null);
});

test('unclassified populated stores, disabled scope and incomplete Leads coverage issue no snapshot', async t => {
  const f = await fixture(t);
  assert.equal((await prepareSignedAccountExport({ ...f.options, scope: undefined })).status, 404);
  const legacy = "INSERT INTO consumers (id,email) VALUES ('unclassified-consumer','synthetic+legacy@example.com')";
  f.account.db.exec(legacy);
  assert.equal((await prepareSignedAccountExport(f.options)).status, 409);
  f.account.db.exec("DELETE FROM consumers WHERE id='unclassified-consumer'");
  f.account.db.prepare("UPDATE consumer_provider_links SET workspace_id='business-b' WHERE consumer_id=?").run(consumerId);
  assert.equal((await prepareSignedAccountExport(f.options)).status, 409);
  f.account.db.prepare("UPDATE consumer_provider_links SET workspace_id='business-a' WHERE consumer_id=?").run(consumerId);
  const subjectId = f.account.db.prepare('SELECT subject_id FROM consumer_data_requests').get().subject_id;
  const otherEmail = 'synthetic+changed@example.com';
  f.account.db.prepare('UPDATE consumer_accounts SET email=? WHERE id=?').run(otherEmail, consumerId);
  f.account.db.prepare('UPDATE consumer_data_requests SET account_check=?')
    .run(await accountCheck(f.options.requestUid, subjectId, otherEmail));
  assert.equal((await prepareSignedAccountExport(f.options)).status, 409);
  f.account.db.prepare('UPDATE consumer_accounts SET email=? WHERE id=?').run(email, consumerId);
  f.account.db.prepare('UPDATE consumer_data_requests SET account_check=?')
    .run(await accountCheck(f.options.requestUid, subjectId, email));
  f.leads.db.exec('DROP TABLE precontact_decisions');
  assert.equal((await prepareSignedAccountExport(f.options)).status, 409);
  assert.equal(f.snapshot(), undefined);
  assert.equal(f.claimed(), 0);
});

test('a failed atomic claim leaves the token usable, and a revoked subject leaves it unclaimed', async t => {
  const f = await fixture(t);
  const token = await issue(f.options);
  f.account.db.exec(`CREATE TRIGGER fixture_cleanup_failure BEFORE UPDATE ON account_export_snapshots
    BEGIN SELECT RAISE(ABORT,'fixture interrupted account cleanup'); END`);
  assert.equal((await downloadSignedAccountExport(f.options, token)).status, 503);
  assert.equal(f.claimed(), 0);
  assert.ok(f.snapshot().ciphertext);
  f.account.db.exec('DROP TRIGGER fixture_cleanup_failure');
  const original = f.options.leads.fetch;
  const changingLink = { fetch: async req => {
    const response = await original(req);
    f.account.db.exec('DELETE FROM consumer_data_subject_links');
    return response;
  } };
  assert.equal((await downloadSignedAccountExport({ ...f.options, leads: changingLink }, token)).status, 409);
  assert.equal(f.claimed(), 0);
  const row = f.snapshot();
  f.account.db.prepare('INSERT INTO consumer_data_subject_links (consumer_id,verified_at,subject_id) VALUES (?,?,?)')
    .run(row.consumer_id, row.verified_at, row.subject_id);
  assert.equal((await downloadSignedAccountExport(f.options, token)).status, 200);
  assert.equal(f.claimed(), 1);
});

test('tampered ciphertext, an erased Leads identity and an expired approval cannot release the export', async t => {
  const f = await fixture(t);
  const token = await issue(f.options);
  const original = f.snapshot().ciphertext;
  f.account.db.prepare('UPDATE account_export_snapshots SET ciphertext=?').run(new Uint8Array(original.length));
  assert.equal((await downloadSignedAccountExport(f.options, token)).status, 503);
  f.account.db.prepare('UPDATE account_export_snapshots SET ciphertext=?').run(original);
  const sealed = f.leads.db.prepare('SELECT contact_enc FROM dsar_requests').get().contact_enc;
  f.leads.db.exec('UPDATE dsar_requests SET contact_enc=NULL');
  assert.equal((await prepareSignedAccountExport(f.options)).status, 409);
  assert.equal((await downloadSignedAccountExport(f.options, token)).status, 409);
  f.leads.db.prepare('UPDATE dsar_requests SET contact_enc=?').run(sealed);
  f.advance(120_001);
  assert.equal((await downloadSignedAccountExport(f.options, token)).status, 409);
  assert.equal(f.claimed(), 0);
});
