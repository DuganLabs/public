import { WorkerEntrypoint, WorkflowEntrypoint } from 'cloudflare:workers';
import leadsProduct from './leads.mjs';
import { createDsarRequest, verifyDsarRequest } from '../../services/leads/src/dsar.js';
import { recordConsentText } from '../../services/leads/src/ledger.js';
import { ACCOUNT_ERASURE_VERSION } from '../../libs/greenput/src/account-erasure-policy.js';
import { accountCheck } from '../../libs/greenput/src/platform-dsar.js';
import { prepareSignedAccountExport, downloadSignedAccountExport } from '../../libs/greenput/src/account-export-release.js';
import { reviewAccountErasure } from '../../libs/greenput/src/reviewed-account-erasure.js';
import { assertFixtureSchema, assertHistoricalRows, rightsScope } from './isolated-account-rights-contract.mjs';

globalThis.fetch = async () => { throw new Error('External transport disabled for account rights proof'); };
const unavailable = () => new Response(null, { status: 404 });
const denied = () => ({ status: 404, body: '' });
export default { fetch: unavailable };

const check = (value, label) => { if (!value) throw new Error('Account rights proof: ' + label); };
const key = () => btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))));
const reference = prefix => prefix + '_' + crypto.randomUUID().replaceAll('-', '');
const bindings = env => env.RIGHTS_SCOPE === rightsScope && /^[1-9][0-9]{0,19}$/.test(env.EXPECTED_RUN ?? '')
  && /^[a-f0-9]{40}$/.test(env.EXPECTED_SOURCE ?? '');
const queries = (db, sql, ...args) => db.prepare(sql).bind(...args);
const count = async (db, sql, ...args) => (await queries(db, sql, ...args).first()).n;
const faultAtEnd = (db, query, ...args) => ({ prepare: db.prepare.bind(db),
  batch: statements => db.batch([...statements, queries(db, query, ...args)]) });
const duplicateAccount = `INSERT INTO account_erasure_commits SELECT * FROM account_erasure_commits WHERE request_uid=?`;
const duplicateAudit = `INSERT INTO dsar_account_erasure_receipts SELECT * FROM dsar_account_erasure_receipts WHERE account_commit_id=?`;

export class PrivateAccountRightsLeads extends WorkerEntrypoint {
  async run(request, fixture) {
    if (!bindings(this.env) || fixture?.run !== this.env.EXPECTED_RUN || fixture.source !== this.env.EXPECTED_SOURCE
      || !/^dsar_[a-f0-9]{16,64}$/.test(fixture.requestUid ?? '')
      || !/^[a-zA-Z0-9+/]{43}=$/.test(fixture.key ?? '') || request.method !== 'POST') return denied();
    const { origin, pathname, search } = new URL(request.url);
    const base = '/dsar/requests/' + fixture.requestUid + '/';
    if (origin !== 'https://leads.internal' || search || !pathname.startsWith(base)) return denied();
    const action = pathname.slice(base.length);
    const exportActions = ['export-snapshot', 'export-snapshot-check'];
    const erasureActions = ['account-erasure-plan', 'account-erasure-apply', 'account-erasure-finish'];
    const allowed = fixture.kind === 'export' ? exportActions : ['erase', 'held'].includes(fixture.kind) ? erasureActions : [];
    if (!allowed.includes(action) || (fixture.auditFailure && action !== 'account-erasure-finish')) return denied();
    let db = this.env.LEADS_DB;
    if (fixture.auditFailure) {
      const { accountCommitId } = await request.clone().json();
      if (!/^[a-f0-9-]{36}$/.test(accountCommitId ?? '')) return denied();
      db = faultAtEnd(db, duplicateAudit, accountCommitId);
    }
    const response = await leadsProduct.fetch(request, { DB: db, CONSENT_ENC_KEY: fixture.key,
      DSAR_EXPORT_SCOPE: 'isolated-synthetic', DSAR_ERASURE_SCOPE: 'isolated-synthetic' }, this.ctx);
    return { status: response.status, body: await response.text() };
  }
}

async function seed({ account, leads, runner }, kind, now) {
  const consumerId = `rights-${runner.EXPECTED_RUN}-${kind}`;
  const email = `synthetic+${consumerId}@example.com`;
  const requestType = kind === 'export' ? 'export' : 'erasure';
  const at = new Date(now).toISOString();
  const expires = now + 240_000;
  const created = await createDsarRequest(leads, { contact: email, requestType, source: 'greenput', intakeChannel: 'web_form' }, now);
  check(created.status === 201 && created.body.verification.dispatched === false, 'synthetic intake');
  const { id, requestUid, subjectId } = created.body.request;
  const verified = await verifyDsarRequest(leads, requestUid, { code: 'fixture' }, now,
    { verifier: { checkCode: async ({ code }) => code === 'fixture' } });
  check(verified.status === 200, 'synthetic identity');
  const accountDigest = await accountCheck(requestUid, subjectId, email);
  const reviewId = reference('review');
  const actorId = reference('operator');
  const a = (sql, ...args) => queries(account, sql, ...args);
  await account.batch([
    a("INSERT INTO consumer_accounts (id,email,first_name,last_name,email_verified_at) VALUES (?,?,'Fixture','Account',?)", consumerId, email, at),
    a('INSERT INTO consumer_data_requests VALUES (?,?,?,?,?,?,?)', requestUid, consumerId, at, subjectId, accountDigest, requestType, at),
    a('INSERT INTO consumer_data_subject_links (consumer_id,verified_at,subject_id) VALUES (?,?,?)', consumerId, at, subjectId),
    a("INSERT INTO consumer_reader_choices VALUES (?,?,'boxsized','save','fixture-article')", consumerId, consumerId),
    kind === 'export' ? a("INSERT INTO consumer_data_request_events VALUES (?,?,'release',?,?,?,?)",
      reference('release'), requestUid, actorId, reviewId, now, expires)
    : a('INSERT INTO account_erasure_reviews VALUES (?,?,?,?,?,?,?,?,?,?,NULL)',
      reviewId, requestUid, consumerId, subjectId, at, accountDigest, actorId, ACCOUNT_ERASURE_VERSION, now, expires),
  ]);
  const l = (sql, ...args) => queries(leads.DB, sql, ...args);
  await l("INSERT INTO leads (email,source,consent_version,name) VALUES (?,'boxsized','fixture','Synthetic proof')", email).run();
  if (kind !== 'export') await l('INSERT INTO dsar_erasure_reviews VALUES (?,?,?,?,?,?,?,NULL,?,?)', reviewId, id,
    subjectId, at, actorId, at, new Date(expires).toISOString(), ACCOUNT_ERASURE_VERSION, accountDigest).run();
  if (kind === 'held') {
    const text = await recordConsentText(leads, 'fixture', 'Synthetic held inquiry.', now);
    await l(`INSERT INTO project_inquiries (source,tenant_id,project_slug,release_version,manifest_sha256,purpose,
      consent_version,consent_text_hash,consent_at,subject_id,email_enc,question_enc,ip_hash,submission_hash,legal_hold)
      VALUES ('warrendugan',(SELECT min(id) FROM tenants),'rights-proof',1,'fixture','project_inquiry',
      'fixture',?,?,?,'fixture','fixture','fixture',?,1)`, text, at, subjectId, consumerId).run();
  }
  return { consumerId, requestUid, reviewId, actorId, subjectId, id, at, kind };
}

async function proof(env) {
  const account = env.FIXTURE_ACCOUNT;
  const leads = { DB: env.FIXTURE_LEADS, DSAR_SIGNING_SECRET: key(), CONSENT_ENC_KEY: key() };
  for (const [part, db] of [['account', account], ['leads', leads.DB]]) {
    await assertFixtureSchema(db, part, RIGHTS_BASELINE);
    await assertHistoricalRows(db, part, RIGHTS_BASELINE[part]);
  }
  const options = (fixture, auditFailure = false) => ({ scope: 'isolated-synthetic', db: account, ...fixture,
    leads: { async fetch(req) {
      const response = await env.RIGHTS_LEADS.run(req, { kind: fixture.kind, requestUid: fixture.requestUid,
        key: leads.CONSENT_ENC_KEY, source: env.EXPECTED_SOURCE, run: env.EXPECTED_RUN, auditFailure });
      return new Response(response.body, { status: response.status });
    } } });
  const now = Date.now();
  const exportCase = await seed({ account, leads, runner: env }, 'export', now);
  const signingKey = await crypto.subtle.generateKey({ name: 'HMAC', hash: 'SHA-256', length: 256 }, false, ['sign', 'verify']);
  const encryptionKey = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  const release = { ...options(exportCase), signingKey, encryptionKey, principal: { consumerId: exportCase.consumerId, verifiedAt: exportCase.at } };
  const issued = await prepareSignedAccountExport(release);
  check(issued.status === 201, 'signed export issuance');
  const { token } = await issued.json();
  const snapshot = await queries(account, 'SELECT digest FROM account_export_snapshots WHERE request_uid=?', exportCase.requestUid).first();
  const claims = await Promise.all([downloadSignedAccountExport(release, token), downloadSignedAccountExport(release, token)]);
  const accepted = claims.find(result => result.status === 200);
  check(accepted && claims.some(result => result.status === 409), 'single-use download');
  const bytes = await accepted.arrayBuffer();
  const digest = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), b => b.toString(16).padStart(2, '0')).join('');
  check(digest === snapshot?.digest && await count(account,
    'SELECT count(*) AS n FROM account_export_snapshots WHERE request_uid=? AND ciphertext IS NULL', exportCase.requestUid) === 1
    && await count(leads.DB, 'SELECT count(*) AS n FROM dsar_export_tokens') === 0, 'signed export bytes and revocation');

  const held = await seed({ account, leads, runner: env }, 'held', now);
  const heldResult = await reviewAccountErasure({ ...options(held), dryRun: false });
  check(heldResult.state === 'leads-review-required' && await count(leads.DB, 'SELECT count(*) AS n FROM dsar_erasure_commits') === 0
    && await count(account, 'SELECT count(*) AS n FROM account_erasure_commits') === 0, 'held case refusal');

  const erase = await seed({ account, leads, runner: env }, 'erase', now);
  const eraseOptions = options(erase);
  const state = async () => (await queries(leads.DB, 'SELECT status FROM dsar_requests WHERE id=?', erase.id).first()).status;
  check((await reviewAccountErasure(eraseOptions)).state === 'ready' && await state() === 'verified', 'read-only erasure plan');
  const rollback = await reviewAccountErasure({ ...eraseOptions, db: faultAtEnd(account, duplicateAccount, erase.requestUid), dryRun: false });
  check(rollback.status === 503 && await state() === 'in_progress' && await count(account,
    'SELECT count(*) AS n FROM account_erasure_commits WHERE request_uid=?', erase.requestUid) === 0, 'account transaction rollback');
  const interrupted = await reviewAccountErasure({ ...options(erase, true), dryRun: false });
  check(interrupted.status === 503 && await state() === 'in_progress' && await count(leads.DB,
    'SELECT count(*) AS n FROM dsar_account_erasure_receipts WHERE request_id=?', erase.id) === 0, 'F11 transaction rollback');
  check((await reviewAccountErasure({ ...eraseOptions, dryRun: false })).state === 'completed' && await state() === 'fulfilled', 'exact erasure retry');
  const leadCommits = await count(leads.DB, 'SELECT count(*) AS n FROM dsar_erasure_commits WHERE request_id=?', erase.id);
  const accountCommits = await count(account, 'SELECT count(*) AS n FROM account_erasure_commits WHERE request_uid=?', erase.requestUid);
  const finalAudits = await count(leads.DB, `SELECT count(*) AS n FROM compliance_audit_log WHERE subject_id=?
    AND event_action='dsar_account_erasure_fulfilled'`, erase.subjectId);
  check(leadCommits === 1 && accountCommits === 1 && finalAudits === 1 && await count(account,
    'SELECT count(*) AS n FROM consumer_reader_choices WHERE consumer_id=?', exportCase.consumerId) === 1, 'single commits and peer retained');
  return { exportHttp: [200, 409], leadCommits, accountCommits, finalAudits, heldCaseRefused: true, peerRetained: true };
}

export class PrivateReaderProof extends WorkflowEntrypoint {
  async run(event, step) {
    check(bindings(this.env) && event.instanceId === `account-rights-${this.env.EXPECTED_RUN}`
      && event.payload?.source === this.env.EXPECTED_SOURCE && event.payload?.scope === rightsScope, 'unexpected Workflow scope');
    return step.do('Synthetic account rights proof', { retries: { limit: 0, delay: '1 second' } }, () => proof(this.env));
  }
}
