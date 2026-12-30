// Build tenant-site-worker, run build:pages in the BaseNative workspace, and
// pnpm exec wrangler deploy --dry-run --outdir ../../../../../dist/marketing
// in the GreenPut workspace's apps/marketing directory.
// From the root run node --test services/tenant-site/test/product-home-browser.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { productHomes } from './_product-homes.mjs';

const { chromium } = createRequire(new URL('../../../tools/audit/package.json', import.meta.url))('playwright');
const fill = target => target.evaluate(el => getComputedStyle(el).backgroundColor);

test('compiled product homes retain their own content, theme and interactive controls', async t => {
  const respond = await productHomes(t);
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH,
    args: ['--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND'],
  });
  t.after(() => browser.close());
  for (const name of ['greenput', 'basenative']) {
    const gp = name === 'greenput';
    const origin = 'https://private.' + name + '.com';
    for (const width of [320, 390, 768, 1000, 1440]) for (const colorScheme of ['light', 'dark']) {
      await t.test([name, width, colorScheme].join('-'), async t => {
        const dark = colorScheme === 'dark';
        const context = await browser.newContext({
          colorScheme, reducedMotion: 'reduce', serviceWorkers: 'block',
          viewport: { width, height: width < 768 ? 844 : 900 }, deviceScaleFactor: width === 390 ? 3 : 1,
        });
        t.after(() => context.close());
        const errors = [];
        await context.route('**/*', async route => {
          const req = route.request();
          const url = new URL(req.url());
          if (url.origin !== origin || req.method() !== 'GET') {
            errors.push(req.method() + ' ' + url.pathname);
            return route.abort();
          }
          const res = await respond(url);
          if (!res.ok) errors.push(res.status + ' ' + url.pathname);
          return route.fulfill({
            status: res.status, headers: Object.fromEntries(res.headers), body: Buffer.from(await res.arrayBuffer()),
          });
        });
        const page = await context.newPage();
        page.setDefaultTimeout(4000);
        page.on('pageerror', error => errors.push(error.message));
        page.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()); });
        const home = await page.goto(origin + '/site');
        assert.equal(home.status(), 200);
        const policy = home.headers()['content-security-policy'];
        assert.match(policy, /default-src 'self'/);
        if (!gp) {
          assert.match(policy, /script-src 'self' 'sha256-[^']+';/);
          assert.equal(await page.locator('link[href="/_bn/product-home.css"]').count(), 0);
        }
        await page.evaluate(() => document.fonts.ready);
        const checkWidth = async () => assert.equal(await page.evaluate(() =>
          document.documentElement.scrollWidth <= document.documentElement.clientWidth), true);
        await checkWidth();
        assert.match(await page.getByRole('heading', { level: 1 }).innerText(),
          gp ? /Run your trade business from one workspace/ : /Apple-grade design/);
        assert.equal(await page.locator('meta[name="color-scheme"]').getAttribute('content'), 'light dark');
        assert.equal(await page.evaluate(() => document.fonts.check('400 36px Alata') &&
          getComputedStyle(document.querySelector('h1')).fontFamily.startsWith('Alata') &&
          getComputedStyle(document.body).fontFamily.includes('Instrument Sans')), true);
        assert.equal(await fill(page.locator('body')), dark ? (gp ? 'rgb(19, 19, 19)' : 'rgb(18, 18, 18)') : 'rgb(249, 249, 249)');
        const cta = page.locator(gp ? 'main section:first-child a[variant="accent"]' : 'main nav a[data-variant="primary"]');
        assert.equal(await cta.getAttribute('href'), gp ? 'https://app.greenput.com/onboarding' : '/docs');
        const normal = await fill(cta);
        assert.equal(normal, gp ? (dark ? 'rgb(110, 231, 183)' : 'rgb(11, 107, 69)')
          : (dark ? 'rgb(250, 250, 250)' : 'rgb(28, 28, 28)'));
        const box = await cta.boundingBox();
        assert.ok(box.height >= 44 && box.width >= 44 && box.x >= 0 && box.x + box.width <= width);
        if (process.env.SHOTS && [390, 1440].includes(width)) {
          await page.screenshot({ path: join(process.env.SHOTS, name + '-' + width + '-' + colorScheme + '.png') });
        }
        await page.keyboard.press('Tab');
        await cta.focus();
        assert.ok(await cta.evaluate(el => el.matches(':focus-visible') && parseFloat(getComputedStyle(el).outlineWidth) >= 2));
        await cta.hover();
        assert.notEqual(await fill(cta), normal);
        if (gp && width < 1000) {
          const menu = page.locator('button[popovertarget="site-menu"]');
          await menu.press('Enter');
          const list = page.locator('#site-menu:popover-open');
          const rect = await list.boundingBox();
          assert.ok(rect.x >= 0 && rect.x + rect.width <= width && rect.y >= 0 && rect.y + rect.height <= page.viewportSize().height);
          await page.keyboard.press('Escape');
          assert.equal(await list.count(), 0);
        } else if (gp) {
          assert.ok(await page.locator('header #site-menu a[href="/features"]').isVisible());
        } else {
          const counter = page.locator('[data-bn-hero-demo-live] button');
          await counter.click();
          assert.match(await counter.innerText(), /Clicked 1/);
          const search = page.locator('#bn-page-q');
          await search.fill('no-results-xyz');
          assert.ok(await page.locator('html[data-bn-no-results]').count());
          await search.press('Escape');
          assert.equal(await search.inputValue(), '');
        }
        const next = gp ? page.getByRole('link', { name: 'See How It Works' }) : cta;
        const [destination] = await Promise.all([
          page.waitForNavigation(),
          next.press('Enter'),
        ]);
        assert.equal(destination.status(), 200);
        assert.equal(new URL(page.url()).pathname.replace(/\/$/, ''), gp ? '/features' : '/docs');
        assert.match(await page.getByRole('heading', { level: 1 }).innerText(),
          gp ? /Manage the work, from first inquiry to invoice/ : /Introduction/);
        if (!gp) {
          assert.equal(destination.headers()['content-security-policy'], policy);
          await page.getByRole('link', { name: 'Next section: Installation' }).press('Enter');
          assert.equal(new URL(page.url()).hash, '#installation');
        }
        await checkWidth();
        assert.deepEqual(errors, []);
      });
    }
  }
});
