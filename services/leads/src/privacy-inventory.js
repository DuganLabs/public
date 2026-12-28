// greenput T14 (brief F12): per-site data-inventory registry, deterministic versioned privacy-policy and
// notice-at-collection DRAFT generator, and the form-field drift check used by tools/ci/guard.sh.
//
// Backend slice only: nothing here is rendered on a live site. Live public /privacy copy and the v2 lead-form
// consent wording stay untouched until CDO design ACs and lawyer sign-off. Every generated draft carries
// lawyer_review_pending: true. The registry holds field NAMES, categories and links only: zero PII.
import { createHash } from 'node:crypto';
import { LAWFUL_BASIS_REGISTER } from './compliance-register.js';
import { RETENTION_SCHEDULE, buildPrivacyPolicyRetentionFeed } from './retention.js';
import { CONSENT_VERSION } from '../../../libs/greenput/src/consent.js';

export const PRIVACY_INVENTORY_VERSION = 'f12-inventory-v1';
export const PRIVACY_POLICY_VERSION = 'f12-policy-v1';
export const PRIVACY_POLICY_EFFECTIVE_DATE = '2026-12-18';
export const EXPECTED_SITE_COUNT = 11;

// ---------------------------------------------------------------- field catalog
// Every field a DuganLabs form can collect, with its CCPA category (1798.140(v)), the F17 purpose it serves,
// and the F16 retention categories that hold it. retention: [] means the value is checked and not stored.
// greenput T20 (brief F18): every catalog field also carries SPI classification metadata:
//   sensitive (yes/no), sensitive_category (CCPA 1798.140(ae) / GDPR Art. 9 category or null), permitted_purpose,
//   and review_status (lawyer_review_pending until the lawyer reviews whether the field is sensitive).
const F = (category, ccpaCategory, purposes, retention, label, stored = true, spi = {}) =>
  Object.freeze({
    category, ccpaCategory, purposes: Object.freeze(purposes), retention: Object.freeze(retention), label, stored,
    sensitive: spi.sensitive === true,
    sensitive_category: spi.sensitive === true ? (spi.sensitive_category ?? 'unspecified') : null,
    permitted_purpose: spi.permitted_purpose ?? (purposes.length ? purposes[0] : null),
    review_status: spi.review_status ?? SPI_REVIEW_PENDING,
  });

export const SPI_REVIEW_PENDING = 'lawyer_review_pending';
export const SPI_REVIEW_APPROVED = 'approved';
export const SPI_REVIEW_STATUSES = Object.freeze([SPI_REVIEW_PENDING, SPI_REVIEW_APPROVED, 'rejected']);

export const FIELD_CATALOG = Object.freeze({
  // Request verification inherits its purpose from the form where it appears.
  csrf: F('verification', 'Request verification', [], [], 'Form verification value', false),
  command: F('owner_activity', 'Archive release or withdrawal', ['archive_publication'], ['tenant_archive_decisions'], 'Archive decision'),
  stamp: F('verification', 'Archive review state check', ['archive_publication'], [], 'Archive review stamp', false),
  question: F('service_request', 'Project correspondence', ['project_inquiry'], ['project_inquiries'], 'Project question'),
  digest: F('verification', 'Published project reference', ['project_inquiry'], ['project_inquiries'], 'Project release digest'),
  version: F('verification', 'Published project reference', ['project_inquiry'], ['project_inquiries'], 'Project release version'),
  email: F('identifiers', 'Identifiers (email address)', ['marketing_email_and_doi', 'lead_intake_and_routing'], ['leads_pii'], 'Email address'),
  name: F('identifiers', 'Identifiers (name)', ['lead_intake_and_routing'], ['leads_pii'], 'Name'),
  phone: F('identifiers', 'Identifiers (phone number)', ['lead_intake_and_routing'], ['leads_pii'], 'Mobile phone number'),
  zip: F('identifiers', 'Identifiers / geolocation (ZIP code)', ['lead_intake_and_routing'], ['leads_pii'], 'ZIP code'),
  service: F('service_request', 'Commercial information (service requested)', ['lead_intake_and_routing'], ['leads_pii'], 'Service requested'),
  interest: F('service_request', 'Commercial information (free-text request details)', ['lead_intake_and_routing'], ['leads_pii'], 'Request details'),
  consent: F('consent_proof', 'Consent choice and proof record', ['tcpa_consent_proof_ledger'], ['consent_records', 'consent_events'], 'Consent checkbox choice'),
  consent_version: F('consent_proof', 'Consent disclosure version shown', ['tcpa_consent_proof_ledger'], ['consent_texts', 'consent_disclosures'], 'Consent wording version shown'),
  sms_consent: F('consent_proof', 'SMS consent choice and proof record', ['tcpa_consent_proof_ledger'], ['consent_records'], 'SMS consent checkbox choice'),
  code: F('verification', 'Verification code (double opt-in)', ['marketing_email_and_doi'], [], 'Emailed verification code', false),
  'cf-turnstile-response': F('security_signals', 'Internet activity (bot-check token)', ['lead_intake_and_routing'], [], 'Turnstile bot-check token', false),
  contact: F('identifiers', 'Identifiers (email address or phone number)', ['tcpa_consent_proof_ledger'], ['preferences_link_requests', 'consumer_preferences'], 'Email address or phone number'),
  kind: F('preferences', 'Privacy preference choice', ['tcpa_consent_proof_ledger'], ['consumer_preferences'], 'Preference type'),
  channel: F('preferences', 'Privacy preference choice (contact channel)', ['tcpa_consent_proof_ledger'], ['consumer_preferences'], 'Contact channel'),
  listId: F('preferences', 'Privacy preference choice (email list)', ['tcpa_consent_proof_ledger'], ['consumer_preferences'], 'Email list'),
  sellerId: F('preferences', 'Privacy preference choice (seller)', ['tcpa_consent_proof_ledger'], ['consumer_preferences'], 'Seller'),
  cookieKey: F('preferences', 'Cookie category choice', ['tcpa_consent_proof_ledger'], ['consumer_preferences'], 'Cookie category'),
  granted: F('preferences', 'Privacy preference choice (granted or withdrawn)', ['tcpa_consent_proof_ledger'], ['consumer_preferences'], 'Preference granted flag'),
  optOut: F('preferences', 'Opt-out of sale/share choice', ['opt_out_suppression_and_precontact_gate'], ['consumer_preferences'], 'Sale/share opt-out'),
  limit: F('preferences', 'Limit use of sensitive personal information choice', ['opt_out_suppression_and_precontact_gate'], ['consumer_preferences'], 'Limit sensitive data'),
  username: F('owner_credentials', 'Owner account identifier (passkey login)', ['owner_authentication_and_security'], ['owner_passkeys'], 'Owner username (passkey autofill)'),
  setupToken: F('owner_credentials', 'Owner enrollment token', ['owner_authentication_and_security'], ['auth_challenges'], 'Owner enrollment setup token', false),
  q: F('owner_search', 'Owner search query (lead email or name)', ['owner_authentication_and_security'], [], 'Owner leads search query', false),
  source: F('owner_search', 'Owner search filter (lead source)', ['owner_authentication_and_security'], [], 'Owner leads search source filter', false),
  category: F('game_content', 'User-submitted game content (category)', [], [], 'Game phrase category', false),
  phrase: F('game_content', 'User-submitted game content (phrase)', [], [], 'Game phrase', false),
});

// ---------------------------------------------------------------- form catalog
// Shared forms rendered by the kits, and how to find their markup. Field lists are NOT declared here: they are
// read from the markup, so a field added to a form shows up in the scan and fails the drift check until declared.
export const FORM_CATALOG = Object.freeze({
  archive_decision: { file: 'services/tenant-site/src/archive.js', marker: 'function reviewForm(', enrollment: true, audience: 'owner', path: 'admin.warrenmd.com/archive/review/<slug>', label: 'Archive scan review (optional)' },
  project_inquiry: { file: 'libs/basenative/src/project-inquiry.js', marker: '<form method="post" action="${action}" aria-label="Project inquiry">', audience: 'consumer', path: '/inquiries/<project>', label: 'Project inquiry (optional)' },
  email_signup: { file: 'libs/basenative/src/render.js', marker: '<form id="lead" class="signup" method="post"', audience: 'consumer', path: '/ (public apex)', label: 'Email signup form' },
  pilot_lead: { file: 'libs/basenative/src/render.js', marker: '<form id="lead" class="signup lf"', audience: 'consumer', path: '/ (lead form) or private.<domain>/lead-form', label: 'Pilot lead form' },
  doi_verify: { file: 'libs/basenative/src/render.js', marker: '<form id="verify"', audience: 'consumer', path: '/verify', label: 'Double opt-in verification form' },
  owner_login: { file: 'libs/basenative/src/render.js', marker: 'name="username"', window: 1, audience: 'owner', path: 'private.<domain>/login', label: 'Owner passkey login' },
  owner_enroll: { file: 'libs/basenative/src/render.js', marker: "id: 'setup-token'", window: 12, audience: 'owner', path: 'private.<domain>/enroll', label: 'Owner passkey enrollment' },
  owner_leads_search: { file: 'libs/basenative/src/render.js', marker: '<form class="search" method="get"', audience: 'owner', path: 'private.<domain>/leads', label: 'Owner leads search' },
  preferences_request_link: { file: 'libs/greenput/src/preferences.js', marker: '<form method="POST" action="/preferences/request-link"', audience: 'consumer', path: '/preferences', label: 'Preferences link request' },
  preferences_toggles: { file: 'libs/greenput/src/preferences.js', marker: 'data-pref-form', all: true, audience: 'consumer', path: '/preferences/:token', label: 'Preferences toggles' },
  preferences_unsubscribe: { file: 'libs/greenput/src/preferences.js', marker: 'name="kind" value="unsubscribe', window: 4, audience: 'consumer', path: '/preferences/:token', label: 'Unsubscribe from everything' },
  t4bs_phrase_submit: { file: 'apps/t4bs/private/src/bn/views/submit.js', marker: 'data-bn-action="submit-form"', audience: 'signed_in_player', path: 'private.t4bs.com submit', label: 'T4BS phrase submission' },
});

// Tokens the browser script adds to a lead submission (Turnstile), attributed to lead forms.
const SCRIPT_ADDED_FIELDS = Object.freeze({ project_inquiry: ['csrf', 'digest', 'version', 'consent_version', 'cf-turnstile-response'], email_signup: ['cf-turnstile-response'], pilot_lead: ['cf-turnstile-response'] });

const NAME_RE = /\bname\s*=\s*(?:\\?["'])+([A-Za-z0-9_\-]+)/g;

function formBlock(text, start) {
  const end = text.indexOf('</form>', start);
  return text.slice(start, end === -1 ? text.length : end);
}

function namesIn(fragment) {
  const out = new Set();
  for (const m of fragment.matchAll(/<(?:input|select|textarea)\b[^>]*>/g)) {
    for (const n of m[0].matchAll(NAME_RE)) out.add(n[1]);
  }
  for (const m of fragment.matchAll(/bnField\s*\(\{[^}]*\bname\s*:\s*['"]([A-Za-z0-9_\-]+)['"]/g)) {
    out.add(m[1]);
  }
  return out;
}

/** Field names in the markup of one catalog form. */
export function scanCatalogForm(formId, readFile) {
  const def = FORM_CATALOG[formId];
  const text = readFile(def.file);
  if (text == null) throw new Error('privacy-inventory: cannot read ' + def.file);
  const found = new Set();
  let idx = text.indexOf(def.marker);
  if (idx === -1) throw new Error('privacy-inventory: form marker not found for ' + formId + ' in ' + def.file);
  if (def.enrollment) {
    // Local BaseNative enrollment forms supply csrf and command. Read the
    // named fields from the host's form declaration, including hidden inputs.
    const end = text.indexOf('\n}', idx);
    if (end < 0) throw new Error('privacy-inventory: incomplete form declaration for ' + formId);
    const fragment = text.slice(idx, end);
    found.add('csrf');
    if (/\bcommand\s*:/.test(fragment)) found.add('command');
    for (const m of fragment.matchAll(/\bname\s*:\s*['"]([A-Za-z0-9_-]+)['"]/g)) found.add(m[1]);
    return [...found].sort();
  }
  while (idx !== -1) {
    let fragment;
    if (def.window) {
      const lines = text.split('\n');
      const line = text.slice(0, idx).split('\n').length - 1;
      fragment = lines.slice(Math.max(0, line - def.window), line + def.window + 1).join('\n');
    } else {
      const start = text.lastIndexOf('<form', idx) === -1 || !def.marker.startsWith('data-') ? idx : text.lastIndexOf('<form', idx);
      fragment = formBlock(text, def.marker.startsWith('<form') ? idx : start);
    }
    for (const n of namesIn(fragment)) found.add(n);
    if (!def.all) break;
    idx = text.indexOf(def.marker, idx + def.marker.length);
  }
  for (const n of SCRIPT_ADDED_FIELDS[formId] ?? []) found.add(n);
  return [...found].sort();
}

/** Which catalog forms each site serves, from its content.json and entry module. */
export function formsForSite(content, entrySource) {
  const forms = [];
  const signupOn = content.signup?.enabled !== false && content.form !== false;
  if (signupOn) forms.push('email_signup');
  if (content.leadForm) forms.push('pilot_lead');
  if (content.signup?.doubleOptIn?.enabled) forms.push('doi_verify');
  forms.push('owner_login', 'owner_enroll', 'owner_leads_search');
  if (/preferencesRoute|@duganlabs\/greenput\/preferences/.test(entrySource ?? '')) {
    forms.push('preferences_request_link', 'preferences_toggles', 'preferences_unsubscribe');
  }
  if (content.domain === 'warrenmd.com') forms.push('archive_decision');
  if (content.domain === 'warrendugan.com') forms.push('project_inquiry');
  if (content.domain === 't4bs.com') forms.push('t4bs_phrase_submit');
  return forms;
}

const sorted = (xs) => [...new Set(xs)].sort();

/**
 * Scan the repo: returns [{ site, domain, contentPath, forms: [{ id, fields }] }].
 * readFile(rel) returns text or null; listSites() returns [{ site, contentPath, entryPath }].
 */
export function scanSites({ readFile, listSites }) {
  const cache = new Map();
  const read = (p) => { if (!cache.has(p)) cache.set(p, readFile(p)); return cache.get(p); };
  return listSites().map(({ site, contentPath, entryPath }) => {
    const content = JSON.parse(read(contentPath));
    const entry = entryPath ? read(entryPath) ?? '' : '';
    const forms = formsForSite(content, entry).map((id) => {
      let fields = scanCatalogForm(id, read);
      if (id === 'pilot_lead') {
        const allowed = new Set([...(content.leadForm?.fields ?? []), 'email', 'consent', 'consent_version', 'cf-turnstile-response']);
        if (content.leadForm?.smsConsent) allowed.add('sms_consent');
        // Conditional pilot inputs count only when this site's leadForm enables them.
        // Only the inputs the pilot template renders conditionally are gated by this site's leadForm config;
        // any other input found in the pilot markup is always collected and must be declared (drift check).
        const conditional = new Set(['name', 'phone', 'service', 'zip', 'sms_consent']);
        fields = fields.filter((f) => !conditional.has(f) || allowed.has(f));
      }
      return { id, fields };
    });
    return { site, domain: content.domain, contentPath, forms };
  });
}

// ---------------------------------------------------------------- registry
const leadForms = ['email_signup'];
const base = (extra = []) => sorted([...leadForms, 'doi_verify', 'owner_login', 'owner_enroll', 'owner_leads_search', ...extra]);

const SITE_FORMS = Object.freeze({
  basenative: base(),
  boxsized: base(),
  duganlabs: base(),
  greenput: base(['preferences_request_link', 'preferences_toggles', 'preferences_unsubscribe']),
  hipowerinc: base(['pilot_lead']),
  pendingbusiness: base(),
  t4bs: base(['t4bs_phrase_submit']),
  theduganhouse: base(),
  visitnorthwood: base(),
  warrendugan: base(['project_inquiry']),
  warrenmd: base(['archive_decision']),
});

// Declared collected fields per form (reviewed declarations; the drift check compares the scan against these).
const DECLARED_FORM_FIELDS = Object.freeze({
  archive_decision: ['command', 'csrf', 'stamp'],
  project_inquiry: ['cf-turnstile-response', 'consent', 'consent_version', 'csrf', 'digest', 'email', 'question', 'version'],
  email_signup: ['cf-turnstile-response', 'consent', 'consent_version', 'email'],
  pilot_lead: ['cf-turnstile-response', 'consent', 'consent_version', 'email', 'name', 'phone', 'service', 'sms_consent', 'zip'],
  doi_verify: ['code', 'email'],
  owner_login: ['username'],
  owner_enroll: ['email', 'setupToken'],
  owner_leads_search: ['q', 'source'],
  preferences_request_link: ['contact'],
  preferences_toggles: ['channel', 'cookieKey', 'granted', 'kind', 'limit', 'listId', 'optOut', 'sellerId'],
  preferences_unsubscribe: ['kind'],
  t4bs_phrase_submit: ['category', 'phrase'],
});

const SITE_DOMAINS = Object.freeze({
  basenative: 'basenative.com', boxsized: 'boxsized.com', duganlabs: 'duganlabs.com', greenput: 'greenput.com',
  hipowerinc: 'hipowerinc.com', pendingbusiness: 'pendingbusiness.com', t4bs: 't4bs.com', theduganhouse: 'theduganhouse.com',
  visitnorthwood: 'visitnorthwood.com', warrendugan: 'warrendugan.com', warrenmd: 'warrenmd.com',
});

export const CONSUMER_RIGHTS = Object.freeze({
  ccpa: Object.freeze([
    { id: 'know', label: 'Right to know / access the personal information collected, used, disclosed, sold or shared', citation: 'CCPA 1798.100, 1798.110, 1798.115' },
    { id: 'delete', label: 'Right to delete personal information', citation: 'CCPA 1798.105' },
    { id: 'correct', label: 'Right to correct inaccurate personal information', citation: 'CCPA 1798.106' },
    { id: 'opt_out_sale_share', label: 'Right to opt out of the sale or sharing of personal information', citation: 'CCPA 1798.120, 1798.135' },
    { id: 'limit_sensitive', label: 'Right to limit the use and disclosure of sensitive personal information', citation: 'CCPA 1798.121' },
    { id: 'non_discrimination', label: 'Right to non-discrimination for exercising privacy rights', citation: 'CCPA 1798.125' },
  ]),
  gdpr: Object.freeze([
    { id: 'access', label: 'Right of access', citation: 'GDPR Art. 15' },
    { id: 'rectification', label: 'Right to rectification', citation: 'GDPR Art. 16' },
    { id: 'erasure', label: 'Right to erasure', citation: 'GDPR Art. 17' },
    { id: 'restriction', label: 'Right to restriction of processing', citation: 'GDPR Art. 18' },
    { id: 'portability', label: 'Right to data portability', citation: 'GDPR Art. 20' },
    { id: 'object', label: 'Right to object', citation: 'GDPR Art. 21' },
    { id: 'withdraw_consent', label: 'Right to withdraw consent at any time', citation: 'GDPR Art. 7(3)' },
    { id: 'complaint', label: 'Right to lodge a complaint with a supervisory authority', citation: 'GDPR Art. 13(2)(d), Art. 77' },
  ]),
});

function buildSite(site) {
  const forms = SITE_FORMS[site].map((id) => {
    const def = FORM_CATALOG[id];
    return {
      id,
      label: def.label,
      path: def.path,
      audience: def.audience,
      source: def.file,
      fields: [...DECLARED_FORM_FIELDS[id]],
      noticeRequired: def.audience !== 'owner',
    };
  });
  const fields = sorted(forms.flatMap((f) => f.fields));
  const purposes = sorted(fields.flatMap((f) => FIELD_CATALOG[f]?.purposes ?? []));
  return {
    site,
    domain: SITE_DOMAINS[site],
    policyPath: '/privacy',
    forms,
    fields,
    purposeIds: purposes,
    saleOrShare: { sold: false, shared: false, note: 'No sale or cross-context behavioral advertising is declared for this site; pending lawyer review.' },
    sensitivePersonalInformation: { collected: false, note: 'No sensitive personal information category is collected by these forms; pending lawyer review.' },
    lawyer_review_pending: true,
  };
}

export const PRIVACY_INVENTORY = Object.freeze({
  version: PRIVACY_INVENTORY_VERSION,
  sites: Object.freeze(Object.keys(SITE_FORMS).sort().map(buildSite)),
});

// ---------------------------------------------------------------- SPI classification & minimization (greenput T20, F18)
// Backend slice only: no new public UI control, no live /privacy or v2 consent copy change.
// Explicit approved review entries for sensitive fields. Empty today: no form collects a sensitive field, and every
// sensitive tag is still lawyer_review_pending. An entry approves one field (optionally for one site) and, for precise
// geolocation, must state preciseGeolocationRequired: true (needed to deliver the requested service).
export const SENSITIVE_REVIEW_REGISTER = Object.freeze([]);

// Field names that indicate precise geolocation (CCPA "precise geolocation"); ZIP/postal/region are coarse and allowed.
const COARSE_LOCATION_FIELDS = new Set(['zip', 'zipcode', 'zip_code', 'postal', 'postal_code', 'postalcode', 'region', 'state', 'city', 'country']);
const PRECISE_GEO_TOKENS = new Set(['latitude', 'longitude', 'lat', 'lng', 'lon', 'geo', 'geolocation', 'geoloc', 'gps', 'coords', 'coordinates', 'latlng']);
const PRECISE_GEO_SOURCE_RE = /navigator\s*\.\s*geolocation|\bgetCurrentPosition\s*\(|\bwatchPosition\s*\(/;
// Names that indicate a sensitive category even when the field is not yet in the catalog (undeclared form field).
const SENSITIVE_NAME_RE = /(^|_)(ssn|social_security|passport|driver_?s?_?licen[cs]e|drivers_license|license_number|bank|bank_account|account_number|routing_number|iban|credit_card|card_number|debit_card|cvv|cvc|password|passcode|pin|login|biometric|fingerprint|faceprint|health|medical|diagnosis|genetic|race|racial|ethnicity|ethnic|religion|religious|union|sexual_orientation|sex_life|dob|date_of_birth|birth_date|birthdate|income|salary|credit_score)(_|$)/;

const nameTokens = (name) => String(name ?? '').trim()
  .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
  .toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);

/** True for a field name that denotes precise geolocation (not ZIP/region). */
export function isPreciseGeolocationField(name) {
  const tokens = nameTokens(name);
  if (!tokens.length) return false;
  const joined = tokens.join('_');
  if (COARSE_LOCATION_FIELDS.has(joined)) return false;
  return tokens.some((t) => PRECISE_GEO_TOKENS.has(t));
}

function looksSensitiveName(name) {
  return SENSITIVE_NAME_RE.test(nameTokens(name).join('_'));
}

export function isSensitiveField(name, catalog = FIELD_CATALOG) {
  const meta = catalog[name];
  if (meta && meta.sensitive === true) return true;
  return isPreciseGeolocationField(name) || looksSensitiveName(name);
}

function approvedReview(field, site, reviews) {
  return reviews.find((r) => r && r.field === field && r.status === SPI_REVIEW_APPROVED && (!r.site || r.site === '*' || r.site === site)) ?? null;
}

/**
 * CI guard (F18): fails when
 *  - any catalog field lacks SPI metadata or a valid review_status;
 *  - any site declares or collects a sensitive field without an approved review entry in the review register;
 *  - any site declares or collects precise geolocation, or its sources call the browser geolocation API, unless an
 *    approved review entry says precise geolocation is required (otherwise ZIP/region suffices).
 * scanned: output of scanSites (collected fields). sources: [{ site, path, text }] repo sources to scan for geolocation APIs.
 * Returns a list of errors (empty = ok). Errors name sites, forms and field names only: zero PII.
 */
export function checkSensitiveDataGuard({
  inv = PRIVACY_INVENTORY, scanned = [], sources = [], catalog = FIELD_CATALOG, reviews = SENSITIVE_REVIEW_REGISTER,
} = {}) {
  const errors = [];
  for (const [name, f] of Object.entries(catalog)) {
    if (typeof f.sensitive !== 'boolean') errors.push('catalog field ' + name + ': missing sensitive yes/no tag');
    if (f.sensitive === true && !f.sensitive_category) errors.push('catalog field ' + name + ': sensitive field has no sensitive_category');
    if (f.sensitive === false && f.sensitive_category != null) errors.push('catalog field ' + name + ': non-sensitive field has a sensitive_category');
    if (!('permitted_purpose' in f)) errors.push('catalog field ' + name + ': missing permitted_purpose');
    if (!SPI_REVIEW_STATUSES.includes(f.review_status)) errors.push('catalog field ' + name + ': missing or invalid review_status');
  }
  for (const r of reviews) {
    if (!r || typeof r.field !== 'string' || !r.field) errors.push('review register: entry without a field');
    else if (!SPI_REVIEW_STATUSES.includes(r.status)) errors.push('review register: ' + r.field + ' has invalid status');
  }
  const scannedBySite = new Map(scanned.map((s) => [s.site, s]));
  for (const s of inv.sites) {
    const uses = new Map(); // field -> where
    for (const form of s.forms) for (const f of form.fields) if (!uses.has(f)) uses.set(f, 'declares');
    const sc = scannedBySite.get(s.site);
    if (sc) for (const form of sc.forms) for (const f of form.fields) uses.set(f, uses.has(f) ? 'declares and collects' : 'collects');
    for (const [field, where] of [...uses.entries()].sort()) {
      const precise = isPreciseGeolocationField(field);
      const sensitive = isSensitiveField(field, catalog);
      if (!sensitive) continue;
      const review = approvedReview(field, s.site, reviews);
      if (!review) {
        errors.push(s.site + ': ' + where + ' sensitive field "' + field + '" without an approved review entry');
      }
      if (precise && !(review && review.preciseGeolocationRequired === true)) {
        errors.push(s.site + ': ' + where + ' precise geolocation field "' + field + '" where ZIP/region suffices');
      }
    }
  }
  for (const src of sources) {
    if (src && typeof src.text === 'string' && PRECISE_GEO_SOURCE_RE.test(src.text)) {
      const site = src.site ?? 'shared';
      errors.push(site + ': ' + src.path + ' uses the browser geolocation API (precise geolocation) where ZIP/region suffices');
    }
  }
  return errors;
}

/** Per-site SPI summary for the inventory document (field names only). */
export function siteSensitiveSummary(site, catalog = FIELD_CATALOG) {
  const sensitiveFields = sorted(site.fields.filter((f) => isSensitiveField(f, catalog)));
  return {
    collected: sensitiveFields.length > 0,
    sensitiveFields,
    review_status: SPI_REVIEW_PENDING,
    lawyer_review_pending: true,
  };
}

// ---------------------------------------------------------------- consent -> policy version link
// Each consent record stores the consent wording version it saw (consent_version, e.g. v2). This table maps every
// consent wording version to the privacy-policy version in force, so a consent record resolves to its policy
// version without a schema change (zero migrations).
export const CONSENT_POLICY_VERSION_MAP = Object.freeze([
  Object.freeze({ consentVersion: 'v1', policyVersion: PRIVACY_POLICY_VERSION, note: 'legacy consent wording' }),
  Object.freeze({ consentVersion: 'project-inquiry-v1', policyVersion: PRIVACY_POLICY_VERSION, note: 'optional project inquiry only' }),
  Object.freeze({ consentVersion: 'v2', policyVersion: PRIVACY_POLICY_VERSION, note: 'current GreenPut consent wording' }),
]);

export function policyVersionForConsent(consentVersion, map = CONSENT_POLICY_VERSION_MAP) {
  return map.find((m) => m.consentVersion === consentVersion)?.policyVersion ?? null;
}

// ---------------------------------------------------------------- validation
export class PrivacyInventoryError extends Error {}

export function validatePrivacyInventory(inv = PRIVACY_INVENTORY) {
  const errors = [];
  const purposes = new Map(LAWFUL_BASIS_REGISTER.purposes.map((p) => [p.id, p]));
  const retention = new Map(buildPrivacyPolicyRetentionFeed(RETENTION_SCHEDULE).categories.map((c) => [c.id, c]));
  if (inv.sites.length !== EXPECTED_SITE_COUNT) errors.push('expected ' + EXPECTED_SITE_COUNT + ' sites, found ' + inv.sites.length);
  for (const [name, f] of Object.entries(FIELD_CATALOG)) {
    for (const p of f.purposes) if (!purposes.has(p)) errors.push(name + ': unknown F17 purpose ' + p);
    for (const r of f.retention) if (!retention.has(r)) errors.push(name + ': unknown F16 retention category ' + r);
    if (f.stored && f.retention.length === 0) errors.push(name + ': stored field has no retention category');
  }
  for (const s of inv.sites) {
    if (s.domain !== SITE_DOMAINS[s.site]) errors.push(s.site + ': domain mismatch');
    if (!s.forms.length) errors.push(s.site + ': no forms declared');
    for (const form of s.forms) {
      if (!FORM_CATALOG[form.id]) errors.push(s.site + ': unknown form ' + form.id);
      if (!form.fields.length) errors.push(s.site + '/' + form.id + ': no fields declared');
      for (const f of form.fields) if (!FIELD_CATALOG[f]) errors.push(s.site + '/' + form.id + ': field not in catalog: ' + f);
    }
    for (const k of ['categories', 'purposes', 'retention', 'fields']) if (s[k] !== undefined && !Array.isArray(s[k])) errors.push(s.site + ': bad ' + k);
    if (s.lawyer_review_pending !== true) errors.push(s.site + ': lawyer_review_pending must be true');
  }
  for (const v of ['v1', 'v2', CONSENT_VERSION]) if (!policyVersionForConsent(v)) errors.push('consent version ' + v + ' has no policy version mapping');
  return { ok: errors.length === 0, errors };
}

// ---------------------------------------------------------------- drift check
/** Compare scanned forms/fields with the declared registry. Returns a list of drift errors (empty = ok). */
export function checkInventoryDrift(scanned, inv = PRIVACY_INVENTORY) {
  const errors = [];
  const declaredSites = new Map(inv.sites.map((s) => [s.site, s]));
  const seen = new Set();
  for (const sc of scanned) {
    seen.add(sc.site);
    const d = declaredSites.get(sc.site);
    if (!d) { errors.push('site ' + sc.site + ' (' + sc.domain + ') has forms but no inventory entry'); continue; }
    if (d.domain !== sc.domain) errors.push(sc.site + ': domain changed (' + d.domain + ' -> ' + sc.domain + ')');
    const declaredForms = new Map(d.forms.map((f) => [f.id, f]));
    for (const form of sc.forms) {
      const df = declaredForms.get(form.id);
      if (!df) { errors.push(sc.site + ': form ' + form.id + ' is served but not declared in the inventory'); continue; }
      for (const f of form.fields) {
        if (!df.fields.includes(f)) errors.push(sc.site + ': form ' + form.id + ' collects undeclared field "' + f + '"');
      }
      for (const f of df.fields) {
        if (!form.fields.includes(f)) errors.push(sc.site + ': form ' + form.id + ' declares field "' + f + '" that the form no longer collects');
      }
    }
    const scannedIds = new Set(sc.forms.map((f) => f.id));
    for (const f of d.forms) if (!scannedIds.has(f.id)) errors.push(sc.site + ': declared form ' + f.id + ' is no longer served');
  }
  for (const s of inv.sites) if (!seen.has(s.site)) errors.push('inventory site ' + s.site + ' was not found in apps/*/content.json');
  return errors;
}

// ---------------------------------------------------------------- generators
const sha256 = (s) => createHash('sha256').update(s).digest('hex');
const stable = (v) => JSON.stringify(v, null, 2) + '\n';

function retentionFor(ids) {
  const feed = buildPrivacyPolicyRetentionFeed(RETENTION_SCHEDULE).categories;
  return ids.map((id) => feed.find((c) => c.id === id)).filter(Boolean).map((c) => ({
    categoryId: c.id, label: c.label, period: c.period, trigger: c.triggerText, action: c.actionText, lawyer_review_pending: true,
  }));
}

function fieldDetail(name, formId) {
  const base = FIELD_CATALOG[name];
  const f = formId === 'project_inquiry' ? {
    ...base, purposes: ['project_inquiry'], permitted_purpose: 'project_inquiry',
    retention: base.stored ? ['project_inquiries'] : [],
  } : formId === 'archive_decision' && name === 'csrf' ? { ...base, purposes: ['archive_publication'], permitted_purpose: 'archive_publication' } : base;
  return {
    field: name,
    label: f.label,
    category: f.category,
    ccpaCategory: f.ccpaCategory,
    stored: f.stored,
    purposeIds: [...f.purposes],
    retention: retentionFor(f.retention),
    sensitive: f.sensitive === true,
    sensitive_category: f.sensitive_category ?? null,
    permitted_purpose: f.permitted_purpose ?? null,
    review_status: f.review_status ?? SPI_REVIEW_PENDING,
  };
}

function purposesFor(ids) {
  return ids.map((id) => LAWFUL_BASIS_REGISTER.purposes.find((p) => p.id === id)).filter(Boolean).map((p) => ({
    id: p.id, purpose: p.purpose, lawfulBasis: p.lawfulBasis, gdprArticle: p.gdprArticle ?? null,
  }));
}

export function buildInventoryDocument(inv = PRIVACY_INVENTORY) {
  return {
    schema: 'greenput.privacy.inventory.v1',
    inventoryVersion: inv.version,
    policyVersion: PRIVACY_POLICY_VERSION,
    lawfulBasisRegisterVersion: LAWFUL_BASIS_REGISTER.version,
    retentionScheduleVersion: RETENTION_SCHEDULE.version,
    lawyer_review_pending: true,
    livePrivacyCopyStatus: 'unchanged_pending_cdo_and_lawyer_signoff',
    controller: LAWFUL_BASIS_REGISTER.controller,
    fieldCatalog: Object.fromEntries(Object.keys(FIELD_CATALOG).sort().map((k) => [k, fieldDetail(k)])),
    consentPolicyVersionMap: CONSENT_POLICY_VERSION_MAP.map((m) => ({ ...m })),
    sites: inv.sites.map((s) => ({
      ...s,
      forms: s.forms.map((f) => ({ ...f, fields: f.fields.map(name => fieldDetail(name, f.id)) })),
      categories: sorted(s.fields.map((f) => FIELD_CATALOG[f].category)),
      purposes: purposesFor(s.purposeIds),
      retention: retentionFor(sorted(s.fields.flatMap((f) => FIELD_CATALOG[f].retention))),
      sensitiveClassification: {
        ...siteSensitiveSummary(s),
        fields: s.fields.map((f) => ({
          field: f,
          sensitive: FIELD_CATALOG[f].sensitive === true,
          sensitive_category: FIELD_CATALOG[f].sensitive_category ?? null,
          permitted_purpose: FIELD_CATALOG[f].permitted_purpose ?? null,
          review_status: FIELD_CATALOG[f].review_status ?? SPI_REVIEW_PENDING,
        })),
      },
    })),
    spiClassification: {
      regulation: 'CCPA 1798.121, 11 CCR 7027; GDPR Art. 9',
      review_status: SPI_REVIEW_PENDING,
      lawyer_review_pending: true,
      approvedReviewEntries: SENSITIVE_REVIEW_REGISTER.filter((r) => r.status === SPI_REVIEW_APPROVED).length,
      sensitiveFieldCount: Object.values(FIELD_CATALOG).filter((f) => f.sensitive === true).length,
    },
    rights: CONSUMER_RIGHTS,
  };
}

function recipientsFor(site) {
  const ids = new Set(site.purposeIds);
  const recips = new Set();
  for (const p of LAWFUL_BASIS_REGISTER.purposes) if (ids.has(p.id)) for (const r of p.recipients ?? []) recips.add(r);
  return [...recips].sort();
}

function transfersFor(site) {
  const ids = new Set(site.purposeIds);
  return sorted(LAWFUL_BASIS_REGISTER.purposes.filter((p) => ids.has(p.id)).map((p) => p.transfers).filter(Boolean));
}

export function buildNoticeDraft(site) {
  const consumerForms = site.forms.filter((f) => f.noticeRequired);
  return {
    site: site.site,
    domain: site.domain,
    policyVersion: PRIVACY_POLICY_VERSION,
    lawyer_review_pending: true,
    status: 'draft_not_published',
    forms: consumerForms.map((f) => {
      const details = f.fields.map(name => fieldDetail(name, f.id));
      return {
        form: f.id,
        label: f.label,
        path: f.path,
        categoriesCollected: sorted(details.map((d) => d.ccpaCategory)),
        purposes: (() => { const ps = purposesFor(sorted(details.flatMap((d) => d.purposeIds))).map((p) => p.purpose); return ps.length ? ps : ['Provide the site feature this form belongs to (no linked F17 processing purpose)']; })(),
        soldOrShared: site.saleOrShare.sold || site.saleOrShare.shared ? 'sold_or_shared' : 'not_sold_or_shared',
        retention: retentionFor(sorted(details.flatMap((d) => d.retention.map((r) => r.categoryId)))),
        policyLink: site.policyPath,
      };
    }),
  };
}

export function buildPolicyDraft(site) {
  const details = site.fields.map(fieldDetail);
  return {
    site: site.site,
    domain: site.domain,
    policyVersion: PRIVACY_POLICY_VERSION,
    lastUpdated: PRIVACY_POLICY_EFFECTIVE_DATE,
    lawyer_review_pending: true,
    status: 'draft_not_published',
    controller: LAWFUL_BASIS_REGISTER.controller,
    categoriesCollected: sorted(details.map((d) => d.category)).map((c) => ({
      category: c,
      ccpaCategories: sorted(details.filter((d) => d.category === c).map((d) => d.ccpaCategory)),
      fields: sorted(details.filter((d) => d.category === c).map((d) => d.field)),
    })),
    sources: ['directly from the consumer through the forms on this site', 'automatically from the browser and network request (bot-check token, IP address hashed before storage, user agent)',
      ...(site.forms.some(f => f.id === 'archive_decision') ? ['from the primary owner during private archive review'] : [])],
    purposes: purposesFor(site.purposeIds),
    saleOrShare: site.saleOrShare,
    sensitivePersonalInformation: site.sensitivePersonalInformation,
    recipients: recipientsFor(site),
    transfers: transfersFor(site),
    retention: retentionFor(sorted(site.fields.flatMap((f) => FIELD_CATALOG[f].retention))),
    rights: CONSUMER_RIGHTS,
    complaint: 'EU/UK residents may lodge a complaint with their local data protection supervisory authority (GDPR Art. 13(2)(d), Art. 77).',
    exerciseRights: 'Use the privacy and communication preferences center (/preferences) or submit a request; identity is verified before fulfillment.',
  };
}

function md(s) { return String(s).replace(/\|/g, '\\|'); }

export function renderNoticeMarkdown(n) {
  const L = [];
  L.push('# Notice at collection (DRAFT): ' + n.domain, '');
  L.push('- Policy version: ' + n.policyVersion);
  L.push('- lawyer_review_pending: ' + n.lawyer_review_pending);
  L.push('- Status: ' + n.status + ' (live form notice UI deferred until CDO and lawyer sign-off)', '');
  for (const f of n.forms) {
    L.push('## ' + f.label + ' (' + f.path + ')', '');
    L.push('- Categories collected: ' + f.categoriesCollected.join('; '));
    L.push('- Purposes: ' + f.purposes.join('; '));
    L.push('- Sold or shared: ' + (f.soldOrShared === 'not_sold_or_shared' ? 'No' : 'Yes'));
    L.push('- Retention: ' + (f.retention.length ? f.retention.map((r) => r.label + ': ' + r.period + ' ' + r.trigger).join('; ') : 'Not stored'));
    L.push('- Full policy: [' + n.domain + f.policyLink + '](' + f.policyLink + ') (draft policy version ' + n.policyVersion + ')', '');
  }
  return L.join('\n') + '\n';
}

export function renderPolicyMarkdown(p) {
  const L = [];
  L.push('# Privacy policy (DRAFT): ' + p.domain, '');
  L.push('- Policy version: ' + p.policyVersion);
  L.push('- Last updated: ' + p.lastUpdated);
  L.push('- lawyer_review_pending: ' + p.lawyer_review_pending);
  L.push('- Status: ' + p.status + ' (live /privacy copy unchanged until CDO and lawyer sign-off)', '');
  L.push('## Who is responsible', '', p.controller.name + ' (' + p.controller.role + ').', '');
  L.push('## Categories of personal information collected', '');
  for (const c of p.categoriesCollected) L.push('- ' + c.category + ': ' + c.ccpaCategories.join('; ') + ' (fields: ' + c.fields.join(', ') + ')');
  L.push('', '## Sources', '');
  for (const s of p.sources) L.push('- ' + s);
  L.push('', '## Purposes and lawful bases', '');
  for (const x of p.purposes) L.push('- ' + x.purpose + ' (lawful basis: ' + x.lawfulBasis + (x.gdprArticle ? ', ' + x.gdprArticle : '') + ')');
  L.push('', '## Sale or sharing', '', p.saleOrShare.note, '');
  L.push('## Sensitive personal information', '', p.sensitivePersonalInformation.note, '');
  L.push('## Recipients', '');
  for (const r of p.recipients) L.push('- ' + r);
  L.push('', '## International transfers', '');
  for (const t of p.transfers) L.push('- ' + t);
  L.push('', '## Retention', '');
  L.push('| Category | Period | Trigger | Action |', '|---|---|---|---|');
  for (const r of p.retention) L.push('| ' + md(r.label) + ' | ' + r.period + ' | ' + r.trigger + ' | ' + r.action + ' |');
  L.push('', '## Your California rights (CCPA/CPRA)', '');
  for (const r of p.rights.ccpa) L.push('- ' + r.label + ' (' + r.citation + ')');
  L.push('', '## Your EU/UK rights (GDPR)', '');
  for (const r of p.rights.gdpr) L.push('- ' + r.label + ' (' + r.citation + ')');
  L.push('', '## Complaints', '', p.complaint, '');
  L.push('## How to exercise your rights', '', p.exerciseRights, '');
  return L.join('\n') + '\n';
}

/** All generated artifacts except the version history: Map rel -> content. */
export function buildPrivacyArtifacts(inv = PRIVACY_INVENTORY) {
  const out = new Map();
  out.set('docs/compliance/privacy/inventory.json', stable(buildInventoryDocument(inv)));
  for (const s of inv.sites) {
    out.set('docs/compliance/privacy/notices/' + s.site + '.md', renderNoticeMarkdown(buildNoticeDraft(s)));
    out.set('docs/compliance/privacy/policies/' + s.site + '.md', renderPolicyMarkdown(buildPolicyDraft(s)));
  }
  return out;
}

/**
 * Deterministic version history. Each version records the policy version, effective date, and a sha256 per artifact.
 * If the current artifacts hash differently from the latest recorded version, a new version is appended; otherwise the
 * history is returned unchanged (idempotent). Never rewrites earlier versions.
 */
export function nextVersionHistory(previous, artifacts, { version = PRIVACY_POLICY_VERSION, date = PRIVACY_POLICY_EFFECTIVE_DATE } = {}) {
  const hashes = Object.fromEntries([...artifacts.keys()].sort().map((k) => [k, sha256(artifacts.get(k))]));
  const contentHash = sha256(JSON.stringify(hashes));
  const hist = previous && Array.isArray(previous.versions) ? previous : { versions: [] };
  const last = hist.versions[hist.versions.length - 1];
  const versions = hist.versions.map((v) => ({ ...v }));
  if (!last || last.contentHash !== contentHash) {
    let v = version;
    if (last && versions.some(item => item.policyVersion === version)) {
      let n = 2;
      while (versions.some(item => item.policyVersion === version + '.' + n)) n++;
      v = version + '.' + n;
    }
    versions.push({ policyVersion: v, effectiveDate: date, contentHash, artifacts: hashes, lawyer_review_pending: true });
  }
  return {
    schema: 'greenput.privacy.version-history.v1',
    currentPolicyVersion: versions[versions.length - 1].policyVersion,
    lawyer_review_pending: true,
    consentPolicyVersionMap: CONSENT_POLICY_VERSION_MAP.map((m) => ({ ...m })),
    versions,
  };
}

export function serializeVersionHistory(h) { return stable(h); }
