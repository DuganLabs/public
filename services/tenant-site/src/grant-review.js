// Private aggregate-only review of a separately configured first-party decision log.
// No profile identifiers, grant values, third-party provider traffic or writes.
import { baseSecurityHeaders, htmlHeaders, withBrand } from '@duganlabs/basenative';
import { bnWorkspaceDirectory, evidencePage } from '@duganlabs/basenative/evidence';
import { html } from '@duganlabs/basenative/escape';
import { canAccessExperience, TENANT_EXPERIENCES } from '@duganlabs/greenput/experiences';
import { resolveExperiencePrincipal } from '@duganlabs/greenput/invitations';
import { activeManifest } from './registration-routes.js';

const restricted = { 'cache-control': 'private, no-store, no-transform',
  'x-robots-tag': 'noindex, nofollow, noarchive', 'referrer-policy': 'no-referrer' };
const empty = (status, extra) => new Response(null, { status,
  headers: { ...baseSecurityHeaders(), ...restricted, ...extra } });

const day = 24 * 60 * 60 * 1000;
const metrics = ['covered', 'issued', 'revoked', 'reads', 'denied', 'throttled', 'repeats', 'after_revoke'];
const count = value => Number.isSafeInteger(value) && value >= 0;

async function activity(env, at) {
  const db = env.GREENPUT_DB;
  const configured = env.TENANT_WORKSPACES;
  if (!db?.prepare || db === env.DB || !configured || typeof configured !== 'object' || Array.isArray(configured)) return null;
  // Use the same trusted source-to-workspace pairing as tenant accounts.
  // No query, cookie, manifest or input from the requesting browser selects a workspace.
  const scope = Object.keys(TENANT_EXPERIENCES).filter(site => Object.hasOwn(configured, site))
    .map(site => [site, configured[site]]);
  if (!scope.length || scope.some(([, id]) => typeof id !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(id))) return null;
  const result = await db.prepare(`WITH requested(source,workspace_id) AS (VALUES ${scope.map(() => '(?,?)').join(',')}),
    covered AS (
      SELECT b.workspace_id FROM consumer_data_businesses b
      JOIN requested m ON m.workspace_id=b.workspace_id AND m.source=b.source
    ),
    recent AS (
      SELECT e.workspace_id,e.action,e.occurred_at,
        CASE WHEN e.action='read' AND EXISTS (
          SELECT 1 FROM consumer_data_events r WHERE r.grant_id=e.grant_id
            AND r.workspace_id=e.workspace_id AND r.action='revoke' AND r.occurred_at<e.occurred_at
        ) THEN 1 END AS after_revoke
      FROM covered c JOIN consumer_data_events e ON e.workspace_id=c.workspace_id
      WHERE e.occurred_at>? AND e.occurred_at<=?
        AND e.action IN ('grant','revoke','read','deny','rate_limit')
    ),
    repeated_denials AS (
      SELECT 1 FROM recent WHERE action='deny'
      GROUP BY workspace_id,CAST(occurred_at / 60000 AS INTEGER) HAVING count(*)>=2
    )
    SELECT (SELECT count(*) FROM covered) AS covered,
      count(CASE WHEN action='grant' THEN 1 END) AS issued,
      count(CASE WHEN action='revoke' THEN 1 END) AS revoked,
      count(CASE WHEN action='read' THEN 1 END) AS reads,
      count(CASE WHEN action='deny' THEN 1 END) AS denied,
      count(CASE WHEN action='rate_limit' THEN 1 END) AS throttled,
      (SELECT count(*) FROM repeated_denials) AS repeats,
      count(after_revoke) AS after_revoke FROM recent`).bind(...scope.flat(), at - day, at).first();
  if (result?.covered !== scope.length || !metrics.every(key => count(result[key]))
    || result.after_revoke > result.reads || result.repeats * 2 > result.denied) return null;
  return result;
}

function summary(data) {
  if (!data) return 'Unknown. The event log or the configured workspace scope could not be verified.';
  if (data.after_revoke) return 'Review the sequence of reads and revocations. Check event times and the access decision.';
  if (data.repeats || data.throttled) return 'Review repeated denials or rate limits. Check for retries and failed authorization checks.';
  if (!data.reads && !data.denied) return 'No access attempts were recorded. Access risk is unknown.';
  return 'No repeated denials, rate limits or reads after a recorded revocation appeared in this window.';
}

export async function grantReviewRoute(request, env, { store, nonce }) {
  const url = new URL(request.url);
  const tenant = TENANT_EXPERIENCES.greenput;
  if (url.origin !== 'https://admin.greenput.com' || url.pathname !== '/grant-review' || url.search ||
      env.ALLOW_PREVIEW_HOST === 'true' || env.GREENPUT_GRANT_REVIEW_ENABLED !== 'true' ||
      tenant.registration !== 'owner-only' || !tenant.capabilities.includes('governance')) return empty(404);
  if (!['GET', 'HEAD'].includes(request.method)) return empty(405, { allow: 'GET, HEAD' });
  if (!store?.getActiveByHostname) return empty(503);
  let principal, manifest;
  try {
    principal = await resolveExperiencePrincipal(request, tenant, { ownerEnv: env, ownerSubject: env.GREENPUT_OWNER_ID });
    if (!principal && !request.headers.get('cookie')?.includes('dl_owner_session=')) return empty(303, { location: '/login?next=%2Fgrant-review' });
    if (!canAccessExperience(tenant, url.hostname, principal) || principal.owner !== true || principal.subject !== env.GREENPUT_OWNER_ID) return empty(403);
    manifest = await activeManifest(store, tenant);
    if (!manifest) return empty(404);
  } catch { return empty(503); }
  const at = Date.now();
  const data = await activity(env, at).catch(() => null);
  const item = (title, key) => ({ title, trailing: data ? String(data[key]) : 'Unknown' });
  const directory = (title, description, items = []) => bnWorkspaceDirectory({ title, description, items, empty: '' });
  const content = html`${directory('Review signals', summary(data), [
    item('Reads after recorded revocation', 'after_revoke'), item('Minutes with repeated denials per workspace', 'repeats'),
    item('Attempts blocked by rate limits', 'throttled'),
  ])}${directory('Recorded decisions', 'Counts reflect events. One grant may be read many times.', [
    item('Authorized reads', 'reads'), item('Denied attempts', 'denied'), item('Grants issued', 'issued'), item('Grants revoked', 'revoked'),
  ])}`;
  const sidebar = html`${directory('Last 24 hours', 'Window ending ' + new Date(at).toISOString().slice(0,16).replace('T',' ') + ' UTC.', [
    item('Mapped first-party workspaces', 'covered'),
  ])}${directory('How to read the signals', 'Two or more denials in the same workspace and UTC minute count once. Each read is checked for an earlier revocation of the same grant in that workspace.')}
  ${directory('Limits of this review', 'Log completeness, causes of denials and behavior outside GreenPut are unknown. A signal calls for review. This page cannot suspend access or change a grant.')}`;
  const brand = withBrand({ brand: manifest.brand, name: manifest.siteName, domain: tenant.domain });
  return new Response(request.method === 'HEAD' ? null : evidencePage(brand, {
    nonce, title: 'Grant activity', context: 'GreenPut · Owner only', path: '/grant-review',
    links: [{ href: '/', label: 'Administration' }], content, sidebar,
  }), { status: data ? 200 : 503, headers: htmlHeaders(nonce, { allowFonts: true, extra: restricted }) });
}
