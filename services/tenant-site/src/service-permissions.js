// HiPower is a tenant account. The authenticated owner, business mapping and
// existing customer link determine scope. An estimate is only a return path.
import { bnWorkspace, htmlHeaders } from '@duganlabs/basenative';
import { canAccessExperience } from '@duganlabs/greenput/experiences';
import { createGovernance } from '@duganlabs/greenput/governance';
import { TenantRequestError } from '@duganlabs/greenput/tenant-request';
import { accountRelationships } from '../../../libs/greenput/src/account-relationships.js';
import { applyPermission, formStamp, permissionError } from '../../../libs/greenput/src/account-status.js';
import { address } from '../../../libs/greenput/src/portal-session.js';
import { requestAccountConfigured } from './service-estimates.js';
import { serviceCustomer } from './service-request-store.js';

const origin = 'https://account.hipowerinc.com';
const cookie = '__Host-service-permission';
const extra = { 'cache-control': 'private, no-store, no-transform',
  'x-robots-tag': 'noindex, nofollow, noarchive', 'referrer-policy': 'same-origin' };
const fail = status => new Response(null, { status, headers: extra });

export async function servicePermissionsPage(request, env, { tenant, registry, identity, entry, manifest, nonce }) {
  const url = new URL(request.url);
  if (url.origin !== origin || !requestAccountConfigured(env, registry, tenant)
      || entry?.slug !== tenant.siteId || entry.tenantId !== entry.config?.tenantId
      || !['/', '/actions'].includes(url.pathname)) return fail(404);
  const action = url.pathname === '/actions';
  if (action ? request.method !== 'POST' : !['GET', 'HEAD'].includes(request.method)) return fail(405);
  if (!canAccessExperience(tenant, url.hostname, identity) || identity.owner !== true
      || identity.subject !== env.GREENPUT_OWNER_ID) return fail(403);

  const resume = /^\?estimate=([a-z][a-z0-9-]{0,63}\/[a-f0-9]{64})$/.exec(url.search);
  const query = resume ? resume[0] : '';
  try {
    const db = env.GREENPUT_DB;
    const who = await serviceCustomer(env, entry, identity);
    const { consumer_id: consumerId, workspace_id: workspaceId, email_verified_at: verifiedAt } = who;
    const person = await db.prepare('SELECT email, email_verified_at FROM consumer_accounts WHERE id=? AND email_verified_at=?')
      .bind(consumerId, verifiedAt).first();
    if (!address(person?.email)) return fail(403);
    const binding = [person.email, workspaceId, who.tenant_id, who.contractor_id, who.link_id, who.customer_id];
    const service = createGovernance({ db, leads: env.LEADS });
    let status = 200, error, invalidPolicy;
    if (action) {
      try {
        const response = await applyPermission(request, service, consumerId, person, { origin, cookie, binding, workspaceId, relationship: who });
        response.headers.set('location', '/' + query);
        return response;
      } catch (err) {
        if (err instanceof TenantRequestError || ![400, 403, 404].includes(err.status)) throw err;
        status = err.status;
        invalidPolicy = err.policyId;
        error = permissionError(err);
      }
    }

    const overview = await service.account({ consumerId, workspaceId, verifiedIdentity: person }).overview();
    // The overview joins several records. Do not render it after a relink.
    const current = await serviceCustomer(env, entry, identity);
    if (current.link_id !== who.link_id || current.customer_id !== who.customer_id
        || current.email_verified_at !== verifiedAt || current.contractor_id !== who.contractor_id) return fail(403);
    const token = crypto.randomUUID();
    const parts = accountRelationships(overview, { token, invalidPolicy, action: '/actions' + query });
    const body = bnWorkspace({ manifest, nonce, privateApp: true, context: 'HiPowerInc', title: 'Your account',
      links: [
        ...(resume ? [{ href: '/requests/estimate/' + resume[1], label: 'Return to estimate' }] : []),
        { href: '/requests', label: 'Service requests' }, { href: '/logout', label: 'Sign out' },
      ], ...parts, error });
    const headers = new Headers(htmlHeaders(nonce, { extra }));
    headers.set('set-cookie', cookie + '=' + await formStamp(token, consumerId, verifiedAt, binding)
      + '; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=900');
    return new Response(request.method === 'HEAD' ? null : body, { status, headers });
  } catch (err) {
    return fail([400, 403, 404, 413, 415].includes(err.status) ? err.status : 503);
  }
}
