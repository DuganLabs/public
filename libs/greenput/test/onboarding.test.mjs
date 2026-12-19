import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  memoryTenantConfigStore,
  provisionTenantBusiness,
  renderOnboardingAdminPage,
} from '../src/index.js';

describe('onboarding (E17 / T591734)', () => {
  it('provisions a tenant with live brand preview and yellow auto-ring detection', () => {
    const store = memoryTenantConfigStore();
    const result = provisionTenantBusiness(store, {
      tenantId: 42,
      slug: 'sunbeam-electric',
      name: 'Sunbeam Electric',
      domain: 'sunbeam.example.com',
      brand: {
        primary: '#f5c518',
        mark: 'sunbeam',
        description: 'Sunbeam Electric services powered by GreenPut.',
      },
      headline: 'Reliable Electrical Service',
      idea: 'Fast scheduling and transparent quotes.',
      points: [{ title: 'Licensed', body: 'Experienced technicians.' }],
      privateForm: true,
      customDomainActive: false,
      signup: { enabled: true, doubleOptIn: { enabled: true } },
    });

    assert.equal(result.tenantId, 42);
    assert.equal(result.slug, 'sunbeam-electric');
    assert.equal(result.version, 1);
    assert.ok(result.etag);
    assert.equal(result.hostnames.length, 4);
    assert.deepEqual(
      result.hostnames.map((h) => ({ hostname: h.hostname, role: h.role })),
      [
        { hostname: 'sunbeam-electric.greenput.com', role: 'subdomain' },
        { hostname: 'sunbeam.example.com', role: 'public_apex' },
        { hostname: 'www.sunbeam.example.com', role: 'public_www' },
        { hostname: 'private.sunbeam.example.com', role: 'private_owner' },
      ],
    );

    // Bright yellow requires an automatic 1px ring in light mode, unringed in dark mode.
    assert.equal(result.brandPreview.light.tint, '#f5c518');
    assert.notEqual(result.brandPreview.light.tintRing, 'transparent');
    assert.equal(result.brandPreview.dark.tintRing, 'transparent');

    // Stored in config store immediately.
    const active = store.getActiveByHostname('sunbeam-electric.greenput.com');
    assert.ok(active);
    assert.equal(active.config.version, 1);
    assert.equal(active.canonicalOrigin, 'https://sunbeam.example.com');
  });

  it('renders onboarding AdminConsolePage with zero --bn-* tokens and zero inline styles', () => {
    const brand = {
      primary: '#f5c518',
      mark: 'sunbeam',
      description: 'Sunbeam Electric services powered by GreenPut.',
    };
    const rendered = renderOnboardingAdminPage(brand, undefined, {
      businessName: 'Sunbeam Electric',
    });

    assert.ok(rendered.html.includes('data-template="AdminConsolePage"'));
    assert.ok(rendered.html.includes('Live Brand Token Preview'));
    assert.ok(rendered.html.includes('Auto-ring enabled'));
    assert.ok(rendered.html.includes('Provision Tenant Site'));
    assert.equal(rendered.html.includes('--bn-'), false);
    assert.equal(/\bstyle\s*=/i.test(rendered.html), false);
    assert.ok(rendered.etag);
  });
});
