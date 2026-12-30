import test from 'node:test';
import assert from 'node:assert/strict';
import { memoryTenantConfigStore } from '@duganlabs/greenput';
import { CMP_COOKIE_NAME, encodeConsentCookieValue } from '@duganlabs/greenput/cmp';
import { loadAllDomainConfigs } from '../../../tools/greenput/seed-all-domains.mjs';
import { createTenantSiteWorker } from '../src/index.js';

const sites = loadAllDomainConfigs();
const store = memoryTenantConfigStore(sites.map((site, index) => ({ ...site, tenantId: index + 1 })));
const worker = createTenantSiteWorker({ store });
const read = (domain, headers, method = 'GET') =>
  worker.fetch(new Request('https://' + domain + '/', { headers, method }));
const choice = (categories, options) => CMP_COOKIE_NAME + '=' + encodeConsentCookieValue(categories, options);
const etag = response => response.headers.get('etag');
const banner = html => html.match(/<section id="dl-cmp-banner"[^>]*>/)?.[0] ?? '';

test('every seeded apex revalidates a GPC rejection against the previously undecided page', async () => {
  assert.equal(sites.length, 11);
  for (const { domain } of sites) {
    const gpc = { 'sec-gpc': '1' };
    const initial = await read(domain, gpc);
    assert.ok(etag(initial), domain);
    const prompt = banner(await initial.text());
    assert.ok(prompt, domain);
    assert.doesNotMatch(prompt, /\bhidden\b/, domain);
    const headers = { ...gpc, cookie: choice({}) };
    const rejected = await read(domain, { ...headers, 'if-none-match': etag(initial) });
    assert.equal(rejected.status, 200, domain);
    assert.match(banner(await rejected.text()), /\bhidden\b/, domain);
    assert.ok(etag(rejected), domain);
    assert.notEqual(etag(rejected), etag(initial), domain);

    const unchanged = await read(domain, { ...headers, 'if-none-match': etag(rejected) });
    assert.equal(unchanged.status, 304, domain);
    assert.equal(etag(unchanged), etag(rejected), domain);
    assert.equal(unchanged.body, null);
    for (const response of [rejected, unchanged]) {
      assert.match(response.headers.get('vary'), /\bcookie\b/i, domain);
      assert.match(response.headers.get('vary'), /\bsec-gpc\b/i, domain);
      assert.match(response.headers.get('cache-control'), /\bprivate\b/i, domain);
      assert.match(response.headers.get('cache-control'), /\bno-cache\b/i, domain);
    }
  }
});

test('GET and HEAD distinguish full, custom, rejected and GPC choices, and discard invalid decisions', async () => {
  const domain = 'basenative.com';
  const accept = choice({ analytics: true, advertising: true, personalization: true });
  const custom = choice({ analytics: true });
  let previous = await read(domain, { cookie: choice({}) });
  for (const headers of [
    { cookie: accept }, { cookie: custom }, { cookie: custom, 'sec-gpc': '1' }, { cookie: choice({}) },
  ]) {
    const conditional = { ...headers, 'if-none-match': etag(previous) };
    const head = await read(domain, conditional, 'HEAD');
    const page = await read(domain, conditional);
    assert.equal(head.status, 200);
    assert.equal(head.body, null);
    assert.equal(page.status, 200);
    assert.notEqual(etag(page), etag(previous));
    for (const name of ['etag', 'vary', 'cache-control']) assert.equal(head.headers.get(name), page.headers.get(name));
    assert.match(banner(await page.text()), /\bhidden\b/);
    const unchanged = await read(domain, { ...headers, 'if-none-match': etag(page) }, 'HEAD');
    assert.equal(unchanged.status, 304);
    assert.equal(etag(unchanged), etag(page));
    previous = page;
  }
  for (const cookie of [CMP_COOKIE_NAME + '=invalid', choice({}, { version: 'retired' })]) {
    const page = await read(domain, { cookie, 'if-none-match': etag(previous) });
    assert.equal(page.status, 200);
    const prompt = banner(await page.text());
    assert.ok(prompt);
    assert.doesNotMatch(prompt, /\bhidden\b/);
  }
});
