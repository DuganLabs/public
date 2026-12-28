import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { launchBrowser } from '../../../tools/audit/visual-qa.mjs';
import '../../leads/test/_ts.mjs';
import leads from '../../leads/src/index.js';
import { fixture } from './_studio-fixture.mjs';

const { chromium } = createRequire(new URL('../../../tools/audit/package.json', import.meta.url))('playwright');
const out = 'dist/audit/site-overview';
const admin = 'https://admin.boxsized.com';
const editor = 'https://private.boxsized.com';

test('owner can retry counts, open the retained draft and inspect the private preview', async t => {
  const { db, env, worker, form, owner } = await fixture();
  t.after(() => db.close());
  env.GREENPUT_OVERVIEW_ENABLED = 'true';
  const send = async (action, fields) => assert.equal((await (await form())(action, fields)).status, 303);
  await send('save', { headline: 'Studio collection', summary: 'The first release.' });
  await send('publish', { version: 2 });
  await send('save', { headline: 'Autumn collection', summary: 'A private draft.' });
  const add = db.prepare("INSERT INTO leads(email,source,consent_version,status,created_at) VALUES (?,'boxsized','v1','confirmed',?)");
  for (const days of [0, 3, 10]) add.run('entry-' + days + '@example.com', new Date(Date.now() - days * 86400000).toISOString());
  const browser = await launchBrowser(chromium);
  t.after(() => browser.close());
  mkdirSync(out, { recursive: true });
  for (const width of [320, 1440]) for (const colorScheme of ['light', 'dark']) {
    await t.test(width + '-' + colorScheme, async t => {
      const touch = width === 320;
      const page = await browser.newPage({ viewport: { width, height: 860 }, hasTouch: touch, colorScheme,
        offline: true, serviceWorkers: 'block', javaScriptEnabled: false, reducedMotion: 'reduce' });
      t.after(() => page.close());
      page.setDefaultTimeout(5000);
      // Simulate two independent owner logins. Never propagate cookies between origins.
      const [name, value] = owner.split('=');
      await page.context().addCookies([admin, editor].map(url => ({ url, name, value, secure: true, httpOnly: true })));
      const refused = [];
      await page.route('**/*', async route => {
        const request = route.request();
        if (![admin, editor].includes(new URL(request.url()).origin) || request.method() !== 'GET') {
          refused.push(request.resourceType());
          return route.abort();
        }
        const response = await worker.fetch(new Request(request.url(), { headers: await request.allHeaders() }), env);
        await route.fulfill({ status: response.status, headers: Object.fromEntries(response.headers),
          body: Buffer.from(await response.arrayBuffer()) });
      });
      const follow = async name => {
        const link = page.getByRole('link', { name, exact: true });
        if (touch) await link.tap();
        else await link.press('Enter');
      };
      delete env.LEADS;
      const response = await page.goto(admin + '/overview');
      assert.equal(response.status(), 200);
      assert.match(response.headers()['content-security-policy'], /default-src 'none'/);
      assert.equal(await page.getByText('Unknown', { exact: true }).count(), 3);
      env.LEADS = { fetch: (url, init) => leads.fetch(new Request(url, init), { DB: env.DB }) };
      await follow('Retry lead counts');
      await page.getByText('All time', { exact: true }).waitFor();
      assert.deepEqual(await page.locator('dd').allTextContents(), ['Revision 2', 'Revision 3', '1', '2', '3']);
      assert.doesNotMatch(await page.locator('main').innerText(), /@example|Autumn collection/);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
      await page.screenshot({ fullPage: true, path: out + '/' + t.name + '.png' });
      await follow('Review draft');
      await page.waitForURL(editor + '/publish');
      const preview = page.locator('a[href="/preview"]');
      if (touch) await preview.tap();
      else await preview.press('Enter');
      await page.waitForURL(editor + '/preview');
      await page.getByText('Autumn collection', { exact: true }).first().waitFor();
      assert.deepEqual(refused, []);
    });
  }
});
