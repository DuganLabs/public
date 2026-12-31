// duganlabs T19 / brief F17: unit and integration tests for the shared CMP package in libs/greenput.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  CMP_COOKIE_NAME,
  CMP_BANNER_VERSION,
  CMP_COPY_REVIEW,
  DEFAULT_CMP_CONFIG,
  DEFAULT_CMP_COPY,
  validateCmpConfig,
  resolveCmpConfig,
  encodeConsentCookieValue,
  serializeConsentCookie,
  parseConsentCookie,
  resolveCmpRequestState,
  recordCmpDecision,
  createCmpController,
  renderCmpMarkup,
  renderCmpSettingsPage,
  CMP_CSS,
} from '../src/cmp.js';
import { signalsMatchLedger } from '../src/consent-mode.js';
import { createTenant } from '../src/tenant.js';
import { CONSENT_VERSION } from '../src/consent.js';
import { appDir } from '../../../tools/deploy/app-dir.mjs';

const SITES = [
  'basenative',
  'boxsized',
  'duganlabs',
  'greenput',
  'hipowerinc',
  'pendingbusiness',
  't4bs',
  'theduganhouse',
  'visitnorthwood',
  'warrendugan',
  'warrenmd',
];

const baseContent = {
  name: 'Demo',
  domain: 'demo.com',
  source: 'demo',
  status: 'coming-soon',
  headline: 'Hello world',
  idea: 'A clean test site for CMP.',
  theme: { accent: '#1e5b3f' },
  analyticsToken: 'a'.repeat(32),
  cmp: { enabled: true },
};

function mockLeads() {
  const calls = [];
  const binding = {
    async fetch(url, init = {}) {
      const body = init.body ? JSON.parse(init.body) : null;
      calls.push({ url: String(url), method: init.method ?? 'GET', body });
      return new Response(JSON.stringify({ ok: true, id: 'rec_' + calls.length }), {
        status: 201,
        headers: { 'content-type': 'application/json' },
      });
    },
  };
  return { binding, calls };
}

test('default config keeps GTM off, marks copy lawyer_review_pending, and defaults to necessary-only', () => {
  assert.equal(DEFAULT_CMP_CONFIG.enabled, false);
  assert.equal(DEFAULT_CMP_CONFIG.gtm.enabled, false);
  assert.equal(DEFAULT_CMP_CONFIG.review, CMP_COPY_REVIEW);
  assert.equal(DEFAULT_CMP_COPY.review, 'lawyer_review_pending');
  assert.equal(DEFAULT_CMP_CONFIG.version, CMP_BANNER_VERSION);
  assert.equal(DEFAULT_CMP_CONFIG.cookieName, CMP_COOKIE_NAME);
  assert.equal(DEFAULT_CMP_CONFIG.categories.necessary.alwaysOn, true);
  assert.equal(DEFAULT_CMP_CONFIG.categories.analytics.alwaysOn, false);
  assert.equal(DEFAULT_CMP_CONFIG.categories.advertising.alwaysOn, false);
  assert.equal(DEFAULT_CMP_CONFIG.categories.personalization.alwaysOn, false);
});

test('validateCmpConfig accepts valid overrides and rejects invalid config', () => {
  assert.deepEqual(validateCmpConfig(undefined), []);
  assert.deepEqual(validateCmpConfig({ enabled: true, version: 'cmp-v2', gtm: { enabled: false }, categories: { analytics: { description: 'Custom text' } } }), []);
  assert.ok(validateCmpConfig({ categories: { unknown_cat: { label: 'Bad' } } }).length > 0);
  assert.ok(validateCmpConfig({ version: 'bad version with spaces!' }).length > 0);
  assert.ok(validateCmpConfig({ gtm: { enabled: 'yes' } }).length > 0);
  assert.ok(validateCmpConfig('nope').length > 0);
});

test('server-side region defaults fail closed to necessary-only and never store region in cookie', () => {
  for (const country of ['DE', 'FR', 'GB', 'CH', 'US', 'XX', '']) {
    const headers = country ? { 'cf-ipcountry': country } : {};
    const req = new Request('https://demo.com/', { headers });
    const st = resolveCmpRequestState(req, { enabled: true });
    assert.equal(st.decided, false);
    assert.equal(st.showBanner, true);
    assert.deepEqual(st.categories, { necessary: true, analytics: false, advertising: false, personalization: false });
    assert.deepEqual(st.signals, {
      ad_storage: 'denied',
      analytics_storage: 'denied',
      ad_user_data: 'denied',
      ad_personalization: 'denied',
    });
  }
  const cookieVal = encodeConsentCookieValue({ analytics: true, advertising: false, personalization: false });
  assert.equal(cookieVal, 'v=cmp-v1&a=1&ad=0&p=0');
  assert.doesNotMatch(cookieVal, /DE|US|region|email|sub_/i);
});

test('first-party cookie persistence, no re-prompt after reject, and version bump re-prompt', () => {
  const rejectCookie = serializeConsentCookie({ analytics: false, advertising: false, personalization: false }, { version: 'cmp-v1' });
  assert.match(rejectCookie, /^dl_consent=v=cmp-v1&a=0&ad=0&p=0; Path=\/; SameSite=Lax; Max-Age=\d+; Secure$/);

  // After reject, banner does not re-prompt on same version
  const reqAfterReject = new Request('https://demo.com/', { headers: { cookie: 'dl_consent=v=cmp-v1&a=0&ad=0&p=0' } });
  const st1 = resolveCmpRequestState(reqAfterReject, { enabled: true, version: 'cmp-v1' });
  assert.equal(st1.decided, true);
  assert.equal(st1.showBanner, false);
  assert.deepEqual(st1.categories, { necessary: true, analytics: false, advertising: false, personalization: false });

  // Version bump invalidates old cookie and re-prompts
  const stBumped = resolveCmpRequestState(reqAfterReject, { enabled: true, version: 'cmp-v2' });
  assert.equal(stBumped.decided, false);
  assert.equal(stBumped.showBanner, true);

  // Malformed or extra-field cookies fail closed
  assert.equal(parseConsentCookie('dl_consent=v=cmp-v1&a=1&ad=0&p=0&uid=12345'), null);
  assert.equal(parseConsentCookie('dl_consent=garbage'), null);
});

test('GPC override (Sec-GPC: 1 and navigator.globalPrivacyControl) forces ad/personalization off', () => {
  const req = new Request('https://demo.com/', {
    headers: {
      'sec-gpc': '1',
      cookie: 'dl_consent=v=cmp-v1&a=1&ad=1&p=1',
    },
  });
  const st = resolveCmpRequestState(req, { enabled: true });
  assert.equal(st.gpc, true);
  assert.deepEqual(st.categories, { necessary: true, analytics: true, advertising: false, personalization: false });
  assert.deepEqual(st.signals, {
    ad_storage: 'denied',
    analytics_storage: 'granted',
    ad_user_data: 'denied',
    ad_personalization: 'denied',
  });

  // Browser navigator.globalPrivacyControl also enforced in controller
  const win = { navigator: { globalPrivacyControl: true }, dataLayer: [] };
  const ctrl = createCmpController({ target: win, region: 'US' });
  const accepted = ctrl.acceptAll();
  assert.equal(accepted.gpc, true);
  assert.deepEqual(accepted.categories, { necessary: true, analytics: true, advertising: false, personalization: false });
  assert.equal(accepted.signals.ad_storage, 'denied');
  assert.equal(accepted.signals.ad_user_data, 'denied');
  assert.equal(accepted.signals.ad_personalization, 'denied');
  assert.equal(accepted.signals.analytics_storage, 'granted');
});

test('F18 Consent Mode v2 ordering, onConsentChange, dismiss-as-reject, and optional tag gating (zero GTM)', () => {
  const win = { dataLayer: [] };
  const events = [];
  const saved = [];
  const ctrl = createCmpController({
    target: win,
    region: 'DE',
    onSave: (s) => saved.push(s),
  });
  const unsub = ctrl.onConsentChange((s) => events.push(s));

  // Defaults pushed before any tag can run
  assert.ok(win.dataLayer.length >= 2);
  const defCmd = Array.from(win.dataLayer).find((c) => c[0] === 'consent' && c[1] === 'default');
  assert.ok(defCmd, 'consent default command pushed');
  assert.equal(defCmd[2].ad_storage, 'denied');
  assert.equal(defCmd[2].analytics_storage, 'denied');

  // Non-essential tags blocked before a choice
  let ran = false;
  assert.equal(ctrl.loadOptionalTag('analytics', () => { ran = true; }).loaded, false);
  assert.equal(ran, false);

  // Necessary always allowed
  assert.equal(ctrl.loadOptionalTag('necessary', () => 'turnstile-ok').loaded, true);

  // Dismissing banner any other way counts as a reject
  const dismissed = ctrl.dismiss();
  assert.equal(dismissed.decided, true);
  assert.equal(dismissed.source, 'dismiss');
  assert.deepEqual(dismissed.categories, { necessary: true, analytics: false, advertising: false, personalization: false });
  assert.equal(ctrl.loadOptionalTag('analytics', () => { ran = true; }).loaded, false);
  assert.equal(ran, false);

  // Saving analytics=true updates Consent Mode v2 once and unblocks analytics tag
  const updated = ctrl.saveChoices({ analytics: true });
  assert.equal(updated.signals.analytics_storage, 'granted');
  assert.equal(updated.signals.ad_storage, 'denied');
  assert.equal(ctrl.loadOptionalTag('analytics', () => { ran = true; return 42; }).result, 42);
  assert.equal(ran, true);
  assert.equal(events.length, 2);
  assert.equal(saved.length, 2);
  assert.equal(saved[1].cookieValue, 'v=cmp-v1&a=1&ad=0&p=0');

  unsub();
  ctrl.rejectAll();
  assert.equal(events.length, 2, 'unsubscribed listener does not fire');
});

test('F7 consent ledger write carries banner version, region, GPC flag, and matches F18 signals', async () => {
  const { binding, calls } = mockLeads();
  const res = await recordCmpDecision({
    leads: binding,
    subjectId: 'sub_test_001',
    categories: { analytics: true, advertising: true, personalization: true },
    region: 'DE',
    gpc: true,
    version: 'cmp-v1',
    source: 'demo',
    pageUrl: 'https://demo.com/',
  });
  assert.equal(res.written, true);
  assert.equal(res.version, 'cmp-v1');
  assert.equal(res.region, 'DE');
  assert.equal(res.gpc, true);
  assert.equal(calls.length, 3);
  assert.ok(calls.every((c) => c.url === 'https://leads.internal/consent/records' && c.method === 'POST'));
  assert.equal(calls[0].body.purpose, 'cookies-analytics');
  assert.equal(calls[0].body.eventType, 'grant');
  assert.equal(calls[0].body.disclosureVersionId, 'cmp-v1');
  assert.equal(calls[1].body.purpose, 'cookies-advertising');
  assert.equal(calls[1].body.eventType, 'revoke');
  assert.equal(calls[1].body.reason, 'gpc');
  assert.equal(calls[2].body.purpose, 'cookies-personalization');
  assert.equal(calls[2].body.eventType, 'revoke');
  assert.equal(calls[2].body.reason, 'gpc');
  assert.equal(signalsMatchLedger(res.signals, res.payloads), true);
});

test('no-JS /cookie-settings GET and POST form fallback saves cookie, respects GPC, and writes F7 ledger', async () => {
  const { binding, calls } = mockLeads();
  const site = createTenant(baseContent);
  const env = { TURNSTILE_SITE_KEY: '1x00000000000000000000AA', LEADS: binding };

  // GET /cookie-settings works with zero JS
  const getRes = await site.fetch(new Request('https://demo.com/cookie-settings', { headers: { 'sec-gpc': '1' } }), env);
  assert.equal(getRes.status, 200);
  const html = await getRes.text();
  assert.match(html, /<form method="post" action="\/cookie-settings">/);
  assert.match(html, /Always on/);
  assert.match(html, /Opt-out preference signal honored/);
  assert.match(html, /name="action" value="accept" class="cmp-btn cmp-btn-equal"/);
  assert.match(html, /name="action" value="reject" class="cmp-btn cmp-btn-equal"/);
  assert.match(html, /name="action" value="save"/);
  assert.doesNotMatch(html, /googletagmanager\.com/i);

  // POST /cookie-settings with analytics=1 & advertising=1 under Sec-GPC: 1 forces advertising off
  const form = new URLSearchParams({ action: 'save', analytics: '1', advertising: '1', personalization: '1', return_to: '/privacy' });
  const postRes = await site.fetch(new Request('https://demo.com/cookie-settings', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded', 'sec-gpc': '1', 'cf-ipcountry': 'US' },
    body: form.toString(),
  }), env);
  assert.equal(postRes.status, 303);
  assert.equal(postRes.headers.get('location'), '/cookie-settings?saved=1&return_to=%2Fprivacy');
  const setCookie = postRes.headers.get('set-cookie');
  assert.ok(setCookie && setCookie.startsWith('dl_consent=v=cmp-v1&a=1&ad=0&p=0;'));
  assert.equal(calls.length, 3, 'wrote 3 F7 ledger records on POST /cookie-settings');

  // Following redirect with cookie shows saved confirmation
  const savedRes = await site.fetch(new Request('https://demo.com/cookie-settings?saved=1', {
    headers: { cookie: setCookie.split(';')[0] },
  }), env);
  const savedHtml = await savedRes.text();
  assert.match(savedHtml, /Cookie preferences saved/);
});

test('POST /api/consent/preferences sets state-only cookie, enforces GPC, and writes F7 ledger', async () => {
  const { binding, calls } = mockLeads();
  const site = createTenant(baseContent);
  const env = { TURNSTILE_SITE_KEY: '1x00000000000000000000AA', LEADS: binding };
  const res = await site.fetch(new Request('https://demo.com/api/consent/preferences', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'sec-gpc': '1', 'cf-ipcountry': 'FR' },
    body: JSON.stringify({ action: 'accept' }),
  }), env);
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.equal(data.ok, true);
  assert.equal(data.ledgerWritten, true);
  assert.equal(data.state.region, 'FR');
  assert.equal(data.state.gpc, true);
  assert.deepEqual(data.state.categories, { necessary: true, analytics: true, advertising: false, personalization: false });
  assert.match(res.headers.get('set-cookie') ?? '', /^dl_consent=v=cmp-v1&a=1&ad=0&p=0;/);
  assert.equal(calls.length, 3);
});

test('Turnstile stays active under necessary-only, CF Web Analytics beacon stays exempt, and v2 lead consent is untouched', async () => {
  const site = createTenant(baseContent);
  const env = { TURNSTILE_SITE_KEY: '1x00000000000000000000AA' };
  const res = await site.fetch(new Request('https://demo.com/', {
    headers: { cookie: 'dl_consent=v=cmp-v1&a=0&ad=0&p=0' },
  }), env);
  assert.equal(res.status, 200);
  const html = await res.text();
  const csp = res.headers.get('content-security-policy') ?? '';

  // Turnstile preserved under necessary-only
  assert.match(html, /id="lead"/);
  assert.match(html, /data-sitekey="1x00000000000000000000AA"/);
  assert.match(csp, /challenges\.cloudflare\.com/);

  // CF Web Analytics beacon exempt per T63/F35
  assert.match(html, /static\.cloudflareinsights\.com\/beacon\.min\.js/);
  assert.match(csp, /static\.cloudflareinsights\.com/);

  // Zero GTM loaded
  assert.doesNotMatch(html, /googletagmanager\.com/i);

  // Consent Mode v2 defaults appear in <head> before <body>
  const headEnd = html.indexOf('</head>');
  const defaultsPos = html.indexOf('gtag("consent","default"');
  assert.ok(defaultsPos > 0 && defaultsPos < headEnd, 'Consent Mode v2 defaults injected in <head>');

  // Warren Dec 14 GreenPut v2 consent version untouched
  assert.equal(CONSENT_VERSION, 'v2');
  assert.match(html, /name="consent_version" value="v2"/);
});

test('CMP markup enforces equal-prominence buttons, non-modal banner, modal dialog, and renders on all 11 brands', async () => {
  const markup = renderCmpMarkup({ enabled: true }, resolveCmpRequestState(new Request('https://demo.com/'), { enabled: true }));
  assert.match(markup, /<section id="dl-cmp-banner" class="cmp-banner" role="region"/);
  assert.doesNotMatch(markup.slice(0, markup.indexOf('</section>')), /aria-modal/);
  assert.match(markup, /<div class="cmp-dialog" role="dialog" aria-modal="true"/);
  assert.match(markup, /aria-live="polite" data-cmp-live/);
  assert.match(markup, /href="\/privacy"/);
  assert.match(markup, /data-cmp-review="lawyer_review_pending"/);
  assert.match(markup, /class="cmp-btn cmp-btn-equal" data-cmp-action="accept">Accept all/);
  assert.match(markup, /class="cmp-btn cmp-btn-equal" data-cmp-action="reject">Reject all/);
  assert.match(markup, /class="cmp-btn-text" data-cmp-action="customize">Customize/);

  // Render all 11 real sites with cmp enabled
  for (const name of SITES) {
    const raw = JSON.parse(readFileSync(new URL('../../../' + appDir(name) + '/content.json', import.meta.url), 'utf8'));
    const site = createTenant({ ...raw, cmp: { enabled: true } });
    const env = { TURNSTILE_SITE_KEY: '1x00000000000000000000AA' };
    for (const path of ['/', '/privacy']) {
      const res = await site.fetch(new Request('https://' + raw.domain + path), env);
      assert.equal(res.status, 200, name + path + ' status 200');
      const html = await res.text();
      assert.ok(html.includes('id="dl-cmp-banner"'), name + path + ' has CMP banner');
      assert.ok(html.includes('id="dl-cmp-modal"'), name + path + ' has CMP modal');
      assert.ok(html.includes('href="/cookie-settings" data-cmp-open>Cookie settings</a>'), name + path + ' has footer Cookie settings link');
      assert.doesNotMatch(html, /googletagmanager\.com/i, name + path + ' loads no GTM');
    }
  }
});

test('CDO review: preferences modal and no-JS /cookie-settings keep the Accept/Reject pair at content height, and Always on describes Necessary', async () => {
  assert.match(CMP_CSS, /\.cmp-modal-actions \.cmp-equal-pair\{flex:0 0 auto;width:100%\}/);
  const st = resolveCmpRequestState(new Request('https://demo.com/'), { enabled: true });
  const markup = renderCmpMarkup({ enabled: true }, st);
  assert.match(markup, /<span class="cmp-badge" id="dl-cmp-pref-necessary-badge">Always on<\/span>/);
  assert.match(markup, /id="dl-cmp-pref-necessary"[^>]*aria-describedby="dl-cmp-pref-necessary-desc dl-cmp-pref-necessary-badge"/);
  const site = createTenant(baseContent);
  const page = await (await site.fetch(new Request('https://demo.com/cookie-settings'), { TURNSTILE_SITE_KEY: '1x00000000000000000000AA' })).text();
  assert.match(page, /\.cmp-modal-actions \.cmp-equal-pair\{flex:0 0 auto;width:100%\}/);
  assert.match(page, /<span class="cmp-badge" id="dl-cmp-nojs-necessary-badge">Always on<\/span>/);
  assert.match(page, /id="dl-cmp-nojs-necessary"[^>]*aria-describedby="dl-cmp-nojs-necessary-desc dl-cmp-nojs-necessary-badge"/);
});

test('branded no-JS cookie settings reuse the public shell without altering consent semantics', async () => {
  for (const name of SITES) {
    const content = JSON.parse(readFileSync(new URL('../../../' + appDir(name) + '/content.json', import.meta.url), 'utf8'));
    const site = createTenant({ ...content, cmp: { enabled: true } });
    const { binding, calls } = mockLeads();
    const response = await site.fetch(new Request('https://' + content.domain + '/cookie-settings', { headers: { 'sec-gpc': '1' } }), { LEADS: binding });
    assert.equal(response.status, 200, name);
    const page = await response.text();
    assert.match(page, /<header[^>]+data-bn="navbar"/, name);
    assert.match(page, /<span class="mark" aria-hidden="true"><svg/, name);
    assert.match(page, /<footer[^>]+data-bn="site-footer"/, name);
    assert.match(page, /<div data-bn-footer-identity><span>© /, name);
    assert.match(page, /<fieldset data-bn="appearance" data-scope="page">/, name);
    assert.ok(page.indexOf('</form>') < page.indexOf('<fieldset data-bn="appearance"'), name + ' theme controls outside consent form');
    assert.equal((page.match(/<svg data-bn="icon-sprite"/g) ?? []).length, 1, name + ' one sprite');
    assert.doesNotMatch(page, /<script\b/i, name + ' no script runtime');
    assert.match(page, /<form method="post" action="\/cookie-settings">/);
    assert.match(page, /id="dl-cmp-sale-share"/);
    assert.match(page, /Opt-out preference signal honored/);
    assert.equal(calls.length, 0, name + ' rendering preferences never writes consent');
  }
});
