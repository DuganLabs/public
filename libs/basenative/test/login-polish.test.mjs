// basenative/T944953 (shared owner login polish) and basenative/T12 (hidden WebAuthn field name).
// The shared login is rendered by libs/basenative for all 11 private hosts: pendingbusiness and t4bs
// at /owner/login, the other 9 at /login. These checks are owner-free and never start a passkey ceremony.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { login } from '../src/render.js';
import { withBrand } from '../src/brand.js';
import { createSite } from '../src/site.js';
import { CSS } from '../src/styles.js';

const APPS = ['basenative', 'boxsized', 'duganlabs', 'greenput', 'hipowerinc', 'pendingbusiness', 't4bs', 'theduganhouse', 'visitnorthwood', 'warrendugan', 'warrenmd'];
const MOUNT = { pendingbusiness: '/owner', t4bs: '/owner' };
const content = (app) => withBrand(JSON.parse(readFileSync(new URL(app === 'greenput' ? '../../../apps/greenput/content.json' : `../../../apps/${app}/www/content.json`, import.meta.url), 'utf8')));
const UNSUP = 'Passkeys aren\u2019t supported in this browser. Use a current version of Safari, Chrome, Edge or Firefox, or open this page on a device with a passkey.';

async function page(app, path) {
  const c = content(app);
  const site = createSite(c, undefined, MOUNT[app] ? { ownerMount: MOUNT[app] } : {});
  const res = await site.fetch(new Request(`https://private.${c.domain}${path}`), {});
  return { status: res.status, html: await res.text() };
}
const loginPath = (app) => `${MOUNT[app] ?? ''}/login`;

test('T12: the hidden conditional-UI username field has aria-label="Username (passkey autofill)" on all 11 hosts', async () => {
  for (const app of APPS) {
    const { status, html } = await page(app, loginPath(app));
    assert.equal(status, 200, app);
    const input = (html.match(/<input id="passkey-user"[^>]*>/) ?? [''])[0];
    assert.match(input, / aria-label="Username \(passkey autofill\)"/, app);
    assert.match(input, /autocomplete="username webauthn"/, app + ' keeps conditional UI');
    assert.match(input, /tabindex="-1"/, app);
  }
});

test('T944953 3.6: the login card carries a <noscript> note; 1.8: no autofocus attribute', async () => {
  for (const app of APPS) {
    const { html } = await page(app, loginPath(app));
    assert.match(html, /<noscript><p class="noscript-note">Passkey sign-in needs JavaScript\. Turn it on and reload this page\.<\/p><\/noscript>/, app);
    assert.doesNotMatch(html, /autofocus/i, app);
    assert.match(html, /<a class="skip" href="#main">Skip to content<\/a>/, app + ' skip link');
    assert.match(html, /<p id="auth-status" class="status" role="status" aria-live="polite"><\/p>/, app);
    assert.match(html, /<button id="passkey-btn" class="btn" type="submit"/, app + ' button not disabled in markup');
  }
});

test('T944953 2.3, 1.2, 3.3, 5.5: login status reserves 3 lines, load focus ring, unavailable cursor, forced colours', () => {
  assert.match(CSS, /#passkey-login #auth-status\{min-height:3lh\}/);
  assert.match(CSS, /\.card\.auth #passkey-btn\.is-load-focus\{outline:2px solid var\(--color-tint-strong,var\(--color-tint\)\);outline-offset:3px\}/);
  assert.match(CSS, /\.card\.auth #passkey-btn\[aria-disabled=true\][^{]*\{cursor:not-allowed/);
  assert.match(CSS, /@media \(forced-colors:active\)\{:focus-visible,\.card\.auth #passkey-btn\.is-load-focus,/);
  // /owner-setup keeps its own status slot (no visual change there).
  assert.match(CSS, /\.card\.auth \.status\{min-height:1\.375rem;/);
});

test('T944953 5.3: /owner-setup markup is unchanged (no noscript note, no load focus class)', async () => {
  const { status, html } = await page('greenput', '/owner-setup');
  assert.equal(status, 200);
  const body = html.split('<body')[1].replace(/<script[\s\S]*?<\/script>/g, '');
  assert.doesNotMatch(body, /noscript-note|is-load-focus/);
  assert.match(html, /id="passkey-enroll"/);
});

// ---- client script behaviour on a small fake DOM ----
function clientScript(app = 'greenput') {
  const c = content(app);
  const html = login(c, { nonce: 'n', host: `private.${c.domain}` }).toString();
  const s = [...html.matchAll(/<script nonce="n">([\s\S]*?)<\/script>/g)].map((m) => m[1]).find((x) => x.includes('passkey-login'));
  assert.ok(s);
  return s;
}

function harness({ pkc = true } = {}) {
  const log = { focus: [], gets: [] };
  const listeners = {};
  const classes = new Set();
  const label = { textContent: 'Sign in with passkey' };
  const btn = {
    id: 'passkey-btn', disabled: false, attrs: {},
    setAttribute(k, v) { this.attrs[k] = v; },
    removeAttribute(k) { delete this.attrs[k]; },
    getAttribute(k) { return this.attrs[k] ?? null; },
    classList: { add: (c) => classes.add(c), remove: (c) => classes.delete(c), toggle: (c, on) => (on ? classes.add(c) : classes.delete(c)), contains: (c) => classes.has(c) },
    addEventListener(ev, fn) { (listeners['btn:' + ev] ??= []).push(fn); },
    focus(opts) { log.focus.push(opts); },
    querySelector: (sel) => (sel === '.btn-label' ? label : null),
    prepend() {},
  };
  let submit = null;
  const lf = { addEventListener: (ev, fn) => { if (ev === 'submit') submit = fn; }, querySelector: () => btn };
  const st = { className: '', textContent: '', role: 'status', setAttribute(k, v) { if (k === 'role') this.role = v; } };
  const document = {
    getElementById: (id) => ({ 'passkey-login': lf, 'passkey-enroll': null, 'auth-status': st })[id] ?? null,
    createElement: () => ({ className: '', setAttribute() {}, remove() {} }),
  };
  const location = { search: '', assigned: null, assign(u) { this.assigned = u; } };
  const credentials = { get(opts) { log.gets.push(opts.mediation); return new Promise(() => {}); } };
  const fetch = async (url) => {
    if (url.endsWith('/login/options')) return { ok: true, json: async () => ({ ok: true, challenge: 'AAAA', rpId: 'greenput.com', allowCredentials: [] }) };
    throw new Error('unexpected ' + url);
  };
  const PublicKeyCredential = pkc ? { isConditionalMediationAvailable: async () => true } : undefined;
  const window = { PublicKeyCredential, matchMedia: () => ({ matches: false }) };
  const run = new Function('window', 'document', 'navigator', 'location', 'fetch', 'PublicKeyCredential', 'matchMedia', clientScript());
  run(window, document, { credentials }, location, fetch, PublicKeyCredential, window.matchMedia);
  return { log, btn, st, classes, click: () => submit({ preventDefault() {} }), blur: () => (listeners['btn:blur'] ?? []).forEach((f) => f()) };
}
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));

test('T944953 1.1, 1.5: on load the sign-in button is focused once without scrolling, and no modal passkey request starts', async () => {
  const h = harness();
  await tick(10);
  assert.equal(h.log.focus.length, 1);
  assert.deepEqual(h.log.focus[0], { preventScroll: true });
  assert.ok(h.classes.has('is-load-focus'));
  assert.equal(h.log.gets.filter((m) => m !== 'conditional').length, 0);
  assert.equal(h.btn.getAttribute('aria-disabled'), null);
  h.blur();
  assert.equal(h.classes.has('is-load-focus'), false, 'ring class drops on blur');
});

test('T944953 3.1-3.3, 1.6: without PublicKeyCredential the fallback shows on load, the button is aria-disabled and focused, and activation keeps the message', async () => {
  const h = harness({ pkc: false });
  await tick(10);
  assert.equal(h.st.textContent, UNSUP);
  assert.equal(h.st.role, 'status');
  assert.equal(h.btn.getAttribute('aria-disabled'), 'true');
  assert.equal(h.btn.disabled, false, 'stays focusable');
  assert.equal(h.log.focus.length, 1);
  h.click();
  await tick(10);
  assert.equal(h.st.textContent, UNSUP);
  assert.equal(h.st.role, 'status');
  assert.equal(h.btn.getAttribute('aria-disabled'), 'true');
  assert.deepEqual(h.log.gets, []);
});

test('T944953 2.4: while busy the login button is aria-disabled (still focusable), not disabled', async () => {
  const h = harness();
  await tick(10);
  h.click();
  await tick(2300); // the click first waits for the pending autofill request to settle (up to 2 s)
  assert.ok(h.log.gets.includes('optional'), h.log.gets.join(','));
  assert.equal(h.btn.disabled, false);
  assert.equal(h.btn.getAttribute('aria-disabled'), 'true');
  assert.equal(h.st.textContent, 'Waiting for your passkey\u2026');
  assert.equal(h.log.focus.length, 1, 'focus is not moved again');
});

test('T944953 4.1-4.3: PendingBusiness styles.css has no leftover login rules and keeps the welcome rule', () => {
  const p = new URL('../../../apps/pendingbusiness/private/workspace/apps/site/src/styles.css', import.meta.url);
  if (!existsSync(p)) return;
  const css = readFileSync(p, 'utf8');
  assert.doesNotMatch(css, /data-bn-page='login'|auth-panel|auth-eyebrow|auth-lead|auth-fine|login-status|webauthn-fill/);
  assert.match(css, /body\[data-bn-page='welcome'\] main \{\s*max-inline-size: 30rem;\s*align-content: center;\s*padding-block: var\(--space-10\);\s*\}/);
});
