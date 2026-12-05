// Mount the PM board on an owner-only host. It is an upstream for createPrivateGate,
// so the gate has already checked the passkey session (fail closed) before we run:
//
//   createPrivateGate(site, { domain, upstream: pmUpstream({ content, pm, next: originUpstream(...) }) })
//
// GET /pm -> kanban + briefs, /pm/briefs/<F#> -> one brief, /pm.json -> the model.
// Anything else goes to `next`.
import { withBrand } from '@duganlabs/coming-soon/brand';
import { pmPage, briefPage } from './page.js';

const SECURITY = {
  'strict-transport-security': 'max-age=31536000; includeSubDomains',
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'strict-origin-when-cross-origin',
  'permissions-policy': 'camera=(), microphone=(), geolocation=()',
  'cross-origin-opener-policy': 'same-origin',
  'cache-control': 'private, no-store',
  'x-robots-tag': 'noindex, nofollow',
};
const nonceOf = () => btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16))));
const notFound = () => new Response('Not found', { status: 404, headers: { 'content-type': 'text/plain; charset=utf-8', ...SECURITY } });

export function pmUpstream({ content, pm, next = notFound, base = '/pm', home = '/', logout = '/logout' }) {
  if (!content || !pm) throw new Error('pmUpstream needs { content, pm }');
  const c = withBrand(content);
  const paths = { home, logout };
  return async (request, env, who = {}) => {
    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, '') || '/';
    const briefId = path.startsWith(`${base}/briefs/`) ? path.slice(base.length + 8) : null;
    const brief = briefId ? (pm.briefs ?? []).find((b) => b.id === briefId) : null;
    if (path !== base && path !== `${base}.json` && !briefId) return next(request, env, who);
    if (briefId && !brief) return notFound();
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return new Response('Method not allowed', { status: 405, headers: { allow: 'GET, HEAD', ...SECURITY } });
    }
    if (path === `${base}.json`) {
      return new Response(JSON.stringify(pm), { headers: { 'content-type': 'application/json; charset=utf-8', ...SECURITY } });
    }
    const nonce = nonceOf();
    const page = brief ? briefPage(c, pm, brief, { nonce, email: who.email ?? '', base, ...paths }) : pmPage(c, pm, { nonce, email: who.email ?? '', base, ...paths });
    return new Response(page, {
      headers: {
        'content-type': 'text/html; charset=utf-8',
        'content-security-policy': [
          "default-src 'none'",
          `script-src 'nonce-${nonce}'`,
          `style-src 'nonce-${nonce}'`,
          "img-src 'self' data:",
          "connect-src 'self'",
          "frame-src 'none'",
          "form-action 'self'",
          "base-uri 'none'",
          "frame-ancestors 'none'",
        ].join('; '),
        ...SECURITY,
      },
    });
  };
}
