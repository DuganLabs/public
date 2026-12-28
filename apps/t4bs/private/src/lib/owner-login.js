/* The one sign-in on private.t4bs.com (t4bs/T7, brief pendingbusiness/F5).

   The game no longer has a sign-in of its own: no modal, no /api/auth/login-*.
   Signing in is the shared passkey login the dl-t4bs Worker serves at
   /owner/login on this same host, and it comes back to ?next afterwards.
   Signing out is the hub's /owner/logout (it clears dl_owner_session). */

/** Same-origin path to come back to, or "/". @param {string | null | undefined} next */
export function safeNext(next) {
  const n = String(next || "");
  if (!n.startsWith("/") || n.startsWith("//") || n.includes("\\") || /%2f|%5c/i.test(n)) return "/";
  if (n === "/login" || n.startsWith("/login?") || n.startsWith("/login/")) return "/";
  return n;
}

/** @param {string | null | undefined} next */
export function ownerLoginHref(next) {
  return "/owner/login?next=" + encodeURIComponent(safeNext(next));
}

export const OWNER_LOGOUT = "/owner/logout";

/** Go to the shared sign-in, coming back to next (default: where we are). @param {string} [next] */
export function signIn(next) {
  const here = window.location.pathname + window.location.search;
  window.location.assign(ownerLoginHref(next ?? here));
}

/** Sign out on the hub, which clears the shared session. */
export function signOut() {
  if (window.location.hostname === "play.t4bs.com") {
    const form = document.createElement("form");
    form.method = "POST";
    form.action = OWNER_LOGOUT;
    document.body.append(form);
    form.submit();
    return;
  }
  window.location.assign(OWNER_LOGOUT);
}
