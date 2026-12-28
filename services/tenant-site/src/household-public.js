// The household's public entry has no access to app data or private copy.
// Only the pinned coming-soon version can use the general marketing router.
import { baseSecurityHeaders, htmlHeaders, withBrand } from '@duganlabs/basenative';
import { signInLinkPage } from '@duganlabs/basenative/render';
import { leadRoutes } from '@duganlabs/greenput/site';
import household from '../tenants/theduganhouse/content.json' with { type: 'json' };

const origin = 'https://theduganhouse.com';
const login = 'https://app.theduganhouse.com/owner/login';
const restricted = {
  'cache-control': 'private, no-store, no-transform',
  'referrer-policy': 'no-referrer',
  'x-robots-tag': 'noindex, nofollow, noarchive',
  'x-greenput-tenant': 'theduganhouse',
};
const empty = (status, extra) => new Response(null, {
  status, headers: { ...baseSecurityHeaders(), ...restricted, ...extra },
});

export async function householdComingSoon(entry, db) {
  const { version, comingSoon } = entry.config;
  // The original 0023 seed is always the signup. Migration 0024 pins it
  // on first edit and only activates a marketing revision after launch.
  if (version === 1 && comingSoon !== false) return true;
  if (!Number.isSafeInteger(version) || version < 1) return null;
  if (!db?.prepare) return null;
  const state = await db.prepare(`SELECT coming_soon FROM tenants
    WHERE id=? AND slug='theduganhouse'
    AND ((coming_soon=1 AND signup_version=?) OR (coming_soon=0 AND marketing_version=?))`)
    .bind(entry.tenantId, version, version).first();
  if (!state) return null;
  return state.coming_soon === 1;
}

export async function householdPublic(request, env, { entry, surface, db, nonce }) {
  const url = new URL(request.url);
  const mode = await householdComingSoon(entry, db);
  if (mode === true) return null;
  if (mode !== false) return empty(503);
  if (env.ALLOW_PREVIEW_HOST === 'true') return empty(403);

  const isRead = request.method === 'GET' || request.method === 'HEAD';
  const alias = surface === 'alias' && entry.role === 'subdomain' && entry.customDomainActive;
  const www = surface === 'www' && entry.role === 'public_www';
  if ((alias || www) && isRead && url.pathname === '/') return empty(301, { location: origin + '/' });
  if (surface !== 'apex' || url.origin !== origin || entry.role !== 'public_apex') return empty(404);

  const head = request.method === 'HEAD';
  const brand = withBrand({
    name: household.name, source: household.source, domain: household.domain, brand: household.brand,
  });
  // Keep existing recipients' unsubscribe links working after signup closes.
  // No new confirmations, re-enrollment, delivery, scripts or tracking.
  if (url.pathname.startsWith('/unsubscribe/')) {
    const result = await leadRoutes({
      c: { ...brand, signup: { doubleOptIn: { enabled: true }, unsubscribeOnly: true } },
      request, env, url, method: request.method, isRead, path: url.pathname, nonce, home: '/',
      page: (body, status) => new Response(head ? null : body, {
        status, headers: htmlHeaders(nonce, { extra: restricted }),
      }),
    });
    return result ?? empty(404);
  }
  if (!isRead) return empty(405, { allow: 'GET, HEAD' });
  if (url.pathname === '/robots.txt') return new Response(head ? null : 'User-agent: *\nDisallow: /\n', {
    headers: { ...baseSecurityHeaders(), ...restricted, 'content-type': 'text/plain; charset=utf-8' },
  });
  if (url.pathname !== '/') return empty(404);
  if (env.HOUSEHOLD_APP_ENABLED !== 'true') return empty(503);
  const headers = htmlHeaders(nonce, { extra: restricted });
  headers['content-security-policy'] = headers['content-security-policy']
    .replace("form-action 'self'", "form-action 'none'").replace("connect-src 'self'", "connect-src 'none'");
  return new Response(head ? null : signInLinkPage(brand, { nonce, href: login }), { headers });
}
