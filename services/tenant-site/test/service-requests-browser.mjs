import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import { launchBrowser } from '../../../tools/audit/visual-qa.mjs';
import { path, origin as admin, replaceEstimate, service } from './_estimates.mjs';
import { account, requestFixture, submit as sendRequest } from './_service-requests.mjs';

const { chromium } = createRequire(new URL('../../../tools/audit/package.json', import.meta.url))('playwright');
const output = 'dist/audit/service-requests';
const origin = 'https://' + account;
const detail = /^\/requests\/[0-9a-f-]{36}$/;

test('a separate account request, appointment and permission withdrawal work offline without script',
  t => runJourney(t, false));

test('a superseded offer requires requalification and fresh consent after a schedule conflict',
  t => runJourney(t, true));

async function runJourney(t, restart) {
  const browser = await launchBrowser(chromium);
  t.after(() => browser.close());
  mkdirSync(output, { recursive: true });
  for (const width of [390, 1440]) for (const colorScheme of ['light', 'dark']) {
    await t.test(width + '-' + colorScheme, async t => {
      const site = await requestFixture(t);
      site.env.HIPOWER_JOBS_ENABLED = 'true';
      site.portal.exec("UPDATE workspace_availability SET opens_at='20:00',closes_at='22:00'");
      const touch = width < 768;
      const page = await browser.newPage({
        viewport: { width, height: 900 }, colorScheme, hasTouch: touch, offline: true,
        javaScriptEnabled: false, bypassCSP: false, serviceWorkers: 'block', reducedMotion: 'reduce',
      });
      t.after(() => page.close());
      page.setDefaultTimeout(4000);
      const [name, value] = site.owner.split('=');
      await page.context().addCookies([admin, origin].map(url => ({ url, name, value, httpOnly: true, secure: true })));
      const refused = [], posts = [], conflicts = [];
      const counts = () => ['consumer_service_requests', 'jobs', 'lead_meter_events', 'payments']
        .map(table => site.portal.prepare('SELECT count(*) AS n FROM ' + table).get().n);
      page.on('console', entry => {
        if (entry.type() === 'error' && !(restart && /Failed to load resource.*409/.test(entry.text()))) refused.push('console error');
      });
      // Chromium pauses the native 303 follow-up too, keeping each hop on this Worker.
      const cdp = await page.context().newCDPSession(page);
      await cdp.send('Fetch.enable');
      cdp.on('Fetch.requestPaused', async ({ requestId, request: req, resourceType }) => {
        const url = new URL(req.url);
        const posted = req.method === 'POST';
        const get = req.method === 'GET';
        const asset = get && !url.search && /^\/(?:favicon[\w.-]*|apple-touch-icon\.png|_bn\/fonts\/[\w.-]+)$/.test(url.pathname);
        const schedule = get && url.pathname === '/jobs' && ['', '?view=requests'].includes(url.search);
        const estimate = /^\/requests\/estimate\/ev-charger-install\/[0-9a-f]{64}$/.test(url.pathname);
        const allowed = url.origin === admin ? (url.pathname === path && !url.search || schedule || asset)
          : url.origin === origin && !url.search && (detail.test(url.pathname) || estimate || asset || (get && url.pathname === '/requests'));
        if (!allowed || !(get || posted)) {
          refused.push('unexpected ' + resourceType);
          return cdp.send('Fetch.failRequest', { requestId, errorReason: 'BlockedByClient' });
        }
        const headers = new Headers(req.headers);
        const action = posted ? new URLSearchParams(req.postData).get('action') : null;
        if (posted) {
          if (headers.get('origin') !== url.origin) refused.push('unexpected origin');
          posts.push(action);
        }
        const response = await site.worker.fetch(new Request(req.url, {
          method: req.method, headers, body: req.postData,
        }), site.env);
        const conflict = restart && action === 'book' && url.origin === origin &&
          detail.test(url.pathname) && response.status === 409;
        if (conflict) conflicts.push(url.href);
        if (resourceType === 'Document' && response.status !== 303 &&
            ((!conflict && response.status !== 200) || !response.headers.get('content-security-policy')?.includes("script-src 'none'"))) {
          refused.push(response.status);
        }
        await cdp.send('Fetch.fulfillRequest', {
          requestId, responseCode: response.status,
          responseHeaders: Array.from(response.headers, ([name, value]) => ({ name, value })),
          body: Buffer.from(await response.arrayBuffer()).toString('base64'),
        });
      });
      const capture = async state => {
        assert.deepEqual(refused, []);
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
        assert.equal(await page.locator('script, iframe, select').count(), 0);
        assert.doesNotMatch(await page.locator('main').innerText(), /sample@example|test-business|member|quoteSessionId/);
        await page.screenshot({ fullPage: true, path: output + '/' + t.name + '-' + state + '.png' });
      };
      const heading = name => page.getByRole('heading', { name, exact: true }).waitFor();
      const activate = el => touch ? el.tap() : el.press('Enter');
      const submit = name => activate(page.getByRole('button', { name }));
      const check = async input => {
        if (touch) await input.tap();
        else await input.press('Space');
        assert.ok(await input.isChecked());
      };
      const count = table => site.portal.prepare('SELECT count(*) AS n FROM ' + table).get().n;
      if (restart) {
        await replaceAfterConflict({ page, site, touch, activate, check, submit, heading, capture, counts, posts, conflicts });
        assert.deepEqual(refused, []);
        return;
      }
      await page.goto(admin + path);
      await heading('Question 1 of 2');
      await check(page.getByRole('radio', { name: 'Yes', exact: true }));
      await submit(/^Continue/);
      await heading('Question 2 of 2');
      await check(page.getByRole('radio', { name: 'No', exact: true }));
      await submit(/^See estimate/);
      await page.getByText('$142.50 to $157.50').waitFor();
      await capture('estimate');
      const link = page.locator('a[href^="' + origin + '/requests/estimate/"]');
      const url = new URL(await link.getAttribute('href'));
      assert.equal(url.origin, origin);
      assert.match(url.pathname, /^\/requests\/estimate\/ev-charger-install\/[0-9a-f]{64}$/);
      assert.equal(url.search + url.hash, '');
      await activate(link);
      await heading('Review your estimate');
      assert.equal(page.url(), url.href);
      await page.getByText(/No marketing or referrals/).waitFor();
      const agree = page.getByRole('checkbox', { name: /These answers are correct/ });
      assert.ok(await agree.evaluate(el => el.required && !el.checked));
      await capture('permission');
      await submit(/^Send request/);
      assert.ok(await agree.evaluate(el => el.validity.valueMissing && document.activeElement === el));
      assert.equal(count('consumer_service_requests'), 0);
      assert.equal(count('pricing_quote_sessions'), 0);
      await check(agree);
      await submit(/^Send request/);
      await heading('Choose a time');
      assert.equal(count('consumer_service_requests'), 1);
      assert.equal(count('pricing_quote_sessions'), 1);
      const requestUrl = page.url();
      assert.match(new URL(requestUrl).pathname, detail);
      const reference = await page.getByText(/^Request reference · [A-F0-9]{4}(?:-[A-F0-9]{4}){2}$/).innerText();
      assert.deepEqual(counts(), [1,0,0,0]);
      await page.goto(admin + '/jobs');
      await activate(page.getByRole('link', { name: 'View service requests', exact: true }));
      await heading('Service requests');
      await page.getByText(reference, { exact: true }).waitFor();
      await capture('request-list');
      await page.goto(requestUrl);
      await heading('Choose a time');
      const choice = page.locator('input[name=start]').first();
      const start = await choice.inputValue();
      const slot = await choice.evaluate(el => el.labels[0].textContent);
      assert.match(slot, / · 8:00–9:30 PM GMT-[56]$/);
      assert.ok(!slot.includes(new Date(start).toLocaleDateString('en-US', {
        timeZone:'UTC', weekday:'short', year:'numeric', month:'short', day:'numeric',
      })));
      await check(choice);
      await capture('times');
      await submit(/^Review time/);
      await heading('Confirm appointment');
      await page.getByText(slot, { exact: true }).waitFor();
      await page.getByText('90 minutes', { exact: true }).waitFor();
      assert.deepEqual(counts(), [1,0,0,0]);
      await capture('confirm');
      await submit(/^Book appointment/);
      await heading('Scheduled');
      assert.equal(page.url(), requestUrl);
      assert.deepEqual(counts(), [1,1,1,0]);
      const job = site.portal.prepare('SELECT scheduled_start,scheduled_end,status FROM jobs').get();
      assert.equal(job.status,'scheduled');
      assert.equal(Date.parse(job.scheduled_start), Date.parse(start));
      assert.equal(Date.parse(job.scheduled_end) - Date.parse(start), 90 * 60000);
      await page.getByText(slot, { exact:true }).waitFor();
      await capture('scheduled');
      await activate(page.getByRole('link', { name:'All requests', exact:true }));
      await heading('Service requests');
      const appointment = page.getByRole('link', { name:/Sample service/ });
      assert.ok((await appointment.innerText()).includes(slot));
      await capture('history');
      await activate(appointment);
      await heading('Scheduled');
      await page.goto(admin + '/jobs');
      await heading('Job schedule');
      await page.getByText(reference, { exact:true }).waitFor();
      await page.getByText(slot, { exact:true }).waitFor();
      await capture('schedule');
      await page.goto(requestUrl);
      await submit(/^Withdraw permission/);
      await page.getByText(/You withdrew permission/).waitFor();
      assert.deepEqual(counts(), [1,1,1,0]);
      assert.deepEqual(site.portal.prepare('SELECT scheduled_start,scheduled_end,status FROM jobs').get(), job);
      assert.equal(site.portal.prepare('SELECT status FROM lead_meter_events').get().status, 'pending');
      await capture('withdrawn');
      await page.goto(admin + '/jobs');
      await page.getByText(reference, { exact:true }).waitFor();
      await page.getByText(/Contact withdrawn/).waitFor();
      await capture('withdrawn-schedule');
      assert.deepEqual(posts, ['next', 'next', 'request', 'review', 'book', 'withdraw']);
      assert.deepEqual(refused, []);
    });
  }
}

async function replaceAfterConflict({
  page, site, touch, activate, check, submit, heading, capture, counts, posts, conflicts,
}) {
  const original = origin + await sendRequest(site);
  const link = name => page.getByRole('link', { name, exact: true });
  const confirm = async () => {
    await heading('Choose a time');
    const choice = page.locator('input[name=start]').first();
    assert.ok(!await choice.isChecked());
    await check(choice);
    await submit(/^Review time/);
    await heading('Confirm appointment');
  };
  const rejectBooking = async () => {
    await submit(/^Book appointment/);
    await heading('Check your request');
    const reopen = link('Reopen this request');
    assert.equal(await reopen.getAttribute('href'), new URL(original).pathname);
    assert.deepEqual(counts(), [1,0,0,0]);
    await activate(reopen);
  };
  await page.goto(original);
  await confirm();
  // The reviewed appointment no longer leaves room for travel.
  site.portal.exec("UPDATE workspace_availability SET closes_at='21:30'");
  await rejectBooking();
  await heading('Scheduling unavailable');
  assert.equal(await page.locator('input[name=start]').count(), 0);
  await page.getByRole('button', { name: /^Withdraw permission/ }).waitFor();
  await capture('scheduling-paused');
  site.portal.exec("UPDATE workspace_availability SET closes_at='22:00'");
  await activate(link('Check availability again'));
  await confirm();

  replaceEstimate(site.portal);
  site.env.HIPOWER_SERVICE_RELEASES.publications[service] = 'next-publication';
  const writes = () => site.portal.prepare('SELECT total_changes() AS n').get().n;
  const before = writes();
  await rejectBooking();
  await heading('This offer has changed');
  assert.equal(page.url(), original);
  assert.deepEqual(conflicts, [original, original]);
  await page.getByText('$142.50 to $157.50', { exact: true }).waitFor();
  const restart = link('Start a new estimate');
  assert.equal(await restart.getAttribute('href'), admin + path);
  assert.ok(await restart.evaluate(el => el.getBoundingClientRect().height >= 44));
  if (!touch) {
    for (let i = 0; i < 12 && !await restart.evaluate(el => el === document.activeElement); i++) {
      await page.keyboard.press('Tab');
    }
    assert.ok(await restart.evaluate(el => el === document.activeElement && el.matches(':focus-visible')));
  }
  await capture('superseded-quote');
  const navigation = page.waitForRequest(admin + path);
  await activate(restart);
  assert.equal((await navigation).headers().referer, undefined);
  await heading('Question 1 of 2');
  assert.equal(page.url(), admin + path);
  assert.equal(await page.locator('main input:checked').count(), 0);
  await check(page.getByRole('radio', { name: 'Yes', exact: true }));
  await submit(/^Continue/);
  await heading('Question 2 of 2');
  assert.equal(await page.locator('main input:checked').count(), 0);
  await check(page.getByRole('radio', { name: 'No', exact: true }));
  await submit(/^See estimate/);
  await activate(page.locator('a[href^="' + origin + '/requests/estimate/"]'));
  await heading('Replacement offer');
  await page.getByText('$285.00 to $315.00', { exact: true }).waitFor();
  await page.getByText('90 minutes', { exact: true }).waitFor();
  const permission = page.getByRole('checkbox', { name: /These answers are correct/ });
  assert.ok(await permission.evaluate(el => el.required && !el.checked));
  assert.equal(writes(), before);
  await capture('replacement-review');
  await submit(/^Send request/);
  assert.ok(await permission.evaluate(el => el.validity.valueMissing && document.activeElement === el));
  assert.equal(writes(), before);
  await check(permission);
  await submit(/^Send request/);
  await confirm();
  const replacement = page.url();
  assert.notEqual(replacement, original);
  await submit(/^Book appointment/);
  await heading('Scheduled');
  assert.equal(page.url(), replacement);
  assert.deepEqual(counts(), [2,1,1,0]);
  await capture('replacement-booked');

  await page.goto(original);
  await submit(/^Withdraw permission/);
  await page.getByText(/You withdrew permission/).waitFor();
  assert.equal(await link('Start a new estimate').count(), 0);
  await page.goto(replacement);
  await heading('Scheduled');
  assert.deepEqual(counts(), [2,1,1,0]);
  assert.deepEqual(site.portal.prepare(`SELECT r.revision_id, c.revoked_at IS NOT NULL AS withdrawn
    FROM consumer_service_requests r JOIN consent_records c ON c.id=r.consent_id
    ORDER BY r.revision_id`).all().map(row => [row.revision_id, row.withdrawn]), [['next-fsm', 0], ['version', 1]]);
  assert.deepEqual(posts, ['review', 'book', 'review', 'book', 'next', 'next', 'request', 'review', 'book', 'withdraw']);
}
