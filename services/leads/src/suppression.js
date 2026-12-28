// Suppression and one-click unsubscribe (T23, greenput F21).
// - Global suppression list keyed by a salted hash of the address: hard bounces, complaints and repeated soft bounces
//   (SOFT_BOUNCE_LIMIT) end all mail to that address on every site. Checked before every token is minted and again by
//   the site Worker right before a send.
// - Unsubscribe is per site (the lead row) and reversible only through the full double opt-in again.
// - POST /mail-event stays inert (404) until a MAIL_EVENTS_SECRET exists. The dl-mail-events queue consumer
//   (index.js queue) feeds it Cloudflare Email Sending bounce and complaint events through reportMailEvent (T35).
import { verifyUnsub } from './links.js';
import { doiConfig, ipLimited, restart } from './doi.js';
import { hashEmail, isSuppressed, iso, json, lastSubmitId, ledger, sha256 } from './ledger.js';
import { countMailEvent, latencyFor } from './counters.js';
import { recordF21Event } from './consent-ledger.js';
export { hashEmail, isSuppressed };

export const SOFT_BOUNCE_LIMIT = 3;
const REASONS = ['hard_bounce', 'complaint', 'soft_bounce_limit'];

/** Add an address to the global list and stop every lead row for it. Returns how many lead rows changed. */
export async function suppress(env, email, reason, source, now = Date.now()) {
  if (!REASONS.includes(reason)) throw new Error('suppress: unknown reason');
  const h = await hashEmail(env, email);
  await env.DB.prepare('INSERT OR IGNORE INTO suppressions (email_hash, reason, source, created_at) VALUES (?, ?, ?, ?)').bind(h, reason, source ?? null, iso(now)).run();
  const { results } = await env.DB.prepare("SELECT * FROM leads WHERE lower(email) = ? AND status != 'suppressed'").bind(String(email).trim().toLowerCase()).all();
  for (const row of results ?? []) {
    await env.DB.prepare("UPDATE leads SET status = 'suppressed', doi_nonce = NULL, doi_code_hash = NULL, doi_code_expires_at = NULL WHERE id = ?").bind(row.id).run();
    await ledger(env, row, 'suppress', null, { refEventId: await lastSubmitId(env, row.id) }, now);
  }
  await recordF21Event(env, { email, eventType: 'suppression', sellerId: '', reason, source: source ?? null }, now);
  return (results ?? []).length;
}

export const suppressionCheck = async (env, b) => json({ suppressed: typeof b?.email === 'string' ? await isSuppressed(env, b.email) : true });

/** Counts for the owner view: total and by reason. Hashes never leave the table. */
export async function suppressionCounts(env) {
  const { results } = await env.DB.prepare('SELECT reason, COUNT(*) AS n FROM suppressions GROUP BY reason').all();
  const by = Object.fromEntries((results ?? []).map((r) => [r.reason, r.n]));
  return { total: Object.values(by).reduce((a, n) => a + n, 0), ...by };
}

/** A normalized event { type: hard_bounce | soft_bounce | complaint, email, at } from libs/greenput normalizeMailEvent. */
export async function mailEvent(env, request, now = Date.now()) {
  if (!env.MAIL_EVENTS_SECRET) return json({ error: 'not-enabled' }, 404); // inert until the T22 sender exists
  const want = await sha256('mail-event:' + env.MAIL_EVENTS_SECRET);
  const got = await sha256('mail-event:' + (request.headers.get('authorization') ?? '').replace(/^Bearer /, ''));
  if (want !== got) return json({ error: 'unauthorized' }, 401);
  const b = await request.json().catch(() => null);
  if (!b || typeof b.email !== 'string' || !['hard_bounce', 'soft_bounce', 'complaint'].includes(b.type)) return json({ error: 'invalid-event' }, 400);
  await countMailEvent(env, b.email, b.type, now); // T32: per-domain bounce / complaint counters
  if (b.type !== 'soft_bounce') {
    await recordF21Event(env, { email: b.email, eventType: b.type === 'complaint' ? 'complaint' : 'bounce', sellerId: '', reason: b.type, source: b.source ?? null }, now);
    return json({ ok: true, suppressed: true, changed: await suppress(env, b.email, b.type, b.source, now) });
  }
  await recordF21Event(env, { email: b.email, eventType: 'bounce', sellerId: '', reason: 'soft_bounce', source: b.source ?? null }, now);
  const h = await hashEmail(env, b.email);
  // One statement increments and returns the count, so two concurrent bounces cannot both read a stale value.
  const { n } = await env.DB.prepare('INSERT INTO soft_bounces (email_hash, n, last_at) VALUES (?, 1, ?) ON CONFLICT (email_hash) DO UPDATE SET n = n + 1, last_at = excluded.last_at RETURNING n').bind(h, iso(now)).first();
  if (n < SOFT_BOUNCE_LIMIT) return json({ ok: true, suppressed: false, softBounces: n });
  return json({ ok: true, suppressed: true, changed: await suppress(env, b.email, 'soft_bounce_limit', b.source, now) });
}

// Shared by the signed link and the verified account withdrawal transaction.
export function stopSignup(db, id) {
  return db.prepare("UPDATE leads SET status = 'unsubscribed', doi_nonce = NULL, doi_code_hash = NULL, doi_code_expires_at = NULL WHERE id = ? AND status IN ('confirmed', 'pending')").bind(id);
}

/**
 * POST /unsubscribe { source, token, act?, resubscribe?, doi, ip hash via ctx }. The token names one lead and is not single-use,
 * so repeats are harmless and the link keeps working for unsubscribeTtlDays (>= 30) after each send.
 * act=false describes, act=true unsubscribes at once, resubscribe=true starts the double opt-in again (never silently).
 */
export async function unsubscribeAction(env, b, ipHash, now = Date.now()) {
  const t0 = Date.now(); // T32: unsubscribe latency, from request to the stored unsubscribe
  const v = await verifyUnsub(env, b.token, now);
  if (!v) return json({ ok: false, code: 'invalid' }, 404);
  const row = await env.DB.prepare('SELECT * FROM leads WHERE id = ?').bind(v.leadId).first();
  if (!row || row.source !== b.source) return json({ ok: false, code: 'invalid' }, 404);
  const ctx = { ipHash, ip: typeof b.ip === 'string' && b.ip ? b.ip.slice(0, 64) : null, ua: typeof b.ua === 'string' ? b.ua.slice(0, 300) : null, page: typeof b.page === 'string' ? b.page.slice(0, 300) : null };
  if (b.resubscribe === true) {
    if (row.status !== 'unsubscribed' || (await isSuppressed(env, row.email))) return json({ ok: true }); // same answer, nothing sent
    if (await ipLimited(env, ipHash, now)) return json({ ok: false, code: 'rate' }, 429);
    return json(await restart(env, row, doiConfig(b.doi), ctx, now));
  }
  const live = row.status === 'confirmed' || row.status === 'pending';
  if (b.act !== true) return json({ ok: true, state: live ? 'ready' : 'unsubscribed', site: row.source });
  if (live) {
    const changed = await stopSignup(env.DB, row.id).run();
    if (!changed.meta?.changes) return json({ ok: true, state: 'unsubscribed', site: row.source });
    await ledger(env, row, 'unsubscribe', null, { ...ctx, refEventId: await lastSubmitId(env, row.id) }, now);
    await recordF21Event(env, { email: row.email, eventType: 'unsubscribe', sellerId: row.source ?? '', reason: 'one_click_unsubscribe', ipHash, ip: ctx.ip, ua: ctx.ua, pageUrl: ctx.page, source: row.source ?? null }, now);
    await latencyFor(env, row, 'unsubscribe', Date.now() - t0, now);
  }
  return json({ ok: true, state: 'unsubscribed', site: row.source });
}
