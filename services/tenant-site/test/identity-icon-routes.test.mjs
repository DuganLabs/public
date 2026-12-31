import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createTenantSiteWorker } from '../src/index.js';
import { memoryTenantConfigStore } from '@duganlabs/greenput';
import { BRAND_FAVICON_ALIASES, COMING_SOON_FAVICON, BASENATIVE_FAVICON, GREENPUT_FAVICON_PATH, GREENPUT_ICO_PATH } from '@duganlabs/basenative/logo';
import { loadAllDomainConfigs } from '../../../tools/greenput/seed-all-domains.mjs';
import { signOwnerSession, OWNER_SESSION_COOKIE } from '../../../libs/basenative/src/auth/webauthn.js';

const filenames = ['favicon.svg', 'favicon.ico', 'favicon-light.png', 'favicon-dark.png', 'apple-touch-icon.png'];
function fixture(configs = loadAllDomainConfigs()) {
  const store = memoryTenantConfigStore();
  configs.forEach((cfg, idx) => {
    store.publishVersion(idx + 1, cfg.manifest, { slug: cfg.slug });
    for (const host of cfg.hostnames) store.registerHostname({ ...host, tenantId: idx + 1, customDomainActive: true });
  });
  return createTenantSiteWorker({ store, enablePrivateApps: true });
}

test('registered apex and private hosts serve byte-identical bundled icons and empty HEAD responses', async t => {
  t.mock.method(globalThis, 'fetch', () => assert.fail('unexpected external request'));
  const configs = loadAllDomainConfigs();
  const worker = fixture(configs);
  assert.equal(configs.length, 11);
  let checked = 0;
  for (const { domain, slug } of configs) for (const name of filenames) {
    const expected = readFileSync(new URL('../tenants/' + slug + '/brand/' + name, import.meta.url));
    const type = name.endsWith('.svg') ? 'image/svg+xml' : name.endsWith('.ico') ? 'image/x-icon' : 'image/png';
    for (const prefix of ['', 'private.']) for (const method of ['GET', 'HEAD']) {
      const path = `https://${prefix}${domain}/${name}`;
      const response = await worker.fetch(new Request(path, { method }), {});
      assert.equal(response.status, 200, path);
      assert.equal(response.headers.get('content-type').split(';')[0], type, path);
      assert.equal(response.headers.get('set-cookie'), null, path);
      const actual = Buffer.from(await response.arrayBuffer());
      assert.ok(method === 'HEAD' ? actual.length === 0 : actual.equals(expected), method + ' ' + path);
      checked++;
    }
  }
  assert.equal(checked, 220);
});

test('asset selection cannot extend to alias, unregistered or mismatched tenant hosts', async t => {
  t.mock.method(globalThis, 'fetch', () => assert.fail('unexpected external request'));
  const configs = loadAllDomainConfigs();
  const greenput = configs.find(c => c.slug === 'greenput');
  // Same mark/site name does not identify a canonical first-party hostname.
  const unrelated = structuredClone(greenput);
  unrelated.hostnames = [{ hostname: 'unrelated.example.invalid', role: 'public_apex' }];
  const worker = fixture([unrelated]);
  assert.equal((await worker.fetch(new Request('https://unrelated.example.invalid' + GREENPUT_FAVICON_PATH))).status, 404);
  assert.equal((await worker.fetch(new Request('https://unrelated.example.invalid/favicon-light.png'), {})).status, 404);
  const fallback = await worker.fetch(new Request('https://unrelated.example.invalid/favicon.ico'), {});
  assert.equal(fallback.status, 200);
  assert.ok(!Buffer.from(await fallback.arrayBuffer()).equals(readFileSync(new URL('../tenants/greenput/brand/favicon.ico', import.meta.url))));
  assert.equal((await worker.fetch(new Request('https://private.unrelated.example.invalid/favicon-light.png'), {})).status, 404);
  const normal = fixture(configs);
  for (const name of filenames) {
    assert.equal((await normal.fetch(new Request('https://account.greenput.com/' + name))).status, 404);
  }
  for (const path of Object.values(BASENATIVE_FAVICON)) {
    assert.equal((await normal.fetch(new Request('https://warrenmd.com' + path))).status, 404);
    assert.equal((await worker.fetch(new Request('https://unrelated.example.invalid' + path))).status, 404);
  }
  assert.equal((await normal.fetch(new Request('https://www.greenput.com/favicon-light.png'), {})).status, 301);
  assert.equal((await normal.fetch(new Request('https://greenput.com/favicon-light.png?other=1'), {})).status, 404);
  assert.equal((await normal.fetch(new Request('https://greenput.com/favicon-light.png/other'), {})).status, 404);
  assert.notEqual((await normal.fetch(new Request('https://greenput.com/favicon-light.png', { method: 'POST' }), {})).headers.get('content-type'), 'image/png');
});


function checkGreenPutHead(head, url) {
  const icons = [...head.matchAll(/<link rel="(?:alternate )?icon"[^>]*>/g)].map(match => match[0]);
  assert.deepEqual(icons.map(tag => tag.match(/href="([^"]+)"/)[1]), [GREENPUT_ICO_PATH, GREENPUT_FAVICON_PATH], url);
  assert.match(icons[1], /type="image\/svg\+xml"/);
  assert.match(icons[1], /sizes="any"/);
  assert.doesNotMatch(icons.join(''), / media=/);
}

test('landing, legal, private login and signed-in hubs link only to their serving icon variants', async t => {
  t.mock.method(globalThis, 'fetch', () => assert.fail('unexpected external request'));
  const configs = loadAllDomainConfigs();
  // A published revision can still predate the approved BaseNative colors.
  const baseNative = configs.find(config => config.slug === 'basenative');
  const prior = structuredClone(baseNative.manifest);
  prior.brand.secondary = '#836700';
  const worker = fixture(configs.map(config => config === baseNative ? { ...config, manifest: prior } : config));
  const env = { OWNER_EMAILS: 'owner@example.com', OWNER_AUTH_SECRET: 'synthetic-icon-route-auth-fixture' };
  const signedIn = await signOwnerSession(env.OWNER_EMAILS, env.OWNER_AUTH_SECRET);
  for (const { domain, slug } of configs) {
    const privateOrigin = 'https://private.' + domain;
    const mount = ['pendingbusiness', 't4bs'].includes(slug) ? '/owner' : '';
    const expected = (path) => {
      if (path === '/') return {
        [COMING_SOON_FAVICON.ico]: 'favicon-coming-soon-v1.ico',
        [COMING_SOON_FAVICON.png]: 'favicon-coming-soon-v1.png',
        [slug === 'basenative' ? BASENATIVE_FAVICON.lock : COMING_SOON_FAVICON.svg]: 'favicon-coming-soon-v1.svg',
        '/apple-touch-brand-v2.png': 'apple-touch-icon.png',
      };
      if (slug === 'greenput') return {
        [GREENPUT_ICO_PATH]: 'favicon.ico', [GREENPUT_FAVICON_PATH]: 'favicon.svg',
        '/apple-touch-icon.png': 'apple-touch-icon.png',
      };
      const prefix = path === '/login' || path === '/hub' ? mount : '';
      return Object.fromEntries(Object.entries(BRAND_FAVICON_ALIASES).map(([alias, file]) => [
        prefix + (alias === '/favicon-brand-v2.svg' && slug === 'basenative' ? BASENATIVE_FAVICON.brand : alias), file.slice(1),
      ]));
    };
    for (const path of ['/', '/privacy', '/terms', '/login', '/hub']) {
      const url = new URL(path, 'https://' + domain);
      if (path === '/login') url.href = privateOrigin + '/login';
      if (path === '/hub') url.href = privateOrigin + (mount || '/');
      const headers = path === '/hub' ? {cookie: OWNER_SESSION_COOKIE + '=' + encodeURIComponent(signedIn)} : {};
      let response = await worker.fetch(new Request(url, { headers }), env);
      if (path === '/login' && mount) {
        assert.equal(response.status, 301);
        const login = new URL(response.headers.get('location'), url);
        assert.equal(login.origin, url.origin);
        assert.equal(login.pathname, mount + '/login');
        response = await worker.fetch(new Request(login), env);
      }
      assert.equal(response.status, 200, url.href);
      const head = (await response.text()).split('</head>')[0];
      const paths = [...head.matchAll(/<link rel="(?:icon|alternate icon|apple-touch-icon)" href="([^"]+)"/g)].map(match => match[1]);
      const assets = expected(path);
      assert.deepEqual([...paths].sort(), Object.keys(assets).sort(), url.href);
      for (const href of paths) {
        const iconURL = new URL(href, url);
        const asset = await worker.fetch(new Request(iconURL), {});
        assert.equal(asset.status, 200, iconURL.href);
        assert.equal(asset.headers.get('set-cookie'), null, iconURL.href);
        assert.deepEqual(Buffer.from(await asset.arrayBuffer()),
          readFileSync(new URL('../tenants/' + slug + '/brand/' + assets[href], import.meta.url)), iconURL.href);
      }
      if (slug === 'greenput' && path !== '/') checkGreenPutHead(head, url.href);
    }
    if (mount) {
      const login = await worker.fetch(new Request(privateOrigin + mount), env);
      assert.equal(login.status, 302);
      assert.equal(login.headers.get('location'), mount + '/login');
      for (const suffix of Object.keys(BRAND_FAVICON_ALIASES)) {
        assert.equal((await worker.fetch(new Request(privateOrigin + suffix))).status, 404);
        assert.equal((await worker.fetch(new Request(privateOrigin + mount + suffix + '?foreign=1'))).status, 404);
        assert.equal((await worker.fetch(new Request(privateOrigin + mount + suffix, {method: 'POST'}))).status, 404);
        const head = await worker.fetch(new Request(privateOrigin + mount + suffix, {method: 'HEAD'}));
        assert.equal(head.status, 200);
        assert.equal(head.body, null);
      }
    }
  }
});

test('coming-soon locks are asset-only, redirect through www, and disappear on launch/private roles', async t => {
  t.mock.method(globalThis, 'fetch', () => assert.fail('unexpected external request'));
  const worker = fixture();
  const get = (host, name, method = 'GET', env = {}) =>
    worker.fetch(new Request(`https://${host}${name}`, { method }), env);
  const domain = 'warrenmd.com';
  const launched = { TENANT_PUBLICATION_SITE: 'warrenmd', TENANT_LAUNCH_SITE: 'warrenmd' };
  assert.doesNotMatch(await (await get(domain, '/', 'GET', launched)).text(), /favicon-coming-soon/);
  for (const path of Object.values(COMING_SOON_FAVICON)) {
    const expected = readFileSync(new URL('../tenants/warrenmd/brand' + path, import.meta.url));
    const response = await get(domain, path);
    assert.equal(response.status, 200, path);
    assert.equal(response.headers.get('set-cookie'), null);
    assert.ok(Buffer.from(await response.arrayBuffer()).equals(expected), path);
    assert.equal((await get(domain, path, 'HEAD')).body, null);
    assert.equal((await get(domain, path, 'GET', launched)).status, 404, path);
    assert.equal((await get('private.' + domain, path)).status, 404, path);
    assert.equal((await get(domain, path, 'POST')).status, 404, path);
    const www = await get('www.' + domain, path);
    assert.equal(www.status, 301);
    assert.equal(www.headers.get('location'), 'https://' + domain + path);
  }
});

test('versioned GreenPut tabs serve the same generated bytes before sign-in only on enabled GreenPut hosts', async t => {
  t.mock.method(globalThis, 'fetch', () => assert.fail('unexpected external request'));
  const worker = fixture();
  const env = {
    GREENPUT_OWNER_ID: 'synthetic-owner', GREENPUT_OVERVIEW_ENABLED: 'true',
    UPSTREAM_GREENPUT: { fetch: () => assert.fail('unexpected marketing upstream request') },
  };
  const get = (host, path, method = 'GET', config = env) =>
    worker.fetch(new Request('https://' + host + path, { method }), config);
  const admin = await get('admin.greenput.com', '/login');
  assert.equal(admin.status, 200);
  checkGreenPutHead((await admin.text()).split('</head>')[0], 'admin login');
  for (const [path, file, type] of [
    [GREENPUT_FAVICON_PATH, 'favicon.svg', 'image/svg+xml'],
    [GREENPUT_ICO_PATH, 'favicon.ico', 'image/x-icon'],
  ]) {
    assert.notEqual(path, '/' + file);
    const expected = readFileSync(new URL('../tenants/greenput/brand/' + file, import.meta.url));
    for (const host of ['greenput.com', 'private.greenput.com', 'admin.greenput.com']) {
      for (const method of ['GET', 'HEAD']) {
        const res = await get(host, path, method);
        assert.equal(res.status, 200, host + path);
        assert.equal(res.headers.get('content-type').split(';')[0], type);
        assert.match(res.headers.get('cache-control'), host.startsWith('admin.') ? /private, no-store/ : /public, max-age=86400/);
        assert.equal(res.headers.get('set-cookie'), null);
        assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
        const bytes = Buffer.from(await res.arrayBuffer());
        assert.ok(method === 'HEAD' ? !bytes.length : bytes.equals(expected), method + ' ' + host + path);
      }
      assert.equal((await get(host, path + '?other=1')).status, 404);
      assert.equal((await get(host, path, 'POST')).status, 404);
    }
    const www = await get('www.greenput.com', path);
    assert.equal(www.status, 301);
    assert.equal(www.headers.get('location'), 'https://greenput.com' + path);
    for (const host of ['account.greenput.com', 'basenative.com', 'admin.basenative.com']) {
      assert.equal((await get(host, path)).status, 404, host + path);
    }
    assert.equal((await get('admin.greenput.com', path, 'GET', {})).status, 404);
  }
});
