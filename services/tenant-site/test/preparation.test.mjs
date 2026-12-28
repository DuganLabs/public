import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveTenant } from '../../leads/src/routing.js';
import { d1 } from '../../leads/test/_d1.mjs';
import { buildSeedSql } from '../../../tools/greenput/seed-all-domains.mjs';
import { signOwnerSession, OWNER_SESSION_COOKIE } from '@duganlabs/basenative';
import { createTenantSiteWorker } from '../src/index.js';

const admin = 'admin.greenput.com';
const path = admin + '/provision';
const preview = 'private.greenput.com/preview/provision/';
const proposal = {
  slug: 'sample-shop',
  domain: 'shop.example.com',
  name: 'Example shop',
  primary: '#354abc',
  headline: 'Follow the shop',
  summary: 'News from an example business.',
};
const current = path + '/' + proposal.slug;
const { slug, domain, ...copy } = proposal;
async function setup(t) {
  const { db, DB } = d1();
  t.after(() => db.close());
  db.exec(buildSeedSql());
  t.mock.method(globalThis, 'fetch', () => assert.fail('unexpected network request'));
  const env = {
    DB, OWNER_AUTH_SECRET: crypto.randomUUID(), OWNER_EMAILS: 'owner@example.com,other@example.com',
    TEST_OWNER_EMAILS: 'reader@example.com', GREENPUT_OWNER_ID: 'synthetic-owner',
  };
  const worker = createTenantSiteWorker();
  const signed = async (email) => OWNER_SESSION_COOKIE + '=' + await signOwnerSession(email, env.OWNER_AUTH_SECRET);
  const owner = await signed('owner@example.com');
  const run = (url, init) => worker.fetch(new Request('https://' + url, init), env);
  const get = (host, cookie = owner) => run(host, { headers: { cookie } });
  env.GREENPUT_PROVISIONING_ENABLED = 'true';
  const rows = () => db.prepare('SELECT * FROM tenant_site_preparations ORDER BY revision').all();
  async function open(route = path) {
    const res = await get(route);
    const body = await res.text();
    assert.equal(res.status, 200, body.slice(0, 100));
    const csrf = body.match(/name="csrf" value="([^"]+)"/)[1];
    const cookie = owner + '; ' + res.headers.get('set-cookie').split(';')[0];
    const revision = body.match(/name="revision" value="(\d+)"/)?.[1];
    const snapshot = body.match(/name="snapshot" value="([^"]+)"/)?.[1];
    const post = (command, data = {}, headers = {}, destination = route) =>
      run(destination, {
        method: 'POST',
        headers: { cookie, origin: 'https://' + admin, ...headers },
        body: new URLSearchParams({ csrf, command, revision, ...(snapshot ? { snapshot } : {}), ...data }),
      });
    return { post, body };
  }
  return { db, env, signed, owner, run, get, rows, open };
}

test('preparation never registers the proposed site or activates lead, domain or account routing', async (t) => {
  const { env, db, open, get, rows, run } = await setup(t);
  const counts = () =>
    ['tenants', 'tenant_hostnames', 'tenant_site_configs', 'leads', 'consent_events'].map(
      (table) => db.prepare('SELECT COUNT(*) AS n FROM ' + table).get().n,
    );
  const before = counts();
  const changed = () => db.prepare('SELECT total_changes() AS n').get().n;
  const initial = changed();
  const start = await open();
  const saved = await start.post('stage', proposal);
  assert.equal(saved.status, 303);
  assert.equal(saved.headers.get('location'), '/provision/' + slug);
  assert.equal((await start.post('stage', proposal)).status, 409);
  const first = await open(current);
  assert.match(first.body, /Prepare revision 1/);
  const draft = await get(preview + slug);
  assert.equal(draft.status, 200);
  assert.match(draft.headers.get('cache-control'), /no-store/);
  assert.match(draft.headers.get('content-security-policy'), /sandbox/);
  const html = await draft.text();
  assert.match(html, /Follow the shop/);
  assert.doesNotMatch(html, /<form\b|<script\b|\/api\/lead/i);
  assert.equal((await run(preview + slug)).status, 403);
  const second = await first.post('stage', { ...copy, headline: 'Revised application' });
  assert.equal(second.status, 303);
  assert.equal((await first.post('prepare')).status, 409);
  assert.equal((await first.post('stage', copy)).status, 409);
  const latest = await open(current);
  assert.match(await (await get(preview + slug)).text(), /Revised application/);
  assert.equal((await latest.post('prepare')).status, 303);
  assert.equal((await latest.post('prepare')).status, 409);
  assert.equal((await latest.post('stage', copy)).status, 409);
  assert.match(await (await get(current)).text(), /Activation pending/);
  const plans = rows();
  assert.equal(plans.length, 2);
  assert.equal(plans[0].prepared_by, null);
  assert.equal(plans[1].prepared_by, env.GREENPUT_OWNER_ID);
  const manifest = JSON.parse(plans[1].manifest_json);
  assert.equal(manifest.siteId, slug);
  assert.equal(manifest.brand.mark, slug);
  const signup = manifest.pages[0].sections.find((s) => s.type === 'lead-capture-form');
  assert.equal(signup.props.mode, 'email-signup');
  assert.equal(signup.props.doubleOptIn, true);
  assert.equal(await resolveTenant(env, { source: slug, host: domain }), null);
  for (const host of [
    domain,
    'www.' + domain,
    'admin.' + domain,
    'account.' + domain,
    'private.' + domain,
    slug + '.greenput.com',
  ]) {
    assert.equal((await run(host + '/')).status, 404, host);
  }
  assert.deepEqual(counts(), before);
  assert.equal(changed() - initial, 3, 'two private drafts and one lock, no other writes');
});

test('forms cannot edit or lock a different site with the same revision number', async t => {
  const site = await setup(t);
  const { open, rows, env } = site;
  const create = await open();
  const second = path + '/other-shop';
  assert.equal((await create.post('stage', proposal)).status, 303);
  assert.equal((await create.post('stage', { ...proposal, slug: 'other-shop', domain: 'other.example.com' })).status, 303);
  const first = current;
  const draft = await open(first);
  const other = await open(second);
  const initial = rows();
  assert.equal((await draft.post('prepare', {}, {}, second)).status, 409);
  assert.equal((await draft.post('stage', copy, {}, second)).status, 409);
  assert.equal((await draft.post('prepare', { snapshot: 'incorrect' })).status, 409);
  env.GREENPUT_PROVISIONING_ENABLED = 'false';
  assert.equal((await draft.post('prepare')).status, 404);
  env.GREENPUT_PROVISIONING_ENABLED = 'true';
  assert.deepEqual(rows(), initial);
  assert.equal((await draft.post('prepare')).status, 303);
  assert.equal((await other.post('prepare')).status, 303);
  assert.doesNotMatch(await (await site.get(first)).text(), /<form\b/);
});

test('a replaced draft conflicts at submission and again at the database write', async t => {
  const { open, db, env, rows } = await setup(t);
  assert.equal((await (await open()).post('stage', proposal)).status, 303);
  const draft = await open(current);
  const replace = () => db.prepare('UPDATE tenant_site_preparations SET created_at=created_at+1 WHERE slug=?').run(slug);
  replace();
  const changed = rows();
  assert.equal((await draft.post('stage', copy)).status, 409);
  assert.equal((await draft.post('prepare')).status, 409);
  assert.deepEqual(rows(), changed);
  const reopened = await open(current);
  const prepare = env.DB.prepare.bind(env.DB);
  let replaced = false;
  t.mock.method(env.DB, 'prepare', sql => {
    if (sql.includes('INSERT INTO tenant_site_preparations')) {
      replace();
      replaced = true;
    }
    return prepare(sql);
  });
  assert.equal((await reopened.post('stage', copy)).status, 409);
  assert.equal(replaced, true);
  changed[0].created_at++;
  assert.deepEqual(rows(), changed);
});

test('a different valid proposal at the same revision cannot be locked during the write', async t => {
  const { open, env, db, rows, get } = await setup(t);
  assert.equal((await (await open()).post('stage', proposal)).status, 303);
  const original = rows()[0];
  db.exec('SAVEPOINT make_replacement');
  assert.equal((await (await open(current)).post('stage', { ...copy, headline: 'Replacement draft' })).status, 303);
  const replacement = rows()[1].manifest_json;
  // Model a concurrent replacement that retains the exact revision and timestamps.
  db.exec('ROLLBACK TO make_replacement; RELEASE make_replacement');
  const form = await open(current);
  const prepare = env.DB.prepare.bind(env.DB);
  t.mock.method(env.DB, 'prepare', sql => {
    if (sql.includes('UPDATE tenant_site_preparations SET prepared_by')) {
      db.prepare('UPDATE tenant_site_preparations SET manifest_json=? WHERE slug=?').run(replacement, slug);
    }
    return prepare(sql);
  });
  assert.equal((await form.post('prepare')).status, 409);
  assert.deepEqual({ ...rows()[0] }, { ...original, manifest_json: replacement });
  assert.match(await (await get(preview + slug)).text(), /Replacement draft/);
});

test('a failed confirmation leaves the private draft intact and no activation evidence', async t => {
  const { open, get, env, db, rows } = await setup(t);
  assert.equal((await (await open()).post('stage', proposal)).status, 303);
  const form = await open(current);
  const before = rows();
  const prepare = env.DB.prepare.bind(env.DB);
  t.mock.method(env.DB, 'prepare', sql => {
    if (sql.includes('UPDATE tenant_site_preparations SET prepared_by')) throw new Error('withheld');
    return prepare(sql);
  });
  const response = await form.post('prepare');
  assert.equal(response.status, 503);
  assert.equal(response.headers.get('location'), null);
  assert.doesNotMatch(await response.text(), /withheld|Prepared for review|Activation pending/);
  assert.deepEqual(rows(), before);
  assert.match(await (await get(current)).text(), /Private draft/);
  assert.equal(await resolveTenant(env, { source: slug, host: domain }), null);
  assert.equal(db.prepare('SELECT count(*) AS n FROM tenant_hostnames WHERE hostname=?').get(domain).n, 0);
});

test('preparation rejects owner mismatches, unverified command fields and reserved hostnames', async (t) => {
  const { get, env, signed, open, rows } = await setup(t);
  env.GREENPUT_PROVISIONING_ENABLED = 'false';
  assert.equal((await get(path)).status, 404);
  env.GREENPUT_PROVISIONING_ENABLED = 'true';
  assert.equal((await get(path, await signed('other@example.com'))).status, 403);
  assert.equal((await get(path, '')).status, 403);
  assert.equal((await get(path, await signed('reader@example.com'))).status, 403);
  assert.equal((await get('admin.t4bs.com/provision')).status, 404);
  assert.equal((await get('app.greenput.com/provision')).status, 404);
  assert.equal((await get(path + '?slug=other')).status, 404);
  const { post } = await open();
  assert.equal((await post('stage', proposal, { origin: 'https://app.greenput.com' })).status, 403);
  assert.equal((await post('stage', { ...proposal, host: 'other.example.com' })).status, 400);
  assert.equal((await post('publish', proposal)).status, 400);
  assert.equal((await post('prepare')).status, 400);
  assert.equal((await post('correct')).status, 400);
  for (const extra of [
    { slug: 'api' },
    { slug: 'basenative' },
    { slug: 'example-' },
    { domain: 'admin.example.com' },
    { domain: 'test.t4bs.com' },
    { domain: 'greenput.com' },
    { domain: 'https://shop.example.com' },
    { primary: 'blue' },
    { headline: '<b>Sample</b>' },
    { summary: 'short' },
  ]) {
    assert.equal((await post('stage', { ...proposal, ...extra })).status, 422, JSON.stringify(extra));
  }
  assert.equal(rows().length, 0);
});

test('a newly occupied hostname blocks confirmation and a corrupt draft cannot enter a preview', async (t) => {
  const { get, db, open, rows } = await setup(t);
  const create = await open();
  assert.equal((await create.post('stage', proposal)).status, 303);
  assert.equal((await create.post('stage', { ...proposal, slug: 'different' })).status, 409);
  const pending = await open(current);
  db.prepare(
    `INSERT INTO tenant_hostnames (hostname,tenant_id,role) SELECT ?,id,'subdomain' FROM tenants WHERE slug='t4bs'`,
  ).run('account.' + domain);
  assert.equal((await pending.post('prepare')).status, 409);
  assert.equal(rows()[0].prepared_at, null);
  const broken = JSON.parse(rows()[0].manifest_json);
  broken.pages[0].sections.at(-1).props.mode = 'private-lead';
  db.prepare('UPDATE tenant_site_preparations SET manifest_json=?').run(JSON.stringify(broken));
  assert.equal((await get(preview + slug)).status, 503);
  assert.equal((await get(current)).status, 503);
});

test('proposals require the original operator and the exact published host for private preview', async t => {
  const { get, open, run, signed, env, db, rows } = await setup(t);
  const active = env.GREENPUT_OWNER_ID;
  delete env.GREENPUT_OWNER_ID;
  assert.equal((await get(path)).status, 403);
  env.GREENPUT_OWNER_ID = active;
  assert.equal((await (await open()).post('stage', proposal)).status, 303);
  assert.equal((await (await open(current)).post('stage', copy)).status, 303);
  const review = await open(current);
  const before = rows();
  const editor = await get(current);
  assert.match(editor.headers.get('cache-control'), /private, no-store/);
  assert.match(editor.headers.get('x-robots-tag'), /noindex/);
  assert.equal((await get(preview + slug, await signed('other@example.com'))).status, 403);
  assert.equal((await run(preview + slug, { method: 'POST', headers: { cookie: (await signed('owner@example.com')) } })).status, 405);
  env.GREENPUT_OWNER_ID = 'replacement-operator';
  assert.doesNotMatch((await open()).body, /shop.example.com/);
  assert.equal((await get(current)).status, 404);
  assert.equal((await get(preview + slug)).status, 404);
  assert.equal((await review.post('prepare')).status, 404);
  assert.deepEqual(rows(), before);
  db.prepare('UPDATE tenant_site_preparations SET created_by=? WHERE slug=? AND revision=2')
    .run(env.GREENPUT_OWNER_ID, slug);
  assert.equal((await get(current)).status, 200);
  env.GREENPUT_OWNER_ID = active;
  assert.equal((await get(current)).status, 404);
  assert.equal((await get(preview + slug)).status, 404);
  env.GREENPUT_OWNER_ID = 'replacement-operator';
  db.prepare('UPDATE tenant_hostnames SET hostname=? WHERE hostname=?').run('offline.example.org', 'private.greenput.com');
  assert.equal((await get(preview + slug)).status, 404);
});

test('storage and the explicit rollout flag are required before a preparation can be created', async t => {
  const { get, env, rows } = await setup(t);
  delete env.GREENPUT_PROVISIONING_ENABLED;
  assert.equal((await get(path)).status, 404);
  env.GREENPUT_PROVISIONING_ENABLED = 'true';
  delete env.DB;
  const fetch = t.mock.fn();
  env.LEADS = { fetch };
  assert.equal((await get(path)).status, 503);
  assert.equal(fetch.mock.callCount(), 0);
  assert.deepEqual(rows(), []);
});

test('only the gated admin origin serves the shared preparation fonts', async t => {
  const { run, env } = await setup(t);
  const font = '/_bn/fonts/alata-latin.woff2';
  const response = await run(admin + font);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('content-type'), 'font/woff2');
  assert.equal(response.headers.get('set-cookie'), null);
  assert.equal((await run('admin.t4bs.com' + font)).status, 404);
  assert.equal((await run(admin + font + '?site=other')).status, 404);
  delete env.GREENPUT_PROVISIONING_ENABLED;
  assert.equal((await run(admin + font)).status, 404);
});
