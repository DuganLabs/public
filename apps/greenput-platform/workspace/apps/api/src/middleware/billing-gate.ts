import { IRequest } from 'itty-router';
import type { Env } from '../env';
import type { SessionRequest } from './auth';
import { appOrigin } from '../lib/origins';
import { error } from '../lib/response';
import { getWorkspaceBillingState, markTrialExpired } from '../lib/billing';

// An internal QA approval is narrow, temporary and bound to an existing
// verified owner. It never makes canMutate true, or covers a provider call.
type Approval = NonNullable<Env['INTERNAL_QA_BRANDING']>;
const approved = new WeakMap<Request, Approval>();
export const brandingApproval = (request: Request) => approved.get(request);

export const qaOwnerCondition = `AND role='owner' AND email_verified_at IN
  (date(email_verified_at),datetime(email_verified_at),strftime('%Y-%m-%dT%H:%M:%SZ',email_verified_at),
   strftime('%Y-%m-%dT%H:%M:%fZ',email_verified_at))
  AND julianday(email_verified_at)<=julianday('now')
  AND EXISTS (SELECT 1 FROM workspaces w WHERE w.id=users.workspace_id AND w.slug=? AND w.slug<>'demo'
    AND w.billing_status='trial_expired' AND w.stripe_customer_id IS NULL AND w.stripe_account_id IS NULL
    AND NOT EXISTS (SELECT 1 FROM subscriptions s WHERE s.workspace_id=w.id))
  AND ?>unixepoch('subsec')*1000`;

export async function qaBrandingAccess(req: SessionRequest, env: Env) {
  const q = env.INTERNAL_QA_BRANDING;
  const origin = appOrigin(env);
  if (
    !q ||
    !origin ||
    req.headers.get('origin') !== origin ||
    req.headers.has('authorization') ||
    !req.user?.id ||
    req.user.role !== 'owner' ||
    req.user.id !== q.ownerId ||
    !req.workspaceId ||
    req.workspaceId !== q.workspaceId ||
    req.user.workspaceId !== q.workspaceId ||
    typeof q.slug !== 'string' ||
    !/^[a-z0-9-]{2,63}$/.test(q.slug) ||
    typeof q.approvalId !== 'string' ||
    !/^[a-zA-Z0-9_-]{1,64}$/.test(q.approvalId) ||
    !Number.isSafeInteger(q.expiresAt) ||
    q.expiresAt <= Date.now()
  )
    return;
  const row = await env.DB.prepare(
    `SELECT 1 FROM users WHERE workspace_id=? AND id=? ${qaOwnerCondition}`,
  )
    .bind(q.workspaceId, q.ownerId, q.slug, q.expiresAt)
    .first();
  if (row) return q;
}

/**
 * Methods that perform mutations and therefore consume billable capacity.
 * Reads (GET, HEAD, OPTIONS) pass through even on expired trials so the
 * contractor can still see their own data and pay to reactivate.
 */
const MUTATION_METHODS = new Set(['POST', 'PATCH', 'PUT', 'DELETE']);

/**
 * Path prefixes always allowed regardless of billing state. Lets a user with
 * an expired trial still pay (billing/payments) or update their workspace
 * profile (workspace) so they can reactivate.
 */
const ALWAYS_ALLOWED_PREFIXES = [
  '/api/billing/',
  '/api/payments/',
  '/api/workspace',
  '/api/auth/',
  '/api/admin/',
  '/api/monitoring/',
  '/api/health',
  '/api/public/',
  '/api/portal/',
  '/api/notifications',
];

/**
 * Block mutating requests when the workspace's billing state forbids new work
 * (trial expired, past due, canceled). Returns 402 Payment Required with a
 * machine-readable code so the SPA can route the user to the upgrade flow.
 *
 * Reads pass through. Allow-listed paths pass through. Active + trialing
 * workspaces pass through.
 */
export async function requireBillingActive(
  req: IRequest,
  env: Env,
): Promise<Response | void> {
  const method = (req as unknown as Request).method;
  if (!MUTATION_METHODS.has(method)) return;

  const url = new URL(req.url);
  for (const prefix of ALWAYS_ALLOWED_PREFIXES) {
    if (url.pathname.startsWith(prefix)) return;
  }

  const workspaceId = (req as unknown as { workspaceId?: string }).workspaceId;
  if (workspaceId === undefined) return; // requireAuth will reject if needed

  const state = await getWorkspaceBillingState(env, workspaceId);
  if (state.canMutate) return;

  const request = req as unknown as SessionRequest;
  if (
    state.billingStatus === 'trial_expired' &&
    method === 'PATCH' &&
    url.pathname === '/api/branding' &&
    !url.search &&
    env.INTERNAL_QA_BRANDING?.workspaceId === workspaceId
  ) {
    const approval = await qaBrandingAccess(request, env);
    if (approval) {
      approved.set(request, approval);
      return;
    }
    return error(
      'Internal branding requires a current approval and verified workspace owner.',
      402,
      'QA_BRANDING_REQUIRED',
    );
  }

  // Persist auto-detected expiry so the next read agrees.
  if (state.billingStatus === 'trial_expired') {
    await markTrialExpired(env, workspaceId);
  }

  return error(
    `Billing is ${state.billingStatus.replace('_', ' ')}. Add a payment method to continue.`,
    402,
    `BILLING_${state.billingStatus.toUpperCase()}`,
  );
}
