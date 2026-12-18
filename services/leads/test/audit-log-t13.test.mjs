// T13 (greenput F11): Append-only SHA-256 hash-chained compliance audit log, tamper verifier,
// zero-PII pseudonymous subjects, >=24-month retention, all required event categories (including F21),
// and JSON/NDJSON read/verify/export routes.
import './_ts.mjs';
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { d1, acceptCurrentTerms } from './_d1.mjs';
import worker from '../src/index.js';
import {
  AUDIT_GENESIS_HASH,
  MIN_AUDIT_RETENTION_MONTHS,
  addMonthsUtcIso,
  appendAuditEntry,
  verifyAuditChain,
  recordGateDecisionAudit,
  recordDsarStepAudit,
  recordAdminActionAudit,
} from '../src/audit-log.js';
import { subjectIdFor } from '../src/consent-ledger.js';
import { routeLead } from '../src/routing.js';
import { resolveReviewQueueItem } from '../src/opt-out.js';
import { marketingOutboundGate } from '../src/pewc.js';
import { suppress } from '../src/suppression.js';

const realFetch = globalThis.fetch;
before(() => {
  globalThis.fetch = async () => new Response(JSON.stringify({ success: true }));
});
after(() => {
  globalThis.fetch = realFetch;
});

const KEY = btoa(String.fromCharCode(...new Uint8Array(32).map((_, i) => i + 1)));

function setup() {
  const x = d1();
  x.env = {
    DB: x.DB,
    BOOKING_LINK_SECRET: 'audit-test-secret',
    TURNSTILE_SECRET_KEY: 's',
    CONSENT_ENC_KEY: KEY,
    CONSENT_SUBJECT_SALT: 'test-subject-salt',
    IP_SALT: 'test-ip-salt',
    MAIL_EVENTS_SECRET: 'test-mail-events-secret',
  };
  x.req = (method, path, body, headers = {}) =>
    worker.fetch(
      new Request('https://leads.internal' + path, {
        method,
        headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...headers },
        ...(body ? { body: JSON.stringify(body) } : {}),
      }),
      x.env,
      { waitUntil() {} },
    );
  return x;
}

test('append-only triggers block UPDATE and DELETE on compliance_audit_log', async () => {
  const { db, env } = setup();
  const r = await appendAuditEntry(env, {
    eventCategory: 'admin_action',
    eventAction: 'policy_checked',
    subjectId: 'sub_test_append_only',
    actorType: 'admin',
    actorId: 'admin_01',
  });
  assert.equal(r.status, 201);
  const id = r.body.id;

  assert.throws(
    () => db.prepare("UPDATE compliance_audit_log SET event_action = 'tampered' WHERE id = ?").run(id),
    /append-only/,
  );
  assert.throws(
    () => db.prepare('DELETE FROM compliance_audit_log WHERE id = ?').run(id),
    /append-only/,
  );
});

test('SHA-256 hash chain links from genesis and verifier detects modified, broken, deleted, and reordered rows', async () => {
  const { db, env } = setup();
  const t0 = Date.UTC(2026, 11, 18, 12, 0, 0);

  const e1 = await appendAuditEntry(env, { eventCategory: 'consent_grant', eventAction: 'grant', subjectId: 'sub_chain_1', channel: 'email' }, t0);
  const e2 = await appendAuditEntry(env, { eventCategory: 'gate_allow', eventAction: 'pewc_allowed', subjectId: 'sub_chain_1', channel: 'sms' }, t0 + 1000);
  const e3 = await appendAuditEntry(env, { eventCategory: 'lead_shared', eventAction: 'contractor_routed', subjectId: 'sub_chain_1', leadId: 42, contractorId: 7 }, t0 + 2000);

  assert.equal(e1.body.entry.prevHash, AUDIT_GENESIS_HASH);
  assert.equal(e2.body.entry.prevHash, e1.body.entry.entryHash);
  assert.equal(e3.body.entry.prevHash, e2.body.entry.entryHash);
  assert.match(e1.body.entry.entryHash, /^[0-9a-f]{64}$/);

  const ok = await verifyAuditChain(env, { expectedHeadHash: e3.body.entry.entryHash, expectedCount: 3 });
  assert.equal(ok.body.valid, true);
  assert.equal(ok.body.checked, 3);
  assert.deepEqual(ok.body.mismatches, []);

  // Drop triggers temporarily to simulate out-of-band DB tampering and verify detection.
  db.exec('DROP TRIGGER compliance_audit_log_no_update; DROP TRIGGER compliance_audit_log_no_delete;');

  // 1. Tamper payload of row 2
  db.prepare("UPDATE compliance_audit_log SET details_json = ? WHERE id = ?").run('{"tampered":true}', e2.body.id);
  const vModified = await verifyAuditChain(env);
  assert.equal(vModified.body.valid, false);
  assert.ok(vModified.body.mismatches.some((m) => m.id === e2.body.id && m.reason === 'entry_hash_mismatch'));

  // Restore row 2 details, then break prev_hash of row 3
  db.prepare('UPDATE compliance_audit_log SET details_json = ? WHERE id = ?').run('{}', e2.body.id);
  db.prepare('UPDATE compliance_audit_log SET prev_hash = ? WHERE id = ?').run('f'.repeat(64), e3.body.id);
  const vBrokenPrev = await verifyAuditChain(env);
  assert.equal(vBrokenPrev.body.valid, false);
  assert.ok(vBrokenPrev.body.mismatches.some((m) => m.id === e3.body.id && m.reason === 'broken_prev_hash'));

  // Restore row 3 prev_hash, then delete middle row (row 2)
  db.prepare('UPDATE compliance_audit_log SET prev_hash = ? WHERE id = ?').run(e2.body.entry.entryHash, e3.body.id);
  db.prepare('DELETE FROM compliance_audit_log WHERE id = ?').run(e2.body.id);
  const vDeletedMid = await verifyAuditChain(env);
  assert.equal(vDeletedMid.body.valid, false);
  assert.ok(vDeletedMid.body.mismatches.some((m) => m.id === e3.body.id && m.reason === 'broken_prev_hash'));

  // Delete first row (genesis) -> remaining row 3 has non-genesis prev_hash
  db.prepare('DELETE FROM compliance_audit_log WHERE id = ?').run(e1.body.id);
  const vDeletedFirst = await verifyAuditChain(env);
  assert.equal(vDeletedFirst.body.valid, false);
  assert.ok(vDeletedFirst.body.mismatches.some((m) => m.id === e3.body.id && m.reason === 'invalid_genesis_prev_hash'));
});

test('reordered rows are detected by verifyAuditChain', async () => {
  const { db, env } = setup();
  const t0 = Date.UTC(2026, 11, 18, 12, 0, 0);
  const e1 = await appendAuditEntry(env, { eventCategory: 'consent_grant', eventAction: 'grant', subjectId: 'sub_reorder' }, t0);
  const e2 = await appendAuditEntry(env, { eventCategory: 'consent_revoke', eventAction: 'revoke', subjectId: 'sub_reorder' }, t0 + 1000);

  db.exec('DROP TRIGGER compliance_audit_log_no_update;');
  // Swap IDs so e2 comes before e1 in ORDER BY id ASC
  db.prepare('UPDATE compliance_audit_log SET id = 99 WHERE id = ?').run(e1.body.id);
  db.prepare('UPDATE compliance_audit_log SET id = ? WHERE id = ?').run(e1.body.id, e2.body.id);
  db.prepare('UPDATE compliance_audit_log SET id = ? WHERE id = 99').run(e2.body.id);

  const v = await verifyAuditChain(env);
  assert.equal(v.body.valid, false);
  assert.ok(v.body.mismatches.some((m) => m.reason === 'invalid_genesis_prev_hash'));
  assert.ok(v.body.mismatches.some((m) => m.reason === 'broken_prev_hash'));
});

test('zero raw PII enforcement and >= 24-month retention floor', async () => {
  const { env } = setup();
  const now = Date.UTC(2026, 11, 18, 12, 0, 0);

  // Raw email in subjectId -> rejected (invalid or pii-not-allowed)
  const rEmailSub = await appendAuditEntry(env, { eventCategory: 'dsar_step', eventAction: 'intake', subjectId: 'alice@example.com' }, now);
  assert.equal(rEmailSub.status, 400);

  // Raw phone in subjectId -> rejected
  const rPhoneSub = await appendAuditEntry(env, { eventCategory: 'dsar_step', eventAction: 'intake', subjectId: '+15551234567' }, now);
  assert.equal(rPhoneSub.status, 400);

  // Raw IP in actorId -> rejected
  const rIpActor = await appendAuditEntry(env, { eventCategory: 'admin_action', eventAction: 'login', subjectId: 'sub_ok', actorId: '203.0.113.42' }, now);
  assert.equal(rIpActor.status, 400);
  assert.equal(rIpActor.body.error, 'pii-not-allowed');

  // Forbidden PII key in details -> rejected
  const rKey = await appendAuditEntry(env, { eventCategory: 'dsar_step', eventAction: 'intake', subjectId: 'sub_ok', details: { email: 'redacted' } }, now);
  assert.equal(rKey.status, 400);
  assert.equal(rKey.body.error, 'pii-not-allowed');

  // Raw email/phone/IP in details value -> rejected
  const rValEmail = await appendAuditEntry(env, { eventCategory: 'dsar_step', eventAction: 'intake', subjectId: 'sub_ok', details: { note: 'contact alice@example.com' } }, now);
  assert.equal(rValEmail.status, 400);
  assert.equal(rValEmail.body.error, 'pii-not-allowed');

  const rValPhone = await appendAuditEntry(env, { eventCategory: 'dsar_step', eventAction: 'intake', subjectId: 'sub_ok', details: { note: 'call (555) 234-5678' } }, now);
  assert.equal(rValPhone.status, 400);
  assert.equal(rValPhone.body.error, 'pii-not-allowed');

  // Retention < 24 months -> rejected
  const tooShort = addMonthsUtcIso(now, 12);
  const rShort = await appendAuditEntry(env, { eventCategory: 'dsar_step', eventAction: 'intake', subjectId: 'sub_ok', retentionUntil: tooShort }, now);
  assert.equal(rShort.status, 400);
  assert.equal(rShort.body.error, 'retention-too-short');

  // Default retention is >= 24 months
  const rOk = await appendAuditEntry(env, { eventCategory: 'dsar_step', eventAction: 'intake', subjectId: 'sub_ok', details: { ticket: 'dsar-100' } }, now);
  assert.equal(rOk.status, 201);
  assert.equal(rOk.body.entry.retentionUntil, addMonthsUtcIso(now, MIN_AUDIT_RETENTION_MONTHS));
  assert.ok(Date.parse(rOk.body.entry.retentionUntil) - Date.parse(rOk.body.entry.recordedAt) >= 730 * 86400 * 1000);
});

test('all required event categories (consent, gate, lead_shared, DSAR, admin, F21) are audited with zero raw PII and valid chain', async () => {
  const { db, env, req } = setup();
  const rawEmail = 'consumer.pii@example.test';
  const rawPhone = '+14155550199';
  const sub = await subjectIdFor(env, rawEmail);

  // 1. Register disclosure + consent_grant (via PEWC)
  const dRes = await req('POST', '/consent/disclosures/version', {
    text: 'I agree to marketing calls and texts from Acme Roofing.',
    source: 'greenput',
  });
  assert.equal(dRes.status, 201);
  const { versionId } = (await dRes.json()).disclosure;

  // Insert a tenant, contractor, rule, and lead
  const tRes = db.prepare("INSERT INTO tenants (slug, name, domain) VALUES ('acme', 'Acme Roofing', 'acme.example')").run();
  const tenantId = Number(tRes.lastInsertRowid);
  const cRes = db.prepare("INSERT INTO contractors (tenant_id, name, notify_email, active) VALUES (?, 'Bob Roofer', 'bob@contractor.example', 1)").run(tenantId); acceptCurrentTerms(db, Number(cRes.lastInsertRowid), tenantId);
  const contractorId = Number(cRes.lastInsertRowid);
  db.prepare("INSERT INTO routing_rules (tenant_id, service, zip_pattern, priority, contractor_id) VALUES (?, 'roof', '9*', 1, ?)").run(tenantId, contractorId);
  const lRes = db.prepare("INSERT INTO leads (email, phone, name, service, zip, source, host, consent_version, status, marketing_outbound) VALUES (?, ?, 'Alice PII', 'roof', '90210', 'acme', 'acme.example', 'v2', 'confirmed', 'allowed')").run(rawEmail, rawPhone);
  const leadId = Number(lRes.lastInsertRowid);

  // Capture PEWC -> consent_grant
  const pewcRes = await req('POST', '/consent/pewc', {
    subjectId: sub,
    contact: rawPhone,
    channels: ['call', 'sms'],
    sellerId: 'acme',
    disclosureVersionId: versionId,
    consented: true,
    turnstile: 'pass',
    leadId,
  });
  assert.equal(pewcRes.status, 201);
  const pewcData = await pewcRes.json();
  const consentRecordId = pewcData.consentRecordId;
  const pewcSubjectId = db.prepare('SELECT subject_id FROM consent_ledger WHERE id = ?').get(consentRecordId).subject_id;

  // 2. Gate allow (PEWC marketingOutboundGate)
  const gateAllow = await marketingOutboundGate(env, { leadId, channel: 'sms', sellerId: 'acme' });
  assert.equal(gateAllow.allowed, true);

  // 3. Lead shared to contractor (routeLead)
  const leadRow = db.prepare('SELECT * FROM leads WHERE id = ?').get(leadId);
  const routeRes = await routeLead(env, leadRow, {
    email: async () => ({ success: true }),
    sms: async () => ({ skipped: true }),
  });
  assert.equal(routeRes.routed, true);

  // 4. Consent revoke (via F7 consent ledger) + Gate deny
  const revRes = await req('POST', '/consent/records', {
    subjectId: pewcSubjectId,
    channels: ['sms'],
    purpose: 'marketing',
    sellerId: 'acme',
    eventType: 'revoke',
    captureMethod: 'api',
    reason: 'consumer_stop',
  });
  assert.equal(revRes.status, 201);

  const gateDeny = await marketingOutboundGate(env, { leadId, channel: 'sms', sellerId: 'acme' });
  assert.equal(gateDeny.allowed, false);

  // Also test F10 gate audit hook directly
  await recordGateDecisionAudit(env, { allowed: false, gate: 'f10_precontact', reason: 'quiet_hours', subjectId: sub, channel: 'call', sellerId: 'acme' });

  // 5. DSAR step (erasure + explicit step)
  const eraseRes = await req('POST', '/consent/erase', { subjectId: sub, reason: 'dsar_erasure' });
  assert.equal(eraseRes.status, 200);
  await recordDsarStepAudit(env, { step: 'access_exported', subjectId: sub, actorType: 'owner', actorId: 'owner_01', details: { requestId: 'dsar_01' } });

  // 6. Admin action (resolveReviewQueueItem + explicit admin action)
  const qIns = db.prepare(
    "INSERT INTO opt_out_review_queue (subject_id, contact_hash, contact_type, channel, classification, status, due_at, ledger_event_id, created_at) VALUES (?, 'h1', 'phone', 'sms', 'free_text_opt_out', 'pending', '2026-12-19T12:00:00.000Z', ?, '2026-12-18T12:00:00.000Z')",
  ).run(sub, consentRecordId);
  const resolved = await resolveReviewQueueItem(env, Number(qIns.lastInsertRowid), { decision: 'confirmed_opt_out', note: 'verified' }, 'admin_01');
  assert.equal(resolved.status, 200);
  await recordAdminActionAudit(env, { eventAction: 'config_updated', subjectId: 'sub_platform', actorId: 'admin_01', details: { setting: 'dnc_refresh' } });

  // 7. F21: unsubscribe, bounce, complaint, suppression
  await req('POST', '/consent/records', {
    subjectId: sub,
    channels: ['email'],
    purpose: '*',
    sellerId: 'acme',
    eventType: 'unsubscribe',
    captureMethod: 'one_click_unsubscribe',
    reason: 'one_click_unsubscribe',
  });
  const bounceRes = await req(
    'POST',
    '/mail-event',
    { type: 'hard_bounce', email: rawEmail, source: 'acme' },
    { authorization: 'Bearer test-mail-events-secret' },
  );
  assert.equal(bounceRes.status, 200);
  const complaintRes = await req(
    'POST',
    '/mail-event',
    { type: 'complaint', email: 'other.pii@example.test', source: 'acme' },
    { authorization: 'Bearer test-mail-events-secret' },
  );
  assert.equal(complaintRes.status, 200);
  await suppress(env, 'third.pii@example.test', 'soft_bounce_limit', 'acme');

  // Verify full chain via HTTP /audit/verify
  const verifyHttp = await req('GET', '/audit/verify');
  assert.equal(verifyHttp.status, 200);
  const verifyJson = await verifyHttp.json();
  assert.equal(verifyJson.valid, true);
  assert.ok(verifyJson.checked >= 12);

  // Verify /audit/entries and all required categories present
  const listHttp = await req('GET', '/audit/entries?limit=500');
  assert.equal(listHttp.status, 200);
  const listJson = await listHttp.json();
  const categories = new Set(listJson.entries.map((e) => e.eventCategory));
  for (const required of [
    'consent_grant',
    'consent_revoke',
    'gate_allow',
    'gate_deny',
    'lead_shared',
    'dsar_step',
    'admin_action',
    'unsubscribe',
    'suppression',
    'bounce',
    'complaint',
  ]) {
    assert.ok(categories.has(required), 'missing required audit category: ' + required);
  }

  // Verify lead_shared entry captures contractorId, recordedAt, and consentRecordId
  const shareEntry = listJson.entries.find((e) => e.eventCategory === 'lead_shared');
  assert.equal(shareEntry.contractorId, contractorId);
  assert.equal(shareEntry.leadId, leadId);
  assert.equal(shareEntry.consentRecordId, consentRecordId);
  assert.ok(shareEntry.recordedAt);

  // Verify JSON and NDJSON exports contain zero raw PII
  const expJsonRes = await req('GET', '/audit/export?format=json');
  assert.equal(expJsonRes.status, 200);
  assert.equal(expJsonRes.headers.get('x-audit-valid'), 'true');
  const expJsonText = await expJsonRes.text();
  for (const pii of [rawEmail, rawPhone, 'other.pii@example.test', 'third.pii@example.test', 'Alice PII', 'bob@contractor.example']) {
    assert.ok(!expJsonText.includes(pii), 'raw PII leaked into JSON export: ' + pii);
  }

  const expNdjsonRes = await req('GET', '/audit/export?format=ndjson');
  assert.equal(expNdjsonRes.status, 200);
  assert.match(expNdjsonRes.headers.get('content-type'), /application\/x-ndjson/);
  const ndjsonText = await expNdjsonRes.text();
  const lines = ndjsonText.trim().split('\n').map((l) => JSON.parse(l));
  assert.equal(lines.length, listJson.entries.length);
  for (const pii of [rawEmail, rawPhone, 'Alice PII', 'bob@contractor.example']) {
    assert.ok(!ndjsonText.includes(pii), 'raw PII leaked into NDJSON export: ' + pii);
  }

  // HEAD support on read endpoints
  const headVerify = await req('HEAD', '/audit/verify');
  assert.equal(headVerify.status, 200);
  assert.equal(await headVerify.text(), '');
});
