// Use the same synthetic Worker and ledger as the service author, in a fresh browser.
// Allow only the expected job writes. Marking paid never charges or sends.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { launchBrowser } from '../../../tools/audit/visual-qa.mjs';
import { platformAssets } from './_service-authoring.mjs';

const { chromium } = createRequire(new URL('../../../tools/audit/package.json', import.meta.url))('playwright');
const output = new URL('../../../dist/audit/contractor-journey/', import.meta.url);

export async function confirmWork({ width, api, portal, job, read, advance, paidReview }) {
  const { assets, csp } = platformAssets();
  const phone = width === 390;
  const colorScheme = phone !== (process.env.GREENPUT_REVERSE_SCHEMES === '1') ? 'light' : 'dark';
  const browser = await launchBrowser(chromium);
  const path = '/api/jobs/' + job.id;
  const customer = '/customers/' + job.customer_id;
  const operation = paidReview ? 'paid' : 'invoice';
  const endpoint = path + '/' + operation + '/reviewed';
  const expected = paidReview ? [endpoint] : [path, path, endpoint];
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
    ...(paidReview ? ['/api/change-orders', '/api/customers', '/api' + customer] : []),
  ];
  const errors = [],
    writes = [];
  let issuedLink,
    reviews = 0,
    refreshed = false;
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
          if (key === '/api/change-orders') assert.equal(url.searchParams.get('jobId'), job.id);
          if (key === path + '/billing-review') reviews++;
          if (key === '/api/jobs' && writes.includes(endpoint)) refreshed = true;
        } else {
          const start = writes.length === 0;
          assert.equal(key, expected[writes.length]);
          assert.equal(method, key === endpoint ? 'POST' : 'PATCH');
          assert.equal(url.search, '');
          body = req.postDataJSON();
          assert.deepEqual(
            body,
            key === endpoint
              ? paidReview ?? { jobNumber: job.job_number, customerId: job.customer_id, total: job.total }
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
          const result = await response.clone().json();
          assert.equal(result.data.status, paidReview ? 'paid' : 'invoiced');
          if (!paidReview) issuedLink = result.share.url;
          // The write committed before the reply was lost. Recover by reading back.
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
    const response = await page.goto(portal + (paidReview ? '/jobs' : '/dashboard'));
    assert.equal(response.headers()['content-security-policy'], csp);
    // A matching payment already exists before the staff mark. Compare the same
    // job and customer on both sides of that one change, with no new payment.
    const checkCustomer = async (marked) => {
      const main = page.locator('main');
      const summary = marked ? '$280.01 · 1 job' : '$0.00 · 0 jobs';
      await activate(main.locator('a[data-bn-row-link][href="/jobs/' + job.id + '"]'));
      const link = main.getByRole('link', { name: 'Open customer', exact: true });
      await link.waitFor();
      assert.equal(await link.getAttribute('href'), customer);
      await activate(link);
      const field = page.getByTestId('customer-detail-field-lifetime');
      await field.waitFor();
      assert.equal(new URL(page.url()).pathname, customer);
      assert.equal(await field.textContent(), summary);
      assert.equal(await main.getByText('Jobs marked paid', { exact: true }).count(), 1);
      assert.match(await main.innerText(), /Verify customer payments separately/);
      const history = page.getByTestId('customer-detail-jobs');
      const row = history.locator('tbody tr').filter({ hasText: job.job_number });
      assert.equal(await row.locator('[data-bn-label="Status"]').textContent(), marked ? 'Marked paid' : 'Invoiced');
      assert.equal(await row.locator('[data-bn-label="Total"]').textContent(), '$280.01');
      await capture(marked ? 'customer-marked' : 'customer-invoiced');

      await activate(page.getByTestId('customer-detail-back'));
      const listed = main.locator('tbody tr').filter({ has: page.locator('a[href="' + customer + '"]') });
      const total = listed.locator('[data-bn-label="Jobs marked paid"]');
      await total.waitFor();
      assert.equal(new URL(page.url()).pathname, '/customers');
      assert.equal(await total.textContent(), summary);
      assert.match(await main.innerText(), /Verify customer payments separately/);
      await total.scrollIntoViewIfNeeded();
      await capture(marked ? 'customers-marked' : 'customers-invoiced');
    };
    if (paidReview) {
      await checkCustomer(false);
      assert.deepEqual(writes, []);
      const jobs = await page.goto(portal + '/jobs');
      assert.equal(jobs.headers()['content-security-policy'], csp);
    }
    if (!paidReview) {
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
    }
    const dialog = page.getByRole('alertdialog');
    const cancel = page.getByTestId('jobs-mark-' + operation + '-cancel');
    const confirm = page.getByTestId('jobs-mark-' + operation + '-confirm');
    const trigger = button('jobs-' + operation);
    for (const visit of [1, 2]) {
      // Exercise touch first. Reopen with Enter so the tap highlight has
      // cleared before capturing the exact amount due for review.
      if (phone && visit === 2) await trigger.press('Enter');
      else await activate(trigger);
      await dialog.getByText('Job value $' + (paidReview ? '280.01' : '300.00'), { exact: true }).waitFor();
      if (paidReview) assert.match(await dialog.innerText(), /Verify payment separately/);
      assert.ok(await dialog.getByText('Customer · Sample Client', { exact: true }).isVisible());
      assert.ok(await dialog.getByText(job.title, { exact: true }).isVisible());
      assert.ok(await cancel.evaluate((el) => document.activeElement === el));
      assert.equal(reviews, visit);
      assert.equal(writes.length, expected.length - 1);
      if (visit === 1) {
        if (phone) await cancel.tap();
        else await page.keyboard.press('Escape');
        await dialog.waitFor({ state: 'detached' });
        if (!phone) assert.ok(await trigger.evaluate((el) => el === document.activeElement));
      }
    }
    assert.ok(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth));
    assert.ok(await confirm.isEnabled());
    await capture(operation + '-review');
    await activate(confirm);
    await dialog.waitFor({ state: 'detached' });
    const share = page.getByTestId('jobs-share');
    if (paidReview) {
      await button('jobs-request-review').waitFor();
      assert.ok(await share.isHidden());
      if (phone) {
        const error = page.getByTestId('jobs-action-error');
        await error.waitFor();
        assert.equal(
          await error.innerText(),
          `After refreshing, ${job.job_number} is marked paid. Verify the payment separately.`,
        );
      }
      await page.getByText('Marked paid', { exact: true }).waitFor();
      assert.ok(refreshed);
      assert.ok(await trigger.isHidden());
      await capture(phone ? 'paid-recovered' : 'marked-paid');

      await checkCustomer(true);
      assert.deepEqual(writes, expected);
      assert.deepEqual(errors, []);
      return;
    }
    await button('jobs-paid').waitFor();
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
    assert.deepEqual(writes, expected);
    assert.deepEqual(errors, []);
  } catch (error) {
    if (errors.length) throw new Error(errors.join('\n'), { cause: error });
    throw error;
  } finally {
    await browser.close();
  }
}
