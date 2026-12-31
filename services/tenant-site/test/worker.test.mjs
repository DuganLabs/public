import { describe, it } from 'node:test';
import { createHash } from 'node:crypto';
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
import { OPERATOR_LEGAL_NAME, SUPPORT_EMAIL } from '../../../apps/greenput-platform/workspace/apps/marketing/src/worker/geo/entity.ts';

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

async function campaignPhoto(read, src) {
  assert.match(src, /^\/_bn\/media\/[a-z0-9-]+-[a-f0-9]{16}\.webp$/);
  const photo = await read(src);
  assert.equal(photo.status, 200);
  assert.equal(photo.headers.get('content-type'), 'image/webp');
  assert.equal(photo.headers.get('cross-origin-resource-policy'), 'same-origin');
  assert.match(photo.headers.get('cache-control'), /immutable/);
  const data = Buffer.from(await photo.arrayBuffer());
  assert.equal(data.toString('ascii', 8, 12), 'WEBP');
  assert.ok(data.length < 240000);
  assert.ok(src.endsWith(createHash('sha256').update(data).digest('hex').slice(0, 16) + '.webp'));
  const head = await read(src, 'HEAD');
  assert.equal(head.status, 200);
  assert.equal(head.body, null);
  assert.equal((await read(src + '?other')).status, 404);
  assert.equal((await read(src, 'POST')).status, 404);
  return data;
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

  it('shows one coming-soon waitlist and separate owner access on all 11 public apexes', async () => {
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
      assert.match(html, />Coming soon</, cfg.domain);
      assert.match(html, /Early access is by invitation only/, cfg.domain);
      const main = html.match(/<main\b[\s\S]*?<\/main>/)[0];
      for (const [, href] of main.matchAll(/<a [^>]*href="([^"]+)"/g)) {
        assert.ok(['#lead', '/privacy'].includes(href), cfg.domain + ' unexpected main link ' + href);
      }
      assert.doesNotMatch(html, /app\.greenput\.com|href="#preview"|basenative-framework\/workspace|class="signin"|Send request/);
      const forms = [...html.matchAll(/<form id="lead".*?<\/form>/g)];
      assert.equal(forms.length, 1, cfg.domain);
      assert.match(forms[0][0], />Join waitlist<\/button>/);
      assert.match(forms[0][0], /autocomplete="email" required/);
      assert.deepEqual([...forms[0][0].matchAll(/<input [^>]*name="([^"]+)"/g)].map(match => match[1]),
        ['email', 'consent', 'consent_version'], cfg.domain);
      if (!['greenput', 'basenative'].includes(cfg.slug)) assert.doesNotMatch(html, /data-bn="photo"/);
      const headerMatch = html.match(/<header[\s\S]*?<\/header>/);
      const footerMatch = html.match(/<footer class="foot"[\s\S]*?<\/footer>/);
      assert.ok(headerMatch && !headerMatch[0].includes('Owner sign in'), `${cfg.domain} header must not contain Owner sign in`);
      const expectedOwnerHref = cfg.slug === 'pendingbusiness' || cfg.slug === 't4bs'
        ? `https://private.${cfg.domain}/owner`
        : `https://private.${cfg.domain}/`;
      assert.ok(footerMatch && footerMatch[0].includes(`<a data-bn-footer-owner href="${expectedOwnerHref}">Owner sign in</a>`), `${cfg.domain} footer missing Owner sign in`);
    }
  });

  async function legalBody(worker, { domain, slug }, path) {
    const url = 'https://' + domain + path;
    const res = await worker.fetch(new Request(url));
    assert.equal(res.status, 200, url);
    assert.equal(res.headers.get('x-greenput-tenant'), slug, url);
    const html = await res.text();
    assert.doesNotMatch(html, /app\.greenput\.com|href="#preview"|class="signin"|id="lead"/, url);
    const main = html.match(/<main\b[^>]*>([\s\S]*?)<\/main>/)?.[1] ?? '';
    const prose = main.match(/<article\b[^>]*data-variant="prose"[^>]*>([\s\S]*?)<\/article>/)?.[1] ?? '';
    assert.match(prose, path === '/privacy' ? /<h1>Privacy/ : /<h1>Terms/, url);
    // Ignore navigation, consent, the title and any date line when checking the document itself.
    const text = [...prose.matchAll(/<(p|li)\b[^>]*>([\s\S]*?)<\/\1>/g)]
      .map(([, , body]) => body.replace(/<[^>]+>/g, '').trim())
      .filter(line => line && !line.startsWith('Last updated:')).join(' ');
    assert.ok(text, url + ' has no policy text');
    return text;
  }

  it('serves substantive public privacy and terms bodies on every seeded domain', async () => {
    const configs = loadAllDomainConfigs();
    assert.equal(configs.length, 11);
    const worker = createTenantSiteWorker({ store: makeSeededStore(configs) });
    for (const cfg of configs) {
      const privacy = await legalBody(worker, cfg, '/privacy');
      const terms = await legalBody(worker, cfg, '/terms');
      assert.notEqual(privacy, terms, cfg.domain);
    }
  });

  it('resolves published title-only legal references without replacing explicit tenant sections', async () => {
    const [legacy, authored] = loadAllDomainConfigs().filter(cfg => ['basenative', 'greenput'].includes(cfg.slug));
    for (const [docKey, title] of [['privacy', 'Privacy Policy'], ['terms', 'Terms of Service']]) {
      const section = cfg => cfg.manifest.pages.find(page => page.path === '/' + docKey).sections[0];
      section(legacy).props = { title, docKey };
      section(authored).props = { title, docKey, sections: [{ paragraphs: ['Fixture ' + docKey] }] };
    }
    const worker = createTenantSiteWorker({ store: makeSeededStore([legacy, authored]) });
    for (const key of ['privacy', 'terms']) {
      assert.doesNotMatch(await legalBody(worker, legacy, '/' + key), /Fixture/);
      assert.equal(await legalBody(worker, authored, '/' + key), 'Fixture ' + key);
    }
  });

  it('keeps existing custom host actions even for a site with the same slug', async () => {
    const config = loadAllDomainConfigs().find(cfg => cfg.slug === 'greenput');
    config.hostnames.push({ hostname: 'custom.example.com', role: 'public_apex' });
    const home = config.manifest.pages.find(page => page.path === '/');
    const link = { label: 'Open workspace', href: '/workspace' };
    config.manifest.header = { links: [link] };
    home.sections.find(s => s.type === 'hero').props.primaryCta = link;
    home.sections.find(s => s.type === 'lead-capture-form').props.signin = link;
    const worker = createTenantSiteWorker({ store: makeSeededStore([config]) });
    const homePage = async domain => (await worker.fetch(new Request('https://' + domain + '/'))).text();
    assert.doesNotMatch(await homePage('greenput.com'), /Open workspace/);
    for (const path of ['/privacy', '/terms']) {
      const response = await worker.fetch(new Request('https://greenput.com' + path));
      assert.equal(response.status, 200);
      assert.doesNotMatch(await response.text(), /Open workspace/);
    }
    const custom = await homePage('custom.example.com');
    assert.match(custom, /Open workspace/);
    assert.doesNotMatch(custom, /Join waitlist|data-bn="photo"/);
  });

  it('links the public GreenPut operator and business contact on the waitlist and notices', async () => {
    const config = loadAllDomainConfigs().find(c => c.slug === 'greenput');
    const draft = structuredClone(config.manifest.pages.find(p => p.path === '/privacy'));
    draft.path = '/contact';
    draft.sections[0].props = { title: 'Unpublished draft' };
    config.manifest.pages.push(draft);
    config.hostnames.push({ hostname: 'custom.example.com', role: 'public_apex' });
    const worker = createTenantSiteWorker({ store: makeSeededStore([config]) });
    const read = (path, method = 'GET') => worker.fetch(new Request('https://greenput.com' + path, { method }));
    for (const path of ['/', '/contact', '/privacy', '/terms']) {
      const response = await read(path);
      assert.equal(response.status, 200);
      const html = await response.text();
      const footer = html.match(/<footer class="foot"[\s\S]*?<\/footer>/)?.[0] ?? '';
      assert.ok(footer.includes('GreenPut is operated by ' + OPERATOR_LEGAL_NAME + ', a sole proprietorship'));
      for (const link of ['privacy', 'terms', 'contact']) assert.ok(footer.includes('href="/' + link + '"'));
      const nonce = response.headers.get('content-security-policy')?.match(/style-src 'nonce-([^']+)'/)?.[1];
      const ld = html.match(/<script type="application\/ld\+json" nonce="([^"]+)">([^<]+)<\/script>/);
      assert.ok(nonce && ld?.[1] === nonce, 'organization metadata requires the response nonce');
      const org = JSON.parse(ld[2]);
      assert.equal(org['@type'], 'Organization');
      assert.equal(org.name, 'GreenPut');
      assert.ok(org.legalName === OPERATOR_LEGAL_NAME);
      assert.equal(org.url, 'https://greenput.com');
      assert.equal(org.address, undefined);
      assert.doesNotMatch(html, /GreenPut LLC|Unpublished draft/i);
      if (path === '/contact') {
        assert.match(html, /<h1>Contact GreenPut<\/h1>/);
        assert.ok(html.includes('href="mailto:' + SUPPORT_EMAIL + '">' + SUPPORT_EMAIL + '</a>'));
        assert.doesNotMatch(html, /<form\b|turnstile\/v0\/api/);
      }
    }
    const head = await read('/contact', 'HEAD');
    assert.equal(head.status, 200);
    assert.equal(await head.text(), '');
    assert.equal((await read('/contact', 'POST')).status, 404);
    const custom = await (await worker.fetch(new Request('https://custom.example.com/'))).text();
    assert.ok(!custom.includes(OPERATOR_LEGAL_NAME) && !custom.includes(SUPPORT_EMAIL));
  });

  it('limits confirmation disclosures to GreenPut and HiPowerInc without changing waitlist signup', async () => {
    const configs = loadAllDomainConfigs();
    const worker = createTenantSiteWorker({ store: makeSeededStore(configs) });
    for (const { domain, slug } of configs) {
      const read = async path => (await worker.fetch(new Request('https://' + domain + path))).text();
      const terms = await read('/terms');
      const privacy = await read('/privacy');
      if (!['greenput', 'hipowerinc'].includes(slug)) {
        assert.doesNotMatch(terms + privacy, /SMS Terms|HiPowerInc uses GreenPut|SMS opt-in data/);
        continue;
      }
      assert.match(terms, /<h1>Terms of Service<\/h1>/);
      assert.match(terms, /<h2>SMS Terms<\/h2>/);
      assert.doesNotMatch(terms, /has not published separate terms/);
      assert.match(terms, /up to one confirmation text per request/);
      assert.match(terms, /Text messages are optional/);
      assert.match(terms, /Message and data rates may apply\. Reply STOP to opt out or HELP for help/);
      assert.match(privacy, /<h1>Privacy Policy<\/h1>/);
      assert.match(privacy, /SMS opt-in data or personal information with third parties for marketing purposes/);
      for (const html of [terms, privacy]) {
        assert.match(html, /HiPowerInc/);
        assert.match(html, /GreenPut/);
        assert.match(html, /href="(?:https:\/\/greenput\.com)?\/contact"/);
      }
      const home = await read('/');
      assert.doesNotMatch(home, /name="(?:phone|sms_consent)"/);
      if (slug === 'hipowerinc') {
        assert.ok(!home.includes(OPERATOR_LEGAL_NAME) && !terms.includes(OPERATOR_LEGAL_NAME));
        assert.equal((await worker.fetch(new Request('https://' + domain + '/contact'))).status, 404);
      }
    }
  });

  it('holds published product routes outside the portfolio launch surface', async () => {
    const config = loadAllDomainConfigs().find(c => c.slug === 'greenput');
    const other = structuredClone(config.manifest.pages.find(page => page.path === '/privacy'));
    other.path = '/workspace';
    other.sections[0].props = { title: 'Workspace details', sections: [{ paragraphs: ['Private content'] }] };
    config.manifest.pages.push(other);
    const worker = createTenantSiteWorker({ store: makeSeededStore([config]) });
    for (const method of ['GET', 'HEAD']) {
      const response = await worker.fetch(new Request('https://greenput.com/workspace', { method }));
      assert.equal(response.status, 404);
      assert.equal(response.headers.get('cache-control'), 'no-store');
      assert.doesNotMatch(await response.text(), /Workspace details|Private content/);
    }
  });

  it('submits only an email signup with matching consent even on the private inquiry tenant', async () => {
    const worker = createTenantSiteWorker({ store: makeSeededStore(loadAllDomainConfigs()) });
    const env = { LEADS: makeMockLeadsBinding() };
    const home = 'https://hipowerinc.com/';
    const submit = consent => worker.fetch(new Request(home + 'api/lead', {
      method: 'POST',
      body: new URLSearchParams({
        email: 'visitor@example.com', consent, 'cf-turnstile-response': 'test-response',
        name: 'Ignore', interest: 'Ignore', phone: 'Ignore', service: 'Ignore', source: 'other',
      }),
    }), env);
    const bad = await submit('');
    assert.equal(env.LEADS.calls.length, 0);
    const failure = await worker.fetch(new Request(bad.headers.get('location')), env);
    assert.match(await failure.text(), /role="status"[^>]*>Please tick the box/);
    for (const consent of ['1', 'yes']) {
      const res = await submit(consent);
      assert.equal(res.status, 303);
      assert.equal(res.headers.get('location'), home + 'verify');
      const { body } = env.LEADS.calls.at(-1);
      assert.equal(body.source, 'hipowerinc');
      assert.equal(body.page, home);
      assert.equal(body.name, null);
      assert.equal(body.interest, null);
      assert.equal(body.phone, undefined);
      assert.equal(body.service, undefined);
      assert.equal(body.token, 'test-response');
      assert.ok(body.doi);
      const page = await (await worker.fetch(new Request(home), env)).text();
      const wording = page.match(/<span class="consent-text">(.*?)<\/span>/)?.[1].replace(/<[^>]+>/g, '');
      assert.equal(wording, body.consentText);
    }
    const verify = await worker.fetch(new Request(home + 'verify'), env);
    assert.equal(verify.status, 200);
    assert.match(await verify.text(), /Enter your code/);
  });

  it('keeps GreenPut campaign photos and the waitlist without public portal links', async () => {
    const worker = createTenantSiteWorker({ store: makeSeededStore(loadAllDomainConfigs()) });
    const read = (path, method = 'GET') => worker.fetch(new Request('https://greenput.com' + path, { method }));
    const page = await (await read('/')).text();
    assert.doesNotMatch(page, /app\.greenput\.com|Customer portal|Business sign in/);
    assert.match(page, /href="#lead"/);
    assert.match(page, /form id="lead".*action="\/api\/lead"/);
    assert.match(page, /label for="lead-default-consent"/);
    assert.match(page, /<use href="#bn-icon-calendar"/);
    assert.match(page, /loading="lazy"/);
    const images = [...page.matchAll(/<img data-bn="photo"[^>]*src="([^"]+)"/g)];
    assert.equal(images.length, 2);
    for (const [, src] of images) {
      await campaignPhoto(read, src);
      assert.equal((await worker.fetch(new Request('https://basenative.com' + src))).status, 404);
    }
    for (const path of ['/privacy', '/terms']) assert.doesNotMatch(await (await read(path)).text(), /data-bn="photo"|app\.greenput\.com/);
  });

  it('keeps responsive BaseNative photos and signup without a public product demo or source links', async () => {
    const worker = createTenantSiteWorker({ store: makeSeededStore(loadAllDomainConfigs()), enablePrivateApps: true });
    const read = (path, method = 'GET') => worker.fetch(new Request('https://basenative.com' + path, { method }));
    const page = await (await read('/')).text();
    assert.doesNotMatch(page, /app\.greenput\.com|basenative-docs\.pages\.dev|<iframe\b/);
    assert.doesNotMatch(page, /github\.com|id="preview"|name="finish"|data-sample=/);
    assert.match(page, /href="#lead"/);
    assert.match(page, /<form id="lead"[^>]+method="post"[^>]+action="\/api\/lead"/);
    assert.match(page, /label for="lead-default-consent"/);
    const photos = page.match(/<img data-bn="photo"[^>]+>/g) ?? [];
    assert.equal(photos.length, 1);
    const [image] = photos;
    assert.match(image, /width="1200"/);
    assert.match(image, /height="1200"/);
    assert.match(image, /alt="[^"]+"/);
    assert.match(image, /fetchpriority="high"/);
    const primary = image.match(/ src="([^"]+)"/)?.[1];
    const choices = image.match(/ srcset="([^"]+)"/)?.[1].split(/,\s*/);
    assert.equal(choices?.length, 2);
    assert.ok(choices.includes(primary + ' 1200w'));
    const small = choices.find(item => item.endsWith(' 640w'))?.split(' ')[0];
    assert.notEqual(primary, small);
    for (const [src, width] of [[primary, 1200], [small, 640]]) {
      const bytes = await campaignPhoto(read, src);
      // Check the VP8 frame dimensions as well as the advertised responsive descriptors.
      assert.equal(bytes.toString('ascii', 12, 16), 'VP8 ');
      assert.equal(bytes.readUInt16LE(26) & 0x3fff, width);
      assert.equal(bytes.readUInt16LE(28) & 0x3fff, width);
      assert.equal((await worker.fetch(new Request('https://greenput.com' + src))).status, 404);
    }
    for (const path of ['/privacy', '/terms']) {
      const legal = await read(path);
      assert.equal(legal.status, 200);
      assert.doesNotMatch(await legal.text(), /data-bn="photo"|href="#preview"|basenative-framework\/workspace/);
    }
    // No owner auth configured here. The private gate must fail closed even for public asset paths.
    // wave2-private.test.mjs covers the configured gate's redirect to /login.
    for (const path of ['/playground/', primary, small]) {
      const gated = await worker.fetch(new Request('https://private.basenative.com' + path));
      assert.equal(gated.status, 403);
      assert.doesNotMatch(gated.headers.get('content-type') ?? '', /image\//);
    }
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
