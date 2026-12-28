// Native forms through the real Worker, offline with synthetic owner and stores.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import { launchBrowser } from '../../../tools/audit/visual-qa.mjs';
import { householdFixture } from './_household-integration.mjs';

const { chromium } = createRequire(new URL('../../../tools/audit/package.json', import.meta.url))('playwright');
const origin = 'https://app.theduganhouse.com';
const out = 'dist/audit/household-projects';

test('owner maintenance list, native task forms and history work without client script', async t => {
  const browser = await launchBrowser(chromium);
  t.after(() => browser.close());
  mkdirSync(out, { recursive: true });
  for (const width of [320, 390, 768, 1440]) for (const colorScheme of ['light', 'dark']) {
    await t.test(width + '-' + colorScheme, async t => {
      const site = await householdFixture(t, { enable: true });
      const touch = width < 600;
      const context = await browser.newContext({ viewport: { width, height: 844 },
        hasTouch: touch, javaScriptEnabled: false, offline: true, serviceWorkers: 'block',
        colorScheme, reducedMotion: 'reduce', bypassCSP: false });
      t.after(() => context.close());
      const [name, value] = site.owner.split('=');
      await context.addCookies([{ name, value, url: origin, httpOnly: true, secure: true, sameSite: 'Lax' }]);
      const page = await context.newPage();
      page.setDefaultTimeout(5000);
      const errors = [];
      await page.route('**/*', async route => {
        const req = route.request();
        const url = new URL(req.url());
        if (url.origin !== origin || !['GET', 'POST'].includes(req.method())) {
          errors.push('unexpected request'); return route.abort();
        }
        const headers = await req.allHeaders();
        let res = await site.worker.fetch(new Request(url, { method: req.method(), headers,
          ...(req.method() === 'POST' ? { body: req.postData() } : {}) }), site.env);
        // The browser is offline, so follow only the reviewed same-origin
        // redirect in process; never issue a live request.
        if (res.status === 303) {
          const target = new URL(res.headers.get('location'), url);
          assert.equal(target.origin, origin);
          const cookie = res.headers.get('set-cookie');
          if (cookie) headers.cookie += '; ' + cookie.split(';')[0];
          res = await site.worker.fetch(new Request(target, { headers }), site.env);
        }
        const outgoing = Object.fromEntries(res.headers);
        if (outgoing['set-cookie']) outgoing['set-cookie'] = res.headers.getSetCookie().join('\n');
        return route.fulfill({ status: res.status, headers: outgoing,
          body: Buffer.from(await res.arrayBuffer()) });
      });
      const activate = async control => {
        if (touch) await control.tap();
        else { await control.focus(); await page.keyboard.press('Enter'); }
      };
      const fits = async () => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
      const snap = name => page.screenshot({ path: out + '/' + width + '-' + colorScheme + '-' + name + '.png', fullPage: true });
      let response = await page.goto(origin + '/projects');
      assert.equal(response.status(), 200);
      assert.equal(await page.getByRole('heading', { name: 'Maintenance projects' }).count(), 1);
      assert.match(response.headers()['content-security-policy'], /script-src 'none'/);
      await fits();
      await page.keyboard.press('Tab');
      assert.equal(await page.evaluate(() => document.activeElement.textContent.trim()), 'Skip to content');
      await page.getByLabel('Project name (required)').fill('Synthetic projects');
      await activate(page.getByRole('button', { name: 'Create project' }));
      await page.getByRole('heading', { name: 'Synthetic projects' }).waitFor();
      await page.getByLabel('Task name (required)').fill('Inspect synthetic record');
      await page.getByLabel('Priority').selectOption('P1');
      await page.getByLabel('Assigned to').selectOption('self');
      await activate(page.getByRole('button', { name: 'Add task' }));
      await page.getByText('Inspect synthetic record', { exact: true }).waitFor();
      await fits();
      await snap('board');
      await activate(page.locator('summary').filter({ hasText: 'Inspect synthetic record' }));
      const edit = page.getByRole('form', { name: 'Edit Inspect synthetic record' });
      await edit.getByLabel('Task name (required)').fill('Revised synthetic record');
      await edit.getByLabel('Status').selectOption('proposed');
      await activate(edit.getByRole('button', { name: /Save changes/ }));
      await page.getByText('Revised synthetic record', { exact: true }).waitFor();
      await activate(page.locator('summary').filter({ hasText: 'Revised synthetic record' }));
      await activate(page.getByRole('link', { name: /View history/ }));
      await page.getByRole('heading', { name: 'Task history' }).waitFor();
      assert.ok(await page.getByText(/Inspect synthetic record/).count());
      assert.ok(await page.getByText(/Revised synthetic record/).count());
      await fits();
      await snap('history');
      assert.deepEqual(errors, []);
    });
  }
});