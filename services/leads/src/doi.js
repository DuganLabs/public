// Double opt-in for plain email signups (T21, greenput F19). A tenant opts in with signup.doubleOptIn.enabled; the
// site Worker sends its config with each request (service binding, trusted). A pending row is stored but is not a lead:
// listLeads, stats, notification and routing only see 'confirmed'. dl-leads sends no email itself: it returns the signed
// token to the site Worker, whose mailer (libs/greenput) delivers it. A new, repeat, confirmed or suppressed address all
// get the same { ok: true } to the browser, so nobody can probe which emails are subscribed.
import { signDoi, signUnsub, verifyDoi, verifyUnsub } from './links.js';
import { hashEmail, iso, isSuppressed, json, lastSubmitId, ledger, sha256 } from './ledger.js';

const RATE_WINDOW_MIN = 10;
const RATE_MAX = 5;
// 6-digit verification code (Warren, Dec 14): short expiry, 5 guesses per code, 10 wrong codes per IP per 10 minutes,
// stored only as a keyed SHA-256. It is mailed together with the signed link, which stays as the fallback.
export const CODE_TTL_MIN = 15;
export const CODE_MAX_ATTEMPTS = 5;
const CODE_IP_MAX = 10;
const int = (v, min, max, d) => (Number.isInteger(v) && v >= min && v <= max ? v : d);

export function doiConfig(raw) {
  return { ttlDays: int(raw?.ttlDays, 1, 30, 7), resendMinSeconds: int(raw?.resendMinSeconds, 30, 3600, 60), maxSends: int(raw?.maxSendsPerAddress, 1, 10, 5), unsubTtlDays: int(raw?.unsubscribeTtlDays, 30, 365, 90) };
}

const nonce = () => [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');

/** Uniform 6-digit code (rejection sampling, no modulo bias). */
export function newCode() {
  const buf = new Uint32Array(1);
  for (;;) {
    crypto.getRandomValues(buf);
    if (buf[0] < 4294000000) return String(buf[0] % 1000000).padStart(6, '0');
  }
}
/** Keyed hash of a code, bound to the issuance nonce, so a leaked table row cannot be brute-forced offline. */
export const codeHash = (env, n, code) => sha256('doi-code:' + env.BOOKING_LINK_SECRET + ':' + n + ':' + code);
const codeExpiry = (now) => iso(now + CODE_TTL_MIN * 60000);
const ctxOf = (b, ipHash) => ({ ipHash, ip: typeof b.ip === 'string' && b.ip ? b.ip.slice(0, 64) : null, ua: typeof b.ua === 'string' ? b.ua.slice(0, 300) : null, page: typeof b.page === 'string' ? b.page.slice(0, 300) : null });

/** Per-IP throttle over the ledger (requests and resends), on top of the per-address resend limits. */
export async function ipLimited(env, ipHash, now) {
  if (!ipHash) return false;
  const { n } = await env.DB.prepare(
    "SELECT COUNT(*) AS n FROM consent_events WHERE ip_hash = ? AND event IN ('request', 'resend') AND created_at > ?",
  ).bind(ipHash, iso(now - RATE_WINDOW_MIN * 60000)).first();
  return n >= RATE_MAX;
}

const mayResend = (row, cfg, now) => row.doi_sends < cfg.maxSends && (!row.doi_last_sent_at || Date.parse(row.doi_last_sent_at) + cfg.resendMinSeconds * 1000 <= now);

/** The mail payload for the site Worker: confirmation token, one-click unsubscribe token, address. */
async function mint(env, row, n, code, cfg, now) {
  return { token: await signDoi(env, row.id, n, cfg.ttlDays, now), unsub: await signUnsub(env, row.id, cfg.unsubTtlDays, now), email: row.email, code, codeTtlMinutes: CODE_TTL_MIN };
}

async function issue(env, row, cfg, event, ctx, now, resetSends = false) {
  const n = nonce();
  const code = newCode();
  const refEventId = ctx.refEventId ?? await lastSubmitId(env, row.id, row.doi_nonce);
  // A concurrent verification, resend, withdrawal or suppression wins over this stale read.
  const changed = await env.DB.prepare(`
    UPDATE leads SET status = 'pending', doi_nonce = ?, doi_sends = ?, doi_last_sent_at = ?,
      consent_version = COALESCE(?, consent_version), consent_text_hash = COALESCE(?, consent_text_hash),
      doi_code_hash = ?, doi_code_expires_at = ?, doi_code_attempts = 0
    WHERE id = ? AND status = ? AND doi_nonce IS ?
      AND NOT EXISTS (SELECT 1 FROM suppressions WHERE email_hash = ?)
  `).bind(n, resetSends ? 1 : row.doi_sends + 1, iso(now), ctx.consentVersion ?? null, ctx.textHash ?? null,
    await codeHash(env, n, code), codeExpiry(now), row.id, row.status, row.doi_nonce, await hashEmail(env, row.email)).run();
  if (!changed.meta?.changes) return { ok: true };
  await ledger(env, row, event, n, { ...ctx, refEventId }, now);
  return { ok: true, doi: await mint(env, row, n, code, cfg, now) };
}

/** An unsubscribed address starts the opt-in again (the caller has checked suppression). The send count resets only after a day, so the form cannot be used to mail-bomb it. */
export async function restart(env, row, cfg, ctx, now) {
  const stale = !row.doi_last_sent_at || Date.parse(row.doi_last_sent_at) + 86400000 <= now;
  if (stale || mayResend(row, cfg, now)) return issue(env, row, cfg, 'request', ctx, now, stale);
  return { ok: true };
}

/** The signup branch of POST /lead for a double opt-in tenant. Turnstile and the lead rate limit already passed. */
export async function requestDoi(env, b, ipHash, textHash = null, now = Date.now(), onRow = null) {
  if (!env.BOOKING_LINK_SECRET) return json({ error: 'server' }, 500); // fail closed: no link can be signed
  const cfg = doiConfig(b.doi);
  const ctx = { ...ctxOf(b, ipHash), consentVersion: b.consentVersion || 'unknown', textHash };
  if (await isSuppressed(env, b.email)) return json({ ok: true }); // globally suppressed: stored nowhere, mailed never, same answer
  if (await ipLimited(env, ipHash, now)) return json({ error: 'rate' }, 429);
  const n = nonce();
  const code = newCode();
  const ins = await env.DB.prepare(`
    INSERT INTO leads (email, source, host, consent_version, ip_hash, user_agent, consent_at,
      status, doi_nonce, doi_sends, doi_last_sent_at, consent_text_hash, doi_code_hash,
      doi_code_expires_at, turnstile, turnstile_verified_at)
    SELECT ?, ?, ?, ?, ?, ?, ?, 'pending', ?, 1, ?, ?, ?, ?, 'pass', ?
    WHERE NOT EXISTS (SELECT 1 FROM suppressions WHERE email_hash = ?)
    ON CONFLICT (email, source) DO NOTHING
  `).bind(b.email, b.source, b.host ?? null, b.consentVersion, ipHash, b.ua ?? null, iso(now),
    n, iso(now), textHash, await codeHash(env, n, code), codeExpiry(now), iso(now), await hashEmail(env, b.email)).run();
  const row = await env.DB.prepare('SELECT * FROM leads WHERE email = ? AND source = ?').bind(b.email, b.source).first();
  if (!row) return json({ ok: true });
  ctx.refEventId = await onRow?.(row); // record the specific checkbox submit for this issuance
  if (ins?.meta?.changes > 0) {
    if (row.status !== 'pending' || row.doi_nonce !== n) return json({ ok: true });
    await ledger(env, row, 'request', n, ctx, now);
    return json({ ok: true, doi: await mint(env, row, n, code, cfg, now) });
  }
  // Existing address. Confirmed and suppressed get nothing (suppression is never bypassed); an unsubscribed address
  // starts the opt-in again; a pending one gets a fresh link only inside the resend limits.
  if (row.status === 'unsubscribed') return json(await restart(env, row, cfg, ctx, now));
  // T29 (F27): an earlier automated spam flag never blocks a genuine double opt-in signup: the opt-in starts again.
  if (row.status === 'spam') return json(await restart(env, row, cfg, ctx, now));
  if (row.status === 'pending' && mayResend(row, cfg, now)) return json(await issue(env, row, cfg, 'resend', ctx, now));
  return json({ ok: true });
}

/**
 * POST /doi { source, token, act?, resend?, doi, ip hash via ctx }. act=false describes, act=true confirms, resend=true issues a new link.
 * Replies { ok, state } or { ok: false, code: 'invalid' | 'expired' | 'used' | 'rate' }.
 */
export async function doiAction(env, b, ipHash, notify, now = Date.now()) {
  const v = await verifyDoi(env, b.token, now);
  if (!v) return json({ ok: false, code: 'invalid' }, 404);
  const row = await env.DB.prepare('SELECT * FROM leads WHERE id = ?').bind(v.leadId).first();
  if (!row || row.source !== b.source) return json({ ok: false, code: 'invalid' }, 404);
  const cfg = doiConfig(b.doi);
  const ctx = ctxOf(b, ipHash);
  if (b.resend === true) {
    if (row.status !== 'pending' || row.doi_nonce !== v.nonce || (await isSuppressed(env, row.email))) return json({ ok: true });
    if ((await ipLimited(env, ipHash, now)) || !mayResend(row, cfg, now)) return json({ ok: false, code: 'rate' }, 429);
    return json(await issue(env, row, cfg, 'resend', ctx, now));
  }
  if (row.status !== 'pending' || row.doi_nonce !== v.nonce) return json({ ok: false, code: 'used' }, 409);
  if (v.expired) {
    await ledger(env, row, 'expire', v.nonce, ctx, now);
    return json({ ok: false, code: 'expired' }, 410);
  }
  if (b.act !== true) return json({ ok: true, state: 'ready' });
  // Single use: only the update that still sees this nonce on a pending row wins.
  if (!(await confirmRow(env, row, v.nonce, now))) return json({ ok: false, code: 'used' }, 409);
  await ledger(env, row, 'confirm', v.nonce, { ...ctx, method: 'link', refEventId: await lastSubmitId(env, row.id, v.nonce) }, now);
  notify?.(row);
  return json(await confirmedWithWelcome(env, row, v.nonce, b, cfg, now));
}

// This internal handoff is issued only to the first confirmation winner. Replays
// and later opt-ins after withdrawal cannot trigger another welcome.
async function confirmedWithWelcome(env, row, nonce, request, cfg, now) {
  const result = { ok: true, state: 'confirmed' };
  if (request.welcome !== true || row.source !== 'greenput' || row.host !== 'greenput.com'
      || row.confirmed_at || !row.consent_text_hash || !row.consent_version) return result;
  try {
    const consent = await env.DB.prepare(`
      SELECT 1 AS allowed FROM consent_events issuance
      JOIN consent_events submit ON submit.id = issuance.ref_event_id AND submit.lead_id = issuance.lead_id
      WHERE issuance.lead_id = ? AND issuance.nonce = ? AND issuance.event IN ('request', 'resend')
        AND submit.source = 'greenput' AND submit.domain = 'greenput.com'
        AND submit.event = 'submit' AND submit.checkbox = 1 AND submit.turnstile = 'pass'
        AND submit.consent_version = ? AND submit.text_hash = ?
      LIMIT 1
    `).bind(row.id, nonce, row.consent_version, row.consent_text_hash).first();
    if (!consent?.allowed) return result;
    const unsub = await signUnsub(env, row.id, cfg.unsubTtlDays, now);
    return unsub ? { ...result, welcome: { email: row.email, unsub } } : result;
  } catch {
    return result;
  }
}

/** Recheck withdrawal and suppression before the site Worker calls the mailer. */
export async function welcomeAllowed(env, { email, token }) {
  if (typeof email !== 'string') return false;
  const grant = await verifyUnsub(env, token);
  if (!grant) return false;
  const row = await env.DB.prepare(`
    SELECT 1 AS allowed FROM leads
    WHERE id = ? AND email = ? AND source = 'greenput' AND host = 'greenput.com'
      AND status = 'confirmed' AND NOT EXISTS (SELECT 1 FROM suppressions WHERE email_hash = ?)
  `).bind(grant.leadId, email, await hashEmail(env, email)).first();
  return row?.allowed === 1;
}

/** Single use: only the update that still sees this nonce on a pending row wins. The live code dies with the link. */
async function confirmRow(env, row, n, now) {
  const res = await env.DB.prepare(
    "UPDATE leads SET status = 'confirmed', confirmed_at = ?, doi_nonce = NULL, doi_code_hash = NULL, doi_code_expires_at = NULL WHERE id = ? AND status = 'pending' AND doi_nonce = ? AND NOT EXISTS (SELECT 1 FROM suppressions WHERE email_hash = ?)",
  ).bind(iso(now), row.id, n, await hashEmail(env, row.email)).run();
  return res?.meta?.changes > 0;
}

/**
 * POST /doi/code { email, source, code, ip, ua, page }: confirm a pending signup with the mailed 6-digit code.
 * Replies { ok: true, state: 'confirmed' } or { ok: false, code: 'invalid' | 'expired' | 'rate' }. An unknown address,
 * a confirmed one and a wrong code all answer 'invalid', so the form cannot be used to probe who signed up.
 */
export async function confirmCode(env, b, ipHash, notify, now = Date.now()) {
  if (!env.BOOKING_LINK_SECRET) return json({ ok: false, code: 'invalid' }, 404);
  const ctx = ctxOf(b, ipHash);
  if (ipHash) {
    const { n } = await env.DB.prepare("SELECT COUNT(*) AS n FROM consent_events WHERE ip_hash = ? AND event = 'code_fail' AND created_at > ?").bind(ipHash, iso(now - RATE_WINDOW_MIN * 60000)).first();
    if (n >= CODE_IP_MAX) return json({ ok: false, code: 'rate' }, 429);
  }
  const email = typeof b.email === 'string' ? b.email.trim().toLowerCase() : '';
  const code = typeof b.code === 'string' ? b.code.replace(/\s+/g, '') : '';
  if (!email || !/^\d{6}$/.test(code) || typeof b.source !== 'string') return json({ ok: false, code: 'invalid' }, 400);
  const row = await env.DB.prepare('SELECT * FROM leads WHERE email = ? AND source = ?').bind(email, b.source).first();
  // Every failed try is a 'code_fail' row (the per-IP limit counts them); an unknown address is logged without any address.
  const fail = async (code, status) => {
    await ledger(env, row ?? { id: null, source: b.source.slice(0, 41) }, 'code_fail', null, ctx, now);
    return json({ ok: false, code }, status);
  };
  if (!row || row.status !== 'pending' || !row.doi_nonce || !row.doi_code_hash) return fail('invalid', 400);
  if (!(Date.parse(row.doi_code_expires_at) > now)) return fail('expired', 410);
  // Reserve the attempt atomically before comparing, so parallel guesses cannot exceed the cap.
  const slot = await env.DB.prepare('UPDATE leads SET doi_code_attempts = doi_code_attempts + 1 WHERE id = ? AND doi_nonce = ? AND doi_code_attempts < ?').bind(row.id, row.doi_nonce, CODE_MAX_ATTEMPTS).run();
  if (!(slot?.meta?.changes > 0)) return fail('expired', 410);
  if ((await codeHash(env, row.doi_nonce, code)) !== row.doi_code_hash) return fail('invalid', 400);
  if (!(await confirmRow(env, row, row.doi_nonce, now))) return json({ ok: false, code: 'invalid' }, 400);
  await ledger(env, row, 'confirm', row.doi_nonce, { ...ctx, method: 'code', refEventId: await lastSubmitId(env, row.id, row.doi_nonce) }, now);
  notify?.(row);
  return json(await confirmedWithWelcome(env, row, row.doi_nonce, b, doiConfig(b.doi), now));
}
