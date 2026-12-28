// Exercise the default Worker with real published rows and an offline, read-only D1 adapter.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { unstable_readConfig as readConfig } from 'wrangler';
import { buildSeedSql, loadAllDomainConfigs } from '../../../tools/greenput/seed-all-domains.mjs';
import { compiledWorker } from './_compiled-worker.mjs';
const worker = process.env.TENANT_WORKER_SHA256
  ? await compiledWorker(process.env.TENANT_WORKER_SHA256)
  : (await import('../src/index.js')).default;

const read = name => readFileSync(new URL(name, import.meta.url), 'utf8');
const plan = JSON.parse(read('../deploy.json'));
const preview = plan.stages.staging;
const resolve = (file, env) => readConfig({
  config: fileURLToPath(new URL('../../../' + file, import.meta.url)), env,
}, { hideWarnings: true });
const stage = resolve(plan.config, preview.env);
const sites = loadAllDomainConfigs();

test('public staging resolves to a single isolated D1 database, with no services or preview URLs', () => {
  const live = resolve(plan.config);
  assert.equal(preview.env, 'staging');
  assert.equal(preview.url, 'https://' + stage.name + '.greenput.workers.dev');
  assert.notEqual(stage.name, live.name);
  assert.equal(live.workers_dev, false);
  assert.equal(stage.workers_dev, true);
  assert.equal(stage.preview_urls, false);
  assert.equal(stage.route, undefined);
  assert.deepEqual(stage.routes, []);
  assert.equal(stage.services.length, 0);
  assert.equal(stage.send_email.length, 0);
  assert.equal(stage.vars.ALLOW_PREVIEW_HOST, 'true');
  assert.equal(stage.vars.DEFAULT_PREVIEW_HOST, 'greenput.com');
  assert.equal(live.vars.ALLOW_PREVIEW_HOST, undefined);
  assert.equal(stage.d1_databases.length, 1);
  const [db] = stage.d1_databases;
  assert.equal(db.binding, 'DB');
  assert.equal(db.database_name, 'dl-leads-staging');
  assert.equal(preview.d1.database, db.database_name);
  assert.ok(db.database_id && !db.remote);
  const leads = 'services/leads/wrangler.toml';
  const source = resolve(leads, preview.env).d1_databases.find(d => d.binding === 'DB');
  assert.equal(db.database_name, source.database_name);
  assert.equal(db.database_id, source.database_id);
  for (const other of [...live.d1_databases, ...resolve(leads).d1_databases]) {
    assert.notEqual(db.database_name, other.database_name);
    assert.notEqual(db.database_id, other.database_id);
  }
});

function fixture(t, prepare) {
  const sql = new DatabaseSync(':memory:');
  t.after(() => sql.close());
  for (const name of ['0001_leads', '0004_tenants_routing', '0023_tenant_site_configs']) {
    sql.exec(read('../../leads/migrations/' + name + '.sql'));
  }
  sql.exec(buildSeedSql(sites));
  sql.exec("UPDATE tenant_hostnames SET ssl_status = 'active'");
  prepare?.(sql);
  sql.exec('PRAGMA query_only = ON');
  const remote = t.mock.method(globalThis, 'fetch', () => assert.fail('Unexpected remote request'));
  const env = {
    ...stage.vars,
    DB: { prepare: t.mock.fn(query => ({
      bind: (...values) => ({ first: async () => sql.prepare(query).get(...values) }),
    })) },
  };
  // A stray service binding must never participate, even when DB is missing.
  for (const binding of resolve(plan.config).services) env[binding.binding] = { fetch: remote };
  t.after(() => assert.equal(remote.mock.callCount(), 0));
  return { env, run: (path, method = 'GET') =>
    worker.fetch(new Request(new URL(path, preview.url), { method, headers: { cookie: 'sample=1' } }), env) };
}

async function readPage(response, slug) {
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('x-greenput-tenant'), slug);
  assert.equal(response.headers.get('location'), null);
  assert.equal(response.headers.get('set-cookie'), null);
  assert.match(response.headers.get('cache-control'), /no-store/);
  assert.match(response.headers.get('cache-control'), /no-transform/);
  const csp = response.headers.get('content-security-policy');
  assert.ok(csp.includes("default-src 'none'") && csp.includes("form-action 'none'") && csp.includes('sandbox'));
  const body = await response.text();
  const nonce = body.match(/<style nonce="([^"]+)">/);
  assert.ok(nonce && csp.includes("style-src 'nonce-" + nonce[1] + "'"));
  assert.match(body, /<meta name="robots" content="noindex">/);
  assert.match(body, /Public preview/);
  assert.doesNotMatch(body, /<(?:form|input|button|script|iframe|object|embed)\b|(?:href|src)="(?!#)/i);
  return body;
}

test('published apex, www and active aliases render locally without forwarding, redirects or live actions', async t => {
  const { run } = fixture(t);
  await readPage(await run('/'), 'greenput');
  let count = 0;
  for (const { slug, hostnames } of sites) {
    for (const { hostname, role } of hostnames) {
      if (role === 'private_owner') continue;
      const path = '/?host=' + hostname;
      await readPage(await run(path), slug);
      const head = await run(path, 'HEAD');
      assert.equal(head.status, 200);
      assert.equal(head.headers.get('x-greenput-tenant'), slug);
      assert.equal(await head.text(), '');
      count++;
    }
  }
  assert.equal(count, 32);
  for (const path of ['/privacy', '/terms']) await readPage(await run(path + '?host=warrenmd.com'), 'warrenmd');
});

test('the projection omits navigation, CTA, consent and account actions even on a customized manifest', async t => {
  const { run } = fixture(t, sql => {
    const manifest = structuredClone(sites.find(s => s.slug === 'basenative').manifest);
    const link = { href: 'https://example.invalid/live', label: 'Outbound action' };
    manifest.header = { homeHref: link.href, links: [link], ownerLoginHref: link.href };
    manifest.footer = { ownerFooterHref: link.href, privacySettingsHref: link.href };
    manifest.consent = { heading: 'Consent settings' };
    const sections = manifest.pages[0].sections;
    sections[0].props.primaryCta = link;
    sections.push({ id: 'login', type: 'passkey-auth-card', props: { actionHref: link.href } });
    sql.prepare("UPDATE tenant_site_configs SET manifest_json = ? WHERE tenant_id = (SELECT id FROM tenants WHERE slug = 'basenative')")
      .run(JSON.stringify(manifest));
  });
  const body = await readPage(await run('/?host=basenative.com'), 'basenative');
  assert.doesNotMatch(body, /example\.invalid|Outbound action|Consent settings|Owner sign in/);
});

test('stage denies writes, owner probes, private products and docs without dispatching to an upstream', async t => {
  const { env, run } = fixture(t);
  assert.equal((await run('/healthz')).status, 200);
  for (const origin of ['https://private.basenative.com', 'https://greenput.com']) {
    assert.equal((await run(origin + '/?host=greenput.com')).status, 403);
  }
  for (const method of ['POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']) {
    assert.equal((await run('/api/lead?host=greenput.com', method)).status, 403);
  }
  for (const name of ['owner.internal', 'hub.internal']) {
    assert.equal((await run('https://' + name + '/internal/owner-session')).status, 403);
  }
  assert.equal(env.DB.prepare.mock.callCount(), 0);
  for (const mode of [undefined, 'false', '1', 'TRUE', 'true']) {
    env.ALLOW_PREVIEW_HOST = mode;
    if (mode !== 'true') assert.equal((await run('/?host=greenput.com')).status, 403);
    for (const name of ['unrelated.workers.dev', 'unrelated.workers.dev.']) {
      assert.equal((await run('https://' + name + '/?host=greenput.com')).status, 404);
    }
  }
  assert.equal(env.DB.prepare.mock.callCount(), 0);
  for (const path of ['/docs?host=private.basenative.com', '/playground/?host=private.basenative.com',
    '/owner?host=private.t4bs.com', '/owner/leads?host=private.pendingbusiness.com',
    '/?host=private.greenput.com', '/?host=unknown.example', '/?host=admin.greenput.com',
    '/?host=app.greenput.com', '/?host=owner.internal', '/?host=greenput.com&host=private.basenative.com',
    '/app', '/login', '/leads', '/pm', '/cookie-settings', '/api/preferences', '/preview']) {
    const response = await run(path);
    assert.ok([403, 404].includes(response.status), path + ' ' + response.status);
    assert.equal(response.headers.get('location'), null);
    assert.equal(response.headers.get('set-cookie'), null);
  }
  delete env.DB;
  assert.equal((await run('/')).status, 503);
  assert.equal((await run('/?host=basenative.com')).status, 503);
});

test('the ordinary site keeps its production redirects, signup and host resolution', async t => {
  const { env, run } = fixture(t);
  delete env.ALLOW_PREVIEW_HOST;
  const home = await run('https://greenput.com/?host=warrenmd.com');
  assert.equal(home.status, 200);
  assert.equal(home.headers.get('x-greenput-tenant'), 'greenput');
  assert.match(await home.text(), /<form\b/);
  for (const alias of ['www.warrenmd.com', 'warrenmd.greenput.com']) {
    const response = await run('https://' + alias + '/privacy');
    assert.equal(response.status, 301);
    assert.equal(response.headers.get('location'), 'https://warrenmd.com/privacy');
  }
});

test('unpublished, mismatched or unavailable records cannot substitute a different tenant', async t => {
  const { run, env } = fixture(t, sql => {
    sql.exec("UPDATE tenant_site_configs SET status = 'draft' WHERE tenant_id = (SELECT id FROM tenants WHERE slug = 'greenput')");
    sql.exec("UPDATE tenants SET slug = 'wrong' WHERE slug = 'hipowerinc'");
  });
  assert.equal((await run('/')).status, 404);
  assert.equal((await run('/?host=hipowerinc.com')).status, 404);
  env.DB = { prepare() { throw new Error('Local diagnostic'); } };
  const unavailable = await run('/');
  assert.equal(unavailable.status, 503);
  assert.doesNotMatch(await unavailable.text(), /Local diagnostic/);
});
