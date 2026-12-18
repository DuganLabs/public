/**
 * The shared /owner passkey session (brief F5, card pendingbusiness/T7).
 *
 * PendingBusiness has one sign-in: the BaseNative owner login at
 * private.pendingbusiness.com/owner/login (rpId pendingbusiness.com), served
 * by the dl-pendingbusiness Worker next to this app. It sets the
 * dl_owner_session cookie (HttpOnly, Path=/) on this same host, so every
 * request here carries it. This Worker never sees OWNER_AUTH_SECRET: it asks
 * the hub, through the OWNER service binding, who the cookie belongs to. The
 * hub answers with requireOwner() for the original method, so a read-only
 * test owner (svc-test-owner) resolves on GET/HEAD and is refused on writes.
 *
 * The app's own pb_auth cookie, /login page and passkey ceremony are retired.
 */
import type { Env } from '../env.js';

export const OWNER_SESSION_COOKIE = 'dl_owner_session';
export const OWNER_LOGIN_PATH = '/owner/login';
export const OWNER_LOGOUT_PATH = '/owner/logout';
export const OWNER_SETUP_PATH = '/owner/owner-setup';
/** Retired app session cookie; cleared on /login and logout. */
export const RETIRED_COOKIE = 'pb_auth';

const PROBE_URL = 'https://owner.internal/internal/owner-session';
const HAS_SESSION = new RegExp('(?:^|;\\s*)' + OWNER_SESSION_COOKIE + '=');

export interface OwnerIdentity {
  email: string;
  role: 'owner' | 'reader' | 'member';
  /** True for the first OWNER_EMAILS entry: the owner the seeded admin row belongs to. */
  primary: boolean;
}

/** Who the shared owner session on this request belongs to, or null (no cookie, bad cookie, hub down). */
export async function ownerIdentity(request: Request, env: Env): Promise<OwnerIdentity | null> {
  const cookie = request.headers.get('cookie') ?? '';
  if (!env.OWNER || typeof env.OWNER.fetch !== 'function' || !HAS_SESSION.test(cookie)) return null;
  try {
    const res = await env.OWNER.fetch(PROBE_URL, {
      headers: { cookie, 'x-owner-method': request.method },
    });
    if (!res.ok) return null;
    const body = (await res.json()) as Partial<OwnerIdentity>;
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    // 'member': an active invited member (T659804); the hub only answers that on this app's probe.
    if (!email || (body.role !== 'owner' && body.role !== 'reader' && body.role !== 'member')) {
      return null;
    }
    return { email, role: body.role, primary: body.primary === true };
  } catch {
    return null;
  }
}

/** Same rule as the shared login's own next= check: a same-origin path only. */
export function safeNext(path: string | null | undefined): string {
  const p = String(path ?? '');
  if (!p.startsWith('/') || p.startsWith('//') || p.includes('\\') || p.includes(':')) return '';
  if (/%2f|%5c/i.test(p) || p.startsWith(OWNER_LOGIN_PATH)) return '';
  return p;
}

/** The shared login URL for this host, carrying the return path. */
export function ownerLoginUrl(request: Request, next: string): string {
  const target = new URL(OWNER_LOGIN_PATH, request.url);
  const back = safeNext(next);
  if (back) target.searchParams.set('next', back);
  return target.toString();
}

/** Expire the retired pb_auth cookie so no browser keeps sending it. */
export function clearRetiredCookie(headers: Headers): Headers {
  headers.append(
    'Set-Cookie',
    RETIRED_COOKIE + '=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax',
  );
  return headers;
}
