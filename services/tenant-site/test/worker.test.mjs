import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  createD1TenantConfigStore,
  createLeadsBindingConfigStore,
  createTenantSiteWorker,
  manifestToTenantDescriptor,
} from '../src/index.js';
import {
  contentToSiteManifest,
  memoryTenantConfigStore,
} from '@duganlabs/greenput';
import { loadAllDomainConfigs } from '../../../tools/greenput/seed-all-domains.mjs';

function makeSeededStore(configs) {
  const store = memoryTenantConfigStore();
  configs.forEach((cfg, idx) => {
    store.publishVersion(idx + 1, cfg.manifest, { slug: cfg.slug });
    for (const h of cfg.hostnames) {
      store.registerHostname({
        hostname: h.hostname,
        tenantId: idx + 1,
        role: h.role,
        customDomainActive: true,
      });
    }
  });
  return store;
}

function makeMockLeadsBinding({ configByHost = {}, onLead = null } = {}) {
  const calls = [];
  return {
    calls,
    async fetch(input, init = {}) {
      const req = input instanceof Request ? input : new Request(input, init);
      const url = new URL(req.url);
      calls.push({ method: req.method, pathname: url.pathname, search: url.search });

      if (url.pathname === '/tenant-config') {
        const host = url.searchParams.get('hostname') ?? '';
        const found = configByHost[host];
        if (!found) return new Response(JSON.stringify({ error: 'not-found' }), { status: 404 });
        return new Response(JSON.stringify(found), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }

      if (url.pathname === '/lead' && req.method === 'POST') {
        const body = await req.json();
        calls[calls.length - 1].body = body;
        if (onLead) return onLead(body);
        return new Response(JSON.stringify({ ok: true, id: 1 }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }

      return new Response(JSON.stringify({ error: 'not-found' }), { status: 404 });
    },
  };
}

const sampleContent = {
  name: 'Northwood Test',
  domain: 'northwood-test.example.com',
  source: 'northwood-test',
  brand: {
    primary: '#1e5b3f',
    mark: 'visitnorthwood',
    description: 'Northwood test tenant site.',
  },
  headline: 'Northwood Test Heading',
  idea: 'Multi-tenant Worker test fixture.',
  cta: 'Join waitlist',
};

describe('services/tenant-site Worker (T920101)', () => {
  it('answers /healthz with ok JSON', async () => {
    const worker = createTenantSiteWorker();
    const res = await worker.fetch(new Request('https://greenput.com/healthz'));
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { ok: true, service: 'tenant-site' });
  });

  it('returns a BaseNative 404 HTML page for unknown hosts', async () => {
    const store = memoryTenantConfigStore();
    const worker = createTenantSiteWorker({ store });
    const res = await worker.fetch(new Request('https://unknown.example.com/'));
    assert.equal(res.status, 404);
    assert.match(res.headers.get('content-type') ?? '', /text\/html/);
    assert.match(res.headers.get('content-security-policy') ?? '', /style-src 'nonce-/);
    const html = await res.text();
    assert.match(html, /<!doctype html>/i);
    assert.match(html, /noindex/);
    assert.match(html, /Site not found/);
    assert.equal(html.includes('--bn-'), false);
    assert.equal(/\bstyle\s*=/i.test(html), false);
  });

  it('resolves tenant configs via D1 adapter matching 0023_tenant_site_configs.sql', async () => {
    const manifest = contentToSiteManifest(sampleContent, 'northwood-test');
    let capturedSql = '';
    let capturedBind = null;

    const fakeDb = {
      prepare(sql) {
        capturedSql = sql;
        return {
          bind(host) {
            capturedBind = host;
            return {
              async first() {
                if (host !== 'northwood-test.example.com') return null;
                return {
                  hostname: 'northwood-test.example.com',
                  tenant_id: 7,
                  role: 'public_apex',
                  ssl_status: 'active',
                  slug: 'northwood-test',
                  tenant_name: 'Northwood Test',
                  tenant_domain: 'northwood-test.example.com',
                  version: 1,
                  status: 'published',
                  schema_version: 1,
                  manifest_json: JSON.stringify(manifest),
                  manifest_sha256: 'abcdef0123456789abcdef0123456789',
                  published_at: '2026-12-20T00:00:00.000Z',
                  apex_hostname: 'northwood-test.example.com',
                  apex_ssl_status: 'active',
                };
              },
            };
          },
        };
      },
    };

    const worker = createTenantSiteWorker();
    const res = await worker.fetch(new Request('https://northwood-test.example.com/'), {
      DB: fakeDb,
    });
    assert.equal(res.status, 200);
    assert.equal(capturedBind, 'northwood-test.example.com');
    assert.match(capturedSql, /FROM tenant_hostnames/);
    assert.match(capturedSql, /JOIN tenant_site_configs/);
    assert.match(capturedSql, /status = 'published'/);
    assert.equal(res.headers.get('x-greenput-tenant'), 'northwood-test');
    const html = await res.text();
    assert.match(html, /Northwood Test Heading/);
  });

  it('falls back to env.LEADS config adapter when env.DB is absent', async () => {
    const manifest = contentToSiteManifest(sampleContent, 'northwood-test');
    const leads = makeMockLeadsBinding({
      configByHost: {
        'northwood-test.example.com': {
          hostname: 'northwood-test.example.com',
          role: 'public_apex',
          tenantId: 9,
          slug: 'northwood-test',
          customDomainActive: true,
          canonicalOrigin: 'https://northwood-test.example.com',
          config: { version: 1, status: 'published', manifest },
        },
      },
    });
    const worker = createTenantSiteWorker();
    const res = await worker.fetch(new Request('https://northwood-test.example.com/'), {
      LEADS: leads,
    });
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('x-greenput-tenant'), 'northwood-test');
    assert.equal(leads.calls[0].pathname, '/tenant-config');
  });

  it('returns 304 for matching If-None-Match ETag and 404 for unknown paths', async () => {
    const manifest = contentToSiteManifest(sampleContent, 'northwood-test');
    const store = memoryTenantConfigStore([
      {
        tenantId: 1,
        slug: 'northwood-test',
        manifest,
        hostnames: [
          { hostname: 'northwood-test.example.com', role: 'public_apex', customDomainActive: true },
          { hostname: 'northwood-test.greenput.com', role: 'subdomain', customDomainActive: true },
        ],
      },
    ]);
    const worker = createTenantSiteWorker({ store });

    const first = await worker.fetch(new Request('https://northwood-test.example.com/'));
    assert.equal(first.status, 200);
    const etag = first.headers.get('etag');
    assert.ok(etag);

    const notModified = await worker.fetch(
      new Request('https://northwood-test.example.com/', { headers: { 'if-none-match': etag } }),
    );
    assert.equal(notModified.status, 304);
    assert.equal(notModified.headers.get('x-greenput-tenant'), 'northwood-test');

    const redirect = await worker.fetch(new Request('https://northwood-test.greenput.com/privacy'));
    assert.equal(redirect.status, 301);
    assert.equal(redirect.headers.get('location'), 'https://northwood-test.example.com/privacy');

    const missing = await worker.fetch(new Request('https://northwood-test.example.com/does-not-exist'));
    assert.equal(missing.status, 404);
    assert.equal(missing.headers.get('x-greenput-tenant'), 'northwood-test');
  });

  it('renders Turnstile sitekey, Consent Mode v2 defaults, GPC handling, and forwards /api/lead to LEADS binding', async () => {
    const manifest = contentToSiteManifest(sampleContent, 'northwood-test');
    const store = memoryTenantConfigStore([
      {
        tenantId: 1,
        slug: 'northwood-test',
        manifest,
        hostnames: [{ hostname: 'northwood-test.example.com', role: 'public_apex', customDomainActive: true }],
      },
    ]);
    const leads = makeMockLeadsBinding();
    const worker = createTenantSiteWorker({ store });
    const env = {
      LEADS: leads,
      TURNSTILE_SITE_KEY: '0x4AAAAAA_TEST_KEY',
    };

    const pageRes = await worker.fetch(
      new Request('https://northwood-test.example.com/', { headers: { 'sec-gpc': '1' } }),
      env,
    );
    assert.equal(pageRes.status, 200);
    const csp = pageRes.headers.get('content-security-policy') ?? '';
    assert.match(csp, /challenges\.cloudflare\.com/);
    const html = await pageRes.text();
    assert.match(html, /data-turnstile-sitekey="0x4AAAAAA_TEST_KEY"/);
    assert.match(html, /gtag\("consent","default"/);
    assert.match(html, /ad_storage":"denied"/);

    // BaseNative builder emits consent="1"; worker normalizes it to "yes" for submitLead().
    const form = new FormData();
    form.set('email', 'visitor@example.com');
    form.set('consent', '1');
    form.set('cf-turnstile-response', 'tok-123');
    const leadRes = await worker.fetch(
      new Request('https://northwood-test.example.com/api/lead', {
        method: 'POST',
        headers: { accept: 'application/json', 'sec-gpc': '1' },
        body: form,
      }),
      env,
    );
    assert.equal(leadRes.status, 200);
    assert.deepEqual(await leadRes.json(), { ok: true });
    assert.equal(leads.calls.length, 1);
    assert.equal(leads.calls[0].pathname, '/lead');
    assert.equal(leads.calls[0].body.source, 'northwood-test');
    assert.equal(leads.calls[0].body.email, 'visitor@example.com');
    assert.equal(leads.calls[0].body.token, 'tok-123');
    assert.equal(leads.calls[0].body.siteKey, '0x4AAAAAA_TEST_KEY');
    assert.equal(leads.calls[0].body.privacy.gpc, true);
    assert.equal(leads.calls[0].body.privacy.saleShareOptOut, true);

    // Missing consent fails closed with 400.
    const noConsent = new FormData();
    noConsent.set('email', 'visitor@example.com');
    const badRes = await worker.fetch(
      new Request('https://northwood-test.example.com/api/lead', {
        method: 'POST',
        headers: { accept: 'application/json' },
        body: noConsent,
      }),
      env,
    );
    assert.equal(badRes.status, 400);
    assert.equal(leads.calls.length, 1);
  });

  it('gates private.* owner routes and renders BaseNative PasskeyAuthPage on /login', async () => {
    const manifest = contentToSiteManifest(sampleContent, 'northwood-test');
    const store = memoryTenantConfigStore([
      {
        tenantId: 1,
        slug: 'northwood-test',
        manifest,
        hostnames: [
          { hostname: 'northwood-test.example.com', role: 'public_apex', customDomainActive: true },
          { hostname: 'private.northwood-test.example.com', role: 'private_owner', customDomainActive: true },
        ],
      },
    ]);
    const worker = createTenantSiteWorker({ store });
    const env = { OWNER_EMAILS: 'owner@example.com', OWNER_AUTH_SECRET: 'test-only-fixture-auth-value' };

    const loginRes = await worker.fetch(new Request('https://private.northwood-test.example.com/login'), env);
    assert.equal(loginRes.status, 200);
    assert.equal(loginRes.headers.get('cache-control'), 'no-store');
    const loginHtml = await loginRes.text();
    assert.match(loginHtml, /PasskeyAuthPage/);
    assert.match(loginHtml, /Owner sign in/);
    assert.match(loginHtml, /noindex/);

    const appRes = await worker.fetch(new Request('https://private.northwood-test.example.com/app'), env);
    assert.equal(appRes.status, 302);
    assert.equal(appRes.headers.get('location'), '/login');

    const unconfiguredRes = await worker.fetch(new Request('https://private.northwood-test.example.com/app'), {});
    assert.equal(unconfiguredRes.status, 403);

    const leadPostRes = await worker.fetch(
      new Request('https://private.northwood-test.example.com/api/lead', { method: 'POST' }),
      env,
    );
    assert.equal(leadPostRes.status, 401);
  });

  it('serves all 11 real domains cleanly without errors', async () => {
    const configs = loadAllDomainConfigs();
    assert.equal(configs.length, 11);
    const store = makeSeededStore(configs);
    const worker = createTenantSiteWorker({ store });

    for (const cfg of configs) {
      const res = await worker.fetch(new Request(`https://${cfg.domain}/`));
      assert.equal(res.status, 200, `${cfg.domain} failed`);
      assert.equal(res.headers.get('x-greenput-tenant'), cfg.slug);
      const html = await res.text();
      assert.equal(html.includes('--bn-'), false, `${cfg.domain} leaked --bn-`);
      assert.equal(/\bstyle\s*=/i.test(html), false, `${cfg.domain} leaked inline style=`);
      assert.match(html, /gtag\("consent","default"/, `${cfg.domain} missing Consent Mode v2`);
      const headerMatch = html.match(/<header[\s\S]*?<\/header>/);
      const footerMatch = html.match(/<footer class="foot"[\s\S]*?<\/footer>/);
      assert.ok(headerMatch && !headerMatch[0].includes('Owner sign in'), `${cfg.domain} header must not contain Owner sign in`);
      const expectedOwnerHref = cfg.slug === 'pendingbusiness' || cfg.slug === 't4bs'
        ? `https://private.${cfg.domain}/owner`
        : `https://private.${cfg.domain}/`;
      assert.ok(footerMatch && footerMatch[0].includes(`<a href="${expectedOwnerHref}">Owner sign in</a>`), `${cfg.domain} footer missing Owner sign in`);
    }
  });

  it('keeps campaign media and portal links on the matching home, with the published signup', async () => {
    const { createHash } = await import('node:crypto');
    const worker = createTenantSiteWorker({ store: makeSeededStore(loadAllDomainConfigs()) });
    const read = (path, method = 'GET') => worker.fetch(new Request('https://greenput.com' + path, { method }));
    const page = await (await read('/')).text();
    assert.match(page, /href="https:\/\/app\.greenput\.com\/login"/);
    assert.match(page, /href="https:\/\/app\.greenput\.com\/portal\/login"/);
    assert.match(page, /href="#lead"/);
    assert.match(page, /form id="lead".*action="\/api\/lead"/);
    assert.match(page, /label for="lead-default-consent"/);
    assert.match(page, /<use href="#bn-icon-calendar"/);
    assert.match(page, /loading="lazy"/);
    const images = [...page.matchAll(/<img data-bn="photo"[^>]*src="([^"]+)"/g)];
    assert.equal(images.length, 2);
    for (const [, src] of images) {
      const photo = await read(src);
      assert.equal(photo.status, 200);
      assert.equal(photo.headers.get('content-type'), 'image/webp');
      assert.equal(photo.headers.get('cross-origin-resource-policy'), 'same-origin');
      assert.match(photo.headers.get('cache-control'), /immutable/);
      const data = Buffer.from(await photo.arrayBuffer());
      assert.equal(data.toString('ascii', 8, 12), 'WEBP');
      assert.ok(data.length < 240000);
      assert.ok(src.endsWith(createHash('sha256').update(data).digest('hex').slice(0, 16) + '.webp'));
      assert.equal((await read(src, 'HEAD')).body, null);
      assert.equal((await read(src + '?other')).status, 404);
      assert.equal((await worker.fetch(new Request('https://basenative.com' + src))).status, 404);
    }
    for (const path of ['/privacy', '/terms']) assert.doesNotMatch(await (await read(path)).text(), /data-bn="photo"|app\.greenput\.com/);
    const other = await worker.fetch(new Request('https://basenative.com/'));
    assert.doesNotMatch(await other.text(), /data-bn="photo"|app\.greenput\.com/);
  });

  it('derives manifest tenant descriptor accurately', () => {
    const manifest = contentToSiteManifest(
      { ...sampleContent, privateForm: true, signup: { enabled: true, doubleOptIn: { enabled: true } } },
      'northwood-test',
    );
    const desc = manifestToTenantDescriptor(
      manifest,
      { canonicalOrigin: 'https://northwood-test.example.com' },
      'private.northwood-test.example.com',
    );
    assert.equal(desc.domain, 'northwood-test.example.com');
    assert.equal(desc.source, 'northwood-test');
    assert.equal(desc.privateForm, true);
    assert.equal(desc.signup.doubleOptIn.enabled, true);
    assert.ok(desc.consentText);
  });
});

describe('D1 / LEADS store edge cases', () => {
  it('createD1TenantConfigStore returns null for invalid hostname or missing DB', async () => {
    const store = createD1TenantConfigStore(null);
    assert.equal(await store.getActiveByHostname('example.com'), null);
    assert.equal(await store.getActiveByHostname('not a host'), null);
  });

  it('createLeadsBindingConfigStore returns null on 404 or missing binding', async () => {
    const store = createLeadsBindingConfigStore(makeMockLeadsBinding());
    assert.equal(await store.getActiveByHostname('missing.example.com'), null);
    assert.equal(await createLeadsBindingConfigStore(null).getActiveByHostname('example.com'), null);
  });
});

describe('staging preview host resolution', () => {
  it('resolves ?host= and defaults *.workers.dev to DEFAULT_PREVIEW_HOST when ALLOW_PREVIEW_HOST is true', async () => {
    const configs = loadAllDomainConfigs();
    const store = makeSeededStore(configs);
    const worker = createTenantSiteWorker({ store });
    const env = { ALLOW_PREVIEW_HOST: 'true', DEFAULT_PREVIEW_HOST: 'greenput.com' };

    const bareRes = await worker.fetch(
      new Request('https://gp-tenant-site-staging.greenput.workers.dev/'),
      env,
    );
    assert.equal(bareRes.status, 200);
    assert.equal(bareRes.headers.get('x-greenput-tenant'), 'greenput');

    const paramRes = await worker.fetch(
      new Request('https://gp-tenant-site-staging.greenput.workers.dev/?host=duganlabs.com'),
      env,
    );
    assert.equal(paramRes.status, 200);
    assert.equal(paramRes.headers.get('x-greenput-tenant'), 'duganlabs');
  });

  it('ignores ?host= when ALLOW_PREVIEW_HOST is unset or false', async () => {
    const configs = loadAllDomainConfigs();
    const store = makeSeededStore(configs);
    const worker = createTenantSiteWorker({ store });

    const resUnset = await worker.fetch(
      new Request('https://gp-tenant-site.greenput.workers.dev/?host=hipowerinc.com'),
      {},
    );
    assert.equal(resUnset.status, 404);

    const resFalse = await worker.fetch(
      new Request('https://gp-tenant-site.greenput.workers.dev/?host=hipowerinc.com'),
      { ALLOW_PREVIEW_HOST: 'false' },
    );
    assert.equal(resFalse.status, 404);
  });
});

describe('production parity routes', () => {
  it('serves favicon.svg, favicon.ico, robots.txt, and redirects www to apex', async () => {
    const manifest = contentToSiteManifest(sampleContent, 'northwood-test');
    const store = memoryTenantConfigStore([
      {
        tenantId: 1,
        slug: 'northwood-test',
        manifest,
        hostnames: [
          { hostname: 'northwood-test.example.com', role: 'public_apex', customDomainActive: true },
          { hostname: 'www.northwood-test.example.com', role: 'public_www', customDomainActive: true },
          { hostname: 'private.northwood-test.example.com', role: 'private_owner', customDomainActive: true },
        ],
      },
    ]);
    const worker = createTenantSiteWorker({ store });
    const env = { TURNSTILE_SITE_KEY: '0x4AAAAAA_PROD_KEY' };

    const wwwRes = await worker.fetch(new Request('https://www.northwood-test.example.com/privacy?x=1'), env);
    assert.equal(wwwRes.status, 301);
    assert.equal(wwwRes.headers.get('location'), 'https://northwood-test.example.com/privacy?x=1');

    const svgRes = await worker.fetch(new Request('https://northwood-test.example.com/favicon.svg'), env);
    assert.equal(svgRes.status, 200);
    assert.match(svgRes.headers.get('content-type') ?? '', /image\/svg\+xml/);

    const icoRes = await worker.fetch(new Request('https://northwood-test.example.com/favicon.ico'), env);
    assert.equal(icoRes.status, 200);
    assert.match(icoRes.headers.get('content-type') ?? '', /image\/x-icon/);

    const robotsRes = await worker.fetch(new Request('https://northwood-test.example.com/robots.txt'), env);
    assert.equal(robotsRes.status, 200);
    assert.match(robotsRes.headers.get('content-type') ?? '', /text\/plain/);
    assert.match(await robotsRes.text(), /Disallow: \/app/);

    const cmpRes = await worker.fetch(new Request('https://northwood-test.example.com/cookie-settings'), env);
    assert.equal(cmpRes.status, 200);
    assert.match(await cmpRes.text(), /Cookie preferences/);

    const htmlRes = await worker.fetch(new Request('https://northwood-test.example.com/'), env);
    const html = await htmlRes.text();
    assert.match(html, /<form id="lead"/);
    assert.match(html, /data-sitekey="0x4AAAAAA_PROD_KEY"/);
    assert.match(html, /https:\/\/challenges\.cloudflare\.com\/turnstile\/v0\/api\.js/);
    assert.match(html, /name="consent_version" value="v2"/);

    const authUnconfigured = await worker.fetch(
      new Request('https://private.northwood-test.example.com/api/auth/login/options', { method: 'POST' }),
      {},
    );
    assert.equal(authUnconfigured.status, 503);
    assert.match(authUnconfigured.headers.get('content-type') ?? '', /application\/json/);
  });
});
