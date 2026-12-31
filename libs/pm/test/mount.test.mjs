import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { signOwnerSession, OWNER_SESSION_COOKIE } from '../../basenative/src/auth/webauthn.js';
import { CSS } from '../../basenative/src/styles.js';
import { mountPmBoard, pmLoginLocation } from '../src/mount.js';
import { PM_CSS } from '../src/page.js';
import { loadPm } from '../src/model.js';
import { product, board, brief } from './fixtures.mjs';
import { transition } from '../src/fsm.js';
import { appDir } from '../../../tools/deploy/app-dir.mjs';

const content = { name: 'Demo', domain: 'demo.com', source: 'demo', status: 'coming-soon', headline: 'Hello', idea: 'An idea.', theme: { accent: '#2255aa' } };
const env = {
  OWNER_AUTH_SECRET: 'unit-test-secret-value-1234567890',
  OWNER_EMAILS: 'owner@example.org',
  LEADS: { fetch: async () => new Response(JSON.stringify({ leads: [], stats: { total: 3, last7: 1, last1: 0, sources: 0 }, sourceList: [] })) },
};
const pm = loadPm({ app: 'demo', product, board, briefs: { 'F1-thing.md': brief } });
const cookie = async () => `${OWNER_SESSION_COOKIE}=${await signOwnerSession('owner@example.org', env.OWNER_AUTH_SECRET)}`;

function worker({ calls, ...opts } = { calls: [] }) {
  const next = async (request) => { calls.push(request.url); return new Response('UPSTREAM'); };
  return mountPmBoard({ content, pm, next, ...opts });
}

test('pmLoginLocation keeps a same-origin return path and drops open redirects', () => {
  assert.equal(pmLoginLocation('/login', '/pm', ''), '/login?next=%2Fpm');
  assert.equal(pmLoginLocation('/owner/login', '/owner/pm', '?x=1'), '/owner/login?next=%2Fowner%2Fpm%3Fx%3D1');
  assert.equal(pmLoginLocation('/login', '//evil.example', ''), '/login');
  assert.equal(pmLoginLocation('/login', '/\\evil', ''), '/login');
  assert.equal(pmLoginLocation('/login', '/pm/%2F%2Fevil.example', ''), '/login');
});

test('createSite-only mount: /pm is owner-only, apex is not the board, hub links to it', async () => {
  const calls = [];
  const app = worker({ calls });
  for (const path of ['/pm', '/pm.json', '/pm/briefs/F1']) {
    const res = await app.fetch(new Request(`https://private.demo.com${path}`), env);
    assert.equal(res.status, 302, path);
    assert.equal(res.headers.get('location'), `/login?next=${encodeURIComponent(path)}`);
  }
  const post = await app.fetch(new Request('https://private.demo.com/pm', { method: 'POST', body: 'x' }), env);
  assert.equal(post.status, 403);
  const apex = await app.fetch(new Request('https://demo.com/pm'), env);
  assert.notEqual(apex.status, 200);
  const landing = await app.fetch(new Request('https://demo.com/'), env);
  assert.equal(landing.status, 200);
  assert.match(await landing.text(), /Hello/);
  const login = await app.fetch(new Request('https://private.demo.com/login'), env);
  assert.equal(login.status, 200);
  assert.equal(calls.length, 0, 'no upstream fetch without a session');

  const c = await cookie();
  const boardRes = await app.fetch(new Request('https://private.demo.com/pm', { headers: { cookie: c } }), env);
  assert.equal(boardRes.status, 200);
  assert.equal(boardRes.headers.get('cache-control'), 'private, no-store');
  assert.equal(boardRes.headers.get('x-robots-tag'), 'noindex, nofollow');
  const html = await boardRes.text();
  assert.match(html, /<meta name="robots" content="noindex, nofollow">/);
  assert.match(html, /<h1>Product board<\/h1>/);
  assert.match(html, /<span class="pri pri-none">none<\/span>/);
  assert.match(html, /<span class="epic">Epic none<\/span>/);
  assert.match(html, /<span class="owner">Owner TPM<\/span>/);
  assert.match(html, /<span class="owner">Owner SEM<\/span>/);
  assert.match(html, /<span class="st st-accepted">Accepted<\/span>/);
  assert.match(html, /<span class="st st-review">In review<\/span>/);
  assert.doesNotMatch(html, / style="/);
  for (const col of ['Backlog', 'Ready', 'In Progress', 'Review', 'Done']) assert.match(html, new RegExp(`<span>${col}</span>`));
  assert.match(html, /<p class="lane">TPM<\/p>/);
  assert.match(html, /<p class="lane">SEM<\/p>/);

  const json = await app.fetch(new Request('https://private.demo.com/pm.json', { headers: { cookie: c } }), env);
  assert.equal((await json.json()).app, 'demo');
  const other = await app.fetch(new Request('https://private.demo.com/docs', { headers: { cookie: c } }), env);
  assert.equal(await other.text(), 'UPSTREAM');
  assert.deepEqual(calls, ['https://private.demo.com/docs']);

  const hub = await app.fetch(new Request('https://private.demo.com/', { headers: { cookie: c } }), env);
  assert.equal(hub.status, 200);
  const hubHtml = await hub.text();
  assert.match(hubHtml, /href="\/pm"/);
  assert.match(hubHtml, /Product &amp; project/);
  const leads = await app.fetch(new Request('https://private.demo.com/leads', { headers: { cookie: c } }), env);
  assert.equal(leads.status, 200);
});

test('an app with no cards shows one sentence and a portfolio link', async () => {
  const empty = structuredClone(pm);
  empty.project.backlog = [];
  const app = mountPmBoard({ content, pm: empty });
  const res = await app.fetch(new Request('https://private.demo.com/pm', { headers: { cookie: await cookie() } }), env);
  const html = await res.text();
  assert.match(html, /This app has no cards yet\./);
  assert.match(html, /<a href="https:\/\/private\.duganlabs\.com\/pm">Open the portfolio<\/a>/);
  assert.doesNotMatch(html, /<div class="board"/);
});

test('priority chip is text plus a token color, including a brief priority', async () => {
  const tagged = structuredClone(pm);
  tagged.project.backlog.find((t) => t.id === 'T1').props.epic = 'E1';
  tagged.briefs[0].props.priority = 'P1';
  const app = mountPmBoard({ content, pm: tagged });
  const html = await (await app.fetch(new Request('https://private.demo.com/pm', { headers: { cookie: await cookie() } }), env)).text();
  assert.match(html, /<span class="epic">Epic E1<\/span><span class="pri pri-p1">P1<\/span><span class="owner">Owner TPM<\/span>/);
  assert.match(PM_CSS, /\.pm \.pri-p1\{color:var\(--accent-strong/);
});

test('the server-rendered board links to each lane and keeps inactive filters hidden', async () => {
  const app = worker();
  const html = await (await app.fetch(new Request('https://private.demo.com/pm', { headers: { cookie: await cookie() } }), env)).text();
  assert.match(html, /<pm-filter for="board"[^>]* hidden>/);
  assert.match(html, /<nav class="nav-links" aria-label="Board columns">/);
  for (const id of ['Backlog', 'Ready', 'InProgress', 'Review', 'Done']) {
    assert.ok(html.includes('href="#col-' + id + '"'));
    assert.ok(html.includes('<h3 id="col-' + id + '" tabindex="-1">'));
  }
});

test('chip text colors clear WCAG AA on the coming-soon surfaces', () => {
  const light = /:root\{([^}]+)\}/.exec(CSS)[1];
  const dark = /prefers-color-scheme:dark\)\{:root\{([^}]+)\}/.exec(CSS)[1];
  const hex = (block, name) => new RegExp(`${name}:(#[0-9a-fA-F]{6})`).exec(block)[1];
  const lum = (h) => {
    const n = parseInt(h.slice(1), 16);
    const lin = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => {
      const s = c / 255;
      return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
  };
  const ratio = (a, b) => {
    const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
  };
  const pairs = [
    [hex(light, '--fg'), hex(light, '--surface')],
    [hex(light, '--muted'), hex(light, '--surface')],
    [hex(light, '--err'), hex(light, '--surface')],
    [hex(light, '--ok'), hex(light, '--surface')],
    [hex(dark, '--fg'), hex(dark, '--surface')],
    [hex(dark, '--muted'), hex(dark, '--surface')],
    [hex(dark, '--err'), hex(dark, '--surface')],
    [hex(dark, '--ok'), hex(dark, '--surface')],
  ];
  for (const [fg, bg] of pairs) assert.ok(ratio(fg, bg) >= 4.5, `${fg} on ${bg} is ${ratio(fg, bg).toFixed(2)}`);
});

test('greenput shape: pmUpstream is ahead of the legacy upstream', async () => {
  const calls = [];
  const app = worker({ calls });
  const c = await cookie();
  assert.equal(calls.length, 0);
  const pmRes = await app.fetch(new Request('https://private.demo.com/pm', { headers: { cookie: c } }), env);
  assert.equal(pmRes.status, 200);
  assert.equal(calls.length, 0);
  const rest = await app.fetch(new Request('https://private.demo.com/pricing', { headers: { cookie: c } }), env);
  assert.equal(await rest.text(), 'UPSTREAM');
  const loggedOut = await app.fetch(new Request('https://private.demo.com/pricing'), env);
  assert.equal(loggedOut.status, 302);
  assert.equal(loggedOut.headers.get('location'), '/login');
  assert.deepEqual(calls, ['https://private.demo.com/pricing']);
});

test('ownerMount: board is /owner/pm, apex 301s, the product path is unchanged', async () => {
  const app = mountPmBoard({ content, pm, siteOptions: { ownerMount: '/owner' }, links: [{ href: '/', icon: 'layers', title: 'The product', text: 'Unchanged' }] });
  const apex = await app.fetch(new Request('https://demo.com/owner/pm'), env);
  assert.equal(apex.status, 301);
  assert.equal(apex.headers.get('location'), 'https://private.demo.com/owner/pm');
  const apexJson = await app.fetch(new Request('https://demo.com/owner/pm.json'), env);
  assert.equal(apexJson.status, 301);
  const productPath = await app.fetch(new Request('https://private.demo.com/'), env);
  assert.equal(productPath.status, 200);
  assert.doesNotMatch(await productPath.text(), /<h1>Product board<\/h1>/);
  const signedOut = await app.fetch(new Request('https://private.demo.com/owner/pm'), env);
  assert.equal(signedOut.status, 302);
  assert.equal(signedOut.headers.get('location'), '/owner/login?next=%2Fowner%2Fpm');
  const briefOut = await app.fetch(new Request('https://private.demo.com/owner/pm/briefs/F1'), env);
  assert.equal(briefOut.headers.get('location'), '/owner/login?next=%2Fowner%2Fpm%2Fbriefs%2FF1');
  const c = await cookie();
  const boardRes = await app.fetch(new Request('https://private.demo.com/owner/pm', { headers: { cookie: c } }), env);
  assert.equal(boardRes.status, 200);
  const html = await boardRes.text();
  assert.match(html, /href="\/owner\/pm\/briefs\/F1"/);
  assert.match(html, /href="\/owner">Hub<\/a>/);
  assert.match(html, /href="\/owner\/logout">Sign out<\/a>/);
  const hub = await app.fetch(new Request('https://private.demo.com/owner', { headers: { cookie: c } }), env);
  assert.equal(hub.status, 200);
  assert.match(await hub.text(), /href="\/owner\/pm"/);
  const moved = await app.fetch(new Request('https://demo.com/app'), env);
  assert.equal(moved.status, 301);
  assert.equal(moved.headers.get('location'), 'https://private.demo.com/owner');
});

test('sign-in page script accepts only a same-origin next path', async () => {
  const app = worker({ calls: [] });
  const login = await app.fetch(new Request('https://private.demo.com/login?next=/pm'), env);
  const html = await login.text();
  const script = /<script nonce="[^"]+">([\s\S]*?)<\/script>/.exec(html)[1];
  assert.doesNotThrow(() => new Function(script));
  assert.match(script, /URLSearchParams\(location\.search\)\.get\('next'\)/);
  assert.match(script, /back\(\)\|\|v\.redirect/);
  const back = new Function(`return ${/const back=(\(\)=>\{.*?\};)/.exec(script)[1]}`)();
  const restore = globalThis.location;
  const set = (search) => { globalThis.location = { search }; };
  set('?next=/pm');
  assert.equal(back(), '/pm');
  set('?next=/owner/pm/briefs/F1');
  assert.equal(back(), '/owner/pm/briefs/F1');
  set('?next=https://evil.example');
  assert.equal(back(), '');
  set('?next=//evil.example');
  assert.equal(back(), '');
  set('?next=/%2f%2fevil.example');
  assert.equal(back(), '');
  globalThis.location = restore;
});

test('each domain worker is wired once on gp-tenant-site, and duganlabs does not mount a second board', () => {
  const all = ['basenative', 'boxsized', 'duganlabs', 'greenput', 'hipowerinc', 'pendingbusiness', 't4bs', 'theduganhouse', 'visitnorthwood', 'warrendugan', 'warrenmd'];
  const upstream = ['greenput', 'warrendugan'];
  const mounted = ['pendingbusiness', 't4bs'];
  const tenantWrangler = readFileSync('services/tenant-site/wrangler.toml', 'utf8');
  const privateHosts = readFileSync('services/tenant-site/src/private-hosts.js', 'utf8');
  for (const app of all) {
    const domain = JSON.parse(readFileSync(`${appDir(app)}/content.json`, 'utf8')).domain;
    assert.ok(tenantWrangler.includes(`private.${domain}`), `${app} routed on gp-tenant-site`);
  }
  assert.equal((privateHosts.match(/mountPmBoard\(/g) ?? []).length, 10, '10 non-duganlabs domains mountPmBoard once');
  assert.equal((privateHosts.match(/pmUpstream\(/g) ?? []).length, 0);
  for (const app of upstream) {
    assert.match(privateHosts, new RegExp(`UPSTREAM_${app.toUpperCase()}`), app);
  }
  for (const app of mounted) {
    assert.match(privateHosts, new RegExp(`${app}:\\s*\\(siteIconMode\\)\\s*=>[\\s\\S]*?ownerMount: '/owner'`), app);
  }
  assert.match(privateHosts, /duganlabs: \(siteIconMode\) => createPrivateGate\(/);
  assert.match(privateHosts, /serviceUpstream\('UPSTREAM_DUGANLABS'\)/);
});

test('sem can move a Ready card to Review only through In Progress', () => {
  const card = { id: 'T6', kind: 'task', status: 'accepted', props: {} };
  assert.throws(() => transition(card, 'review', { role: 'sem' }), /accepted -> review is not a lifecycle move/);
  const started = transition(card, 'in_progress', { role: 'sem', note: 'wiring /pm' });
  const reviewing = transition(started, 'review', { role: 'sem', note: 'pr opened' });
  assert.equal(reviewing.status, 'review');
  assert.throws(() => transition(card, 'in_progress', { role: 'tpm' }), /tpm may not move an item to in_progress/);
});

test('privateForm site: the board mount serves /lead-form and its intake from the site on the private host, not the upstream', async () => {
  const calls = [];
  const pilot = { ...content, form: false, privateForm: true, leadForm: { fields: ['name', 'phone'], services: [] } };
  const app = mountPmBoard({ content: pilot, pm, next: async (request) => { calls.push(request.url); return new Response('UPSTREAM'); } });
  const e = { ...env, TURNSTILE_SITE_KEY: 'k' };
  const page = await app.fetch(new Request('https://private.demo.com/lead-form', { headers: { cookie: await cookie() } }), e);
  assert.equal(page.status, 200);
  assert.match(await page.text(), /id="lead"/);
  const anon = await app.fetch(new Request('https://private.demo.com/api/lead', { method: 'POST', body: new FormData() }), e);
  assert.equal(anon.status, 401);
  assert.equal((await app.fetch(new Request('https://demo.com/api/lead', { method: 'POST', body: new FormData() }), e)).status, 404);
  assert.deepEqual(calls, []);
});

test('createSite option: the board composes with a host site factory (GreenPut createTenant on hipowerinc)', async () => {
  const seen = [];
  const factory = (c, assets, options) => {
    seen.push({ domain: c.domain, links: options.links.map((l) => l.href) });
    return { fetch: async () => new Response('HOST SITE') };
  };
  const app = mountPmBoard({ content, pm, createSite: factory });
  assert.deepEqual(seen, [{ domain: 'demo.com', links: ['/pm'] }]);
  assert.equal(await (await app.fetch(new Request('https://demo.com/'), env)).text(), 'HOST SITE');
  const signedOut = await app.fetch(new Request('https://private.demo.com/pm'), env);
  assert.equal(signedOut.status, 302);
  const board = await app.fetch(new Request('https://private.demo.com/pm', { headers: { cookie: await cookie() } }), env);
  assert.equal(board.status, 200);
  assert.doesNotMatch(await board.text(), /HOST SITE/);
});
