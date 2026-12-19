import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  validateTenantSiteConfig,
  contentToSiteManifest,
  memoryTenantConfigStore,
  createMultiTenantRouter,
} from '../src/index.js';
import { validateSiteManifest } from '@duganlabs/basenative';

const sampleContent = {
  name: 'Northwood Demo',
  domain: 'northwood-demo.example.com',
  source: 'northwood-demo',
  privateForm: false,
  noindex: true,
  signup: { enabled: true, doubleOptIn: { enabled: true } },
  brand: {
    primary: '#1f6feb',
    mark: 'northwood',
    description: 'Northwood Demo site powered by GreenPut for testing.',
  },
  headline: 'Welcome to Northwood',
  idea: 'A clean multi-tenant page rendered from data.',
  cta: 'Notify me',
  points: [
    { title: 'Fast', body: 'Edge-rendered BaseNative HTML.' },
    { title: 'Accessible', body: 'WCAG 2.2 AA contrast enforced.' },
  ],
};

describe('tenant-config (E17 / T462819)', () => {
  it('converts legacy content.json to a valid SiteManifest', () => {
    const manifest = contentToSiteManifest(sampleContent, 'northwood-demo');
    const result = validateSiteManifest(manifest);
    assert.equal(result.valid, true, result.errors.join('; '));
    assert.equal(manifest.schemaVersion, 1);
    assert.equal(manifest.siteId, 'northwood-demo');
    assert.deepEqual(manifest.navigation.footer, {
      legalLinks: ['/privacy', '/terms'],
      showPrivacySettings: true,
    });
    assert.deepEqual(
      manifest.pages.map((p) => p.path),
      ['/', '/privacy', '/terms'],
    );
    const landing = manifest.pages[0];
    assert.equal(landing.template, 'LandingPage');
    assert.equal(landing.sections[0].type, 'hero');
    assert.equal(landing.sections[1].type, 'points-grid');
    assert.equal(landing.sections[2].type, 'lead-capture-form');
    assert.equal(landing.sections[2].props.mode, 'email-signup');
    assert.equal(landing.sections[2].props.doubleOptIn, true);
  });

  it('validates tenant site configs and rejects forbidden CSS/hex/HTML', () => {
    const manifest = contentToSiteManifest(sampleContent, 'northwood-demo');
    const ok = validateTenantSiteConfig({
      siteId: 'northwood-demo',
      tenantSlug: 'northwood-demo',
      hostnames: [
        { hostname: 'northwood-demo.greenput.com', role: 'subdomain' },
        { hostname: 'northwood-demo.example.com', role: 'public_apex' },
      ],
      manifest,
    });
    assert.equal(ok.valid, true, ok.errors.join('; '));

    const bad = validateTenantSiteConfig({
      siteId: 'BAD_ID',
      tenantSlug: 'Northwood',
      hostnames: [{ hostname: 'example.com', role: 'unknown_role' }],
      manifest: {
        ...manifest,
        pages: [
          {
            path: '/',
            template: 'LandingPage',
            meta: { title: 'Bad' },
            sections: [
              {
                id: 's1',
                type: 'hero',
                props: {
                  headline: '<script>alert(1)</script> #ff0000',
                  style: 'color: red',
                },
              },
            ],
          },
        ],
      },
    });
    assert.equal(bad.valid, false);
    assert.ok(bad.errors.length >= 4);
  });

  it('supports immutable versioning and instant rollback', () => {
    const store = memoryTenantConfigStore();
    const v1Manifest = contentToSiteManifest(sampleContent, 'northwood-demo');
    const v2Manifest = contentToSiteManifest(
      { ...sampleContent, headline: 'Updated Headline v2' },
      'northwood-demo',
    );

    const v1 = store.publishVersion(1, v1Manifest, { slug: 'northwood-demo' });
    assert.equal(v1.version, 1);
    assert.equal(v1.status, 'published');

    const v2 = store.publishVersion(1, v2Manifest, { slug: 'northwood-demo' });
    assert.equal(v2.version, 2);
    assert.equal(v2.status, 'published');
    assert.notEqual(v1.etag, v2.etag);

    const versionsAfterV2 = store.getVersions(1);
    assert.equal(versionsAfterV2.length, 2);
    assert.equal(versionsAfterV2[0].status, 'archived');
    assert.equal(versionsAfterV2[1].status, 'published');

    const rolled = store.rollbackVersion(1, 1);
    assert.equal(rolled.version, 1);
    assert.equal(rolled.status, 'published');
    assert.equal(rolled.etag, v1.etag);
    assert.equal(store.getActiveByTenant(1).version, 1);

    assert.throws(() => store.rollbackVersion(1, 99), /not found/i);
  });

  it('routes subdomains, custom apex, 301 canonicalization, 404s, and 304 ETag', async () => {
    const store = memoryTenantConfigStore();
    const manifest = contentToSiteManifest(sampleContent, 'northwood-demo');
    store.publishVersion(1, manifest, { slug: 'northwood-demo' });
    store.registerHostname({
      hostname: 'northwood-demo.greenput.com',
      tenantId: 1,
      role: 'subdomain',
      customDomainActive: false,
    });
    store.registerHostname({
      hostname: 'northwood-demo.example.com',
      tenantId: 1,
      role: 'public_apex',
      customDomainActive: true,
    });

    const router = createMultiTenantRouter({ store });

    // Subdomain serves 200 before custom domain is active
    const subRes = await router.fetch(
      new Request('https://northwood-demo.greenput.com/'),
    );
    assert.equal(subRes.status, 200);
    assert.equal(subRes.headers.get('x-greenput-tenant'), 'northwood-demo');
    const etag = subRes.headers.get('etag');
    assert.ok(etag);
    const body = await subRes.text();
    assert.match(body, /Welcome to Northwood/);
    assert.equal(body.includes('--bn-'), false);
    assert.equal(/\bstyle\s*=/i.test(body), false);

    // If-None-Match returns 304
    const notModified = await router.fetch(
      new Request('https://northwood-demo.greenput.com/', {
        headers: { 'if-none-match': etag },
      }),
    );
    assert.equal(notModified.status, 304);
    assert.equal(notModified.headers.get('etag'), etag);

    // Unknown hostname returns 404
    const unknownHost = await router.fetch(
      new Request('https://missing.example.com/'),
    );
    assert.equal(unknownHost.status, 404);

    // Unknown page path returns 404
    const unknownPath = await router.fetch(
      new Request('https://northwood-demo.example.com/nope'),
    );
    assert.equal(unknownPath.status, 404);

    // Activating custom domain causes subdomain to 301 to apex
    store.registerHostname({
      hostname: 'northwood-demo.greenput.com',
      tenantId: 1,
      role: 'subdomain',
      customDomainActive: true,
    });
    const redirectRes = await router.fetch(
      new Request('https://northwood-demo.greenput.com/privacy?ref=1'),
    );
    assert.equal(redirectRes.status, 301);
    assert.equal(
      redirectRes.headers.get('location'),
      'https://northwood-demo.example.com/privacy?ref=1',
    );
  });
});
