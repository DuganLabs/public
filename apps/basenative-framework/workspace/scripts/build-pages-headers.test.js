// node --test apps/basenative-framework/workspace/scripts/build-pages-headers.test.js
// Regression test: Cloudflare Pages _headers appends matching headers unless
// detached with `! Header-Name`. Without detaching X-Frame-Options and
// Content-Security-Policy on /playground/preview(/*), the live iframe inherits
// `DENY` + `frame-ancestors 'none'` from `/*`, leaving /playground stuck at
// "Not run yet".
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const BUILD_PAGES = path.join(path.dirname(fileURLToPath(import.meta.url)), 'build-pages.js');

test('build-pages.js detaches inherited X-Frame-Options and CSP on /playground/preview routes', () => {
  const src = readFileSync(BUILD_PAGES, 'utf8');
  assert.match(src, /!\s*\$\{k\}/, 'formatHeadersBlock must emit Cloudflare Pages `! Header` detach lines');
  for (const route of ["'/playground/preview'", "'/playground/preview/*'"]) {
    const idx = src.indexOf(route);
    assert.ok(idx > -1, `missing _headers block for ${route}`);
    const snippet = src.slice(idx, idx + 320);
    assert.match(
      snippet,
      /\['X-Frame-Options',\s*'Content-Security-Policy'\]/,
      `${route} must detach inherited X-Frame-Options and Content-Security-Policy`,
    );
  }
});
