import type { Env } from '../env';
import {
  publicSiteOrigin,
  tenantDomainForEnvironment,
} from '@greenput/shared/utils';

/**
 * Where the two kinds of share link (GP-008) point.
 *
 * A share link is built HERE, in the action's response, and handed to the
 * contractor — so the origin has to be one a homeowner or an invited
 * teammate can actually open, not the one this request happened to arrive on.
 */

/**
 * Only the canonical portal can receive a team invitation. An Origin header
 * or Pages branch name does not establish where a teammate can sign in.
 * No hosted staging or preview portal has been approved for delivery.
 */
export function appOrigin(env: Pick<Env, 'ENVIRONMENT'>): string | null {
  if (env.ENVIRONMENT === 'production') return 'https://app.greenput.com';
  if (env.ENVIRONMENT === 'development') return 'http://localhost:4200';
  return null;
}

/** The three `workspaces` columns a public site address depends on. */
export interface WorkspaceOriginRow {
  slug?: string | null;
  custom_hostname?: string | null;
  custom_domain_status?: string | null;
}

/**
 * The public origin of a workspace's micro-site (apps/tenant-site), or null
 * when the workspace has no slug and therefore no address. Same three columns
 * and the same active-only custom-domain rule as `tenantOriginFor` in
 * apps/tenant-site/src/render.ts, via the shared helper.
 */
export function tenantOrigin(
  env: Pick<Env, 'ENVIRONMENT'>,
  workspace: WorkspaceOriginRow,
): string | null {
  return publicSiteOrigin(
    {
      slug: workspace.slug,
      customHostname: workspace.custom_hostname,
      customDomainStatus: workspace.custom_domain_status,
    },
    tenantDomainForEnvironment(env.ENVIRONMENT),
  );
}
