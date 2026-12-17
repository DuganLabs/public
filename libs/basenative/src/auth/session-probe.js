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
import { json } from '../headers.js';

export const OWNER_SESSION_PROBE_PATH = '/internal/owner-session';
const noStore = (res) => {
  res.headers.set('cache-control', 'no-store');
  return res;
};
const METHODS = new Set(['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']);

/** Answer one probe: { ok, email, role, primary } or 401 { ok: false, deny }. */
export async function ownerSessionProbe(request, env, { domain } = {}) {
  const method = String(request.headers.get('x-owner-method') ?? 'GET').toUpperCase();
  const host = env.PRIVATE_HOST || `private.${domain}`;
  const probe = new Request(`https://${host}/`, {
    method: METHODS.has(method) ? method : 'POST',
    headers: { cookie: request.headers.get('cookie') ?? '' },
  });
  const who = await requireOwner(probe, env);
  if (who.deny || who.dev) return noStore(json({ ok: false, deny: who.deny ?? 'dev' }, 401));
  const email = String(who.email).trim().toLowerCase();
  return noStore(json({ ok: true, email, role: who.role ?? 'owner', primary: email === allowedOwners(env)[0] }));
}

/** Wrap a site handler so service-binding calls to the probe path are answered; every other request is untouched. */
export function withOwnerSessionProbe(site, { domain } = {}) {
  if (!domain) throw new Error('withOwnerSessionProbe needs { domain }');
  return {
    async fetch(request, env, ctx) {
      const url = new URL(request.url);
      if (!url.hostname.endsWith('.internal')) return site.fetch(request, env, ctx);
      if (request.method === 'GET' && url.pathname === OWNER_SESSION_PROBE_PATH) return ownerSessionProbe(request, env, { domain });
      return noStore(json({ ok: false }, 404));
    },
  };
}
