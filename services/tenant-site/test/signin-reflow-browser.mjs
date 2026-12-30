// Actual built Worker, synthetic registered tenants and real browser-level font defaults.
// Run after building tenant-site-worker. No account, passkey, provider or network access.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { memoryTenantConfigStore } from '@duganlabs/greenput';
import { greenputIconPath } from '@duganlabs/basenative/logo';
import { loadAllDomainConfigs } from '../../../tools/greenput/seed-all-domains.mjs';
import { fingerprint } from './_compiled-worker.mjs';

const { chromium } = createRequire(new URL('../../../tools/audit/package.json', import.meta.url))('playwright');
const localPaths = new Set(['/login', '/owner/login', '/favicon.svg', '/favicon.ico', '/favicon-light.png', '/favicon-dark.png', '/apple-touch-icon.png']);

test('all canonical owner sign-ins reflow at 320px with real doubled browser text, preserving button/label and native focus', { timeout: 90000 }, async t => {
  t.mock.method(globalThis, 'fetch', () => assert.fail('unexpected external request'));
  const sha = fingerprint().sha256;
  const { createTenantSiteWorker } = await import('../../../dist/apps/tenant-site-worker/index.js');
  assert.equal(fingerprint().sha256, sha);
  const configs = loadAllDomainConfigs();
  const store = memoryTenantConfigStore();
  const hosts = new Set();
  for (const [i, c] of configs.entries()) {
    store.publishVersion(i + 1, c.manifest, { slug: c.slug });
    for (const host of c.hostnames) store.registerHostname({ ...host, tenantId: i + 1, customDomainActive: true });
    hosts.add('private.' + c.domain);
  }
  const worker = createTenantSiteWorker({ store, enablePrivateApps: true });
  let count = 0;
  for (const large of [true, false]) {
    const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH,
      args: large ? ['--blink-settings=defaultFontSize=32,defaultFixedFontSize=32'] : [] });
    try {
      for (const colorScheme of ['light', 'dark']) {
        const context = await browser.newContext({ colorScheme, offline: true, bypassCSP: false, serviceWorkers: 'block' });
        try {
          await context.route('**/*', async route => {
            const url = new URL(route.request().url());
            const path = url.hostname === 'private.greenput.com' && !url.search ? greenputIconPath(url.pathname) : url.pathname;
            if (!hosts.has(url.hostname) || !localPaths.has(path) || route.request().method() !== 'GET') return route.abort();
            const response = await worker.fetch(new Request(url.href), {});
            return route.fulfill({ status: response.status, headers: Object.fromEntries(response.headers), body: Buffer.from(await response.arrayBuffer()) });
          });
          const page = await context.newPage();
          for (const width of large ? [320] : [390, 768, 1440]) for (const c of configs) {
            await page.setViewportSize({ width, height: 900 });
            const url = `https://private.${c.domain}/login`;
            let target = url;
            if (['pendingbusiness','t4bs'].includes(c.slug)) {
              // Verify the existing same-origin mount redirect directly. Chromium's
              // offline transport cannot automatically follow a fulfilled 301.
              const redirect = await worker.fetch(new Request(url), {});
              assert.equal(redirect.status, 301);
              const next = new URL(redirect.headers.get('location'), url);
              assert.equal(next.origin, new URL(url).origin);
              assert.equal(next.pathname, '/owner/login');
              target = next.href;
            }
            const response = await page.goto(target, { waitUntil: 'domcontentloaded' });
            const label = `${c.slug}/${width}/${colorScheme}`;
            assert.equal(response.status(), 200, label);
            assert.match(response.headers()['content-security-policy'], /style-src 'nonce-/);
            assert.equal(new URL(page.url()).origin, new URL(url).origin, label);
            if (['pendingbusiness','t4bs'].includes(c.slug)) assert.equal(new URL(page.url()).pathname, '/owner/login');
            const result = await page.evaluate(() => {
              const card = document.querySelector('.card.auth'), button = document.querySelector('#passkey-btn'), text = button.querySelector('.btn-label'), main = document.querySelector('main');
              const rect = e => { const r=e.getBoundingClientRect(); return { left:r.left, right:r.right, height:r.height, scroll:e.scrollWidth, width:e.clientWidth }; };
              const bounds = [card, button, text, main].map(rect);
              return { viewport: document.documentElement.clientWidth, scroll: document.documentElement.scrollWidth, font: getComputedStyle(document.documentElement).fontSize,
                button: rect(button), bounds, label: text.textContent.trim(), wrap: getComputedStyle(button).whiteSpace };
            });
            assert.equal(result.font, large ? '32px' : '16px', label);
            assert.ok(result.scroll <= width + 1, `${label}: scrollWidth ${result.scroll}`);
            for (const r of result.bounds) assert.ok(r.left >= -1 && r.right <= width + 1 && r.scroll <= r.width + 2, `${label}: ${JSON.stringify(r)}`);
            assert.ok(result.button.height >= 44, label);
            assert.match(result.label, /Sign in with passkey/i, label);
            if (large) assert.equal(result.wrap, 'normal', label);
            // Never submit or invoke WebAuthn; inspect existing native focus affordance.
            const button = page.locator('#passkey-btn');
            await button.focus();
            const focus = await button.evaluate(e => ({ visible: e.matches(':focus-visible') || e.classList.contains('is-load-focus'), outline: getComputedStyle(e).outlineStyle }));
            assert.ok(focus.visible && focus.outline !== 'none', label);
            count++;
          }
        } finally { await context.close(); }
      }
    } finally { await browser.close(); }
  }
  assert.equal(count, 88);
  assert.equal(fingerprint().sha256, sha, 'built Worker bytes changed during test');
});
