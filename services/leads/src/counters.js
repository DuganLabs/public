// T32 (greenput F29): dogfood counters and the read-only GET /scorecard aggregate for the private.duganlabs.com
// scorecard (duganlabs T27). Rows are per domain and carry counters and latencies only, in the shape
// libs/greenput/src/scorecard.js buildScorecard accepts unchanged: no address, name, hash or free text.
// Every counter write is best effort: a counter failure is logged and never changes the flow's own answer.
import { iso, json } from './ledger.js';
import { verifyUnsub } from './links.js';

const KINDS = ['sent', 'flow_error', 'hard_bounce', 'soft_bounce', 'complaint', 'intake', 'unsubscribe'];
const SOURCE = /^[a-z0-9][a-z0-9-]{1,40}$/;
const DOMAIN = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/;
const LATENCY_KEEP = 1000; // newest latencies per domain and kind kept in the answer (p95 needs a sample, not history)

/** Apex domain for a host: lower case, port and leading www. / private. removed. '' when it is not a hostname. */
export function apexOf(host) {
  if (typeof host !== 'string') return '';
  const h = host.trim().toLowerCase().replace(/:\d+$/, '').replace(/^(?:www\.|private\.)/, '');
  return DOMAIN.test(h) ? h : '';
}

/** The domain a lead row belongs to: its host's apex, else its source tag. */
export const domainOf = (row) => apexOf(row?.host) || (typeof row?.source === 'string' && SOURCE.test(row.source) ? row.source : '');

/** The domain a site Worker reports (POST /mail-sent): a validated domain, else a validated source tag, else ''. */
function reportedDomain(b) {
  const d = apexOf(b?.domain);
  if (d) return d;
  return typeof b?.source === 'string' && SOURCE.test(b.source) ? b.source : '';
}

async function insert(env, domain, kind, ms, now) {
  if (!domain || !KINDS.includes(kind)) return;
  await env.DB.prepare('INSERT INTO mail_counters (domain, kind, ms, created_at) VALUES (?, ?, ?, ?)').bind(domain, kind, ms ?? null, iso(now)).run();
}

async function quietly(what, fn) {
  try { await fn(); } catch (e) { console.error('counter not recorded', what, e?.message); }
}

/** Record one event for a lead row's domain. Never throws. */
export const countFor = (env, row, kind, ms = null, now = Date.now()) => quietly(kind, () => insert(env, domainOf(row), kind, ms, now));

/** Record a latency (ms) for a lead row's domain. Negative or non-finite values are dropped. */
export const latencyFor = (env, row, kind, ms, now = Date.now()) =>
  Number.isFinite(ms) && ms >= 0 ? countFor(env, row, kind, Math.round(ms), now) : Promise.resolve();

/**
 * A bounce or complaint recorded by /mail-event (T23 intake, fed by the T35 queue consumer). The event names only the
 * address, so it is attributed to every domain that holds a lead row for it. Never throws.
 */
export const countMailEvent = (env, email, type, now = Date.now()) => quietly(type, async () => {
  const { results } = await env.DB.prepare('SELECT DISTINCT source, host FROM leads WHERE lower(email) = ?').bind(String(email).trim().toLowerCase()).all();
  for (const d of new Set((results ?? []).map(domainOf).filter(Boolean))) await insert(env, d, type, null, now);
});

/**
 * POST /mail-sent { result: 'sent' | 'failed', domain?, source? } from the site Worker after a confirmation email
 * attempt through the suppression guard (service binding only). 'sent' counts a send, 'failed' a flow error.
 */
export async function mailSent(env, b, now = Date.now()) {
  const domain = reportedDomain(b);
  if (!domain || !['sent', 'failed'].includes(b?.result)) return json({ error: 'invalid' }, 400);
  await insert(env, domain, b.result === 'sent' ? 'sent' : 'flow_error', null, now);
  return json({ ok: true });
}

const STATUS = { pending: 'pending', confirmed: 'confirmed', unsubscribed: 'unsubscribed', suppressed: 'suppressed' };
const FIELD = { sent: 'sent', flow_error: 'flowErrors', hard_bounce: 'hardBounces', soft_bounce: 'softBounces', complaint: 'complaints' };

// T418923: response headers that carry the flow-wide gate inputs next to the row array (the array shape stays, so older
// consumers keep working). Present only when migration 0013 (dogfood_events) is applied.
export const SEV1_HEADER = 'x-dl-sev1-incidents';
export const UNSUB_FAILURES_HEADER = 'x-dl-unsubscribe-failures';

/** Run a query that needs a newer table; null when the table is missing (unmigrated DB) instead of failing the route. */
async function optional(fn) {
  try { return await fn(); } catch (e) { if (/no such table/i.test(String(e?.message))) return null; throw e; }
}

/**
 * Record one failed unsubscribe (POST /unsubscribe threw, so the caller got HTTP 500) for the lead's domain.
 * Best effort: never throws, never stores the token, address or error text.
 */
export const recordUnsubscribeFailure = (env, b, now = Date.now()) => quietly('unsubscribe_failure', async () => {
  let domain = '';
  try {
    const v = await verifyUnsub(env, b?.token, now);
    const row = v ? await env.DB.prepare('SELECT source, host FROM leads WHERE id = ?').bind(v.leadId).first() : null;
    domain = row ? domainOf(row) : '';
  } catch { domain = ''; }
  await env.DB.prepare("INSERT INTO dogfood_events (domain, kind, created_at) VALUES (?, 'unsubscribe_failure', ?)").bind(domain, iso(now)).run();
});

/**
 * POST /sev1 { domain? }: record one Sev-1 incident (runbook: mail sent to suppressed or unsubscribed addresses, sending
 * that cannot be stopped, consent not honored, or personal data exposed). Service binding only; stores no free text.
 */
export async function recordSev1(request, env, url, now = Date.now()) {
  if (url.hostname !== 'leads.internal') return json({ error: 'not-found' }, 404);
  const b = await request.json().catch(() => ({}));
  if (b === null || typeof b !== 'object' || Array.isArray(b)) return json({ error: 'invalid' }, 400);
  const domain = b.domain === undefined || b.domain === null ? '' : reportedDomain(b);
  if (b.domain !== undefined && b.domain !== null && !domain) return json({ error: 'invalid' }, 400);
  await env.DB.prepare("INSERT INTO dogfood_events (domain, kind, created_at) VALUES (?, 'sev1', ?)").bind(domain, iso(now)).run();
  return json({ ok: true });
}

/**
 * GET /scorecard: one row per domain, sorted by domain. Only through the LEADS service binding: every site Worker calls
 * dl-leads as https://leads.internal/..., and dl-leads has no public route. Any other host gets 404 and no data.
 * GET / HEAD only; nothing is written.
 */
export async function scorecard(request, env, url) {
  if (url.hostname !== 'leads.internal') return json({ error: 'not-found' }, 404);
  if (request.method !== 'GET' && request.method !== 'HEAD') return json({ error: 'method' }, 405);
  const rows = new Map();
  const row = (d) => {
    if (!rows.has(d)) rows.set(d, { domain: d, sent: 0, pending: 0, confirmed: 0, unsubscribed: 0, suppressed: 0, hardBounces: 0, softBounces: 0, complaints: 0, flowErrors: 0, intakeMs: [], unsubscribeMs: [] });
    return rows.get(d);
  };
  const leads = await env.DB.prepare('SELECT source, host, status, COUNT(*) AS n FROM leads GROUP BY source, host, status').all();
  for (const l of leads.results ?? []) {
    const d = domainOf(l);
    if (d && STATUS[l.status]) row(d)[STATUS[l.status]] += l.n;
  }
  const events = await optional(() => env.DB.prepare("SELECT domain, kind, COUNT(*) AS n FROM mail_counters WHERE kind NOT IN ('intake', 'unsubscribe') GROUP BY domain, kind").all());
  for (const e of events?.results ?? []) if (FIELD[e.kind]) row(e.domain)[FIELD[e.kind]] += e.n;
  const lat = await optional(() => env.DB.prepare(
    "SELECT domain, kind, ms FROM (SELECT id, domain, kind, ms, ROW_NUMBER() OVER (PARTITION BY domain, kind ORDER BY id DESC) AS rn FROM mail_counters WHERE kind IN ('intake', 'unsubscribe')) WHERE rn <= ? ORDER BY id",
  ).bind(LATENCY_KEEP).all());
  for (const l of lat?.results ?? []) if (Number.isInteger(l.ms) && l.ms >= 0) row(l.domain)[l.kind === 'intake' ? 'intakeMs' : 'unsubscribeMs'].push(l.ms);
  // T418923: first send date per domain, from the earliest 'sent' counter row.
  const first = await optional(() => env.DB.prepare("SELECT domain, MIN(created_at) AS at FROM mail_counters WHERE kind = 'sent' GROUP BY domain").all());
  if (first) {
    for (const f of first.results ?? []) if (typeof f.at === 'string' && !Number.isNaN(Date.parse(f.at))) row(f.domain).firstSendAt = f.at;
  }
  // T418923: unsubscribe failures per domain and Sev-1 incidents (flow-wide), from dogfood_events (0013).
  const headers = { 'content-type': 'application/json', 'cache-control': 'private, no-store' };
  const ev = await optional(() => env.DB.prepare('SELECT domain, kind, COUNT(*) AS n FROM dogfood_events GROUP BY domain, kind').all());
  if (ev) {
    let failures = 0, sev1 = 0;
    for (const e of ev.results ?? []) {
      if (e.kind === 'sev1') { sev1 += e.n; continue; }
      if (e.kind !== 'unsubscribe_failure') continue;
      failures += e.n;
      // Attributed failures also show on their domain's row; unattributed ones are only in the header total.
      if (typeof e.domain === 'string' && (DOMAIN.test(e.domain) || SOURCE.test(e.domain))) row(e.domain).unsubscribeFailures = (row(e.domain).unsubscribeFailures ?? 0) + e.n;
    }
    headers[SEV1_HEADER] = String(sev1);
    headers[UNSUB_FAILURES_HEADER] = String(failures);
  }
  if (ev) for (const r of rows.values()) r.unsubscribeFailures ??= 0;
  if (first) for (const r of rows.values()) if (r.firstSendAt === undefined) r.firstSendAt = null;
  const body = [...rows.values()].sort((a, b) => (a.domain < b.domain ? -1 : a.domain > b.domain ? 1 : 0));
  return new Response(request.method === 'HEAD' ? null : JSON.stringify(body), { status: 200, headers });
}
