import assert from 'node:assert/strict';
import test from 'node:test';
import { gzipSync } from 'node:zlib';
import { pathToFileURL } from 'node:url';
import { createTenantSiteWorker } from '../src/index.js';
import { COMPOSITE_REGISTRY, signOwnerSession, OWNER_SESSION_COOKIE } from '@duganlabs/basenative';
import factories from '../../../libs/basenative/src/framework-factories.generated.json' with { type: 'json' };
import { componentExample } from '../../../libs/basenative/src/component-examples.js';
import { packageGuides } from '../../../libs/basenative/src/package-guides.js';
import { builderStarter } from '../../../libs/basenative/src/catalog.js';
import { esc } from '../../../libs/basenative/src/escape.js';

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
  for (const path of ['/', '/llms.txt', '/packages', '/packages/components', '/components', '/components/button', '/_bn/glass.css', '/favicon.svg',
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
  for (const path of ['/preview','/api/lead','/components/constructor','/packages/constructor']) {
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
test('all public factory and guide pages are sourced from generated public records, with recoverable missing bookmarks', async t => {
  t.mock.method(globalThis, 'fetch', () => assert.fail('unexpected network'));
  const noTenantCalls = { ...env, LEADS: { fetch() { assert.fail('unexpected tenant data request'); } },
    DB: { prepare() { assert.fail('unexpected database access'); } } };
  const reference = await (await request('/llms.txt',{},noTenantCalls)).text();
  const index = await (await request('/components',{},noTenantCalls)).text();
  const docs = await (await request('/',{},noTenantCalls)).text();
  assert.ok(docs.includes('href="/components"'));
  assert.ok(reference.includes('### [Button](https://docs.basenative.com/components/button)'));
  assert.ok(reference.includes('```js\n'+builderStarter+'\n```'));
  assert.ok(docs.includes(esc(builderStarter)));
  assert.equal(factories.length,52);
  for(const item of factories){
    const path='/components/'+item.slug, code=componentExample(item);
    assert.ok(index.includes('href="'+path+'"'),path);
    const entry=reference.split('### ['+item.title+']('+origin+path+')')[1].split('\n### [')[0];
    assert.ok(entry.includes('```js\n'+code+'\n```'),path);
    assert.ok(entry.includes('Registered root `<'+item.root+'>`'),path);
    for(const input of item.inputs)assert.ok(entry.includes('`'+input.name+(input.optional?'?':'')+': '+input.type+'`'),path);
    const response=await request(path,{},noTenantCalls);
    assert.equal(response.status,200,path);assert.equal(response.headers.has('set-cookie'),false,path);
    assert.match(response.headers.get('content-security-policy'),/script-src 'none'/);
    const body=await response.text();
    assert.ok(body.includes('Registered root element <code>&lt;'+item.root+'&gt;</code>'),path);
    assert.ok(body.includes('Inputs and variants'),path);
    const field=body.match(/<textarea\b[^>]*id="factory-js"[^>]*>([\s\S]*?)<\/textarea>/);
    assert.equal(field?.[1],esc(code),path);
    assert.ok(gzipSync(body).length<20*1024,path);
    assert.doesNotMatch(body,/<(?:script|iframe)\b|method="post"|data-sitekey/);
    for(const variant of item.variants)assert.ok(body.includes('<code>'+esc(variant)+'</code>'),path);
    if(item.slug==='hero')assert.match(body,/titleHtml takes precedence/);
    if(item.slug==='app-shell')assert.match(body,/tabindex=&quot;-1&quot;/);
    const head=await request(path,{method:'HEAD'},noTenantCalls);
    assert.equal(head.status,200,path);assert.equal(await head.text(),'');
    assert.equal((await request(path,{method:'POST'},noTenantCalls)).status,405,path);
  }
  for(const guide of packageGuides){
    const path='/packages/'+guide.slug, body=await (await request(path,{},noTenantCalls)).text();
    assert.ok(reference.includes('```js\n'+guide.code+'\n```'),path);
    assert.ok(body.includes(esc(guide.code)),path);
    if(guide.slug==='components'){assert.ok(body.includes('href="/components/button"'));assert.match(body,/examples\/enterprise/)}
  }
  for(const [path,directory] of [['/packages/not-found','/packages'],['/components/not-found','/components']]){
    const response=await request(path,{},noTenantCalls);
    assert.equal(response.status,404,path);assert.equal(response.headers.has('set-cookie'),false);
    assert.match(response.headers.get('x-robots-tag'),/noindex/);
    assert.match(response.headers.get('content-security-policy'),/script-src 'none'/);
    const body=await response.text();
    assert.ok(body.includes('Choose a current example'));
    assert.ok(body.includes('href="'+directory+'"'),path);
    assert.doesNotMatch(body,/<script|method="post"/);
    const head=await request(path,{method:'HEAD'},noTenantCalls);
    assert.equal(head.status,404,path);assert.equal(await head.text(),'');
  }
  assert.equal((await request('/components/button',{},{})).status,404);
  assert.equal((await request('https://docs.t4bs.com/components/button',{},{})).status,404);
  assert.equal((await request('/components/button?host=private.basenative.com',{},noTenantCalls)).status,400);
});
