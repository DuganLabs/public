import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { extname } from 'node:path';
import { OWNER_SESSION_COOKIE, signOwnerSession } from '@duganlabs/basenative';
import { buildSeedSql } from '../../../tools/greenput/seed-all-domains.mjs';
import { d1 } from '../../leads/test/_d1.mjs';
import { compiledWorker, fingerprint } from './_compiled-worker.mjs';
import marketing from '../../../dist/marketing/index.js';

const docs = new URL('../../../apps/basenative-framework/workspace/dist/', import.meta.url);
const assets = new URL('../../../apps/greenput-platform/workspace/apps/marketing/assets/', import.meta.url);
const csp = readFileSync(new URL('_headers', docs), 'utf8').match(/Content-Security-Policy: (.+)/)[1];
const types = {
  '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.json': 'application/json',
  '.md': 'text/markdown', '.png': 'image/png', '.ico': 'image/x-icon',
  '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.webp': 'image/webp', '.svg': 'image/svg+xml',
};

function file(root, path, headers = {}) {
  const url = new URL(path.slice(1), root);
  assert.ok(url.href.startsWith(root.href));
  if (!existsSync(url)) return null;
  return new Response(readFileSync(url), { headers: {
    'content-type': types[extname(path)] ?? 'application/octet-stream',
    ...headers,
  } });
}

// Exercise the compiled gate with the real Pages export and Wrangler's dry-run
// bundle. No live hosts, real sessions, email, or production D1 are involved.
export async function productHomes(t) {
  const worker = await compiledWorker(fingerprint().sha256);
  const { db, DB } = d1();
  t.after(() => db.close());
  db.exec(buildSeedSql());
  t.mock.method(globalThis, 'fetch', async (input, init) => {
    const request = new Request(input, init);
    const url = new URL(request.url);
    assert.equal(url.origin, 'https://basenative-docs.pages.dev');
    assert.equal(request.headers.has('cookie'), false);
    const path = extname(url.pathname) ? url.pathname : url.pathname.replace(/\/?$/, '/index.html');
    return file(docs, path, path.endsWith('.html') ? { 'content-security-policy': csp } : {})
      ?? new Response(null, { status: 404 });
  });
  const env = {
    DB, OWNER_AUTH_SECRET: crypto.randomUUID(), OWNER_EMAILS: 'reader@example.com',
    UPSTREAM_GREENPUT: { fetch(request) {
      assert.equal(request.headers.has('cookie'), false);
      const { pathname } = new URL(request.url);
      return (pathname !== '/' && file(assets, pathname)) || marketing.fetch(request, {}, {});
    } },
  };
  const token = await signOwnerSession(env.OWNER_EMAILS, env.OWNER_AUTH_SECRET);
  return url => worker.fetch(new Request(url, { headers: { cookie: OWNER_SESSION_COOKIE + '=' + token } }), env);
}
