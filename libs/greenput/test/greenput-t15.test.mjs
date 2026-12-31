// greenput T15 / brief F13: shared CMP + Consent Mode v2 adoption on greenput.com and GreenPut tenant-site
// templates, region defaults, GPC + indicator, footer Do Not Sell or Share / Cookie settings links wired to
// F14 /preferences and the CMP modal, F7 ledger writes, and the dl-leads no-sale/share flag on leads.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { createTenant } from '../src/tenant.js';
import { CONSENT_VERSION, renderedConsent } from '../src/consent.js';
import { resolveCmpConfig } from '../src/cmp.js';
import { subjectIdFor } from '../../../services/leads/src/consent-ledger.js';
import { appDir as resolveAppDir } from '../../../tools/deploy/app-dir.mjs';

registerHooks({
  resolve(specifier, context, next) {
    const r = next(specifier, context);
    return r.url.endsWith('.json') ? { ...r, importAttributes: { type: 'json' } } : r;
  },
});

const SITES = [
  'basenative', 'boxsized', 'duganlabs', 'greenput',
  'hipowerinc', 'pendingbusiness', 't4bs',
  'theduganhouse', 'visitnorthwood', 'warrendugan', 'warrenmd',
];
const appDir = (name) => new URL('../../../' + resolveAppDir(name.replace(/\/www$/, '')) + '/', import.meta.url);
const contentOf = (name) => JSON.parse(readFileSync(new URL('content.json', appDir(name)), 'utf8'));
const workerOf = async (name) => {
  const dirUrl = appDir(name);
  const entryUrl = new URL('src/index.js', dirUrl);
  if (existsSync(entryUrl)) return (await import(entryUrl.href)).default;
  const assets = (await import(new URL('brand/assets.generated.js', dirUrl).href)).default;
  return createTenant(contentOf(name), assets);
};
const ctx = { waitUntil() {}, passThroughOnException() {} };

function leadsBinding() {
  const calls = [];
  return {
    calls,
    async fetch(url, init = {}) {
      calls.push({ url: String(url), method: init.method ?? 'GET', body: init.body ? JSON.parse(init.body) : null });
      return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { 'content-type': 'application/json' } });
    },
  };
}
const envWith = (LEADS) => ({ TURNSTILE_SITE_KEY: '1x00000000000000000000AA', OWNER_EMAILS: 'owner@example.com', LEADS });
const get = (worker, url, headers = {}, env = envWith(leadsBinding())) => worker.fetch(new Request(url, { headers }), env, ctx);

test('T15: greenput.com and every tenant-site template adopt the shared CMP by default (config can opt out)', async () => {
  assert.equal(resolveCmpConfig().enabled, false, 'the shared package default stays opt-in; the tenant template turns it on');
  for (const name of SITES) {
    const raw = contentOf(name);
    const worker = await workerOf(name);
    for (const path of ['/', '/privacy']) {
      const res = await get(worker, 'https://' + raw.domain + path);
      assert.equal(res.status, 200, name + path);
      const html = await res.text();
      assert.ok(html.includes('<section id="dl-cmp-banner" class="cmp-banner" role="region"'), name + path + ' banner');
      assert.ok(html.includes('id="dl-cmp-modal"'), name + path + ' preferences modal');
      assert.ok(html.includes('data-cmp-review="lawyer_review_pending"'), name + path + ' copy marked lawyer_review_pending');
      assert.doesNotMatch(html, /googletagmanager\.com/i, name + path + ' zero GTM');
      const headEnd = html.indexOf('</head>');
      const d = html.indexOf('gtag("consent","default"');
      assert.ok(d > 0 && d < headEnd, name + path + ' Consent Mode v2 defaults in <head>');
      assert.match(res.headers.get('vary') ?? '', /Sec-GPC/);
    }
  }
  const off = createTenant({ ...contentOf('greenput'), cmp: false });
  const html = await (await off.fetch(new Request('https://greenput.com/'), envWith(leadsBinding()))).text();
  assert.ok(!html.includes('dl-cmp-banner'), 'content.cmp = false opts a site out');
});

test('T15: GreenPut categories and server-side region-aware defaults (EEA/UK/CH and rest of world fail closed to denied)', async () => {
  const worker = await workerOf('greenput');
  for (const country of ['DE', 'FR', 'GB', 'CH', 'US', undefined]) {
    const headers = country ? { 'cf-ipcountry': country } : {};
    const html = await (await get(worker, 'https://greenput.com/', headers)).text();
    for (const label of ['Necessary', 'Analytics', 'Advertising', 'Personalization']) assert.ok(html.includes('<strong>' + label + ':</strong>'), label);
    const defaults = html.match(/gtag\("consent","default",(\{[^}]*\})/);
    assert.ok(defaults, 'defaults present');
    for (const sig of ['ad_storage', 'analytics_storage', 'ad_user_data', 'ad_personalization']) assert.match(defaults[1], new RegExp('"' + sig + '":"denied"'));
  }
  const decided = await (await get(worker, 'https://greenput.com/', { cookie: 'dl_consent=v=cmp-v1&a=1&ad=1&p=1', 'cf-ipcountry': 'DE' })).text();
  assert.match(decided, /<section id="dl-cmp-banner"[^>]* hidden>/, 'no re-prompt after a stored choice');
});

test('T15: GPC (Sec-GPC: 1) is honored and "Opt-out preference signal honored" shows in the layer and near the footer link', async () => {
  for (const dir of ['greenput', 'hipowerinc/www']) {
    const domain = contentOf(dir).domain;
    const worker = await workerOf(dir);
    const plain = await (await get(worker, 'https://' + domain + '/')).text();
    assert.match(plain, /<span class="cmp-footer-gpc" data-cmp-footer-gpc hidden>/, dir + ' footer GPC indicator hidden without GPC');
    assert.match(plain, /data-cmp-gpc-notice hidden>/, dir + ' layer GPC notice hidden without GPC');
    const res = await get(worker, 'https://' + domain + '/', { 'sec-gpc': '1', cookie: 'dl_consent=v=cmp-v1&a=1&ad=1&p=1' });
    const html = await res.text();
    assert.match(html, /<span class="cmp-footer-gpc" data-cmp-footer-gpc>Opt-out preference signal honored<\/span>/, dir + ' footer indicator');
    assert.equal((html.match(/data-cmp-gpc-notice>/g) ?? []).length, 2, dir + ' notice in banner and modal');
    assert.ok(html.includes('Opt-out preference signal honored'));
    assert.match(html, /data-cmp-gpc="1"/);
    // Stored accept cannot re-enable advertising/personalization while GPC is set.
    assert.ok(html.includes('navigator.globalPrivacyControl'), dir + ' client honors navigator.globalPrivacyControl');
    const settings = await (await get(worker, 'https://' + domain + '/cookie-settings', { 'sec-gpc': '1' })).text();
    assert.match(settings, /data-cmp-toggle="advertising"[^>]* disabled/);
    assert.match(settings, /data-cmp-toggle="personalization"[^>]* disabled/);
    assert.match(settings, /data-cmp-footer-gpc>Opt-out preference signal honored/);
  }
});

test('T15: footer shows "Do Not Sell or Share My Personal Information" next to "Cookie settings", wired to F14 /preferences and the CMP modal', async () => {
  for (const name of SITES) {
    const domain = contentOf(name).domain;
    const worker = await workerOf(name);
    const html = await (await get(worker, 'https://' + domain + '/')).text();
    const footer = html.match(/<footer[\s\S]*?<\/footer>/)[0];
    const dns = '<a href="/cookie-settings#dl-cmp-sale-share" data-cmp-dns data-cmp-open data-cmp-focus="sale-share">Do Not Sell or Share My Personal Information</a>';
    const cs = '<a href="/cookie-settings" data-cmp-open>Cookie settings</a>';
    assert.ok(footer.includes(dns + cs), name + ' DNS link directly before Cookie settings');
    // F14 preferences center resolves on the public host of every tenant.
    const pref = await get(worker, 'https://' + domain + '/preferences');
    assert.equal(pref.status, 200, name + ' /preferences');
    const prefHtml = await pref.text();
    // Owner preferences API stays off the public host.
    const owner = await get(worker, 'https://' + domain + '/api/preferences/owner/state');
    assert.notEqual(owner.status, 200, name + ' owner API not public');
    // no-JS fallback page exists.
    assert.equal((await get(worker, 'https://' + domain + '/cookie-settings')).status, 200, name + ' /cookie-settings');
  }
});

test('T15 CDO review: no-JS Do Not Sell or Share fallback lands on /cookie-settings#dl-cmp-sale-share with an anonymous sale/share opt-out control', async () => {
  for (const name of SITES) {
    const domain = contentOf(name).domain;
    const worker = await workerOf(name);
    for (const path of ['/', '/privacy', '/cookie-settings']) {
      const html = await (await get(worker, 'https://' + domain + path)).text();
      const footer = html.match(/<footer[\s\S]*?<\/footer>/)[0];
      assert.ok(footer.includes('href="/cookie-settings#dl-cmp-sale-share"'), name + path + ' DNS no-JS href');
      assert.ok(!footer.includes('/preferences#priv-sale-share'), name + path + ' no dead /preferences anchor');
      if (path !== '/cookie-settings') {
        const dnsTag = footer.match(/<a [^>]*data-cmp-dns[^>]*>/)[0];
        assert.ok(dnsTag.includes('data-cmp-open') && dnsTag.includes('data-cmp-focus="sale-share"'), name + path + ' JS still opens the modal on Advertising');
      }
    }
    // Server-rendered /cookie-settings works without JS: anchor target exists, Advertising/Personalization toggles and submit buttons are in a plain POST form.
    const res = await get(worker, 'https://' + domain + '/cookie-settings');
    assert.equal(res.status, 200, name + ' /cookie-settings');
    const page = await res.text();
    const row = page.match(/<div class="cmp-toggle-row" data-cmp-cat="advertising" id="dl-cmp-sale-share">/);
    assert.ok(row, name + ' /cookie-settings has id="dl-cmp-sale-share" on the Advertising row');
    assert.match(page, /<form method="post" action="\/cookie-settings">/);
    assert.match(page, /data-cmp-toggle="advertising"/);
    assert.match(page, /data-cmp-toggle="personalization"/);
    assert.match(page, /<button type="submit" name="action" value="reject"/);
    assert.match(page, /<button type="submit" name="action" value="save"/);
    assert.doesNotMatch(page, /<script/, name + ' /cookie-settings needs no JS');
    // Public login stays separate from the shared privacy control group.
    const csFooter = page.match(/<footer[\s\S]*?<\/footer>/)[0];
    const order = ['<a href="/login">Log in</a>', 'aria-label="Privacy controls"', 'Do Not Sell or Share My Personal Information</a>', '>Cookie settings</a>', 'data-cmp-footer-gpc'].map((t) => csFooter.indexOf(t));
    assert.ok(order.every((i) => i >= 0), name + ' cookie-settings footer parts');
    assert.deepEqual([...order].sort((a, b) => a - b), order, name + ' cookie-settings footer order');
    assert.doesNotMatch(page, /\.foot nav a\[data-cmp-dns\]\{font-weight:600\}/, name + ' DNS link uses regular footer weight');
    // Anonymous no-JS opt-out: POST reject sets the consent cookie with advertising/personalization off.
    const fd = new FormData();
    fd.set('action', 'reject');
    fd.set('return_to', '/');
    const post = await worker.fetch(new Request('https://' + domain + '/cookie-settings', { method: 'POST', body: fd }), envWith(leadsBinding()), ctx);
    assert.equal(post.status, 303, name + ' no-JS reject');
    assert.match(post.headers.get('set-cookie') ?? '', /dl_consent=v=cmp-v1&a=0&ad=0&p=0/, name + ' no-JS reject opts out of advertising/personalization');
  }
});

test('T15: F7 consent ledger writes on banner, preferences and GPC decisions carry banner version, region and GPC flag', async () => {
  const worker = await workerOf('greenput');
  const leads = leadsBinding();
  const env = envWith(leads);
  const post = (path, body, headers = {}) => worker.fetch(new Request('https://greenput.com' + path, { method: 'POST', headers: { 'content-type': 'application/json', 'cf-ipcountry': 'US', ...headers }, body: JSON.stringify(body) }), env, ctx);
  let r = await post('/api/consent/preferences', { action: 'accept', categories: { analytics: true, advertising: true, personalization: true } });
  assert.equal(r.status, 200);
  let ledger = leads.calls.filter((c) => c.url.includes('/consent/'));
  assert.equal(ledger.length, 3, 'one ledger record per optional category');
  assert.ok(ledger.every((c) => c.body.disclosureVersionId === 'cmp-v1'));

  leads.calls.length = 0;
  r = await post('/api/consent/preferences', { action: 'accept', categories: { analytics: true, advertising: true, personalization: true } }, { 'sec-gpc': '1' });
  const body = await r.json();
  assert.equal(body.state.gpc, true);
  assert.equal(body.state.categories.advertising, false);
  assert.equal(body.state.categories.personalization, false);
  ledger = leads.calls.filter((c) => c.url.includes('/consent/'));
  assert.ok(ledger.some((c) => c.body.reason === 'gpc' && c.body.eventType === 'revoke'), 'GPC revoke recorded');

  leads.calls.length = 0;
  const fd = new FormData();
  fd.set('action', 'reject');
  fd.set('return_to', '/');
  const p = await worker.fetch(new Request('https://greenput.com/cookie-settings', { method: 'POST', body: fd }), env, ctx);
  assert.equal(p.status, 303);
  assert.equal(leads.calls.filter((c) => c.url.includes('/consent/')).length, 3, 'no-JS preferences save writes ledger');
});

test('T15: lead submit forwards server-derived GPC / CMP opt-out facts to dl-leads; browser form fields cannot set them', async () => {
  const worker = await workerOf('greenput');
  const submit = async (headers) => {
    const leads = leadsBinding();
    const fd = new FormData();
    fd.set('email', 'visitor@example.com');
    fd.set('consent', 'yes');
    fd.set('cf-turnstile-response', 'tok');
    fd.set('saleShareOptOut', 'false');
    await worker.fetch(new Request('https://greenput.com/api/lead', { method: 'POST', body: fd, headers }), envWith(leads), ctx);
    return leads.calls.find((c) => c.url.endsWith('/lead'))?.body;
  };
  assert.deepEqual((await submit({})).privacy, { gpc: false, cmpDecided: false, saleShareOptOut: false });
  assert.deepEqual((await submit({ 'sec-gpc': '1' })).privacy, { gpc: true, cmpDecided: false, saleShareOptOut: true });
  assert.deepEqual((await submit({ cookie: 'dl_consent=v=cmp-v1&a=1&ad=0&p=0' })).privacy, { gpc: false, cmpDecided: true, saleShareOptOut: true });
  assert.deepEqual((await submit({ cookie: 'dl_consent=v=cmp-v1&a=1&ad=1&p=1' })).privacy, { gpc: false, cmpDecided: true, saleShareOptOut: false });
});

test('T15: Turnstile stays under necessary-only, CF Web Analytics beacon exempt and absent on /confirm and /unsubscribe, v2 lead consent unchanged', async () => {
  for (const name of SITES) {
    const raw = contentOf(name);
    const worker = await workerOf(name);
    const res = await get(worker, 'https://' + raw.domain + '/', { cookie: 'dl_consent=v=cmp-v1&a=0&ad=0&p=0' });
    const html = await res.text();
    assert.match(res.headers.get('content-security-policy') ?? '', /challenges\.cloudflare\.com/, name + ' Turnstile CSP');
    if (raw.analyticsToken) assert.match(html, /static\.cloudflareinsights\.com\/beacon\.min\.js/, name + ' beacon exempt');
    const visible = html.match(/<span class="consent-text">([\s\S]*?)<\/span>/);
    if (visible) assert.equal(visible[1].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim(), renderedConsent(raw), name + ' v2 statement');
    for (const path of ['/confirm/abcdefghijklmnop', '/unsubscribe/abcdefghijklmnop']) {
      const t = await (await get(worker, 'https://' + raw.domain + path)).text();
      assert.ok(!t.includes('dl-cmp-banner'), name + path + ' no CMP');
      assert.ok(!t.includes('cloudflareinsights'), name + path + ' no beacon');
    }
  }
  assert.equal(CONSENT_VERSION, 'v2');
});
