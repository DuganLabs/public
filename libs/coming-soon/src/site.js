import { assertContent } from './content.js';
import { withBrand } from './brand.js';
import { hasMark, faviconSvg } from './logo.js';
import { bookingPage, landing, leadFormPage, login, ownerSetup, privacy, terms, message, leadsView, hub, monogram, ERRORS, OWNER_PATHS, LEGACY_PATHS, mountPaths } from './render.js';
import { coseToSpki, b64urlEncode as coseB64url } from './cose.js';
import { allowedOwners, requireOwner } from './access.js';
import {
  b64urlEncode,
  buildOwnerSessionCookie,
  randomChallenge,
  signOwnerSession,
  timingSafeEqual,
  verifyWebAuthnAssertion,
  verifyWebAuthnRegistration,
} from './webauthn.js';
import { esc } from './escape.js';
import { isPrivateHost, PRIVATE_FORM_PATH } from './gate.js';

const EMAIL = /^[^\s@<>()[\]\\,;:"]{1,64}@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+$/;

function baseSecurityHeaders() {
  return {
    'strict-transport-security': 'max-age=31536000; includeSubDomains',
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'strict-origin-when-cross-origin',
    'permissions-policy': 'camera=(), microphone=(), geolocation=()',
    'cross-origin-opener-policy': 'same-origin',
  };
}

/**
 * Merge `no-transform` into a Cache-Control value. Cloudflare skips on-the-fly HTML injection
 * (JavaScript Detections' /cdn-cgi/challenge-platform/.../jsd/main.js, which uses the
 * deprecated Fenced Frame API and costs Lighthouse best-practices 19 points, and the automatic
 * Web Analytics beacon) when the origin response says no-transform. Analytics is added
 * explicitly instead (see render.js beacon).
 */
export function withNoTransform(value) {
  const parts = String(value ?? '').split(',').map((v) => v.trim()).filter(Boolean);
  if (!parts.some((v) => v.toLowerCase() === 'no-transform')) parts.push('no-transform');
  return parts.join(', ');
}

const BEACON_SCRIPT = 'https://static.cloudflareinsights.com';
const BEACON_CONNECT = 'https://cloudflareinsights.com';

function htmlHeaders(nonce, { allowTurnstile = false, allowScript = false, analytics = false, extra = {} } = {}) {
  const beacon = analytics ? ` ${BEACON_SCRIPT}` : '';
  const scriptSrc = allowTurnstile
    ? `script-src 'nonce-${nonce}' https://challenges.cloudflare.com${beacon}`
    : allowScript || analytics
      ? `script-src 'nonce-${nonce}'${beacon}`
      : "script-src 'none'";
  const frameSrc = allowTurnstile
    ? 'frame-src https://challenges.cloudflare.com'
    : "frame-src 'none'";
  return {
    'content-type': 'text/html; charset=utf-8',
    'content-security-policy': [
      "default-src 'none'",
      scriptSrc,
      `style-src 'nonce-${nonce}'`,
      "img-src 'self' data:",
      analytics ? `connect-src 'self' ${BEACON_CONNECT}` : "connect-src 'self'",
      frameSrc,
      "form-action 'self'",
      "base-uri 'none'",
      "frame-ancestors 'none'",
    ].join('; '),
    ...baseSecurityHeaders(),
    ...extra,
  };
}

const nonceOf = () => btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16))));
const json = (body, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      ...baseSecurityHeaders(),
    },
  });

export function favicon(c) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><style>text{fill:#000000}@media(prefers-color-scheme:dark){text{fill:#ffffff}}</style><text x="32" y="43" text-anchor="middle" font-family="-apple-system,Segoe UI,Arial,sans-serif" font-size="32" font-weight="700">${esc(monogram(c))}</text></svg>`;
}

/** Deterministic 16x16 32-bit ICO derived from the brand accent & ink colors. */
export function faviconIco(c) {
  const parse = (hex) => [
    parseInt(hex.slice(1, 3), 16),
    parseInt(hex.slice(3, 5), 16),
    parseInt(hex.slice(5, 7), 16),
  ];
  const [br, bg, bb] = parse(c.theme.accent);
  const [fr, fg, fb] = parse(c.theme.accentInk ?? '#ffffff');
  const w = 16;
  const h = 16;
  const headerSize = 6 + 16;
  const dibHeaderSize = 40;
  const pixelBytes = w * h * 4;
  const maskBytes = h * 4; // 16px wide -> 2 bytes padded to 4 bytes per row
  const bmpSize = dibHeaderSize + pixelBytes + maskBytes;
  const buf = new Uint8Array(headerSize + bmpSize);
  const view = new DataView(buf.buffer);
  // ICONDIR
  view.setUint16(0, 0, true);
  view.setUint16(2, 1, true);
  view.setUint16(4, 1, true);
  // ICONDIRENTRY
  buf[6] = w;
  buf[7] = h;
  buf[8] = 0;
  buf[9] = 0;
  view.setUint16(10, 1, true);
  view.setUint16(12, 32, true);
  view.setUint32(14, bmpSize, true);
  view.setUint32(18, headerSize, true);
  // BITMAPINFOHEADER
  let o = headerSize;
  view.setUint32(o, dibHeaderSize, true);
  view.setInt32(o + 4, w, true);
  view.setInt32(o + 8, h * 2, true);
  view.setUint16(o + 12, 1, true);
  view.setUint16(o + 14, 32, true);
  view.setUint32(o + 20, pixelBytes + maskBytes, true);
  o += dibHeaderSize;
  // Pixels (bottom-up BGRA) — rounded 16x16 badge with centered accent-ink square
  for (let y = h - 1; y >= 0; y--) {
    for (let x = 0; x < w; x++) {
      const corner = (x === 0 || x === w - 1) && (y === 0 || y === h - 1);
      const inner = x >= 5 && x <= 10 && y >= 5 && y <= 10;
      buf[o++] = corner ? 0 : inner ? fb : bb;
      buf[o++] = corner ? 0 : inner ? fg : bg;
      buf[o++] = corner ? 0 : inner ? fr : br;
      buf[o++] = corner ? 0 : 255;
    }
  }
  return buf;
}

const bytes = (b64) => Uint8Array.from(atob(b64), (ch) => ch.charCodeAt(0));

/**
 * Binary brand assets (PNG/ICO) generated by tools/brand/build.mjs and committed as
 * apps/<d>/brand/assets.generated.js. Decoded once per isolate.
 */
function decodeAssets(assets) {
  if (!assets) return null;
  return {
    'og.png': bytes(assets.og.home),
    'og/privacy.png': bytes(assets.og.privacy),
    'apple-touch-icon.png': bytes(assets.appleTouchIcon),
    'favicon.ico': bytes(assets.faviconIco),
    'favicon-light.png': bytes(assets.faviconLight),
    'favicon-dark.png': bytes(assets.faviconDark),
  };
}

/**
 * The standard DuganLabs site Worker. An app's whole Worker is:
 *   import content from '../content.json'; export default createSite(content);
 * Bindings (wrangler.toml): LEADS (service binding to the leads Worker),
 * vars TURNSTILE_SITE_KEY, ACCESS_TEAM_DOMAIN, ACCESS_AUD; secret OWNER_EMAILS
 * (Doppler -> `wrangler secret bulk`; never committed: this repo is public).
 */
export function createSite(rawContent, brandAssets, options = {}) {
  const c = withBrand(assertContent(rawContent));
  if (c.privateForm && (options.ownerMount || options.apexOwner)) throw new Error('privateForm needs the default owner layout (private.<domain>/), not ownerMount or apexOwner');
  const assets = decodeAssets(brandAssets);
  return {
    async fetch(request, env) {
      const res = await handleRequest(c, request, env, assets, options);
      if (request.method === 'HEAD') {
        return new Response(null, { status: res.status, headers: res.headers });
      }
      return res;
    },
  };
}

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

/**
 * One owner area per domain, on private.<domain>: the hub at /, leads at /leads and
 * /leads.csv, login, owner-setup and the passkey API. The apex serves only the public
 * coming-soon page and its lead form; /app on the apex 301s to private.<domain>.
 * options.ownerMount (e.g. '/owner') puts the shared hub at that prefix on
 * private.<domain>, next to a separate app that already owns the private host
 * (PendingBusiness, T4BS). options.apexOwner keeps the old apex /app layout.
 * options.links adds hub shortcuts.
 */
async function handleRequest(c, request, env, assets, options = {}) {
  const url = new URL(request.url);
  if (url.hostname === `www.${c.domain}`) {
    url.hostname = c.domain;
    return Response.redirect(url.toString(), 301);
  }
  const method = request.method;
  const isRead = method === 'GET' || method === 'HEAD';
  const rawPath = url.pathname.replace(/\/+$/, '') || '/';
  const prefix = typeof options.ownerMount === 'string' ? options.ownerMount.replace(/\/+$/, '') : '';
  const onMount = Boolean(prefix) && (rawPath === prefix || rawPath.startsWith(`${prefix}/`));
  const privateLike = isPrivateHost(url.hostname, c.domain, env) || LOCAL_HOSTS.has(url.hostname);
  const ownerHost = prefix ? onMount : (!options.apexOwner && privateLike);
  const permanent = (to) =>
    new Response(null, { status: isRead ? 301 : 308, headers: { location: to, 'cache-control': 'public, max-age=300', ...baseSecurityHeaders() } });
  let path = rawPath;
  let paths = prefix ? mountPaths(prefix) : ownerHost ? OWNER_PATHS : LEGACY_PATHS;
  const toPrivate = (dest) => `${url.protocol}//${privateLike ? url.host : `private.${c.domain}`}${dest}${url.search}`;
  const apexToMount = (p) => {
    const table = { '/app': paths.hub, '/app/leads': paths.leads, '/app/leads.csv': paths.csv, '/login': paths.login, '/owner-setup': paths.setup, '/logout': paths.logout };
    if (table[p]) return table[p];
    if (p === '/app' || p.startsWith('/app/')) return paths.hub;
    return p.startsWith(prefix) ? p : `${paths.hub}${p}`;
  };
  const fromMount = (p) => {
    const rest = p === prefix ? '/' : p.slice(prefix.length) || '/';
    return { '/': '/app', '/leads': '/app/leads', '/leads.csv': '/app/leads.csv' }[rest] ?? rest;
  };
  if (prefix) {
    if (onMount) {
      path = fromMount(rawPath);
    } else {
      const moved = rawPath === '/app' || rawPath.startsWith('/app/') || (isRead && ['/login', '/owner-setup', '/logout'].includes(rawPath));
      if (moved) return permanent(toPrivate(apexToMount(rawPath)));
      if (rawPath.startsWith('/api/auth/')) return json({ ok: false, error: 'not-found', message: `Sign in at https://private.${c.domain}${paths.login}.` }, 404);
    }
  } else if (ownerHost) {
    if (rawPath === '/app' || rawPath.startsWith('/app/')) {
      const canonical = { '/app': '/', '/app/leads': '/leads', '/app/leads.csv': '/leads.csv' }[rawPath] ?? '/';
      return permanent(`${canonical}${url.search}`);
    }
    // The owner host never takes public intake. A privateForm site takes it here only from the signed-in owner (checked below).
    if (rawPath === '/api/lead' && !(c.privateForm && method === 'POST')) return json({ ok: false, error: 'not-found' }, 404);
    if (rawPath === '/') path = '/app';
    else if (rawPath === '/leads') path = '/app/leads';
    else if (rawPath === '/leads.csv') path = '/app/leads.csv';
  } else if (!options.apexOwner) {
    const moved = rawPath === '/app' || rawPath.startsWith('/app/') || (isRead && ['/login', '/owner-setup', '/logout'].includes(rawPath));
    if (moved) return permanent(`https://private.${c.domain}${url.pathname}${url.search}`);
    if (rawPath.startsWith('/api/auth/')) return json({ ok: false, error: 'not-found', message: `Sign in at https://private.${c.domain}/login.` }, 404);
  }
  const nonce = nonceOf();
  const home = ownerHost ? `https://${c.domain}/` : '/';
  const page = (body, status = 200, { allowTurnstile = false, allowScript = false, analytics = false, cache = 'private, no-cache', extra = {} } = {}) =>
    new Response(body, {
      status,
      headers: htmlHeaders(nonce, { allowTurnstile, allowScript, analytics, extra: { 'cache-control': withNoTransform(cache), ...extra } }),
    });
  // Cloudflare Web Analytics beacon: public apex pages only (never the owner area), and only
  // for sites that carry an analyticsToken in content.json.
  const analytics = !ownerHost && !!c.analyticsToken;

  if (isRead && path === '/healthz') return json({ ok: true, app: c.source });
  if (isRead && path === '/favicon.svg') {
    return new Response(hasMark(c) ? faviconSvg(c) : favicon(c), {
      headers: {
        'content-type': 'image/svg+xml; charset=utf-8',
        'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'",
        'cache-control': 'public, max-age=86400',
        ...baseSecurityHeaders(),
      },
    });
  }
  const asset = {
    '/favicon.ico': ['favicon.ico', 'image/x-icon'],
    '/favicon-light.png': ['favicon-light.png', 'image/png'],
    '/favicon-dark.png': ['favicon-dark.png', 'image/png'],
    '/apple-touch-icon.png': ['apple-touch-icon.png', 'image/png'],
    '/og.png': ['og.png', 'image/png'],
    '/og/privacy.png': ['og/privacy.png', 'image/png'],
  }[path];
  if (isRead && asset) {
    const [key, type] = asset;
    // Sites without generated brand assets keep the legacy generated favicon.ico; the rest 404.
    const body = assets?.[key] ?? (key === 'favicon.ico' ? faviconIco(c) : null);
    if (!body) return json({ ok: false, error: 'not-found' }, 404);
    return new Response(body, {
      headers: {
        'content-type': type,
        'cache-control': 'public, max-age=86400',
        ...baseSecurityHeaders(),
      },
    });
  }
  if (isRead && path === '/og.svg') return Response.redirect(`https://${c.domain}/og.png`, 301);
  if (isRead && path === '/robots.txt') {
    const robots = c.todo || c.noindex
      ? 'User-agent: *\nDisallow: /\n'
      : 'User-agent: *\nDisallow: /app\nDisallow: /app/\nDisallow: /login\nDisallow: /owner-setup\nDisallow: /api/\n';
    return new Response(robots, {
      headers: {
        'content-type': 'text/plain; charset=utf-8',
        'cache-control': 'public, max-age=3600',
        ...baseSecurityHeaders(),
      },
    });
  }

  if (c.privateForm && ownerHost && isRead && path === PRIVATE_FORM_PATH) {
    const who = await requireOwner(request, env);
    if (who.deny) {
      if (who.deny !== 'not-configured') return new Response(null, { status: 302, headers: { location: paths.login, 'cache-control': 'no-store', ...baseSecurityHeaders() } });
      return page(message(c, { nonce, title: 'Access denied', text: 'The private area is not configured on this deployment yet.', status: 'Forbidden', path, home }), 403, { cache: 'no-store' });
    }
    const state = { joined: url.searchParams.has('joined'), error: url.searchParams.get('error') };
    return page(leadFormPage(c, env, { nonce, state, email: who.email, paths }), 200, { allowTurnstile: true, cache: 'no-store' });
  }
  if (isRead && path === '/') {
    const state = { joined: url.searchParams.has('joined'), error: url.searchParams.get('error') };
    return page(landing(c, env, { nonce, state, analytics: analytics ? c.analyticsToken : '' }), 200, { allowTurnstile: c.form !== false, analytics });
  }
  if (method === 'POST' && path === '/api/lead') {
    if (c.privateForm && ownerHost) {
      const who = await requireOwner(request, env);
      if (who.deny) return json({ ok: false, error: 'unauthorized', message: 'Sign in again to send a lead.' }, 401);
      return submitLead(c, request, env, PRIVATE_FORM_PATH);
    }
    if (c.form === false) return json({ ok: false, error: 'not-found' }, 404);
    return submitLead(c, request, env);
  }
  if (c.leadForm && env.LEADS) {
    // Pilot booking links (signed in dl-leads) and the Stripe invoice webhook. GET only describes; POST acts,
    // so a mail scanner that prefetches the link cannot confirm, cancel or flag anything.
    const m = path.match(/^\/b\/([A-Za-z0-9_.-]{10,400})$/);
    if (m && (isRead || method === 'POST')) {
      const act = method === 'POST';
      const r = await env.LEADS.fetch('https://leads.internal/booking', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ token: m[1], act }) }).catch(() => null);
      const d = r ? await r.json().catch(() => null) : null;
      if (!d) return page(message(c, { nonce, title: 'Try again later', text: 'We could not reach the booking service.', status: 'Error', path, home }), 502, { cache: 'no-store' });
      return page(bookingPage(c, { nonce, path, home, token: m[1], act, d }), d.ok || act ? 200 : 404, { cache: 'no-store' });
    }
    if (method === 'POST' && path === '/api/stripe/webhook') {
      const r = await env.LEADS.fetch('https://leads.internal/stripe/webhook', { method: 'POST', headers: { 'stripe-signature': request.headers.get('stripe-signature') ?? '' }, body: await request.text() }).catch(() => null);
      return new Response(r ? await r.text() : '{"error":"unavailable"}', { status: r ? r.status : 502, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
    }
  }
  if (isRead && path === '/login') {
    const enrolled = await hasEnrolledPasskey(c, url, env);
    return page(login(c, { nonce, host: url.hostname, enrolled, paths }), 200, { allowScript: true });
  }
  if (isRead && path === '/owner-setup') {
    const who = await requireOwner(request, env);
    return page(ownerSetup(c, { nonce, signedIn: !who.deny, email: who.deny ? '' : who.email, paths }), 200, { allowScript: true });
  }
  if ((isRead || method === 'POST') && (path === '/logout' || path === '/api/auth/logout')) {
    const secure = url.protocol === 'https:';
    const clearCookie = buildOwnerSessionCookie('', { secure, maxAge: 0 });
    if (path === '/api/auth/logout') {
      const res = json({ ok: true });
      const headers = new Headers(res.headers);
      headers.append('set-cookie', clearCookie);
      return new Response(res.body, { status: 200, headers });
    }
    return new Response(null, {
      status: 302,
      headers: {
        location: '/login',
        'set-cookie': clearCookie,
        'cache-control': 'no-store',
        ...baseSecurityHeaders(),
      },
    });
  }
  if (method === 'POST' && path === '/api/auth/login/options') return authLoginOptions(c, url, env);
  if (method === 'POST' && path === '/api/auth/login/verify') return authLoginVerify(c, url, request, env, options);
  if (method === 'POST' && path === '/api/auth/register/options') return authRegisterOptions(c, url, request, env);
  if (method === 'POST' && path === '/api/auth/register/verify') return authRegisterVerify(c, url, request, env, options);
  if (isRead && path === '/privacy') return page(privacy(c, { nonce, analytics: analytics ? c.analyticsToken : '' }), 200, { analytics });
  if (isRead && path === '/terms' && c.legalName) return page(terms(c, { nonce, analytics: analytics ? c.analyticsToken : '' }), 200, { analytics });

  if (path === '/app' || path.startsWith('/app/')) {
    if (!isRead) {
      return new Response('Method Not Allowed', {
        status: 405,
        headers: { allow: 'GET, HEAD', 'cache-control': 'no-store', ...baseSecurityHeaders() },
      });
    }
    const who = await requireOwner(request, env);
    if (who.deny) {
      if (ownerHost && who.deny !== 'not-configured' && !path.endsWith('.csv')) {
        return new Response(null, { status: 302, headers: { location: paths.login, 'cache-control': 'no-store', ...baseSecurityHeaders() } });
      }
      const text = who.deny === 'not-configured'
        ? 'The private area is not configured on this deployment yet.'
        : 'This area is restricted to the owner.';
      return page(message(c, { nonce, title: 'Access denied', text, status: 'Forbidden', path, home }), 403, { cache: 'no-store' });
    }
    if (path === '/app') {
      const r = await env.LEADS.fetch(`https://leads.internal/leads?${new URLSearchParams({ source: c.leadsScope === 'all' ? '' : c.source, format: 'json' })}`);
      const stats = r.ok ? (await r.json()).stats : { total: 0, last7: 0, last1: 0 };
      return page(hub(c, { nonce, email: who.email, total: stats.total, stats, links: options.links ?? [], paths }), 200, { cache: 'no-store' });
    }
    if (path === '/app/leads' || path === '/app/leads.csv') {
      const scopeAll = c.leadsScope === 'all';
      const source = scopeAll ? url.searchParams.get('source') || '' : c.source;
      const q = url.searchParams.get('q') || '';
      const csv = path.endsWith('.csv');
      const r = await env.LEADS.fetch(`https://leads.internal/leads?${new URLSearchParams({ source, q, format: csv ? 'csv' : 'json' })}`);
      if (!r.ok) return page(message(c, { nonce, title: 'Leads unavailable', text: 'The leads service did not respond. Try again shortly.', status: 'Error', path, home }), 502, { cache: 'no-store' });
      if (csv) {
        const safeSource = (source || 'all').replace(/[^a-z0-9-]/gi, '').slice(0, 40) || 'all';
        return new Response(r.body, {
          headers: {
            'content-type': 'text/csv; charset=utf-8',
            'content-disposition': `attachment; filename="leads-${safeSource}.csv"`,
            'cache-control': 'no-store',
            ...baseSecurityHeaders(),
          },
        });
      }
      const data = await r.json();
      return page(leadsView(c, { nonce, data, email: who.email, source: scopeAll ? source : '', q, sources: data.sourceList ?? [], paths }), 200, { cache: 'no-store' });
    }
  }
  return page(message(c, { nonce, title: 'Page not found', text: "That page doesn't exist.", path, home }), 404);
}

async function submitLead(c, request, env, back = '/') {
  const wantsJson = (request.headers.get('accept') ?? '').includes('application/json');
  const done = (ok, code) => {
    if (wantsJson) return json(ok ? { ok: true } : { ok: false, error: code, message: ERRORS[code] }, ok ? 200 : code === 'rate' ? 429 : 400);
    return Response.redirect(new URL(ok ? `${back}?joined=1` : `${back}?error=${code}#lead`, request.url).toString(), 303);
  };
  let form;
  try { form = await request.formData(); } catch { return done(false, 'email'); }
  const email = String(form.get('email') ?? '').trim().toLowerCase();
  if (!EMAIL.test(email) || email.length > 254) return done(false, 'email');
  if (form.get('consent') !== 'yes') return done(false, 'consent');
  const lf = c.leadForm;
  const extra = {};
  if (lf) {
    // Required fields come from the site's own content.json; the browser cannot loosen them.
    const name = String(form.get('name') ?? '').trim().slice(0, 120);
    if (lf.fields.includes('name') && !name) return done(false, 'name');
    if (lf.fields.includes('phone')) {
      const d = String(form.get('phone') ?? '').replace(/\D/g, '');
      const ten = d.length === 11 && d[0] === '1' ? d.slice(1) : d;
      if (!/^[2-9]\d{9}$/.test(ten)) return done(false, 'phone');
      extra.phone = `+1${ten}`;
      // The consent version is the one this site's content.json shows; the posted value is only the checkbox.
      if (lf.smsConsent && form.get('sms_consent') === 'yes') { extra.smsConsent = true; extra.smsConsentVersion = lf.smsConsent.version; }
    }
    if (lf.fields.includes('service')) {
      const service = String(form.get('service') ?? '');
      if (!lf.services.includes(service)) return done(false, 'service');
      extra.service = service;
    }
    if (lf.fields.includes('zip')) {
      const zip = String(form.get('zip') ?? '').trim();
      if (!/^\d{5}$/.test(zip)) return done(false, 'zip');
      extra.zip = zip;
    }
  }
  const body = {
    ...extra,
    email,
    name: String(form.get('name') ?? '').trim().slice(0, 120) || null,
    interest: String(form.get('interest') ?? '').trim().slice(0, 280) || null,
    consentVersion: String(form.get('consent_version') ?? '').slice(0, 20),
    token: String(form.get('cf-turnstile-response') ?? ''),
    // Server-side facts. The browser cannot choose the source tag.
    source: c.source,
    siteKey: env.TURNSTILE_SITE_KEY ?? '',
    host: new URL(request.url).hostname,
    ip: request.headers.get('cf-connecting-ip') ?? '',
    ua: (request.headers.get('user-agent') ?? '').slice(0, 300),
  };
  let r;
  try {
    r = await env.LEADS.fetch('https://leads.internal/lead', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  } catch { return done(false, 'server'); }
  if (r.ok) return done(true);
  const { error } = await r.json().catch(() => ({ error: 'server' }));
  return done(false, ['verify', 'rate', 'email', 'consent', 'phone', 'zip'].includes(error) ? error : 'server');
}

// Names (never values) of the Worker config passkey auth needs but this deployment lacks.
// Secrets come from Doppler duganlabs/repository via tools/deploy/deploy.sh.
function missingAuthConfig(env, { needOwners = true } = {}) {
  const missing = [];
  if (!env.LEADS) missing.push('LEADS (service binding)');
  if (!env.OWNER_AUTH_SECRET) missing.push('OWNER_AUTH_SECRET');
  if (needOwners && allowedOwners(env).length === 0) missing.push('OWNER_EMAILS');
  return missing;
}

/** Where to send an owner right after sign-in: the proxied site on private.<domain>, the hub elsewhere. */
export const landingPath = (url, env = {}, options = {}) => {
  if (options.ownerMount) return String(options.ownerMount).replace(/\/+$/, '') || '/owner';
  return url.hostname.startsWith('private.') || url.hostname === env.PRIVATE_HOST || LOCAL_HOSTS.has(url.hostname) ? '/' : '/app/';
};

/** WebAuthn rpId is the site's registrable domain so apex, www, and app hosts share credentials. */
export function relyingPartyId(c, url) {
  const host = url.hostname;
  const domain = c?.domain;
  if (domain && (host === domain || host.endsWith('.' + domain))) return domain;
  return host;
}

function ownerHandles(env) {
  return String(env.OWNER_HANDLES ?? '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
}

function sessionEmailFor(match, env) {
  const owners = allowedOwners(env);
  const email = String(match?.email ?? '').trim().toLowerCase();
  if (email && owners.includes(email)) return email;
  const handle = String(match?.handle ?? '').trim().toLowerCase();
  if (handle && ownerHandles(env).includes(handle) && owners[0]) return owners[0];
  return '';
}

function spkiOf(passkey) {
  const raw = passkey.public_key_spki || passkey.public_key;
  if (!raw) return '';
  try {
    return coseB64url(coseToSpki(raw));
  } catch {
    return '';
  }
}

async function fetchAppPasskeys(env) {
  if (!env.APP?.fetch) return [];
  try {
    const r = await env.APP.fetch('https://app.internal/internal/owner-passkeys');
    if (!r.ok) return [];
    const body = await r.json().catch(() => ({}));
    return (body.passkeys ?? []).flatMap((p) => {
      const public_key_spki = spkiOf(p);
      const credential_id = p.credential_id || p.id;
      if (!public_key_spki || !credential_id) return [];
      return [{
        credential_id,
        email: p.email ?? '',
        handle: p.handle ?? '',
        public_key_spki,
        alg: p.alg ?? -7,
        counter: Number(p.counter ?? 0),
        source: 'app',
      }];
    });
  } catch {
    return [];
  }
}

async function listOwnerPasskeys(env) {
  const fromLeads = [];
  if (env.LEADS?.fetch) {
    try {
      const pkRes = await env.LEADS.fetch('https://leads.internal/auth/passkeys');
      if (pkRes.ok) {
        const { passkeys = [] } = await pkRes.json();
        for (const p of passkeys) {
          fromLeads.push({
            credential_id: p.credential_id,
            email: p.email ?? '',
            handle: p.handle ?? '',
            label: p.label ?? '',
            rp_id: p.rp_id ?? '',
            public_key_spki: p.public_key_spki,
            alg: p.alg ?? -7,
            counter: Number(p.counter ?? 0),
            source: 'leads',
          });
        }
      }
    } catch { /* soft-fail; APP store may still have the key */ }
  }
  const fromApp = await fetchAppPasskeys(env);
  const seen = new Set(fromLeads.map((p) => p.credential_id));
  return fromLeads.concat(fromApp.filter((p) => !seen.has(p.credential_id)));
}

// owner_passkeys is shared by every site. rp_id is the WebAuthn rpId a passkey
// was registered under or first succeeded on (lazy tag). Untagged rows (no rp_id)
// are still offered at login so an existing key cannot lock the owner out.
const passkeyRp = (p) => {
  const col = String(p.rp_id ?? '').trim().toLowerCase();
  if (col) return col;
  return /@([a-z0-9.-]+)$/i.exec(String(p.label ?? ''))?.[1]?.toLowerCase() ?? null;
};
const passkeyFitsRp = (p, rpId) => {
  if (p.source === 'app') return true;
  const rp = passkeyRp(p);
  return rp === null || rp === rpId;
};

/** Hide "Set up a passkey" only when a passkey is tagged for this rpId (or an APP-store key exists for this site). Untagged keys stay offered at login until one succeeds and is tagged. */
async function hasEnrolledPasskey(c, url, env) {
  try {
    const rpId = relyingPartyId(c, url);
    const list = await listOwnerPasskeys(env);
    return list.some((p) => {
      if (p.source === 'app') return true;
      return String(p.rp_id ?? '').trim().toLowerCase() === rpId;
    });
  } catch {
    return false;
  }
}

async function bumpPasskeyCounter(env, match, counter, rpId) {
  if (match.source === 'app' && env.APP?.fetch) {
    try {
      await env.APP.fetch('https://app.internal/internal/owner-passkeys/counter', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ credentialId: match.credential_id, counter, rpId }),
      });
    } catch { /* verification already succeeded */ }
    return;
  }
  if (env.LEADS?.fetch) {
    await env.LEADS.fetch('https://leads.internal/auth/passkeys/counter', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ credentialId: match.credential_id, counter, rpId }),
    });
  }
}


function notConfigured(missing) {
  return json(
    { ok: false, message: `Passkey auth is not configured on this deployment (missing: ${missing.join(', ')}).`, missing },
    503,
  );
}

async function authLoginOptions(c, url, env) {
  const missing = missingAuthConfig(env);
  if (missing.length) return notConfigured(missing);
  const rpId = relyingPartyId(c, url);
  const challenge = randomChallenge();
  const expiresAt = new Date(Date.now() + 5 * 60 * 1000).toISOString();
  const chRes = await env.LEADS.fetch('https://leads.internal/auth/challenge', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ challenge, purpose: 'login', rpId, expiresAt }),
  });
  if (!chRes.ok) return json({ ok: false, message: 'Auth service unavailable.' }, 502);
  const passkeys = await listOwnerPasskeys(env);
  return json({
    ok: true,
    challenge,
    rpId,
    allowCredentials: passkeys.filter((p) => passkeyFitsRp(p, rpId)).map((p) => ({ id: p.credential_id, type: 'public-key' })),
  });
}

async function authLoginVerify(c, url, request, env, options = {}) {
  const missing = missingAuthConfig(env);
  if (missing.length) return notConfigured(missing);
  const body = await request.json().catch(() => null);
  if (!body?.credentialId || !body?.challenge || !body?.clientDataJSON || !body?.authenticatorData || !body?.signature) {
    return json({ ok: false, message: 'Missing passkey assertion fields.' }, 400);
  }
  const rpId = relyingPartyId(c, url);
  const consumeRes = await env.LEADS.fetch('https://leads.internal/auth/challenge/consume', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ challenge: body.challenge, purpose: 'login', rpId }),
  });
  if (!consumeRes.ok) return json({ ok: false, message: 'Challenge expired or invalid.' }, 401);

  const passkeys = await listOwnerPasskeys(env);
  const match = passkeys.find((p) => p.credential_id === body.credentialId);
  const email = sessionEmailFor(match, env);
  if (!match || !email) {
    return json({ ok: false, message: "That passkey isn't registered for this site." }, 401);
  }

  const verified = await verifyWebAuthnAssertion({
    clientDataJSON: body.clientDataJSON,
    authenticatorData: body.authenticatorData,
    signature: body.signature,
    publicKeySpki: match.public_key_spki,
    expectedChallenge: body.challenge,
    expectedOrigin: url.origin,
    expectedRpId: rpId,
    previousCounter: Number(match.counter ?? 0),
  });
  if (!verified.ok) return json({ ok: false, message: 'Passkey signature verification failed.' }, 401);

  await bumpPasskeyCounter(env, match, verified.counter, rpId);

  const token = await signOwnerSession(email, env.OWNER_AUTH_SECRET);
  const res = json({ ok: true, email, redirect: landingPath(url, env, options) });
  const headers = new Headers(res.headers);
  headers.append('set-cookie', buildOwnerSessionCookie(token, { secure: url.protocol === 'https:' }));
  return new Response(res.body, { status: 200, headers });
}

async function authorizeRegistration(request, env, email, setupToken) {
  const owners = allowedOwners(env);
  const normalized = String(email ?? '').trim().toLowerCase();
  if (!normalized || !owners.includes(normalized)) return { ok: false, message: "That email isn't authorized to set up a passkey on this site." };
  const existingOwner = await requireOwner(request, env);
  if (!existingOwner.deny) return { ok: true, email: normalized };
  if (env.OWNER_SETUP_TOKEN && setupToken && (await timingSafeEqual(setupToken, env.OWNER_SETUP_TOKEN))) {
    return { ok: true, email: normalized };
  }
  return { ok: false, message: "That setup token isn't valid." };
}

async function authRegisterOptions(c, url, request, env) {
  const missing = missingAuthConfig(env, { needOwners: false });
  if (missing.length) return notConfigured(missing);
  const body = await request.json().catch(() => null);
  const gate = await authorizeRegistration(request, env, body?.email, body?.setupToken);
  if (!gate.ok) return json({ ok: false, message: gate.message }, 403);

  const rpId = relyingPartyId(c, url);
  const challenge = randomChallenge();
  const expiresAt = new Date(Date.now() + 5 * 60 * 1000).toISOString();
  const chRes = await env.LEADS.fetch('https://leads.internal/auth/challenge', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ challenge, purpose: 'register', email: gate.email, rpId, expiresAt }),
  });
  if (!chRes.ok) return json({ ok: false, message: 'Auth service unavailable.' }, 502);
  return json({
    ok: true,
    challenge,
    rpId,
    rpName: c.name,
    userId: b64urlEncode(new TextEncoder().encode(gate.email)),
  });
}

async function authRegisterVerify(c, url, request, env, options = {}) {
  const missing = missingAuthConfig(env, { needOwners: false });
  if (missing.length) return notConfigured(missing);
  const body = await request.json().catch(() => null);
  const gate = await authorizeRegistration(request, env, body?.email, body?.setupToken);
  if (!gate.ok) return json({ ok: false, message: gate.message }, 403);
  if (!body?.credentialId || !body?.challenge || !body?.clientDataJSON || !body?.publicKeySpki) {
    return json({ ok: false, message: 'Missing passkey registration fields.' }, 400);
  }

  const rpId = relyingPartyId(c, url);
  const consumeRes = await env.LEADS.fetch('https://leads.internal/auth/challenge/consume', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ challenge: body.challenge, purpose: 'register', rpId }),
  });
  if (!consumeRes.ok) return json({ ok: false, message: 'Challenge expired or invalid.' }, 401);

  const verified = await verifyWebAuthnRegistration({
    clientDataJSON: body.clientDataJSON,
    publicKeySpki: body.publicKeySpki,
    alg: body.alg ?? -7,
    expectedChallenge: body.challenge,
    expectedOrigin: url.origin,
  });
  if (!verified.ok) return json({ ok: false, message: 'Passkey registration check failed.' }, 400);

  const saveRes = await env.LEADS.fetch('https://leads.internal/auth/passkeys', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      credentialId: body.credentialId,
      email: gate.email,
      publicKeySpki: body.publicKeySpki,
      alg: body.alg ?? -7,
      counter: 0,
      label: `${String(body.label ?? 'Owner passkey').slice(0, 60)} @${rpId}`,
      rpId,
    }),
  });
  if (!saveRes.ok) return json({ ok: false, message: 'Could not save passkey.' }, 502);

  const token = await signOwnerSession(gate.email, env.OWNER_AUTH_SECRET);
  const res = json({ ok: true, email: gate.email, redirect: landingPath(url, env, options) }, 201);
  const headers = new Headers(res.headers);
  headers.append('set-cookie', buildOwnerSessionCookie(token, { secure: url.protocol === 'https:' }));
  return new Response(res.body, { status: 201, headers });
}
