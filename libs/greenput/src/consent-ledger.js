// GreenPut consent ledger client and private-host gated API route (greenput T9 / brief F7).
// Talks to dl-leads exclusively through the LEADS service binding.
//
// Security invariants on consentLedgerRoute (private.greenput.com/api/consent/*):
//   - Never served on the public apex (greenput.com); private host only.
//   - Signed-out or unauthorized requests fail closed (401 / 403).
//   - svc-test-owner (role: 'reader') is strictly read-only (GET and HEAD only; POST/PUT/DELETE/PATCH -> 403).
//   - Unknown or missing roles fail closed (403).
//   - Cache-Control: private, no-store, X-Robots-Tag: noindex, nofollow, X-Content-Type-Options: nosniff.
//   - Zero raw PII in logs or responses.
import { isPrivateHost, requireOwner } from '@duganlabs/basenative';

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

const PRIVATE_JSON_HEADERS = {
  'content-type': 'application/json; charset=utf-8',
  'cache-control': 'private, no-store',
  'x-content-type-options': 'nosniff',
  'x-robots-tag': 'noindex, nofollow',
};

const jsonReply = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: PRIVATE_JSON_HEADERS });

function assertBinding(leads) {
  if (!leads || typeof leads.fetch !== 'function') {
    throw new TypeError('consent-ledger: LEADS service binding is required');
  }
}

async function callBinding(leads, path, init = {}) {
  assertBinding(leads);
  const res = await leads.fetch('https://leads.internal' + path, init);
  const data = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, data };
}

/** Register an immutable disclosure version in dl-leads. */
export function registerDisclosure(leads, disclosure) {
  return callBinding(leads, '/consent/disclosures', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(disclosure),
  });
}

/** Fetch an immutable disclosure version from dl-leads. */
export function getDisclosure(leads, versionId) {
  return callBinding(leads, '/consent/disclosures/' + encodeURIComponent(String(versionId ?? '')), {
    method: 'GET',
  });
}

/** Append one or more consent ledger records in dl-leads. */
export function recordConsent(leads, record) {
  return callBinding(leads, '/consent/records', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(record),
  });
}

/** Check derived consent state for (subjectId, channel, purpose, sellerId). */
export function checkConsent(leads, { subjectId, channel, purpose, sellerId = '' }) {
  return callBinding(leads, '/consent/check', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ subjectId, channel, purpose, sellerId }),
  });
}

/** Read append-only consent history (non-PII stubs) for a pseudonymous subject. */
export function getConsentHistory(leads, { subjectId, channel, purpose, sellerId, limit } = {}) {
  const qs = new URLSearchParams();
  if (subjectId) qs.set('subjectId', subjectId);
  if (channel) qs.set('channel', channel);
  if (purpose) qs.set('purpose', purpose);
  if (sellerId) qs.set('sellerId', sellerId);
  if (limit != null) qs.set('limit', String(limit));
  return callBinding(leads, '/consent/history?' + qs.toString(), { method: 'GET' });
}

/** Trigger DSAR erasure of sealed contact/IP fields while retaining append-only proof stubs. */
export function eraseConsentContacts(leads, { subjectId, reason } = {}) {
  return callBinding(leads, '/consent/erase', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ subjectId, reason }),
  });
}

/**
 * Private-host gated API route for /api/consent/* (mounted on private.greenput.com).
 * Returns a Response if the path matches /api/consent/* on a private host, or null otherwise.
 * Public apex requests to /api/consent/* return 404 (fail closed, never exposed publicly).
 */
export async function consentLedgerRoute(request, env, { content, domain = 'greenput.com' } = {}) {
  const url = new URL(request.url);
  if (!url.pathname.startsWith('/api/consent/')) return null;

  const isPriv = isPrivateHost(url.hostname, content?.domain ?? domain, env) || LOCAL_HOSTS.has(url.hostname);
  if (!isPriv) return jsonReply({ error: 'not-found' }, 404);

  const who = await requireOwner(request, env);
  if (who.deny) {
    if (who.deny === 'read-only') return jsonReply({ error: 'read-only' }, 403);
    if (who.deny === 'not-configured') return jsonReply({ error: 'not-configured' }, 403);
    return jsonReply({ error: 'unauthorized' }, 401);
  }

  // Strict role allowlist: fail closed on unknown or missing roles.
  const role = who.role;
  if (role !== 'owner' && role !== 'reader') {
    return jsonReply({ error: 'forbidden' }, 403);
  }

  const method = request.method;
  const isRead = method === 'GET' || method === 'HEAD';
  if (role === 'reader' && !isRead) {
    return jsonReply({ error: 'read-only' }, 403);
  }

  if (!env?.LEADS || typeof env.LEADS.fetch !== 'function') {
    return jsonReply({ error: 'ledger-unavailable' }, 503);
  }

  const subPath = url.pathname.slice('/api'.length); // '/consent/...'
  const allowedRead =
    subPath === '/consent/check' ||
    subPath === '/consent/history' ||
    /^\/consent\/disclosures\/[^/]+$/.test(subPath);
  const allowedWrite =
    subPath === '/consent/disclosures' ||
    subPath === '/consent/records' ||
    subPath === '/consent/check' ||
    subPath === '/consent/erase';

  if (isRead && !allowedRead) return jsonReply({ error: 'method-not-allowed' }, 405);
  if (!isRead && (method !== 'POST' || !allowedWrite)) return jsonReply({ error: 'method-not-allowed' }, 405);

  const target = 'https://leads.internal' + subPath + url.search;
  const init = isRead
    ? { method }
    : {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: await request.text(),
      };

  const upstream = await env.LEADS.fetch(target, init);
  const headers = new Headers(PRIVATE_JSON_HEADERS);
  if (method === 'HEAD') {
    return new Response(null, { status: upstream.status, headers });
  }
  return new Response(await upstream.text(), { status: upstream.status, headers });
}
