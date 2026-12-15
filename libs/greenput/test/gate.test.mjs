import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createTenant as createSite } from '../src/tenant.js';
import { createPrivateGate, originUpstream, serviceUpstream } from '@duganlabs/basenative/auth/gate';
import { signOwnerSession, OWNER_SESSION_COOKIE } from '@duganlabs/basenative/auth/webauthn';

const content = { name: 'Demo', domain: 'demo.com', source: 'demo', status: 'coming-soon', headline: 'Hello', idea: 'An idea.', theme: { accent: '#112233' } };
const env = { OWNER_AUTH_SECRET: 'unit-test-secret-value-1234567890', OWNER_EMAILS: 'owner@example.org', LEADS: { fetch: async () => new Response('{}') } };

function gate(calls = []) {
  const upstream = async (request) => {
    calls.push({ url: request.url, cookie: request.headers.get('cookie') });
    return new Response('SECRET DOCS', { headers: { 'cache-control': 'public, max-age=60' } });
  };
  return createPrivateGate(createSite(content), { domain: 'demo.com', upstream });
}
const get = (host, path, init) => new Request(`https://${host}${path}`, init);

test('private host without a session: redirects navigations to /login and never calls upstream', async () => {
  const calls = [];
  const g = gate(calls);
  for (const path of ['/', '/docs/', '/anything.js']) {
    const res = await g.fetch(get('private.demo.com', path), env);
    assert.equal(res.status, 302, path);
    assert.equal(res.headers.get('location'), '/login');
  }
  const post = await g.fetch(get('private.demo.com', '/x', { method: 'POST', body: 'a' }), env);
  assert.equal(post.status, 403);
  assert.equal(calls.length, 0);
});

test('private host fails closed when owner auth is not configured', async () => {
  const calls = [];
  const res = await gate(calls).fetch(get('private.demo.com', '/'), { LEADS: env.LEADS });
  assert.equal(res.status, 403);
  assert.equal(calls.length, 0);
});

test('forged, tampered, and non-owner sessions are denied', async () => {
  const calls = [];
  const g = gate(calls);
  const good = await signOwnerSession('owner@example.org', env.OWNER_AUTH_SECRET);
  const other = await signOwnerSession('intruder@example.org', env.OWNER_AUTH_SECRET);
  const wrongKey = await signOwnerSession('owner@example.org', 'another-secret-another-secret-123456');
  for (const t of [other, wrongKey, good.slice(0, -2) + 'xx', 'garbage']) {
    const res = await g.fetch(get('private.demo.com', '/', { headers: { cookie: `${OWNER_SESSION_COOKIE}=${t}` } }), env);
    assert.notEqual(res.status, 200);
  }
  assert.equal(calls.length, 0);
});

test('valid owner session is proxied; cookie is stripped and caching is private', async () => {
  const calls = [];
  const token = await signOwnerSession('owner@example.org', env.OWNER_AUTH_SECRET);
  const res = await gate(calls).fetch(get('private.demo.com', '/docs/?a=1', { headers: { cookie: `${OWNER_SESSION_COOKIE}=${token}; x=1` } }), env);
  assert.equal(res.status, 200);
  assert.equal(await res.text(), 'SECRET DOCS');
  assert.equal(calls.length, 1);
});

test('auth surface on the private host is served by the shared site (login, owner-setup, passkey API)', async () => {
  const g = gate();
  for (const path of ['/login', '/owner-setup', '/healthz']) {
    const res = await g.fetch(get('private.demo.com', path), env);
    assert.equal(res.status, 200, path);
  }
  const opts = await g.fetch(get('private.demo.com', '/api/auth/login/options', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' }), env);
  assert.notEqual(opts.status, 404);
  const app = await g.fetch(get('private.demo.com', '/app/leads'), env);
  assert.equal(app.status, 301);
  assert.equal(app.headers.get('location'), '/leads');
  assert.equal((await g.fetch(get('private.demo.com', '/leads.csv'), env)).status, 403);
});

test('apex host is untouched by the gate', async () => {
  const calls = [];
  const res = await gate(calls).fetch(get('demo.com', '/'), env);
  assert.equal(res.status, 200);
  assert.match(await res.text(), /Hello/);
  assert.equal(calls.length, 0);
});

test('originUpstream strips credentials, rewrites redirects, and drops set-cookie', async () => {
  const realFetch = globalThis.fetch;
  let seen;
  globalThis.fetch = async (target, init) => {
    seen = { target: String(target), headers: init.headers };
    return new Response(null, { status: 301, headers: { location: 'https://docs.example.pages.dev/docs/', 'set-cookie': 'a=b' } });
  };
  try {
    const up = originUpstream('https://docs.example.pages.dev');
    const res = await up(get('private.demo.com', '/docs?x=1', { headers: { cookie: 'dl_owner_session=abc', authorization: 'Bearer x', 'cf-access-jwt-assertion': 'j' } }));
    assert.equal(seen.target, 'https://docs.example.pages.dev/docs?x=1');
    assert.equal(seen.headers.get('cookie'), null);
    assert.equal(seen.headers.get('authorization'), null);
    assert.equal(seen.headers.get('cf-access-jwt-assertion'), null);
    assert.equal(res.headers.get('location'), 'https://private.demo.com/docs/');
    assert.equal(res.headers.get('set-cookie'), null);
    assert.equal(res.headers.get('cache-control'), 'private, no-cache');
  } finally {
    globalThis.fetch = realFetch;
  }
});

test('createPrivateGate requires a domain and an upstream', () => {
  assert.throws(() => createPrivateGate(createSite(content), {}));
});

test('env.PRIVATE_HOST gates a workers.dev staging host the same way', async () => {
  const calls = [];
  const g = gate(calls);
  const e = { ...env, PRIVATE_HOST: 'stage.example.workers.dev' };
  const res = await g.fetch(get('stage.example.workers.dev', '/docs/'), e);
  assert.equal(res.status, 302);
  assert.equal(calls.length, 0);
  assert.equal((await g.fetch(get('stage.example.workers.dev', '/login'), e)).status, 200);
});

test('serviceUpstream: owner session reaches the bound Worker with credentials stripped; no session never does', async () => {
  const seen = [];
  const UPSTREAM = {
    fetch: async (req) => {
      seen.push({ url: req.url, cookie: req.headers.get('cookie'), auth: req.headers.get('authorization') });
      return new Response('LEGACY', { headers: { 'set-cookie': 'x=1', 'cache-control': 'public' } });
    },
  };
  const g = createPrivateGate(createSite(content), { domain: 'demo.com', upstream: serviceUpstream('UPSTREAM') });
  const e = { ...env, UPSTREAM };
  assert.equal((await g.fetch(get('private.demo.com', '/pricing'), e)).status, 302);
  assert.equal(seen.length, 0);
  const token = await signOwnerSession('owner@example.org', env.OWNER_AUTH_SECRET);
  const res = await g.fetch(get('private.demo.com', '/pricing', { headers: { cookie: `${OWNER_SESSION_COOKIE}=${token}`, authorization: 'Bearer z' } }), e);
  assert.equal(await res.text(), 'LEGACY');
  assert.equal(seen.length, 1);
  assert.equal(seen[0].url, 'https://private.demo.com/pricing');
  assert.equal(seen[0].cookie, null);
  assert.equal(seen[0].auth, null);
  assert.equal(res.headers.get('set-cookie'), null);
  assert.equal(res.headers.get('cache-control'), 'private, no-cache');
  const missing = await serviceUpstream('NOPE')(get('private.demo.com', '/'), {});
  assert.equal(missing.status, 502);
});

test('owner UI: hub shows signup stats, leads rows carry mobile labels, login names the private host', async () => {
  const site = createSite(content);
  const leads = { fetch: async () => new Response(JSON.stringify({ leads: [{ email: 'a@b.co', name: null, interest: null, source: 'demo', created_at: '2026-12-01T10:00:00.000Z' }], stats: { total: 9, last7: 4, last1: 2, sources: 1 }, sourceList: ['demo'] })) };
  const dev = { ...env, LEADS: leads, DEV_ACCESS_EMAIL: 'owner@example.org' };
  const hub = await (await site.fetch(new Request('http://localhost/'), dev)).text();
  assert.match(hub, /Total signups<\/dt><dd>9</);
  assert.match(hub, /Last 7 days<\/dt><dd>4</);
  assert.match(hub, /Last 24 hours<\/dt><dd>2</);
  const list = await (await site.fetch(new Request('http://localhost/leads'), dev)).text();
  for (const label of ['Email', 'Name', 'Interested in', 'Site', 'Signed up']) assert.match(list, new RegExp(`data-label="${label}"`));
  const priv = await (await site.fetch(new Request('https://private.demo.com/login'), env)).text();
  assert.match(priv, /continue to private\.demo\.com\./);
  const apex = await site.fetch(new Request('https://demo.com/login'), env);
  assert.equal(apex.status, 301);
  assert.equal(apex.headers.get('location'), 'https://private.demo.com/login');
});

test('signed-in owner reaches the legacy site at its own paths and its home at /site; the hub keeps /', async () => {
  const calls = [];
  const g = gate(calls);
  const LEADS = { fetch: async () => new Response(JSON.stringify({ leads: [], stats: { total: 0, last7: 0, last1: 0 } })) };
  const owner = { ...env, LEADS, PRIVATE_HOST: 'localhost', DEV_ACCESS_EMAIL: 'dev@example.com' };
  const site = await g.fetch(new Request('http://localhost/site?x=1'), owner);
  assert.equal(await site.text(), 'SECRET DOCS');
  assert.equal(new URL(calls[0].url).pathname, '/');
  assert.equal(new URL(calls[0].url).search, '?x=1');
  await g.fetch(new Request('http://localhost/docs/intro'), owner);
  assert.equal(new URL(calls[1].url).pathname, '/docs/intro');
  const hubRes = await g.fetch(new Request('http://localhost/'), owner);
  assert.match(await hubRes.text(), /Welcome back/);
  assert.equal(calls.length, 2, 'the hub is served by the owner site, not the upstream');
});

test('sitePaths hands the owner-only lead form and its intake to the site, not the upstream', async () => {
  const { PRIVATE_FORM_SITE_PATHS } = await import('@duganlabs/basenative/auth/gate');
  const calls = [];
  const upstream = async (request) => { calls.push(request.url); return new Response('UP'); };
  const pilot = { ...content, form: false, privateForm: true, leadForm: { fields: ['name'], services: [] } };
  const cookie = `${OWNER_SESSION_COOKIE}=${await signOwnerSession('owner@example.org', env.OWNER_AUTH_SECRET)}`;
  const withPaths = createPrivateGate(createSite(pilot), { domain: 'demo.com', upstream, sitePaths: PRIVATE_FORM_SITE_PATHS });
  const page = await withPaths.fetch(get('private.demo.com', '/lead-form', { headers: { cookie } }), { ...env, TURNSTILE_SITE_KEY: 'k' });
  assert.equal(page.status, 200);
  assert.match(await page.text(), /id="lead"/);
  assert.equal((await withPaths.fetch(get('private.demo.com', '/lead-form'), env)).headers.get('location'), '/login');
  assert.equal(calls.length, 0);
  const without = createPrivateGate(createSite(pilot), { domain: 'demo.com', upstream });
  await without.fetch(get('private.demo.com', '/lead-form', { headers: { cookie } }), env);
  assert.equal(calls.length, 1, 'without sitePaths the path still goes to the upstream (other sites unchanged)');
});
