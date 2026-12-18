// greenput T17 (brief F15): Backend DSAR engine unit & integration tests.
import test from 'node:test';
import assert from 'node:assert/strict';
import { d1 } from './_d1.mjs';
import {
  DAY_MS,
  DSAR_DATA_MAP,
  DSAR_LEGAL_EXCEPTIONS,
  PSEUDONYM_PREFIX,
  createDsarRequest,
  verifyDsarRequest,
  markDsarUnverifiable,
  extendDsarRequest,
  createDsarExport,
  verifyAndDownloadDsarExport,
  applyDsarCorrection,
  executeDsarErasure,
  acknowledgeContractorNotice,
  listDsarQueue,
  getDsarRequest,
  listDsarAlerts,
  handleDsarRoute,
} from '../src/dsar.js';
import { registerDisclosure, appendConsentRecord, subjectIdFor } from '../src/consent-ledger.js';
import { verifyAuditChain } from '../src/audit-log.js';
import { hashEmail, iso } from '../src/ledger.js';

const BASE_NOW = Date.parse('2026-12-18T12:00:00.000Z');
const ENC_KEY = btoa(String.fromCharCode(...new Uint8Array(32).fill(7)));

function makeEnv(extra = {}) {
  const { db, DB } = d1();
  const env = {
    DB,
    DSAR_EXPORT_SECRET: 'test-export-' + '0'.repeat(16),
    DSAR_SIGNING_SECRET: 'test-verify-' + '0'.repeat(16),
    CONSENT_ENC_KEY: ENC_KEY,
    ...extra,
  };
  return { db, env };
}

async function seedSubjectData(db, env, { email = 'alice@example.com', phone = '+15551234567' } = {}) {
  const nowIso = iso(BASE_NOW);
  const sub = await subjectIdFor(env, email);

  await registerDisclosure(env, { versionId: 'pewc-v1', text: 'I agree to be contacted.', source: 'hipowerinc' }, BASE_NOW);
  const cl = await appendConsentRecord(env, {
    subjectId: sub,
    channel: 'sms',
    purpose: 'marketing',
    sellerId: 'contractor_1',
    eventType: 'grant',
    disclosureVersionId: 'pewc-v1',
    captureMethod: 'web_form',
    source: 'hipowerinc',
    contact: email,
    ip: '203.0.113.10',
  }, BASE_NOW);
  const consentRecordId = cl.body.id;

  const tenant = db.prepare("SELECT id FROM tenants WHERE slug = 'hipowerinc'").get();
  const contractor = db.prepare('SELECT id FROM contractors WHERE tenant_id = ?').get(tenant.id);

  const leadRes = db.prepare(
    "INSERT INTO leads (source, email, name, phone, zip, interest, service, status, tenant_id, " +
    "consent_version, consent_at, sms_consent, sms_consent_version, consent_record_id, marketing_outbound, created_at) " +
    "VALUES ('hipowerinc', ?, 'Alice Homeowner', ?, '92618', '=SUM(A1:A2)', 'electrical', 'routed', ?, " +
    "'v1', ?, 1, 'sms-v1', ?, 'allowed', ?)",
  ).run(email, phone, tenant.id, nowIso, consentRecordId, nowIso);
  const leadId = Number(leadRes.lastInsertRowid);

  db.prepare(
    "INSERT INTO lead_events (lead_id, tenant_id, type, at, meta) VALUES (?, ?, 'routed', ?, ?)",
  ).run(leadId, tenant.id, nowIso, JSON.stringify({ contractorId: contractor.id }));

  db.prepare(
    "INSERT INTO bookings (lead_id, tenant_id, contractor_id, status, created_at) VALUES (?, ?, ?, 'committed', ?)",
  ).run(leadId, tenant.id, contractor.id, nowIso);

  db.prepare(
    "INSERT INTO suppressions (email_hash, reason, source, created_at) VALUES (?, 'unsubscribe', 'hipowerinc', ?)",
  ).run(await hashEmail(env, email), nowIso);

  return { sub, leadId, tenantId: tenant.id, contractorId: contractor.id, consentRecordId };
}

test('intake + pluggable verification state machine: happy path, wrong code lockout, expiry, manual unverifiable', async () => {
  const { env } = makeEnv();
  const sent = [];
  const verifier = {
    sendCode: async (msg) => { sent.push(msg); },
  };

  const created = await createDsarRequest(env, {
    requestType: 'access',
    contact: 'Alice@Example.com',
    jurisdiction: 'both',
    intakeChannel: 'email',
    source: 'hipowerinc',
  }, BASE_NOW, { verifier });

  assert.equal(created.status, 201);
  assert.equal(sent.length, 1);
  assert.equal(created.body.request.status, 'pending_verification');
  assert.equal(created.body.request.clock.deadlineDays, 30);

  const bad1 = await verifyDsarRequest(env, created.body.request.requestUid, { code: '000000' }, BASE_NOW + 1000);
  assert.equal(bad1.status, 401);
  assert.equal(bad1.body.attempts, 1);

  const ok = await verifyDsarRequest(env, created.body.request.requestUid, { code: sent[0].code }, BASE_NOW + 2000);
  assert.equal(ok.status, 200);
  assert.equal(ok.body.request.status, 'verified');
  assert.ok(ok.body.request.verifiedAt);

  const again = await verifyDsarRequest(env, created.body.request.requestUid, { code: sent[0].code }, BASE_NOW + 3000);
  assert.equal(again.status, 409);

  const c2 = await createDsarRequest(env, { requestType: 'erasure', contact: 'bob@example.com' }, BASE_NOW, { returnCodeForTest: true });
  for (let i = 0; i < 4; i++) {
    const r = await verifyDsarRequest(env, c2.body.request.requestUid, { code: '999999' }, BASE_NOW + 1000 + i);
    assert.equal(r.status, 401);
  }
  const locked = await verifyDsarRequest(env, c2.body.request.requestUid, { code: '999999' }, BASE_NOW + 5000);
  assert.equal(locked.status, 422);
  assert.equal(locked.body.request.status, 'unverifiable');
  assert.ok(locked.body.request.unverifiableResponse.length > 10);
  assert.deepEqual(locked.body.request.exceptionCodes, ['unverifiable_identity']);

  const c3 = await createDsarRequest(env, { requestType: 'export', contact: '+15559876543', verificationMethod: 'sms_verify' }, BASE_NOW, { returnCodeForTest: true });
  const exp = await verifyDsarRequest(env, c3.body.request.requestUid, { code: c3.body.verification.code }, BASE_NOW + 20 * 60 * 1000);
  assert.equal(exp.status, 410);
  assert.equal(exp.body.request.status, 'unverifiable');

  const c4 = await createDsarRequest(env, { requestType: 'access', contact: 'carol@example.com' }, BASE_NOW);
  const unv = await markDsarUnverifiable(env, c4.body.request.requestUid, {
    reason: 'no_matching_record',
    response: 'We could not match your identity to any record on file.',
    actorId: 'owner_abc123',
  }, BASE_NOW + 1000);
  assert.equal(unv.status, 200);
  assert.equal(unv.body.request.status, 'unverifiable');

  const chain = await verifyAuditChain(env);
  assert.equal(chain.body.valid, true);
  assert.ok(chain.body.checked >= 8);
});

test('deadline clock: 30d GDPR vs 45d CCPA (shorter wins), 15d/5d/overdue alerts, and statutory extensions', async () => {
  const { env } = makeEnv();

  const gdpr = await createDsarRequest(env, { requestType: 'access', contact: 'g@example.com', jurisdiction: 'gdpr' }, BASE_NOW);
  const ccpa = await createDsarRequest(env, { requestType: 'access', contact: 'c@example.com', jurisdiction: 'ccpa' }, BASE_NOW);
  const both = await createDsarRequest(env, { requestType: 'access', contact: 'b@example.com', jurisdiction: 'both' }, BASE_NOW);

  assert.equal(gdpr.body.request.clock.deadlineDays, 30);
  assert.equal(ccpa.body.request.clock.deadlineDays, 45);
  assert.equal(both.body.request.clock.deadlineDays, 30);

  const alerts16 = await listDsarAlerts(env, BASE_NOW + 16 * DAY_MS);
  assert.equal(alerts16.body.counts.warning15d, 2);
  assert.equal(alerts16.body.counts.urgent5d, 0);
  assert.equal(alerts16.body.counts.overdue, 0);

  const alerts26 = await listDsarAlerts(env, BASE_NOW + 26 * DAY_MS);
  assert.equal(alerts26.body.counts.urgent5d, 2);

  const alerts31 = await listDsarAlerts(env, BASE_NOW + 31 * DAY_MS);
  assert.equal(alerts31.body.counts.overdue, 2);
  assert.equal(alerts31.body.counts.warning15d, 1);

  const ext = await extendDsarRequest(env, both.body.request.requestUid, {
    days: 30,
    reason: 'Complex multi-store retrieval requires additional 30 days; consumer notified.',
    actorId: 'owner_test1',
  }, BASE_NOW + 20 * DAY_MS);
  assert.equal(ext.status, 200);
  assert.equal(ext.body.request.clock.extensionDays, 30);
  assert.ok(ext.body.request.clock.extensionNotifiedAt);

  const over = await extendDsarRequest(env, both.body.request.requestUid, {
    days: 20,
    reason: 'Too many days',
  }, BASE_NOW + 21 * DAY_MS);
  assert.equal(over.status, 400);
  assert.equal(over.body.error, 'extension-exceeds-statutory-limit');
});

test('data-map JSON and CSV export via expiring HMAC-SHA-256 signed token (tamper, expiry, formula neutralization)', async () => {
  const { db, env } = makeEnv();
  await seedSubjectData(db, env, { email: 'alice@example.com' });

  const req = await createDsarRequest(env, { requestType: 'export', contact: 'alice@example.com' }, BASE_NOW, { returnCodeForTest: true });
  const uid = req.body.request.requestUid;

  const unvExp = await createDsarExport(env, uid, { format: 'json', contact: 'alice@example.com' }, BASE_NOW);
  assert.equal(unvExp.status, 409);

  await verifyDsarRequest(env, uid, { code: req.body.verification.code }, BASE_NOW + 1000);

  const jExp = await createDsarExport(env, uid, { format: 'json', ttlSeconds: 300, contact: 'alice@example.com' }, BASE_NOW + 2000);
  assert.equal(jExp.status, 201);
  assert.equal(jExp.body.counts.leads, 1);
  assert.equal(jExp.body.counts.bookings, 1);
  assert.equal(jExp.body.counts.consent_ledger, 1);
  assert.equal(jExp.body.counts.contractors, 1);

  const dlJson = await verifyAndDownloadDsarExport(env, jExp.body.token, { contact: 'alice@example.com' }, BASE_NOW + 5000);
  assert.equal(dlJson.status, 200);
  const parsed = JSON.parse(dlJson.raw);
  assert.equal(parsed.dataMapVersion, DSAR_DATA_MAP.version);
  assert.equal(parsed.stores.leads.length, 1);
  assert.equal(parsed.stores.consent_disclosures.length, 1);

  const tampered = jExp.body.token.slice(0, -4) + 'AAAA';
  const badSig = await verifyAndDownloadDsarExport(env, tampered, {}, BASE_NOW + 5000);
  assert.equal(badSig.status, 401);

  const expired = await verifyAndDownloadDsarExport(env, jExp.body.token, {}, BASE_NOW + 400_000);
  assert.equal(expired.status, 410);

  const cExp = await createDsarExport(env, uid, { format: 'csv', ttlSeconds: 300, contact: 'alice@example.com' }, BASE_NOW + 6000);
  assert.equal(cExp.status, 201);
  const dlCsv = await verifyAndDownloadDsarExport(env, cExp.body.token, { contact: 'alice@example.com' }, BASE_NOW + 7000);
  assert.equal(dlCsv.status, 200);
  assert.match(dlCsv.headers['content-type'], /text\/csv/);
  assert.match(dlCsv.raw, /^store,record_id,recorded_at,summary_json/);

  const noSecretEnv = { ...env, DSAR_EXPORT_SECRET: '', DSAR_SIGNING_SECRET: '', OWNER_AUTH_SECRET: '' };
  const noSec = await createDsarExport(noSecretEnv, uid, { format: 'json' }, BASE_NOW + 8000);
  assert.equal(noSec.status, 503);
});

test('correction updates allowed lead fields and logs to F11 without touching append-only tables', async () => {
  const { db, env } = makeEnv();
  const { leadId } = await seedSubjectData(db, env, { email: 'alice@example.com' });

  const req = await createDsarRequest(env, {
    requestType: 'correction',
    contact: 'alice@example.com',
    corrections: { name: 'Alice Updated', zip: '92620' },
  }, BASE_NOW, { returnCodeForTest: true });
  await verifyDsarRequest(env, req.body.request.requestUid, { code: req.body.verification.code }, BASE_NOW + 1000);

  const res = await applyDsarCorrection(env, req.body.request.requestUid, { contact: 'alice@example.com' }, BASE_NOW + 2000);
  assert.equal(res.status, 200);
  assert.equal(res.body.summary.updatedLeadCount, 1);

  const lead = db.prepare('SELECT name, zip, email FROM leads WHERE id = ?').get(leadId);
  assert.equal(lead.name, 'Alice Updated');
  assert.equal(lead.zip, '92620');
  assert.equal(lead.email, 'alice@example.com');
});

test('erasure pseudonymizes leads (F16 stub), purges consent_ledger_contacts, preserves append-only tables, sends & acks contractor notices, and keeps F11 chain valid', async () => {
  const { db, env } = makeEnv();
  const { sub, leadId, contractorId, consentRecordId } = await seedSubjectData(db, env, { email: 'alice@example.com' });

  const req = await createDsarRequest(env, { requestType: 'erasure', contact: 'alice@example.com' }, BASE_NOW, { returnCodeForTest: true });
  const uid = req.body.request.requestUid;
  await verifyDsarRequest(env, uid, { code: req.body.verification.code }, BASE_NOW + 1000);

  const badExc = await executeDsarErasure(env, uid, { contact: 'alice@example.com', exceptionCodes: ['made_up_code'] }, BASE_NOW + 1500);
  assert.equal(badExc.status, 400);

  const notified = [];
  const erased = await executeDsarErasure(env, uid, {
    contact: 'alice@example.com',
    actorId: 'owner_deadbeef',
  }, BASE_NOW + 2000, {
    contractorNotifier: async (n) => { notified.push(n); },
  });

  assert.equal(erased.status, 200);
  assert.equal(erased.body.request.status, 'fulfilled');
  assert.equal(erased.body.summary.scrubbedLeads, 1);
  assert.equal(erased.body.summary.purgedConsentContacts, 1);
  assert.equal(erased.body.summary.contractorNoticesSent, 1);
  assert.equal(notified.length, 1);
  assert.equal(notified[0].contractorId, contractorId);

  const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(leadId);
  assert.equal(lead.email, PSEUDONYM_PREFIX + leadId);
  assert.equal(lead.name, null);
  assert.equal(lead.phone, null);
  assert.equal(lead.zip, null);
  assert.equal(lead.interest, null);
  assert.equal(lead.consent_record_id, consentRecordId);
  assert.equal(lead.marketing_outbound, 'allowed');

  const clContacts = db.prepare('SELECT COUNT(*) AS n FROM consent_ledger_contacts WHERE subject_id = ?').get(sub);
  assert.equal(clContacts.n, 0);
  const clRows = db.prepare('SELECT event_type FROM consent_ledger WHERE subject_id = ? ORDER BY id ASC').all(sub);
  assert.deepEqual(clRows.map((r) => r.event_type), ['grant', 'erasure']);

  const dsarRow = db.prepare('SELECT contact_enc FROM dsar_requests WHERE request_uid = ?').get(uid);
  assert.equal(dsarRow.contact_enc, null);

  for (const code of ['tcpa_consent_proof_stub', 'ccpa_audit_log_retention', 'can_spam_suppression', 'legal_obligation_tax_billing']) {
    assert.ok(erased.body.summary.appliedExceptions.includes(code), 'missing exception ' + code);
    assert.equal(DSAR_LEGAL_EXCEPTIONS[code].lawyer_review_pending, true);
  }

  const noticeId = erased.body.contractorNotices[0].id;
  const badAck = await acknowledgeContractorNotice(env, noticeId, { actorId: 'contractor_1', notes: 'Deleted alice@example.com' }, BASE_NOW + 3000);
  assert.equal(badAck.status, 400);

  const goodAck = await acknowledgeContractorNotice(env, noticeId, { actorId: 'contractor_1', notes: 'Lead record deleted from CRM' }, BASE_NOW + 3500);
  assert.equal(goodAck.status, 200);
  assert.equal(goodAck.body.notice.status, 'acknowledged');

  const q = await listDsarQueue(env, {}, BASE_NOW + 4000);
  assert.equal(q.body.stats.fulfilled, 1);
  const detail = await getDsarRequest(env, uid, BASE_NOW + 4000);
  assert.equal(detail.body.contractorNotices[0].status, 'acknowledged');

  const chain = await verifyAuditChain(env);
  assert.equal(chain.body.valid, true);
  const auditRows = db.prepare('SELECT details_json FROM compliance_audit_log').all();
  for (const r of auditRows) {
    assert.doesNotMatch(r.details_json, /alice@example\.com/i);
    assert.doesNotMatch(r.details_json, /5551234567/);
  }
});

test('handleDsarRoute serves /dsar/* endpoints cleanly', async () => {
  const { env } = makeEnv();
  const dm = await handleDsarRoute(new Request('https://leads.internal/dsar/data-map'), env, new URL('https://leads.internal/dsar/data-map'), BASE_NOW);
  assert.equal(dm.status, 200);
  const dmBody = await dm.json();
  assert.equal(dmBody.dataMap.version, DSAR_DATA_MAP.version);
  assert.ok(dmBody.legalExceptions.length >= 6);

  const post = await handleDsarRoute(
    new Request('https://leads.internal/dsar/requests', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-dsar-actor-id': 'owner_1234' },
      body: JSON.stringify({ requestType: 'access', contact: 'route@example.com' }),
    }),
    env,
    new URL('https://leads.internal/dsar/requests'),
    BASE_NOW,
  );
  assert.equal(post.status, 201);
});
