export const ACCOUNT_EXPORT_VERSION = 'synthetic-account-export-v1';
export const LEADS_EXPORT_VERSION = 'synthetic-leads-export-v1';

export const leadsSubjectExportFields = Object.freeze({
  dsar_requests: 'request_type,status,received_at,verified_at,completed_at',
  consumer_preferences: 'sale_share_opt_out,limit_sensitive_data,cookie_analytics,cookie_advertising,cookie_personalization,created_at,updated_at',
  preferences_link_requests: 'contact_channel,issued_at,expires_at,used_at,revoked_at',
  opt_out_review_queue: 'contact_type,channel,classification,status,due_at,reviewed_at,created_at',
  revocation_propagations: 'channel,delivery_method,status,deadline_at,notified_at,acknowledged_at,created_at',
});

export const leadsExportFields = Object.freeze({
  leads: 'id,source,status,email,name,phone,zip,interest,service,consentVersion,consentAt,smsConsent,createdAt',
  project_inquiries: 'id,source,project_slug,recorded_at,purpose,email,question,reviewed_at',
  lead_events: 'type,at',
  bookings: 'status,contractor_confirmed_at,homeowner_confirmed_at,committed_at,cancelled_at,created_at',
  consent_ledger: 'channel,purpose,event_type,disclosure_version_id,recorded_at,expires_at,reason',
  consent_disclosures: 'version_id,text,source,locale,created_at',
  consent_events: 'event,source,consent_version,created_at,domain,method',
  suppressions: 'reason,source,created_at',
  internal_dnc: 'channel,reason,source,recorded_at',
  precontact_decisions: 'channel,decision,reason,recorded_at,source',
  compliance_audit_log: 'event_category,event_action,actor_type,channel,source,recorded_at',
  contractors: 'id,tenant_id,name,active',
  contractor_notices: 'notice_type,status,sent_at,acknowledged_at',
  ...leadsSubjectExportFields,
});
