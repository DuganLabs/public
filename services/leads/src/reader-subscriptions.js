// Binding-only reader preferences. The account Worker authenticates and authorizes
// the consumer. LEADS checks the supplied subject against the verified email.
// A displayed state never grants consent or authorizes delivery.
import { address } from '../../../libs/greenput/src/portal-session.js';
import { readBoundedText, TenantRequestError } from '../../../libs/greenput/src/tenant-request.js';
import { appendReaderWithdrawal, checkConsentState, subjectIdFor } from './consent-ledger.js';
import { hashEmail, iso, lastSubmitId, sha256 } from './ledger.js';
import { stopSignup, isSuppressed } from './suppression.js';
import { latencyFor } from './counters.js';
import { checkInternalDnc } from './opt-out.js';

const publications = ['boxsized', 'visitnorthwood', 'warrendugan', 'warrenmd'];
const reply = (body, status = 200) => Response.json(body, {
  status, headers: { 'cache-control': 'private, no-store, no-transform', 'referrer-policy': 'no-referrer' },
});
const fail = status => reply({ ok: false }, status);

async function statusFor(env, row, subjectId, blocked) {
  if (row.status === 'unsubscribed') return 'unsubscribed';
  if (blocked || row.status === 'suppressed') return 'blocked';
  const state = await checkConsentState(env, {
    subjectId, channel: 'email', purpose: 'marketing', sellerId: row.source,
  });
  if (state.status !== 200) return 'unknown';
  // Primary DOI proof lives in consent_events. A separate marketing grant
  // cannot substitute for it, and a withdrawal in either store takes priority.
  if (state.body.allowed !== true && state.body.reason !== 'no_consent') return 'blocked';
  if (row.status === 'pending') return 'pending';
  return row.status === 'confirmed' && row.proven === 1 ? 'confirmed' : 'unknown';
}

const canStop = row => row.status === 'pending' || row.status === 'confirmed';
const latestEvent = '(SELECT MAX(id) FROM consent_events WHERE lead_id=l.id)';
const publicationRow = 'l.phone IS NULL AND l.service IS NULL AND l.zip IS NULL';
const revision = (subject, row) => sha256(JSON.stringify([
  subject, row.source, row.id, row.status, row.confirmed_at, row.doi_nonce,
  row.consent_version, row.consent_text_hash, row.last_event,
]));

async function withdraw(env, input, row, email, subjectId) {
  if (!row || !canStop(row) || await revision(subjectId, row) !== input.revision) return fail(409);
  const now = Date.now();
  // Bind the proof to the exact signup read by the account. A replacement,
  // fresh confirmation or competing withdrawal makes the required source
  // NULL. The batch rolls back rather than changing a newer signup.
  const event = env.DB.prepare(`INSERT INTO consent_events
    (lead_id,event,source,consent_version,created_at,email_hash,domain,text_hash,ref_event_id)
    VALUES (?,'unsubscribe',(
      SELECT l.source FROM leads l WHERE l.id=? AND l.email=? AND l.source=? AND ${publicationRow}
        AND l.status=? AND l.confirmed_at IS ? AND l.doi_nonce IS ?
        AND l.consent_version=? AND l.consent_text_hash IS ? AND ${latestEvent} IS ?
    ),?,?,?,?,?,?)`).bind(row.id, row.id, email, row.source, row.status, row.confirmed_at, row.doi_nonce,
    row.consent_version, row.consent_text_hash, row.last_event, row.consent_version, iso(now),
    await hashEmail(env, email), row.host, row.consent_text_hash, await lastSubmitId(env, row.id, row.doi_nonce));
  try {
    const result = await appendReaderWithdrawal(env, subjectId, row.source, [event, stopSignup(env.DB, row.id)], now);
    if (result.status !== 201) return fail(503);
  } catch {
    const current = await env.DB.prepare(`SELECT l.status,l.doi_nonce,l.confirmed_at,${latestEvent} AS last_event
      FROM leads l WHERE l.id=? AND l.source=? AND l.email=? AND ${publicationRow}`)
      .bind(row.id, row.source, email).first();
    return fail(!current || ['status','doi_nonce','confirmed_at','last_event'].some(k => row[k] !== current[k]) ? 409 : 503);
  }
  await latencyFor(env, row, 'unsubscribe', Date.now() - now, now);
  return reply({ ok: true, siteId: row.source, status: 'unsubscribed' });
}

export async function readerSubscriptions(request, env) {
  const manage = request.url === 'https://leads.internal/reader/email';
  const stop = request.url === 'https://leads.internal/reader/withdraw';
  if (request.method !== 'POST' || (!manage && !stop && request.url !== 'https://leads.internal/reader/subscriptions')) return fail(404);
  if (request.headers.get('content-type')?.split(';')[0].trim() !== 'application/json') return fail(415);
  try {
    const input = JSON.parse(await readBoundedText(request, 2048));
    const email = address(input?.email);
    if (!email || typeof input.subjectId !== 'string' || Object.keys(input).length !== (stop ? 4 : 2)) return fail(400);
    if (stop && (!publications.includes(input.siteId) || typeof input.revision !== 'string'
        || !/^[a-f0-9]{64}$/.test(input.revision))) return fail(400);
    const subjectId = await subjectIdFor(env, email);
    if (subjectId !== input.subjectId) return fail(403);
    const { results } = await env.DB.prepare(`
      SELECT l.id,l.source,l.status,l.confirmed_at,l.doi_nonce,l.consent_text_hash,l.consent_version,l.host,
        ${latestEvent} AS last_event, EXISTS (
        SELECT 1 FROM consent_events c
        JOIN consent_events s ON s.id=c.ref_event_id
        JOIN consent_texts t ON t.text_hash=s.text_hash AND t.version=s.consent_version
        WHERE c.lead_id=l.id AND c.source=l.source AND c.event='confirm'
          AND c.method IN ('code','link') AND c.created_at=l.confirmed_at
          AND c.email_hash=? AND s.email_hash=c.email_hash
          AND s.lead_id=l.id AND s.source=l.source AND s.event='submit'
          AND s.checkbox=1 AND s.turnstile='pass' AND s.id<c.id
          AND s.text_hash=l.consent_text_hash AND s.consent_version=l.consent_version
      ) AS proven
      FROM leads l WHERE l.email=? AND l.source IN (?,?,?,?)
        AND ${publicationRow}
        AND l.status<>'spam' ORDER BY l.source`)
      .bind(await hashEmail(env, email), email, ...publications).all();
    if (stop) return await withdraw(env, input, results.find(row => row.source === input.siteId), email, subjectId);
    if (!results.length) return reply({ ok: true, subscriptions: [] });
    // No global result, including a suppression flag, is exposed in isolation.
    const dnc = await checkInternalDnc(env, { channel: 'email', email, subjectId });
    if (dnc.status !== 200 || typeof dnc.body.blocked !== 'boolean') return fail(503);
    const subscriptions = [];
    for (const row of results) {
      const status = await statusFor(env, row, subjectId, dnc.body.blocked || await isSuppressed(env, email));
      const item = { siteId: row.source, status };
      if (manage && canStop(row)) item.revision = await revision(subjectId, row);
      subscriptions.push(item);
    }
    return reply({ ok: true, subscriptions });
  } catch (error) {
    if (error instanceof TenantRequestError) return fail(error.status);
    return fail(error instanceof SyntaxError ? 400 : 503);
  }
}
