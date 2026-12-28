// Security headers for every BaseNative-rendered Worker response (ADR 0008, P2:
// moved out of the old coming-soon kit unchanged).
export function baseSecurityHeaders() {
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

export function htmlHeaders(nonce, { allowFonts = false, allowTurnstile = false, allowScript = false, analytics = false, extra = {} } = {}) {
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
      ...(allowFonts ? ["font-src 'self'"] : []),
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

/** JSON response with the same security headers and no caching. */
export const json = (body, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      ...baseSecurityHeaders(),
    },
  });
