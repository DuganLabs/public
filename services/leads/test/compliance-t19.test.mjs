// greenput T19 (brief F17): Lawful-basis register, deterministic ROPA + CI freshness check,
// versioned subprocessor registry + contractor change notices, draft contract/DPA template stubs,
// and fail-closed contractor terms-version acceptance gate with F11 audit logging.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { d1 } from './_d1.mjs';
import {
  COMPLIANCE_REGISTER_VERSION,
  CONTRACT_TEMPLATES,
  CURRENT_DPA_VERSION,
  CURRENT_TERMS_VERSION,
  ComplianceRegisterError,
  LAWFUL_BASIS_REGISTER,
  SUBPROCESSOR_REGISTRY,
  SUBPROCESSOR_REGISTRY_VERSION,
  buildRopaDocument,
  buildSubprocessorFeed,
  buildSubprocessorMarkdown,
  validateLawfulBasisRegister,
  validateSubprocessorRegistry,
} from '../src/compliance-register.js';
import {
  acceptContractorTerms,
  checkContractorTermsGate,
  handleComplianceRoute,
  listContractorTermsStatus,
  listSubprocessorNotices,
  notifySubprocessorChange,
} from '../src/compliance-terms.js';
import { RETENTION_SCHEDULE } from '../src/retention.js';
import { routeLead } from '../src/routing.js';
import { listAuditEntries, verifyAuditChain } from '../src/audit-log.js';
import worker from '../src/index.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');

function seedLead(db, email = 'alice@example.org', phone = '+15551234567') {
  return Number(
    db.prepare(
      "INSERT INTO leads (name, email, phone, service, zip, source, host, consent_version) VALUES ('Alice', ?, ?, 'Panel', '92101', 'hipowerinc', 'hipowerinc.com', 'v2')",
    ).run(email, phone).lastInsertRowid,
  );
}

test('lawful-basis register: valid, covers every dl-leads D1 table, links consent to F7 and retention to F16', () => {
  const res = validateLawfulBasisRegister();
  assert.equal(res.ok, true);
  assert.equal(res.version, COMPLIANCE_REGISTER_VERSION);
  assert.ok(res.count >= 6);

  const { db } = d1();
  const tables = db.prepare(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%' AND name <> 'd1_migrations'",
  ).all().map((r) => r.name);
  const covered = new Set(LAWFUL_BASIS_REGISTER.purposes.flatMap((p) => p.tables));
  for (const t of tables) {
    assert.ok(covered.has(t), 'D1 table missing from LAWFUL_BASIS_REGISTER: ' + t);
  }

  const retentionIds = new Set(RETENTION_SCHEDULE.categories.map((c) => c.id));
  for (const p of LAWFUL_BASIS_REGISTER.purposes) {
    for (const rid of p.retentionCategoryIds) {
      assert.ok(retentionIds.has(rid), 'unknown F16 retention id: ' + rid);
    }
    if (p.lawfulBasis === 'consent') {
      assert.equal(p.consentLink?.f7Required, true, p.id + ' must link to F7');
      assert.ok(p.consentLink.f7Channels.length > 0);
      assert.equal(p.consentLink.f7Module, 'services/leads/src/consent-ledger.js');
    }
  }
});

test('lawful-basis register: rejects consent purpose missing F7 link, unknown F16 id, missing table, or raw PII', () => {
  const badConsent = {
    ...LAWFUL_BASIS_REGISTER,
    purposes: LAWFUL_BASIS_REGISTER.purposes.map((p) =>
      p.id === 'lead_intake_and_routing' ? { ...p, consentLink: null } : p,
    ),
  };
  assert.throws(() => validateLawfulBasisRegister(badConsent), ComplianceRegisterError);

  const badRetention = {
    ...LAWFUL_BASIS_REGISTER,
    purposes: LAWFUL_BASIS_REGISTER.purposes.map((p, i) =>
      i === 0 ? { ...p, retentionCategoryIds: ['nonexistent_f16_id'] } : p,
    ),
  };
  assert.throws(() => validateLawfulBasisRegister(badRetention), ComplianceRegisterError);

  const missingTable = {
    ...LAWFUL_BASIS_REGISTER,
    purposes: LAWFUL_BASIS_REGISTER.purposes.slice(1),
  };
  assert.throws(() => validateLawfulBasisRegister(missingTable), ComplianceRegisterError);

  const withPii = {
    ...LAWFUL_BASIS_REGISTER,
    purposes: LAWFUL_BASIS_REGISTER.purposes.map((p, i) =>
      i === 0 ? { ...p, transfers: 'sent to leak@example.com' } : p,
    ),
  };
  assert.throws(() => validateLawfulBasisRegister(withPii), ComplianceRegisterError);
});

test('subprocessor registry & draft templates: valid, versioned, lawyer_review_pending = true', () => {
  const v = validateSubprocessorRegistry();
  assert.equal(v.ok, true);
  assert.equal(v.version, SUBPROCESSOR_REGISTRY_VERSION);

  const feed = buildSubprocessorFeed();
  assert.equal(feed.version, SUBPROCESSOR_REGISTRY_VERSION);
  assert.equal(feed.lawyer_review_pending, true);
  assert.equal(feed.publicHtmlPageStatus, 'deferred_pending_cdo_design_acs');
  const ids = feed.subprocessors.map((s) => s.id);
  assert.ok(ids.includes('cloudflare') && ids.includes('stripe') && ids.includes('twilio'));

  const md = buildSubprocessorMarkdown();
  assert.ok(md.includes('Cloudflare, Inc.'));
  assert.ok(md.includes(SUBPROCESSOR_REGISTRY_VERSION));

  assert.equal(CONTRACT_TEMPLATES.lawyer_review_pending, true);
  for (const t of CONTRACT_TEMPLATES.templates) {
    assert.equal(t.lawyer_review_pending, true);
    assert.equal(t.status, 'draft_pending_lawyer_review');
    const disk = readFileSync(resolve(ROOT, t.path), 'utf8');
    assert.ok(disk.includes('lawyer_review_pending: true'), t.path + ' missing lawyer_review_pending: true');
  }
});

test('ROPA generator: deterministic output and committed artifacts pass --check', () => {
  const a = JSON.stringify(buildRopaDocument());
  const b = JSON.stringify(buildRopaDocument());
  assert.equal(a, b);
  assert.ok(a.includes(CURRENT_TERMS_VERSION));
  assert.ok(a.includes(CURRENT_DPA_VERSION));

  const out = execFileSync(process.execPath, [resolve(ROOT, 'tools/compliance/generate-ropa.mjs'), '--check'], {
    encoding: 'utf8',
  });
  assert.match(out, /compliance-ropa: ok/);
});

test('contractor terms gate: routeLead fails closed when contractor has not accepted current terms', async () => {
  const { db, DB } = d1();
  db.prepare("UPDATE contractors SET notify_email = 'c@example.com', active = 1 WHERE id = 1").run();
  const leadId = seedLead(db);

  let emails = 0;
  const res = await routeLead({ DB }, {
    id: leadId, source: 'hipowerinc', host: 'hipowerinc.com',
    name: 'Alice', email: 'alice@example.org', phone: '+15551234567', service: 'Panel', zip: '92101', smsConsent: false,
  }, { email: async () => { emails++; return { success: true }; } });

  assert.equal(res.routed, false);
  assert.equal(res.reason, 'terms-not-accepted');
  assert.equal(res.requiredTermsVersion, CURRENT_TERMS_VERSION);
  assert.equal(emails, 0);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM bookings').get().n, 0);

  // F11 audit log recorded gate_deny
  const audit = await listAuditEntries({ DB }, { category: 'gate_deny' });
  assert.ok((audit.body?.entries ?? audit.entries ?? []).some((e) => (e.event_action ?? e.eventAction) === 'contractor_terms_not_accepted'));
});

test('contractor terms gate: stale terms version stays blocked; accepting current version unblocks routing & logs to F11', async () => {
  const { db, DB } = d1();
  db.prepare("UPDATE contractors SET notify_email = 'c@example.com', active = 1 WHERE id = 1").run();

  // Insert a stale terms version directly
  db.prepare(
    "INSERT INTO contractor_terms_acceptances (contractor_id, tenant_id, terms_version, accepted_by_actor, tcpa_gate_ack, revocation_ack) VALUES (1, 1, 'f17-contractor-terms-v0', 'contractor_1', 1, 1)",
  ).run();

  const staleCheck = await checkContractorTermsGate({ DB }, 1);
  assert.equal(staleCheck.allowed, false);
  assert.equal(staleCheck.reason, 'terms-not-accepted');

  // Reject stale version via API, missing TCPA acks, and raw PII actorId
  const badVer = await acceptContractorTerms({ DB }, {
    contractorId: 1, termsVersion: 'v0-old', acceptedByActor: 'contractor_1', tcpaGateAck: true, revocationAck: true,
  });
  assert.equal(badVer.status, 400);
  assert.equal(badVer.body.error, 'stale-or-unknown-terms-version');

  const noTcpa = await acceptContractorTerms({ DB }, {
    contractorId: 1, acceptedByActor: 'contractor_1', tcpaGateAck: false, revocationAck: true,
  });
  assert.equal(noTcpa.status, 400);

  const piiActor = await acceptContractorTerms({ DB }, {
    contractorId: 1, acceptedByActor: 'bob@contractor.example', tcpaGateAck: true, revocationAck: true,
  });
  assert.equal(piiActor.status, 400);

  // Valid acceptance logs to F11 and unblocks routeLead
  const ok = await acceptContractorTerms({ DB }, {
    contractorId: 1,
    termsVersion: CURRENT_TERMS_VERSION,
    acceptedByActor: 'contractor_opaque_1',
    acceptanceMethod: 'clickwrap',
    tcpaGateAck: true,
    revocationAck: true,
  });
  assert.equal(ok.status, 201);
  assert.equal(ok.body.termsVersion, CURRENT_TERMS_VERSION);
  assert.ok(Number.isInteger(ok.body.auditEntryId));

  const gateAfter = await checkContractorTermsGate({ DB }, 1);
  assert.equal(gateAfter.allowed, true);

  let emails = 0;
  const leadId = seedLead(db, 'bob@example.org', '+15559998888');
  const routed = await routeLead({ DB }, {
    id: leadId, source: 'hipowerinc', host: 'hipowerinc.com',
    name: 'Bob', email: 'bob@example.org', phone: '+15559998888', service: 'Panel', zip: '92101', smsConsent: false,
  }, { email: async () => { emails++; return { success: true }; } });
  assert.equal(routed.routed, true);
  assert.equal(emails, 1);

  // Verify F11 hash chain integrity
  const chain = await verifyAuditChain({ DB });
  assert.equal(chain.body?.ok ?? chain.ok, true);
});

test('contractor terms gate: fails closed on DB error', async () => {
  const brokenEnv = {
    DB: {
      prepare() { throw new Error('d1 down'); },
    },
  };
  const g = await checkContractorTermsGate(brokenEnv, 1);
  assert.equal(g.allowed, false);
  assert.equal(g.reason, 'terms-check-failed');
});

test('subprocessor change notices & internal /compliance/* routes work end-to-end with zero raw PII', async () => {
  const { db, DB } = d1();
  db.prepare("UPDATE contractors SET notify_email = 'c@example.com', active = 1 WHERE id = 1").run();

  const notified = await notifySubprocessorChange({ DB }, {
    registryVersion: SUBPROCESSOR_REGISTRY_VERSION,
    changeSummary: 'Documented Stripe DPA link and Twilio deferred status.',
    actorId: 'owner_opaque_abc',
  });
  assert.equal(notified.status, 201);
  assert.equal(notified.body.notifiedCount, 1);
  assert.ok(Number.isInteger(notified.body.auditEntryId));

  const listed = await listSubprocessorNotices({ DB }, { contractorId: 1 });
  assert.equal(listed.status, 200);
  assert.equal(listed.body.notices.length, 1);

  // Status list must omit contractor notify_email
  const st = await listContractorTermsStatus({ DB });
  assert.equal(st.status, 200);
  assert.ok(!JSON.stringify(st.body).includes('c@example.com'));

  // HTTP routes through dl-leads worker
  const rRopa = await worker.fetch(new Request('https://leads.internal/compliance/ropa'), { DB });
  assert.equal(rRopa.status, 200);
  const ropaBody = await rRopa.json();
  assert.equal(ropaBody.schema, 'greenput.compliance.ropa.v1');

  const rSub = await handleComplianceRoute(
    new Request('https://leads.internal/compliance/subprocessors', { method: 'HEAD' }),
    { DB },
    new URL('https://leads.internal/compliance/subprocessors'),
  );
  assert.equal(rSub.status, 200);

  const rAccept = await worker.fetch(new Request('https://leads.internal/compliance/terms/accept', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-compliance-actor-id': 'owner_test_1' },
    body: JSON.stringify({ contractorId: 1, tcpaGateAck: true, revocationAck: true }),
  }), { DB });
  assert.equal(rAccept.status, 201);
});
