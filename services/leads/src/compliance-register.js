// greenput T19 (brief F17): Lawful-basis register, deterministic ROPA builder, versioned subprocessor registry,
// and draft contract/DPA template metadata.
// - Zero raw PII anywhere in the register, ROPA, or subprocessor feed.
// - Every consent-based purpose links to F7 (services/leads/src/consent-ledger.js).
// - Every purpose links to F16 retention categories (services/leads/src/retention.js) and covers every dl-leads table.
// - All draft contract/DPA template stubs carry lawyer_review_pending: true until counsel sign-off.
import { RETENTION_SCHEDULE, validateRetentionSchedule } from './retention.js';
import { CONSENT_CHANNELS } from './consent-ledger.js';
import { containsRawPii } from './audit-log.js';

export const COMPLIANCE_REGISTER_VERSION = 'f17-register-v2';
export const CURRENT_TERMS_VERSION = 'f17-contractor-terms-v1';
export const CURRENT_DPA_VERSION = 'f17-dpa-v1';
export const SUBPROCESSOR_REGISTRY_VERSION = 'f17-subprocessors-v1';

export const LAWFUL_BASES = Object.freeze([
  'consent',
  'contract',
  'legal_obligation',
  'vital_interests',
  'public_task',
  'legitimate_interests',
]);

const LAWFUL_BASIS_SET = new Set(LAWFUL_BASES);
const CHANNEL_SET = new Set(CONSENT_CHANNELS);
function hasRawPiiValue(val) {
  if (typeof val === "string") return containsRawPii(val);
  if (Array.isArray(val)) return val.some(hasRawPiiValue);
  if (val && typeof val === "object") return Object.values(val).some(hasRawPiiValue);
  return false;
}
const ID_RE = /^[a-z][a-z0-9_]{1,63}$/;

export class ComplianceRegisterError extends Error {
  constructor(errors) {
    super('invalid compliance register: ' + errors.join('; '));
    this.name = 'ComplianceRegisterError';
    this.errors = errors;
  }
}

const entry = (e) => Object.freeze({
  lawyer_review_pending: true,
  ...e,
  dataCategories: Object.freeze([...e.dataCategories]),
  dataSubjects: Object.freeze([...e.dataSubjects]),
  recipients: Object.freeze([...e.recipients]),
  retentionCategoryIds: Object.freeze([...e.retentionCategoryIds]),
  tables: Object.freeze([...e.tables]),
  securityMeasures: Object.freeze([...e.securityMeasures]),
  consentLink: e.consentLink ? Object.freeze({
    ...e.consentLink,
    f7Channels: Object.freeze([...e.consentLink.f7Channels]),
  }) : null,
});

/**
 * Lawful-basis register covering every GreenPut processing purpose and every D1 table in dl-leads.
 * Changing a purpose or basis is a reviewed code change; validateLawfulBasisRegister() and the ROPA CI check
 * verify completeness and F7/F16 linkage on every PR.
 */
export const LAWFUL_BASIS_REGISTER = Object.freeze({
  version: COMPLIANCE_REGISTER_VERSION,
  controller: Object.freeze({
    name: 'DuganLabs (GreenPut)',
    role: 'Controller / Business (CCPA)',
    jurisdictions: Object.freeze(['US-CA (CCPA/CPRA)', 'US-Federal (TCPA/CAN-SPAM)', 'EU/UK (GDPR Art. 6, 28, 30)']),
  }),
  lawyer_review_pending: true,
  purposes: Object.freeze([
    entry({
      id: 'project_inquiry',
      purpose: 'Review a question about a published WarrenDugan project and respond only to that inquiry',
      lawfulBasis: 'consent',
      gdprArticle: 'Proposed consent basis pending review before activation',
      ccpaCategory: 'Contact details and correspondence pending classification review',
      dataCategories: ['email_address', 'project_question', 'published_project_revision', 'consent_evidence',
        'subject_reference', 'network_hash', 'deduplication_hash', 'review_and_hold_status'],
      dataSubjects: ['project_enquirers'],
      recipients: ['internal_owner_only', 'cloudflare_infrastructure'],
      transfers: 'Proposed Cloudflare processing pending review',
      retentionCategoryIds: ['project_inquiries', 'consent_texts'],
      tables: ['project_inquiries', 'consent_texts'],
      securityMeasures: ['first_party_form', 'turnstile_bot_check', 'encrypted_contact_and_question',
        'verified_owner_review', 'suppression_check', 'hold_check'],
      consentLink: {
        f7Required: true,
        f7Channels: ['email'],
        f7Purpose: 'project_inquiry',
        // F7 resolves the subject and vetoes withdrawals. The dedicated
        // disclosure and encrypted request are independent of marketing grants.
        f7Module: 'services/leads/src/consent-ledger.js',
      },
    }),
    entry({
      id: 'lead_intake_and_routing',
      purpose: 'Consumer lead intake, spam/dedup screening, and routing to a matched service contractor',
      lawfulBasis: 'consent',
      gdprArticle: 'GDPR Art. 6(1)(a)',
      ccpaCategory: 'CCPA 1798.100(a) notice at collection; 1798.140(ag) service provider disclosure',
      dataCategories: ['contact_identifiers', 'service_request_details', 'zip_code', 'ip_hash', 'user_agent', 'routing_events'],
      dataSubjects: ['consumers'],
      recipients: ['matched_contractor_under_terms', 'cloudflare_infrastructure'],
      transfers: 'US / Cloudflare global edge (vendor DPA link tracked; SCCs/DPF pending vendor DPA execution)',
      retentionCategoryIds: ['leads_pii', 'lead_routing_events'],
      tables: ['leads', 'lead_events'],
      securityMeasures: ['tls_in_transit', 'cloudflare_d1_encryption_at_rest', 'service_binding_only_no_public_route', 'turnstile_bot_check', 'contractor_terms_gate'],
      consentLink: {
        f7Required: true,
        f7Channels: ['email', 'call', 'sms'],
        f7Purpose: 'lead_inquiry_and_contractor_contact',
        f7Module: 'services/leads/src/consent-ledger.js',
      },
    }),
    entry({
      id: 'marketing_email_and_doi',
      purpose: 'Email subscription double opt-in verification and transactional/marketing email delivery',
      lawfulBasis: 'consent',
      gdprArticle: 'GDPR Art. 6(1)(a)',
      ccpaCategory: 'CCPA 1798.100(a); CAN-SPAM 15 U.S.C. 7704',
      dataCategories: ['email_address', 'doi_verification_state', 'mail_delivery_counters'],
      dataSubjects: ['consumers'],
      recipients: ['cloudflare_email_sending'],
      transfers: 'US / Cloudflare global edge',
      retentionCategoryIds: ['leads_pii', 'mail_counters', 'dogfood_events'],
      tables: ['leads', 'mail_counters', 'dogfood_events'],
      securityMeasures: ['double_opt_in_code', 'one_click_unsubscribe', 'send_only_subdomain_dkim_spf_dmarc'],
      consentLink: {
        f7Required: true,
        f7Channels: ['email'],
        f7Purpose: 'email_subscribe_and_updates',
        f7Module: 'services/leads/src/consent-ledger.js',
      },
    }),
    entry({
      id: 'tcpa_consent_proof_ledger',
      purpose: 'Immutable proof of consumer consent grants, PEWC disclosure versions, and revocations',
      lawfulBasis: 'legal_obligation',
      gdprArticle: 'GDPR Art. 6(1)(c) & Art. 7(1)',
      ccpaCategory: 'TCPA 47 U.S.C. 227; 28 U.S.C. 1658 (4-year limitations proof)',
      dataCategories: ['pseudonymous_subject_id', 'hashed_contact_proof', 'disclosure_text_versions', 'consent_timestamps'],
      dataSubjects: ['consumers'],
      recipients: ['internal_compliance_only', 'regulators_on_lawful_request'],
      transfers: 'US / Cloudflare D1',
      retentionCategoryIds: ['consent_records', 'consent_disclosures', 'consent_events', 'consent_texts', 'consent_ledger_contacts', 'consumer_preferences', 'preferences_link_requests'],
      tables: ['consent_ledger', 'consent_disclosures', 'consent_events', 'consent_texts', 'consent_ledger_contacts', 'consumer_preferences', 'preferences_link_requests'],
      securityMeasures: ['append_only_tables', 'hmac_pseudonymous_subject_ids', 'retention_validator_4yr_floor'],
      consentLink: null,
    }),
    entry({
      id: 'opt_out_suppression_and_precontact_gate',
      purpose: 'Honoring STOP/unsubscribe revocations, internal DNC enforcement, bounce/complaint suppression, and quiet-hours pre-contact gating',
      lawfulBasis: 'legal_obligation',
      gdprArticle: 'GDPR Art. 6(1)(c) & Art. 21',
      ccpaCategory: 'TCPA 47 C.F.R. 64.1200; CAN-SPAM; CCPA opt-out',
      dataCategories: ['hashed_contact_identifiers', 'suppression_reasons', 'dnc_flags', 'precontact_gate_decisions', 'inbound_webhook_metadata'],
      dataSubjects: ['consumers'],
      recipients: ['internal_compliance_only', 'matched_contractor_revocation_notice'],
      transfers: 'US / Cloudflare D1',
      retentionCategoryIds: ['internal_dnc', 'opt_out_review_queue', 'revocation_propagations', 'twilio_inbound_events', 'suppressions', 'soft_bounces', 'precontact_decisions'],
      tables: ['internal_dnc', 'opt_out_review_queue', 'revocation_propagations', 'twilio_inbound_events', 'suppressions', 'soft_bounces', 'precontact_decisions'],
      securityMeasures: ['fail_closed_precontact_gate', 'append_only_decision_log', 'signed_webhook_verification'],
      consentLink: null,
    }),
    entry({
      id: 'compliance_audit_and_dsar',
      purpose: 'Tamper-evident compliance audit logging (F11) and consumer DSAR access, export, and erasure fulfillment (F15)',
      lawfulBasis: 'legal_obligation',
      gdprArticle: 'GDPR Art. 6(1)(c), Art. 15-17, Art. 30',
      ccpaCategory: 'CCPA 1798.105, 1798.110, 11 CCR 7101 (24-month record keeping)',
      dataCategories: ['pseudonymous_subject_id', 'hash_chained_audit_events', 'dsar_request_status', 'expiring_export_token_hashes', 'contractor_erasure_notices'],
      dataSubjects: ['consumers'],
      recipients: ['internal_compliance_only', 'verified_data_subject', 'notified_contractors'],
      transfers: 'US / Cloudflare D1',
      retentionCategoryIds: ['compliance_audit_log', 'dsar_requests', 'dsar_export_tokens', 'dsar_contractor_notices'],
      tables: ['compliance_audit_log', 'dsar_requests', 'dsar_export_tokens', 'dsar_contractor_notices'],
      securityMeasures: ['sha256_hash_chain', 'zero_raw_pii_in_audit_log', 'owner_passkey_gate', 'expiring_signed_export_tokens'],
      consentLink: null,
    }),
    entry({
      id: 'contractor_onboarding_terms_and_billing',
      purpose: 'Tenant configuration, contractor routing rules, clickwrap terms/DPA acceptance, subprocessor change notices, bookings, and usage/invoice billing',
      lawfulBasis: 'contract',
      gdprArticle: 'GDPR Art. 6(1)(b) & Art. 28',
      ccpaCategory: 'CCPA 1798.100(d) & 11 CCR 7051 service-provider contract administration',
      dataCategories: ['business_contact_details', 'tenant_routing_rules', 'terms_acceptance_versions', 'subprocessor_notice_log', 'booking_and_invoice_records'],
      dataSubjects: ['contractors', 'tenant_operators'],
      recipients: ['stripe_billing', 'cloudflare_infrastructure'],
      transfers: 'US / Cloudflare D1 & Stripe',
      retentionCategoryIds: ['tenants', 'tenant_site_configs', 'tenant_site_receipts', 'tenant_hostnames', 'contractors', 'routing_rules', 'contractor_terms_acceptances', 'subprocessor_change_notices', 'bookings', 'usage_ledger', 'invoices'],
      tables: ['tenants', 'tenant_site_configs', 'tenant_site_receipts', 'tenant_hostnames', 'contractors', 'routing_rules', 'contractor_terms_acceptances', 'subprocessor_change_notices', 'bookings', 'usage_ledger', 'invoices'],
      securityMeasures: ['fail_closed_terms_gate_in_routeLead', 'append_only_terms_acceptance_log', 'f11_audit_trail', 'stripe_webhook_signature_check'],
      consentLink: null,
    }),
    entry({
      id: 'private_site_preparation',
      purpose: 'Private preparation and review of prospective sites. Proposed for review before real data is used.',
      lawfulBasis: 'legitimate_interests',
      gdprArticle: 'Pending assessment of proposed basis and necessity before activation',
      ccpaCategory: 'Pending review of draft content and operator references',
      dataCategories: ['prospective_domain', 'draft_site_content', 'operator_reference', 'review_times'],
      dataSubjects: ['owners', 'tenant_operators', 'people_identified_in_draft_copy'],
      recipients: ['internal_owner_only', 'cloudflare_infrastructure'],
      transfers: 'Proposed Cloudflare D1 storage subject to review',
      retentionCategoryIds: ['tenant_site_preparations'],
      tables: ['tenant_site_preparations'],
      securityMeasures: ['primary_owner_gate', 'isolated_draft_table', 'sandboxed_preview', 'revision_checks'],
      consentLink: null,
    }),
    entry({
      id: 'archive_publication',
      purpose: 'Record and check the release, withdrawal or supersession of a reviewed WarrenMD scan for a published revision',
      lawfulBasis: 'legitimate_interests',
      gdprArticle: 'Proposed basis pending assessment of necessity, interests and safeguards before activation',
      ccpaCategory: 'Pending review of public article references and owner activity',
      dataCategories: ['tenant_revision', 'article_slug', 'manifest_and_record_digests', 'decision', 'actor_role', 'decision_time'],
      dataSubjects: ['owners', 'people_identified_in_article_slugs'],
      recipients: ['internal_owner_only', 'cloudflare_infrastructure'],
      transfers: 'Proposed Cloudflare D1 storage of decisions subject to review',
      retentionCategoryIds: ['tenant_archive_decisions'],
      tables: ['tenant_archive_decisions'],
      securityMeasures: ['primary_owner_gate', 'append_only_decisions', 'revision_and_digest_checks', 'supersede_on_visibility_change'],
      consentLink: null,
    }),
    entry({
      id: 'owner_authentication_and_security',
      purpose: 'Owner WebAuthn passkey authentication, ephemeral auth challenges, and infrastructure backup lifecycle',
      lawfulBasis: 'legitimate_interests',
      gdprArticle: 'GDPR Art. 6(1)(f) & Art. 32',
      ccpaCategory: 'Security and integrity of private administrative endpoints',
      dataCategories: ['webauthn_public_keys', 'ephemeral_auth_challenges', 'encrypted_database_backups'],
      dataSubjects: ['owners'],
      recipients: ['cloudflare_infrastructure'],
      transfers: 'US / Cloudflare D1 managed backups',
      retentionCategoryIds: ['owner_passkeys', 'auth_challenges', 'backups'],
      tables: ['owner_passkeys', 'auth_challenges', 'd1_backups'],
      securityMeasures: ['webauthn_passkeys', 'short_lived_challenges', 'private_host_only_gate', 'cloudflare_managed_backups'],
      consentLink: null,
    }),
  ]),
});

/**
 * Versioned subprocessor registry (JSON + docs; public HTML page deferred until CDO design ACs).
 */
export const SUBPROCESSOR_REGISTRY = Object.freeze({
  version: SUBPROCESSOR_REGISTRY_VERSION,
  effectiveDate: '2026-12-18',
  changeNoticeDays: 30,
  lawyer_review_pending: true,
  publicHtmlPageStatus: 'deferred_pending_cdo_design_acs',
  subprocessors: Object.freeze([
    Object.freeze({
      id: 'cloudflare',
      name: 'Cloudflare, Inc.',
      services: Object.freeze(['Workers', 'D1', 'Queues', 'Email Sending', 'Turnstile', 'Access']),
      purpose: 'Edge hosting, serverless compute, SQLite database storage, transactional email delivery, bot protection, and private-area access control',
      dataCategories: Object.freeze(['lead_contact_details', 'consent_proof_records', 'audit_logs', 'contractor_records', 'webauthn_public_keys']),
      region: 'United States / Global Edge Network',
      dpaUrl: 'https://www.cloudflare.com/cloudflare-customer-dpa/',
      dpaExecuted: false,
      active: true,
      lawyer_review_pending: true,
    }),
    Object.freeze({
      id: 'stripe',
      name: 'Stripe, Inc.',
      services: Object.freeze(['Billing', 'Invoicing', 'Payments']),
      purpose: 'Contractor/tenant lead-fee invoicing and payment processing',
      dataCategories: Object.freeze(['business_billing_identifiers', 'invoice_line_items', 'payment_status']),
      region: 'United States',
      dpaUrl: 'https://stripe.com/legal/dpa',
      dpaExecuted: false,
      active: true,
      lawyer_review_pending: true,
    }),
    Object.freeze({
      id: 'twilio',
      name: 'Twilio Inc.',
      services: Object.freeze(['Programmable SMS', 'Verify']),
      purpose: 'SMS notifications and phone verification (currently disabled in code until A2P 10DLC approval)',
      dataCategories: Object.freeze(['phone_number', 'sms_delivery_metadata', 'inbound_stop_events']),
      region: 'United States',
      dpaUrl: 'https://www.twilio.com/en-us/legal/data-protection-addendum',
      dpaExecuted: false,
      active: false,
      lawyer_review_pending: true,
    }),
  ]),
});

/**
 * Draft contract and DPA template metadata. All templates are lawyer-review drafts.
 */
export const CONTRACT_TEMPLATES = Object.freeze({
  version: COMPLIANCE_REGISTER_VERSION,
  lawyer_review_pending: true,
  templates: Object.freeze([
    Object.freeze({
      id: 'contractor_service_provider_terms',
      version: CURRENT_TERMS_VERSION,
      title: 'GreenPut Contractor & CCPA Service-Provider Terms (Draft)',
      path: 'docs/compliance/templates/contractor-service-provider-terms.md',
      status: 'draft_pending_lawyer_review',
      lawyer_review_pending: true,
      regulations: Object.freeze(['CCPA 1798.100(d)', 'CCPA 1798.140(ag)', '11 CCR 7051', 'TCPA 47 U.S.C. 227']),
      mandatoryClauses: Object.freeze([
        'ccpa_service_provider_no_sell_or_share',
        'ccpa_purpose_limitation_and_combination_ban',
        'tcpa_honor_revocations_and_dnc',
        'tcpa_use_f10_precontact_gate',
        'dsar_erasure_and_access_assistance',
        'subprocessor_notice_acknowledgment',
      ]),
    }),
    Object.freeze({
      id: 'gdpr_dpa_template',
      version: CURRENT_DPA_VERSION,
      title: 'GreenPut Data Processing Addendum (GDPR Art. 28 Draft)',
      path: 'docs/compliance/templates/dpa-template.md',
      status: 'draft_pending_lawyer_review',
      lawyer_review_pending: true,
      regulations: Object.freeze(['GDPR Art. 28', 'GDPR Art. 32', 'GDPR Art. 33', 'GDPR Art. 44-49']),
      mandatoryClauses: Object.freeze([
        'documented_instructions_only',
        'confidentiality_and_security_art32',
        'subprocessor_authorization_and_30d_notice',
        'data_subject_rights_assistance',
        'breach_notification_without_undue_delay',
        'deletion_or_return_on_termination',
        'audit_and_inspection_rights',
      ]),
    }),
  ]),
});

export function validateLawfulBasisRegister(
  register = LAWFUL_BASIS_REGISTER,
  retentionSchedule = RETENTION_SCHEDULE,
) {
  const errors = [];
  if (!register || typeof register !== 'object') {
    throw new ComplianceRegisterError(['register must be an object']);
  }
  validateRetentionSchedule(retentionSchedule);

  if (typeof register.version !== 'string' || !register.version) errors.push('register.version is required');
  if (!Array.isArray(register.purposes) || register.purposes.length === 0) {
    errors.push('register.purposes must be a non-empty array');
  }

  const retentionById = new Map(retentionSchedule.categories.map((c) => [c.id, c]));
  const retentionTables = new Set(retentionSchedule.categories.map((c) => c.table));
  const coveredTables = new Set();
  const seenIds = new Set();

  for (const p of register.purposes ?? []) {
    const tag = p?.id ?? '(unnamed)';
    if (!p || typeof p !== 'object') { errors.push('purpose entry must be an object'); continue; }
    if (!ID_RE.test(p.id ?? '')) errors.push(tag + ': invalid id');
    if (seenIds.has(p.id)) errors.push(tag + ': duplicate purpose id');
    seenIds.add(p.id);

    if (!LAWFUL_BASIS_SET.has(p.lawfulBasis)) errors.push(tag + ': invalid lawfulBasis "' + p.lawfulBasis + '"');
    for (const k of ['purpose', 'gdprArticle', 'ccpaCategory', 'transfers']) {
      if (typeof p[k] !== 'string' || !p[k].trim()) errors.push(tag + ': ' + k + ' is required');
    }
    for (const k of ['dataCategories', 'dataSubjects', 'recipients', 'retentionCategoryIds', 'tables', 'securityMeasures']) {
      if (!Array.isArray(p[k]) || p[k].length === 0) errors.push(tag + ': ' + k + ' must be a non-empty array');
    }

    if (p.lawfulBasis === 'consent') {
      if (!p.consentLink || p.consentLink.f7Required !== true) {
        errors.push(tag + ': consent-based purpose must link to F7 (consentLink.f7Required = true)');
      } else {
        if (typeof p.consentLink.f7Purpose !== 'string' || !p.consentLink.f7Purpose) {
          errors.push(tag + ': consentLink.f7Purpose is required');
        }
        if (!Array.isArray(p.consentLink.f7Channels) || p.consentLink.f7Channels.length === 0) {
          errors.push(tag + ': consentLink.f7Channels must be a non-empty array');
        } else {
          for (const ch of p.consentLink.f7Channels) {
            if (!CHANNEL_SET.has(ch)) errors.push(tag + ': invalid F7 channel "' + ch + '"');
          }
        }
      }
    }

    for (const rid of p.retentionCategoryIds ?? []) {
      const cat = retentionById.get(rid);
      if (!cat) errors.push(tag + ': unknown F16 retentionCategoryId "' + rid + '"');
      else coveredTables.add(cat.table);
    }
    for (const t of p.tables ?? []) {
      if (!retentionTables.has(t)) errors.push(tag + ': table "' + t + '" is not in F16 RETENTION_SCHEDULE');
      coveredTables.add(t);
    }
  }

  for (const t of retentionTables) {
    if (!coveredTables.has(t)) {
      errors.push('table "' + t + '" from F16 RETENTION_SCHEDULE is not covered by any lawful-basis purpose');
    }
  }

  if (hasRawPiiValue(register)) {
    errors.push('register must not contain raw PII');
  }

  if (errors.length) throw new ComplianceRegisterError(errors);
  return { ok: true, count: register.purposes.length, version: register.version };
}

export function validateSubprocessorRegistry(registry = SUBPROCESSOR_REGISTRY) {
  const errors = [];
  if (!registry || typeof registry !== 'object') {
    throw new ComplianceRegisterError(['subprocessor registry must be an object']);
  }
  if (typeof registry.version !== 'string' || !registry.version) errors.push('registry.version is required');
  if (!Number.isInteger(registry.changeNoticeDays) || registry.changeNoticeDays < 1) {
    errors.push('registry.changeNoticeDays must be a positive integer');
  }
  if (!Array.isArray(registry.subprocessors) || registry.subprocessors.length === 0) {
    errors.push('registry.subprocessors must be a non-empty array');
  }
  const seen = new Set();
  for (const sp of registry.subprocessors ?? []) {
    const tag = sp?.id ?? '(unnamed)';
    if (!ID_RE.test(sp?.id ?? '')) errors.push(tag + ': invalid subprocessor id');
    if (seen.has(sp?.id)) errors.push(tag + ': duplicate subprocessor id');
    seen.add(sp?.id);
    for (const k of ['name', 'purpose', 'region', 'dpaUrl']) {
      if (typeof sp?.[k] !== 'string' || !sp[k].trim()) errors.push(tag + ': ' + k + ' is required');
    }
    if (typeof sp?.dpaUrl === 'string' && !sp.dpaUrl.startsWith('https://')) {
      errors.push(tag + ': dpaUrl must use https://');
    }
    if (!Array.isArray(sp?.services) || sp.services.length === 0) errors.push(tag + ': services must be non-empty');
    if (!Array.isArray(sp?.dataCategories) || sp.dataCategories.length === 0) errors.push(tag + ': dataCategories must be non-empty');
    if (typeof sp?.active !== 'boolean') errors.push(tag + ': active must be boolean');
    if (typeof sp?.dpaExecuted !== 'boolean') errors.push(tag + ': dpaExecuted must be boolean');
  }
  if (hasRawPiiValue(registry)) errors.push('subprocessor registry must not contain raw PII');
  if (errors.length) throw new ComplianceRegisterError(errors);
  return { ok: true, count: registry.subprocessors.length, version: registry.version };
}

export function buildSubprocessorFeed(registry = SUBPROCESSOR_REGISTRY) {
  validateSubprocessorRegistry(registry);
  return {
    schema: 'greenput.compliance.subprocessors.v1',
    version: registry.version,
    effectiveDate: registry.effectiveDate,
    changeNoticeDays: registry.changeNoticeDays,
    lawyer_review_pending: Boolean(registry.lawyer_review_pending),
    publicHtmlPageStatus: registry.publicHtmlPageStatus,
    subprocessors: registry.subprocessors.map((sp) => ({
      id: sp.id,
      name: sp.name,
      services: [...sp.services],
      purpose: sp.purpose,
      dataCategories: [...sp.dataCategories],
      region: sp.region,
      dpaUrl: sp.dpaUrl,
      dpaExecuted: sp.dpaExecuted,
      active: sp.active,
      lawyer_review_pending: Boolean(sp.lawyer_review_pending),
    })),
  };
}

export function buildSubprocessorMarkdown(registry = SUBPROCESSOR_REGISTRY) {
  const feed = buildSubprocessorFeed(registry);
  const lines = [
    '# GreenPut Subprocessor Registry',
    '',
    '<!-- Generated by tools/compliance/generate-ropa.mjs. Do not edit by hand; run pnpm compliance:ropa. -->',
    '',
    '- **Version:** ' + feed.version,
    '- **Effective date:** ' + feed.effectiveDate,
    '- **Change notice period:** ' + feed.changeNoticeDays + ' days advance notice to active contractors',
    '- **Lawyer review pending:** ' + feed.lawyer_review_pending,
    '- **Public HTML page:** deferred until CDO design ACs (' + feed.publicHtmlPageStatus + ')',
    '',
    '| Subprocessor | Services | Purpose | Data categories | Region | Status | Vendor DPA |',
    '|---|---|---|---|---|---|---|',
  ];
  for (const sp of feed.subprocessors) {
    const status = sp.active ? 'Active' : 'Inactive (deferred)';
    const dpa = '[DPA link](' + sp.dpaUrl + ') (' + (sp.dpaExecuted ? 'executed' : 'pending execution') + ')';
    lines.push(
      '| ' + sp.name + ' | ' + sp.services.join(', ') + ' | ' + sp.purpose + ' | ' + sp.dataCategories.join(', ') + ' | ' + sp.region + ' | ' + status + ' | ' + dpa + ' |',
    );
  }
  lines.push('');
  return lines.join('\n');
}

/**
 * Deterministic, PII-free GDPR Art. 30 Record of Processing Activities (ROPA).
 * Contains no wall-clock timestamps so repeated runs are byte-identical for CI freshness checks.
 */
export function buildRopaDocument({
  register = LAWFUL_BASIS_REGISTER,
  retentionSchedule = RETENTION_SCHEDULE,
  subprocessors = SUBPROCESSOR_REGISTRY,
  templates = CONTRACT_TEMPLATES,
} = {}) {
  validateLawfulBasisRegister(register, retentionSchedule);
  validateSubprocessorRegistry(subprocessors);

  const retentionById = new Map(retentionSchedule.categories.map((c) => [c.id, c]));

  const activities = register.purposes.map((p) => ({
    id: p.id,
    purpose: p.purpose,
    lawfulBasis: p.lawfulBasis,
    gdprArticle: p.gdprArticle,
    ccpaCategory: p.ccpaCategory,
    consentLink: p.consentLink ? {
      f7Required: p.consentLink.f7Required,
      f7Channels: [...p.consentLink.f7Channels],
      f7Purpose: p.consentLink.f7Purpose,
      f7Module: p.consentLink.f7Module,
    } : null,
    dataSubjects: [...p.dataSubjects],
    dataCategories: [...p.dataCategories],
    recipients: [...p.recipients],
    transfers: p.transfers,
    tables: [...p.tables],
    retention: p.retentionCategoryIds.map((rid) => {
      const cat = retentionById.get(rid);
      return {
        categoryId: cat.id,
        table: cat.table,
        retentionDays: cat.retentionDays,
        trigger: cat.trigger,
        action: cat.action,
        legalBasis: cat.legalBasis,
        lawyer_review_pending: Boolean(cat.lawyer_review_pending),
      };
    }),
    securityMeasures: [...p.securityMeasures],
    lawyer_review_pending: Boolean(p.lawyer_review_pending),
  }));

  return {
    schema: 'greenput.compliance.ropa.v1',
    registerVersion: register.version,
    retentionScheduleVersion: retentionSchedule.version,
    subprocessorRegistryVersion: subprocessors.version,
    currentContractorTermsVersion: CURRENT_TERMS_VERSION,
    currentDpaVersion: CURRENT_DPA_VERSION,
    lawyer_review_pending: true,
    controller: {
      name: register.controller.name,
      role: register.controller.role,
      jurisdictions: [...register.controller.jurisdictions],
    },
    activities,
    subprocessors: buildSubprocessorFeed(subprocessors).subprocessors,
    contractTemplates: templates.templates.map((t) => ({
      id: t.id,
      version: t.version,
      title: t.title,
      path: t.path,
      status: t.status,
      lawyer_review_pending: Boolean(t.lawyer_review_pending),
      regulations: [...t.regulations],
      mandatoryClauses: [...t.mandatoryClauses],
    })),
  };
}
