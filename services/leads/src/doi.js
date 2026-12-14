// Double opt-in for plain email signups (T21, greenput F19). A tenant opts in with signup.doubleOptIn.enabled; the
// site Worker sends its config with each request (service binding, trusted). A pending row is stored but is not a lead:
// listLeads, stats, notification and routing only see 'confirmed'. dl-leads sends no email itself: it returns the signed
// token to the site Worker, whose mailer (libs/greenput) delivers it. A new, repeat, confirmed or suppressed address all
// get the same { ok: true } to the browser, so nobody can probe which emails are subscribed.
import { signDoi, signUnsub, verifyDoi } from './links.js';
import { iso, isSuppressed, json, ledger } from './ledger.js';

const RATE_WINDOW_MIN = 10;
const RATE_MAX = 5;
const int = (v, min, max, d) => (Number.isInteger(v) && v >= min && v <= max ? v : d);

export function doiConfig(raw) {
  return { ttlDays: int(raw?.ttlDays, 1, 30, 7), resendMinSeconds: int(raw?.resendMinSeconds, 30, 3600, 60), maxSends: int(raw?.maxSendsPerAddress, 1, 10, 5), unsubTtlDays: int(raw?.unsubscribeTtlDays, 30, 365, 90) };
}

const nonce = () => [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');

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
async function mint(env, row, n, cfg, now) {
  return { token: await signDoi(env, row.id, n, cfg.ttlDays, now), unsub: await signUnsub(env, row.id, cfg.unsubTtlDays, now), email: row.email };
}

async function issue(env, row, cfg, event, ctx, now, resetSends = false) {
  const n = nonce();
  await env.DB.prepare(
    "UPDATE leads SET status = 'pending', doi_nonce = ?, doi_sends = ?, doi_last_sent_at = ?, consent_version = COALESCE(?, consent_version) WHERE id = ?",
  ).bind(n, resetSends ? 1 : row.doi_sends + 1, iso(now), ctx.consentVersion ?? null, row.id).run();
  await ledger(env, row, event, n, ctx, now);
  return { ok: true, doi: await mint(env, row, n, cfg, now) };
}

/** An unsubscribed address starts the opt-in again (the caller has checked suppression). The send count resets only after a day, so the form cannot be used to mail-bomb it. */
export async function restart(env, row, cfg, ctx, now) {
  const stale = !row.doi_last_sent_at || Date.parse(row.doi_last_sent_at) + 86400000 <= now;
  if (stale || mayResend(row, cfg, now)) return issue(env, row, cfg, 'request', ctx, now, stale);
  return { ok: true };
}

/** The signup branch of POST /lead for a double opt-in tenant. Turnstile and the lead rate limit already passed. */
export async function requestDoi(env, b, ipHash, now = Date.now()) {
  if (!env.BOOKING_LINK_SECRET) return json({ error: 'server' }, 500); // fail closed: no link can be signed
  const cfg = doiConfig(b.doi);
  const ctx = { ipHash, ua: typeof b.ua === 'string' ? b.ua.slice(0, 300) : null, page: typeof b.page === 'string' ? b.page.slice(0, 300) : null, consentVersion: b.consentVersion || 'unknown' };
  if (await isSuppressed(env, b.email)) return json({ ok: true }); // globally suppressed: stored nowhere, mailed never, same answer
  if (await ipLimited(env, ipHash, now)) return json({ error: 'rate' }, 429);
  const n = nonce();
  const ins = await env.DB.prepare(
    "INSERT INTO leads (email, name, interest, source, host, consent_version, ip_hash, user_agent, consent_at, status, doi_nonce, doi_sends, doi_last_sent_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, 1, ?) ON CONFLICT (email, source) DO NOTHING",
  ).bind(b.email, b.name ?? null, b.interest ?? null, b.source, b.host ?? null, b.consentVersion || 'unknown', ipHash, b.ua ?? null, iso(now), n, iso(now)).run();
  const row = await env.DB.prepare('SELECT * FROM leads WHERE email = ? AND source = ?').bind(b.email, b.source).first();
  if (ins?.meta?.changes > 0) {
    await ledger(env, row, 'request', n, ctx, now);
    return json({ ok: true, doi: await mint(env, row, n, cfg, now) });
  }
  // Existing address. Confirmed and suppressed get nothing (suppression is never bypassed); an unsubscribed address
  // starts the opt-in again; a pending one gets a fresh link only inside the resend limits.
  if (row.status === 'unsubscribed') return json(await restart(env, row, cfg, ctx, now));
  if (row.status === 'pending' && mayResend(row, cfg, now)) return json(await issue(env, row, cfg, 'resend', ctx, now));
  return json({ ok: true });
}

/**
 * POST /doi { token, act?, resend?, doi, ip hash via ctx }. act=false describes, act=true confirms, resend=true issues a new link.
 * Replies { ok, state } or { ok: false, code: 'invalid' | 'expired' | 'used' | 'rate' }.
 */
export async function doiAction(env, b, ipHash, notify, now = Date.now()) {
  const v = await verifyDoi(env, b.token, now);
  if (!v) return json({ ok: false, code: 'invalid' }, 404);
  const row = await env.DB.prepare('SELECT * FROM leads WHERE id = ?').bind(v.leadId).first();
  if (!row) return json({ ok: false, code: 'invalid' }, 404);
  const cfg = doiConfig(b.doi);
  const ctx = { ipHash, ua: typeof b.ua === 'string' ? b.ua.slice(0, 300) : null, page: typeof b.page === 'string' ? b.page.slice(0, 300) : null };
  if (b.resend === true) {
    if (row.status !== 'pending' || (await isSuppressed(env, row.email))) return json({ ok: true }); // already confirmed or out of the flow: nothing to send, nothing to reveal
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
  const res = await env.DB.prepare(
    "UPDATE leads SET status = 'confirmed', confirmed_at = ?, doi_nonce = NULL WHERE id = ? AND status = 'pending' AND doi_nonce = ?",
  ).bind(iso(now), row.id, v.nonce).run();
  if (!(res?.meta?.changes > 0)) return json({ ok: false, code: 'used' }, 409);
  await ledger(env, row, 'confirm', v.nonce, ctx, now);
  notify?.(row);
  return json({ ok: true, state: 'confirmed' });
}
