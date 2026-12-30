// dl-leads: the one lead store behind every DuganLabs domain.
// It has NO public route (workers_dev = false, no routes): it is reachable
// only through the LEADS service binding of the site Workers, which set the
// source tag and client IP server-side.
//   POST /lead   { email, name?, interest?, phone? (+1XXXXXXXXXX), service?, zip?, smsConsent?, smsConsentVersion?,
//                  consentVersion, token, siteKey, source, host, ip, ua }
//   A new lead is routed (src/routing.js): tenant -> rule -> contractor, events in lead_events, email via
//   the shared notifications lib.
//   POST /booking { token, act }  signed-link confirm / cancel / spam (src/booking.js)
//   POST /lead with doi:{...}     plain email signup of a double opt-in tenant: stored 'pending' (src/doi.js), not a lead until confirmed
//   POST /doi { source, token, act?, resend? }  confirmation link: describe / confirm / resend (src/doi.js)
//   POST /doi/code { email, source, code } 6-digit verification code from the same email (src/doi.js)
//   Every /lead submit appends a 'submit' row to the append-only consent ledger (src/ledger.js, migration 0008).
//   POST /unsubscribe { source, token, act?, resubscribe? }  one-click unsubscribe link, RFC 8058 (src/suppression.js)
//   POST /suppression/check { email }                suppressed? (the site Worker asks before every send)
//   POST /mail-event                bounce / complaint intake, 404 until MAIL_EVENTS_SECRET exists (T22)
//   queue dl-mail-events            Cloudflare Email Sending bounce / complaint events -> reportMailEvent (T35, greenput F30)
//   POST /stripe/webhook          invoice.paid | voided | payment_failed -> invoices (src/billing.js)
//   GET  /lead-summary?source=<first-party site ID>  confirmed counts for one site
//   GET  /leads?source=&q=&format=json|csv
import { tenantExperience } from '../../../libs/greenput/src/experiences.js';
import { routeLead } from './routing.js';
import { canAcknowledge, acknowledgeRequest, processReceiptApproval } from './request-receipt.js';
import { detectSpamSignals, flagSpamLead, reclaimSpamRow } from './spam.js';
import { recordLeadSaleShareFlag } from './sale-share.js';
import { isSyntheticEmail } from './synthetic.js';
import { viewLink, applyLink } from './booking.js';
import { handleStripeWebhook } from './billing.js';
import { requestDoi, doiAction, confirmCode, welcomeAllowed } from './doi.js';
import { ledger, recordConsentText } from './ledger.js';
import { projectInquiries } from './project-inquiries.js';
import { handleConsentRoute } from './consent-ledger.js';
import { readerSubscriptions } from './reader-subscriptions.js';
import { invitationCandidates } from './invitation-candidates.js';
import { handleOptOutRoute } from './opt-out.js';
import { handleAuditRoute } from './audit-log.js';
import { handleDsarRoute } from './dsar.js';
import { handlePreferencesRoute } from './preferences.js';
import { handleComplianceRoute } from './compliance-terms.js';
import { capturePewc, handlePewcRoute } from './pewc.js';
import { handlePrecontactRoute } from './precontact.js';
import { handleRetentionRoute } from './retention.js';
import { unsubscribeAction, suppressionCheck, suppressionCounts, mailEvent } from './suppression.js';
import { fromProviderMailEvent, reportMailEvent } from '../../../libs/greenput/src/unsubscribe.js';
import { scorecard, mailSent, latencyFor, recordUnsubscribeFailure, recordSev1 } from './counters.js';
const SITEVERIFY = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';
const RATE_WINDOW_MIN = 10;
const RATE_MAX = 5;

const json = (b, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { 'content-type': 'application/json' } });

async function sha256(s) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

// Turnstile free plan: max 10 hostnames per widget, so sites are split across
// widgets (infra/cloudflare/turnstile.tf). TURNSTILE_SECRETS is a JSON map
// {"<sitekey>": "<secret>"}; the site Worker forwards its own sitekey
// server-side. TURNSTILE_SECRET_KEY (single secret) remains for local dev.
export function secretFor(env, siteKey) {
  if (env.TURNSTILE_SECRETS) {
    try {
      const m = JSON.parse(env.TURNSTILE_SECRETS);
      if (siteKey && typeof m[siteKey] === 'string') return m[siteKey];
    } catch { /* fall through: fail closed below */ }
  }
  return env.TURNSTILE_SECRET_KEY || '';
}

export async function verifyTurnstile(env, token, ip, fetchImpl = fetch, siteKey = '', expected = null, onVerified = null) {
  const secret = secretFor(env, siteKey);
  if (!secret) return false; // fail closed
  if (!token) return false;
  const body = new FormData();
  body.set('secret', secret);
  body.set('response', token);
  if (ip) body.set('remoteip', ip);
  const r = await fetchImpl(SITEVERIFY, { method: 'POST', body });
  const j = await r.json().catch(() => ({}));
  const verified = j.success === true && (!expected || (j.hostname === expected.hostname && j.action === expected.action));
  if (verified && r.ok) onVerified?.(j);
  return verified;
}

// Non-blocking new-lead ping. Both vars must be set (Doppler duganlabs/prd_leads
// and stg_leads -> `wrangler secret bulk`), otherwise this is a no-op. Never
// throws, never delays or fails the form submit.
export async function notifyNewLead(env, lead, fetchImpl = fetch) {
  if (!env.LEAD_WEBHOOK_URL || !env.LEAD_WEBHOOK_SECRET) return false;
  try {
    const r = await fetchImpl(env.LEAD_WEBHOOK_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${env.LEAD_WEBHOOK_SECRET}` },
      body: JSON.stringify({ event: 'lead.created', ...lead }),
    });
    if (!r.ok) console.error('lead webhook status', r.status);
    return r.ok;
  } catch (e) {
    console.error('lead webhook failed', e?.message);
    return false;
  }
}

const PHONE = /^\+1[2-9]\d{9}$/;
const ZIP = /^\d{5}$/;

const emailOnly = (b) => b.phone == null && b.zip == null && b.service == null;

async function addLead(request, env, ctx) {
  const b = await request.json().catch(() => null);
  if (!b || typeof b.email !== 'string' || !/^[a-z0-9][a-z0-9-]{1,40}$/.test(b.source ?? '')) return json({ error: 'email' }, 400);
  if (b.phone != null && !PHONE.test(b.phone)) return json({ error: 'phone' }, 400);
  if (b.zip != null && !ZIP.test(b.zip)) return json({ error: 'zip' }, 400);
  if (b.service != null && (typeof b.service !== 'string' || !b.service.trim())) return json({ error: 'service' }, 400);
  // The binding is internal, but a missing checkbox must never be interpreted
  // as a grant. Refuse incomplete subscriptions before issuing or storing them.
  if (emailOnly(b)) {
    if (b.consentChecked !== true || typeof b.consentText !== 'string' || !b.consentText.trim()
        || b.consentText.length > 2000 || typeof b.consentVersion !== 'string'
        || !b.consentVersion.trim() || b.consentVersion.length > 20) return json({ error: 'consent' }, 400);
    b.email = b.email.trim().toLowerCase();
    if (b.email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(b.email)) return json({ error: 'email' }, 400);
  }
  const now = Date.now();
  let receipt = false;
  const human = await verifyTurnstile(env, b.token, b.ip, fetch, b.siteKey, null, proof => {
    receipt = canAcknowledge(env, b, proof);
  });
  const ipHash = b.ip ? await sha256(`${env.IP_SALT ?? 'dl'}:${b.ip}`) : null;
  // Legal proof of consent: the exact statement the site rendered (sent by the site Worker, never by the browser) is
  // stored once by hash, and every checkbox submit appends one ledger row, whatever happens to the lead afterwards.
  const textHash = await recordConsentText(env, b.consentVersion || 'unknown', b.consentText, now);
  const submit = async (row) => ledger(env, row ?? { id: null, email: b.email, source: b.source, host: b.host ?? null }, 'submit', null, {
    ipHash, ip: typeof b.ip === 'string' && b.ip ? b.ip.slice(0, 64) : null, ua: typeof b.ua === 'string' ? b.ua.slice(0, 300) : null,
    page: typeof b.page === 'string' ? b.page.slice(0, 300) : null, consentVersion: b.consentVersion || 'unknown', textHash,
    checkbox: b.consentChecked === true, turnstile: human ? 'pass' : 'fail',
  }, now);
  if (!human) {
    // T29 (F27): a failed Turnstile is an automated spam flag. Same 400 { error: 'verify' } and still no lead row;
    // the consent 'submit' row below records it with turnstile = 'fail'. Never stored as a lead, routed or billed.
    const spam = detectSpamSignals(b, { turnstile: 'fail' });
    await flagSpamLead(env, b, { turnstileFailed: true, reasons: spam.reasons });
    await submit(null);
    return json({ error: 'verify' }, 400);
  }
  // The submit row comes first in a lead's history: the double opt-in path writes it as soon as the row exists, before
  // its 'request' row; every other outcome (plain signup, duplicate, suppressed, rate limited) writes it here.
  let logged = false;
  const once = async (row) => { if (!logged) { logged = true; return submit(row); } };
  const res = await storeLead(b, env, ctx, ipHash, textHash, now, once, receipt);
  if (!logged) await once(await env.DB.prepare('SELECT * FROM leads WHERE email = ? AND source = ?').bind(b.email, b.source).first());
  // greenput T15 (F13): persist the no-sale/share flag on the stored lead (never fails the submit).
  await recordLeadSaleShareFlag(env, b);
  return res;
}

async function storeLead(b, env, ctx, ipHash, textHash, now, onRow, receipt) {
  if (ipHash) {
    const { n } = await env.DB.prepare(
      `SELECT COUNT(*) AS n FROM leads WHERE ip_hash = ? AND created_at > strftime('%Y-%m-%dT%H:%M:%fZ', 'now', ?)`,
    ).bind(ipHash, `-${RATE_WINDOW_MIN} minutes`).first();
    if (n >= RATE_MAX) return json({ error: 'rate' }, 429);
  }
  // A double opt-in tenant's plain email signup is stored pending and confirmed by link (src/doi.js). Pilot requests
  // (phone, service or ZIP) never take this path, so pilot routing is untouched.
  // T29 (F27): automated spam signals on a submit that passed Turnstile (filled honeypot, disposable-mail address,
  // link spam). Stored as leads.status = 'spam', answered { ok: true }, and never pinged, routed, booked or billed.
  const spam = detectSpamSignals(b, { turnstile: 'pass' });
  if (spam.spam) {
    await onRow?.(null);
    await flagSpamLead(env, b, { ipHash, textHash, reasons: spam.reasons });
    return json({ ok: true });
  }
  const plainEmail = emailOnly(b);
  const isDoi = !!(b.doi && typeof b.doi === 'object' && plainEmail);
  // A genuine submit is never lost behind an earlier automated spam flag for the same (email, source).
  if (isDoi) {
    // The DOI flow treats an earlier spam flag like an unsubscribed address: the opt-in starts again (src/doi.js).
    return requestDoi(env, b, ipHash, textHash, now, onRow);
  }
  // Duplicate (same email, same site) is a silent success: no enumeration.
  const service = typeof b.service === 'string' ? b.service.slice(0, 60) : null;
  // T26 (F24): a plain email signup that arrives without double opt-in is stored 'pending' (unconfirmed), never
  // 'confirmed'. Only the emailed code or link confirms it, if the address signs up again on a double opt-in site.
  // A pilot request (phone, service or ZIP) keeps its own flow and stays 'confirmed'.
  const reclaimedId = await reclaimSpamRow(env, b, { ipHash, textHash, status: plainEmail ? 'pending' : 'confirmed' }).catch(() => null);
  const smsConsent = b.smsConsent === true && !!b.phone && typeof b.smsConsentVersion === 'string' && b.smsConsentVersion.length > 0;
  const res = await env.DB.prepare(
    `INSERT INTO leads (email, name, interest, source, host, consent_version, ip_hash, user_agent, phone, service, zip, consent_at, sms_consent, sms_consent_version, sms_consent_at, consent_text_hash, turnstile, turnstile_verified_at, status)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), ?, ?, CASE WHEN ? = 1 THEN strftime('%Y-%m-%dT%H:%M:%fZ', 'now') END, ?, 'pass', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), ?)
     ON CONFLICT (email, source) DO NOTHING`,
  ).bind(b.email, b.name ?? null, b.interest ?? null, b.source, b.host ?? null, b.consentVersion || 'unknown', ipHash, b.ua ?? null,
    b.phone ?? null, service, b.zip ?? null, smsConsent ? 1 : 0, smsConsent ? b.smsConsentVersion.slice(0, 20) : null, smsConsent ? 1 : 0, textHash, plainEmail ? 'pending' : 'confirmed').run();
  // T10 (greenput F8): optional server-side PEWC payload (never sent by today's public v2 forms). Without it the new
  // lead keeps the migration 0015 default marketing_outbound = 'blocked' ("no marketing calls/texts"). A PEWC write
  // failure never fails the submit: the lead simply stays blocked (fail closed).
  if (res?.meta?.changes > 0 && b.pewc && typeof b.pewc === 'object') {
    try {
      await capturePewc(env, {
        ...b.pewc,
        leadId: res.meta.last_row_id,
        ip: typeof b.ip === 'string' ? b.ip : undefined,
        userAgent: typeof b.ua === 'string' ? b.ua : undefined,
        pageUrl: b.pewc.pageUrl ?? (typeof b.page === 'string' ? b.page : undefined),
        turnstile: 'pass', // addLead returns 400 before this point unless server-side siteverify succeeded
        source: b.source,
      }, now);
    } catch (e) {
      console.error('pewc capture failed', e?.message);
    }
  }
  // Ping and route only for a genuinely new row (a duplicate changes 0 rows), or a row reclaimed from a spam flag.
  const isNew = reclaimedId != null || res?.meta?.changes > 0;
  const newId = reclaimedId ?? res?.meta?.last_row_id;
  if (isNew) {
    const ping = notifyNewLead(env, {
      source: b.source,
      host: b.host ?? null,
      email: b.email,
      name: b.name ?? null,
      interest: b.interest ?? null,
      userAgent: b.ua ?? null,
      createdAt: new Date().toISOString(),
    });
    // Only a pilot request (phone, service or ZIP from a leadForm) is routed to a contractor; a plain
    // email signup is stored but never becomes a contractor lead, booking or fee. A synthetic+ address is never routed.
    const pilot = (b.phone != null || service != null || b.zip != null) && !isSyntheticEmail(b.email);
    const routed = pilot ? routeLead(env, {
      id: newId, source: b.source, host: b.host ?? null, email: b.email, name: b.name ?? null,
      phone: b.phone ?? null, service, zip: b.zip ?? null, smsConsent,
    }) : null;
    if (ctx?.waitUntil) { ctx.waitUntil(ping); if (routed) ctx.waitUntil(routed); }
    // Only the winning insert can acknowledge a request. Persist its original
    // consent first, then let routing finish its independent duplicate check.
    if (receipt && routed && reclaimedId == null && res.meta.changes === 1) {
      const submitId = await onRow({ id: newId, email: b.email, source: b.source, host: b.host });
      const phone = smsConsent && b.smsConsentVersion === 'sms-v1' ? b.phone : null;
      const task = routed.then(() => acknowledgeRequest(env, newId, submitId, b.email, phone))
        .catch(() => console.error('request receipt outcome unavailable'));
      if (ctx?.waitUntil) ctx.waitUntil(task);
      else await task;
    }
  }
  return json({ ok: true });
}

const csvCell = (v) => {
  let s = String(v ?? '');
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; // spreadsheet formula injection guard
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

// The calling site Worker verifies the administrator and supplies its own
// compiled site ID. Never use listLeads here, even for an empty scope.
async function leadSummary(request, url, env) {
  const reply = (body, status = 200) => Response.json(body, {
    status, headers: { 'cache-control': 'private, no-store' },
  });
  if (url.origin !== 'https://leads.internal' || request.method !== 'GET') return reply({ error: 'not-found' }, 404);
  const source = url.searchParams.get('source');
  if (!tenantExperience(source) || url.search !== '?source=' + source) return reply({ error: 'invalid-source' }, 400);
  const unavailable = () => reply({ error: 'summary-unavailable' }, 503);
  const at = Date.now();
  const cutoff = days => new Date(at - days * 86400000).toISOString();
  try {
    const { total, last1, last7 } = await env.DB.prepare(
      `SELECT COUNT(*) AS total,
              COUNT(CASE WHEN julianday(created_at) > julianday(?1) AND julianday(created_at) <= julianday(?3) THEN 1 END) AS last1,
              COUNT(CASE WHEN julianday(created_at) > julianday(?2) AND julianday(created_at) <= julianday(?3) THEN 1 END) AS last7
       FROM leads WHERE source = ?4 AND status = 'confirmed'`,
    ).bind(cutoff(1), cutoff(7), cutoff(0), source).first();
    if (![total, last1, last7].every(Number.isSafeInteger) || last1 < 0 || last1 > last7 || last7 > total) {
      return unavailable();
    }
    return reply({ source, total, last1, last7 });
  } catch {
    return unavailable();
  }
}

async function listLeads(url, env) {
  const source = url.searchParams.get('source') || '';
  const q = (url.searchParams.get('q') || '').trim().toLowerCase();
  const where = ["status = 'confirmed'"]; // pending / unsubscribed / suppressed addresses are not leads (T21)
  const args = [];
  if (source) { where.push('source = ?'); args.push(source); }
  if (q) { where.push('(email LIKE ? OR lower(name) LIKE ?)'); args.push(`%${q}%`, `%${q}%`); }
  const w = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const { results: leads } = await env.DB.prepare(
    `SELECT id, email, name, COALESCE(service, interest) AS interest, phone, zip, source, host, created_at FROM leads ${w} ORDER BY created_at DESC LIMIT 500`,
  ).bind(...args).all();
  if (url.searchParams.get('format') === 'csv') {
    const head = 'email,name,phone,zip,interest,source,host,created_at\n';
    return new Response(head + leads.map((l) => [l.email, l.name, l.phone, l.zip, l.interest, l.source, l.host, l.created_at].map(csvCell).join(',')).join('\n') + '\n', { headers: { 'content-type': 'text/csv' } });
  }
  const sw = source ? "WHERE status = 'confirmed' AND source = ?" : "WHERE status = 'confirmed'";
  const sa = source ? [source] : [];
  const stats = await env.DB.prepare(
    `SELECT COUNT(*) AS total,
            SUM(created_at > strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-7 days')) AS last7,
            SUM(created_at > strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-1 days')) AS last1,
            COUNT(DISTINCT source) AS sources
     FROM leads ${sw}`,
  ).bind(...sa).first();
  const { results: srcRows } = await env.DB.prepare("SELECT DISTINCT source FROM leads WHERE status = 'confirmed' ORDER BY source").all();
  const { results: stateRows } = await env.DB.prepare('SELECT status, COUNT(*) AS n FROM leads ' + (source ? 'WHERE source = ? ' : '') + 'GROUP BY status').bind(...sa).all();
  return json({
    leads,
    stats: { total: stats.total ?? 0, last7: stats.last7 ?? 0, last1: stats.last1 ?? 0, sources: stats.sources ?? 0 },
    sourceList: srcRows.map((r) => r.source),
    states: Object.fromEntries(stateRows.map((r) => [r.status, r.n])),
    suppression: await suppressionCounts(env),
  });
}

async function createChallenge(request, env) {
  const b = await request.json().catch(() => null);
  if (!b || typeof b.challenge !== 'string' || !['login', 'register'].includes(b.purpose) || typeof b.rpId !== 'string' || typeof b.expiresAt !== 'string') {
    return json({ error: 'invalid-challenge' }, 400);
  }
  await env.DB.prepare(`DELETE FROM auth_challenges WHERE expires_at < strftime('%Y-%m-%dT%H:%M:%fZ', 'now')`).run();
  await env.DB.prepare(
    `INSERT INTO auth_challenges (challenge, purpose, email, rp_id, expires_at) VALUES (?, ?, ?, ?, ?)`,
  ).bind(b.challenge, b.purpose, b.email ?? null, b.rpId, b.expiresAt).run();
  return json({ ok: true });
}

async function consumeChallenge(request, env) {
  const b = await request.json().catch(() => null);
  if (!b || typeof b.challenge !== 'string' || !['login', 'register'].includes(b.purpose) || typeof b.rpId !== 'string') {
    return json({ error: 'invalid-challenge' }, 400);
  }
  const row = await env.DB.prepare(
    `SELECT challenge, email, expires_at FROM auth_challenges WHERE challenge = ? AND purpose = ? AND rp_id = ?`,
  ).bind(b.challenge, b.purpose, b.rpId).first();
  if (!row) return json({ error: 'not-found' }, 404);
  await env.DB.prepare(`DELETE FROM auth_challenges WHERE challenge = ?`).bind(b.challenge).run();
  if (Date.parse(row.expires_at) < Date.now()) return json({ error: 'expired' }, 410);
  return json({ ok: true, email: row.email ?? null });
}

async function listPasskeys(env) {
  const { results } = await env.DB.prepare(
    `SELECT credential_id, email, public_key_spki, alg, counter, label, rp_id, created_at, last_used_at FROM owner_passkeys ORDER BY created_at DESC`,
  ).all();
  return json({ passkeys: results ?? [] });
}

async function addPasskey(request, env) {
  const b = await request.json().catch(() => null);
  if (!b || typeof b.credentialId !== 'string' || typeof b.email !== 'string' || typeof b.publicKeySpki !== 'string') {
    return json({ error: 'invalid-passkey' }, 400);
  }
  await env.DB.prepare(
    `INSERT INTO owner_passkeys (credential_id, email, public_key_spki, alg, counter, label, rp_id)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(credential_id) DO UPDATE SET
       public_key_spki = excluded.public_key_spki,
       alg = excluded.alg,
       label = COALESCE(excluded.label, owner_passkeys.label),
       rp_id = COALESCE(owner_passkeys.rp_id, excluded.rp_id)`,
  ).bind(b.credentialId, b.email.toLowerCase().trim(), b.publicKeySpki, Number(b.alg ?? -7), Number(b.counter ?? 0), b.label ?? null, typeof b.rpId === 'string' && b.rpId ? b.rpId.toLowerCase() : null).run();
  return json({ ok: true }, 201);
}

async function updatePasskeyCounter(request, env) {
  const b = await request.json().catch(() => null);
  if (!b || typeof b.credentialId !== 'string' || typeof b.counter !== 'number') {
    return json({ error: 'invalid-counter' }, 400);
  }
  const rp = typeof b.rpId === 'string' && b.rpId ? b.rpId.toLowerCase() : null;
  await env.DB.prepare(
    `UPDATE owner_passkeys SET counter = ?, last_used_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'),
       rp_id = CASE WHEN (rp_id IS NULL OR rp_id = '') AND ? IS NOT NULL THEN ? ELSE rp_id END
     WHERE credential_id = ?`,
  ).bind(b.counter, rp, rp, b.credentialId).run();
  return json({ ok: true });
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    try {
      if (url.pathname.startsWith('/project-inquiries/')) {
        return await projectInquiries(request, env, url, { secretFor, verifyTurnstile });
      }
      if (request.method === 'POST' && url.pathname === '/lead') {
        // T32: intake latency per accepted submit (a stored or duplicate signup), attributed to the site's domain.
        const t0 = Date.now();
        const copy = request.clone();
        const res = await addLead(request, env, ctx);
        if (res.ok) {
          const b = await copy.json().catch(() => null);
          if (b) await latencyFor(env, b, 'intake', Date.now() - t0);
        }
        return res;
      }
      if (request.method === 'POST' && url.pathname === '/booking') {
        // { token, act } from the site Worker's /b/<token> page: act=false only describes, act=true performs.
        const b = await request.json().catch(() => null);
        if (!b || typeof b.token !== 'string') return json({ ok: false, code: 'invalid' }, 400);
        const r = b.act === true ? await applyLink(env, b.token) : await viewLink(env, b.token);
        return json(r, r.ok ? 200 : r.code === 'invalid' || r.code === 'not-found' ? 404 : 409);
      }
      if (request.method === 'POST' && url.pathname === '/doi') {
        const b = await request.json().catch(() => null);
        if (!b || typeof b.token !== 'string') return json({ ok: false, code: 'invalid' }, 400);
        const ipHash = typeof b.ip === 'string' && b.ip ? await sha256((env.IP_SALT ?? 'dl') + ':' + b.ip) : null;
        const notify = (row) => {
          const p = notifyNewLead(env, { source: row.source, host: row.host ?? null, email: row.email, name: row.name ?? null, interest: row.interest ?? null, userAgent: row.user_agent ?? null, createdAt: new Date().toISOString() });
          ctx?.waitUntil?.(p);
        };
        return await doiAction(env, b, ipHash, notify);
      }
      if (request.method === 'POST' && url.pathname === '/doi/code') {
        const b = await request.json().catch(() => null);
        if (!b || typeof b.email !== 'string' || typeof b.code !== 'string') return json({ ok: false, code: 'invalid' }, 400);
        const ipHash = typeof b.ip === 'string' && b.ip ? await sha256((env.IP_SALT ?? 'dl') + ':' + b.ip) : null;
        const notify = (row) => ctx?.waitUntil?.(notifyNewLead(env, { source: row.source, host: row.host ?? null, email: row.email, name: row.name ?? null, interest: row.interest ?? null, userAgent: row.user_agent ?? null, createdAt: new Date().toISOString() }));
        return await confirmCode(env, b, ipHash, notify);
      }
      if (request.method === 'POST' && url.pathname === '/doi/welcome-check') {
        const b = await request.json().catch(() => null);
        return json({ allowed: Boolean(b) && await welcomeAllowed(env, b) });
      }
      if (request.method === 'POST' && url.pathname === '/unsubscribe') {
        const b = await request.json().catch(() => null);
        if (!b || typeof b.token !== 'string') return json({ ok: false, code: 'invalid' }, 400);
        const ipHash = typeof b.ip === 'string' && b.ip ? await sha256((env.IP_SALT ?? 'dl') + ':' + b.ip) : null;
        try {
          return await unsubscribeAction(env, b, ipHash);
        } catch (e) {
          // T418923: an unsubscribe that failed (HTTP 500) is counted for the scorecard gate, then reported as before.
          await recordUnsubscribeFailure(env, b);
          throw e;
        }
      }
      if (request.method === 'POST' && url.pathname === '/suppression/check') return await suppressionCheck(env, await request.json().catch(() => null));
      if (request.method === 'POST' && url.pathname === '/mail-event') return await mailEvent(env, request);
      if (request.method === 'POST' && url.pathname === '/stripe/webhook') {
        const r = await handleStripeWebhook(env, await request.text(), request.headers.get('stripe-signature') ?? '');
        return json(r.body, r.status);
      }
      if (url.pathname === '/lead-summary') return await leadSummary(request, url, env);
      if (request.method === 'GET' && url.pathname === '/leads') return await listLeads(url, env);
      if (request.method === 'POST' && url.pathname === '/auth/challenge') return await createChallenge(request, env);
      if (request.method === 'POST' && url.pathname === '/auth/challenge/consume') return await consumeChallenge(request, env);
      if (request.method === 'GET' && url.pathname === '/auth/passkeys') return await listPasskeys(env);
      if (request.method === 'POST' && url.pathname === '/auth/passkeys') return await addPasskey(request, env);
      if (request.method === 'POST' && url.pathname === '/auth/passkeys/counter') return await updatePasskeyCounter(request, env);
      if (url.pathname === '/scorecard' && (request.method === 'GET' || request.method === 'HEAD')) return await scorecard(request, env, url);
      if (request.method === 'POST' && url.pathname === '/sev1') return await recordSev1(request, env, url);
      if (request.method === 'POST' && url.pathname === '/mail-sent') return await mailSent(env, await request.json().catch(() => null));
      if (url.pathname.startsWith('/reader/')) {
        if (env.GREENPUT_READER_EMAIL_ENABLED !== 'true' || url.origin !== 'https://leads.internal')
          return Response.json({ ok: false }, { status: 404, headers: { 'cache-control': 'private, no-store' } });
        return await readerSubscriptions(request, env);
      }
      if (url.pathname.startsWith('/invitations/')) return await invitationCandidates(request, env, url);
      if (url.pathname.startsWith('/consent/')) { const rt = await handleRetentionRoute(request, env, url); if (rt) return rt; const pc = await handlePrecontactRoute(request, env, url); if (pc) return pc; const p = await handlePewcRoute(request, env, url); if (p) return p; const r = await handleConsentRoute(request, env, url); if (r) return r; }
      if (url.pathname.startsWith('/opt-out/')) { const r = await handleOptOutRoute(request, env, url); if (r) return r; }
      if (url.pathname.startsWith('/audit/')) { const r = await handleAuditRoute(request, env, url); if (r) return r; }
      if (url.pathname.startsWith('/compliance/')) { const cm = await handleComplianceRoute(request, env, url); if (cm) return cm; }
      const dsar = await handleDsarRoute(request, env, url); if (dsar) return dsar;
      const pref = await handlePreferencesRoute(request, env, url); if (pref) return pref;
      if (request.method === 'GET' && url.pathname === '/healthz') return json({ ok: true });
      return json({ error: 'not-found' }, 404);
    } catch (e) {
      console.error('leads error', e?.message);
      return json({ error: 'server' }, 500);
    }
  },

  /**
   * T35 (greenput F30): bounce and complaint events from Cloudflare Email Sending, delivered by an event
   * subscription on the notify.greenput.com sending domain to the dl-mail-events queue. Each event goes through
   * reportMailEvent, which posts it to this Worker's own /mail-event with MAIL_EVENTS_SECRET. Events that are not
   * bounces or complaints are acked and dropped. A failed report is retried; after max_retries it is dropped by the queue.
   */
  async queue(batch, env) {
    const self = {
      MAIL_EVENTS_SECRET: env.MAIL_EVENTS_SECRET,
      LEADS: { fetch: (url, init) => mailEvent(env, new Request(url, init)) },
    };
    for (const msg of batch.messages) {
      const sms = msg.body?.kind === 'hipower.request-sms.v1';
      if (batch.queue === 'dl-mail-events' && (sms || msg.body?.kind === 'hipower.request-receipt.v1')) {
        // An ambiguous provider response must not cause another delivery.
        try {
          if (!sms || (msg.attempts ?? 1) === 1) await processReceiptApproval(env, msg.body);
        } catch { console.error('request receipt outcome unavailable'); }
        msg.ack();
        continue;
      }
      const ev = fromProviderMailEvent(msg.body);
      if (!ev) {
        msg.ack();
        continue;
      }
      const r = await reportMailEvent(self, ev);
      if (r.ok) msg.ack();
      else {
        console.error('mail event not recorded', r.status ?? r.error);
        msg.retry();
      }
    }
  },
};
