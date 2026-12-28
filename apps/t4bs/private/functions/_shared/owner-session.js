/* Shared owner sign-in for the game (t4bs/T7, brief pendingbusiness/F5).

   private.t4bs.com has one sign-in: the shared BaseNative passkey login the
   gp-tenant-site Worker serves at /owner/login. It sets dl_owner_session (Path=/) on
   this host, but only the hub holds OWNER_AUTH_SECRET, so the game asks the hub
   who the cookie belongs to over the OWNER service binding
   (libs/basenative/src/auth/session-probe.js). The game's own passkey modal,
   /api/auth/login-*, /api/auth/register-* and its t4bs session cookie are
   retired; the hub reads the game's existing passkeys from tabs-db itself
   (services/tenant-site/src/game-passkeys.js), so they keep working.

   Mapping a hub identity to a game user (users rows have a handle, no email):
     - the primary owner (first OWNER_EMAILS entry) is the first ADMIN_HANDLES
       handle ("wmd"): that row, or, only if it is missing, a new one; the
       ADMIN_HANDLES seed then keeps it admin;
     - the read-only test owner (role "reader") and any other owner are not a
       game user: they see the player view and NEVER cause a users write;
     - no cookie, a refused probe, a missing binding or any error: signed out.
   Fail closed: a hub that is not deployed yet (deploy order) just reads as
   signed out until it is. */

import { d1Users } from "./d1.js";

export const OWNER_COOKIE = "dl_owner_session";
export const OWNER_PROBE_URL = "https://hub.internal/internal/owner-session";
const PRIVATE_ORIGIN = "https://private.t4bs.com";

// Pages previews and aliases have no owner authority. Play has its own
// service check. Keep unrelated browser credentials out of the hub probe.
/** @param {Request} request */
function ownerCookie(request) {
  if (new URL(request.url).origin !== PRIVATE_ORIGIN) return null;
  if (!["GET", "HEAD"].includes(request.method) && request.headers.get("Origin") !== PRIVATE_ORIGIN) return null;
  const cookies = (request.headers.get("Cookie") || "").split(";")
    .map(part => part.trim()).filter(part => part.startsWith(OWNER_COOKIE + "="));
  return cookies.length === 1 && cookies[0] !== OWNER_COOKIE + "=" ? cookies[0] : null;
}

/**
 * Ask the hub who this request's dl_owner_session belongs to.
 * @param {Request} request
 * @param {any} env
 * @returns {Promise<{ email: string, role: "owner" | "reader", primary: boolean } | null>}
 */
export async function probeOwner(request, env) {
  const cookie = ownerCookie(request);
  if (!env?.OWNER?.fetch || !cookie) return null;
  try {
    const res = await env.OWNER.fetch(OWNER_PROBE_URL, {
      headers: {
        cookie,
        "x-owner-method": request.method,
      },
    });
    if (!res.ok) return null;
    const body = await res.json();
    if (!body || body.ok !== true || typeof body.email !== "string" || !body.email.trim()) return null;
    // Allow-list, like PendingBusiness: only the known roles count; a missing or
    // new role is signed out (fail closed).
    if (body.role !== "owner" && body.role !== "reader") return null;
    return {
      email: body.email.trim().toLowerCase(),
      role: body.role,
      primary: body.primary === true,
    };
  } catch {
    return null;
  }
}

/** @param {any} env @returns {string} */
function ownerHandle(env) {
  return String(env?.ADMIN_HANDLES || "").split(",").map((s) => s.trim().toLowerCase()).find(Boolean) || "";
}

/**
 * The game user a hub identity is, or null. Only the primary owner can cause a
 * write (creating the missing owner row, or seeding its admin role).
 * @param {{ email: string, role: string, primary: boolean } | null} who
 * @param {any} env
 */
export async function gameUserFor(who, env) {
  if (!who || who.role !== "owner" || who.primary !== true) return null;
  const handle = ownerHandle(env);
  if (!handle || !env?.DB) return null;
  const users = d1Users(env.DB);
  let user = await users.getByHandle(handle);
  if (!user) {
    await users.create({ id: crypto.randomUUID(), handle });
    user = await users.getByHandle(handle);
    if (!user) return null;
  }
  if (user.role !== "admin") {
    await users.setRole(user.id, "admin", "seed:ADMIN_HANDLES");
    user = { ...user, role: "admin" };
  }
  return user;
}

/** @param {Request} request @param {any} env */
export async function ownerUser(request, env) {
  try {
    return await gameUserFor(await probeOwner(request, env), env);
  } catch {
    return null; // a database error after the probe reads as signed out, not a 500
  }
}

/** Same-origin path to come back to after signing in, or "/". @param {string | null | undefined} next */
export function safeNext(next) {
  const n = String(next || "");
  if (!n.startsWith("/") || n.startsWith("//") || n.includes("\\") || n.includes(":") || /%2f|%5c/i.test(n)) return "/";
  // Reject control characters before browser URL normalization and prevent
  // both the old and the mounted login from becoming a return destination.
  if (Array.from(n).some(c => c.charCodeAt(0) < 32)) return "/";
  const path = new URL(n, PRIVATE_ORIGIN).pathname;
  if (/^\/(?:owner\/)?login(?:\/|$)/.test(path)) return "/";
  return n;
}

/** Where the shared login lives on this host, coming back to next. @param {string | null | undefined} next */
export function ownerLoginUrl(next) {
  return "/owner/login?next=" + encodeURIComponent(safeNext(next));
}
