// A browser never transfers a GreenPut credential to another domain. Only a
// short-lived, single-use proof crosses origins in a top-level POST. The
// target's opaque host-only session still depends on the original KV session,
// the verified account, current tenant policy and live role assignments.
import { randomChallenge } from '@duganlabs/basenative/auth/webauthn';
import { baseSecurityHeaders, json } from '@duganlabs/basenative/headers';
import { canAccessExperience, resolveExperience } from './experiences.js';
import { lookupPortalIdentity, singleCookie } from './portal-session.js';
import { readBoundedText, readTenantJson, TenantRequestError } from './tenant-request.js';
import { adminDestination, adminPrincipal, currentAssignment } from './delegation.js';

const issuer = 'https://account.greenput.com';
const cookie = '__Host-gp-tenant';
const proofMs = 60_000;
const sessionMs = 15 * 60_000;
const opaque = /^[a-zA-Z0-9_-]{43}$/;
const encoder = new TextEncoder();
const b64 = (data) => btoa(String.fromCharCode(...new Uint8Array(data)));
const unb64 = (data) => Uint8Array.from(atob(data), (char) => char.charCodeAt(0));
const hash = async (handle) => b64(await crypto.subtle.digest('SHA-256', encoder.encode(handle)));
const clear = 'sealed_session=NULL, proof_hash=NULL, session_hash=NULL, closed_at=?';

function ensure(ok, status = 403, code = 'forbidden') {
  if (!ok) throw new TenantRequestError(status, code);
}

function supported(tenant, route) {
  return tenant?.registration !== 'owner-only' && route?.access === 'roles'
    && route.publication === 'application'
    && ['account', 'app', 'play', 'projects'].includes(route.surface);
}

async function keyFrom(value) {
  ensure(typeof value === 'string' && /^[A-Za-z0-9+/]{43}=$/.test(value), 503, 'session-unavailable');
  return crypto.subtle.importKey('raw', unb64(value), 'AES-GCM', false, ['encrypt', 'decrypt']);
}

// The encrypted locator lets a local session follow global logout without
// exposing the global session identifier in another cookie, URL or SQL row.
function parameters(row, iv) {
  return {
    name: 'AES-GCM', iv,
    additionalData: encoder.encode(JSON.stringify([row.id, row.site_id, row.hostname, row.issued_at])),
  };
}

async function seal(row, token, subject, sessionKey, admin) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const bytes = encoder.encode(JSON.stringify({ token, subject, admin }));
  const data = await crypto.subtle.encrypt(parameters(row, iv), await keyFrom(sessionKey), bytes);
  return b64(iv) + '.' + b64(data);
}

async function currentPrincipal(row, tenant, { sessionKey, portal, store, adminEnabled }) {
  const key = await keyFrom(sessionKey);
  let locator;
  try {
    const [iv, data] = row.sealed_session.split('.');
    const decrypted = await crypto.subtle.decrypt(parameters(row, unb64(iv)), key, unb64(data));
    locator = JSON.parse(new TextDecoder().decode(decrypted));
  } catch { return null; }
  const identity = await lookupPortalIdentity(locator.token, portal);
  if (!identity || identity.subject !== locator.subject) return null;
  const principal = await store.principal(tenant, identity);
  const route = tenant.routes.find((item) => item.hostname === row.hostname);
  if (route?.surface === 'admin') {
    if (!locator.admin) return null;
    return adminPrincipal(portal.DB, tenant, principal, locator.admin, route, adminEnabled);
  }
  if (locator.admin) return null;
  return canAccessExperience(tenant, row.hostname, principal) ? principal : null;
}

export async function resolveTenantSession(request, tenant, context) {
  const hostSession = singleCookie(request, cookie);
  if (!hostSession || !opaque.test(hostSession) || !context.sessionKey || !context.portal?.DB || !context.store) return null;
  const url = new URL(request.url);
  const route = tenant.routes.find((item) => item.hostname === url.hostname);
  if (url.protocol !== 'https:' || url.port || !(supported(tenant, route)
    || adminDestination(tenant, route, context.adminEnabled))) return null;
  const row = await context.portal.DB.prepare(
    `SELECT id, site_id, hostname, issued_at, sealed_session FROM tenant_handoffs
       WHERE session_hash=? AND site_id=? AND hostname=? AND claimed_at IS NOT NULL
         AND closed_at IS NULL AND expires_at>?`,
  ).bind(await hash(hostSession), tenant.siteId, url.hostname, Date.now()).first();
  return row ? currentPrincipal(row, tenant, context) : null;
}

function redirect(value, location = '/') {
  const age = value ? sessionMs / 1000 : 0;
  return new Response(null, {
    status: 303, headers: {
      ...baseSecurityHeaders(), location, 'cache-control': 'private, no-store',
      'referrer-policy': 'no-referrer', 'x-robots-tag': 'noindex, nofollow',
      'set-cookie': cookie + '=' + value + '; Secure; HttpOnly; SameSite=Lax; Path=/; Max-Age=' + age,
    },
  });
}

async function authorize(request, context, isAdmin) {
  const { portal, store, registry, sessionKey } = context;
  const { hostname } = await readTenantJson(request, ['hostname']);
  const destination = resolveExperience(hostname, registry);
  ensure(destination && destination.route.hostname === hostname && (isAdmin
    ? adminDestination(destination.tenant, destination.route, context.adminEnabled)
    : supported(destination.tenant, destination.route)));
  const { tenant } = destination;
  const token = singleCookie(request, 'gp_portal');
  const identity = await lookupPortalIdentity(token, portal);
  ensure(identity, 401, 'verified-identity-required');
  const principal = await store.principal(tenant, identity);
  ensure(canAccessExperience(tenant, hostname, principal));
  const admin = isAdmin ? await currentAssignment(portal.DB, tenant, principal, 'admin') : undefined;
  ensure(!isAdmin || admin);
  const row = { id: crypto.randomUUID(), site_id: tenant.siteId, hostname, issued_at: Date.now() };
  const proof = randomChallenge(32);
  const sealed = await seal(row, token, identity.subject, sessionKey, admin);
  // Expiration is enforced on every read. Bound cleanup work separately.
  await portal.DB.prepare(
    `UPDATE tenant_handoffs SET ${clear} WHERE id IN
      (SELECT id FROM tenant_handoffs WHERE closed_at IS NULL AND expires_at<=? LIMIT 100)`,
  ).bind(row.issued_at, row.issued_at).run();
  await portal.DB.prepare(
    `INSERT INTO tenant_handoffs (id,site_id,hostname,sealed_session,proof_hash,issued_at,expires_at)
     VALUES (?,?,?,?,?,?,?)`,
  ).bind(row.id, row.site_id, hostname, sealed, await hash(proof), row.issued_at, row.issued_at + proofMs).run();
  return json({ action: 'https://' + hostname + '/api/session/claim', proof });
}

async function claim(request, context, hostname) {
  ensure(request.headers.get('origin') === issuer);
  ensure(request.headers.get('content-type')?.split(';')[0].trim() === 'application/x-www-form-urlencoded',
    415, 'form-required');
  const params = new URLSearchParams(await readBoundedText(request, 256));
  const proof = params.get('proof');
  ensure([...params].length === 1 && opaque.test(proof), 400, 'invalid-request');
  const { tenant, portal } = context;
  const proofHash = await hash(proof);
  const row = await portal.DB.prepare(
    `SELECT id, site_id, hostname, issued_at, sealed_session FROM tenant_handoffs
     WHERE site_id=? AND hostname=? AND proof_hash=? AND claimed_at IS NULL
       AND closed_at IS NULL AND expires_at>?`,
  ).bind(tenant.siteId, hostname, proofHash, Date.now()).first();
  ensure(row && await currentPrincipal(row, tenant, context));
  const handle = randomChallenge(32);
  const sessionHash = await hash(handle);
  const now = Date.now();
  const result = await portal.DB.prepare(
    `UPDATE tenant_handoffs SET proof_hash=NULL, session_hash=?, claimed_at=?, expires_at=?
     WHERE id=? AND proof_hash=? AND claimed_at IS NULL AND closed_at IS NULL AND expires_at>?`,
  ).bind(sessionHash, now, now + sessionMs, row.id, proofHash, now).run();
  ensure(result.meta.changes === 1);
  // Membership alone does not create a CRM relationship. Newly enrolled
  // members land on the member view, leaving account data grants separate.
  const membership = ['account.basenative.com', 'account.t4bs.com'].includes(hostname);
  return redirect(handle, membership ? '/membership' : '/');
}

export async function tenantSessionRoutes(request, context) {
  const url = new URL(request.url);
  const matched = /^\/api\/session\/(authorize|authorize-admin|claim|logout|current)$/.exec(url.pathname);
  if (!matched) return null;
  try {
    const action = matched[1];
    const { tenant, registry, portal, store, sessionKey } = context;
    const local = resolveExperience(url.hostname, registry);
    ensure(local && local.tenant === tenant && url.protocol === 'https:' && !url.port && !url.search, 404, 'not-found');
    ensure(request.method === (action === 'current' ? 'GET' : 'POST'), 405, 'method-not-allowed');
    ensure(portal?.DB && portal?.SESSIONS && sessionKey && store, 503, 'session-unavailable');
    if (action === 'authorize' || action === 'authorize-admin') {
      ensure(url.origin === issuer && tenant.siteId === 'greenput' && local.route.surface === 'account');
      return await authorize(request, context, action === 'authorize-admin');
    }
    ensure(supported(tenant, local.route) || adminDestination(tenant, local.route,
      action === 'logout' || context.adminEnabled));
    if (action === 'claim') return await claim(request, context, url.hostname);
    if (action === 'current') {
      const principal = await resolveTenantSession(request, tenant, context);
      ensure(principal, 401, 'sign-in-required');
      return json({ ok: true, memberships: principal.memberships });
    }
    ensure(request.headers.get('origin') === url.origin);
    const handle = singleCookie(request, cookie);
    if (handle && opaque.test(handle)) {
      await portal.DB.prepare(
        `UPDATE tenant_handoffs SET ${clear} WHERE site_id=? AND hostname=? AND session_hash=?`,
      ).bind(Date.now(), tenant.siteId, url.hostname, await hash(handle)).run();
    }
    return redirect('');
  } catch (error) {
    if (error instanceof TenantRequestError) return json({ ok: false, error: error.message }, error.status);
    return json({ ok: false, error: 'session-unavailable' }, 503);
  }
}
