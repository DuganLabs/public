import type { D1Database } from '@cloudflare/workers-types';
import {
  listPublishedFlows,
  loadFlow,
  type D1Like,
  type LoadedFlow,
} from '@greenput/shared/pricing';
import {
  isDemoWorkspaceSlug,
  OUTSTANDING_LEAD_FEES_SQL,
  resolveLeadRate,
} from '@greenput/shared/models';
import { minutesOfDay, SLOT_GRID_MINUTES } from '@greenput/shared/scheduling';
import { loadBookingPolicy, type BookingPolicy } from './booking';

const PUBLIC_SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
function hasBookingWindow(policy: BookingPolicy): boolean {
  return policy.week.some(({ isOpen, opensAt, closesAt }) => {
    if (!isOpen || !opensAt || !closesAt) return false;
    try {
      const first =
        Math.ceil(minutesOfDay(opensAt) / SLOT_GRID_MINUTES) *
        SLOT_GRID_MINUTES;
      return (
        first + SLOT_GRID_MINUTES + policy.travelBufferMinutes <=
        minutesOfDay(closesAt)
      );
    } catch (error) {
      if (error instanceof RangeError) return false;
      throw error;
    }
  });
}

export interface PublicService {
  id: string;
  slug: string;
  vertical: string;
  name: string;
  description: string;
}

function publicName(name: string, slug: string, vertical: string): boolean {
  return (
    name.length > 0 &&
    name !== slug &&
    name !== vertical &&
    /\p{L}/u.test(name) &&
    !/[<>_\p{Cc}]/u.test(name)
  );
}

/**
 * The legacy storefront can offer only its workspace's own enabled definitions.
 * The pricing store excludes reserved managed slugs even when a revision is
 * staged or withdrawn. Managed publications use their separately governed
 * customer entry point. A platform fallback template grants neither scope.
 */
export async function publicServices(
  db: D1Database,
  workspaceId: string,
  slug?: string,
): Promise<PublicService[]> {
  const store = db as unknown as D1Like;
  const rows = (
    await listPublishedFlows(store, workspaceId, { workspaceOnly: true })
  ).filter(
    (row) =>
      row.workspace_id === workspaceId &&
      (!slug || slug === row.slug) &&
      PUBLIC_SLUG.test(row.slug) &&
      publicName(row.name.trim(), row.slug, row.vertical) &&
      (resolveLeadRate(row.slug) || resolveLeadRate(row.vertical)),
  );
  if (!rows.length) return [];

  const [policy, workspace] = await Promise.all([
    loadBookingPolicy(db, workspaceId),
    db
      .prepare(
        `SELECT w.slug, w.billing_status, w.stripe_customer_id
       FROM workspaces w WHERE w.id = ?
       AND EXISTS (SELECT 1 FROM users u WHERE u.workspace_id = w.id AND u.role = 'owner')`,
      )
      .bind(workspaceId)
      .first<{
        slug: string;
        billing_status: string;
        stripe_customer_id: string | null;
      }>(),
  ]);
  if (
    !workspace ||
    !policy ||
    policy.leadHours < 0 ||
    policy.leadHours >= policy.horizonDays * 24 ||
    policy.travelBufferMinutes < 0 ||
    !hasBookingWindow(policy)
  ) {
    return [];
  }
  try {
    new Intl.DateTimeFormat('en', { timeZone: policy.timezone });
  } catch (error) {
    if (error instanceof RangeError) return [];
    throw error;
  }
  if (!isDemoWorkspaceSlug(workspace.slug)) {
    if (
      workspace.billing_status !== 'active' ||
      !workspace.stripe_customer_id?.trim()
    )
      return [];
    const outstanding = await db
      .prepare(OUTSTANDING_LEAD_FEES_SQL)
      .bind(workspaceId, workspaceId)
      .first<{ n: number }>();
    if (outstanding?.n !== 0) return [];
  }

  const unique = new Map<string, PublicService>();
  for (const row of rows) {
    unique.set(row.id, {
      id: row.id,
      slug: row.slug,
      name: row.name.trim(),
      description: row.description.trim(),
      vertical: row.vertical,
    });
  }
  return [...unique.values()];
}

export async function loadPublicService(
  db: D1Database,
  workspaceId: string,
  slug: string,
): Promise<LoadedFlow | null> {
  if (!PUBLIC_SLUG.test(slug)) return null;
  const [service] = await publicServices(db, workspaceId, slug);
  if (!service) return null;
  const store = db as unknown as D1Like;
  const flow = await loadFlow(store, workspaceId, slug, {
    workspaceOnly: true,
  });
  if (
    !flow ||
    flow.fsm.id !== service.id ||
    flow.fsm.workspace_id !== workspaceId ||
    flow.version.fsm_id !== service.id ||
    flow.machine?.slug !== service.slug ||
    flow.machine.vertical !== service.vertical
  )
    return null;
  return flow;
}
