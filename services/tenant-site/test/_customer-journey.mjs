// The protected HiPower estimate and linked account use the existing synthetic
// owner gate. Neither host shares a session with the GreenPut operator app.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { launchBrowser } from '../../../tools/audit/visual-qa.mjs';
import { home, path as servicePath } from './_estimates.mjs';
import { account } from './_service-requests.mjs';
import { mkdirSync } from 'node:fs';

const { chromium } = createRequire(new URL('../../../tools/audit/package.json', import.meta.url))('playwright');
const directory = fileURLToPath(new URL('../../../dist/audit/contractor-journey/', import.meta.url));
const admin = 'https://' + home;
const origin = 'https://' + account;

export async function reviewAppointment({ site, width, after }) {
  const phone = width === 390;
  const colorScheme = phone !== (process.env.GREENPUT_REVERSE_SCHEMES === '1') ? 'light' : 'dark';
  mkdirSync(directory, { recursive: true });
  const browser = await launchBrowser(chromium);
  const errors = [],
    posts = [];
  after(async () => {
    await browser.close();
    assert.deepEqual(errors, []);
  });
  const page = await browser.newPage({
    offline: true,
    javaScriptEnabled: false,
    bypassCSP: false,
    serviceWorkers: 'block',
    viewport: { width, height: 900 },
    colorScheme,
    hasTouch: phone,
  });
  page.setDefaultTimeout(5000);
  const [name, value] = site.owner.split('=');
  await page.context().addCookies([admin, origin].map((url) => ({ url, name, value, httpOnly: true, secure: true })));
  let replayBooking;
  // Pause every hop including native redirects. The test never follows a live URL.
  const session = await page.context().newCDPSession(page);
  await session.send('Fetch.enable');
  session.on('Fetch.requestPaused', async ({ requestId, request, resourceType }) => {
    try {
      const url = new URL(request.url);
      const headers = new Headers(request.headers);
      const get = request.method === 'GET';
      const asset =
        get && !url.search && /^\/(?:favicon[\w.-]*|apple-touch-icon\.png|_bn\/fonts\/[\w.-]+)$/.test(url.pathname);
      const permissions =
        /^\?estimate=ev-charger-install\/[0-9a-f]{64}$/.test(url.search) && url.pathname === (get ? '/' : '/actions');
      const requestPage =
        /^\/requests\/[0-9a-f-]{36}$/.test(url.pathname) && (!url.search || (get && url.search === '?page=1'));
      const estimate = !url.search && /^\/requests\/estimate\/ev-charger-install\/[0-9a-f]{64}$/.test(url.pathname);
      const allowed =
        url.origin === admin
          ? asset || (url.pathname === servicePath && !url.search)
          : url.origin === origin &&
            (asset || permissions || estimate || requestPage || (get && url.pathname === '/requests' && !url.search));
      assert.ok(allowed && (get || request.method === 'POST'), 'Unexpected customer request');
      if (!asset) {
        assert.equal(resourceType, 'Document');
        assert.ok(headers.get('cookie')?.split('; ').includes(site.owner), 'Missing fixture session');
      }
      if (!get) assert.equal(headers.get('origin'), url.origin);
      const dispatch = () =>
        site.worker.fetch(
          new Request(url, {
            method: request.method,
            headers,
            body: request.postData,
          }),
          site.env,
        );
      const response = await dispatch();
      if (!get) {
        const action = new URLSearchParams(request.postData).get('action');
        posts.push([action, response.status]);
        if (action === 'book') {
          assert.equal(replayBooking, undefined);
          replayBooking = dispatch;
        }
      }
      if (!asset && response.status === 303) {
        assert.equal(url.origin, origin);
        const target = response.headers.get('location');
        assert.ok(permissions ? target === '/' + url.search : /^\/requests\/[0-9a-f-]{36}$/.test(target));
      } else if (!asset) {
        assert.equal(response.status, 200);
        assert.match(response.headers.get('content-security-policy'), /script-src 'none'/);
        assert.match(response.headers.get('cache-control'), /no-store/);
      }
      await session.send('Fetch.fulfillRequest', {
        requestId,
        responseCode: response.status,
        responseHeaders: Array.from(response.headers, ([name, value]) => ({ name, value })),
        body: Buffer.from(await response.arrayBuffer()).toString('base64'),
      });
    } catch (error) {
      errors.push(error.message);
      await session.send('Fetch.failRequest', { requestId, errorReason: 'BlockedByClient' }).catch(() => {});
    }
  });
  const count = (table) => site.portal.prepare('SELECT count(*) AS n FROM ' + table).get().n;
  const noRequest = () => {
    for (const table of [
      'pricing_quote_sessions',
      'consent_records',
      'consumer_service_requests',
      'jobs',
      'lead_meter_events',
    ])
      assert.equal(count(table), 0, table);
  };
  const heading = (name) => page.getByRole('heading', { name, exact: true }).waitFor();
  const activate = async (control, key = 'Enter') => {
    await control.waitFor();
    if (phone) return control.tap();
    for (let i = 0; i < 35 && !(await control.evaluate((el) => el === document.activeElement)); i++)
      await page.keyboard.press('Tab');
    assert.ok(
      await control.evaluate((el) => el === document.activeElement && el.matches(':focus-visible')),
      'Tab to ' + (await control.innerText()),
    );
    await page.keyboard.press(key);
  };
  const link = (name) => activate(page.getByRole('link', { name, exact: typeof name === 'string' }));
  const submit = (name) => activate(page.getByRole('button', { name }));
  const check = async (control) => {
    await activate(control, 'Space');
    assert.equal(await control.isChecked(), true);
  };
  const snapshot = async (key) => {
    await page.evaluate(() => scrollTo({ top: 0, behavior: 'instant' }));
    assert.deepEqual(errors, []);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    assert.equal(await page.locator('script, iframe, select').count(), 0);
    await page.screenshot({
      fullPage: true,
      path: directory + width + '-' + colorScheme + '-customer-' + key + '.png',
    });
  };

  await page.goto(admin + servicePath);
  await heading('Question 1 of 2');
  await check(page.getByRole('radio', { name: 'Yes', exact: true }));
  await submit(/^Continue/);
  await heading('Question 2 of 2');
  const no = page.getByRole('radio', { name: 'No', exact: true });
  if (phone) await check(no);
  else {
    await activate(page.getByRole('radio', { name: 'Yes', exact: true }), 'ArrowDown');
    assert.ok(await no.isChecked());
  }
  await snapshot('qualify');
  await submit(/^See estimate/);
  await heading('Estimated price');
  const checkEstimate = async () => {
    const text = await page.locator('main').innerText();
    assert.match(text, /\$285\.00 to \$315\.00/);
    assert.match(text, /75 minutes of work/);
    assert.match(text, /90 minutes for the appointment/);
  };
  await snapshot('estimate');
  await checkEstimate();
  noRequest();
  await link('Review in your HiPower account');
  await heading('Review sharing permissions');
  const estimate = page.url();
  assert.equal(new URL(estimate).origin, origin);
  await checkEstimate();
  assert.equal(await page.getByRole('button', { name: /^Send request/ }).count(), 0);
  assert.equal(count('consumer_data_grants'), 0);
  await link('Review permissions');
  await heading('Your account');
  for (const field of ['First name', 'Email address'])
    await check(page.getByRole('checkbox', { name: field, exact: true }));
  await snapshot('sharing');
  await submit(/^Grant & Keep/);
  await page.getByRole('button', { name: /^Revoke access/ }).waitFor();
  assert.equal(count('consumer_data_grants'), 1);
  noRequest();
  await link('Return to estimate');
  await heading('Send your request');
  assert.ok(page.url() === estimate, 'Return to same estimate');
  await checkEstimate();
  const agree = page.getByRole('checkbox', { name: /These answers are correct/ });
  assert.ok(await agree.evaluate((el) => el.required && !el.checked));
  await snapshot('contact');
  await submit(/^Send request/);
  assert.ok(await agree.evaluate((el) => el.validity.valueMissing && el === document.activeElement));
  noRequest();
  await check(agree);
  await submit(/^Send request/);
  await heading('Choose a time');
  const path = new URL(page.url()).pathname;
  assert.match(path, /^\/requests\/[0-9a-f-]{36}$/);
  const reference = await page.getByText(/^Request reference · [A-F0-9]{4}(?:-[A-F0-9]{4}){2}$/).innerText();
  assert.equal(count('consumer_service_requests'), 1);
  // A customer comparing a second page should not have to restart at day one.
  await link('More times');
  await page.waitForURL(origin + path + '?page=1');
  const choice = page.getByRole('radio').first();
  await check(choice);
  const start = await choice.inputValue();
  const label = await choice.evaluate((el) => el.labels[0].textContent);
  await snapshot('times');
  await submit(/^Review time/);
  await heading('Confirm appointment');
  await page.getByText(label, { exact: true }).waitFor();
  await link('Choose another time');
  await heading('Choose a time');
  assert.equal(new URL(page.url()).search, '?page=1');
  assert.equal(await choice.inputValue(), start);
  assert.equal(await choice.isChecked(), false);
  await check(choice);
  await submit(/^Review time/);
  await heading('Confirm appointment');
  await page.getByText(label, { exact: true }).waitFor();
  await page.getByText('90 minutes', { exact: true }).waitFor();
  assert.equal(count('jobs'), 0);
  assert.equal(count('lead_meter_events'), 0);
  await snapshot('confirm');
  let submitted = false;
  const book = async () => {
    if (submitted) {
      const replay = await replayBooking();
      assert.equal(replay.headers.get('location'), path);
      return replay;
    }
    submitted = true;
    await submit(/^Book appointment/);
    await heading('Scheduled');
    assert.ok(page.url() === origin + path);
    await page.getByText(reference, { exact: true }).waitFor();
    await page.getByText(label, { exact: true }).waitFor();
    await snapshot('booked');
    assert.deepEqual(posts, [
      ['next', 200],
      ['next', 200],
      ['grant', 303],
      ['request', 303],
      ['review', 200],
      ['review', 200],
      ['book', 303],
    ]);
    await link('All requests');
    await heading('Service requests');
    await link(/Replacement offer/);
    await heading('Scheduled');
    assert.equal(page.url(), origin + path);
    await page.getByText(reference, { exact: true }).waitFor();
    return { status: posts.at(-1)[1] };
  };
  const checkInvoice = async () => {
    const before = posts.length;
    await link('All requests');
    await heading('Service requests');
    await link(/Replacement offer/);
    await heading('Invoiced');
    assert.equal(page.url(), origin + path);
    await page.getByText(reference, { exact: true }).waitFor();
    assert.doesNotMatch(await page.locator('main').innerText(), /Job marked paid|Succeeded|Pending fee|test-business/);
    assert.equal(posts.length, before);
    await snapshot('invoiced');
  };
  return { path, start, book, checkInvoice };
}
