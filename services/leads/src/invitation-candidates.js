// Binding-only lookups for the invitation service. The caller authorizes the
// administrator and checks the tenant's policy before every lookup. Eligibility
// is a delivery veto check, never permission to send or to register.
import { checkConsentState, subjectIdFor } from './consent-ledger.js';
import { checkInternalDnc } from './opt-out.js';
import { isSyntheticEmail } from './synthetic.js';
import { hashEmail } from './ledger.js';

const reply = (body, status = 200) => Response.json(body, {
  status, headers: { 'cache-control': 'private, no-store' },
});
const missing = () => reply({ error: 'not-found' }, 404);

async function eligible(env, source, email) {
  if (!email || email.length > 254 || isSyntheticEmail(email)) return false;
  const subjectId = await subjectIdFor(env, email);
  const dnc = await checkInternalDnc(env, { channel: 'email', email, subjectId });
  if (dnc.status !== 200 || dnc.body.blocked !== false) return false;
  const lead = await env.DB.prepare(
    'SELECT status FROM leads WHERE source = ? AND email = ?',
  ).bind(source, email).first();
  if (lead && lead.status !== 'confirmed') return false;
  const state = await checkConsentState(env, {
    subjectId, channel: 'email', purpose: 'invitation', sellerId: source,
  });
  // Imported candidates may have no waitlist record. They still need the
  // separate import review and approval before an invitation can be issued.
  return state.status === 200 && (state.body.allowed || state.body.reason === 'no_consent');
}

// A site signup is distinct from a routed customer lead. The latest
// confirmation must point back to that signup's checked submission.
const confirmed = `SELECT l.id, l.source, l.email, l.status, l.confirmed_at,
    c.id AS confirmation, c.email_hash AS confirmed_hash, s.email_hash AS submitted_hash
  FROM leads l
  JOIN consent_events c ON c.id = (SELECT MAX(id) FROM consent_events
    WHERE lead_id=l.id AND source=l.source AND event='confirm')
  JOIN consent_events s ON s.id=c.ref_event_id AND s.lead_id=l.id AND s.source=l.source
  WHERE l.source=? AND l.status='confirmed' AND l.confirmed_at IS NOT NULL
    AND (l.source!='t4bs' OR (l.tenant_id IS NULL AND (l.host IS NULL OR lower(l.host) IN ('t4bs.com','www.t4bs.com'))))
    AND l.phone IS NULL AND l.service IS NULL AND l.zip IS NULL
    AND c.method IN ('link','code') AND c.created_at=l.confirmed_at
    AND s.event='submit' AND s.checkbox=1 AND s.turnstile='pass'
    AND s.text_hash=l.consent_text_hash AND s.consent_version=l.consent_version
    AND NOT EXISTS (SELECT 1 FROM consent_events e WHERE e.lead_id=l.id AND e.id>c.id
      AND e.source=l.source AND e.event IN ('unsubscribe','suppress'))`;

const listed = confirmed + ` AND lower(l.host) IN ('t4bs.com','www.t4bs.com')
    AND lower(s.domain)=lower(l.host) AND lower(c.domain)=lower(l.host)
    AND EXISTS (SELECT 1 FROM consent_texts t WHERE t.text_hash=s.text_hash AND t.version=s.consent_version)`;

async function eligibleSignup(env, row, chooser) {
  if (!Number.isSafeInteger(row?.id) || row.id < 1 || !Number.isFinite(Date.parse(row.confirmed_at))
    || !/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(row.email) || row.email !== row.email.toLowerCase()) return false;
  // Only the older manual path supports legacy proof without address hashes.
  if (chooser || row.submitted_hash || row.confirmed_hash) {
    if (!row.submitted_hash || row.submitted_hash !== row.confirmed_hash
      || row.confirmed_hash !== await hashEmail(env, row.email)) return false;
  }
  return eligible(env, row.source, row.email);
}

// Bound the number of veto checks even when a whole page is suppressed.
// The cursor advances over inspected rows so no eligible rows are skipped.
const pageSize = 6;
async function waitlist(env, body) {
  const { source, before } = body;
  if (source !== 't4bs' || env.T4BS_WAITLIST_REVIEW_ENABLED !== 'true'
    || Object.keys(body).some(key => !['source', 'before'].includes(key))
    || (before !== undefined && (!Number.isSafeInteger(before) || before < 1))) return missing();
  const { results } = await env.DB.prepare(
    listed + ' AND l.id < ? ORDER BY l.id DESC LIMIT ?'
  ).bind(source, before ?? Number.MAX_SAFE_INTEGER, pageSize + 1).all();
  const entries = [];
  for (const row of results.slice(0, pageSize)) {
    if (!await eligibleSignup(env, row, true)) continue;
    const [local, domain] = row.email.split('@');
    const initial = value => /^[a-z0-9]/.test(value) ? value[0] : '•';
    entries.push({ id: row.id, confirmation: row.confirmation, confirmedAt: row.confirmed_at,
      masked: initial(local) + '•••@' + initial(domain) + '•••' });
  }
  return reply({ entries, before: results.length > pageSize ? results[pageSize - 1].id : null });
}

export async function invitationCandidates(request, env, url) {
  if (url.origin !== 'https://leads.internal' || request.method !== 'POST') return missing();
  const b = await request.json().catch(() => null);
  if (typeof b?.source !== 'string' || !/^[a-z0-9][a-z0-9-]{1,40}$/.test(b.source)) return missing();
  if (url.pathname === '/invitations/waitlist') {
    if (url.search || request.headers.get('content-type')?.split(';')[0] !== 'application/json') return missing();
    return waitlist(env, b);
  }
  if (url.pathname === '/invitations/eligible') {
    const email = typeof b.email === 'string' ? b.email.trim().toLowerCase() : '';
    return reply({ eligible: await eligible(env, b.source, email) });
  }
  if (url.pathname !== '/invitations/lead' || !Number.isSafeInteger(b.leadId) || b.leadId < 1) return missing();
  const chooser = b.chooser === true;
  if (chooser && (b.source !== 't4bs' || env.T4BS_WAITLIST_REVIEW_ENABLED !== 'true')) return missing();
  const lead = await env.DB.prepare((chooser ? listed : confirmed) + ' AND l.id=?').bind(b.source, b.leadId).first();
  if (!await eligibleSignup(env, lead, chooser)) return missing();
  const { id, source, email, status, confirmed_at, confirmation } = lead;
  return reply({ id, source, email, status, confirmed_at, ...(chooser ? { confirmation } : {}) });
}
