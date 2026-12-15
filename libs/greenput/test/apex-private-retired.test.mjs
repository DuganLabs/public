// The duganlabs, greenput and warrendugan apex Workers are served by their tenant Worker alone (Dec 14, 2026 foundation card).
// private.<domain> used to forward every non-owner path to a legacy Worker over an UPSTREAM service binding
// (duganlabs-private, greenput-marketing, warrendugan-private). That forward is gone: no binding, no forwarded path.
// Each Worker is loaded from its real entry (apps/<site>/src/index.js, what the deploy bundles) with an UPSTREAM spy
// in env that fails the test if it is ever called.
import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { signOwnerSession, OWNER_SESSION_COOKIE } from '@duganlabs/basenative';

registerHooks({
  resolve(specifier, context, next) {
    const r = next(specifier, context);
    return r.url.endsWith('.json') ? { ...r, importAttributes: { type: 'json' } } : r;
  },
});

const root = new URL('../../../', import.meta.url);
const read = (p) => readFileSync(new URL(p, root), 'utf8');
const code = (src) => src.split('\n').filter((l) => !/^\s*(\/\/|#)/.test(l)).join('\n'); // drop comment lines
const SITES = [
  { app: 'duganlabs/www', domain: 'duganlabs.com', legacy: 'duganlabs-private', pm: '/pm' },
  { app: 'greenput', domain: 'greenput.com', legacy: 'greenput-marketing', pm: '/pm' },
  { app: 'warrendugan', domain: 'warrendugan.com', legacy: 'warrendugan-private', pm: '/pm' },
];
// Every path the legacy Workers answered (blog, ecosystem registry, sitemap, comparison redirect, marketing pages, contact, llms, assets).
const LEGACY_PATHS = ['/site', '/site/', '/blog', '/blog/hello', '/ecosystem', '/api/posts', '/api/posts/hello', '/api/ecosystem', '/api/ecosystem/categories', '/api/health', '/sitemap.xml', '/compare', '/contact', '/ritual', '/features', '/pricing', '/about', '/investors', '/llms.txt', '/llms-full.txt', '/openapi.json', '/agents.json', '/robots.txt/x', '/css/styles.css', '/js/app.js', '/screens/leads.webp', '/og/home.png', '/404.html'];
const SECRET = 'fixture-' + 'owner'.repeat(2);

function env(spy) {
  return {
    OWNER_AUTH_SECRET: SECRET,
    OWNER_EMAILS: 'owner@example.com',
    TURNSTILE_SITE_KEY: '1x00000000000000000000AA',
    LEADS: { fetch: async () => new Response(JSON.stringify({ leads: [], stats: { total: 0, last7: 0, last1: 0, sources: 0 }, sourceList: [] }), { headers: { 'content-type': 'application/json' } }) },
    UPSTREAM: { fetch: async (req) => { spy.push(req.url); return new Response('LEGACY WORKER ANSWERED', { status: 200 }); } },
  };
}
const ctx = { waitUntil() {}, passThroughOnException() {} };
const owner = async () => ({ cookie: OWNER_SESSION_COOKIE + '=' + (await signOwnerSession('owner@example.com', SECRET)) });

for (const { app, domain, legacy } of SITES) {
  const worker = async () => (await import(new URL('apps/' + app + '/src/index.js', root).href)).default;

  test(app + ': no UPSTREAM binding, no service binding to ' + legacy + ', no forwarding code', () => {
    const toml = code(read('apps/' + app + '/wrangler.toml'));
    assert.doesNotMatch(toml, /UPSTREAM/);
    assert.ok(!toml.includes(legacy), legacy + ' is not bound in prod or staging');
    const services = [...toml.matchAll(/^\s*service\s*=\s*"([^"]+)"/gm)].map((m) => m[1]);
    assert.deepEqual(services.filter((s) => !/^dl-leads(-staging)?$/.test(s)), [], 'the only service binding is dl-leads');
    const entry = code(read('apps/' + app + '/src/index.js'));
    assert.doesNotMatch(entry, /serviceUpstream|UPSTREAM|next:\s/);
    assert.doesNotMatch(entry, /'\/site'/);
  });

  test(app + ': owner on private.' + domain + ' gets the platform 404 for every legacy path, and the legacy Worker is never called', async () => {
    const w = await worker();
    const spy = [];
    const e = env(spy);
    const h = await owner();
    for (const p of LEGACY_PATHS) {
      for (const method of ['GET', 'POST']) {
        const res = await w.fetch(new Request('https://private.' + domain + p, { method, headers: h, ...(method === 'POST' ? { body: 'x' } : {}) }), e, ctx);
        assert.ok(res.status === 404 || res.status === 405, method + ' ' + p + ' -> ' + res.status);
        assert.doesNotMatch(await res.text(), /LEGACY WORKER ANSWERED/);
      }
    }
    assert.deepEqual(spy, []);
  });

  test(app + ': signed out on private.' + domain + ', legacy paths still redirect to /login (GET) or 403 (other), upstream untouched', async () => {
    const w = await worker();
    const spy = [];
    const e = env(spy);
    for (const p of LEGACY_PATHS.filter((x) => !['/robots.txt/x', '/404.html'].includes(x))) {
      const g = await w.fetch(new Request('https://private.' + domain + p, { redirect: 'manual' }), e, ctx);
      assert.equal(g.status, 302, 'GET ' + p);
      assert.equal(g.headers.get('location'), '/login');
      const post = await w.fetch(new Request('https://private.' + domain + p, { method: 'POST', body: 'x' }), e, ctx);
      assert.equal(post.status, 403, 'POST ' + p);
    }
    assert.deepEqual(spy, []);
  });

  test(app + ': apex ' + domain + ' answers none of the legacy paths (404), upstream untouched', async () => {
    const w = await worker();
    const spy = [];
    const e = env(spy);
    for (const p of LEGACY_PATHS.filter((x) => !['/robots.txt/x'].includes(x))) {
      const res = await w.fetch(new Request('https://' + domain + p, { redirect: 'manual' }), e, ctx);
      assert.equal(res.status, 404, domain + p);
      const www = await w.fetch(new Request('https://www.' + domain + p, { redirect: 'manual' }), e, ctx);
      assert.equal(www.status, 301, 'www.' + domain + p + ' is the platform www-to-apex redirect, not a forward');
      assert.equal(www.headers.get('location'), 'https://' + domain + p);
    }
    assert.deepEqual(spy, []);
  });

  test(app + ': what stays on private.' + domain + ' still works for the owner: hub (no legacy link), /pm, /leads, /login', async () => {
    const w = await worker();
    const spy = [];
    const e = env(spy);
    const h = await owner();
    const hub = await w.fetch(new Request('https://private.' + domain + '/', { headers: h }), e, ctx);
    assert.equal(hub.status, 200);
    const html = await hub.text();
    assert.doesNotMatch(html, /href="\/site"|[Ll]egacy site/);
    assert.match(html, /href="\/pm"/);
    for (const p of ['/pm', '/pm.json', '/leads']) {
      const res = await w.fetch(new Request('https://private.' + domain + p, { headers: h }), e, ctx);
      assert.equal(res.status, 200, p);
    }
    assert.equal((await w.fetch(new Request('https://private.' + domain + '/login'), e, ctx)).status, 200);
    assert.deepEqual(spy, []);
  });
}

test('no site Worker in the repo binds duganlabs-private, greenput-marketing or warrendugan-private any more', () => {
  const dirs = readdirSync(new URL('apps/', root), { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => 'apps/' + d.name);
  dirs.push('apps/duganlabs/www', 'services/leads');
  const legacy = /duganlabs-private|greenput-marketing|warrendugan-private/;
  let seen = 0;
  for (const d of dirs) {
    if (!existsSync(new URL(d + '/wrangler.toml', root))) continue;
    const toml = code(read(d + '/wrangler.toml'));
    if (legacy.test(toml) && /\[\[(env\.\w+\.)?services\]\]/.test(toml)) {
      for (const m of toml.matchAll(/\[\[(?:env\.\w+\.)?services\]\]\s*\n(?:\s*\w+\s*=.*\n)*?\s*service\s*=\s*"([^"]+)"/g)) assert.doesNotMatch(m[1], legacy, d + ' binds ' + m[1]);
    }
    seen++;
  }
  assert.ok(seen >= 12, 'checked every app wrangler.toml, saw ' + seen);
});
