// Run after the PendingBusiness site build: node --test services/tenant-site/test/pendingbusiness-daily-browser.mjs.
// Every browser request is fulfilled with compiled local assets and synthetic API data, or aborted.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve, extname } from 'node:path';
const { chromium } = createRequire(new URL('../../../tools/audit/package.json', import.meta.url))('playwright');
const dist = resolve('apps/pendingbusiness/private/workspace/dist/site');
const origin = 'https://app.pendingbusiness.com';
const csp = "default-src 'self'; script-src 'self'; style-src 'self'; style-src-attr 'none'; connect-src 'self'; img-src 'self' data:; font-src 'self' data:; frame-src 'none'; object-src 'none'; form-action 'self'; base-uri 'none'";
const mime = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.ico': 'image/x-icon',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json' };
const monthly = {
  inputs: { greenputMonthlyNet: 8000 }, waterfall: {
    grossIn: 8000, taxReserve: 1000, fixedObligations: 2000, liquidityReserve: 50,
    debtAvalanche: { liabilityId: null, amount: 0 }, discretionary: 4950, shortfall: 0,
  }, nextThreshold: { name: 'Example threshold', amount: null, distance: 0 }, magiProjection: 96000,
};

test('compiled daily example is independent of monthly plan and network at 320/1440 in both appearances', { timeout: 60000 }, async t => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
  t.after(() => browser.close());
  for (const width of [320, 1440]) for (const colorScheme of ['light','dark']) {
    await t.test(width + '-' + colorScheme, async t => {
      const page = await browser.newPage({ viewport: { width, height: 900 }, colorScheme,
        serviceWorkers: 'block', offline: true, bypassCSP: false });
      t.after(() => page.close());
      page.setDefaultTimeout(5000);
      const api = [];
      const external = [];
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      await page.route('**/*', async route => {
        const url = new URL(route.request().url());
        if (url.origin !== origin) { external.push(url.origin); return route.abort(); }
        if (url.pathname.startsWith('/api/')) {
          api.push(url.pathname);
          const payload = url.pathname === '/api/scenario' ? monthly : url.pathname === '/api/auth/me'
            ? { user: { id: 'synthetic', handle: 'owner', role: 'admin', isAdmin: true }, onboardingRequired: false,
              profile: { displayName: 'Example Owner', filingStatus: 'single', state: 'CA' }, enrolmentOpen: false }
            : null;
          return route.fulfill({ status: payload ? 200 : 503, contentType: 'application/json',
            body: JSON.stringify(payload ?? { error: 'synthetic unavailable' }) });
        }
        const path = url.pathname === '/app' ? 'app.html' : url.pathname.slice(1);
        if (!/^[a-zA-Z0-9._-]+$/.test(path)) return route.fulfill({ status: 404 });
        const file = resolve(dist, path);
        if (!existsSync(file)) return route.fulfill({ status: 404 });
        return route.fulfill({ status: 200, headers: { 'content-type': mime[extname(path)] ?? 'application/octet-stream',
          'content-security-policy': csp, 'cache-control': 'no-store' }, body: readFileSync(file) });
      });
      await page.goto(origin + '/app');
      const magi = page.locator('#wf-magi');
      await magi.waitFor();
      await page.waitForFunction(() => document.querySelector('#wf-magi')?.textContent === '$96,000');
      const input = page.locator('#greenput-input');
      const original = await input.inputValue();
      const before = api.length;
      const choice = value => page.locator('#daily-control button[value="' + value + '"]');
      const summary = page.locator('#daily-result');
      await choice('settled').click();
      assert.match(await summary.textContent(), /at or above the floor/);
      const date = page.locator('#daily-deadline button[value="2028-02-29"]');
      await date.focus();
      await date.press('Enter');
      assert.match(await summary.textContent(), /\$130\.00.*bill first.*\$10\.00 below/);
      await choice('pending').click();
      assert.match(await summary.textContent(), /pending deposit/);
      await choice('mismatch').click();
      assert.match(await summary.textContent(), /\$0\.01.*unknown/);
      assert.equal(await page.locator('#daily-rows').isVisible(), false);
      assert.equal(await page.locator('#daily-comparison').isVisible(), false);
      assert.doesNotMatch(await page.locator('#daily-liquidity').textContent(), /\$130\.00|\$10\.00|same daily lows/);
      await choice('mismatch').click();
      assert.equal(await summary.textContent(), '');
      assert.equal(await input.inputValue(), original);
      assert.equal(await magi.textContent(), '$96,000');
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
      assert.equal(api.length, before);
      assert.deepEqual(external, []);
      assert.deepEqual(errors, []);
    });
  }
});
