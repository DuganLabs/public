// node --test services/tenant-site/test/job-schedule-browser.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { launchBrowser } from '../../../tools/audit/visual-qa.mjs';
import { host, jobFixture } from './_jobs.mjs';

const { chromium } = createRequire(new URL('../../../tools/audit/package.json', import.meta.url))('playwright');
const folder = 'dist/audit/job-schedule';
const origin = 'https://' + host;

test('HiPower owner reviews appointments and payment records without client scripts', async t => {
  const browser = await launchBrowser(chromium);
  t.after(() => browser.close());
  const site = await jobFixture(t);
  site.sample();
  site.env.HIPOWER_INVOICE_REVIEW_ENABLED = 'true';
  site.business.exec(`UPDATE jobs SET total=30000 WHERE id='internal-1003';
    INSERT INTO job_line_items(id,job_id,description,quantity,unit_price,total)
    VALUES ('first','internal-1003','Undisclosed line',1,15000,15000),
           ('second','internal-1003','Undisclosed line',3,5000,15000);
    UPDATE payments SET amount=30000,created_at='2026-10-10 14:12:00' WHERE status='succeeded';
    UPDATE payments SET amount=15000,created_at='2026-10-10 14:16:00' WHERE status='refunded';`);
  const unchanged = () => site.business.prepare('SELECT total_changes() AS n').get().n;
  const inspect = async (width, colorScheme, phase = '') => {
    const before = unchanged();
    await t.test(width + '-' + colorScheme + (phase ? '-' + phase : ''), async t => {
      const touch = width === 390 || width === 768;
      const page = await browser.newPage({
        viewport: { width, height: 844 }, colorScheme, hasTouch: touch, offline: true,
        javaScriptEnabled: false, bypassCSP: false, serviceWorkers: 'block', reducedMotion: 'reduce',
      });
      t.after(() => page.close());
      page.setDefaultTimeout(4000);
      const [name, value] = site.owner.split('=');
      await page.context().addCookies([{ url: origin, name, value, secure: true, httpOnly: true }]);
      const errors = [];
      await page.route('**/*', async route => {
        const req = route.request();
        const url = new URL(req.url());
        const navigation = req.isNavigationRequest() && (url.pathname === '/' && !url.search
          || url.pathname === '/jobs' && ['', '?view=history'].includes(url.search));
        const asset = !url.search && /^\/(?:_bn\/fonts\/[\w.-]+|favicon[\w.-]*|apple-touch-icon\.png)$/.test(url.pathname);
        if (url.origin !== origin || req.method() !== 'GET' || !(navigation || asset)) {
          errors.push('unexpected request');
          return route.abort();
        }
        const response = await site.worker.fetch(new Request(url, { headers: await req.allHeaders() }), site.env);
        if (response.status !== 200) errors.push(response.status);
        if (url.pathname === '/jobs' && !response.headers.get('content-security-policy')?.includes("script-src 'none'")) {
          errors.push('Unexpected script policy');
        }
        return route.fulfill({ status: response.status, headers: Object.fromEntries(response.headers),
          body: Buffer.from(await response.arrayBuffer()) });
      });
      const navigate = async (label, destination) => {
        const link = page.getByRole('link', { name: label, exact: true });
        if (touch) await link.tap();
        else {
          await link.focus();
          assert.ok(await link.evaluate(el => document.activeElement === el));
          await link.press('Enter');
        }
        await page.waitForURL(origin + destination);
      };
      const capture = async (key, fullPage = true) => {
        assert.deepEqual(errors, []);
        assert.equal(await page.locator('h1').innerText(), 'Job schedule');
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
        assert.equal(await page.locator('form,script,iframe,input:not(footer input[name="bn-appearance"]),button').count(), 0);
        assert.equal(await page.locator('footer input[name="bn-appearance"][type=radio]').count(), 3);
        assert.doesNotMatch(await page.locator('main').innerText(), /Undisclosed|restricted-|private-receipt|internal-|north-tech|@/);
        await page.screenshot({ fullPage, path: folder + '/' + t.name + '-' + key + '.png' });
      };
      const openInvoice = async disclosure => {
        assert.equal(await page.locator('details[open]').count(), 0);
        assert.ok(await disclosure.evaluate(el => el.getBoundingClientRect().height >= 44));
        if (touch) await disclosure.tap();
        else {
          for (let i = 0; i < 12 && !await disclosure.evaluate(el => el === document.activeElement); i++) await page.keyboard.press('Tab');
          assert.ok(await disclosure.evaluate(el => el === document.activeElement && el.matches(':focus-visible')));
          await page.keyboard.press('Enter');
        }
        const opened = page.locator('details[open]');
        assert.equal(await opened.count(), 1);
        return opened;
      };
      const closeInvoice = async disclosure => {
        if (touch) await disclosure.tap();
        else await page.keyboard.press('Space');
        assert.equal(await page.locator('details[open]').count(), 0);
      };
      if (phase) await page.goto(origin + '/jobs?view=history');
      else {
        await page.goto(origin);
        await navigate('Job schedule', '/jobs');
        await capture('open');
        assert.ok(await page.getByRole('heading', { name: 'Job #1001 · In progress' }).isVisible());
        assert.ok(await page.getByText('2026-11-01 05:30 – 06:30 UTC').isVisible());
        assert.ok(await page.getByText('Payment records · Unknown').isVisible());
        await navigate('View job history', '/jobs?view=history');
        await capture('history');
      }
      assert.ok(await page.getByRole('heading', { name: 'Job #1003 · Marked paid', exact: true }).isVisible());
      assert.ok(await page.getByText('This job status does not confirm a payment.').isVisible());
      assert.ok(await page.getByText(/Payment records · Succeeded, Refunded/).isVisible());
      assert.ok(await page.getByText('Appointment time unknown').isVisible());
      if (phase === 'same-number') {
        const session = await page.context().newCDPSession(page);
        const { nodes } = await session.send('Accessibility.getFullAXTree');
        const names = nodes.filter(n => !n.ignored && n.role.value === 'DisclosureTriangle').map(n => n.name.value);
        for (const [slot, time, amount, other] of [['late', '06:30', '21.00', '20.00'], ['early', '05:30', '20.00', '21.00']]) {
          const label = 'Job #3101 · 2025-11-02 ' + time + ' UTC';
          assert.ok(await page.getByRole('heading', { name: label + ' · Invoiced', exact: true }).isVisible());
          const summary = 'Invoice details · ' + label;
          assert.equal(names.filter(name => name === summary).length, 1, JSON.stringify(names));
          const disclosure = page.locator('summary').filter({ hasText: summary });
          const opened = await openInvoice(disclosure);
          assert.ok(await disclosure.evaluate(el => {
            const rect = el.getBoundingClientRect();
            return el.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2));
          }));
          assert.ok(await opened.getByRole('list', { name: 'Invoice records for ' + label, exact: true }).isVisible());
          const text = await opened.innerText();
          assert.ok(text.includes('Invoice total · ' + amount + ' USD'));
          assert.ok(!text.includes('Invoice total · ' + other + ' USD'));
          await disclosure.evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
          // Record the resting disclosure once Chromium's transient tap feedback has faded.
          if (touch) await page.waitForTimeout(350);
          await capture(slot, false);
          await closeInvoice(disclosure);
          assert.equal(unchanged(), before);
        }
        if (touch) await page.waitForTimeout(350);
        await capture('comparison');
        await navigate('View open jobs', '/jobs');
        assert.deepEqual(errors, []);
        assert.equal(unchanged(), before);
        return;
      }
      const disclosure = page.locator('summary').filter({ hasText:'Invoice details · Job #' + (phase ? '1005' : '1003') });
      const review = await (await openInvoice(disclosure)).innerText();
      if (phase) {
        assert.match(review,/Invoice total · 300\.02 USD/);
        assert.match(review,/2 payment records marked Succeeded/);
        assert.match(review,/Balance, void status and settlement are unverified/);
        assert.doesNotMatch(review,/duplicate charge|balance due|No linked payment records/i);
        if (phase === 'two-successes') {
          assert.equal((review.match(/150\.01 USD · Succeeded/g) ?? []).length,2);
          assert.doesNotMatch(review,/Only the latest|USD · Failed/);
        } else {
          assert.match(review,/5 linked payment records/);
          assert.doesNotMatch(review,/150\.01 USD/);
          if (phase === 'latest-three') {
            assert.match(review,/Only the latest 3 payment records are shown/);
            assert.equal((review.match(/300\.02 USD · Failed/g) ?? []).length,3);
          } else {
            assert.match(review,/Invoice issue time unknown/);
            assert.match(review,/Payment details unavailable/);
            assert.doesNotMatch(review,/records are shown|USD · Failed/);
          }
        }
        await page.evaluate(()=>window.scrollTo({top:0,behavior:'instant'}));
      } else {
        assert.match(review,/Invoice total · 300\.00 USD/);
        assert.match(review,/2 lines match the invoice total/);
        assert.match(review,/300\.00 USD · Succeeded/);
        assert.match(review,/Original payment 150\.00 USD · Refunded/);
        assert.match(review,/Refund amount unavailable/);
      }
      await capture('invoice');
      await closeInvoice(disclosure);
      assert.equal(await page.getByText(phase ? '2 payment records marked Succeeded' : 'Invoice total · 300.00 USD').isVisible(),false);
      assert.equal(unchanged(),before);
      await navigate('View open jobs', '/jobs');
      await navigate('Administration', '/');
      assert.deepEqual(errors, []);
      assert.equal(unchanged(), before);
    });
  };
  for (const width of [320, 390, 768, 1440]) for (const colorScheme of ['light', 'dark']) await inspect(width,colorScheme);

  // Add the attempts to one more invoice between read-only reviews. Leave
  // the original refund, payment and appointment evidence unchanged.
  site.add(1005,'invoiced','2025-01-01T10:00:00Z','2025-01-01T11:00:00Z');
  site.business.exec(`UPDATE jobs SET total=30002,invoiced_at='2025-01-02T10:15:00Z' WHERE id='internal-1005';
    INSERT INTO job_line_items(id,job_id,description,quantity,unit_price,total)
      VALUES ('split','internal-1005','Undisclosed line',1,30002,30002)`);
  site.paymentAttempts(1005,'succeeded');
  for (const phase of ['two-successes','latest-three','missing-time']) {
    if (phase === 'latest-three') site.paymentAttempts(1005,'failed');
    if (phase === 'missing-time') site.business.exec("UPDATE jobs SET invoiced_at=NULL WHERE id='internal-1005'");
    await inspect(390,'light',phase);
    await inspect(1440,'dark',phase);
  }
  site.repeatedNumbers();
  for (const width of [320, 390, 768, 1440]) for (const colorScheme of ['light', 'dark']) await inspect(width, colorScheme, 'same-number');
});
