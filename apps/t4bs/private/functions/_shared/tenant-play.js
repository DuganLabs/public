// play.t4bs.com is an invitation-only surface. Keep the existing Pages
// renderer, game engine, asset pipeline and daily database. The GreenPut
// Worker owns identity, passkeys and the live membership check.
import { gameUserFor } from "./owner-session.js";
import { onRequestGet as catalogue } from "../api/admin/catalogue.js";
import { onRequestGet as schedule, onRequestPut as pin } from "../api/admin/schedule.js";
import { onRequestGet as stats } from "../api/admin/stats.js";
import { onRequestPost as createPuzzle } from "../api/admin/puzzles.js";
import { onRequestPatch as updatePuzzle } from "../api/admin/puzzles/[id].js";
import { onRequestGet as moderate } from "../api/moderate/catalogue.js";
import { onRequestPost as decide } from "../api/moderate/decide.js";
import { onRequestGet as decided } from "../api/moderate/decided.js";
import { onRequestGet as pending } from "../api/moderate/pending.js";
import { onRequestPost as promote } from "../api/moderate/promote.js";
import { onRequestGet as users } from "../api/moderate/users.js";
import { onRequestGet as me } from "../api/auth/me.js";
import { onRequestGet as daily } from "../api/daily.js";
import { onRequestGet as puzzles } from "../api/puzzles.js";
import { onRequestPost as start } from "../api/session.js";
import { onRequestGet as resume } from "../api/session/[id].js";
import { onRequestPost as guess } from "../api/guess.js";
import { onRequestPost as cascade } from "../api/cascade.js";
import { onRequestPost as allin } from "../api/allin.js";
import { onRequestPost as submit } from "../api/submit.js";
import { onRequestPost as share } from "../api/share-cards.js";
import { onRequestGet as sharePage } from "../s/[id].js";

const origin = "https://play.t4bs.com";
const issuer = "https://account.greenput.com";
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const management = new Map([
  ["GET /api/admin/catalogue", catalogue], ["GET /api/admin/schedule", schedule],
  ["PUT /api/admin/schedule", pin], ["GET /api/admin/stats", stats], ["POST /api/admin/puzzles", createPuzzle],
  ["GET /api/moderate/catalogue", moderate], ["GET /api/moderate/users", users],
  ["GET /api/moderate/pending", pending], ["GET /api/moderate/decided", decided],
  ["POST /api/moderate/decide", decide], ["POST /api/moderate/promote", promote],
]);
const endpoints = new Map([
  ["GET /api/auth/me", me], ["GET /api/daily", daily], ["GET /api/puzzles", puzzles],
  ["POST /api/session", start], ["POST /api/guess", guess], ["POST /api/cascade", cascade],
  ["POST /api/allin", allin], ["POST /api/submit", submit], ["POST /api/share-cards", share],
]);

function protect(response) {
  const headers = new Headers(response.headers);
  headers.set("cache-control", "private, no-store, no-transform");
  headers.set("referrer-policy", "same-origin");
  headers.set("x-robots-tag", "noindex, nofollow, noarchive");
  return new Response(response.body, { status: response.status, headers });
}
const deny = status => protect(new Response(null, { status }));

export async function tenantPlay(ctx, render) {
  const { request, env } = ctx;
  const url = new URL(request.url);
  const path = url.pathname;
  if (url.origin !== origin) return deny(403);
  if (!env.OWNER?.fetch) return deny(503);
  const read = ["GET", "HEAD"].includes(request.method);
  const claim = path === "/api/session/claim";
  const update = path.startsWith("/api/admin/") && ["PATCH", "PUT"].includes(request.method);
  if (!read && ((!update && request.method !== "POST") || request.headers.get("origin") !== (claim ? issuer : origin))) {
    return deny(403);
  }
  // Only the session exchange and the shared passkey ceremony run before
  // authentication. Forward them through the service binding, never HTTP.
  if (read && ["/favicon.svg", "/favicon.ico", "/favicon-light.png", "/favicon-dark.png", "/apple-touch-icon.png", "/_bn/fonts/alata-latin.woff2", "/_bn/fonts/instrument-sans-latin-variable.woff2", "/_bn/fonts/red-hat-mono-latin-variable.woff2", "/_bn/fonts/OFL.txt"].includes(path)) return protect(await render(ctx));
  if ((read && path === "/signed-out") || claim || ["/api/session/logout", "/api/session/current", "/owner/login", "/owner/logout",
    "/owner/api/auth/login/options", "/owner/api/auth/login/verify"].includes(path)) {
    return protect(await env.OWNER.fetch(request));
  }
  if (read && path === "/login") return protect(Response.redirect(issuer + "/join/t4bs", 303));
  if (path === "/api/log") return deny(404);
  const cookie = (request.headers.get("cookie") || "").split(";").map(p => p.trim())
    .filter(p => p.startsWith("dl_owner_session=") || p.startsWith("__Host-gp-tenant=")).join("; ");
  const check = await env.OWNER.fetch(origin + "/api/play/access", { headers: { cookie } });
  if (!check.ok) {
    if (check.status === 403 && read && path === "/") return protect(Response.redirect(issuer + "/join/t4bs", 303));
    return deny(check.status === 403 ? 403 : 503);
  }
  const access = await check.json();
  let user;
  if (access.access === "owner") {
    user = await gameUserFor({ role: "owner", primary: true }, env);
  } else if (access.access === "player" && typeof access.player === "string" && uuid.test(access.player)) {
    // No profile copy or automatic moderator grant. Keep the private game
    // handle namespace separate from verified GreenPut invitation claims.
    user = { id: "gp_" + access.player, handle: "player_" + access.player.slice(0, 12).replace("-", ""), role: "user" };
  }
  if (!user) return deny(403);
  const scoped = { ...ctx, env: { ...env, PLAY_USER: user, PUBLIC_ORIGIN: origin } };
  if (/^\/(?:api\/)?(?:admin|moderate)(?:\/|$)/i.test(path)) {
    if (user.role !== "admin") return deny(403);
    if (path.startsWith("/api/")) {
      const edit = /^\/api\/admin\/puzzles\/(\d+)$/.exec(path);
      if (edit && request.method === "PATCH") {
        return protect(await updatePuzzle({ ...scoped, params: { id: edit[1] } }));
      }
      const handler = management.get(request.method + " " + path);
      return handler ? protect(await handler(scoped)) : deny(404);
    }
  }
  if (path.startsWith("/api/")) {
    const id = path.slice("/api/session/".length);
    if (read && path.startsWith("/api/session/") && uuid.test(id)) {
      return protect(await resume({ ...scoped, params: { id } }));
    }
    const handler = endpoints.get(request.method + " " + path);
    if (!handler) return deny(404);
    return protect(await handler(scoped));
  }
  if (!read) return deny(405);
  // Do not permit the optional legacy SPA entry to bypass the signed-in SSR view.
  if (url.searchParams.has("legacy")) return deny(404);
  // Pages next() restores the legacy host environment. Render the signed-in
  // share here so canonical and score image links stay on the play origin.
  const landing = /^\/s\/([^/]+)\/?$/.exec(path);
  if (landing) {
    const page = await sharePage({ ...scoped, params: { id: landing[1] } });
    return protect(request.method === "HEAD" ? new Response(null, page) : page);
  }
  const scoreImage = /^\/og\/score\/([a-z0-9]{4,16}(?:\.png)?)$/i.exec(path);
  if (scoreImage) {
    const { onRequestGet } = await import("../og/score/[id].js");
    const page = await onRequestGet({ ...scoped, params: { id: scoreImage[1] } });
    return protect(request.method === "HEAD" ? new Response(null, page) : page);
  }
  return protect(await render(scoped));
}
