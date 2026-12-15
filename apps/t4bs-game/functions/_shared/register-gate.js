/* Gate t4bs passkey registration so only the owner can create accounts.

   Mirror of the BaseNative owner gate's authorizeRegistration (libs/basenative/src/auth): allowlisted identity
   plus an existing owner session or OWNER_SETUP_TOKEN (Doppler
   duganlabs/repository). The handle must be `wmd`. getRegistrationOptions
   creates a users row, so this check must run first and must not touch
   the users table itself. Login is not gated. */

export const OWNER_HANDLE = "wmd";

const enc = new TextEncoder();

/** SHA-256 compare, same construction as libs/basenative/src/auth/webauthn.js. */
export async function timingSafeEqual(a, b) {
  const [da, db] = await Promise.all([
    crypto.subtle.digest("SHA-256", enc.encode(String(a ?? ""))),
    crypto.subtle.digest("SHA-256", enc.encode(String(b ?? ""))),
  ]);
  const xa = new Uint8Array(da);
  const xb = new Uint8Array(db);
  let diff = 0;
  for (let i = 0; i < xa.length; i++) diff |= xa[i] ^ xb[i];
  return diff === 0;
}

export function allowedOwnerEmails(env) {
  return String(env?.OWNER_EMAILS ?? "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
}

export function isOwnerHandle(handle) {
  return String(handle ?? "").trim().toLowerCase() === OWNER_HANDLE;
}

/**
 * @param {object} args
 * @param {Request} [args.request]
 * @param {any} args.env
 * @param {string} [args.handle]
 * @param {string} [args.email]
 * @param {string} [args.setupToken]
 * @param {any} [args.sessionUser]  Injected in tests; otherwise read from the cookie.
 * @returns {Promise<{ok: true, handle: string} | {ok: false, error: string, status: number}>}
 */
export async function authorizeRegistration({
  request,
  env,
  handle,
  email,
  setupToken,
  sessionUser,
} = {}) {
  const forbidden = { ok: false, error: "signup-forbidden", status: 403 };

  if (!isOwnerHandle(handle)) return forbidden;

  let user = sessionUser;
  if (user === undefined) {
    try {
      if (request && env) {
        // Lazy so unit tests of the gate do not load the WebAuthn adapter.
        const { currentUser } = await import("./util.js");
        user = await currentUser(request, env);
      } else {
        user = null;
      }
    } catch {
      user = null;
    }
  }
  const sessionOk = Boolean(user && isOwnerHandle(user.handle));

  const tokenConfigured = Boolean(env?.OWNER_SETUP_TOKEN);
  const tokenOk = tokenConfigured && setupToken
    ? await timingSafeEqual(String(setupToken), String(env.OWNER_SETUP_TOKEN))
    : false;

  if (!sessionOk && !tokenOk) return forbidden;

  // Token path (no owner session): if OWNER_EMAILS is configured, require
  // an allowlisted email — same rule as coming-soon enrollment.
  if (!sessionOk) {
    const owners = allowedOwnerEmails(env);
    if (owners.length) {
      const normalizedEmail = String(email ?? "").trim().toLowerCase();
      if (!normalizedEmail || !owners.includes(normalizedEmail)) return forbidden;
    }
  }

  return { ok: true, handle: OWNER_HANDLE };
}
