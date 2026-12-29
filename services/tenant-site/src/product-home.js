import { baseSecurityHeaders, productHomeCss } from '@duganlabs/basenative';

const sheet = '/_bn/product-home.css';

// Called *inside* the owner gate. Only /site is mapped to the upstream root.
// A same-origin link works with the Pages CSP without changing any script,
// style policy, or the independent cache keys for the original assets.
export function withProductHome(upstream, content, kind) {
  const css = productHomeCss(content, kind);
  return async (request, env, who) => {
    const { pathname } = new URL(request.url);
    const head = request.method === 'HEAD';
    if (!head && request.method !== 'GET') return upstream(request, env, who);
    if (pathname === sheet) {
      return new Response(head ? null : css, { headers: {
        ...baseSecurityHeaders(),
        'content-type': 'text/css; charset=utf-8',
        'cache-control': 'private, no-cache',
        vary: 'cookie',
      } });
    }
    if (pathname !== '/') return upstream(request, env, who);

    // A validator or range from a previous upstream build cannot describe
    // the composed document. Always request the entire small home page.
    const headers = new Headers(request.headers);
    for (const key of ['if-none-match', 'if-modified-since', 'range', 'if-range']) headers.delete(key);
    const response = await upstream(new Request(request, { headers }), env, who);
    if (response.status !== 200 || !/^text\/html\b/i.test(response.headers.get('content-type') ?? '')) return response;

    const out = new Headers(response.headers);
    for (const key of ['etag', 'last-modified', 'content-length', 'content-encoding', 'accept-ranges']) out.delete(key);
    if (head) return new Response(null, { headers: out });
    const html = (await response.text())
      .replace(/<meta name="color-scheme" content="light"\s*\/?>/i, '<meta name="color-scheme" content="light dark">')
      .replace(/<link rel="preload" href="\/fonts\/Inter\.ttf"[^>]*>/i, '')
      .replace(/<\/head>/i, `<link rel="stylesheet" href="${sheet}"></head>`);
    return new Response(html, { headers: out });
  };
}
