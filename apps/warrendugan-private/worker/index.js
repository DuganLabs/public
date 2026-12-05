// Legacy warrendugan.com site (formerly Worker `warrendugan-www`, source in the
// archived DuganLabs/warrendugan repo apps/www). Served only at
// private.warrendugan.com through dl-warrendugan's UPSTREAM binding, behind the
// shared owner passkey gate (libs/coming-soon createPrivateGate; home at /site).
// The old contact form wrote to the warrendugan-sys D1; visitors now use the
// apex lead form (dl-leads), so /contact is a static page and there is no D1.
const SECURITY_HEADERS = {
  'Content-Security-Policy': [
    "default-src 'self'",
    "script-src 'self' 'unsafe-inline' https://static.cloudflareinsights.com",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com",
    "img-src 'self' data: https://i.ytimg.com",
    "frame-src https://www.youtube.com https://www.youtube-nocookie.com",
    "connect-src 'self' https://cloudflareinsights.com",
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self' https://warrendugan.com",
  ].join('; '),
  'Strict-Transport-Security': 'max-age=31536000; includeSubDomains; preload',
  'X-Frame-Options': 'DENY',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'geolocation=(), microphone=(), camera=()',
  'Cross-Origin-Opener-Policy': 'same-origin',
};

function cacheControlFor(contentType) {
  if (!contentType) return null;
  if (contentType.startsWith('text/html')) {
    return 'public, max-age=300, stale-while-revalidate=86400';
  }
  if (contentType.startsWith('text/css') || contentType.startsWith('application/javascript')) {
    return 'public, max-age=3600, stale-while-revalidate=86400';
  }
  if (contentType.startsWith('image/')) {
    return 'public, max-age=86400, stale-while-revalidate=604800';
  }
  if (contentType.startsWith('application/xml') || contentType.startsWith('text/plain')) {
    return 'public, max-age=3600';
  }
  return null;
}

function withSecurityHeaders(response) {
  const headers = new Headers(response.headers);
  for (const [key, value] of Object.entries(SECURITY_HEADERS)) {
    headers.set(key, value);
  }
  if (response.status === 200) {
    const cc = cacheControlFor(headers.get('content-type'));
    if (cc) headers.set('cache-control', cc);
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

async function serveAsset(path, origin, headers, env) {
  const assetUrl = new URL(path, origin);
  return env.ASSETS.fetch(new Request(assetUrl, { headers }));
}

async function notFound(url, requestHeaders, env) {
  const asset = await serveAsset('/404.html', url.origin, requestHeaders, env);
  return new Response(asset.body, {
    status: 404,
    statusText: 'Not Found',
    headers: asset.headers,
  });
}

// ── Contact ───────────────────────────────────────────────────
//
// /ritual used to print a personal email address as a `mailto:` link, which
// is the same as publishing it: every scraper that walks the page takes it,
// and it cannot be un-published once taken. This form replaces it. The
// address appears nowhere in the markup, nowhere in the headers, and nowhere
// in a response body.
//
// POST-redirect-GET with no JavaScript: the page works with scripting off,
// and a refresh after sending cannot re-send. Messages land in the same D1
// the passkey-gated sys.warrendugan.com already reads, so there is somewhere
// to actually see them — see apps/sys/worker/migrations/0002.

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const { pathname } = url;

    if (pathname === '/contact' || pathname === '/contact/') {
      if (request.method !== 'GET' && request.method !== 'HEAD') {
        return withSecurityHeaders(new Response('Method Not Allowed', { status: 405, headers: { allow: 'GET, HEAD' } }));
      }
      return withSecurityHeaders(await serveAsset('/contact.html', url.origin, request.headers, env));
    }

    if (pathname === '/ritual' || pathname === '/ritual/') {
      return withSecurityHeaders(await serveAsset('/ritual.html', url.origin, request.headers, env));
    }

    if (pathname === '/404' || pathname === '/404.html') {
      return withSecurityHeaders(await notFound(url, request.headers, env));
    }

    const response = await env.ASSETS.fetch(new Request(request.url, { headers: request.headers }));
    if (response.status === 404) {
      return withSecurityHeaders(await notFound(url, request.headers, env));
    }
    return withSecurityHeaders(response);
  },
};
