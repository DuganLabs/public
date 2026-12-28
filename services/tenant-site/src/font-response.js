import { baseSecurityHeaders } from '@duganlabs/basenative/headers';
import assets from './font-assets.json' with { type: 'json' };

// Static, licensed assets only. Match the host's registered mount before any
// private upstream dispatch. No session material or tenant data in the response.
export function fontResponse(request, mount = '') {
  const url = new URL(request.url);
  const prefix = mount + '/_bn/fonts/';
  if (!url.pathname.startsWith(prefix)) return null;
  const file = url.pathname.slice(prefix.length);
  if (!['GET', 'HEAD'].includes(request.method) || url.search || !Object.hasOwn(assets, file)) {
    return new Response(null, { status: 404, headers: { ...baseSecurityHeaders(), 'cache-control': 'no-store' } });
  }
  return new Response(request.method === 'HEAD' ? null : Uint8Array.from(atob(assets[file]), c => c.charCodeAt(0)), {
    headers: {
      ...baseSecurityHeaders(),
      'content-type': file === 'OFL.txt' ? 'text/plain; charset=utf-8' : 'font/woff2',
      'cache-control': 'public, max-age=86400, no-transform',
      'cross-origin-resource-policy': 'same-origin',
    },
  });
}
