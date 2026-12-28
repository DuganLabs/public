// greenput T30 / brief F6: Admin page on private.greenput.com behind BaseNative owner passkey gate.
import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { signOwnerSession, OWNER_SESSION_COOKIE } from '../../basenative/src/auth/webauthn.js';
import { RECORDS_CSS } from '@duganlabs/basenative/records';
import { ADMIN_CSS, ADMIN_JS, resolveAdminApiOrigin } from '../src/admin.js';

registerHooks({
  resolve(specifier, context, next) {
    const r = next(specifier, context);
    return r.url.endsWith('.json') ? { ...r, importAttributes: { type: 'json' } } : r;
  },
});

const { getPrivateHandler } = await import('../../../services/tenant-site/src/private-hosts.js');
const worker = getPrivateHandler('greenput');

const baseEnv = (upstreamCalls = []) => ({
  TURNSTILE_SITE_KEY: '1x00000000000000000000AA',
  OWNER_AUTH_SECRET: 'unit-test-admin-secret-0123456789',
  OWNER_EMAILS: 'owner@example.org',
  TEST_OWNER_EMAILS: 'svc-test-owner@example.org',
  LEADS: { fetch: async () => new Response(JSON.stringify({ leads: [], stats: { total: 0, last7: 0, last1: 0, sources: 0 }, sourceList: [] }), { headers: { 'content-type': 'application/json' } }) },
  UPSTREAM_GREENPUT: { fetch: async (req) => { upstreamCalls.push(req.url); return new Response('LEGACY'); } },
});

const ctx = { waitUntil() {}, passThroughOnException() {} };
const ownerCookie = async (env) => `${OWNER_SESSION_COOKIE}=${await signOwnerSession('owner@example.org', env.OWNER_AUTH_SECRET)}`;
const readerCookie = async (env) => `${OWNER_SESSION_COOKIE}=${await signOwnerSession('svc-test-owner@example.org', env.OWNER_AUTH_SECRET)}`;

test('signed-out /admin redirects 302 to /login?next=%2Fadmin, POST is 403, apex never serves it, UPSTREAM untouched', async () => {
  const upstreamCalls = [];
  const env = baseEnv(upstreamCalls);

  const getRes = await worker.fetch(new Request('https://private.greenput.com/admin', { redirect: 'manual' }), env, ctx);
  assert.equal(getRes.status, 302);
  assert.equal(getRes.headers.get('location'), '/login?next=%2Fadmin');

  const postRes = await worker.fetch(new Request('https://private.greenput.com/admin', { method: 'POST' }), env, ctx);
  assert.equal(postRes.status, 403);

  const uncfg = await worker.fetch(new Request('https://private.greenput.com/admin'), {}, ctx);
  assert.equal(uncfg.status, 403);

  const apex = await worker.fetch(new Request('https://greenput.com/admin'), env, ctx);
  assert.notEqual(apex.status, 200, 'apex never serves /admin');
  assert.doesNotMatch(await apex.text(), /id="sec-metrics"/);

  assert.equal(upstreamCalls.length, 0);
});

test('signed-in owner sees Admin link on hub and full /admin console with strict CSP, noindex, no-store, 5 sections', async () => {
  const upstreamCalls = [];
  const env = baseEnv(upstreamCalls);
  const c = await ownerCookie(env);

  const hubRes = await worker.fetch(new Request('https://private.greenput.com/', { headers: { cookie: c } }), env, ctx);
  assert.equal(hubRes.status, 200);
  const hubHtml = await hubRes.text();
  assert.match(hubHtml, /href="\/admin"/);
  assert.match(hubHtml, />Admin</);

  const res = await worker.fetch(new Request('https://private.greenput.com/admin', { headers: { cookie: c } }), env, ctx);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('cache-control'), 'private, no-store');
  assert.equal(res.headers.get('x-robots-tag'), 'noindex, nofollow');
  const csp = res.headers.get('content-security-policy');
  assert.match(csp, /default-src 'none'/);
  assert.match(csp, /connect-src 'self' https:\/\/api\.greenput\.com/);
  const nonce = /script-src 'nonce-([^']+)'/.exec(csp)[1];

  const html = await res.text();
  assert.match(html, /<meta name="robots" content="noindex, nofollow">/);
  assert.match(html, /<h1>Admin<\/h1>/);
  assert.match(html, /data-api-origin="https:\/\/api\.greenput\.com"/);
  assert.match(html, /data-can-write="true"/);
  assert.match(csp, /font-src 'self'/);
  assert.match(html, /<footer[^>]*>[\s\S]*data-bn="appearance"/);
  assert.match(html, /href="https:\/\/app\.greenput\.com\/login"/);
  assert.match(html, /href="https:\/\/app\.greenput\.com\/portal\/login"/);
  assert.doesNotMatch(html, /href="https:\/\/admin\./);
  const directory = html.match(/<nav data-bn="directory"[\s\S]*?<\/nav>/)?.[0] || '';
  const targets = [...directory.matchAll(/<a [^>]*href="([^"]+)"/g)].map(match => match[1]);
  const domains = ['duganlabs', 'basenative', 'boxsized', 'greenput', 'hipowerinc', 'pendingbusiness',
    't4bs', 'theduganhouse', 'visitnorthwood', 'warrendugan', 'warrenmd'];
  assert.deepEqual(targets.sort(), domains.map(site =>
    'https://private.' + site + '.com/' + (['pendingbusiness', 't4bs'].includes(site) ? 'owner' : '')).sort());
  for (const site of domains) {
    const target = targets.find(link => link.startsWith('https://private.' + site + '.com/'));
    const res = await getPrivateHandler(site).fetch(new Request(target), env, ctx);
    assert.equal(res.status, 302, site + ' retains its own login gate');
    assert.equal(new URL(res.headers.get('location'), target).pathname, new URL(target).pathname.replace(/\/$/, '') + '/login');
  }
  assert.match(html, /<noscript>/);
  assert.match(html, /<dialog id="gp-delete-dialog"/);
  assert.match(html, /<main [^>]*data-bn="records"/);
  assert.match(html, /<dialog [^>]*data-bn="record-dialog"/);
  assert.equal(ADMIN_CSS, RECORDS_CSS);
  assert.ok(html.includes(`<style nonce="${nonce}">${RECORDS_CSS}</style>`));
  assert.ok(html.includes(`<script nonce="${nonce}">`));
  assert.doesNotMatch(html, / style="/, 'strict CSP: no inline style attributes');

  // Verify 5 sections appear in exact required order
  const order = ['sec-metrics', 'sec-workspaces', 'sec-users', 'sec-activity', 'sec-flags'];
  const indices = order.map((id) => html.indexOf(`id="${id}"`));
  for (let i = 0; i < indices.length; i++) assert.ok(indices[i] > 0, `missing ${order[i]}`);
  for (let i = 1; i < indices.length; i++) assert.ok(indices[i] > indices[i - 1], `${order[i]} must follow ${order[i - 1]}`);

  // HEAD returns 200 with empty body; POST returns 405
  const head = await worker.fetch(new Request('https://private.greenput.com/admin', { method: 'HEAD', headers: { cookie: c } }), env, ctx);
  assert.equal(head.status, 200);
  assert.equal(await head.text(), '');
  const post = await worker.fetch(new Request('https://private.greenput.com/admin', { method: 'POST', headers: { cookie: c } }), env, ctx);
  assert.equal(post.status, 405);
  assert.equal(post.headers.get('allow'), 'GET, HEAD');

  assert.equal(upstreamCalls.length, 0);
});

test('svc-test-owner (reader) is strictly read-only on /admin: no delete dialog, data-can-write=false, POST 403', async () => {
  const env = baseEnv();
  const rc = await readerCookie(env);

  const res = await worker.fetch(new Request('https://private.greenput.com/admin', { headers: { cookie: rc } }), env, ctx);
  assert.equal(res.status, 200);
  const html = await res.text();
  assert.match(html, /data-can-write="false"/);
  assert.doesNotMatch(html, /<nav data-bn="directory"|GreenPut portals|https:\/\/app\.greenput\.com/);
  assert.doesNotMatch(html, /<dialog id="gp-delete-dialog"/, 'reader never receives destructive delete dialog');

  const post = await worker.fetch(new Request('https://private.greenput.com/admin', { method: 'POST', headers: { cookie: rc } }), env, ctx);
  assert.equal(post.status, 403);
});

test('CDO design token & a11y invariants: no raw hex colors, reduced motion, focus ring, 401/403 copy', () => {
  assert.doesNotMatch(ADMIN_CSS, /#[0-9a-fA-F]{3,8}\b/, 'DS009: no raw hex colors in ADMIN_CSS');
  assert.match(ADMIN_CSS, /prefers-reduced-motion:reduce/);
  assert.match(ADMIN_CSS, /:focus-visible/);
  assert.match(ADMIN_CSS, /scroll-margin-top/);
  assert.match(ADMIN_JS, /Admin sign-in required/);
  assert.match(ADMIN_JS, /Try again/);
  assert.equal(resolveAdminApiOrigin('private.greenput.com'), 'https://api.greenput.com');
  assert.equal(resolveAdminApiOrigin('dl-greenput-staging.greenput.workers.dev'), 'https://api.greenput.site');
  assert.equal(resolveAdminApiOrigin('private.greenput.com', { GREENPUT_API_URL: 'https://api.example.test/' }), 'https://api.example.test');
});

test('activity preserves API order, UTC dates and explicit unknowns without showing private record fields', async () => {
  const rows = [
    { action: 'paid', created_at: '2026-12-28T00:00:00.123Z', workspace_name: 'East & West', first_name: 'Test', last_name: 'Editor' },
    { action: 'change_order_approved', created_at: '2026-12-28 00:00:00' },
    { action: 'change_order_proposed', created_at: '2026-12-27 23:59:59' },
    { id: 'omitted-record', meta: 'omitted-field', created_at: '2026-02-31T02:00:00Z' },
  ];
  // Render the shipped client with in-memory read responses. The browser
  // suite checks the real table and list semantics, layout and focus.
  const node = tag => ({
    tag, attrs: {}, children: [],
    setAttribute(key, value) { this.attrs[key] = value; },
    appendChild(child) { this.children.push(child); },
    replaceChildren(...children) { this.children = children; },
    addEventListener() {}, contains: () => false,
  });
  const activity = node('div');
  const main = { dataset: { apiOrigin: 'https://example.invalid', canWrite: 'false' },
    querySelectorAll: () => [], querySelector: () => node('nav') };
  const document = {
    querySelector: () => main, createElement: node, createTextNode: text => text,
    getElementById: id => id === 'activity-body' ? activity : id === 'gp-delete-dialog' ? null : node('div'),
  };
  const read = async url => {
    const path = new URL(url).pathname;
    const data = path === '/api/admin/auth/me' ? { user: {} } : path === '/api/admin/activity' ? rows : [];
    return { ok: true, status: 200, json: async () => ({ data }) };
  };
  new Function('document', 'fetch', ADMIN_JS)(document, read);
  await new Promise(resolve => setImmediate(resolve));
  const groups = activity.children.filter(el => el.attrs['data-bn'] === 'grouped-list');
  assert.deepEqual(groups.map(group => group.children[0].textContent), ['Dec 28, 2026 · UTC', 'Dec 27, 2026 · UTC', 'Date unavailable']);
  const entries = groups.flatMap(group => group.children[1].children);
  assert.deepEqual(entries.map(li => li.children[0].children[0].textContent),
    ['Marked paid', 'Change order approved', 'Change order proposed', 'Activity recorded']);
  assert.deepEqual(entries.map(li => li.children[1]?.attrs.datetime), [
    '2026-12-28T00:00:00.123Z', '2026-12-28T00:00:00Z', '2026-12-27T23:59:59Z', undefined,
  ]);
  assert.equal(entries[0].children[0].children[1].textContent, 'East & West · By Test Editor');
  assert.doesNotMatch(JSON.stringify(activity), /omitted-|change_order|2026-02-31/);
});
