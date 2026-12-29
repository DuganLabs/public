import { describe, expect, it } from 'vitest';
import { faviconLinks, icoPath, svgPath } from './favicon.generated.js';
import { greenputFavicon } from './favicon.js';

const icon = (path: string, method = 'GET') =>
  greenputFavicon(new Request('https://greenput.com' + path, { method }));

describe('GreenPut tab artwork', () => {
  it('advertises the scalable mark last and serves matching legacy files', async () => {
    expect(
      [...faviconLinks.matchAll(/href="([^"]+)"/g)].map((m) => m[1]),
    ).toEqual([icoPath, svgPath]);
    for (const [path, fallback, type] of [
      [svgPath, '/favicon.svg', 'image/svg+xml'],
      [icoPath, '/favicon.ico', 'image/x-icon'],
    ] as const) {
      expect(path).not.toBe(fallback);
      const res = icon(path);
      expect(res?.headers.get('Content-Type')).toBe(type);
      expect(res?.headers.get('Cache-Control')).toContain('max-age=86400');
      const bytes = await res?.arrayBuffer();
      expect(bytes).toEqual(await icon(fallback)?.arrayBuffer());
      expect(icon(path, 'HEAD')?.body).toBeNull();
      expect(icon(path, 'POST')?.status).toBe(405);
      expect(icon(path + '/other')).toBeNull();
    }
    expect(await icon(svgPath)?.text()).toContain('#6ee7b7');
    expect((await icon(icoPath)?.arrayBuffer())?.slice(0, 4)).toEqual(
      new Uint8Array([0, 0, 1, 0]).buffer,
    );
  });
});
