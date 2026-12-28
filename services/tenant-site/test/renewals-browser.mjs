import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { setTimeout as wait } from 'node:timers/promises';
import { launchBrowser } from '../../../tools/audit/visual-qa.mjs';
import { origin, renewalFixture } from './_renewals.mjs';
import { interceptRenewal } from './_renewal-navigation.mjs';
import { observeJourney, trackDocument } from './_journeys.mjs';
import { fingerprint } from './_compiled-worker.mjs';
import { fileURLToPath } from 'node:url';

const { chromium } = createRequire(new URL('../../../tools/audit/package.json', import.meta.url))('playwright');
const out = 'dist/audit/renewals';

async function checkFocus(page, suffix, heading, history, field, screenshot) {
  await heading.locator('span:target:focus').waitFor();
  assert.equal(page.url(), origin + '/renewals' + suffix);
  // Native fragment focus arrives before smooth scrolling finishes.
  // Do not assist scrolling in the harness. The whole heading must be
  // visible below the desktop header before the next keyboard action.
  const visibleTop = () => heading.evaluate(el => {
    const box = el.getBoundingClientRect();
    const header = document.querySelector('header');
    const edge = Math.max(0, header.getBoundingClientRect().bottom);
    // A focus outline must clear sticky chrome even when font metrics vary.
    const gap = edge > 0 && innerWidth > 1024 && innerHeight > 480 && getComputedStyle(header).position === 'sticky' ? 8 : 0;
    return box.top >= edge + gap && box.bottom <= innerHeight ? box.top : null;
  });
  let top = await visibleTop();
  for (let i = 0; i < 80; i++) {
    await wait(35);
    const next = await visibleTop();
    if (next !== null && top === next) break;
    top = next;
  }
  assert.notEqual(top, null, 'The entire fragment heading must clear the sticky header: ' + suffix);
  assert.equal(await visibleTop(), top);
  // Measure the rendered target and ring as well as the heading's line box.
  const clearance = await heading.locator('span:target:focus').evaluate(target => {
    const style = getComputedStyle(target);
    const ring = Math.max(0, parseFloat(style.outlineWidth) + parseFloat(style.outlineOffset));
    const edge = Math.max(0, document.querySelector('header').getBoundingClientRect().bottom);
    return target.getBoundingClientRect().top - ring - edge;
  });
  assert.ok(clearance >= 0, `Renewal focus outline obscured by ${-clearance}px`);
  if (screenshot) await page.screenshot({ path: screenshot });
  await page.keyboard.press('Tab');
  assert.ok(await history.evaluate(el => el.matches(':focus-visible')));
  await page.keyboard.press('Tab');
  assert.ok(await field.evaluate(el => el === document.activeElement));
}

test('owner tracks a date and reviews revisions offline with no billing or external requests', async t => {
  const journeySelected = process.env.TENANT_JOURNEY === 'theduganhouse';
  if (journeySelected) {
    assert.equal(process.env.TENANT_WORKER_SHA256, fingerprint().sha256, 'selected Worker changed');
    assert.equal(process.env.TEST_RENEWAL_WORKER, fileURLToPath(new URL('../../../dist/apps/tenant-site-worker/index.js', import.meta.url)), 'compiled renewal fixture required');
  }
  const browser = await launchBrowser(chromium);
  t.after(() => browser.close());
  mkdirSync(out, { recursive: true });
  for (const width of journeySelected ? [390, 768, 1440] : [320, 390, 768, 1440]) for (const colorScheme of ['light','dark']) {
    await t.test(width + '-' + colorScheme, async t => {
      const site = await renewalFixture(t);
      if (journeySelected) site.worker = trackDocument(site.worker, process.env.TENANT_WORKER_SHA256, 'theduganhouse');
      const page = await browser.newPage({
        viewport: { width, height: 900 }, colorScheme, offline: true,
        javaScriptEnabled: false, serviceWorkers: 'block', timezoneId: 'America/Los_Angeles', hasTouch: true,
      });
      t.after(() => page.close());
      const checkpoint = observeJourney(t, page, site.worker);
      page.setDefaultTimeout(4500);
      const [name, value] = site.owner.split('=');
      await page.context().addCookies([{ url: origin, name, value, secure: true, httpOnly: true }]);
      const refused = [];
      // page.route can miss the second leg of a 303 with a fragment. Use the
      // shared offline interceptor to deliver both unmodified Worker responses.
      await interceptRenewal(page, site, { owner: origin, failures: refused }, async (request, url) => {
        const review = /^\?subscription=(?:1|2|14|16)(?:&from=(?:2|13))?(?:&(older|newer)=[1-9]\d?)?$/.test(url.search);
        assert.equal(url.origin, origin);
        assert.ok(['/renewals', '/projects'].includes(url.pathname));
        assert.ok(['', '?history=1', '?history=2', '?page=1', '?page=2'].includes(url.search) || review);
        assert.ok(!review || (url.pathname === '/renewals' && request.method === 'GET'));
        assert.ok(!site.changes().some(row => url.href.includes(row.entry_id)));
        const response = await site.worker.fetch(request, site.env);
        if (review && (response.status !== 200 || !response.headers.get('cache-control')?.includes('no-store')
          || !response.headers.get('content-security-policy')?.includes("script-src 'none'"))) refused.push('review response');
        return response;
      });
      const capture = async state => {
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1 &&
          [...document.querySelectorAll('button,input:not([type=hidden]),.grouped-link,.navlink')].every(el => {
            const rect = el.getBoundingClientRect();
            return rect.left >= 0 && rect.right <= innerWidth + 1 && rect.height >= 44;
          })));
        await page.screenshot({ fullPage: true, path: out + '/' + t.name + '-' + state + '.png' });
      };
      const link = name => page.getByRole('link', { name, exact: true }).press('Enter');
      const submit = name => page.getByRole('button', { name, exact: true }).press('Enter');
      assert.equal((await page.goto(origin + '/projects')).status(), 200);
      await link('Renewals');
      await page.getByLabel('Service name (required)').fill('Sample membership');
      await page.getByLabel('Next renewal date (required)').fill('2028-02-29');
      await submit('Add renewal');
      await page.getByText('Sample membership', { exact: true }).waitFor();
      await page.getByRole('form', { name: 'Update date for Sample membership' })
        .getByLabel('Next renewal date (required)').fill('2028-03-12');
      await submit('Update date');
      await page.getByText(/2028-03-12/).waitFor();
      await submit('Confirm date');
      await page.getByText(/2028-03-12 · Confirmed/).waitFor();
      assert.equal(await page.getByRole('status').innerText(), 'Date confirmed.');
      await capture('calendar');
      if (journeySelected) {
        // Visit the exact fixed receipt route with the confirmed local record.
        assert.equal((await page.goto(origin + '/renewals')).status(), 200);
        await page.getByText(/2028-03-12 · Confirmed/).waitFor();
        await checkpoint();
      }
      await submit('Stop tracking');
      await page.getByText('No renewals to show').waitFor();
      await link('History');
      await page.getByText('Sample membership · Tracking stopped').waitFor();
      await capture('history');
      assert.equal(await page.locator('form, script').count(), 0);
      assert.deepEqual(site.changes().map(row => row.action), ['add','update','confirm','stop']);

      // Ten earlier entries must not hide the next subscription or lose the
      // owner on page one when a correction changes the chronological order.
      const seed = site.calendar.prepare(`INSERT INTO household_renewals
        VALUES (?,?,1,'add',?,?,?)`);
      for (let i = 1; i <= 10; i++) {
        seed.run(site.env.GREENPUT_OWNER_ID, String(i).padStart(32, '0'), 'Trial ' + i,
          '2000-02-' + String(i).padStart(2, '0'), i);
      }
      await link('Calendar');
      await page.getByLabel('Service name (required)').fill('Later membership');
      await page.getByRole('form', { name: 'Add a renewal' }).getByLabel('Next renewal date (required)').fill('2096-02-29');
      await submit('Add renewal');
      await page.getByText('Later membership', { exact: true }).waitFor();
      assert.equal(page.url(), origin + '/renewals?page=2');
      await link('Previous');
      const shortcut = page.getByRole('link', { name: 'Review 2096-02-29 on page 2' });
      await shortcut.waitFor();
      await page.getByRole('link', { name: 'Next', exact: true }).focus();
      await page.keyboard.press('Tab');
      assert.ok(await shortcut.evaluate(el => el === document.activeElement));
      await page.screenshot({ path: out + '/' + t.name + '-shortcut.png' });
      if (width < 768) await shortcut.tap();
      else await page.keyboard.press('Enter');
      const focusNext = (query, screenshot) => checkFocus(page, query + '#subscription-12',
        page.getByRole('heading', { name: 'Later membership', exact: true }),
        page.getByRole('link', { name: 'History for Later membership Subscription 12', exact: true }),
        page.getByRole('form', { name: 'Update date for Later membership', exact: true })
          .getByLabel('Next renewal date (required)'), screenshot);
      await focusNext('?page=2');
      await link('Previous');
      const trial = page.getByRole('form', { name: 'Update date for Trial 1', exact: true });
      const date = trial.getByLabel('Next renewal date (required)');
      await date.fill('2096-03-01');
      await trial.getByRole('button').press('Enter');
      await page.getByText('Upcoming · 2096-03-01').waitFor();
      assert.equal(page.url(), origin + '/renewals?page=2');
      await date.fill('10000-01-01');
      await trial.getByRole('button').press('Enter');
      await page.getByRole('alert').waitFor();
      assert.ok(await date.evaluate(el => el === document.activeElement && el.getAttribute('aria-invalid') === 'true' &&
        document.getElementById(el.getAttribute('aria-describedby')).textContent.includes('YYYY-MM-DD')));
      assert.equal(await date.inputValue(), '2096-03-01');
      await capture('rejected');
      const confirm = page.getByRole('form', { name: 'Confirm date for Trial 1', exact: true }).getByRole('button');
      if (width < 768) await confirm.tap();
      else await confirm.press('Enter');
      await page.getByText('2096-03-01 · Confirmed', { exact: false }).waitFor();
      assert.equal(page.url(), origin + '/renewals?page=2');
      await capture('reordered');
      // After the correction nine past dates precede the next renewal.
      // Both shortcuts must reach its controls at the bottom of page one.
      await link('Review 2096-02-29 on page 1');
      await focusNext('', out + '/' + t.name + '-next-renewal.png');
      // Re-enter the page from its normal navigation so the same-page
      // shortcut starts at the top, without a pre-existing fragment.
      await link('Next');
      await link('Previous');
      const samePage = page.getByRole('link', { name: 'Review 2096-02-29', exact: true });
      await page.getByRole('link', { name: 'Next', exact: true }).focus();
      await page.keyboard.press('Tab');
      assert.ok(await samePage.evaluate(el => el.matches(':focus-visible')));
      if (width < 768) await samePage.tap();
      else await page.keyboard.press('Enter');
      await focusNext('?page=1');
      await link('Next');
      const firstHistory = page.getByRole('link', { name: 'History for Trial 1 Subscription 2', exact: true });
      await firstHistory.tap();
      await page.getByRole('heading', { name: 'Subscription history' }).waitFor();
      assert.equal(page.url(), origin + '/renewals?subscription=2');
      assert.ok(!(await page.locator('main').innerText()).includes('Later membership'));
      await page.getByText('Change 3 · Date confirmed', { exact: true }).waitFor();
      assert.equal(await page.getByRole('heading', { name: 'More changes' }).count(), 0);
      await link('Calendar');
      await firstHistory.waitFor();
      assert.equal(page.url(), origin + '/renewals?page=2');
      await link('History');
      await page.getByText(/From 2000-02-01 to 2096-03-01/).waitFor();
      await capture('corrections');
      assert.equal(site.changes().length, 17);

      // Same timestamps, same service name on another owner and more than
      // ten revisions. Both halves must stay visible after tracking stops.
      const latest = site.changes().at(-1);
      const insert = site.calendar.prepare('INSERT INTO household_renewals VALUES (?,?,?,?,?,?,?)');
      for (let n = 4; n <= 12; n++) {
        insert.run(latest.owner_id, latest.entry_id, n, 'update', 'Trial 1',
          '2096-03-' + String(n).padStart(2, '0'), latest.recorded_at);
      }
      insert.run('unrelated', latest.entry_id, 1, 'add', 'Trial 1', '2080-12-01', latest.recorded_at);
      await link('Calendar');
      await link('Next');
      await page.getByRole('form', { name: 'Stop tracking for Trial 1', exact: true }).getByRole('button').tap();
      await page.getByRole('status').waitFor();
      await link('History');
      const stopped = page.getByRole('link', { name: /^Trial 1 · Tracking stopped/ });
      await stopped.waitFor();
      await page.getByRole('link', { name: 'Next', exact: true }).focus();
      await page.keyboard.press('Tab');
      assert.ok(await stopped.evaluate(el => el.matches(':focus-visible')));
      await page.keyboard.press('Enter');
      await page.getByText('Change 13 · Tracking stopped', { exact: true }).waitFor();
      const selected = origin + '/renewals?subscription=2&from=13';
      const historyPage = async (count, direction) => {
        const header = page.getByRole('navigation', { name: 'Primary' }).getByRole('link');
        assert.deepEqual(await header.allTextContents(), ['Calendar', 'All changes', 'Sign out']);
        assert.equal(await header.evaluateAll(links => new Set(links.map(el => el.getBoundingClientRect().top)).size), 1);
        const rows = page.locator('main section').first().getByRole('listitem');
        assert.equal(await rows.count(), count);
        const pager = page.locator('main section').filter({ has: page.getByRole('heading', { name: 'More changes' }) });
        const target = pager.getByRole('link', { name: direction, exact: true });
        assert.equal(await pager.getByRole('link').count(), 1);
        const last = await rows.last().boundingBox();
        const button = await target.boundingBox();
        assert.ok(button.y >= last.y + last.height && button.height >= 44 && button.width >= 44);
        await header.last().focus();
        await page.keyboard.press('Tab');
        assert.ok(await target.evaluate(el => el.matches(':focus-visible')));
        return target;
      };
      assert.equal(page.url(), selected);
      const older = await historyPage(10, 'Older');
      assert.doesNotMatch(await page.locator('main').innerText(), /Later membership|2080-12-01|Sample membership/);
      await page.getByText(/From 2096-03-01 to 2096-03-04/).waitFor();
      await capture('stopped');
      await older.tap();
      await page.getByText('Change 1 · Added', { exact: true }).waitFor();
      assert.equal(page.url(), selected + '&older=4');
      await page.getByText(/From 2000-02-01 to 2096-03-01/).waitFor();
      await historyPage(3, 'Newer');
      assert.equal(await page.locator('form,script').count(), 0);
      await capture('earliest');
      await page.keyboard.press('Enter');
      await page.getByText('Change 13 · Tracking stopped', { exact: true }).waitFor();
      await link('All changes');
      await stopped.waitFor();
      assert.equal(page.url(), origin + '/renewals?history=1');
      // An older correction selected in the full feed stays reachable without
      // making the owner count back through all the subscription's revisions.
      await link('Next');
      const correction = page.getByRole('link', { name: /^Trial 1 · Date updated Subscription 2 · Change 2 · / });
      await correction.press('Enter');
      const jump = page.getByRole('link', { name: 'Show change 2 Selected in History', exact: true });
      await jump.waitFor();
      await page.getByText('Change 13 · Tracking stopped', { exact: true }).waitFor();
      await page.getByRole('link', { name: 'Sign out', exact: true }).focus();
      await page.keyboard.press('Tab');
      assert.ok(await jump.evaluate(el => el === document.activeElement && el.matches(':focus-visible')));
      await capture('selected-link');
      if (width < 768) await jump.tap();
      else await page.keyboard.press('Enter');
      await page.getByText(/Selected in History · From 2000-02-01 to 2096-03-01/).waitFor();
      assert.equal(page.url(), origin + '/renewals?subscription=2&from=2&older=3');
      assert.equal(await page.locator('form,script').count(), 0);
      assert.equal(await jump.count(), 0);
      await capture('selected-change');
      await link('All changes');
      await correction.waitFor();
      assert.equal(page.url(), origin + '/renewals?history=2');
      assert.equal(site.changes().length, 28);

      // Eleven identical dates span two pages. Subscription 14 was added
      // second among them but sorts tenth. A correction moves it to page two.
      for (let n = 21; n >= 11; n--) {
        seed.run(site.env.GREENPUT_OWNER_ID, String(n).padStart(32, '0'), 'Sample service', '1999-01-01', n);
      }
      await link('Calendar');
      const heading = page.getByRole('heading', { name: 'Sample service · Subscription 14', exact: true });
      const history = page.getByRole('link', { name: 'History for Sample service Subscription 14', exact: true });
      const update = page.getByRole('form', { name: 'Update date for Sample service · Subscription 14', exact: true });
      const field = update.getByLabel('Next renewal date for #14 (required)', { exact: true });
      const focus = suffix => checkFocus(page, suffix + '#subscription-14', heading, history, field);
      await heading.waitFor();
      assert.equal(await page.getByRole('heading', { name: /^Sample service · Subscription / }).count(), 10);
      await history.press('Enter');
      await page.getByText(/Subscription 14 · Next date 1999-01-01/).waitFor();
      await link('Calendar');
      await focus('');
      await field.fill('2000-02-05');
      const apply = update.getByRole('button', { name: 'Update date for #14', exact: true });
      if (width < 768) await apply.tap();
      else await apply.press('Enter');
      await page.waitForURL(origin + '/renewals?page=2#subscription-14');
      await focus('?page=2');
      assert.equal(await field.inputValue(), '2000-02-05');
      for (const action of ['Confirm date', 'Stop tracking']) {
        assert.ok(await page.getByRole('button', { name: action + ' for #14', exact: true }).isVisible());
      }
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
      await page.screenshot({ path: out + '/' + t.name + '-matching-renewal.png' });
      await history.press('Enter');
      await page.getByText(/Subscription 14 · Next date 2000-02-05/).waitFor();
      await page.getByText(/From 1999-01-01 to 2000-02-05/).waitFor();
      await link('All changes');
      const edited = page.getByRole('link', { name: /^Sample service · Date updated Subscription 14 · Change 2 · / });
      await edited.press('Enter');
      await page.getByText(/Selected in History · From 1999-01-01 to 2000-02-05/).waitFor();
      await link('Calendar');
      await focus('?page=2');
      const matching = site.changes().filter(row => row.label === 'Sample service');
      assert.equal(matching.length, 12);
      assert.equal(matching.at(-1).entry_id, matching[1].entry_id);
      assert.equal(matching.at(-1).next_date, '2000-02-05');

      // Another tab moves one more duplicate onto page two. Confirming the
      // old date must not confirm its replacement or strand the owner.
      await link('Previous');
      const stale = page.getByRole('button', { name: 'Confirm date for #15', exact: true });
      await stale.waitFor();
      const other = await site.open();
      const editing = other.forms.find(row => row.command === 'update' && row.id === matching[2].entry_id);
      assert.ok(editing);
      const correctionResult = await other.submit('update', { ...editing, date: '2000-02-04' });
      assert.equal(correctionResult.headers.get('location'), '/renewals?page=2#subscription-15');
      const before = site.changes();
      const posted = page.waitForResponse(response => response.request().method() === 'POST');
      if (width < 768) await stale.tap();
      else await stale.press('Enter');
      assert.equal((await posted).status(), 409);
      await page.getByRole('alert').waitFor();
      const review = page.getByRole('link', { name: 'Review subscription 15 Sample service · 2000-02-04', exact: true });
      if (width >= 768) {
        await page.getByRole('navigation', { name: 'Primary' }).getByRole('link').last().focus();
        await page.keyboard.press('Tab');
      }
      await page.screenshot({ path: out + '/' + t.name + '-stale-confirmation.png' });
      assert.equal(await review.count(), 1);
      if (width < 768) await review.tap();
      else {
        assert.ok(await review.evaluate(el => el.matches(':focus-visible')));
        await page.keyboard.press('Enter');
      }
      const corrected = page.getByRole('form', { name: 'Update date for Sample service · Subscription 15', exact: true })
        .getByLabel('Next renewal date for #15 (required)', { exact: true });
      await checkFocus(page, '?page=2#subscription-15',
        page.getByRole('heading', { name: 'Sample service · Subscription 15', exact: true }),
        page.getByRole('link', { name: 'History for Sample service Subscription 15', exact: true }),
        corrected, out + '/' + t.name + '-stale-return.png');
      assert.equal(await corrected.inputValue(), '2000-02-04');
      assert.equal(await field.inputValue(), '2000-02-05');
      assert.deepEqual(site.changes(), before);

      // A stopped twin must lead back to its own read-only timeline.
      // Subscription 17 still has the same name and date as 16.
      await link('Previous');
      const oldConfirm = page.getByRole('button', { name: 'Confirm date for #16', exact: true });
      const twin = page.getByRole('button', { name: 'Confirm date for #17', exact: true });
      await oldConfirm.waitFor();
      await twin.waitFor();
      const secondTab = await site.open();
      const stopping = secondTab.forms.find(row => row.command === 'stop' && row.id === matching[3].entry_id);
      assert.ok(stopping);
      assert.equal((await secondTab.submit('stop', stopping)).status, 303);
      const frozen = site.changes();
      const failed = page.waitForResponse(response => response.request().method() === 'POST');
      if (width < 768) await oldConfirm.tap();
      else await oldConfirm.press('Enter');
      const conflict = await failed;
      assert.equal(conflict.status(), 409);
      assert.match(conflict.headers()['content-security-policy'], /script-src 'none'/);
      assert.match(await page.getByRole('alert').innerText(), /Tracking has stopped for this subscription/);
      const recovery = page.getByRole('link', {
        name: 'View history for subscription 16 Sample service · 1999-01-01', exact: true,
      });
      assert.equal(await page.locator('form,script').count(), 0);
      await page.getByRole('link', { name: 'Sign out', exact: true }).focus();
      await page.keyboard.press('Tab');
      assert.ok(await recovery.evaluate(el => el.matches(':focus-visible')));
      await capture('stale-stopped');
      if (width < 768) await recovery.tap();
      else await page.keyboard.press('Enter');
      await page.getByText('Subscription 16 · Tracking stopped. Last date 1999-01-01', { exact: true }).waitFor();
      assert.equal(page.url(), origin + '/renewals?subscription=16');
      await page.getByText('Change 2 · Tracking stopped', { exact: true }).waitFor();
      assert.equal(await page.locator('form,script').count(), 0);
      await capture('stale-stopped-history');
      await link('Calendar');
      await twin.waitFor();
      assert.equal(await oldConfirm.count(), 0);
      assert.deepEqual(site.changes(), frozen);
      assert.deepEqual(refused, []);
    });
  }
});
