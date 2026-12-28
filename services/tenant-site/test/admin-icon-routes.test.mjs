import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { memoryTenantConfigStore } from '@duganlabs/greenput';
import { loadAllDomainConfigs } from '../../../tools/greenput/seed-all-domains.mjs';
import { createTenantSiteWorker } from '../src/index.js';
import { privateApplication } from '../src/private-application.js';
import { registrationDb } from '../../../libs/greenput/test/registration-d1.mjs';

const files = ['favicon.svg', 'favicon.ico', 'favicon-light.png', 'favicon-dark.png', 'apple-touch-icon.png'];
const env = { GREENPUT_OWNER_ID: 'synthetic-owner', GREENPUT_OVERVIEW_ENABLED: 'true' };
const fixture = () => {
  const configs = loadAllDomainConfigs();
  return { configs, store: memoryTenantConfigStore(configs.map((c, i) => ({ ...c, tenantId: i + 1 }))) };
};

test('only existing enabled canonical admin gate serves its five bundled brand assets, with no session or provider', async t => {
  t.mock.method(globalThis, 'fetch', () => assert.fail('unexpected external network request'));
  const { configs, store } = fixture();
  const worker = createTenantSiteWorker({ store, enablePrivateApps: true });
  let checked = 0;
  // T4BS already has a separate waitlist asset gate; do not duplicate/bypass it.
  for (const { domain, slug } of configs.filter(c => c.slug !== 't4bs')) for (const icon of files) for (const method of ['GET','HEAD']) {
    const request = new Request(`https://admin.${domain}/${icon}`, { method });
    const response = await worker.fetch(request, env);
    assert.equal(response.status, 200, request.url);
    const type = icon.endsWith('.svg') ? 'image/svg+xml' : icon.endsWith('.ico') ? 'image/x-icon' : 'image/png';
    assert.equal(response.headers.get('content-type'), type, request.url);
    assert.match(response.headers.get('cache-control'), /no-store/);
    assert.equal(response.headers.get('set-cookie'), null, request.url);
    const data = Buffer.from(await response.arrayBuffer());
    const expected = readFileSync(new URL('../tenants/' + slug + '/brand/' + icon, import.meta.url));
    assert.ok(method === 'HEAD' ? !data.length : data.equals(expected), method + ' ' + request.url);
    checked++;
  }
  assert.equal(checked, 100);
  for (const icon of files) assert.equal((await worker.fetch(new Request(`https://admin.t4bs.com/${icon}`), env)).status, 404);
});

test('disabled admin, unknown assets, query/write requests and mismatched published entries remain held', async t => {
  t.mock.method(globalThis, 'fetch', () => assert.fail('unexpected external network request'));
  const { store } = fixture();
  const request = (path, init) => new Request('https://admin.basenative.com' + path, init);
  const context = { store, nonce: 'synthetic', auth: new Proxy({}, { get: () => assert.fail('unexpected auth method') }) };
  for (const file of files) {
    assert.equal(await privateApplication(request('/' + file), {}, context), null);
    assert.equal(await privateApplication(request('/' + file + '?other=1'), env, context), null);
    assert.equal(await privateApplication(request('/' + file, {method:'POST'}), env, context), null);
  }
  assert.equal(await privateApplication(request('/favicon.svg/other'), env, context), null);
  assert.equal(await privateApplication(new Request('https://admin.unknown.example/favicon.svg'), env, context), null);
  const unknown = await privateApplication(request('/favicon.svg'), env, { ...context, store: { getActiveByHostname: async () => null } });
  assert.equal(unknown.status, 404);
  const wrong = await privateApplication(request('/favicon.svg'), env, { ...context, store: { getActiveByHostname: async host => {
    const entry = structuredClone(await store.getActiveByHostname(host));
    entry.config.manifest.brand.mark = 'greenput';
    return entry;
  } } });
  assert.equal(wrong.status, 404);
  assert.equal(await privateApplication(new Request('https://account.basenative.com/favicon.svg'), env, context), null);
});


test('existing dedicated T4BS admin/account asset gates retain their independent switches and bytes', async t => {
  t.mock.method(globalThis, 'fetch', () => assert.fail('unexpected external network request'));
  const { store } = fixture();
  const portal = registrationDb(t, ['053-tenant-handoffs']);
  const worker = createTenantSiteWorker({ store, enablePrivateApps: true });
  const configured = { ...env, GREENPUT_DB: portal.DB, GREENPUT_SESSIONS: portal.SESSIONS,
    T4BS_PLAY_ENABLED: 'true', T4BS_WAITLIST_REVIEW_ENABLED: 'true' };
  let checked = 0;
  for (const host of ['admin.t4bs.com', 'account.t4bs.com']) for (const icon of files) for (const method of ['GET','HEAD']) {
    const request = new Request(`https://${host}/${icon}`, { method });
    const response = await worker.fetch(request, configured);
    assert.equal(response.status, 200, request.url);
    const type = icon.endsWith('.svg') ? 'image/svg+xml' : icon.endsWith('.ico') ? 'image/x-icon' : 'image/png';
    assert.equal(response.headers.get('content-type'), type);
    assert.equal(response.headers.get('set-cookie'), null);
    const data = Buffer.from(await response.arrayBuffer());
    const expected = readFileSync(new URL('../tenants/t4bs/brand/' + icon, import.meta.url));
    assert.ok(method === 'HEAD' ? !data.length : data.equals(expected));
    checked++;
  }
  assert.equal(checked, 20);
  assert.equal((await worker.fetch(new Request('https://admin.t4bs.com/favicon.svg'), { ...configured, T4BS_WAITLIST_REVIEW_ENABLED: 'false' })).status, 404);
  assert.equal((await worker.fetch(new Request('https://account.t4bs.com/favicon.svg'), { ...configured, T4BS_PLAY_ENABLED: 'false' })).status, 404);
});
