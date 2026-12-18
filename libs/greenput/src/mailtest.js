// T22 (greenput F20): the gated one-off test send through the production mailer. Admin-only, off by default.
// POST /_mail/test on the greenput.com Worker sends ONE templated message to an allowlisted synthetic address, so DKIM, SPF and
// DMARC can be proven on a real delivery without turning double opt-in on for any tenant. It is inert (404, like an unknown path)
// unless BOTH Doppler-fed values exist: MAIL_TEST_TOKEN (32+ characters, the bearer token) and MAIL_TEST_ALLOW (comma-separated
// exact addresses). Set them only for the test and remove them afterwards. Nothing here reads or logs a token, a full address,
// a subject or a body. The rate limit lives in the isolate (1 per minute, 5 per hour); the token's lifetime is the durable limit.

import { logMailEvent } from './mail-log.js';

const PATH = '/_mail/test';
const MIN_TOKEN = 32;
const MAX_BODY = 2000;
const MIN_GAP_MS = 60_000;
const HOUR_MS = 3_600_000;
const MAX_PER_HOUR = 5;
const ADDR = /^[^\s@<>"'(),;:\\]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i;

/** name -> { kind, render({ siteName, domain }) -> { subject, text, html, headers? } }. A template declares its kind; the mailer enforces it. */
export const TEST_TEMPLATES = Object.freeze({
  selftest: Object.freeze({
    kind: 'transactional',
    render: ({ siteName, domain }) => ({
      subject: 'GreenPut mail self-test',
      text: ['This is an automated test of the ' + siteName + ' email sender on ' + domain + '.', 'Test code: 000000', 'No action is needed. You can ignore this message.'].join('\n\n'),
      html: '<p>This is an automated test of the ' + siteName + ' email sender on ' + domain + '.</p><p>Test code: <strong>000000</strong></p><p>No action is needed. You can ignore this message.</p>',
    }),
  }),
});

const sent = [];
/** Clears the in-isolate rate limit (tests only). */
export function _resetMailTestLimits() { sent.length = 0; }

const respond = (body, status, extra = {}) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...extra } });
const notFound = () => new Response('not found', { status: 404, headers: { 'content-type': 'text/plain', 'cache-control': 'no-store' } });
const parseAllow = (v) => (typeof v === 'string' ? v.split(',').map((x) => x.trim().toLowerCase()).filter((x) => ADDR.test(x)) : []);

async function tokenMatches(given, want) {
  const enc = new TextEncoder();
  const [a, b] = await Promise.all([crypto.subtle.digest('SHA-256', enc.encode(given)), crypto.subtle.digest('SHA-256', enc.encode(want))]);
  const x = new Uint8Array(a), y = new Uint8Array(b);
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x[i] ^ y[i];
  return diff === 0;
}

/** Returns null unless the path is /_mail/test; otherwise the Response. mailer is the production mailer (envMailer). */
export async function mailTestRoute(request, env, { mailer, now = Date.now, templates = TEST_TEMPLATES, log = console.log, siteName = 'GreenPut', domain = 'greenput.com' } = {}) {
  if (new URL(request.url).pathname !== PATH) return null;
  const token = env?.MAIL_TEST_TOKEN;
  const allow = parseAllow(env?.MAIL_TEST_ALLOW);
  if (typeof token !== 'string' || token.length < MIN_TOKEN || allow.length === 0) return notFound();
  if (request.method !== 'POST') return respond({ error: 'method-not-allowed' }, 405, { Allow: 'POST' });
  const bearer = /^Bearer (.+)$/.exec(request.headers.get('authorization') ?? '');
  if (!bearer || !(await tokenMatches(bearer[1], token))) return respond({ error: 'unauthorized' }, 401);

  const len = Number(request.headers.get('content-length') ?? 0);
  let text = '';
  if (len <= MAX_BODY) { try { text = await request.text(); } catch { text = ''; } }
  let body = null;
  if (text && text.length <= MAX_BODY) { try { body = JSON.parse(text); } catch { body = null; } }
  if (!body || typeof body !== 'object' || typeof body.to !== 'string' || typeof body.template !== 'string') return respond({ error: 'bad-request' }, 400);
  const to = body.to.trim().toLowerCase();
  if (!allow.includes(to)) return respond({ error: 'recipient-not-allowed' }, 403);
  const tpl = Object.hasOwn(templates, body.template) ? templates[body.template] : null;
  if (!tpl) return respond({ error: 'unknown-template' }, 400);
  if (!mailer || typeof mailer.send !== 'function') return respond({ error: 'mailer-not-ready' }, 503);

  const t = now();
  const recent = sent.filter((x) => t - x < HOUR_MS);
  sent.length = 0;
  sent.push(...recent);
  let wait = 0;
  if (recent.length >= MAX_PER_HOUR) wait = Math.ceil((recent[0] + HOUR_MS - t) / 1000);
  else if (recent.length && t - recent[recent.length - 1] < MIN_GAP_MS) wait = Math.ceil((recent[recent.length - 1] + MIN_GAP_MS - t) / 1000);
  if (wait > 0) return respond({ error: 'rate-limited' }, 429, { 'Retry-After': String(wait) });
  sent.push(t);

  let r;
  try { r = await mailer.send({ to, ...tpl.render({ siteName, domain }), kind: tpl.kind }); } catch { r = { success: false, error: 'send failed' }; }
  const ok = r?.success === true;
  logMailEvent({ event: 'mail-test', status: ok ? 'sent' : 'failed', count: ok ? 1 : 0, template: Object.hasOwn(templates, body.template) ? body.template : undefined, ...(ok ? {} : { code: r?.error }) }, log);
  return ok ? respond({ ok: true, messageId: r.messageId ?? null }, 200) : respond({ ok: false, error: String(r?.error ?? 'send failed').slice(0, 80) }, 502);
}
