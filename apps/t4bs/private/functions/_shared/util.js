/* HTTP helpers + auth context for Cloudflare Pages Functions. */

import { d1Users } from "./d1.js";
import { ownerUser } from "./owner-session.js";

export const json = (data, status = 200, extraHeaders = {}) =>
  new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
      ...extraHeaders,
    },
  });

export const error = (message, status = 400, extra = {}, extraHeaders = {}) =>
  json({ error: message, ...extra }, status, extraHeaders);

export async function readJson(request) {
  try { return await request.json(); }
  catch { return {}; }
}

/* The signed-in game user: the shared /owner passkey session, resolved by the
   hub (./owner-session.js, t4bs/T7). null when signed out. */
export async function currentUser(request, env) {
  if (new URL(request.url).hostname === "play.t4bs.com") return env.PLAY_USER ?? null;
  return await ownerUser(request, env);
}

/* ─── Roles ─────────────────────────────────────────────────────
   user.role ∈ {'user','moderator','admin'}
   admin implies moderator. ADMIN_HANDLES is a seed list — when one of
   those handles authenticates and their DB role is below 'admin',
   `seedAdminRole` upgrades them. Set in [vars] in wrangler.toml. */

export function getRole(user)        { return user?.role || "user"; }
export function isAdmin(user)        { return getRole(user) === "admin"; }
export function isModerator(user)    { const r = getRole(user); return r === "admin" || r === "moderator"; }

// Identical scope on the server-rendered page and the client boot path.
// Never expose a game row id or use browser progress as authorization.
export async function publicPlayer(user, env) {
  if (!user?.id) return null;
  const namespace = env.PLAY_USER ? "play-progress:" : "private-progress:";
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(namespace + user.id));
  return {
    progress: Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2, "0")).join(""),
    handle: user.handle,
    role: getRole(user),
    isAdmin: isAdmin(user),
    isModerator: isModerator(user),
  };
}

export function adminHandles(env) {
  return (env.ADMIN_HANDLES || "")
    .split(",")
    .map(s => s.trim().toLowerCase())
    .filter(Boolean);
}

export async function seedAdminRole(env, user) {
  if (!user) return user;
  if (user.role === "admin") return user;
  if (!adminHandles(env).includes(user.handle.toLowerCase())) return user;
  await d1Users(env.DB).setRole(user.id, "admin", "seed:ADMIN_HANDLES");
  return { ...user, role: "admin" };
}

export async function requireUser(request, env) {
  const u = await currentUser(request, env);
  if (!u) return { error: error("auth-required", 401) };
  return { user: u };
}

export async function requireModerator(request, env) {
  const r = await requireUser(request, env);
  if (r.error) return r;
  if (!isModerator(r.user)) return { error: error("moderator-only", 403) };
  return r;
}

export async function requireAdmin(request, env) {
  const r = await requireUser(request, env);
  if (r.error) return r;
  if (!isAdmin(r.user)) return { error: error("admin-only", 403) };
  return r;
}

/* ─── Player identity for the daily ─────────────────────────────────
   Tabs is account-optional, so the daily can't key off a user id alone.
   A signed-in player is `u:<user id>`; everyone else gets a random
   httpOnly id in a long-lived `t4bs_pid` cookie and is `a:<uuid>`.
   Clearing cookies resets the streak — that's the honest trade for not
   forcing an account, and signing in upgrades the key permanently. */

export const PLAYER_COOKIE = "t4bs_pid";

/** @param {Request} request @param {string} name */
export function readCookie(request, name) {
  const raw = request.headers.get("Cookie") || "";
  let value = null;
  for (const part of raw.split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    if (part.slice(0, idx).trim() !== name) continue;
    if (value !== null) return null;
    try { value = decodeURIComponent(part.slice(idx + 1).trim()); }
    catch { return null; }
  }
  return value;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Resolve the stable key this request's daily results hang off.
 * Returns `setCookie` when a fresh anonymous id had to be minted —
 * callers must pass it through to `json(..., { "Set-Cookie": ... })`.
 *
 * @param {Request} request
 * @param {any} env
 * @returns {Promise<{ key: string, setCookie: string | null, user: any }>}
 */
export async function playerIdentity(request, env) {
  let user = null;
  try { user = await currentUser(request, env); } catch { /* signed out or auth unavailable */ }
  if (user?.id) return { key: `u:${user.id}`, setCookie: null, user };

  const existing = readCookie(request, PLAYER_COOKIE);
  if (existing && UUID_RE.test(existing)) return { key: `a:${existing}`, setCookie: null, user };

  const id = crypto.randomUUID();
  // Secure is conditional so `wrangler pages dev` over plain http can
  // still set it; production is https and gets the flag.
  const secure = new URL(request.url).protocol === "https:" ? "; Secure" : "";
  return {
    key: `a:${id}`,
    setCookie: `${PLAYER_COOKIE}=${id}; Path=/; HttpOnly; SameSite=Lax${secure}; Max-Age=${60 * 60 * 24 * 400}`,
    user,
  };
}

/* The visitor's own IANA time zone, which is what decides their day key
   (shared/daily.js). Cloudflare resolves it at the edge from the
   connecting IP and hands it over on `request.cf.timezone`, e.g.
   "America/Los_Angeles" — the same `cf` object functions/api/log.js
   reads `country` from.

   Read from `cf` and from NOWHERE ELSE. Never a query param, never a
   header, never the request body: shared/daily.js's module header
   explains that the daily moved server-side because a client which can
   name its own date can replay the entire catalogue for score, and a
   client which can name its own ZONE can do the same thing one day at a
   time. `cf` is populated by the edge and is not client-settable, which
   is what makes it safe to trust.

   Undefined off Cloudflare — `wrangler pages dev` without --remote, the
   Vite mock in server/mock.js, a unit test — and every consumer falls
   back to shared/daily.js's FALLBACK_ZONE rather than failing. */

/** @param {Request} request @returns {string | undefined} */
export function visitorZone(request) {
  const cf = /** @type {any} */ (request)?.cf;
  const zone = cf && typeof cf.timezone === "string" ? cf.timezone.trim() : "";
  return zone || undefined;       // shared/daily.js resolveZone() validates it
}
