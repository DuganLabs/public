// Private area guard.
//
// Primary auth: self-hosted DuganLabs WebAuthn Passkeys issuing an HMAC-SHA256
// signed `dl_owner_session` HttpOnly cookie verified against `OWNER_AUTH_SECRET`
// and `OWNER_EMAILS` (no Cloudflare Access dependency required).
//
// Optional defense-in-depth: if Cloudflare Access (`ACCESS_TEAM_DOMAIN` +
// `ACCESS_AUD`) is also configured on a deployment, a valid CF Access JWT for
// an allowlisted owner email is still accepted. Missing config fails closed.
import { OWNER_SESSION_COOKIE, verifyOwnerSession } from './webauthn.js';

const enc = new TextEncoder();
const b64url = (s) =>
  Uint8Array.from(
    atob(s.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(s.length / 4) * 4, '=')),
    (c) => c.charCodeAt(0),
  );
const LOCAL = new Set(['localhost', '127.0.0.1', '[::1]']);

let jwksCache = { at: 0, keys: null, team: '' };
async function jwks(team, fetchImpl, force = false) {
  if (!force && jwksCache.keys && jwksCache.team === team && Date.now() - jwksCache.at < 10 * 60 * 1000) return jwksCache.keys;
  const r = await fetchImpl(`https://${team}/cdn-cgi/access/certs`);
  if (!r.ok) throw new Error('certs ' + r.status);
  const { keys } = await r.json();
  jwksCache = { at: Date.now(), keys, team };
  return keys;
}

export async function verifyAccessJwt(token, { team, aud, now = Date.now(), fetchImpl = fetch }) {
  const [h, p, s] = String(token).split('.');
  if (!h || !p || !s) return null;
  const header = JSON.parse(new TextDecoder().decode(b64url(h)));
  const payload = JSON.parse(new TextDecoder().decode(b64url(p)));
  if (header.alg !== 'RS256') return null;
  let jwk = (await jwks(team, fetchImpl)).find((k) => k.kid === header.kid);
  if (!jwk) jwk = (await jwks(team, fetchImpl, true)).find((k) => k.kid === header.kid);
  if (!jwk) return null;
  const key = await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
  const ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, b64url(s), enc.encode(`${h}.${p}`));
  if (!ok) return null;
  const auds = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
  if (!auds.includes(aud)) return null;
  if (payload.iss !== `https://${team}`) return null;
  if (typeof payload.exp !== 'number' || payload.exp * 1000 < now) return null;
  return payload;
}

function getCookie(cookieHeader, name) {
  const match = new RegExp(`(?:^|;\\s*)${name}=([^;]+)`).exec(cookieHeader);
  return match ? decodeURIComponent(match[1]) : null;
}

export function allowedOwners(env) {
  return String(env.OWNER_EMAILS ?? '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
}

/** Returns { email, method } or { deny: reason }. */
export async function requireOwner(request, env) {
  const url = new URL(request.url);
  const owners = allowedOwners(env);
  // Local development only: wrangler dev on localhost with DEV_ACCESS_EMAIL
  // in .dev.vars. Never honoured on a real hostname.
  if (LOCAL.has(url.hostname) && env.DEV_ACCESS_EMAIL) {
    return { email: env.DEV_ACCESS_EMAIL, dev: true, method: 'dev' };
  }

  const hasPasskeyAuth = Boolean(env.OWNER_AUTH_SECRET && owners.length);
  const hasAccessAuth = Boolean(env.ACCESS_TEAM_DOMAIN && env.ACCESS_AUD && owners.length);
  if (!hasPasskeyAuth && !hasAccessAuth) return { deny: 'not-configured' };

  const cookie = request.headers.get('cookie') ?? '';

  // 1. Primary: self-hosted DuganLabs Passkey session cookie (`dl_owner_session`).
  if (hasPasskeyAuth) {
    const sessionToken = getCookie(cookie, OWNER_SESSION_COOKIE);
    if (sessionToken) {
      const claims = await verifyOwnerSession(sessionToken, env.OWNER_AUTH_SECRET);
      if (claims?.email && owners.includes(claims.email.toLowerCase())) {
        return { email: claims.email, method: 'passkey' };
      }
      if (!hasAccessAuth) return { deny: 'bad-token' };
    }
  }

  // 2. Optional fallback: Cloudflare Access JWT when configured.
  if (hasAccessAuth) {
    const token =
      request.headers.get('cf-access-jwt-assertion') ??
      getCookie(cookie, 'CF_Authorization');
    if (token) {
      let claims = null;
      try {
        claims = await verifyAccessJwt(token, {
          team: env.ACCESS_TEAM_DOMAIN,
          aud: env.ACCESS_AUD,
        });
      } catch {
        claims = null;
      }
      if (claims?.email && owners.includes(String(claims.email).toLowerCase())) {
        return { email: claims.email, method: 'access' };
      }
      return { deny: claims?.email ? 'not-owner' : 'bad-token' };
    }
  }

  return { deny: 'no-token' };
}
