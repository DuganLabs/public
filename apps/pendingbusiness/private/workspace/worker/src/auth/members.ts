/**
 * Invited members of PendingBusiness (card pendingbusiness/T659804).
 *
 * The membership list is the existing members table (0001_init.sql):
 * email UNIQUE, status 'prospect' | 'pending' | 'active'. Only an 'active'
 * member may sign in; 'pending' (invited, not yet accepted), 'prospect' and a
 * missing row (revoked) are refused. Every lookup error fails closed.
 */
import type { Env } from '../env.js';

export const ACTIVE_MEMBER = 'active';

const EMAIL_RX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function normalizeEmail(raw: unknown): string {
  const email = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  return email.length <= 254 && EMAIL_RX.test(email) ? email : '';
}

/** True only when the email has a members row with status 'active'. */
export async function isActiveMember(env: Env, raw: unknown): Promise<boolean> {
  const email = normalizeEmail(raw);
  if (!email) return false;
  try {
    const row = await env.DB.prepare(
      'SELECT status FROM members WHERE email = ? COLLATE NOCASE LIMIT 1',
    )
      .bind(email)
      .first<{ status: string | null }>();
    return row?.status === ACTIVE_MEMBER;
  } catch {
    return false;
  }
}

/**
 * Service-binding API for the hub: POST /internal/invited-member { email }
 * answers { member: boolean }. Reachable only on a *.internal host.
 */
export async function invitedMemberStatus(request: Request, env: Env): Promise<Response> {
  const body = (await request.json().catch(() => null)) as { email?: unknown } | null;
  const member = await isActiveMember(env, body?.email);
  return Response.json({ member }, { headers: { 'cache-control': 'no-store' } });
}
