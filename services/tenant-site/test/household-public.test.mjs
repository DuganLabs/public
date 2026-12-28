import test from 'node:test';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { d1 } from '../../leads/test/_d1.mjs';
import { buildSeedSql, loadAllDomainConfigs } from '../../../tools/greenput/seed-all-domains.mjs';
import { signOwnerSession, OWNER_SESSION_COOKIE } from '@duganlabs/basenative';
import { createTenantSiteWorker } from '../src/index.js';

async function fixture(t, site = 'hipowerinc', mount = '') {
  const { db, DB } = d1();
  db.exec(buildSeedSql());
  t.mock.method(globalThis, 'fetch', () => assert.fail('unexpected network request'));
  const env = { DB, OWNER_AUTH_SECRET: crypto.randomUUID(), OWNER_EMAILS: 'owner@example.com,other@example.com',
    TEST_OWNER_EMAILS: 'reader@example.com', TENANT_PUBLICATION_SITE: site };
  t.after(() => db.close());
  const editor = 'private.' + site + '.com' + mount + '/publish';
  const worker = createTenantSiteWorker();
  const signed = async (email) => OWNER_SESSION_COOKIE + '=' + await signOwnerSession(email, env.OWNER_AUTH_SECRET);
  const owner = await signed('owner@example.com');
  const run = (url, init) => worker.fetch(new Request('https://' + url, init), env);
  const get = (host, cookie = owner) => run(host, { headers: { cookie } });
  async function form(host = editor) {
    const page = await get(host);
    assert.equal(page.status, 200, host);
    const html = await page.text();
    const cookie = page.headers.get('set-cookie')?.split(';')[0];
    const generation = html.match(/name="generation" value="(\d+)"/)?.[1];
    const token = html.match(/name="token" value="([^"]+)"/)?.[1];
    assert.ok(generation && token && cookie, host);
    return (action, data = {}, headers = {}) => run(host, {
      method: 'POST', body: new URLSearchParams({ generation, token, action, ...data }),
      headers: { origin: new URL('https://' + host).origin, cookie: owner + '; ' + cookie, ...headers },
    });
  }
  return { db, env, signed, run, get, form, owner, editor };
}

const domain = 'theduganhouse.com';
const admin = 'private.' + domain + '/publish';
const stageHost = 'gp-tenant-site-staging.greenput.workers.dev';
const login = 'https://app.theduganhouse.com/owner/login';
const draft = { headline: 'Private release marker', summary: 'Visible only in preview.' };

async function prepared(t) {
  const site = await fixture(t, 'theduganhouse');
  site.env.TENANT_LAUNCH_SITE = 'theduganhouse';
  const change = async (action, fields) => (await site.form(admin))(action, fields);
  assert.equal((await change('save', draft)).status, 303);
  assert.equal((await change('publish', { version: 2 })).status, 303);
  async function launch() {
    site.env.HOUSEHOLD_APP_ENABLED = 'true';
    assert.equal((await change('launch')).status, 303);
  }
  return { ...site, change, launch };
}

test('household launch requires explicit enablement and never publishes private copy', async t => {
  const { change, launch, run, get, env } = await prepared(t);
  for (const disabled of [undefined, 'false', true]) {
    env.HOUSEHOLD_APP_ENABLED = disabled;
    assert.equal((await change('launch')).status, 403);
    assert.match(await (await run(domain)).text(), /id="lead"/);
  }
  await launch();
  const response = await run(domain + '/?joined=1&next=ignored');
  assert.equal(response.status, 200);
  assert.match(response.headers.get('cache-control'), /no-store, no-transform/);
  assert.equal(response.headers.get('referrer-policy'), 'no-referrer');
  assert.match(response.headers.get('x-robots-tag'), /noindex/);
  assert.equal(response.headers.get('set-cookie'), null);
  const policy = response.headers.get('content-security-policy');
  for (const directive of ['form-action', 'script-src', 'frame-ancestors', 'connect-src']) {
    assert.ok(policy.includes(directive + " 'none'"), directive);
  }
  const html = await response.text();
  assert.match(html, /<title>Sign in · TheDuganHouse<\/title>/);
  assert.deepEqual([...html.matchAll(/<a\b[^>]*href="([^"]+)"/g)].map(m => m[1]), ['#main', login]);
  assert.doesNotMatch(html, /<form|<input|<script|<iframe|ignored|Private release marker|Visible only|private\.theduganhouse/i);
  const head = await run(domain, { method: 'HEAD' });
  assert.equal(head.status, 200);
  assert.equal(await head.text(), '');
  assert.match(await (await run(domain + '/robots.txt')).text(), /Disallow: \//);
  const privatePage = 'private.' + domain + '/preview';
  assert.equal((await run(privatePage)).status, 403);
  assert.match(await (await get(privatePage)).text(), /Private release marker/);
  env.HOUSEHOLD_APP_ENABLED = 'false';
  const unavailable = await run(domain);
  assert.equal(unavailable.status, 503);
  assert.equal(await unavailable.text(), '');
  assert.equal((await change('pause')).status, 303);
  assert.match(await (await run(domain)).text(), /id="lead"/);
});

test('no marketing, intake, redirects to private tools or preview override after launch', async t => {
  const { env, run, launch, db } = await prepared(t);
  await launch();
  const external = globalThis.fetch;
  const service = t.mock.fn(() => assert.fail('unexpected service call'));
  env.LEADS = { fetch: service };
  for (const host of [domain, 'www.' + domain, 'theduganhouse.greenput.com']) {
    if (host !== domain) {
      const redirect = await run(host + '/?joined=1');
      assert.equal(redirect.status, 301);
      assert.equal(redirect.headers.get('location'), 'https://' + domain + '/');
    }
    for (const path of ['/preview', '/app', '/owner/login', '/login', '/privacy', '/terms', '/preferences',
      '/sitemap.xml', '/api/lead', '/verify', '/confirm/exampletoken', '/api/consent', '//example.invalid']) {
      const response = await run(host + path);
      assert.equal(response.status, 404, path);
      assert.equal(response.headers.get('location'), null);
      assert.equal(await response.text(), '');
    }
    for (const path of ['/', '/api/lead', '/verify', '/confirm/exampletoken', '/api/stripe/webhook']) {
      const response = await run(host + path, { method: 'POST', body: new URLSearchParams({ consent: '1' }) });
      assert.equal(response.status, host === domain ? 405 : 404, path);
    }
  }
  env.ALLOW_PREVIEW_HOST = 'true';
  assert.equal((await run(stageHost + '/?host=' + domain)).status, 403);
  assert.equal(service.mock.callCount(), 0);
  assert.equal(external.mock.callCount(), 0);
  assert.equal(db.prepare('SELECT count(*) AS n FROM leads').get().n, 0);
});

test('past signup links still allow opting out without a resubscribe action', async t => {
  const { env, run, launch } = await prepared(t);
  await launch();
  const url = domain + '/unsubscribe/exampletoken';
  const service = t.mock.fn(async (target, init) => {
    assert.equal(target, 'https://leads.internal/unsubscribe');
    const data = JSON.parse(init.body);
    assert.equal(data.source, 'theduganhouse');
    assert.equal(data.resubscribe, false);
    return Response.json({ ok: true, state: data.act ? 'unsubscribed' : 'ready' });
  });
  env.LEADS = { fetch: service };
  assert.match(await (await run(url)).text(), /Unsubscribe from TheDuganHouse/);
  const result = await run(url, { method: 'POST' });
  assert.equal(result.status, 200);
  const html = await result.text();
  assert.match(html, /unsubscribed from TheDuganHouse/);
  assert.doesNotMatch(html, /<form|resubscribe|href="\/(?:preferences|privacy)"/i);
  assert.equal((await run(url + '/resubscribe', { method: 'POST' })).status, 404);
  assert.equal(await (await run(url, { method: 'POST', body: 'List-Unsubscribe=One-Click' })).text(), 'OK');
  assert.equal(service.mock.callCount(), 3);
});


test('later household revision is withheld without an authoritative publication store', async t => {
  const { env, run } = await fixture(t, 'theduganhouse');
  delete env.DB;
  env.HOUSEHOLD_APP_ENABLED = 'true';
  const { manifest } = loadAllDomainConfigs().find(c => c.domain === domain);
  env.LEADS = { fetch: async () => Response.json({
    hostname: domain, canonicalOrigin: 'https://' + domain, slug: 'theduganhouse',
    config: { manifest, status: 'published', version: 2 },
  }) };
  const unavailable = await run(domain);
  assert.equal(unavailable.status, 503);
  assert.equal(await unavailable.text(), '');
});