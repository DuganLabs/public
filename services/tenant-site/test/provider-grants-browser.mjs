import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { launchBrowser } from '../../../tools/audit/visual-qa.mjs';
import { origin, providerFixture } from './_provider-grants.mjs';

const { chromium } = createRequire(new URL('../../../tools/audit/package.json', import.meta.url))('playwright');
const out = 'dist/audit/provider-grants';

test('operator checks one current grant with native forms, keyboard input and offline browser', async t => {
  const browser = await launchBrowser(chromium);
  t.after(() => browser.close());
  mkdirSync(out, { recursive: true });
  for (const width of [320, 768, 1440]) for (const colorScheme of ['light','dark']) {
    await t.test(width + '-' + colorScheme, async t => {
      const site = await providerFixture(t);
      const { grantId } = await site.grant();
      const page = await browser.newPage({
        viewport: { width, height: 900 }, colorScheme, offline: true,
        javaScriptEnabled: false, serviceWorkers: 'block',
      });
      t.after(() => page.close());
      page.setDefaultTimeout(4000);
      const [name, value] = site.owner.split('=');
      await page.context().addCookies([{ url: origin, name, value, secure: true, httpOnly: true }]);
      const refused = [];
      await page.route('**/*', async route => {
        const req = route.request();
        const url = new URL(req.url());
        if (url.origin !== origin || url.search || url.pathname.includes(grantId)) {
          refused.push(req.resourceType());
          return route.abort();
        }
        const request = new Request(req.url(), {
          method: req.method(), headers: await req.allHeaders(), body: req.postDataBuffer(),
        });
        const response = await site.worker.fetch(request, site.env);
        return route.fulfill({ status: response.status, headers: Object.fromEntries(response.headers),
          body: Buffer.from(await response.arrayBuffer()) });
      });
      const capture = async state => {
        assert.equal(await page.locator('h1').innerText(), 'Provider grants');
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
        await page.screenshot({ fullPage: true, path: out + '/' + t.name + '-' + state + '.png' });
      };
      assert.equal((await page.goto(origin + '/')).status(), 200);
      await page.getByRole('link', { name: 'Provider grants', exact: true }).press('Enter');
      const reference = page.getByLabel('Grant reference (required)');
      await reference.waitFor();
      await capture('reference');
      await reference.fill(grantId);
      await page.getByRole('button', { name: 'Review grant', exact: true }).press('Enter');
      const read = page.getByRole('button', { name: /View selected details/ });
      await read.waitFor();
      await capture('choose');
      await read.press('Enter');
      await page.getByRole('alert').waitFor();
      const first = page.getByRole('checkbox', { name: 'First name' });
      // Chromium may apply native autofocus after painting the error summary.
      await page.locator('input[type="checkbox"]:focus').waitFor();
      assert.ok(await first.evaluate(el => document.activeElement === el));
      await first.press('Space');
      await read.press('Enter');
      await page.getByText(/Access recorded/).waitFor();
      await capture('read');
      assert.equal(await page.getByText('First', { exact: true }).count(), 1);
      assert.equal(await page.getByText('member@example.com').count(), 0);
      assert.equal(await page.locator('form').count(), 0);
      assert.deepEqual(site.events().map(e => e.action), ['grant','read']);
      assert.deepEqual(refused, []);
    });
  }
});
