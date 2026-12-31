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

test('GreenPut styles just the gated home while retaining upstream behavior', async t => {
  const original = '/css/gp4.css';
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
  const env = {
    DB, OWNER_AUTH_SECRET: crypto.randomUUID(), OWNER_EMAILS: 'reader@example.com',
    UPSTREAM_GREENPUT: { fetch: respond },
  };
  const origin = 'https://private.greenput.com';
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
  assert.equal(calls[0].url, origin + '/?view=home');
  for (const key of ['cookie', 'if-none-match']) assert.equal(calls[0].headers.has(key), false);
  for (const key of ['etag', 'content-length', 'set-cookie']) assert.equal(home.headers.has(key), false);
  assert.equal(home.headers.get('content-security-policy'), csp);
  assert.equal(home.headers.get('cache-control'), 'private, no-cache');
  const page = await home.text();
  assert.ok(page.includes('content="light dark"'));
  assert.ok(page.includes(GREENPUT_ICON_LINKS));
  assert.ok(!page.includes(legacy));
  assert.ok(page.indexOf(original) > 0 && page.indexOf(sheet) > page.indexOf(original));
  assert.ok(page.endsWith(body));
  const styles = await get(sheet);
  assert.equal(calls.length, 1);
  assert.match(styles.headers.get('cache-control'), /private/);
  assert.match(styles.headers.get('content-type'), /^text\/css/);
  const css = await styles.text();
  assert.ok(css.includes('--color-tint: #0b6b45'));
  assert.ok(css.includes('/_bn/fonts/alata-latin.woff2'));
  assert.ok(css.includes('[data-gp4="1"]'));
  for (const path of ['/site/', sheet]) {
    const head = await get(path, 'HEAD');
    assert.equal(head.status, 200);
    assert.equal(head.body, null);
    assert.equal(head.headers.has('content-length'), false);
  }
  assert.equal(await (await get('/features')).text(), html);
  assert.equal(await (await get('/site', 'POST')).text(), html);
});

test('BaseNative owner hub links once to the native Pages home and retains gated docs deep links', async t => {
  const { db, DB } = d1();
  db.exec(buildSeedSql());
  t.after(() => db.close());
  const calls = [];
  const html = '<head><meta name="color-scheme" content="light dark"><link rel="stylesheet" href="/site.css"></head>' + body;
  t.mock.method(globalThis, 'fetch', (input, init) => {
    const request = new Request(input, init);
    calls.push(request);
    return new Response(request.method === 'HEAD' ? null : html, { headers: {
      'content-type': 'text/html; charset=utf-8', 'content-security-policy': csp,
      'set-cookie': 'test=ignored', etag: '"pages"', 'content-length': String(html.length),
    } });
  });
  const env = { DB, OWNER_AUTH_SECRET: crypto.randomUUID(), OWNER_EMAILS: 'reader@example.com' };
  const token = await signOwnerSession(env.OWNER_EMAILS, env.OWNER_AUTH_SECRET);
  const wrongOwner = await signOwnerSession('other@example.com', env.OWNER_AUTH_SECRET);
  const get = (path, method = 'GET', session = token) => tenant.fetch(new Request('https://private.basenative.com' + path, {
    method, headers: session ? {
      cookie: OWNER_SESSION_COOKIE + '=' + session,
      authorization: 'Bearer fixture',
      'cf-access-jwt-assertion': 'fixture',
      'if-none-match': '"old"',
    } : {},
  }), env);

  for (const path of ['/', '/site', '/docs/', sheet]) {
    for (const session of [null, wrongOwner]) {
      const denied = await get(path, 'GET', session);
      assert.equal(denied.status, 302, path);
      assert.equal(denied.headers.get('location'), path === '/docs/' ? '/login?next=%2Fdocs%2F' : '/login', path);
    }
  }
  assert.equal((await get('/site', 'POST', null)).status, 403);
  assert.equal(calls.length, 0);

  const hub = await get('/');
  assert.equal(hub.status, 200);
  assert.match(hub.headers.get('cache-control'), /no-store/);
  const shortcuts = await hub.text();
  assert.equal((shortcuts.match(/href="\/site"/g) ?? []).length, 1);
  assert.match(shortcuts, /BaseNative tools/);
  assert.match(shortcuts, /BaseNative docs/);
  assert.equal((shortcuts.match(/href="\/docs\/"/g) ?? []).length, 1);
  assert.match(shortcuts, /href="\/pm"/);
  assert.equal(calls.length, 0);

  for (const [path, upstream] of [
    ['/site?view=home', '/?view=home'],
    ['/docs/?view=api', '/docs/?view=api'],
    ['/docs/api/components.md', '/docs/api/components.md'],
  ]) {
    const page = await get(path);
    assert.equal(page.status, 200);
    assert.equal(await page.text(), html);
    assert.equal(page.headers.get('etag'), '"pages"');
    assert.equal(page.headers.get('content-security-policy'), csp);
    assert.equal(page.headers.get('cache-control'), 'private, no-cache');
    assert.equal(page.headers.get('vary'), 'cookie');
    assert.equal(page.headers.has('set-cookie'), false);
    const forwarded = calls.at(-1);
    assert.equal(forwarded.url, 'https://basenative-docs.pages.dev' + upstream);
    assert.equal(forwarded.headers.get('if-none-match'), '"old"');
    for (const header of ['cookie', 'authorization', 'cf-access-jwt-assertion']) {
      assert.equal(forwarded.headers.has(header), false);
    }
  }

  const head = await get('/site/', 'HEAD');
  assert.equal(head.status, 200);
  assert.equal(head.body, null);
  assert.equal(head.headers.get('content-length'), String(html.length));
  assert.equal(calls.at(-1).url, 'https://basenative-docs.pages.dev/');
});
