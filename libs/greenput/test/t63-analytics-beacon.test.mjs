// duganlabs T63 (brief F35), Route B: the Cloudflare Web Analytics beacon is documented as cookieless, and the
// /confirm/* and /unsubscribe/* token pages never emit it (T23/T31 go-live gate).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createTenant } from '../src/tenant.js';

const ROOT = fileURLToPath(new URL('../../../', import.meta.url));
const TOKEN = '0123456789abcdef0123456789abcdef';
const LINK = 'abcdefghijklmnop.sig';
const BEACON = 'static.cloudflareinsights.com/beacon.min.js';
const base = { name: 'Demo', domain: 'demo.com', source: 'demo', status: 'coming-soon', headline: 'Hello', idea: 'An idea.', theme: { accent: '#112233' } };
const doi = { enabled: true, doubleOptIn: { enabled: true } };
const leads = (reply) => ({ async fetch() { return new Response(JSON.stringify(reply)); } });
const get = (site, path, l = leads({ ok: true, state: 'ready' }), method = 'GET') =>
  site.fetch(new Request('https://demo.com' + path, { method }), { LEADS: l, TURNSTILE_SITE_KEY: 'k' });

const sites = readdirSync(join(ROOT, 'apps'))
  .map((d) => join(ROOT, 'apps', d, 'www', 'content.json'))
  .filter((f) => { try { readFileSync(f); return true; } catch { return false; } })
  .map((f) => JSON.parse(readFileSync(f, 'utf8')))
  .filter((c) => c.analyticsToken);

test('the 8 analyticsToken sites are found (guard: the loop below is not empty)', () => {
  assert.equal(sites.length, 8);
});

test('Route B: public apex pages keep the beacon, and /privacy cites the Cloudflare cookieless source', async () => {
  for (const c of sites) {
    const site = createTenant(c);
    for (const path of ['/', '/privacy']) {
      const r = await get(site, path);
      const body = await r.text();
      assert.ok(body.includes(BEACON), `${c.domain}${path} keeps the beacon`);
      assert.ok(body.includes(`data-cf-beacon='{"token":"${c.analyticsToken}"}'`), `${c.domain}${path} beacon token`);
      assert.match(r.headers.get('content-security-policy'), /static\.cloudflareinsights\.com/, `${c.domain}${path} CSP`);
      assert.equal(r.headers.get('referrer-policy'), 'strict-origin-when-cross-origin', `${c.domain}${path} referrer policy unchanged`);
    }
    const privacy = await (await get(site, '/privacy')).text();
    assert.match(privacy, /does not use cookies or track you across sites/);
    assert.ok(privacy.includes('Cloudflare Web Analytics does not use any client-side state, such as cookies or localStorage, to collect usage metrics.'), `${c.domain} privacy quotes Cloudflare`);
    assert.ok(privacy.includes('href="https://www.cloudflare.com/web-analytics/"'), `${c.domain} privacy links the source`);
  }
});

test('a site without analyticsToken shows no beacon and no analytics claim on /privacy', async () => {
  const r = await get(createTenant({ ...base, signup: doi }), '/privacy');
  const body = await r.text();
  assert.doesNotMatch(body, /cloudflareinsights|client-side state/);
});

test('/confirm/* and /unsubscribe/* never emit the beacon or allow it in the CSP, even with analyticsToken', async () => {
  const site = createTenant({ ...base, analyticsToken: TOKEN, signup: doi });
  const cases = [
    ['/confirm/' + LINK, 'GET', { ok: true }],
    ['/confirm/' + LINK, 'POST', { ok: true, state: 'confirmed' }],
    ['/confirm/' + LINK, 'GET', { ok: false, code: 'expired' }],
    ['/confirm/' + LINK, 'GET', { ok: false, code: 'invalid' }],
    ['/confirm/' + LINK + '/resend', 'POST', { ok: false, code: 'expired' }],
    ['/confirm/' + LINK + '/resend', 'GET', null],
    ['/unsubscribe/' + LINK, 'GET', { ok: true, state: 'ready' }],
    ['/unsubscribe/' + LINK, 'POST', { ok: true, state: 'unsubscribed' }],
    ['/unsubscribe/' + LINK, 'GET', { ok: false, code: 'invalid' }],
    ['/unsubscribe/' + LINK + '/resubscribe', 'POST', { ok: true }],
    ['/unsubscribe/' + LINK, 'GET', null],
  ];
  for (const [path, method, reply] of cases) {
    const l = reply === null ? { async fetch() { throw new Error('down'); } } : leads(reply);
    const r = await get(site, path, l, method);
    const body = await r.text();
    const label = `${method} ${path} -> ${r.status}`;
    assert.match(r.headers.get('content-type') ?? '', /text\/html/, label + ' is an HTML page');
    assert.doesNotMatch(body, /cloudflareinsights|data-cf-beacon/, label + ' has no beacon');
    assert.doesNotMatch(r.headers.get('content-security-policy'), /cloudflareinsights/, label + ' CSP has no beacon');
    assert.equal(r.headers.get('referrer-policy'), 'no-referrer', label + ' sends no referrer');
    assert.match(r.headers.get('cache-control'), /no-transform/, label + ' blocks edge auto-injection');
  }
});

test('the same token pages on each of the 8 real analyticsToken sites carry no beacon', async () => {
  for (const c of sites) {
    const site = createTenant({ ...c, signup: { ...(c.signup ?? {}), enabled: true, doubleOptIn: { enabled: true } } });
    for (const path of ['/confirm/' + LINK, '/unsubscribe/' + LINK]) {
      const r = await site.fetch(new Request(`https://${c.domain}${path}`), { LEADS: leads({ ok: true, state: 'ready' }), TURNSTILE_SITE_KEY: 'k' });
      assert.equal(r.status, 200, c.domain + path);
      assert.doesNotMatch(await r.text(), /cloudflareinsights/, c.domain + path);
      assert.equal(r.headers.get('referrer-policy'), 'no-referrer', c.domain + path);
    }
  }
});

test('the docs page records Route B with the Cloudflare URL and quoted sentence', () => {
  const doc = readFileSync(join(ROOT, 'docs/privacy/cloudflare-web-analytics.md'), 'utf8');
  assert.match(doc, /Route B/);
  assert.ok(doc.includes('https://www.cloudflare.com/web-analytics/'));
  assert.ok(doc.includes('Cloudflare Web Analytics does not use any client-side state, such as cookies or localStorage, to collect usage metrics.'));
  assert.ok(doc.includes('does not store any data in the browser or access any storage data'));
});

test('signup form, Turnstile and CSP still work on the landing page with analyticsToken', async () => {
  const r = await get(createTenant({ ...base, analyticsToken: TOKEN, signup: doi }), '/');
  const body = await r.text();
  const csp = r.headers.get('content-security-policy');
  assert.match(body, /<form[^>]*action="\/api\/lead"/);
  assert.match(body, /challenges\.cloudflare\.com\/turnstile/);
  assert.match(csp, /script-src 'nonce-[^']+' https:\/\/challenges\.cloudflare\.com https:\/\/static\.cloudflareinsights\.com/);
  assert.match(csp, /frame-src https:\/\/challenges\.cloudflare\.com/);
});
