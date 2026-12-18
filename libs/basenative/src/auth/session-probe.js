// Owner-session probe for an app Worker that shares private.<domain> with the owner hub (brief F5).
//
// PendingBusiness (and next, T4BS) keep their app Worker on private.<domain> and mount the
// shared hub at /owner. The hub's passkey login sets dl_owner_session (Path=/) on that host,
// so the app receives it, but only the hub holds OWNER_AUTH_SECRET. The app asks the hub over
// a service binding: GET https://<anything>.internal${OWNER_SESSION_PROBE_PATH} with the
// caller's cookie and its original method in x-owner-method. The hub answers with
// requireOwner() for that method on private.<domain>, so a read-only test owner resolves on
// GET/HEAD and is refused otherwise. Only a service binding can reach a *.internal hostname:
// the Worker's public routes never match one. No secret leaves the hub.
import { allowedOwners, requireOwner } from './access.js';
import { OWNER_SESSION_COOKIE, verifyOwnerSession } from './webauthn.js';
import { json } from '../headers.js';

export const OWNER_SESSION_PROBE_PATH = '/internal/owner-session';
const noStore = (res) => {
  res.headers.set('cache-control', 'no-store');
  return res;
};
const METHODS = new Set(['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']);

/**
 * Invited member (pendingbusiness/T659804): when the hub opts in with invitedMember,
 * a validly signed dl_owner_session whose email is an active invited member resolves
 * as role 'member'. Checked on every probe, so revoking the membership ends the
 * session on the next request. Only reached when requireOwner refused a presented
 * session on a configured hub; a lookup error fails closed.
 */
async function invitedMemberIdentity(probe, env, invitedMember) {
  if (typeof invitedMember !== 'function' || !env.OWNER_AUTH_SECRET) return null;
  const cookie = probe.headers.get('cookie') ?? '';
  const m = new RegExp('(?:^|;\\s*)' + OWNER_SESSION_COOKIE + '=([^;]+)').exec(cookie);
  if (!m) return null;
  let claims = null;
  try {
    claims = await verifyOwnerSession(decodeURIComponent(m[1]), env.OWNER_AUTH_SECRET);
  } catch {
    return null;
  }
  const email = String(claims?.email ?? '').trim().toLowerCase();
  if (!email) return null;
  try {
    return (await invitedMember(env, email)) ? email : null;
  } catch {
    return null;
  }
}

/** Answer one probe: { ok, email, role, primary } or 401 { ok: false, deny }. */
export async function ownerSessionProbe(request, env, { domain, invitedMember } = {}) {
  const method = String(request.headers.get('x-owner-method') ?? 'GET').toUpperCase();
  const host = env.PRIVATE_HOST || `private.${domain}`;
  const probe = new Request(`https://${host}/`, {
    method: METHODS.has(method) ? method : 'POST',
    headers: { cookie: request.headers.get('cookie') ?? '' },
  });
  const who = await requireOwner(probe, env);
  if (who.deny || who.dev) {
    // 'bad-token' / 'not-owner': a session was presented but is not an owner's. A read-only
    // test owner refused for a write ('read-only'), no cookie, or an unconfigured hub stay refused.
    const member =
      who.deny === 'bad-token' || who.deny === 'not-owner'
        ? await invitedMemberIdentity(probe, env, invitedMember)
        : null;
    if (member) return noStore(json({ ok: true, email: member, role: 'member', primary: false }));
    return noStore(json({ ok: false, deny: who.deny ?? 'dev' }, 401));
  }
  const email = String(who.email).trim().toLowerCase();
  return noStore(json({ ok: true, email, role: who.role ?? 'owner', primary: email === allowedOwners(env)[0] }));
}

/**
 * Wrap a site handler so service-binding calls to the probe path are answered; every other request is untouched.
 * options.invitedMember (optional, PendingBusiness only): see invitedMemberIdentity.
 */
export function withOwnerSessionProbe(site, { domain, invitedMember } = {}) {
  if (!domain) throw new Error('withOwnerSessionProbe needs { domain }');
  return {
    async fetch(request, env, ctx) {
      const url = new URL(request.url);
      if (!url.hostname.endsWith('.internal')) return site.fetch(request, env, ctx);
      if (request.method === 'GET' && url.pathname === OWNER_SESSION_PROBE_PATH) return ownerSessionProbe(request, env, { domain, invitedMember });
      return noStore(json({ ok: false }, 404));
    },
  };
}
