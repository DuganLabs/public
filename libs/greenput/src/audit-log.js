// GreenPut compliance audit log client and private-host gated read-only API route (greenput T13 / brief F11).
// Talks to dl-leads exclusively through the LEADS service binding.
//
// Security invariants on auditLogRoute (private.greenput.com/api/audit/*):
//   - Never served on the public apex (greenput.com); private host only (404 on apex).
//   - Signed-out or unauthorized requests fail closed (401 / 403).
//   - Strict role allowlist: owner and reader (svc-test-owner #283) may GET/HEAD read/verify/export.
//   - Strictly read-only on /api/audit/*: reader non-GET/HEAD -> 403 (read-only); owner non-GET/HEAD -> 405.
//   - Cache-Control: private, no-store, X-Robots-Tag: noindex, nofollow, X-Content-Type-Options: nosniff.
//   - Zero raw PII in responses.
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

function assertBinding(leads) {
  if (!leads || typeof leads.fetch !== 'function') {
    throw new TypeError('audit-log: LEADS service binding is required');
  }
}

async function callBinding(leads, path, init = {}) {
  assertBinding(leads);
  const res = await leads.fetch('https://leads.internal' + path, init);
  const data = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, data };
}

/** Read filtered compliance audit log entries from dl-leads. */
export function listAuditEntries(leads, query = {}) {
  const qs = new URLSearchParams();
  for (const k of ['subjectId', 'category', 'leadId', 'contractorId', 'since', 'until', 'afterId', 'limit']) {
    if (query[k] != null && query[k] !== '') qs.set(k, String(query[k]));
  }
  const suffix = qs.toString() ? '?' + qs.toString() : '';
  return callBinding(leads, '/audit/entries' + suffix, { method: 'GET' });
}

/** Run the tamper-detecting SHA-256 chain verifier on dl-leads. */
export function verifyAuditLog(leads, { expectedHeadHash, expectedCount } = {}) {
  const qs = new URLSearchParams();
  if (expectedHeadHash) qs.set('expectedHeadHash', String(expectedHeadHash));
  if (expectedCount != null) qs.set('expectedCount', String(expectedCount));
  const suffix = qs.toString() ? '?' + qs.toString() : '';
  return callBinding(leads, '/audit/verify' + suffix, { method: 'GET' });
}

/** Export compliance audit log as JSON or NDJSON from dl-leads. */
export async function exportAuditLog(leads, query = {}) {
  assertBinding(leads);
  const qs = new URLSearchParams();
  for (const k of ['format', 'subjectId', 'category', 'leadId', 'contractorId', 'since', 'until', 'afterId', 'limit']) {
    if (query[k] != null && query[k] !== '') qs.set(k, String(query[k]));
  }
  const suffix = qs.toString() ? '?' + qs.toString() : '';
  const res = await leads.fetch('https://leads.internal/audit/export' + suffix, { method: 'GET' });
  const text = await res.text();
  return {
    ok: res.ok,
    status: res.status,
    contentType: res.headers.get('content-type') ?? 'application/json; charset=utf-8',
    headHash: res.headers.get('x-audit-head-hash') ?? null,
    valid: res.headers.get('x-audit-valid') ?? null,
    body: text,
  };
}

/**
 * Private-host gated read-only API route for /api/audit/* (mounted on private.greenput.com).
 * Supports GET/HEAD /api/audit/entries, /api/audit/verify, and /api/audit/export.
 * Public apex requests to /api/audit/* return 404 (fail closed, never exposed publicly).
 */
export async function auditLogRoute(request, env, { content, domain = 'greenput.com' } = {}) {
  const url = new URL(request.url);
  if (!url.pathname.startsWith('/api/audit/')) return null;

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
  if (!isRead) {
    return jsonReply({ error: 'method-not-allowed' }, 405);
  }

  if (!env?.LEADS || typeof env.LEADS.fetch !== 'function') {
    return jsonReply({ error: 'audit-log-unavailable' }, 503);
  }

  const subPath = url.pathname.slice('/api'.length); // '/audit/...'
  const allowedRead =
    subPath === '/audit/entries' ||
    subPath === '/audit/verify' ||
    subPath === '/audit/export';

  if (!allowedRead) return jsonReply({ error: 'not-found' }, 404);

  const target = 'https://leads.internal' + subPath + url.search;
  const upstream = await env.LEADS.fetch(target, { method });
  const headers = new Headers(PRIVATE_BASE_HEADERS);
  headers.set('content-type', upstream.headers.get('content-type') ?? 'application/json; charset=utf-8');
  for (const h of ['content-disposition', 'x-audit-head-hash', 'x-audit-valid', 'x-audit-count']) {
    const val = upstream.headers.get(h);
    if (val) headers.set(h, val);
  }
  if (method === 'HEAD') {
    return new Response(null, { status: upstream.status, headers });
  }
  return new Response(upstream.body, { status: upstream.status, headers });
}
