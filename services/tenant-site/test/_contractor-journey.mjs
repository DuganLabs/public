// Use the same synthetic Worker and ledger as the service author, in a fresh browser.
// Only the three expected job writes can reach the Worker. No payment or sending.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { launchBrowser } from '../../../tools/audit/visual-qa.mjs';
import { platformAssets } from './_service-authoring.mjs';

const { chromium } = createRequire(new URL('../../../tools/audit/package.json', import.meta.url))('playwright');
const output = new URL('../../../dist/audit/contractor-journey/', import.meta.url);

export async function confirmWork({ width, api, portal, job, read, advance }) {
  const { assets, csp } = platformAssets();
  const phone = width === 390;
  const colorScheme = phone !== (process.env.GREENPUT_REVERSE_SCHEMES === '1') ? 'light' : 'dark';
  const browser = await launchBrowser(chromium);
  const path = '/api/jobs/' + job.id;
  const endpoint = path + '/invoice/reviewed';
  const allowed = [
    '/api/auth/me',
    '/api/dashboard/stats',
    '/api/workspace',
    '/api/workspace/users',
    '/api/opportunities',
    '/api/jobs',
    '/api/jobs/schedule',
    path,
    path + '/billing-review',
  ];
  const errors = [],
    writes = [];
  let issuedLink,
    reviews = 0;
  try {
    const page = await browser.newPage({
      offline: true,
      serviceWorkers: 'block',
      bypassCSP: false,
      hasTouch: phone,
      viewport: { width, height: 900 },
      colorScheme,
      timezoneId: 'America/Chicago',
    });
    page.setDefaultTimeout(5500);
    page.on('pageerror', (e) => errors.push(e.name));
    page.on('console', (m) => {
      if (/content.security.policy/i.test(m.text())) errors.push('CSP violation');
    });
    await page.route('**/*', async (route) => {
      const req = route.request();
      const url = new URL(req.url());
      const key = url.pathname;
      const method = req.method();
      try {
        if (url.origin === portal && method === 'GET') {
          if (req.isNavigationRequest() && ['/dashboard', '/jobs'].includes(key))
            return await route.fulfill({ ...assets.get('/index.html'), headers: { 'content-security-policy': csp } });
          if (assets.has(key)) return await route.fulfill(assets.get(key));
        }
        assert.ok(url.origin === api && (allowed.includes(key) || key === endpoint), 'Unexpected contractor request');
        const cors = { 'access-control-allow-origin': portal, 'access-control-allow-credentials': 'true' };
        if (method === 'OPTIONS')
          return await route.fulfill({
            status: 204,
            headers: {
              ...cors,
              'access-control-allow-methods': 'GET, POST, PATCH',
              'access-control-allow-headers': 'content-type, accept',
            },
          });
        assert.equal(req.headers().origin, portal);
        let body;
        if (method === 'GET') {
          assert.ok(allowed.includes(key));
          if (key === path + '/billing-review') reviews++;
        } else {
          const start = writes.length === 0;
          const invoice = writes.length === 2;
          assert.ok(writes.length < 3);
          assert.equal(method, invoice ? 'POST' : 'PATCH');
          assert.equal(key, invoice ? endpoint : path);
          assert.equal(url.search, '');
          body = req.postDataJSON();
          assert.deepEqual(
            body,
            invoice
              ? { jobNumber: job.job_number, customerId: job.customer_id, total: job.total }
              : {
                  status: start ? 'in_progress' : 'completed',
                  [start ? 'actualStart' : 'actualEnd']: new Date().toISOString(),
                },
          );
          writes.push(key);
        }
        const response = await read(key + url.search, body, method);
        assert.equal(response.status, 200, method + ' ' + key);
        assert.equal(response.headers.get('cache-control'), 'no-store');
        assert.equal(response.headers.get('access-control-allow-origin'), portal);
        assert.equal(response.headers.get('access-control-allow-credentials'), 'true');
        if (key === endpoint) {
          issuedLink = (await response.clone().json()).share.url;
          // A completed issue can lose its response. Recovery must read back, not reissue.
          if (phone) return await route.fulfill({ status: 502, headers: cors, body: 'Gateway error' });
        }
        await route.fulfill({
          status: response.status,
          headers: Object.fromEntries(response.headers),
          body: Buffer.from(await response.arrayBuffer()),
        });
      } catch (err) {
        errors.push(err.message);
        await route.abort().catch(() => {});
      }
    });
    const activate = async (control) => {
      await control.waitFor();
      if (phone) return control.tap();
      for (let i = 0; i < 72 && !(await control.evaluate((el) => el === document.activeElement)); i++)
        await page.keyboard.press('Tab');
      assert.ok(
        await control.evaluate((el) => el.matches(':focus-visible')),
        'Keyboard focus on ' + (await control.innerText()),
      );
      await page.keyboard.press('Enter');
    };
    const capture = async (step) => {
      assert.deepEqual(errors, []);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
      await page.screenshot({
        path: fileURLToPath(new URL(width + '-' + colorScheme + '-operator-' + step + '.png', output)),
      });
    };
    const button = (id) => page.getByTestId(id + '-' + job.id);
    await page.clock.setFixedTime(new Date());
    const response = await page.goto(portal + '/dashboard');
    assert.equal(response.headers()['content-security-policy'], csp);
    await button('run-start').waitFor();
    const run = page.locator('[data-bn-run-item]');
    assert.match(await run.innerText(), /\$300\.00/);
    assert.ok((await run.innerText()).includes(job.job_number));
    await capture('scheduled');
    await activate(button('run-start'));
    await button('run-finish').waitFor();
    advance(40);
    await page.clock.setFixedTime(new Date());
    await activate(button('run-finish'));
    await run.getByText('Done', { exact: true }).waitFor();
    await capture('completed');
    advance(1);
    await page.clock.setFixedTime(new Date());
    await activate(page.locator('a[href="/jobs"]:visible').first());
    const dialog = page.getByRole('alertdialog');
    const cancel = page.getByTestId('jobs-mark-invoice-cancel');
    const confirm = page.getByTestId('jobs-mark-invoice-confirm');
    const trigger = button('jobs-invoice');
    for (const visit of [1, 2]) {
      // Exercise touch first. Reopen with Enter so the tap highlight has
      // cleared before capturing the exact amount due for review.
      if (phone && visit === 2) await trigger.press('Enter');
      else await activate(trigger);
      await dialog.getByText('Job value $300.00', { exact: true }).waitFor();
      assert.ok(await dialog.getByText('Customer · Sample Client', { exact: true }).isVisible());
      assert.ok(await dialog.getByText(job.title, { exact: true }).isVisible());
      assert.ok(await cancel.evaluate((el) => document.activeElement === el));
      assert.equal(reviews, visit);
      assert.equal(writes.length, 2);
      if (visit === 1) {
        if (phone) await cancel.tap();
        else await page.keyboard.press('Escape');
        await dialog.waitFor({ state: 'detached' });
        if (!phone) assert.ok(await trigger.evaluate((el) => el === document.activeElement));
      }
    }
    assert.ok(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth));
    assert.ok(await confirm.isEnabled());
    await capture('invoice-review');
    await activate(confirm);
    await dialog.waitFor({ state: 'detached' });
    await button('jobs-paid').waitFor();
    const share = page.getByTestId('jobs-share');
    if (phone) {
      const error = page.getByTestId('jobs-action-error');
      await error.filter({ hasText: /is invoiced\. Check the invoice before sharing\./ }).waitFor();
      assert.ok(await share.isHidden());
      await capture('recovered');
      await activate(button('jobs-invoice-link'));
    }
    const field = share.getByRole('textbox', { name: 'Link to share' });
    await field.waitFor();
    // Keep the synthetic link in memory. Never fetch, log, send or capture it.
    assert.ok(issuedLink && (await field.inputValue()) === issuedLink, 'Wrong invoice link');
    assert.match(await share.innerText(), /Nothing has been sent/);
    assert.deepEqual(writes, [path, path, endpoint]);
    assert.deepEqual(errors, []);
  } catch (error) {
    if (errors.length) throw new Error(errors.join('\n'), { cause: error });
    throw error;
  } finally {
    await browser.close();
  }
}
