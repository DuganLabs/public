/**
 * The one place the worker answers "who is calling?".
 *
 * Every route that reads or writes per-user rows resolves the caller through
 * `sessionUser` / `sessionUserId` and binds that id into its SQL. Nothing
 * else may decide which user's data a request touches — there is no owner
 * constant, no default user, and no fallback to "user 1". A request without a
 * resolvable session gets `authRequired()` (401) from the route itself, on top
 * of the `requireAuth` middleware, so a handler can never run unscoped even if
 * the middleware's public-prefix list drifts.
 *
 * The session is the shared /owner passkey session (./owner-session.ts, brief
 * F5). Its email maps to a users row: the row with that email; else, for the
 * primary owner, the seeded admin row (ADMIN_HANDLES), whose email may still
 * be a placeholder; else a fresh row for that signed-in owner or read-only
 * test owner (the hub's OWNER_EMAILS / TEST_OWNER_EMAILS allowlists are the
 * only way in). The retired pb_auth cookie is never read.
 *
 * The lookup is memoised per `Request` (WeakMap) so the middleware and the
 * handler share a single round-trip.
 */
import type { Env } from '../env.js';
import { ownerIdentity, type OwnerIdentity } from './owner-session.js';
import { isActiveMember } from './members.js';

export interface SessionUser {
  id: number;
  handle: string;
  role: 'user' | 'moderator' | 'admin';
}

const resolved = new WeakMap<Request, Promise<SessionUser | null>>();

export function sessionUser(request: Request, env: Env): Promise<SessionUser | null> {
  let pending = resolved.get(request);
  if (!pending) {
    pending = lookup(request, env);
    resolved.set(request, pending);
  }
  return pending;
}

export async function sessionUserId(request: Request, env: Env): Promise<number | null> {
  const user = await sessionUser(request, env);
  return user ? user.id : null;
}

/** Consistent 401 envelope for PB-authored routes. */
export function authRequired(): Response {
  return Response.json(
    { error: { code: 'AUTH_REQUIRED', message: 'Sign in required.' } },
    { status: 401 },
  );
}

async function lookup(request: Request, env: Env): Promise<SessionUser | null> {
  const who = await ownerIdentity(request, env);
  if (!who) return null;
  return appUserFor(who, env);
}

interface UserRow {
  id: number;
  handle: string | null;
  role: string | null;
}

/** The users row a verified owner identity signs in as (see the header comment). */
export async function appUserFor(who: OwnerIdentity, env: Env): Promise<SessionUser | null> {
  const byEmail = await env.DB.prepare(
    'SELECT id, handle, role FROM users WHERE email = ? COLLATE NOCASE ORDER BY id LIMIT 1',
  )
    .bind(who.email)
    .first<UserRow>();

  // An invited member (T659804) signs in only as the users row carrying their own
  // email, never the seeded admin row and never a new row, and only while their
  // members row is still 'active' (re-checked here, so a revoke ends access even
  // if the hub answer were stale). A member is always the plain 'user' role.
  if (who.role === 'member') {
    if (!byEmail || !(await isActiveMember(env, who.email))) return null;
    return toSessionUser(byEmail, who);
  }

  if (byEmail) return toSessionUser(byEmail, who);

  if (who.primary && who.role === 'owner') {
    const handles = String(env.ADMIN_HANDLES ?? '')
      .split(',')
      .map(h => h.trim().toLowerCase())
      .filter(Boolean);
    if (handles.length) {
      const admin = await env.DB.prepare(
        'SELECT id, handle, role FROM users WHERE lower(handle) IN (' +
          handles.map(() => '?').join(', ') +
          ') ORDER BY id LIMIT 1',
      )
        .bind(...handles)
        .first<UserRow>();
      if (admin) return toSessionUser(admin, who);
    }
  }

  // The read-only test owner (svc-test-owner) never writes: with no row of its own
  // it is not signed in to the app (normal signed-out view). It may still read the
  // row that carries its own email, above.
  if (who.role !== 'owner') return null;

  // A signed-in owner with no row yet (a fresh database, or a second owner email):
  // give them their own empty row, so they never see anyone else's data. users.email
  // is UNIQUE (0001_init.sql), which ON CONFLICT(email) relies on.
  const created = await env.DB.prepare(
    "INSERT INTO users (email, display_name, filing_status, state) VALUES (?, ?, 'single', 'CA') " +
      'ON CONFLICT(email) DO UPDATE SET email = excluded.email RETURNING id, handle, role',
  )
    .bind(who.email, 'Owner')
    .first<UserRow>();
  return created ? toSessionUser(created, who) : null;
}

function toSessionUser(row: UserRow, who: OwnerIdentity): SessionUser | null {
  const id = Number(row.id);
  if (!Number.isInteger(id) || id <= 0) return null;
  const role =
    who.role === 'reader' || who.role === 'member'
      ? 'user'
      : row.role === 'admin' || row.role === 'moderator'
        ? row.role
        : 'user';
  return { id, handle: row.handle ?? '', role };
}
