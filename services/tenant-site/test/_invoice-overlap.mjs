// The two tabs share one in-memory Worker. Neither its 409 nor either
// job total is supplied by the browser harness.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { launchBrowser } from '../../../tools/audit/visual-qa.mjs';
import { platformAssets } from './_service-authoring.mjs';

const { chromium } = createRequire(new URL('../../../tools/audit/package.json', import.meta.url))('playwright');

export async function reviewAcrossCredit({ width, portal, api, job, order, staff }) {
  const { assets, csp } = platformAssets();
  const touch = width === 390;
  const colorScheme = touch !== (process.env.GREENPUT_REVERSE_SCHEMES === '1') ? 'light' : 'dark';
  const browser = await launchBrowser(chromium);
  const path = '/api/jobs/' + job.id;
  const issue = path + '/invoice/reviewed';
  const approve = '/api/change-orders/' + order.id + '/approve/reviewed';
  const reads = new Set([
    '/api/auth/me',
    '/api/workspace',
    '/api/workspace/users',
    '/api/jobs',
    '/api/jobs/schedule',
    '/api/opportunities',
    '/api/change-orders',
    path,
    path + '/billing-review',
  ]);
  const writes = [],
    errors = [];
  let reviews = 0;
  try {
    const context = await browser.newContext({
      offline: true,
      serviceWorkers: 'block',
      bypassCSP: false,
      hasTouch: touch,
      viewport: { width, height: 900 },
      colorScheme,
      timezoneId: 'America/Chicago',
    });
    context.setDefaultTimeout(5000);
    const invoice = await context.newPage();
    const detail = await context.newPage();
    const bind = async (page, navigation) => {
      page.on('pageerror', (error) => errors.push(error.name));
      page.on('console', (message) => {
        if (/content.security.policy/i.test(message.text())) errors.push('CSP violation');
      });
      await page.route('**/*', async (route) => {
        const req = route.request();
        const { origin, pathname, search } = new URL(req.url());
        const method = req.method();
        try {
          if (origin === portal && method === 'GET') {
            if (req.isNavigationRequest() && pathname === navigation)
              return await route.fulfill({ ...assets.get('/index.html'), headers: { 'content-security-policy': csp } });
            if (assets.has(pathname)) return await route.fulfill(assets.get(pathname));
          }
          assert.equal(origin, api);
          const cors = { 'access-control-allow-origin': portal, 'access-control-allow-credentials': 'true' };
          if (method === 'OPTIONS')
            return await route.fulfill({
              status: 204,
              headers: {
                ...cors,
                'access-control-allow-methods': 'GET, POST',
                'access-control-allow-headers': 'content-type, accept',
              },
            });
          let body;
          if (method === 'GET') {
            assert.ok(reads.has(pathname), 'Unexpected read ' + pathname);
            if (pathname === path + '/billing-review') reviews++;
          } else {
            assert.equal(method, 'POST');
            assert.equal(pathname, page === detail ? approve : issue);
            assert.equal(search, '');
            body = req.postDataJSON();
            assert.deepEqual(
              body,
              page === detail
                ? { expectedJobTotal: 30000, note: '' }
                : { jobNumber: job.job_number, customerId: job.customer_id, total: 30000 },
            );
            writes.push(pathname);
            assert.equal(pathname, [approve, issue][writes.length - 1]);
          }
          const result = await staff(pathname + search, body, method);
          assert.equal(result.status, pathname === issue ? 409 : 200, method + ' ' + pathname);
          if (pathname === issue) {
            const denied = await result.clone().json();
            assert.equal(denied.error.code, 'JOB_CHANGED');
            assert.ok(!('share' in denied) && !('data' in denied));
          }
          await route.fulfill({
            status: result.status,
            headers: Object.fromEntries(result.headers),
            body: await result.text(),
          });
        } catch (error) {
          errors.push(error.message);
          await route.abort().catch(() => {});
        }
      });
      await page.clock.setFixedTime(new Date());
      const entry = await page.goto(portal + navigation);
      assert.equal(entry.headers()['content-security-policy'], csp);
    };
    const activate = async (target) => (touch ? target.tap() : target.press('Enter'));
    const trigger = invoice.getByTestId('jobs-invoice-' + job.id);
    const dialog = invoice.getByRole('alertdialog');
    const total = (cents) => dialog.getByText('Job value $' + cents, { exact: true });
    await bind(invoice, '/jobs');
    await activate(trigger);
    await total('300.00').waitFor();
    assert.equal(reviews, 1);
    await detail.bringToFront();
    await bind(detail, '/jobs/' + job.id);
    const row = detail.getByTestId('job-change-order-' + order.id);
    await row.getByText('Material credit', { exact: false }).first().waitFor();
    await activate(row.getByRole('button', { name: 'Approve', exact: true }));
    await detail.getByTestId('job-detail-field-total').filter({ hasText: '$280.01' }).waitFor();
    await invoice.bringToFront();
    assert.ok(await total('300.00').isVisible());
    await activate(invoice.getByTestId('jobs-mark-invoice-confirm'));
    const alert = invoice.getByTestId('jobs-action-error');
    await alert.filter({ hasText: 'We did not issue this invoice' }).waitFor();
    assert.ok(await invoice.getByTestId('jobs-share').isHidden());
    assert.ok(await alert.evaluate((el) => el === document.activeElement));
    const comparison = alert.locator('[data-bn-billing-summary] dd');
    assert.deepEqual(await comparison.allTextContents(), ['$300.00', '$280.01']);
    assert.equal(reviews, 1);
    const image = new URL(
      '../../../dist/audit/contractor-journey/' + width + '-' + colorScheme + '-stale-invoice.png',
      import.meta.url,
    );
    await invoice.screenshot({ path: fileURLToPath(image) });
    await activate(trigger);
    await total('280.01').waitFor();
    assert.equal(reviews, 2);
    await activate(invoice.getByTestId('jobs-mark-invoice-cancel'));
    await dialog.waitFor({ state: 'detached' });
    assert.deepEqual(writes, [approve, issue]);
    assert.deepEqual(errors, []);
  } catch (error) {
    if (errors.length) throw new Error(errors.join('\n'), { cause: error });
    throw error;
  } finally {
    await browser.close();
  }
}
