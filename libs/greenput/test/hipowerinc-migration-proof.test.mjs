import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  contentToSiteManifest,
  memoryTenantConfigStore,
  createMultiTenantRouter,
  provisionTenantBusiness,
} from '../src/index.js';
import { contrast, validateSiteManifest } from '@duganlabs/basenative';

const hipowerContentPath = resolve(import.meta.dirname, '../../../services/tenant-site/tenants/hipowerinc/content.json');
const hipowerContent = JSON.parse(readFileSync(hipowerContentPath, 'utf8'));

describe('hipowerinc migration proof (E17 / T683951)', () => {
  it('provisions real hipowerinc content.json and serves /, /privacy, /terms with full brand & routing parity', async () => {
    const manifest = contentToSiteManifest(hipowerContent, 'hipowerinc');
    const validation = validateSiteManifest(manifest);
    assert.equal(validation.valid, true, validation.errors.join('; '));

    const store = memoryTenantConfigStore();
    const provisioned = provisionTenantBusiness(store, {
      tenantId: 100,
      slug: 'hipowerinc',
      name: hipowerContent.name,
      domain: hipowerContent.domain,
      brand: hipowerContent.brand,
      headline: hipowerContent.headline,
      idea: hipowerContent.idea,
      points: hipowerContent.points,
      privateForm: hipowerContent.privateForm,
      customDomainActive: true,
      signup: hipowerContent.signup,
    });

    const bp = provisioned.brandPreview;

    // Light primary #ffe600 with mandatory 1px ring #a39300 (>= 3.0:1 on #fbfbfa & #ffffff)
    assert.equal(bp.light.tint, '#ffe600');
    assert.equal(bp.light.tintRing, '#a39300');
    assert.ok(contrast(bp.light.tintRing, '#fbfbfa') >= 3.0);
    assert.ok(contrast(bp.light.tintRing, '#ffffff') >= 3.0);

    // Dark ink #0c0c0e (>= 15.4:1 on #ffe600)
    assert.equal(bp.light.textOnTint, '#0c0c0e');
    assert.ok(contrast(bp.light.textOnTint, bp.light.tint) >= 15.4);

    // Light --color-tint-strong: #796c00 (>= 4.5:1)
    assert.equal(bp.light.tintStrong, '#796c00');
    assert.ok(contrast(bp.light.tintStrong, '#fbfbfa') >= 4.5);

    // Dark unringed #ffe600 (--color-tint-ring: transparent)
    assert.equal(bp.dark.tint, '#ffe600');
    assert.equal(bp.dark.tintRing, 'transparent');

    const router = createMultiTenantRouter({ store });

    // Serve /, /privacy, /terms from custom apex
    for (const pathname of ['/', '/privacy', '/terms']) {
      const res1 = await router.fetch(new Request(`https://hipowerinc.com${pathname}`));
      const res2 = await router.fetch(new Request(`https://hipowerinc.com${pathname}`));

      assert.equal(res1.status, 200, `${pathname} should return 200`);
      assert.equal(res1.headers.get('x-greenput-tenant'), 'hipowerinc');

      const html1 = await res1.text();
      const html2 = await res2.text();

      // Deterministic byte-identical HTML & ETag
      assert.equal(html1, html2, `${pathname} HTML must be deterministic`);
      assert.equal(res1.headers.get('etag'), res2.headers.get('etag'), `${pathname} ETag must be deterministic`);

      // Zero --bn-* tokens and zero inline style= attributes
      assert.equal(html1.includes('--bn-'), false, `${pathname} must not contain --bn-`);
      assert.equal(/\bstyle\s*=/i.test(html1), false, `${pathname} must not contain inline style=`);
    }

    // private.hipowerinc.com routes cleanly
    const privateRes = await router.fetch(new Request('https://private.hipowerinc.com/'));
    assert.equal(privateRes.status, 200);
    assert.equal(privateRes.headers.get('x-greenput-tenant'), 'hipowerinc');
    const privateHtml = await privateRes.text();
    assert.ok(privateHtml.includes('/login'));

    // hipowerinc.greenput.com 301-redirects to https://hipowerinc.com/ when customDomainActive is true
    const redirectRes = await router.fetch(new Request('https://hipowerinc.greenput.com/'));
    assert.equal(redirectRes.status, 301);
    assert.equal(redirectRes.headers.get('location'), 'https://hipowerinc.com/');
  });
});
