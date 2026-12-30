import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { recoverReviewedReaderErasure } from '../../../libs/greenput/src/reviewed-reader-erasure.js';
import { d1 } from './_d1.mjs';
import { verifyAuditChain } from '../src/audit-log.js';
import { appendConsentRecord, registerDisclosure } from '../src/consent-ledger.js';
import { createDsarRequest, verifyDsarRequest } from '../src/dsar.js';
import leadsWorker from '../src/index.js';
import { iso, recordConsentText, sha256 } from '../src/ledger.js';
import { addInternalDnc } from '../src/opt-out.js';
import { suppress } from '../src/suppression.js';

const actorId = 'operator_' + 'a'.repeat(16);
const reviewId = 'review_' + 'b'.repeat(16);
const exampleEmail = 'synthetic+erasure@example.com';

async function fixture(t, email = exampleEmail) {
  const { db, DB } = d1();
  t.after(() => db.close());
  db.exec(readFileSync(new URL('../rehearsal/001-reviewed-dsar-erasure.sql', import.meta.url), 'utf8'));
  t.mock.method(globalThis, 'fetch', () => assert.fail('external transport attempted'));
  const key = () => btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))));
  const env = { DB, CONSENT_ENC_KEY: key(), DSAR_SIGNING_SECRET: key(), DSAR_ERASURE_SCOPE: 'isolated-synthetic' };
  const now = Date.now();
  const created = await createDsarRequest(env, { requestType: 'erasure', contact: email,
    intakeChannel: 'web_form', source: 'greenput' }, now);
  assert.equal(created.status, 201);
  assert.equal(created.body.verification.dispatched, false);
  const { id, requestUid, subjectId } = created.body.request;
  assert.equal((await verifyDsarRequest(env, requestUid, { code: 'fixture' }, now,
    { verifier: { checkCode: async ({ code }) => code === 'fixture' } })).status, 200);
  db.prepare(`INSERT INTO dsar_erasure_reviews (review_id,request_id,subject_id,verified_at,actor_id,approved_at,expires_at)
    VALUES (?,?,?,?,?,?,?)`)
    .run(reviewId, id, subjectId, iso(now), actorId, iso(now), iso(now + 60_000));
  db.prepare("INSERT INTO leads (email,source,consent_version) VALUES (?, 'boxsized', 'fixture')").run(email);
  await registerDisclosure(env, { versionId: 'fixture', text: 'Synthetic test consent.', source: 'boxsized' }, now);
  assert.equal((await appendConsentRecord(env, { subjectId, channel: 'email', purpose: 'marketing', sellerId: 'boxsized',
    eventType: 'grant', disclosureVersionId: 'fixture', captureMethod: 'web_form', source: 'boxsized', contact: email }, now)).status, 201);
  await addInternalDnc(env, { email, subjectId, source: 'boxsized' }, now);
  await suppress(env, email, 'hard_bounce', 'boxsized', now);
  const call = ({ binding = env, review = reviewId, actor = actorId, subject = subjectId, origin = 'https://leads.internal' } = {}) =>
    leadsWorker.fetch(new Request(`${origin}/dsar/requests/${requestUid}/reviewed-erasure`, {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-dsar-actor-id': actor },
      body: JSON.stringify({ reviewId: review, subjectId: subject }),
    }), binding, { waitUntil() {} });
  const state = () => {
    const n = (table, where = '') => db.prepare(`SELECT count(*) AS n FROM ${table} ${where}`).get().n;
    const { status, contact_enc: encrypted } = db.prepare('SELECT status,contact_enc FROM dsar_requests WHERE id=?').get(id);
    return { status, hasContact: Boolean(encrypted), leads: n('leads', "WHERE email NOT LIKE 'erased:%'"),
      sealed: n('consent_ledger_contacts'), erasures: n('consent_ledger', "WHERE event_type='erasure'"),
      commits: n('dsar_erasure_commits'), audits: n('compliance_audit_log', "WHERE event_action='dsar_erasure_fulfilled'"),
      dnc: n('internal_dnc'), suppressions: n('suppressions') };
  };
  return { db, env, call, state, id, subjectId, requestUid, verifiedAt: iso(now) };
}

test('an interruption at the Leads audit rolls back every write, then the exact reviewed request commits once', async t => {
  const f = await fixture(t);
  f.db.prepare(`INSERT INTO dsar_export_tokens
    (token_id,request_id,subject_id,format,token_hash,payload_hash,expires_at,created_at)
    VALUES ('fixture-export',?,?,'json',?,?,?,?)`).run(f.id, f.subjectId, await sha256('fixture-export-token'),
  await sha256('fixture-export-body'), iso(Date.parse(f.verifiedAt) + 60_000), f.verifiedAt);
  const exportToken = () => f.db.prepare('SELECT revoked_at FROM dsar_export_tokens').get();
  const before = f.state();
  f.db.exec(`CREATE TRIGGER fixture_audit_failure BEFORE INSERT ON compliance_audit_log
    WHEN NEW.event_action='dsar_erasure_fulfilled' BEGIN SELECT RAISE(ABORT,'fixture interrupted audit'); END`);
  assert.equal((await f.call()).status, 503);
  assert.deepEqual(f.state(), before);
  assert.equal(exportToken().revoked_at, null);
  f.db.exec('DROP TRIGGER fixture_audit_failure');

  const first = await f.call();
  assert.equal(first.status, 200);
  assert.equal(first.headers.get('cache-control'), 'private, no-store');
  const committed = await first.json();
  assert.equal(committed.state, 'completed');
  assert.equal(committed.summary.scrubbedLeads, 1);
  assert.equal(committed.summary.retainedConsentStubCount,
    f.db.prepare("SELECT count(*) AS n FROM consent_ledger WHERE event_type<>'erasure'").get().n);
  assert.equal(committed.summary.contractorNoticesSent, 0);
  assert.equal(exportToken().revoked_at, committed.completedAt);
  assert.deepEqual(f.state(), { status: 'fulfilled', hasContact: false, leads: 0, sealed: 0,
    erasures: 1, commits: 1, audits: 1, dnc: 1, suppressions: 1 });

  f.db.prepare("INSERT INTO leads (email,source,consent_version) VALUES (?, 'boxsized', 'fixture-new')").run(exampleEmail);
  assert.equal((await (await f.call()).json()).state, 'already-completed');
  assert.equal(f.state().leads, 1);
  assert.equal(f.state().commits, 1);
  assert.equal(f.state().audits, 1);
  assert.equal((await verifyAuditChain(f.env)).body.ok, true);
});

test('a lost D1 reply reconciles the commit and concurrent authorized requests share one completion', async t => {
  const f = await fixture(t);
  const original = f.env.DB.batch;
  t.mock.method(f.env.DB, 'batch', async statements => {
    await original(statements);
    throw new Error('fixture lost commit reply');
  });
  const outcomes = await Promise.all([f.call(), f.call()]);
  assert.deepEqual(outcomes.map(r => r.status), [200, 200]);
  assert.deepEqual(await Promise.all(outcomes.map(async r => (await r.json()).state)), ['already-completed', 'already-completed']);
  assert.equal(f.state().commits, 1);
  assert.equal(f.state().erasures, 1);
  assert.equal(f.state().audits, 1);
});

test('the reviewed route stays inert with default bindings and refuses changed review or delivery scope', async t => {
  const f = await fixture(t);
  const before = f.state();
  assert.equal((await f.call({ binding: { DB: f.env.DB } })).status, 404);
  assert.equal((await f.call({ origin: 'https://example.com' })).status, 404);
  assert.equal((await f.call({ review: 'review_' + 'c'.repeat(16) })).status, 409);
  assert.equal((await f.call({ actor: 'operator_' + 'd'.repeat(16) })).status, 409);
  assert.equal((await f.call({ subject: 'sub_' + 'e'.repeat(64) })).status, 409);
  f.db.exec("INSERT INTO lead_events (lead_id,type) SELECT id,'routed' FROM leads");
  assert.equal((await f.call()).status, 409);
  assert.deepEqual(f.state(), before);
  f.db.exec('DELETE FROM lead_events');
  const textHash = await recordConsentText(f.env, 'fixture', 'Synthetic inquiry consent.', Date.parse(f.verifiedAt));
  f.db.prepare(`INSERT INTO project_inquiries (source,tenant_id,project_slug,release_version,manifest_sha256,purpose,
    consent_version,consent_text_hash,consent_at,subject_id,email_enc,question_enc,ip_hash,submission_hash,legal_hold)
    VALUES ('warrendugan',(SELECT min(id) FROM tenants),'fixture',1,'fixture','project_inquiry',
      'fixture',?,?,?,'fixture','fixture','fixture','fixture',1)`).run(textHash, f.verifiedAt, f.subjectId);
  assert.equal((await f.call()).status, 409);
  assert.equal(f.db.prepare('SELECT erased_at FROM project_inquiries').get().erased_at, null);
  assert.deepEqual(f.state(), before);
  f.db.exec("UPDATE dsar_erasure_reviews SET revoked_at=approved_at");
  assert.equal((await f.call()).status, 409);
  assert.deepEqual(f.state(), before);
  const other = await fixture(t, 'unmarked@example.com');
  assert.equal((await other.call()).status, 409);
  assert.equal(other.state().commits, 0);
});

test('the account service reconciles a committed Leads transaction and claims its reader deletion once', async t => {
  const f = await fixture(t);
  const accountSchema = new URL('../../../apps/greenput-platform/workspace/schema.sql', import.meta.url);
  const account = d1(db => db.exec(readFileSync(accountSchema, 'utf8')));
  t.after(() => account.db.close());
  const consumerId = 'fixture-reader';
  const add = account.db.prepare('INSERT INTO consumer_accounts (id,email,email_verified_at,first_name,last_name) VALUES (?,?,?,\'\',\'\')');
  add.run(consumerId, exampleEmail, f.verifiedAt);
  add.run('fixture-peer', 'synthetic+peer@example.com', f.verifiedAt);
  const check = await sha256(JSON.stringify([f.requestUid, f.subjectId, exampleEmail]));
  account.db.prepare('INSERT INTO consumer_data_requests VALUES (?,?,?,?,?,?,?)')
    .run(f.requestUid, consumerId, f.verifiedAt, f.subjectId, check, 'erasure', f.verifiedAt);
  account.db.prepare('INSERT INTO consumer_data_subject_links (consumer_id,verified_at,subject_id) VALUES (?,?,?)')
    .run(consumerId, f.verifiedAt, f.subjectId);
  const addChoice = account.db.prepare("INSERT INTO consumer_reader_choices VALUES (?,?,'boxsized','save',?)");
  addChoice.run('primary-choice', consumerId, 'first-article');
  addChoice.run('peer-choice', 'fixture-peer', 'peer-article');
  const choices = () => account.db.prepare('SELECT id FROM consumer_reader_choices ORDER BY id').all().map(x => x.id);
  const args = { db: account.DB, leads: { fetch: req => leadsWorker.fetch(req, f.env, { waitUntil() {} }) },
    scope: 'isolated-synthetic', consumerId, requestUid: f.requestUid, actorId, reviewId };
  assert.deepEqual(await recoverReviewedReaderErasure({ ...args, scope: undefined }), { status: 404, state: 'unavailable' });

  account.db.exec(`CREATE TRIGGER fixture_account_failure BEFORE DELETE ON consumer_reader_choices
    BEGIN SELECT RAISE(ABORT,'fixture interrupted account deletion'); END`);
  assert.equal((await recoverReviewedReaderErasure(args)).status, 503);
  assert.equal(f.state().audits, 1);
  assert.equal(account.db.prepare('SELECT count(*) AS n FROM consumer_data_request_events').get().n, 0);
  assert.deepEqual(choices(), ['peer-choice', 'primary-choice']);
  account.db.exec('DROP TRIGGER fixture_account_failure');

  assert.deepEqual(await recoverReviewedReaderErasure(args), { status: 200, state: 'completed', removed: 1 });
  assert.equal(f.state().commits, 1);
  assert.equal(f.state().audits, 1);
  addChoice.run('later-choice', consumerId, 'later-article');
  assert.deepEqual(await recoverReviewedReaderErasure(args), { status: 200, state: 'already-completed' });
  assert.deepEqual(choices(), ['later-choice', 'peer-choice']);
  assert.equal(account.db.prepare('SELECT count(*) AS n FROM consumer_data_request_events').get().n, 1);
});
