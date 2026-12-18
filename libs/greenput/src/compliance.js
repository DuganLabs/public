// GreenPut compliance register, ROPA, subprocessor registry, and contractor terms client & owner JSON API
// (greenput T19 / brief F17). Talks to dl-leads exclusively through the LEADS service binding.
//
// Security invariants on complianceRoute (private.greenput.com/api/compliance/*):
//   - Never served on the public apex (greenput.com); private host only (404 on apex).
//   - Signed-out or unauthorized requests fail closed (401 / 403).
//   - Strict role allowlist:
//     * reader (svc-test-owner #283): GET/HEAD only; any write returns 403 {"error":"read-only"}.
//     * owner: GET/HEAD/POST on allowed /api/compliance/* routes; opaque hashed actor ID forwarded.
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

const READ_PATHS = new Set([
  '/compliance/register',
  '/compliance/ropa',
  '/compliance/subprocessors',
  '/compliance/subprocessors/notices',
  '/compliance/templates',
  '/compliance/terms/status',
]);

const WRITE_PATHS = new Set([
  '/compliance/terms/accept',
  '/compliance/subprocessors/notify',
]);

function assertBinding(leads) {
  if (!leads || typeof leads.fetch !== 'function') {
    throw new TypeError('compliance: LEADS service binding is required');
  }
}

async function callBinding(leads, path, init = {}) {
  assertBinding(leads);
  const res = await leads.fetch('https://leads.internal' + path, init);
  const data = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, data };
}

export function getComplianceRegister(leads) {
  return callBinding(leads, '/compliance/register', { method: 'GET' });
}

export function getComplianceRopa(leads) {
  return callBinding(leads, '/compliance/ropa', { method: 'GET' });
}

export function getSubprocessors(leads) {
  return callBinding(leads, '/compliance/subprocessors', { method: 'GET' });
}

export function getContractorTermsStatus(leads, query = {}) {
  const qs = new URLSearchParams();
  if (query.tenantId != null && query.tenantId !== '') qs.set('tenantId', String(query.tenantId));
  if (query.contractorId != null && query.contractorId !== '') qs.set('contractorId', String(query.contractorId));
  const suffix = qs.toString() ? '?' + qs.toString() : '';
  return callBinding(leads, '/compliance/terms/status' + suffix, { method: 'GET' });
}

export function acceptContractorTermsViaBinding(leads, body) {
  return callBinding(leads, '/compliance/terms/accept', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

/**
 * Private-host owner JSON API route for /api/compliance/*.
 * Returns null if the request is not for /api/compliance/*.
 */
export async function complianceRoute(request, env, { content } = {}) {
  const url = new URL(request.url);
  if (!url.pathname.startsWith('/api/compliance/')) return null;

  const domain = content?.domain;
  const host = url.hostname.toLowerCase();
  const allowedHost = LOCAL_HOSTS.has(host) || (domain ? isPrivateHost(host, domain) : host.startsWith('private.'));
  if (!allowedHost) return jsonReply({ error: 'not-found' }, 404);

  const who = await requireOwner(request, env, { domain });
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

  const subPath = url.pathname.slice('/api'.length); // '/compliance/...'
  if (isRead) {
    if (!READ_PATHS.has(subPath)) return jsonReply({ error: 'not-found' }, 404);
  } else if (method === 'POST') {
    if (!WRITE_PATHS.has(subPath)) return jsonReply({ error: 'not-found' }, 404);
  } else {
    return jsonReply({ error: 'method-not-allowed' }, 405);
  }

  if (!env?.LEADS || typeof env.LEADS.fetch !== 'function') {
    return jsonReply({ error: 'compliance-unavailable' }, 503);
  }

  const target = 'https://leads.internal' + subPath + url.search;
  const fwdHeaders = new Headers();
  const ct = request.headers.get('content-type');
  if (ct) fwdHeaders.set('content-type', ct);
  if (role === 'owner') {
    fwdHeaders.set('x-compliance-actor-id', await opaqueActorId(who.email));
  }

  const init = { method, headers: fwdHeaders };
  if (!isRead) init.body = await request.text();

  const upstream = await env.LEADS.fetch(target, init);
  const headers = new Headers(PRIVATE_BASE_HEADERS);
  headers.set('content-type', upstream.headers.get('content-type') ?? 'application/json; charset=utf-8');
  if (method === 'HEAD') {
    return new Response(null, { status: upstream.status, headers });
  }
  return new Response(upstream.body, { status: upstream.status, headers });
}
