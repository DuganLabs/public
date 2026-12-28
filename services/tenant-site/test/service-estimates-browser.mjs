// Owner-only estimate rehearsal. No content is launched and every request stays local.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { launchBrowser } from '../../../tools/audit/visual-qa.mjs';
import { estimateFixture, origin, path } from './_estimates.mjs';

const { chromium } = createRequire(new URL('../../../tools/audit/package.json', import.meta.url))('playwright');
const out = 'dist/audit/service-estimates';

test('HiPower owner sees a price or a review outcome without sending contact or booking data', async t => {
  const browser = await launchBrowser(chromium);
  t.after(() => browser.close());
  mkdirSync(out, { recursive: true });
  for (const width of [320, 390, 1440]) for (const colorScheme of ['light', 'dark']) {
    await t.test(width + '-' + colorScheme, async t => {
      const site = await estimateFixture(t, { durationMinutes: 75 });
      site.env.GREENPUT_PROVIDER_OPERATOR = {
        subject: site.env.GREENPUT_OWNER_ID, workspaceId: 'test-business', actorId: 'tester',
      };
      const before = site.changes();
      const touch = width < 768;
      const page = await browser.newPage({
        viewport: { width, height: 900 }, colorScheme, hasTouch: touch, offline: true,
        javaScriptEnabled: false, bypassCSP: false, serviceWorkers: 'block', reducedMotion: 'reduce',
      });
      t.after(() => page.close());
      page.setDefaultTimeout(4000);
      const [name, value] = site.owner.split('=');
      await page.context().addCookies([{ url: origin, name, value, secure: true, httpOnly: true }]);
      const refused = [], posts = [];
      page.on('console', entry => { if (entry.type() === 'error') refused.push('console error'); });
      await page.route('**/*', async route => {
        const req = route.request(), url = new URL(req.url());
        const post = req.method() === 'POST' && url.pathname === path;
        const get = req.method() === 'GET' && (['/services', '/service-readiness', path].includes(url.pathname)
          || /^\/(?:_bn\/fonts\/[\w.-]+|favicon[\w.-]*)$/.test(url.pathname));
        if (url.origin !== origin || url.search || !(get || post)) {
          refused.push(req.resourceType());
          return route.abort();
        }
        const request = new Request(req.url(), {
          method: req.method(), headers: await req.allHeaders(), body: req.postDataBuffer(),
        });
        if (post) posts.push(request.headers.get('origin'));
        const response = await site.worker.fetch(request, site.env);
        if (req.isNavigationRequest() && (!response.ok || !response.headers.has('content-security-policy'))) {
          refused.push(response.status);
        }
        await route.fulfill({ status: response.status, headers: Object.fromEntries(response.headers),
          body: Buffer.from(await response.arrayBuffer()) });
      });
      const capture = async state => {
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
        assert.equal(await page.locator('input:not([type=hidden]):not([type=radio]), script, iframe, select').count(), 0);
        assert.deepEqual(refused, []);
        await page.screenshot({ fullPage: true, path: out + '/' + t.name + '-' + state + '.png' });
      };
      const activate = item => touch ? item.tap() : item.press('Enter');
      const choose = async (option, label) => {
        const radio = page.getByRole('radio', { name: option, exact: true });
        if (touch) await radio.tap();
        else await radio.press('Space');
        assert.ok(await radio.isChecked());
        if (!touch) assert.ok(await radio.evaluate(el => el.matches(':focus-visible')));
        await activate(page.getByRole('button', { name: new RegExp('^' + label) }));
      };
      const readiness = await page.goto(origin + '/service-readiness');
      assert.equal(readiness.status(), 200);
      const disclosure = page.locator('summary').filter({ hasText: 'Qualification preview' });
      const panel = page.locator('details').filter({ has: disclosure });
      assert.equal(await panel.getAttribute('open'), null);
      assert.ok((await disclosure.boundingBox()).height >= 44);
      await capture('readiness');
      if (!touch) {
        for (let count = 0; count < 14 && !await disclosure.evaluate(el => el.matches(':focus-visible')); count++) {
          await page.keyboard.press('Tab');
        }
        assert.ok(await disclosure.evaluate(el => el.matches(':focus-visible')));
      }
      await activate(disclosure);
      await panel.getByText('Estimated price · $118.75 to $131.25', { exact: true }).waitFor();
      assert.match(await panel.innerText(), /90 minutes for the appointment/);
      assert.equal(await panel.locator('form, input, button, a').count(), 0);
      await capture('qualification');
      await activate(disclosure);
      assert.equal(await panel.getAttribute('open'), null);
      const response = await page.goto(origin + '/services');
      assert.equal(response.status(), 200);
      assert.match(response.headers()['cache-control'], /no-store/);
      const service = page.getByRole('link', { name: /Sample service/ });
      await service.waitFor();
      await capture('services');
      await activate(service);
      await page.waitForURL(origin + path);
      await page.getByRole('group', { name: 'Is the site accessible?', exact: true }).waitFor();
      await capture('first');
      await choose('Yes', 'Continue');
      await page.getByRole('group', { name: 'Is a separate inspection needed?', exact: true }).waitFor();
      await choose('No', 'See estimate');
      await page.getByText('$118.75 to $131.25', { exact: true }).waitFor();
      await page.getByText('75 minutes of work · 90 minutes for the appointment').waitFor();
      assert.equal(await page.locator('form').count(), 0);
      await capture('price');
      await activate(page.getByRole('link', { name: 'Start over', exact: true }));
      await page.getByText('Question 1 of 2').waitFor();
      await choose('Not sure', 'Continue');
      await page.getByText('This needs a review').waitFor();
      assert.doesNotMatch(await page.locator('main').innerText(), /Estimated price|\$118|\$131/);
      await capture('review');
      assert.deepEqual(posts, [origin, origin, origin]);
      assert.deepEqual(site.changes(), before);
    });
  }
});
