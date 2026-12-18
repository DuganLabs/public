// T32 (greenput F29): dogfood counters and the read-only GET /scorecard aggregate for the private.duganlabs.com
// scorecard (duganlabs T27). Rows are per domain and carry counters and latencies only, in the shape
// libs/greenput/src/scorecard.js buildScorecard accepts unchanged: no address, name, hash or free text.
// Every counter write is best effort: a counter failure is logged and never changes the flow's own answer.
import { iso, json } from './ledger.js';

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
  const events = await env.DB.prepare("SELECT domain, kind, COUNT(*) AS n FROM mail_counters WHERE kind NOT IN ('intake', 'unsubscribe') GROUP BY domain, kind").all();
  for (const e of events.results ?? []) if (FIELD[e.kind]) row(e.domain)[FIELD[e.kind]] += e.n;
  const lat = await env.DB.prepare(
    "SELECT domain, kind, ms FROM (SELECT id, domain, kind, ms, ROW_NUMBER() OVER (PARTITION BY domain, kind ORDER BY id DESC) AS rn FROM mail_counters WHERE kind IN ('intake', 'unsubscribe')) WHERE rn <= ? ORDER BY id",
  ).bind(LATENCY_KEEP).all();
  for (const l of lat.results ?? []) if (Number.isInteger(l.ms) && l.ms >= 0) row(l.domain)[l.kind === 'intake' ? 'intakeMs' : 'unsubscribeMs'].push(l.ms);
  const body = [...rows.values()].sort((a, b) => (a.domain < b.domain ? -1 : a.domain > b.domain ? 1 : 0));
  return new Response(request.method === 'HEAD' ? null : JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json', 'cache-control': 'private, no-store' } });
}
