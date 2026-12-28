import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { launchBrowser } from '../../../tools/audit/visual-qa.mjs';
import { account, page as path } from './_account-status.mjs';

const { chromium } = createRequire(new URL('../../../tools/audit/package.json', import.meta.url))('playwright');
const out = 'dist/audit/account-status';

test('the verified account can refresh status through a lead service outage', async t => {
  const { owner, open, verify, event, env, run } = await account(t);
  const uid = await open('access');
  await verify(uid);
  const now = Date.now();
  event(uid, 'release', now, now + 120000);
  await open('correction');
  const binding = env.LEADS;
  const url = new URL('https://' + path);
  const browser = await launchBrowser(chromium);
  t.after(() => browser.close());
  mkdirSync(out, { recursive: true });
  for (const width of [320, 1440]) for (const colorScheme of ['light', 'dark']) {
    await t.test(width + '-' + colorScheme, async t => {
      const touch = width === 320;
      const page = await browser.newPage({ viewport: { width, height: 850 }, colorScheme, hasTouch: touch,
        offline: true, serviceWorkers: 'block', reducedMotion: 'reduce' });
      t.after(() => page.close());
      page.setDefaultTimeout(5000);
      const [name, value] = owner.split('=');
      await page.context().addCookies([{ url: url.origin, name, value, secure: true, httpOnly: true }]);
      const errors = [];
      page.on('pageerror', error => errors.push(error.name));
      page.on('console', msg => { if (/content security policy|refused to|violates/i.test(msg.text())) errors.push('CSP'); });
      await page.route('**/*', async route => {
        const req = route.request();
        const target = new URL(req.url());
        if (target.origin !== url.origin || req.method() !== 'GET' || target.search
            || !/^\/(?:_bn\/fonts\/[\w.-]+|favicon[\w.-]*)?$/.test(target.pathname)) {
          errors.push(req.resourceType());
          return route.abort();
        }
        const res = await run(target.host + target.pathname, { headers: await req.allHeaders() });
        await route.fulfill({ status: res.status, headers: Object.fromEntries(res.headers), body: Buffer.from(await res.arrayBuffer()) });
      });
      env.LEADS = binding;
      const response = await page.goto(url.href);
      assert.equal(response.status(), 200);
      assert.match(response.headers()['cache-control'], /private, no-store/);
      assert.match(response.headers()['content-security-policy'], /default-src 'none'/);
      const refresh = page.getByRole('link', { name: 'Refresh status' });
      const retry = () => touch ? refresh.tap() : refresh.press('Enter');
      const capture = async state => {
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
        assert.equal(await page.locator('form').count(), 0);
        assert.doesNotMatch(await page.locator('body').innerText(), /dsar_|sub_|synthetic-review|@example/);
        await page.screenshot({ path: out + '/' + t.name + '-' + state + '.png', fullPage: true });
      };
      await page.getByText(/Account release approved until/).waitFor();
      await capture('requests');
      env.LEADS = { fetch: async () => new Response(null, { status: 503 }) };
      await retry();
      await page.getByText(/Some statuses are unavailable/).waitFor();
      assert.equal(await page.getByText(/Account release approved until/).count(), 0);
      await capture('unavailable');
      env.LEADS = binding;
      await retry();
      await page.getByText(/Account release approved until/).waitFor();
      assert.deepEqual(errors, []);
    });
  }
});
