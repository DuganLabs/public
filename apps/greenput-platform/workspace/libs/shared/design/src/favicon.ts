import {
  faviconIcoBase64,
  faviconSvgBase64,
  icoPath,
  svgPath,
} from './favicon.generated.js';

// Called only for first-party pages. Merchant artwork is resolved separately.
export function greenputFavicon(request: Request): Response | null {
  const { pathname } = new URL(request.url);
  const svg = pathname === svgPath || pathname === '/favicon.svg';
  if (!svg && pathname !== icoPath && pathname !== '/favicon.ico') return null;
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return new Response(null, { status: 405, headers: { Allow: 'GET, HEAD' } });
  }
  const body =
    request.method === 'HEAD'
      ? null
      : Uint8Array.from(atob(svg ? faviconSvgBase64 : faviconIcoBase64), (c) =>
          c.charCodeAt(0),
        );
  return new Response(body, {
    headers: {
      'Content-Type': svg ? 'image/svg+xml' : 'image/x-icon',
      'Cache-Control': 'public, max-age=86400, no-transform',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
