// greenput T10 (brief F8): backend PEWC (prior express written consent) slice on top of the T9 consent ledger (#344).
// - Versioned disclosure registry: content-addressed versions in consent_disclosures. The same exact text (per locale)
//   always resolves to the same immutable version_id; different text creates a new version.
// - PEWC capture: appends one 'grant' row per consented channel (call / sms) to consent_ledger through T9's
//   appendConsentRecord, so T9's conventions hold: pseudonymous subject_id, salted ip_hash (IP_SALT), user agent
//   truncated to 300 chars, server UTC recorded_at, turnstile pass|fail, seller_id, disclosure version + content hash.
// - Lead linkage: leads.consent_record_id -> consent_ledger.id and leads.marketing_outbound (migration 0015).
// - Outbound marketing gate: fails closed. A lead without a valid PEWC for the named seller is "no marketing calls/texts".
// Nothing here changes the public forms or the v2 consent wording (libs/greenput/src/consent.js).
import { iso, sha256 } from './ledger.js';
import { appendConsentRecord, checkConsentState, subjectIdFor } from './consent-ledger.js';
import { recordGateDecisionAudit } from './audit-log.js';

export const PEWC_PURPOSE = 'marketing';
export const PEWC_CHANNELS = Object.freeze(['call', 'sms']);
export const NO_MARKETING_FLAG = 'no marketing calls/texts';
export const MARKETING_BLOCKED = 'blocked';
export const MARKETING_ALLOWED = 'allowed';

const SELLER_RE = /^[A-Za-z0-9._:-]{1,128}$/;
const SOURCE_RE = /^[a-z0-9][a-z0-9-]{1,40}$/;
const LOCALE_RE = /^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/;
const VERSION_RE = /^[A-Za-z0-9._:-]{1,128}$/;
const CHANNEL_SET = new Set(PEWC_CHANNELS);

const PRIVATE_HEADERS = {
  'content-type': 'application/json; charset=utf-8',
  'cache-control': 'private, no-store',
  'x-content-type-options': 'nosniff',
};
const reply = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: PRIVATE_HEADERS });

const disclosureView = (row) => ({
  versionId: row.version_id,
  contentHash: row.content_hash,
  text: row.text,
  source: row.source,
  locale: row.locale,
  createdAt: row.created_at,
});

/**
 * Versioned disclosure registry. Returns the immutable version for the exact disclosure text:
 * identical text (same locale) reuses the existing version; new text creates a new content-addressed version
 * 'pewc-<sha256 prefix>'. Never updates an existing row (consent_disclosures is append-only).
 */
export async function versionDisclosure(env, body, now = Date.now()) {
  if (!body || typeof body !== 'object') return { status: 400, body: { error: 'invalid-body' } };
  if (typeof body.text !== 'string' || body.text.trim().length === 0 || body.text.length > 20000) {
    return { status: 400, body: { error: 'invalid-text' } };
  }
  const locale = body.locale == null ? 'en-US' : String(body.locale).trim();
  if (!LOCALE_RE.test(locale)) return { status: 400, body: { error: 'invalid-locale' } };
  const source = body.source == null || body.source === '' ? null : String(body.source).trim();
  if (source !== null && !SOURCE_RE.test(source)) return { status: 400, body: { error: 'invalid-source' } };

  const contentHash = await sha256(body.text);
  const find = () => env.DB.prepare(
    'SELECT version_id, content_hash, text, source, locale, created_at FROM consent_disclosures WHERE content_hash = ? AND locale = ? ORDER BY created_at ASC, version_id ASC LIMIT 1',
  ).bind(contentHash, locale).first();

  const existing = await find();
  if (existing) return { status: 200, body: { ok: true, created: false, disclosure: disclosureView(existing) } };

  const createdAt = iso(now);
  for (const len of [24, 40, 64]) {
    const versionId = 'pewc-' + contentHash.slice(0, len) + (locale === 'en-US' ? '' : '-' + locale.toLowerCase());
    const clash = await env.DB.prepare('SELECT content_hash, locale FROM consent_disclosures WHERE version_id = ?').bind(versionId).first();
    if (clash) continue; // astronomically unlikely prefix clash with different text: extend the id
    try {
      await env.DB.prepare(
        'INSERT INTO consent_disclosures (version_id, content_hash, text, source, locale, created_at) VALUES (?, ?, ?, ?, ?, ?)',
      ).bind(versionId, contentHash, body.text, source, locale, createdAt).run();
    } catch (e) {
      // Concurrent insert of the same version: fall through to the re-read below.
      if (!/UNIQUE|PRIMARY/i.test(String(e?.message))) throw e;
    }
    const row = await find();
    if (row) {
      const created = row.version_id === versionId && row.created_at === createdAt;
      return { status: created ? 201 : 200, body: { ok: true, created, disclosure: disclosureView(row) } };
    }
  }
  return { status: 409, body: { error: 'disclosure-version-conflict' } };
}

function normalizeChannels(body) {
  const raw = Array.isArray(body.channels) ? body.channels : body.channel !== undefined ? [body.channel] : [...PEWC_CHANNELS];
  if (raw.length === 0 || raw.length > PEWC_CHANNELS.length) return null;
  const out = [];
  for (const ch of raw) {
    const c = typeof ch === 'string' ? ch.trim().toLowerCase() : '';
    if (!CHANNEL_SET.has(c)) return null;
    if (!out.includes(c)) out.push(c);
  }
  return out;
}

/**
 * Capture a PEWC grant for a lead.
 * body: { leadId, disclosureText | disclosureVersionId, sellerId, channels?: ['call','sms'], consented: true,
 *         pageUrl?, ip?, userAgent?, turnstile?: 'pass'|'fail', locale?, source? }
 * Writes the ledger rows, links leads.consent_record_id, and sets marketing_outbound = 'allowed' only when the
 * consent is valid (checkbox consented, Turnstile pass, named seller, registered disclosure). Otherwise the lead
 * stays 'blocked'. Never throws for validation problems; returns { status, body }.
 */
export async function capturePewc(env, body, now = Date.now()) {
  if (!body || typeof body !== 'object') return { status: 400, body: { error: 'invalid-body' } };
  const leadId = Number(body.leadId);
  if (!Number.isInteger(leadId) || leadId <= 0) return { status: 400, body: { error: 'invalid-lead-id' } };
  const lead = await env.DB.prepare('SELECT id, email, phone, source, consent_record_id FROM leads WHERE id = ?').bind(leadId).first();
  if (!lead) return { status: 404, body: { error: 'lead-not-found' } };

  const sellerId = typeof body.sellerId === 'string' ? body.sellerId.trim() : '';
  if (!sellerId || !SELLER_RE.test(sellerId)) return { status: 400, body: { error: 'seller-required' } };

  const channels = normalizeChannels(body);
  if (!channels) return { status: 400, body: { error: 'invalid-channel' } };

  // PEWC needs an affirmative act (the unchecked-by-default consent box). Anything but true is not consent.
  if (body.consented !== true) return { status: 400, body: { error: 'consent-not-given', marketingOutbound: MARKETING_BLOCKED } };

  const turnstile = body.turnstile == null ? null : String(body.turnstile).trim().toLowerCase();
  if (turnstile !== null && turnstile !== 'pass' && turnstile !== 'fail') return { status: 400, body: { error: 'invalid-turnstile' } };

  let versionId;
  if (typeof body.disclosureText === 'string') {
    const v = await versionDisclosure(env, { text: body.disclosureText, locale: body.locale, source: body.source }, now);
    if (v.status >= 400) return v;
    versionId = v.body.disclosure.versionId;
  } else {
    versionId = typeof body.disclosureVersionId === 'string' ? body.disclosureVersionId.trim() : '';
    if (!VERSION_RE.test(versionId)) return { status: 400, body: { error: 'disclosure-required' } };
    const d = await env.DB.prepare('SELECT version_id FROM consent_disclosures WHERE version_id = ?').bind(versionId).first();
    if (!d) return { status: 422, body: { error: 'unknown-disclosure-version', disclosureVersionId: versionId } };
  }

  const contact = lead.phone || lead.email;
  const subjectId = await subjectIdFor(env, contact);
  const rec = await appendConsentRecord(env, {
    subjectId,
    channels,
    purpose: PEWC_PURPOSE,
    sellerId,
    eventType: 'grant',
    disclosureVersionId: versionId,
    captureMethod: 'web_form',
    turnstile,
    pageUrl: body.pageUrl,
    ip: body.ip,
    userAgent: body.userAgent,
    source: body.source ?? lead.source,
    contact,
  }, now);
  if (rec.status !== 201) return rec;

  const valid = turnstile === 'pass';
  const recordId = rec.body.id;
  await env.DB.prepare('UPDATE leads SET consent_record_id = ?, marketing_outbound = ? WHERE id = ?')
    .bind(recordId, valid ? MARKETING_ALLOWED : MARKETING_BLOCKED, leadId).run();

  return {
    status: 201,
    body: {
      ok: true,
      leadId,
      consentRecordId: recordId,
      recordIds: rec.body.recordIds,
      disclosureVersionId: rec.body.disclosureVersionId,
      disclosureContentHash: rec.body.disclosureContentHash,
      sellerId,
      channels,
      recordedAt: rec.body.recordedAt,
      marketingOutbound: valid ? MARKETING_ALLOWED : MARKETING_BLOCKED,
      flag: valid ? null : NO_MARKETING_FLAG,
    },
  };
}

const deny = (reason, extra = {}) => ({
  allowed: false,
  decision: 'deny',
  flag: NO_MARKETING_FLAG,
  marketingOutbound: MARKETING_BLOCKED,
  reason,
  ...extra,
});

/**
 * Outbound marketing gate for calls/texts to a lead. Fails closed on anything unexpected.
 * query: { leadId, channel: 'call'|'sms', sellerId }  (sellerId = the seller that would place the call/text; required)
 * Allows only when the lead references a PEWC grant row that is still the current consent state for
 * (subject, channel, 'marketing', sellerId), names that seller, and passed Turnstile.
 */
export async function marketingOutboundGate(env, query, now = Date.now()) {
  try {
    const leadId = Number(query?.leadId);
    if (!Number.isInteger(leadId) || leadId <= 0) return deny('invalid-lead-id');
    const channel = typeof query.channel === 'string' ? query.channel.trim().toLowerCase() : '';
    if (!CHANNEL_SET.has(channel)) return deny('invalid-channel');
    const sellerId = typeof query.sellerId === 'string' ? query.sellerId.trim() : '';
    if (!sellerId || !SELLER_RE.test(sellerId)) return deny('seller-required');

    const lead = await env.DB.prepare('SELECT id, consent_record_id, marketing_outbound FROM leads WHERE id = ?').bind(leadId).first();
    if (!lead) return deny('lead-not-found');
    if (!lead.consent_record_id) return deny('no_pewc', { leadId });

    const anchor = await env.DB.prepare(
      'SELECT id, subject_id, seller_id, recorded_at, disclosure_version_id FROM consent_ledger WHERE id = ?',
    ).bind(lead.consent_record_id).first();
    if (!anchor) return deny('missing_record', { leadId });
    // One grant row per consented channel is written together (same subject, seller, disclosure and recorded_at).
    const rec = await env.DB.prepare(
      "SELECT id, subject_id, channel, seller_id, event_type, disclosure_version_id, turnstile_result FROM consent_ledger WHERE subject_id = ? AND seller_id = ? AND recorded_at = ? AND purpose = ? AND channel = ? AND disclosure_version_id IS ? AND event_type IN ('grant', 're-consent') ORDER BY id ASC LIMIT 1",
    ).bind(anchor.subject_id, anchor.seller_id, anchor.recorded_at, PEWC_PURPOSE, channel, anchor.disclosure_version_id).first();
    if (!rec) return deny('channel_not_consented', { leadId, consentRecordId: lead.consent_record_id });
    if (!rec.seller_id) return deny('seller_not_named', { leadId, consentRecordId: rec.id });
    if (rec.seller_id !== sellerId) return deny('seller_mismatch', { leadId, consentRecordId: rec.id });
    if (rec.turnstile_result !== 'pass') return deny('turnstile', { leadId, consentRecordId: rec.id });
    if (lead.marketing_outbound !== MARKETING_ALLOWED) return deny('flagged', { leadId, consentRecordId: rec.id });

    const state = await checkConsentState(env, { subjectId: rec.subject_id, channel, purpose: PEWC_PURPOSE, sellerId }, now);
    if (state.status !== 200 || state.body.allowed !== true) {
      const res = deny(state.body?.reason ?? 'no_consent', { leadId, consentRecordId: rec.id });
      await recordGateDecisionAudit(env, { ...res, gate: 'pewc_outbound', subjectId: rec.subject_id, channel, sellerId }, now);
      return res;
    }
    const allowRes = {
      allowed: true,
      decision: 'allow',
      flag: null,
      marketingOutbound: MARKETING_ALLOWED,
      reason: 'pewc',
      leadId,
      consentRecordId: rec.id,
      sellerId,
      channel,
      disclosureVersionId: rec.disclosure_version_id,
    };
    await recordGateDecisionAudit(env, { ...allowRes, gate: 'pewc_outbound', subjectId: rec.subject_id }, now);
    return allowRes;
  } catch (e) {
    console.error('marketing outbound gate failed closed', e?.message);
    return deny('error');
  }
}

/**
 * Routing check for outbound marketing: returns only the leads that may receive marketing calls/texts from sellerId
 * on channel, plus the blocked ones with their flag. Fails closed (a lead is blocked unless explicitly allowed).
 */
export async function filterMarketingOutbound(env, leadIds, { channel, sellerId } = {}, now = Date.now()) {
  const allowed = [];
  const blocked = [];
  for (const id of Array.isArray(leadIds) ? leadIds : []) {
    const d = await marketingOutboundGate(env, { leadId: id, channel, sellerId }, now);
    if (d.allowed === true) allowed.push(id);
    else blocked.push({ leadId: id, flag: NO_MARKETING_FLAG, reason: d.reason });
  }
  return { allowed, blocked };
}

/** Service-binding routes for /consent/pewc/* and the content-addressed disclosure registry. */
export async function handlePewcRoute(request, env, url) {
  const path = url.pathname;
  const method = request.method;
  if (path === '/consent/disclosures/version' && method === 'POST') {
    const r = await versionDisclosure(env, await request.json().catch(() => null));
    return reply(r.body, r.status);
  }
  if (path === '/consent/pewc' && method === 'POST') {
    const r = await capturePewc(env, await request.json().catch(() => null));
    return reply(r.body, r.status);
  }
  if (path === '/consent/pewc/outbound' && method === 'POST') {
    const d = await marketingOutboundGate(env, await request.json().catch(() => null));
    return reply(d, 200);
  }
  if (path === '/consent/pewc/outbound' && (method === 'GET' || method === 'HEAD')) {
    const d = await marketingOutboundGate(env, {
      leadId: url.searchParams.get('leadId') ?? '',
      channel: url.searchParams.get('channel') ?? '',
      sellerId: url.searchParams.get('sellerId') ?? '',
    });
    return method === 'HEAD' ? new Response(null, { status: 200, headers: PRIVATE_HEADERS }) : reply(d, 200);
  }
  return null;
}
