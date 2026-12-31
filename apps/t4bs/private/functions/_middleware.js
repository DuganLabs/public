/* Top-level middleware: BaseNative SSR dispatch (default) + ?legacy=1
   escape + response hardening.

   The hardening headers come from @basenative/middleware's
   securityHeaders() via ./_shared/security.js, which is where the
   policy and the reasoning behind each source live. This file only
   decides what gets rendered; it no longer hand-rolls a header set. */

import { gameRouting } from "../src/bn/private-routing.js";
import { shouldRenderSsr } from "../src/bn/route-table.js";
import { renderSsr } from "./_shared/ssr.js";
import { harden } from "./_shared/security.js";
import { tenantPlay } from "./_shared/tenant-play.js";
import { ownerLoginUrl, probeOwner } from "./_shared/owner-session.js";

export const onRequest = async (ctx) => {
  if (new URL(ctx.request.url).hostname !== "play.t4bs.com") return renderRequest(ctx);
  try {
    const response = await tenantPlay(ctx, renderRequest);
    // The passkey form carries a nonce-bound script policy from the Worker.
    return response.headers.has("content-security-policy") ? response : harden(response, { request: ctx.request });
  } catch {
    return harden(new Response(null, { status: 503, headers: {
      "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex",
    } }), { request: ctx.request });
  }
};

const renderRequest = async (ctx) => {
  const { request, next } = ctx;
  const url = new URL(request.url);
  const game = gameRouting(url);
  if (game.mounted) {
    // Never rewrite a child to /api, /owner, or a static SPA fallback.
    // Only a valid session on this private host can enter the mount.
    // SSR and the game APIs keep their own actor and role checks.
    const deny = (status, headers = {}) => harden(new Response(null, {
      status, headers: { "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex", ...headers },
    }), { request });
    if (!game.localPath(url.pathname) || url.searchParams.has("legacy")) return deny(404);
    if (request.method !== "GET" && request.method !== "HEAD") return deny(405, { Allow: "GET, HEAD" });
    if (!await probeOwner(request, ctx.env)) {
      return deny(302, { Location: ownerLoginUrl(url.pathname + url.search) });
    }
  }

  // /login (t4bs/T7, brief pendingbusiness/F5): the game's own sign-in (the
  // passkey modal and /api/auth/login-*) is retired. The one sign-in on this
  // host is the shared passkey login the dl-t4bs Worker serves at /owner/login,
  // so old links move there permanently and keep a same-origin ?next.
  if ((request.method === "GET" || request.method === "HEAD") && (url.pathname === "/login" || url.pathname === "/login/")) {
    return harden(new Response(null, { status: 301, headers: { Location: ownerLoginUrl(url.searchParams.get("next")), "Cache-Control": "no-store" } }), { request });
  }

  // SSR is the default. `?legacy=1` is the escape hatch back to the
  // static SPA at dist/index.html. We intercept GET and HEAD — POSTs to
  // /api/* must flow through Functions. HEAD matters for link checkers
  // and unfurlers that probe before fetching: without it, HEAD fell
  // through to dist/index.html's static headers (no X-T4BS-SSR,
  // public max-age=0) instead of the SSR page's, so a HEAD probe of a
  // route saw a different resource than the GET that followed it.
  if ((request.method === "GET" || request.method === "HEAD") && shouldRenderSsr(url.pathname, url.searchParams)) {
    try {
      return withoutBody(harden(await renderSsr(ctx, game), { request }), request.method);
    } catch (err) {
      // Surface the error in logs so it can actually be debugged. The
      // user reported reload as broken because the previous middleware
      // silently swallowed every SSR exception and fell through to the
      // static SPA, which can't initialize on deep routes. Now we log
      // and serve a 500 page rendered from the same SSR pipeline; the
      // SPA boots from there and recovers via client-side routing.
      try { console.error("SSR error", err?.stack || err); } catch { /* ignore */ }
      return withoutBody(harden(await renderError(ctx, err), { request }), request.method);
    }
  }

  const res = await next();
  return harden(res, { request });
};

/** Render a graceful 500 page through the same template pipeline. */
async function renderError(ctx, err) {
  // Lazy-import so a bug inside renderSsr's imports can't shadow this
  // safety net.
  const { renderPage } = await import("../src/bn/server/render.js");
  const { loadAssets } = await import("../src/bn/server/manifest.js");
  const url = new URL(ctx.request.url);
  const assets = await loadAssets(ctx.env, url).catch(() => ({ js: "/src/main.js", css: [] }));
  const html = renderPage({
    route: "not-found",
    pathname: url.pathname,
    user: null,
    error: ctx.env.PLAY_USER ? "Please try again." : String(err?.message || err || "render failed"),
    daily: null,
    play: null,
    submit: { existingCategories: [] },
    moderate: { pending: null, forbidden: false },
    admin: { elevated: null, currentHandle: null, forbidden: false },
  }, assets, !!ctx.env.PLAY_USER, gameRouting(url));
  return new Response(html, {
    status: 500,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      "X-T4BS-SSR": "bn-error",
    },
  });
}

/** A HEAD response must carry the same status/headers as GET but no
 *  body (fetch spec / RFC 9110 §9.3.2). @param {Response} res @param {string} method */
function withoutBody(res, method) {
  if (method !== "HEAD") return res;
  return new Response(null, { status: res.status, headers: res.headers });
}

