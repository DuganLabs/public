// greenput T19 (brief F17): Contractor terms-version acceptance gate, subprocessor change notices,
// and internal /compliance/* JSON routes on dl-leads.
// - Fail-closed: routeLead refuses to route to any contractor without an active acceptance of CURRENT_TERMS_VERSION
//   (including both tcpa_gate_ack = 1 and revocation_ack = 1).
// - Every acceptance and subprocessor notice is logged to F11 (services/leads/src/audit-log.js) with zero raw PII.
import { iso } from './ledger.js';
import { appendAuditEntrySafe, containsRawPii } from './audit-log.js';
import {
  COMPLIANCE_REGISTER_VERSION,
  CONTRACT_TEMPLATES,
  CURRENT_DPA_VERSION,
  CURRENT_TERMS_VERSION,
  LAWFUL_BASIS_REGISTER,
  SUBPROCESSOR_REGISTRY,
  SUBPROCESSOR_REGISTRY_VERSION,
  buildRopaDocument,
  buildSubprocessorFeed,
  validateLawfulBasisRegister,
  validateSubprocessorRegistry,
} from './compliance-register.js';

const ACTOR_RE = /^[a-zA-Z0-9._:-]{2,128}$/;
const VERSION_RE = /^[a-zA-Z0-9._-]{2,64}$/;
const ACCEPTANCE_METHODS = new Set(['clickwrap', 'owner_recorded', 'api']);

const PRIVATE_JSON_HEADERS = {
  'content-type': 'application/json; charset=utf-8',
  'cache-control': 'private, no-store',
  'x-content-type-options': 'nosniff',
};

const reply = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: PRIVATE_JSON_HEADERS });

/**
 * Fail-closed check: returns { allowed: true, acceptance } only when the contractor has accepted
 * requiredVersion with both TCPA pre-contact gate and revocation obligations acknowledged.
 */
export async function checkContractorTermsGate(env, contractorId, requiredVersion = CURRENT_TERMS_VERSION) {
  if (!env?.DB || !Number.isInteger(Number(contractorId)) || Number(contractorId) <= 0) {
    return { allowed: false, reason: 'terms-check-failed', requiredVersion };
  }
  try {
    const row = await env.DB.prepare(
      'SELECT id, contractor_id, tenant_id, terms_version, dpa_version, subprocessor_version,'
      + ' accepted_by_actor, accepted_at, acceptance_method, tcpa_gate_ack, revocation_ack, audit_entry_id'
      + ' FROM contractor_terms_acceptances'
      + ' WHERE contractor_id = ? AND terms_version = ? AND tcpa_gate_ack = 1 AND revocation_ack = 1'
      + ' ORDER BY id DESC LIMIT 1',
    ).bind(Number(contractorId), requiredVersion).first();
    if (!row) {
      return { allowed: false, reason: 'terms-not-accepted', requiredVersion };
    }
    return { allowed: true, requiredVersion, acceptance: row };
  } catch {
    return { allowed: false, reason: 'terms-check-failed', requiredVersion };
  }
}

/**
 * Record contractor acceptance of the current terms version and log it in F11 (zero raw PII).
 */
export async function acceptContractorTerms(env, body, now = Date.now()) {
  if (!env?.DB) return { status: 503, body: { error: 'db-unavailable' } };
  if (!body || typeof body !== 'object') return { status: 400, body: { error: 'invalid-body' } };

  const contractorId = Number(body.contractorId);
  if (!Number.isInteger(contractorId) || contractorId <= 0) {
    return { status: 400, body: { error: 'invalid-contractor-id' } };
  }

  const termsVersion = typeof body.termsVersion === 'string' && body.termsVersion.trim()
    ? body.termsVersion.trim()
    : CURRENT_TERMS_VERSION;
  if (termsVersion !== CURRENT_TERMS_VERSION) {
    return {
      status: 400,
      body: { error: 'stale-or-unknown-terms-version', requiredTermsVersion: CURRENT_TERMS_VERSION },
    };
  }

  const dpaVersion = typeof body.dpaVersion === 'string' && body.dpaVersion.trim()
    ? body.dpaVersion.trim()
    : CURRENT_DPA_VERSION;
  if (!VERSION_RE.test(dpaVersion)) return { status: 400, body: { error: 'invalid-dpa-version' } };

  const subprocessorVersion = typeof body.subprocessorVersion === 'string' && body.subprocessorVersion.trim()
    ? body.subprocessorVersion.trim()
    : SUBPROCESSOR_REGISTRY_VERSION;
  if (!VERSION_RE.test(subprocessorVersion)) return { status: 400, body: { error: 'invalid-subprocessor-version' } };

  const acceptedByActor = typeof body.acceptedByActor === 'string' ? body.acceptedByActor.trim() : '';
  if (!ACTOR_RE.test(acceptedByActor) || containsRawPii(acceptedByActor)) {
    return { status: 400, body: { error: 'invalid-actor-id' } };
  }

  const acceptanceMethod = typeof body.acceptanceMethod === 'string' && body.acceptanceMethod.trim()
    ? body.acceptanceMethod.trim()
    : 'clickwrap';
  if (!ACCEPTANCE_METHODS.has(acceptanceMethod)) {
    return { status: 400, body: { error: 'invalid-acceptance-method' } };
  }

  if (body.tcpaGateAck !== true) {
    return { status: 400, body: { error: 'tcpa-gate-acknowledgment-required' } };
  }
  if (body.revocationAck !== true) {
    return { status: 400, body: { error: 'revocation-acknowledgment-required' } };
  }

  const contractor = await env.DB.prepare(
    'SELECT id, tenant_id, active FROM contractors WHERE id = ?',
  ).bind(contractorId).first();
  if (!contractor) return { status: 404, body: { error: 'contractor-not-found' } };

  const acceptedAt = iso(now);
  const auditRes = await appendAuditEntrySafe(env, {
    eventCategory: 'admin_action',
    eventAction: 'contractor_terms_accepted',
    actorType: 'contractor',
    actorId: acceptedByActor,
    subjectId: 'sub_contractor_' + contractor.id,
    contractorId: contractor.id,
    channel: 'web',
    details: {
      action: 'contractor_terms_accepted',
      contractorId: contractor.id,
      tenantId: contractor.tenant_id,
      termsVersion,
      dpaVersion,
      subprocessorVersion,
      acceptanceMethod,
      tcpaGateAck: true,
      revocationAck: true,
    },
  }, now);

  const auditEntryId = auditRes?.body?.id ?? auditRes?.id ?? null;
  const ins = await env.DB.prepare(
    'INSERT INTO contractor_terms_acceptances'
    + ' (contractor_id, tenant_id, terms_version, dpa_version, subprocessor_version,'
    + '  accepted_by_actor, accepted_at, acceptance_method, tcpa_gate_ack, revocation_ack, audit_entry_id)'
    + ' VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, 1, ?)',
  ).bind(
    contractor.id,
    contractor.tenant_id,
    termsVersion,
    dpaVersion,
    subprocessorVersion,
    acceptedByActor,
    acceptedAt,
    acceptanceMethod,
    auditEntryId,
  ).run();

  return {
    status: 201,
    body: {
      id: ins.meta?.last_row_id ?? null,
      contractorId: contractor.id,
      tenantId: contractor.tenant_id,
      termsVersion,
      dpaVersion,
      subprocessorVersion,
      acceptedByActor,
      acceptedAt,
      acceptanceMethod,
      tcpaGateAck: true,
      revocationAck: true,
      auditEntryId,
    },
  };
}

/**
 * List contractor terms-acceptance status (zero raw PII: omits notify_email / notify_phone).
 */
export async function listContractorTermsStatus(env, query = {}) {
  if (!env?.DB) return { status: 503, body: { error: 'db-unavailable' } };
  const where = [];
  const binds = [];
  if (query.tenantId != null && query.tenantId !== '') {
    const tid = Number(query.tenantId);
    if (!Number.isInteger(tid) || tid <= 0) return { status: 400, body: { error: 'invalid-tenant-id' } };
    where.push('c.tenant_id = ?');
    binds.push(tid);
  }
  if (query.contractorId != null && query.contractorId !== '') {
    const cid = Number(query.contractorId);
    if (!Number.isInteger(cid) || cid <= 0) return { status: 400, body: { error: 'invalid-contractor-id' } };
    where.push('c.id = ?');
    binds.push(cid);
  }
  const sql = 'SELECT c.id AS contractor_id, c.tenant_id, c.name, c.active,'
    + ' a.terms_version, a.dpa_version, a.subprocessor_version, a.accepted_at, a.audit_entry_id'
    + ' FROM contractors c'
    + ' LEFT JOIN contractor_terms_acceptances a ON a.id = ('
    + '   SELECT id FROM contractor_terms_acceptances'
    + '   WHERE contractor_id = c.id AND tcpa_gate_ack = 1 AND revocation_ack = 1'
    + '   ORDER BY id DESC LIMIT 1'
    + ' )'
    + (where.length ? ' WHERE ' + where.join(' AND ') : '')
    + ' ORDER BY c.id ASC';
  const { results } = await env.DB.prepare(sql).bind(...binds).all();
  const contractors = (results ?? []).map((r) => ({
    contractorId: r.contractor_id,
    tenantId: r.tenant_id,
    name: r.name,
    active: Boolean(r.active),
    requiredTermsVersion: CURRENT_TERMS_VERSION,
    acceptedVersion: r.terms_version ?? null,
    dpaVersion: r.dpa_version ?? null,
    subprocessorVersion: r.subprocessor_version ?? null,
    acceptedAt: r.accepted_at ?? null,
    auditEntryId: r.audit_entry_id ?? null,
    compliant: r.terms_version === CURRENT_TERMS_VERSION,
  }));
  return {
    status: 200,
    body: {
      requiredTermsVersion: CURRENT_TERMS_VERSION,
      currentDpaVersion: CURRENT_DPA_VERSION,
      subprocessorRegistryVersion: SUBPROCESSOR_REGISTRY_VERSION,
      contractors,
    },
  };
}

/**
 * Record a subprocessor registry change notification for all active (or targeted) contractors and log to F11.
 */
export async function notifySubprocessorChange(env, body, now = Date.now()) {
  if (!env?.DB) return { status: 503, body: { error: 'db-unavailable' } };
  if (!body || typeof body !== 'object') return { status: 400, body: { error: 'invalid-body' } };

  const registryVersion = typeof body.registryVersion === 'string' && body.registryVersion.trim()
    ? body.registryVersion.trim()
    : SUBPROCESSOR_REGISTRY_VERSION;
  if (!VERSION_RE.test(registryVersion)) return { status: 400, body: { error: 'invalid-registry-version' } };

  const changeSummary = typeof body.changeSummary === 'string' ? body.changeSummary.trim() : '';
  if (!changeSummary || changeSummary.length > 500 || containsRawPii(changeSummary)) {
    return { status: 400, body: { error: 'invalid-change-summary' } };
  }

  const actorId = typeof body.actorId === 'string' && body.actorId.trim() ? body.actorId.trim() : 'owner_opaque';
  if (!ACTOR_RE.test(actorId) || containsRawPii(actorId)) {
    return { status: 400, body: { error: 'invalid-actor-id' } };
  }

  const activeOnly = body.includeInactive === true ? false : true;
  const sql = activeOnly
    ? 'SELECT id, tenant_id FROM contractors WHERE active = 1 ORDER BY id ASC'
    : 'SELECT id, tenant_id FROM contractors ORDER BY id ASC';
  const { results } = await env.DB.prepare(sql).all();
  const targets = results ?? [];
  const notifiedAt = iso(now);

  const auditRes = await appendAuditEntrySafe(env, {
    eventCategory: 'admin_action',
    eventAction: 'subprocessor_change_notified',
    actorType: 'owner',
    actorId,
    subjectId: 'sub_subprocessor_registry',
    channel: 'web',
    details: {
      action: 'subprocessor_change_notified',
      registryVersion,
      notifiedCount: targets.length,
      changeNoticeDays: SUBPROCESSOR_REGISTRY.changeNoticeDays,
    },
  }, now);
  const auditEntryId = auditRes?.body?.id ?? auditRes?.id ?? null;

  const notices = [];
  for (const c of targets) {
    const ins = await env.DB.prepare(
      'INSERT INTO subprocessor_change_notices'
      + ' (registry_version, contractor_id, tenant_id, change_summary, notified_at, audit_entry_id)'
      + ' VALUES (?, ?, ?, ?, ?, ?)',
    ).bind(registryVersion, c.id, c.tenant_id, changeSummary, notifiedAt, auditEntryId).run();
    notices.push({
      id: ins.meta?.last_row_id ?? null,
      contractorId: c.id,
      tenantId: c.tenant_id,
      registryVersion,
      notifiedAt,
    });
  }

  return {
    status: 201,
    body: {
      registryVersion,
      changeSummary,
      changeNoticeDays: SUBPROCESSOR_REGISTRY.changeNoticeDays,
      notifiedCount: notices.length,
      auditEntryId,
      notices,
    },
  };
}

export async function listSubprocessorNotices(env, query = {}) {
  if (!env?.DB) return { status: 503, body: { error: 'db-unavailable' } };
  const where = [];
  const binds = [];
  if (query.registryVersion) {
    where.push('registry_version = ?');
    binds.push(String(query.registryVersion));
  }
  if (query.contractorId != null && query.contractorId !== '') {
    const cid = Number(query.contractorId);
    if (!Number.isInteger(cid) || cid <= 0) return { status: 400, body: { error: 'invalid-contractor-id' } };
    where.push('contractor_id = ?');
    binds.push(cid);
  }
  const sql = 'SELECT id, registry_version, contractor_id, tenant_id, change_summary, notified_at, acknowledged_at, audit_entry_id'
    + ' FROM subprocessor_change_notices'
    + (where.length ? ' WHERE ' + where.join(' AND ') : '')
    + ' ORDER BY id DESC LIMIT 100';
  const { results } = await env.DB.prepare(sql).bind(...binds).all();
  return {
    status: 200,
    body: {
      subprocessorRegistryVersion: SUBPROCESSOR_REGISTRY_VERSION,
      notices: results ?? [],
    },
  };
}

export async function handleComplianceRoute(request, env, url) {
  const method = request.method;
  const isRead = method === 'GET' || method === 'HEAD';
  const sendRead = (body, status = 200) =>
    method === 'HEAD' ? new Response(null, { status, headers: PRIVATE_JSON_HEADERS }) : reply(body, status);

  if (url.pathname === '/compliance/register') {
    if (!isRead) return reply({ error: 'method-not-allowed' }, 405);
    validateLawfulBasisRegister();
    return sendRead({ schema: 'greenput.compliance.register.v1', ...LAWFUL_BASIS_REGISTER });
  }
  if (url.pathname === '/compliance/ropa') {
    if (!isRead) return reply({ error: 'method-not-allowed' }, 405);
    return sendRead(buildRopaDocument());
  }
  if (url.pathname === '/compliance/subprocessors') {
    if (!isRead) return reply({ error: 'method-not-allowed' }, 405);
    validateSubprocessorRegistry();
    return sendRead(buildSubprocessorFeed());
  }
  if (url.pathname === '/compliance/templates') {
    if (!isRead) return reply({ error: 'method-not-allowed' }, 405);
    return sendRead({
      schema: 'greenput.compliance.templates.v1',
      registerVersion: COMPLIANCE_REGISTER_VERSION,
      ...CONTRACT_TEMPLATES,
    });
  }
  if (url.pathname === '/compliance/terms/status') {
    if (!isRead) return reply({ error: 'method-not-allowed' }, 405);
    const r = await listContractorTermsStatus(env, {
      tenantId: url.searchParams.get('tenantId'),
      contractorId: url.searchParams.get('contractorId'),
    });
    return sendRead(r.body, r.status);
  }
  if (url.pathname === '/compliance/terms/accept') {
    if (method !== 'POST') return reply({ error: 'method-not-allowed' }, 405);
    const body = await request.json().catch(() => null);
    const actorHdr = request.headers.get('x-compliance-actor-id');
    const merged = body && typeof body === 'object'
      ? { ...body, acceptedByActor: body.acceptedByActor || actorHdr || '' }
      : body;
    const r = await acceptContractorTerms(env, merged);
    return reply(r.body, r.status);
  }
  if (url.pathname === '/compliance/subprocessors/notices') {
    if (!isRead) return reply({ error: 'method-not-allowed' }, 405);
    const r = await listSubprocessorNotices(env, {
      registryVersion: url.searchParams.get('registryVersion'),
      contractorId: url.searchParams.get('contractorId'),
    });
    return sendRead(r.body, r.status);
  }
  if (url.pathname === '/compliance/subprocessors/notify') {
    if (method !== 'POST') return reply({ error: 'method-not-allowed' }, 405);
    const body = await request.json().catch(() => null);
    const actorHdr = request.headers.get('x-compliance-actor-id');
    const merged = body && typeof body === 'object'
      ? { ...body, actorId: body.actorId || actorHdr || 'owner_opaque' }
      : body;
    const r = await notifySubprocessorChange(env, merged);
    return reply(r.body, r.status);
  }
  return null;
}
