import assert from 'node:assert/strict';
import test from 'node:test';
import { gzipSync } from 'node:zlib';
import { pathToFileURL } from 'node:url';
import { createTenantSiteWorker } from '../src/index.js';
import { COMPOSITE_REGISTRY, signOwnerSession, OWNER_SESSION_COOKIE } from '@duganlabs/basenative';

const origin = 'https://docs.basenative.com';
const env = { GREENPUT_DOCS_ENABLED: 'true', OWNER_EMAILS: 'owner@example.test,other@example.test',
  OWNER_AUTH_SECRET: 'synthetic-docs-owner-test-secret', TEST_OWNER_EMAILS: 'reader@example.test' };
const cookie = async email => OWNER_SESSION_COOKIE + '=' + await signOwnerSession(email, env.OWNER_AUTH_SECRET);
const selectedWorker = process.env.TENANT_WORKER_PATH ?
  (await import(pathToFileURL(process.env.TENANT_WORKER_PATH).href)).default :
  createTenantSiteWorker({ store: { async getActiveByHostname() { return null; } } });
const request = (path, options = {}, override = env) =>
  selectedWorker.fetch(new Request(path.startsWith('https:') ? path : origin + path, options), override);

test('documentation host is opt-in, exact-origin, immutable by visitors, and does not load tenant content', async t => {
  t.mock.method(globalThis, 'fetch', () => assert.fail('unexpected network'));
  const noTenantCalls = { ...env, LEADS: { fetch() { assert.fail('unexpected tenant data request'); } },
    DB: { prepare() { assert.fail('unexpected database access'); } } };
  for (const path of ['/', '/llms.txt', '/packages', '/packages/components', '/_bn/glass.css', '/favicon.svg',
    '/favicon.ico', '/favicon-light.png', '/favicon-dark.png', '/apple-touch-icon.png']) {
    const response = await request(path, {}, noTenantCalls);
    assert.equal(response.status, 200, path);
    assert.equal(response.headers.has('set-cookie'), false);
    const body = await response.text();
    if (response.headers.get('content-type').startsWith('text/html')) {
      assert.match(response.headers.get('content-security-policy'), /script-src 'none'/);
      assert.match(response.headers.get('cache-control'), /no-transform/);
      assert.doesNotMatch(body, /<script|<iframe|method="post"|data-sitekey|id="lead"|Private draft headline/);
      assert.equal((body.match(/<h1>/g) ?? []).length, 1);
      assert.ok(gzipSync(body).length < 20 * 1024, path);
    }
    const header = await request(path, { method: 'HEAD' }, noTenantCalls);
    assert.equal(header.status, 200);
    assert.equal(await header.text(), '');
    for (const method of ['POST','PUT','DELETE']) assert.equal((await request(path, { method },noTenantCalls)).status,405);
  }
  const reference = await (await request('/llms.txt', {}, noTenantCalls)).text();
  const html = await (await request('/', {}, noTenantCalls)).text();
  const links = [...reference.matchAll(/\[Open the example\]\(https:\/\/docs\.basenative\.com\/#section-([\w-]+)\)/g)].map(m=>m[1]);
  assert.deepEqual(links,Object.keys(COMPOSITE_REGISTRY));
  for (const id of links) assert.ok(html.includes('id="section-' + id + '"'));
  for (const path of ['/?example=constructor','/?example=status-indicator&example=faq-accordion',
    '/?variant=saved','/llms.txt?host=private.basenative.com','/playground?example=lead-capture-form&junk=x']) {
    assert.equal((await request(path,{},noTenantCalls)).status,400,path);
  }
  for (const path of ['/preview','/api/lead','/components/button','/packages/constructor']) {
    assert.equal((await request(path,{},noTenantCalls)).status,404,path);
  }
  assert.equal((await request('/playground',{},{})).status,404);
  assert.equal((await request('https://docs.t4bs.com/playground',{},{})).status,404);
  assert.equal((await request('https://gp-tenant-site-staging.greenput.workers.dev/playground?host=docs.basenative.com',{},{
    ...env, ALLOW_PREVIEW_HOST:'true' })).status,404);
});

test('playground requires a verified primary owner and denies all other principals', async () => {
  const path='/playground?example=faq-accordion&variant=multiple';
  for (const headers of [{}, {cookie:await cookie('other@example.test')},
    {cookie:await cookie('reader@example.test')}, {cookie:OWNER_SESSION_COOKIE+'=invalid'},
    {cookie:OWNER_SESSION_COOKIE+'=%'}, {'cf-access-jwt-assertion':'unverified'}]) {
    const response = await request(path,{headers});
    assert.equal(response.status,403);
    assert.match(response.headers.get('cache-control'),/no-store/);
    assert.doesNotMatch(await response.text(),/Preview options|<form/);
  }
  const headers={cookie:await cookie('owner@example.test')};
  const accepted=await request(path,{headers});
  assert.equal(accepted.status,200);
  assert.match(accepted.headers.get('cache-control'),/private, no-store/);
  assert.match(accepted.headers.get('x-robots-tag'),/noindex/);
  assert.match(await accepted.text(),/Preview options/);
  assert.equal((await request('/playground?example=constructor',{headers})).status,400);
  assert.equal((await request('/playground?example=faq-accordion&variant=failed',{headers})).status,400);
});
