import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { OWNER_SESSION_COOKIE, signOwnerSession } from '@duganlabs/basenative';
import { requireOwner } from '@duganlabs/basenative/auth/access';
import { memoryTenantConfigStore, provisionTenantBusiness } from '@duganlabs/greenput';
import { buildSeedSql } from '../../../tools/greenput/seed-all-domains.mjs';
import { d1 } from '../../leads/test/_d1.mjs';
import { createTenantSiteWorker } from '../src/index.js';

const owner = 'editor@example.com';
const box = 'private.boxsized.com';
const studio = 'admin.duganlabs.com/operations';
const workspaces = 'admin.greenput.com/workspaces';
const overview = 'admin.boxsized.com/overview';

async function fixture(t) {
  const { db, DB } = d1();
  db.exec(buildSeedSql());
  t.after(() => db.close());
  t.mock.method(globalThis, 'fetch', () => assert.fail('unexpected network request'));

  const makeSite = (slug, domain) => {
    const tenantId = Number(db.prepare('INSERT INTO tenants(name,slug,domain) VALUES(?,?,?)').run(slug, slug, domain).lastInsertRowid);
    const config = provisionTenantBusiness(memoryTenantConfigStore(), {
      tenantId, slug, domain, headline: 'Follow ' + slug, idea: 'A synthetic signup page.',
      brand: { primary: '#354abc', mark: slug, description: 'A synthetic signup page.' },
    });
    const manifest = JSON.stringify(config.manifest);
    db.prepare(`INSERT INTO tenant_site_configs (tenant_id,version,status,manifest_json,manifest_sha256)
      VALUES (?,1,'published',?,?)`).run(tenantId, manifest, createHash('sha256').update(manifest).digest('hex'));
    for (const { hostname, role } of config.hostnames) {
      db.prepare('INSERT INTO tenant_hostnames(hostname,tenant_id,role) VALUES(?,?,?)').run(hostname, tenantId, role);
    }
    return { siteId: slug, tenantId, ownerHost: 'private.' + domain, domain };
  };
  const one = makeSite('synthetic-shop', 'synthetic-shop.example.com');
  const two = makeSite('synthetic-press', 'synthetic-press.example.org');
  const boxScope = { siteId: 'boxsized', ownerHost: box, tenantId: db.prepare("SELECT id FROM tenants WHERE slug='boxsized'").get().id };

  const sharedSecret = crypto.randomUUID();
  const adminHosts = [studio, workspaces, overview].map(path => path.split('/')[0]);
  const secrets = new Map([...[box, ...adminHosts].map(host => [host, sharedSecret]),
    ...[one, two].map(site => [site.ownerHost, crypto.randomUUID()])]);
  const grants = new Map([[box, boxScope], ...adminHosts.map(host => [host, boxScope]),
    [one.ownerHost, one], [two.ownerHost, two]]);
  const env = { DB, OWNER_AUTH_SECRET: sharedSecret, OWNER_EMAILS: owner, GREENPUT_OWNER_ID: 'fixture-owner',
    STUDIO_OPERATIONS_ENABLED: 'true', GREENPUT_OVERVIEW_ENABLED: 'true' };
  const authorizePublishing = async request => {
    const { hostname, origin } = new URL(request.url);
    const who = await requireOwner(request, { OWNER_AUTH_SECRET: secrets.get(hostname), OWNER_EMAILS: owner });
    const scope = grants.get(hostname);
    return who.role === 'owner' && scope ? { ...scope, origin, subject: 'fixture-owner', verified: true,
      expiresAt: Date.now() + 60_000, capability: 'site:publish' } : null;
  };
  const worker = createTenantSiteWorker({ authorizePublishing });
  const signed = async (host, time) => OWNER_SESSION_COOKIE + '=' + await signOwnerSession(owner, secrets.get(host), time);
  const run = (path, init) => worker.fetch(new Request('https://' + path, init), env);
  const get = async (path, cookie) => run(path, { headers: { cookie: cookie ?? await signed(path.split('/')[0]) } });
  const form = async (host, path = '/publish') => {
    const page = await get(host + path);
    assert.equal(page.status, 200, host);
    const html = await page.text();
    const generation = html.match(/name="generation" value="(\d+)"/)?.[1];
    const token = html.match(/name="token" value="([^"]+)"/)?.[1];
    const cookie = await signed(host) + '; ' + page.headers.get('set-cookie')?.split(';')[0];
    assert.ok(generation && token);
    return { html, post: (action, fields = {}) => run(host + path, {
      method: 'POST', headers: { origin: 'https://' + host, cookie },
      body: new URLSearchParams({ action, generation, token, ...fields }),
    }) };
  };
  return { db, one, two, grants, get, signed, form, run };
}

test('two newly generated tenants can preview, approve, publish and roll back independently', async t => {
  const { db, one, two, get, form, run } = await fixture(t);
  const draft = (site, number) => ({ headline: site.siteId + ' private update ' + number, summary: 'A synthetic draft.' });
  const send = async (site, ...args) => (await form(site.ownerHost)).post(...args);
  const state = site => db.prepare('SELECT marketing_version, draft_version, coming_soon FROM tenants WHERE id=?').get(site.tenantId);
  const stale = await form(one.ownerHost);

  for (const number of [1, 2]) {
    const version = String(number + 1);
    const saved = await Promise.all([one, two].map(site => send(site, 'save', draft(site, number))));
    assert.deepEqual(saved.map(res => res.status), [303, 303]);
    for (const [site, sibling] of [[one, two], [two, one]]) {
      const { html, post } = await form(site.ownerHost);
      assert.match(html, new RegExp('href="/preview\\?revision=' + version + '"'));
      assert.match(html, new RegExp('Approve revision ' + version));
      const preview = await get(site.ownerHost + '/preview?revision=' + version);
      assert.equal(preview.status, 200);
      assert.match(preview.headers.get('cache-control'), /no-store/);
      const body = await preview.text();
      assert.ok(body.includes(draft(site, number).headline));
      assert.ok(!body.includes(draft(sibling, number).headline));
      assert.equal((await post('publish', { version })).status, 409);
      assert.equal((await post('approve', { version })).status, 303);
      assert.equal((await post('publish', { version })).status, 409);
      assert.equal((await send(site, 'publish', { version })).status, 303);
      assert.equal((await send(site, 'launch')).status, 403);
      assert.equal(state(site).marketing_version, Number(version));
      assert.equal(state(site).coming_soon, 1);
      const home = await (await run(site.domain + '/')).text();
      assert.ok(home.includes('Follow ' + site.siteId) && !home.includes(draft(site, number).headline));
    }
  }
  assert.equal((await stale.post('save', draft(one, 3))).status, 409);
  assert.equal((await get(one.ownerHost + '/preview?revision=2')).status, 409);
  assert.equal((await send(one, 'rollback', { version: '2' })).status, 303);
  assert.equal(state(one).marketing_version, 2);
  assert.equal(state(two).marketing_version, 3);
  assert.equal((await send(two, 'rollback', { version: '2' })).status, 303);
  assert.equal(state(two).marketing_version, 2);

  // A save after approval must invalidate the approval even in a freshly opened editor.
  assert.equal((await send(one, 'save', draft(one, 3))).status, 303);
  assert.equal((await send(one, 'approve', { version: '4' })).status, 303);
  assert.equal((await send(one, 'save', draft(one, 4))).status, 303);
  assert.equal((await send(one, 'publish', { version: '5' })).status, 409);
});

test('owner navigation uses the same BoxSized grant as the editor and rejects unverified routes', async t => {
  const { db, one, two, grants, get, signed, form, run } = await fixture(t);
  const pages = [box + '/', studio, workspaces, overview];
  for (const page of pages) assert.match(await (await get(page)).text(), /href="(?:https:\/\/private\.boxsized\.com)?\/publish"/);
  assert.equal((await get(box + '/publish')).status, 200);
  const draft = await form(one.ownerHost);
  assert.equal((await draft.post('save', { headline: 'Synthetic private draft', summary: 'Fixture only.' })).status, 303);
  const article = await form(box, '/publish/articles');
  assert.equal((await article.post('article', { slug: 'fixture-news', title: 'BoxSized fixture news',
    summary: 'A private article.', body: 'Synthetic text for preview.', author: 'Editorial desk', category: 'News' })).status, 303);
  assert.match(await (await get(box + '/preview/articles/fixture-news?revision=2')).text(), /BoxSized fixture news/);
  assert.equal((await (await form(box)).post('approve', { version: '2' })).status, 303);
  assert.equal((await (await form(box)).post('publish', { version: '2' })).status, 303);
  assert.equal((await run('boxsized.com/articles/fixture-news')).status, 404);
  assert.match(await (await get(one.ownerHost + '/preview')).text(), /Synthetic private draft/);
  for (const route of ['/publish', '/preview']) {
    assert.equal((await run(one.ownerHost + route)).status, 403);
    assert.equal((await get(one.ownerHost + route, await signed(one.ownerHost, 0))).status, 403);
    assert.equal((await get(one.ownerHost + route, await signed(two.ownerHost))).status, 403);
    assert.equal((await run(one.domain + route)).status, 404);
  }

  const approved = grants.get(box);
  for (const host of [box, ...pages.slice(1).map(page => page.split('/')[0])]) {
    grants.set(host, { ...approved, tenantId: one.tenantId });
  }
  for (const page of pages) assert.doesNotMatch(await (await get(page)).text(), /href="(?:https:\/\/private\.boxsized\.com)?\/publish"/);
  assert.equal((await get(box + '/publish')).status, 403);

  grants.delete(one.ownerHost);
  assert.equal((await get(one.ownerHost + '/preview')).status, 403);
  const pending = await form(two.ownerHost);
  db.prepare("INSERT INTO tenant_hostnames(hostname,tenant_id,role) VALUES ('conflict.example.org',?,'public_apex')").run(two.tenantId);
  assert.notEqual((await pending.post('save', { headline: 'Conflicting apex', summary: 'Fixture only.' })).status, 303);
  db.prepare("UPDATE tenant_hostnames SET role='subdomain' WHERE hostname=?").run(two.ownerHost);
  assert.equal((await pending.post('save', { headline: 'Host changed', summary: 'Fixture only.' })).status, 404);
});
