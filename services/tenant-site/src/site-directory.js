import { requireOwner } from '@duganlabs/basenative/auth/access';
import { passkeySubject } from '@duganlabs/basenative/auth/webauthn';
import { tenantExperience } from '@duganlabs/greenput/experiences';
import { publicationTarget } from './publication-access.js';
import { OWNER_MOUNTS } from './private-hosts.js';

const reply = (body, status = 200) => Response.json(body, {
  status, headers: { 'cache-control': 'private, no-store' },
});

// This projection runs against the serving database. It cannot read a user's
// workspace, change a grant, publish a draft or return manifest contents.
export async function describeSites(request, env, store) {
  if (request.method !== 'POST' || request.url !== 'https://directory.internal/sites' ||
      env.ALLOW_PREVIEW_HOST === 'true' || !env.DB) return reply(null, 404);
  const scopes = await request.json().catch(() => null);
  if (!Array.isArray(scopes) || scopes.length > 20) return reply(null, 400);
  const sites = [];
  for (const { siteId, tenantId, apex } of scopes) {
    const entry = await store.getActiveByHostname('private.' + apex);
    const target = publicationTarget(entry);
    if (!target || target.siteId !== siteId || target.tenantId !== tenantId ||
        target.apexHost !== apex) {
      // Keep other authorized sites available. Omit even the hostname for an
      // unresolved scope, including when another tenant has taken the address.
      sites.push(null);
      continue;
    }

    const { results } = await env.DB.prepare(
      'SELECT hostname,role,ssl_status FROM tenant_hostnames WHERE tenant_id=? ORDER BY hostname'
    ).bind(tenantId).all();
    const at = role => results.filter(row => row.role === role);
    if (at('public_apex').length !== 1 || at('public_apex')[0].hostname !== apex ||
        at('private_owner').length !== 1 || at('private_owner')[0].hostname !== target.ownerHost) {
      sites.push(null);
      continue;
    }
    const hosts = results.map(({ hostname, role, ssl_status }) => ({ hostname, role, catalogTls: ssl_status }));
    for (const { hostname, surface } of tenantExperience(siteId)?.routes ?? []) {
      if (!hosts.some(row => row.hostname === hostname)) hosts.push({ hostname, role: surface, catalogTls: null });
    }
    // Incomplete migrations are an actionable read-only state. Never mistake
    // the visible signup version for a released marketing revision.
    let revisions = null;
    try {
      const row = await env.DB.prepare(`SELECT site_generation, approved_draft_generation,
        draft_version, marketing_version, coming_soon FROM tenants WHERE id=? AND slug=? AND domain=?`)
        .bind(tenantId, siteId, apex).first();
      if (row) revisions = {
        visible: entry.config.version, comingSoon: !!row.coming_soon, draft: row.draft_version,
        approved: row.draft_version != null && row.approved_draft_generation === row.site_generation,
        marketing: row.marketing_version,
      };
    } catch { /* Site publishing schema not ready. */ }
    const mount = OWNER_MOUNTS[siteId] ?? '';
    const ready = env.SITE_GRANTS && revisions && at('private_owner')[0].ssl_status === 'active'
      && at('public_apex')[0].ssl_status === 'active';
    sites.push({ siteId, apex, hosts, revisions,
      editor: ready ? 'https://' + target.ownerHost + mount + '/publish' : null });
  }
  return reply(sites);
}

// A workspace session never crosses to a private domain. Require a current
// owner login assertion, an enrolled key, and a fresh exact grant each time.
export async function authorizeSiteOwner(request, target, env) {
  const origin = new URL(request.url).origin;
  if (origin !== 'https://' + target.ownerHost) return null;
  const who = await requireOwner(request, env);
  const { assertion } = who;
  if (who.role !== 'owner' || who.method !== 'passkey' || assertion?.origin !== origin ||
      assertion.rpId !== target.apexHost || typeof assertion.subject !== 'string') return null;
  const { results } = await env.DB.prepare(`SELECT credential_id FROM owner_passkeys
    WHERE rp_id=? AND email=? AND EXISTS (
      SELECT 1 FROM tenants t
        JOIN tenant_hostnames a ON a.tenant_id=t.id AND a.role='public_apex' AND a.hostname=t.domain
        JOIN tenant_hostnames p ON p.tenant_id=t.id AND p.role='private_owner' AND p.hostname=?
        WHERE t.id=? AND t.slug=? AND t.domain=? AND a.ssl_status='active' AND p.ssl_status='active'
    )`).bind(assertion.rpId, who.email, target.ownerHost, target.tenantId, target.siteId, target.apexHost).all();
  const ids = await Promise.all(results.map(row => passkeySubject(origin, assertion.rpId, row.credential_id)));
  if (!ids.includes(assertion.subject)) return null;
  const scope = { ...target, subject: assertion.subject, capability: 'site:publish', origin };
  const response = await env.SITE_GRANTS.fetch('https://grants.internal/check', {
    method: 'POST', body: JSON.stringify(scope), redirect: 'error',
  });
  if (!response.ok) return null;
  const grant = await response.json();
  if (grant?.verified !== true || !Number.isSafeInteger(grant.expiresAt) ||
      Object.keys(scope).some(key => scope[key] !== grant[key])) return null;
  return { ...scope, verified: true, expiresAt: Math.min(who.expiresAt, grant.expiresAt) };
}
