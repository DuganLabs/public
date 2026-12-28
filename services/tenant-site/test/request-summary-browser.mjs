import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
import { launchBrowser } from '../../../tools/audit/visual-qa.mjs';
import { sql } from '../../../libs/greenput/test/governance-fixture.mjs';
import { requestFixture, submit } from './_service-requests.mjs';
const { chromium } = createRequire(new URL('../../../tools/audit/package.json', import.meta.url))(
  'playwright',
);
const output = 'dist/audit/request-summary';
const gp = 'https://account.greenput.com',
  hp = 'https://account.hipowerinc.com';
test('full synthetic GreenPut summary links to a fresh HiPower sign-in, then independent HiPower history', async (t) => {
  const browser = await launchBrowser(chromium);
  mkdirSync(output, { recursive: true });
  t.after(() => browser.close());
  const s = await requestFixture(t, { approved: false });
  s.portal.exec(sql('migrations/054-consumer-requests.sql'));
  s.portal.exec("UPDATE workspaces SET name='HiPowerInc' WHERE id='test-business'");
  s.portal.exec("UPDATE consumer_accounts SET email='owner@example.com' WHERE id='member'");
  await s.grant();
  Object.assign(s.env, {
    GREENPUT_DSAR_MODE: 'reviewed',
    GREENPUT_ACCOUNT_PERMISSIONS_ENABLED: 'true',
    HIPOWER_REQUEST_SUMMARY_ENABLED: 'true',
  });
  const path = await submit(s);
  const counts = () => [s.portal, s.db].map((db) => db.prepare('SELECT total_changes() AS n').get().n);
  const before = counts();
  for (const width of [320, 1440])
    for (const colorScheme of ['light', 'dark']) {
      const touch = width === 320,
        trace = [],
        errors = [];
      const page = await browser.newPage({
        offline: true,
        serviceWorkers: 'block',
        bypassCSP: false,
        viewport: { width, height: 860 },
        hasTouch: touch,
        javaScriptEnabled: false,
        colorScheme,
        reducedMotion: 'reduce',
      });
      page.setDefaultTimeout(7500);
      const cdp = await page.context().newCDPSession(page);
      await cdp.send('Fetch.enable');
      cdp.on('Fetch.requestPaused', async ({ requestId, request }) => {
        const url = new URL(request.url);
        if (
          request.method !== 'GET' ||
          ![gp, hp].includes(url.origin) ||
          (!['/', '/requests', '/login'].includes(url.pathname) &&
            !url.pathname.startsWith('/_bn/fonts/') &&
            !url.pathname.startsWith('/favicon'))
        ) {
          errors.push('unexpected path or method');
          return cdp.send('Fetch.failRequest', { requestId, errorReason: 'BlockedByClient' });
        }
        const req = new Request(url, { headers: request.headers });
        const res = await s.worker.fetch(req, s.env);
        if (!url.pathname.startsWith('/_bn/') && !url.pathname.startsWith('/favicon')) {
          trace.push({
            gp: url.origin === gp,
            path: url.pathname + url.search,
            cookie: req.headers.has('cookie'),
            ref: req.headers.has('referer'),
            status: res.status,
          });
        }
        await cdp.send('Fetch.fulfillRequest', {
          requestId,
          responseCode: res.status,
          responseHeaders: Array.from(res.headers, ([name, value]) => ({ name, value })),
          body: Buffer.from(await res.arrayBuffer()).toString('base64'),
        });
      });
      const signin = async (origin) => {
        const [name, value] = (await s.signed('owner@example.com')).split('=');
        await page
          .context()
          .addCookies([{ url: origin + '/', name, value, secure: true, httpOnly: true, sameSite: 'Lax' }]);
      };
      const capture = async (state) => {
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
        await page.screenshot({
          path: output + '/' + width + '-' + colorScheme + '-' + state + '.png',
          fullPage: true,
        });
      };
      try {
        const unauth = await page.goto(gp + '/');
        assert.equal(unauth.status(), 403);
        await signin(gp);
        const result = await page.goto(gp + '/');
        assert.equal(result.status(), 200);
        assert.equal(result.headers()['referrer-policy'], 'same-origin');
        assert.doesNotMatch(await page.locator('main').innerText(), /statuses are unavailable/);
        const link = page.getByRole('link', { name: /View HiPower requests/ });
        await link.waitFor();
        assert.equal(await link.getAttribute('href'), hp + '/requests');
        assert.equal(await link.getAttribute('rel'), 'noreferrer');
        assert.equal((await page.content()).includes(path), false);
        await capture('connected');
        await Promise.all([
          page.waitForURL(hp + '/login?next=%2Frequests'),
          touch ? link.tap() : link.press('Enter'),
        ]);
        await page.waitForLoadState('load');
        const first = trace.find((x) => !x.gp);
        assert.deepEqual(first, { gp: false, path: '/requests', cookie: false, ref: false, status: 303 });
        assert.equal(trace.find((x) => !x.gp && x.path.startsWith('/login'))?.status, 200);
        assert.equal((await page.context().cookies(hp)).length, 0);
        await signin(hp);
        const history = await page.goto(hp + '/requests');
        assert.equal(history.status(), 200);
        assert.match(await page.locator('main').innerText(), /Quote requested/);
        await capture('history');
        assert.deepEqual(trace.at(-1), {
          gp: false,
          path: '/requests',
          cookie: true,
          ref: false,
          status: 200,
        });
        assert.deepEqual(errors, []);
        assert.deepEqual(counts(), before);
      } finally {
        await page.close();
      }
    }
});
