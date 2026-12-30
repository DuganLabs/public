import test from 'node:test';
import assert from 'node:assert/strict';
import { buildSeedSql } from '../../../tools/greenput/seed-all-domains.mjs';
import { OWNER_SESSION_COOKIE, signOwnerSession } from '@duganlabs/basenative';
import { GREENPUT_ICON_LINKS } from '@duganlabs/basenative/logo';
import { d1 } from '../../leads/test/_d1.mjs';
import tenant from '../src/index.js';

const sheet = '/_bn/product-home.css';
const csp = "default-src 'self'; style-src 'self'";
const body = '<body><main>Product home</main><script src="/app.js"></script></body>';

for (const [name, original, accent] of [
  ['greenput', '/css/gp4.css', '#0b6b45'],
  ['basenative', '/site.css?v=example', '#f5c518'],
]) test(name + ' styles just the gated home while retaining upstream behavior', async t => {
  const { db, DB } = d1();
  db.exec(buildSeedSql());
  t.after(() => db.close());
  const calls = [];
  const legacy = '<link rel="icon" type="image/svg+xml" href="/favicon.svg">\n<link rel="mask-icon" href="/favicon.svg" color="#0F0E0C">';
  const html = `<head><meta name="color-scheme" content="light">${legacy}<link rel="stylesheet" href="${original}"></head>${body}`;
  const respond = (input, init) => {
    const request = new Request(input, init);
    calls.push(request);
    return new Response(request.method === 'HEAD' ? null : html, { headers: {
      'content-type': 'text/html; charset=utf-8', 'content-security-policy': csp,
      'set-cookie': 'test=ignored', etag: '"upstream"', 'content-length': String(html.length),
    } });
  };
  t.mock.method(globalThis, 'fetch', respond);
  const env = {
    DB, OWNER_AUTH_SECRET: crypto.randomUUID(), OWNER_EMAILS: 'reader@example.com',
    UPSTREAM_GREENPUT: { fetch: respond },
  };
  const origin = 'https://private.' + name + '.com';
  const token = await signOwnerSession(env.OWNER_EMAILS, env.OWNER_AUTH_SECRET);
  const get = (path, method = 'GET', owner = true) => tenant.fetch(new Request(origin + path, {
    method, headers: owner ? { cookie: OWNER_SESSION_COOKIE + '=' + token, 'if-none-match': '"old"' } : {},
  }), env);

  for (const path of ['/site', sheet]) {
    const anon = await get(path, 'GET', false);
    assert.equal(anon.status, 302);
    assert.equal(anon.headers.get('location'), '/login');
  }
  assert.equal(calls.length, 0);
  const home = await get('/site?view=home');
  assert.equal(home.status, 200);
  assert.equal(calls[0].url, (name === 'greenput' ? origin : 'https://basenative-docs.pages.dev') + '/?view=home');
  for (const key of ['cookie', 'if-none-match']) assert.equal(calls[0].headers.has(key), false);
  for (const key of ['etag', 'content-length', 'set-cookie']) assert.equal(home.headers.has(key), false);
  assert.equal(home.headers.get('content-security-policy'), csp);
  assert.equal(home.headers.get('cache-control'), 'private, no-cache');
  const page = await home.text();
  assert.ok(page.includes('content="light dark"'));
  assert.equal(page.includes(GREENPUT_ICON_LINKS), name === 'greenput');
  assert.equal(page.includes(legacy), name !== 'greenput');
  assert.ok(page.indexOf(original) > 0 && page.indexOf(sheet) > page.indexOf(original));
  assert.ok(page.endsWith(body));
  const styles = await get(sheet);
  assert.equal(calls.length, 1);
  assert.match(styles.headers.get('cache-control'), /private/);
  assert.match(styles.headers.get('content-type'), /^text\/css/);
  const css = await styles.text();
  assert.ok(css.includes('--color-tint: ' + accent));
  assert.ok(css.includes('/_bn/fonts/alata-latin.woff2'));
  assert.equal(css.includes('[data-gp4="1"]'), name === 'greenput');
  assert.equal(css.includes('[data-bn-hero-demo]'), name === 'basenative');
  for (const path of ['/site/', sheet]) {
    const head = await get(path, 'HEAD');
    assert.equal(head.status, 200);
    assert.equal(head.body, null);
    assert.equal(head.headers.has('content-length'), false);
  }
  assert.equal(await (await get('/features')).text(), html);
  assert.equal(await (await get('/site', 'POST')).text(), html);
});
