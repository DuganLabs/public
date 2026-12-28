// Exercise the account forms and the Worker together. Only synthetic, in-memory data is changed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { launchBrowser } from '../../../tools/audit/visual-qa.mjs';
import { accountPermissions, origin } from './_account-permissions.mjs';

const { chromium } = createRequire(new URL('../../../tools/audit/package.json', import.meta.url))('playwright');
const out = 'dist/audit/account-permissions';

test('a verified account chooses the completed job, grants one field and revokes access without scripts', async t => {
  const browser = await launchBrowser(chromium);
  t.after(() => browser.close());
  mkdirSync(out, { recursive: true });
  for (const width of [320, 390, 1440]) for (const colorScheme of ['light', 'dark']) {
    await t.test(width + '-' + colorScheme, async t => {
      const site = await accountPermissions(t);
      const touch = width < 768;
      const page = await browser.newPage({
        viewport: { width, height: 900 }, colorScheme, hasTouch: touch, offline: true,
        javaScriptEnabled: false, bypassCSP: false, serviceWorkers: 'block', reducedMotion: 'reduce',
      });
      t.after(() => page.close());
      page.setDefaultTimeout(5000);
      const [name, value] = site.owner.split('=');
      await page.context().addCookies([{ url: origin, name, value, secure: true, httpOnly: true }]);
      const refused = [], posts = [];
      // page.route only intercepts the first hop. Use Chromium's request stage so
      // the native 303 follow-up GET also reaches the local Worker while offline.
      const cdp = await page.context().newCDPSession(page);
      await cdp.send('Fetch.enable');
      cdp.on('Fetch.requestPaused', async ({ requestId, request }) => {
        const url = new URL(request.url);
        const post = request.method === 'POST' && url.pathname === '/actions';
        const get = request.method === 'GET' && /^\/(?:_bn\/fonts\/[\w.-]+|favicon[\w.-]*)?$/.test(url.pathname);
        if (url.origin !== origin || url.search || !(get || post)) {
          refused.push(request.method);
          return cdp.send('Fetch.failRequest', { requestId, errorReason: 'BlockedByClient' });
        }
        const req = new Request(request.url, {
          method: request.method, headers: request.headers, body: request.postData,
        });
        if (post) posts.push(req.headers.get('origin'));
        const response = await site.worker.fetch(req, site.env);
        await cdp.send('Fetch.fulfillRequest', {
          requestId, responseCode: response.status,
          responseHeaders: Array.from(response.headers, ([name, value]) => ({ name, value })),
          body: Buffer.from(await response.arrayBuffer()).toString('base64'),
        });
      });

      const capture = async state => {
        assert.equal(page.url(), origin + '/');
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
        await page.screenshot({ path: out + '/' + t.name + '-' + state + '.png', fullPage: true });
      };
      const activate = button => touch ? button.tap() : button.press('Enter');
      const submit = async button => {
        const [response, follow] = await Promise.all([
          page.waitForResponse(r => r.url() === origin + '/actions' && r.request().method() === 'POST'),
          page.waitForResponse(r => r.url() === origin + '/' && r.request().redirectedFrom()?.url() === origin + '/actions'),
          activate(button),
        ]);
        assert.equal(response.status(), 303);
        assert.equal(response.headers().location, '/');
        assert.equal(follow.request().method(), 'GET');
        assert.equal(follow.status(), 200);
      };
      const response = await page.goto(origin + '/');
      assert.equal(response.status(), 200);
      assert.match(response.headers()['content-security-policy'], /script-src 'none'/);
      assert.match(response.headers()['cache-control'], /private, no-store/);
      const form = page.getByRole('form', { name: 'North · transaction' });
      const group = form.getByRole('group', { name: 'Completed job (required)' });
      const choice = group.getByRole('radio', { name: /Job 1 / });
      const grant = form.getByRole('button', { name: /Grant & Keep/ });
      await choice.waitFor();
      assert.equal(await group.getByRole('radio').count(), 1);
      assert.equal(await page.locator('select,script,[name=jobId]:checked').count(), 0);
      assert.equal(await page.getByRole('link', { name: 'Refresh status' }).getAttribute('href'), '/');
      const first = form.getByRole('checkbox', { name: 'First name' });
      if (touch) await first.tap();
      else await first.press('Space');
      await activate(grant);
      assert.ok(await choice.evaluate(el => el.validity.valueMissing && document.activeElement === el));
      assert.equal(posts.length, 0);
      assert.equal(site.events().length, 0);
      if (touch) await group.locator('label').filter({ hasText: 'Job 1' }).tap();
      else await page.keyboard.press('Space');
      assert.ok(await choice.isChecked());
      assert.ok(await group.locator('label').evaluate(el => el.getBoundingClientRect().height >= 44));
      if (!touch) assert.ok(await choice.evaluate(el => el.matches(':focus-visible')));
      await capture('selection');
      await submit(grant);
      const revoke = form.getByRole('button', { name: /Revoke access/ });
      await revoke.waitFor();
      await capture('granted');
      const row = site.data.db.prepare(`SELECT job_id, workspace_id, fields_json, snapshot_json, trigger_at,
        retain_until, revoked_at FROM consumer_data_grants`);
      const grants = row.all();
      assert.equal(grants.length, 1);
      const [saved] = grants;
      assert.equal(saved.workspace_id, 'north');
      assert.equal(saved.job_id, 'job');
      assert.equal(saved.trigger_at, site.completedAt);
      assert.equal(saved.retain_until, site.completedAt + 3600000);
      assert.deepEqual(JSON.parse(saved.fields_json), ['firstName']);
      assert.deepEqual(JSON.parse(saved.snapshot_json), { firstName: 'First' });
      assert.equal(saved.revoked_at, null);
      await submit(revoke);
      await page.getByText(/No active permissions/).waitFor();
      await page.getByText(/Access revoked · North/).waitFor();
      await page.getByRole('heading', { name: 'Retained information' }).waitFor();
      assert.equal(await revoke.count(), 0);
      const [after] = row.all();
      assert.ok(Number.isSafeInteger(after.revoked_at));
      assert.equal(after.retain_until, saved.retain_until);
      assert.equal(after.snapshot_json, saved.snapshot_json);
      assert.deepEqual(site.events().map(event => event.action), ['grant', 'revoke']);
      assert.deepEqual(posts, [origin, origin]);
      assert.deepEqual(refused, []);
      await capture('revoked');
    });
  }
});
