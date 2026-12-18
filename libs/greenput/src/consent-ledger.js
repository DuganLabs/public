// T9 (greenput F7): Consent ledger domain helpers, pure state derivation, and LEADS service-binding client.
//
// Erasure & proof-of-consent retention (F15/F16):
//   - Immutable proof-of-consent stub retained in consent_ledger:
//     { id, subjectId, eventType, channel, purpose, sellerId, disclosureVersionId, disclosureHash, occurredAt,
//       pageUrl, captureMethod, turnstileResult, expiresAt, refEventId, metadata }.
//   - Erasable contact/network PII stored only in consent_ledger_context and irreversibly deleted on erase():
//     { ipHash, ipEnc, userAgent, contactHash, contactEnc }.

export const CONSENT_CHANNELS = Object.freeze(['call', 'sms', 'email']);

export const CONSENT_EVENT_TYPES = Object.freeze([
  'grant',
  'revoke',
  'expire',
  're_consent',
  'unsubscribe',
  'suppression',
  'bounce',
  'complaint',
]);

const NEGATIVE_REASONS = Object.freeze({
  revoke: 'revoked',
  unsubscribe: 'unsubscribed',
  expire: 'expired',
  bounce: 'bounce',
  complaint: 'complaint',
});

/** SHA-256 hex digest of a UTF-8 string (Web Crypto). */
export async function sha256Hex(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(text)));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Deterministic immutable disclosure version ID from version tag and SHA-256 content hash. */
export const disclosureVersionId = (version, contentHash) =>
  String(version).trim() + ':' + String(contentHash).slice(0, 16);

/**
 * Derive current consent state from an ordered append-only stream of ledger events
 * (sorted chronologically by occurred_at ASC, id ASC).
 *
 * Rules:
 *   - Global/matching suppression is a hard stop (F21): always denies with reason 'suppressed'.
 *   - grant / re_consent allow consent until revoked, unsubscribed, bounced, complained, or expired.
 *   - expires_at <= now denies consent with reason 'expired' and the grant record ID.
 *   - revoke / unsubscribe / expire / bounce / complaint deny consent and cite justifying record IDs.
 *   - re_consent after revoke / unsubscribe / expire re-allows consent.
 */
export function deriveConsentState(events, now = Date.now()) {
  if (!Array.isArray(events) || events.length === 0) {
    return {
      allowed: false,
      reason: 'no_consent',
      recordIds: [],
      disclosureVersionId: null,
      disclosureHash: null,
      expiresAt: null,
      occurredAt: null,
    };
  }

  const suppressions = events.filter((e) => e.event_type === 'suppression');
  if (suppressions.length > 0) {
    const last = suppressions[suppressions.length - 1];
    return {
      allowed: false,
      reason: 'suppressed',
      recordIds: suppressions.map((e) => e.id),
      disclosureVersionId: null,
      disclosureHash: null,
      expiresAt: null,
      occurredAt: last.occurred_at ?? null,
    };
  }

  let activeGrant = null;
  let state = {
    allowed: false,
    reason: 'no_consent',
    recordIds: [],
    disclosureVersionId: null,
    disclosureHash: null,
    expiresAt: null,
    occurredAt: null,
  };

  for (const ev of events) {
    if (ev.event_type === 'grant' || ev.event_type === 're_consent') {
      activeGrant = ev;
      state = {
        allowed: true,
        reason: ev.event_type === 're_consent' ? 're_consented' : 'granted',
        recordIds: [ev.id],
        disclosureVersionId: ev.disclosure_version_id ?? null,
        disclosureHash: ev.disclosure_hash ?? null,
        expiresAt: ev.expires_at ?? null,
        occurredAt: ev.occurred_at ?? null,
      };
    } else if (ev.event_type in NEGATIVE_REASONS) {
      const ids = activeGrant ? [activeGrant.id, ev.id] : [ev.id];
      activeGrant = null;
      state = {
        allowed: false,
        reason: NEGATIVE_REASONS[ev.event_type],
        recordIds: ids,
        disclosureVersionId: null,
        disclosureHash: null,
        expiresAt: null,
        occurredAt: ev.occurred_at ?? null,
      };
    }
  }

  if (state.allowed && activeGrant?.expires_at) {
    const expMs = Date.parse(activeGrant.expires_at);
    if (Number.isFinite(expMs) && expMs <= now) {
      return {
        allowed: false,
        reason: 'expired',
        recordIds: [activeGrant.id],
        disclosureVersionId: activeGrant.disclosure_version_id ?? null,
        disclosureHash: activeGrant.disclosure_hash ?? null,
        expiresAt: activeGrant.expires_at,
        occurredAt: activeGrant.occurred_at ?? null,
      };
    }
  }

  return state;
}

const jsonPost = async (leads, path, body) => {
  const res = await leads.fetch('https://leads.internal' + path, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  return res.json();
};

const jsonGet = async (leads, path) => {
  const res = await leads.fetch('https://leads.internal' + path);
  if (res.status === 404) return null;
  return res.json();
};

/**
 * LEADS service-binding client for the append-only consent ledger service (F7).
 * Mirrors the leadsPasskeyStore(leads) binding pattern in libs/greenput/src/leads-store.js.
 */
export function consentLedgerClient(leads) {
  return {
    registerDisclosure: (disclosure) => jsonPost(leads, '/consent/disclosures', disclosure),
    getDisclosure: (id) => jsonGet(leads, '/consent/disclosures/' + encodeURIComponent(String(id))),
    record: (event) => jsonPost(leads, '/consent/record', event),
    check: (query) => jsonPost(leads, '/consent/check', query),
    getHistory: (subjectId) => jsonGet(leads, '/consent/subject/' + encodeURIComponent(String(subjectId))),
    erase: (subjectId, opts = {}) => jsonPost(leads, '/consent/erase', { subjectId, ...opts }),
  };
}

