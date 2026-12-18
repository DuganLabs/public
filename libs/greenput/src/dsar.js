// GreenPut DSAR client and private-host gated owner JSON API route (greenput T17 / brief F15).
// Talks to dl-leads exclusively through the LEADS service binding.
//
// Security invariants on dsarRoute (private.greenput.com/api/dsar/*):
//   - Never served on the public apex (greenput.com); private host only (404 on apex).
//   - Signed-out or unauthorized requests fail closed (401 / 403).
//   - Strict role allowlist:
//     * reader (svc-test-owner #283): GET/HEAD only; any write returns 403 {"error":"read-only"}.
//     * owner: GET/HEAD/POST on allowed /api/dsar/* routes; opaque hashed actor ID forwarded.
//   - Cache-Control: private, no-store, X-Robots-Tag: noindex, nofollow, X-Content-Type-Options: nosniff.
import { isPrivateHost, requireOwner } from '@duganlabs/basenative';

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

const PRIVATE_BASE_HEADERS = {
  'cache-control': 'private, no-store',
  'x-content-type-options': 'nosniff',
  'x-robots-tag': 'noindex, nofollow',
};

const PRIVATE_JSON_HEADERS = {
  'content-type': 'application/json; charset=utf-8',
  ...PRIVATE_BASE_HEADERS,
};

const jsonReply = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: PRIVATE_JSON_HEADERS });

async function opaqueActorId(email) {
  if (typeof email !== 'string' || !email.trim()) return 'owner_opaque';
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(email.trim().toLowerCase()));
  const hex = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
  return 'owner_' + hex.slice(0, 16);
}

function assertBinding(leads) {
  if (!leads || typeof leads.fetch !== 'function') {
    throw new TypeError('dsar: LEADS service binding is required');
  }
}

async function callBinding(leads, path, init = {}) {
  assertBinding(leads);
  const res = await leads.fetch('https://leads.internal' + path, init);
  const data = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, data };
}

/** Read the F15 data map and legal exception catalog from dl-leads. */
export function getDsarDataMap(leads) {
  return callBinding(leads, '/dsar/data-map', { method: 'GET' });
}

/** List DSAR requests in the owner queue from dl-leads. */
export function listDsarRequests(leads, query = {}) {
  const qs = new URLSearchParams();
  for (const k of ['status', 'requestType', 'alertLevel', 'subjectId', 'limit']) {
    if (query[k] != null && query[k] !== '') qs.set(k, String(query[k]));
  }
  const suffix = qs.toString() ? '?' + qs.toString() : '';
  return callBinding(leads, '/dsar/requests' + suffix, { method: 'GET' });
}

/** List DSAR deadline alerts (15d warning, 5d urgent, overdue) from dl-leads. */
export function listDsarAlerts(leads) {
  return callBinding(leads, '/dsar/alerts', { method: 'GET' });
}

/** Get a single DSAR request with clock, contractor notices, and export token metadata. */
export function getDsarRequest(leads, requestUid) {
  return callBinding(leads, '/dsar/requests/' + encodeURIComponent(String(requestUid)), { method: 'GET' });
}

/** Create a new DSAR request via dl-leads. */
export function createDsarRequest(leads, body) {
  return callBinding(leads, '/dsar/requests', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body ?? {}),
  });
}

function isAllowedReadPath(subPath) {
  if (
    subPath === '/dsar/data-map' ||
    subPath === '/dsar/requests' ||
    subPath === '/dsar/alerts' ||
    subPath === '/dsar/exports/download'
  ) {
    return true;
  }
  return /^\/dsar\/requests\/[^/]+$/.test(subPath);
}

function isAllowedWritePath(subPath) {
  if (subPath === '/dsar/requests') return true;
  if (/^\/dsar\/notices\/\d+\/ack$/.test(subPath)) return true;
  return /^\/dsar\/requests\/[^/]+\/(verify|unverifiable|extend|export|correct|erase)$/.test(subPath);
}

/**
 * Private-host gated JSON API route for /api/dsar/* (mounted on private.greenput.com).
 * Public apex requests return 404 (fail closed).
 * svc-test-owner (reader) gets GET/HEAD only; writes return 403 {"error":"read-only"}.
 */
export async function dsarRoute(request, env, { content, domain = 'greenput.com' } = {}) {
  const url = new URL(request.url);
  if (!url.pathname.startsWith('/api/dsar/')) return null;

  const isPriv = isPrivateHost(url.hostname, content?.domain ?? domain, env) || LOCAL_HOSTS.has(url.hostname);
  if (!isPriv) return jsonReply({ error: 'not-found' }, 404);

  const who = await requireOwner(request, env);
  if (who.deny) {
    if (who.deny === 'read-only') return jsonReply({ error: 'read-only' }, 403);
    if (who.deny === 'not-configured') return jsonReply({ error: 'not-configured' }, 403);
    return jsonReply({ error: 'unauthorized' }, 401);
  }

  const role = who.role;
  if (role !== 'owner' && role !== 'reader') {
    return jsonReply({ error: 'forbidden' }, 403);
  }

  const method = request.method;
  const isRead = method === 'GET' || method === 'HEAD';
  if (role === 'reader' && !isRead) {
    return jsonReply({ error: 'read-only' }, 403);
  }

  const subPath = url.pathname.slice('/api'.length); // '/dsar/...'
  if (isRead) {
    if (!isAllowedReadPath(subPath)) return jsonReply({ error: 'not-found' }, 404);
  } else if (method === 'POST') {
    if (!isAllowedWritePath(subPath)) return jsonReply({ error: 'not-found' }, 404);
  } else {
    return jsonReply({ error: 'method-not-allowed' }, 405);
  }

  if (!env?.LEADS || typeof env.LEADS.fetch !== 'function') {
    return jsonReply({ error: 'dsar-unavailable' }, 503);
  }

  const target = 'https://leads.internal' + subPath + url.search;
  const fwdHeaders = new Headers();
  const ct = request.headers.get('content-type');
  if (ct) fwdHeaders.set('content-type', ct);
  if (role === 'owner') {
    fwdHeaders.set('x-dsar-actor-id', await opaqueActorId(who.email));
  }

  const init = { method, headers: fwdHeaders };
  if (!isRead) {
    init.body = await request.text();
  }

  const upstream = await env.LEADS.fetch(target, init);
  const headers = new Headers(PRIVATE_BASE_HEADERS);
  headers.set('content-type', upstream.headers.get('content-type') ?? 'application/json; charset=utf-8');
  for (const h of ['content-disposition', 'x-dsar-token-id']) {
    const val = upstream.headers.get(h);
    if (val) headers.set(h, val);
  }
  if (method === 'HEAD') {
    return new Response(null, { status: upstream.status, headers });
  }
  return new Response(upstream.body, { status: upstream.status, headers });
}
