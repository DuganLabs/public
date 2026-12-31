import type { ManagedSite } from '@greenput/shared/models';
import type { Env } from '../env';
import { getWorkspaceBillingState } from '../lib/billing';
import { appOrigin } from '../lib/origins';
import { json, error, forbidden, notFound } from '../lib/response';
import type { SessionRequest } from '../middleware/auth';

type Grant = {
  id: string;
  subject: string;
  tenantId: number;
  siteId: string;
  apex: string;
  dns: number;
  hostname: string | null;
  revision: number | null;
};

const verified = `u.role='owner' AND u.email_verified_at IN (date(u.email_verified_at),
      datetime(u.email_verified_at),strftime('%Y-%m-%dT%H:%M:%SZ',u.email_verified_at),
      strftime('%Y-%m-%dT%H:%M:%fZ',u.email_verified_at))
    AND julianday(u.email_verified_at)<=julianday('now')`;
const active = `FROM site_management_grants g
  JOIN users u ON u.id=g.user_id AND u.workspace_id=g.workspace_id
  JOIN workspaces w ON w.id=g.workspace_id
  LEFT JOIN site_hostname_plans p ON p.grant_id=g.id
  WHERE ${verified}
    AND g.revoked_at IS NULL AND g.reviewed_at<=? AND g.expires_at>?`;

const validHost = (s: string) =>
  typeof s === 'string' &&
  s.length <= 253 &&
  /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(s);

const eligible = (env: Env) =>
  env.ENVIRONMENT === 'production' || env.ENVIRONMENT === 'development';

// Named service binding for the tenant Worker only. No HTTP route, CRM
// records, credentials or identity search. Recheck revocation at point of use.
export const PublicationGrants = {
  async fetch(request: Request, env: Env): Promise<Response> {
    if (
      !eligible(env) ||
      !env.SITE_DIRECTORY ||
      request.method !== 'POST' ||
      request.url !== 'https://grants.internal/check'
    )
      return notFound();
    const scope = await request.json<{
      tenantId: number;
      siteId: string;
      apexHost: string;
      ownerHost: string;
      subject: string;
      capability: string;
      origin: string;
    }>();
    if (
      scope?.capability !== 'site:publish' ||
      !validHost(scope.apexHost) ||
      scope.ownerHost !== 'private.' + scope.apexHost ||
      scope.origin !== 'https://' + scope.ownerHost ||
      !Number.isSafeInteger(scope.tenantId) ||
      typeof scope.siteId !== 'string' ||
      !/^[\w-]{43}$/.test(scope.subject)
    )
      return forbidden();
    const now = Date.now();
    const { results } = await env.DB.prepare(
      `SELECT g.expires_at,g.workspace_id ${active}
      AND g.tenant_id=? AND g.site_id=? AND g.apex_host=? AND g.owner_subject=? LIMIT 2`,
    )
      .bind(
        now,
        now,
        scope.tenantId,
        scope.siteId,
        scope.apexHost,
        scope.subject,
      )
      .all<{ expires_at: number; workspace_id: string }>();
    if (
      results.length !== 1 ||
      !(await getWorkspaceBillingState(env, results[0].workspace_id)).canMutate
    )
      return forbidden();
    return json({ ...scope, verified: true, expiresAt: results[0].expires_at });
  },
};

function hasValidMapping(grant: Grant, site: ManagedSite) {
  if (
    !site ||
    grant.apex !== site.apex ||
    grant.siteId !== site.siteId ||
    !validHost(grant.apex) ||
    !Array.isArray(site.hosts)
  )
    return false;
  const origin = 'https://private.' + grant.apex;
  return (
    site.editor === null ||
    site.editor === origin + '/publish' ||
    site.editor === origin + '/owner/publish'
  );
}

async function savePlan(
  req: SessionRequest,
  env: Env,
  grant: Grant,
  site: ManagedSite,
) {
  // Only propose a new redirect under this apex. Never take a reserved
  // app hostname or share the platform's wildcard namespace.
  if (
    !site.canPlanDns ||
    !req.user?.id ||
    !req.workspaceId ||
    !req.headers.get('content-type')?.startsWith('application/json')
  )
    return forbidden();
  const body = await req
    .json<{ label: string; revision: number }>()
    .catch(() => null);
  if (
    !body ||
    typeof body.label !== 'string' ||
    !/^[a-z][a-z0-9-]{0,61}[a-z0-9]$/.test(body.label) ||
    /^(admin|private|api|www|app|account|brand|mail|login|auth|smtp|status|staging|preview|test|dev|demo)$/.test(
      body.label,
    )
  )
    return error('Choose a new public subdomain label.', 422);
  const hostname = body.label + '.' + site.apex;
  if (
    !validHost(hostname) ||
    site.hosts.some((host) => host.hostname === hostname)
  )
    return error(
      'That address is reserved or already in the site catalog.',
      409,
    );
  if (body.revision !== (grant.revision ?? 0))
    return error('Refresh the site before editing.', 409);
  const now = Date.now();
  const result = await env.DB.prepare(
    `INSERT INTO site_hostname_plans(grant_id,hostname,revision,updated_at)
    SELECT g.id,?,coalesce(p.revision,0)+1,? ${active}
      AND g.id=? AND g.user_id=? AND g.workspace_id=? AND g.can_plan_dns=1
      AND g.site_id=? AND g.tenant_id=? AND g.apex_host=? AND coalesce(p.revision,0)=?
    ON CONFLICT(grant_id) DO UPDATE SET hostname=excluded.hostname,
      revision=excluded.revision,updated_at=excluded.updated_at`,
  )
    .bind(
      hostname,
      now,
      now,
      now,
      grant.id,
      req.user.id,
      req.workspaceId,
      site.siteId,
      grant.tenantId,
      site.apex,
      body.revision,
    )
    .run();
  if (result.meta.changes !== 1)
    return error('Site access or plan changed. Refresh to continue.', 409);
  return json({ data: { hostname, revision: body.revision + 1 } });
}

export async function manageSites(
  req: SessionRequest,
  env: Env,
): Promise<Response> {
  const url = new URL(req.url);
  const edit = /^\/api\/sites\/([a-z0-9-]+)\/editor$/.exec(url.pathname);
  const setup = url.pathname === '/api/sites/prepare';
  const plan = /^\/api\/sites\/([a-z0-9-]+)\/hostname-plan$/.exec(url.pathname);
  if (
    url.search ||
    !(edit || setup
      ? ['GET', 'POST'].includes(req.method)
      : plan
        ? req.method === 'PUT'
        : req.method === 'GET' && url.pathname === '/api/sites')
  )
    return notFound();
  if (
    !eligible(env) ||
    !req.user?.id ||
    !req.workspaceId ||
    req.user.workspaceId !== req.workspaceId ||
    req.user.role !== 'owner' ||
    req.headers.has('authorization') ||
    req.headers.get('origin') !== appOrigin(env) ||
    (env.ENVIRONMENT === 'production' &&
      url.origin !== 'https://api.greenput.com')
  )
    return forbidden();
  const unavailable = () =>
    error('Site management is not connected in this environment.', 503);
  if (!env.SITE_DIRECTORY) return unavailable();
  try {
    const now = Date.now();
    const { results } = await env.DB.prepare(
      `SELECT g.id,g.owner_subject AS subject,g.tenant_id AS tenantId,g.site_id AS siteId,
      g.apex_host AS apex,g.can_plan_dns AS dns,p.hostname,p.revision ${active}
      AND g.workspace_id=? AND g.user_id=? ORDER BY g.site_id`,
    )
      .bind(now, now, req.workspaceId, req.user.id)
      .all<Grant>();
    const selected = plan ?? edit;
    const grants = selected
      ? results.filter((row) => row.siteId === selected[1])
      : results;
    if (selected && grants.length !== 1) return notFound();
    if (!grants.length) {
      const owner = await env.DB.prepare(
        `SELECT 1 FROM users u WHERE u.id=? AND u.workspace_id=? AND ${verified}`,
      )
        .bind(req.user.id, req.workspaceId)
        .first();
      if (!owner)
        return error(
          'A verified workspace owner is required.',
          403,
          'SITE_OWNER_REQUIRED',
        );
    }
    const canWrite = (await getWorkspaceBillingState(env, req.workspaceId))
      .canMutate;
    if (setup || edit) {
      if (
        !canWrite ||
        (req.method !== 'GET' &&
          !req.headers.get('content-type')?.startsWith('application/json'))
      )
        return forbidden();
      const raw =
        req.method === 'GET'
          ? JSON.stringify({ action: setup ? 'pending' : 'read' })
          : await req.text();
      if (raw.length > 65536) return error('Use a smaller document.', 413);
      let fields: unknown;
      try {
        fields = JSON.parse(raw);
      } catch {
        return error('Invalid JSON.', 400);
      }
      if (!fields || typeof fields !== 'object' || Array.isArray(fields))
        return error('Invalid request.', 400);
      const result = await env.SITE_DIRECTORY.fetch(
        'https://directory.internal/editor',
        {
          method: 'POST',
          redirect: 'error',
          body: JSON.stringify({
            workspace: req.workspaceId,
            scope: edit ? grants[0] : null,
            fields,
          }),
        },
      );
      return new Response(result.body, {
        status: result.status,
        headers: {
          'Content-Type': 'application/json',
          'Cache-Control': 'private, no-store',
        },
      });
    }
    const sites: ManagedSite[] = [];
    for (let i = 0; i < grants.length; i += 20) {
      const batch = grants.slice(i, i + 20);
      const response = await env.SITE_DIRECTORY.fetch(
        'https://directory.internal/sites',
        {
          method: 'POST',
          redirect: 'error',
          body: JSON.stringify(
            batch.map(({ tenantId, siteId, apex }) => ({
              tenantId,
              siteId,
              apex,
            })),
          ),
        },
      );
      if (!response.ok) return unavailable();
      const rows = await response.json<(ManagedSite | null)[]>();
      if (!Array.isArray(rows) || rows.length !== batch.length)
        return unavailable();
      for (const [k, row] of rows.entries()) {
        const grant = batch[k];
        if (row === null) continue;
        if (!hasValidMapping(grant, row)) return unavailable();
        sites.push({
          siteId: grant.siteId,
          apex: grant.apex,
          hosts: row.hosts,
          revisions: row.revisions,
          editor: canWrite ? row.editor : null,
          canPlanDns:
            canWrite && grant.dns === 1 && grant.apex !== 'greenput.com',
          plan:
            grant.hostname && grant.revision
              ? { hostname: grant.hostname, revision: grant.revision }
              : null,
        });
      }
    }
    if (plan)
      return sites.length
        ? await savePlan(req, env, grants[0], sites[0])
        : notFound();
    const response = json({
      data: { sites, canWrite, unresolved: grants.length - sites.length },
    });
    response.headers.set('Cache-Control', 'private, no-store');
    return response;
  } catch {
    return unavailable();
  }
}
