import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { launchBrowser } from '../../../tools/audit/visual-qa.mjs';
import { withBrand } from '../src/brand.js';
import { leadFormPage } from '../src/render.js';

const { chromium } = createRequire(new URL('../../../tools/audit/package.json', import.meta.url))('playwright');
const url = 'https://private.example.com/lead-form';
const site = withBrand({
  name: 'Example', source: 'example', domain: 'example.com', brand: { primary: '#ffe600' },
  privateForm: true, leadForm: {
    fields: ['name', 'phone', 'service', 'zip'], services: ['Repair'],
    smsConsent: { requireChoice: true, text: 'Text me about this request.' },
  },
});
const html = String(leadFormPage(site, { TURNSTILE_SITE_KEY: 'fixture' }, { nonce: 'n', email: 'owner@example.com' }));

test('private request keeps errors visible and supports a manual retry', async t => {
  const browser = process.env.CHROMIUM_PATH
    ? await chromium.launch({ executablePath: process.env.CHROMIUM_PATH })
    : await launchBrowser(chromium);
  t.after(() => browser.close());
  for (const [width, height] of [[320, 640], [390, 844], [1440, 900]]) for (const colorScheme of ['light', 'dark']) {
    await t.test(width + ' ' + colorScheme, async t => {
      const hasTouch = width < 500;
      const page = await browser.newPage({ offline: true, serviceWorkers: 'block', viewport: { width, height }, colorScheme, hasTouch });
      t.after(() => page.close());
      page.setDefaultTimeout(5000);
      const errors = [];
      page.on('pageerror', e => errors.push(e.message));
      let posts = 0;
      await page.route('**/*', route => {
        const request = route.request();
        if (request.url() === url) return route.fulfill({
          contentType: 'text/html',
          headers: { 'content-security-policy': "default-src 'none'; script-src 'nonce-n' https://challenges.cloudflare.com; style-src 'nonce-n'; connect-src 'self'" },
          body: html,
        });
        if (request.url().startsWith('https://challenges.cloudflare.com/')) {
          return route.fulfill({ contentType: 'application/javascript', body: `
            window.turnstile = {
              render() { return 0 },
              getResponse() { if (window.broken) throw Error('widget unavailable'); return 'fixture' },
              reset() {}
            };
            window.__ts();
          ` });
        }
        if (request.url() !== new URL('/api/lead', url).href || request.method() !== 'POST') return route.abort();
        posts++;
        assert.match(request.postData(), /name="phone"\r\n\r\n\+1202555019[49]\r\n/);
        if (posts === 1) return route.fulfill({ status: 400, json: { error: 'phone', message: 'Check your phone number.' } });
        if (posts === 2) return route.abort();
        return route.fulfill({ json: { ok: true } });
      });
      await page.goto(url);
      const submit = page.locator('#lead button[type=submit]');
      const phone = page.locator('#phone');
      const status = page.locator('#status');
      async function checkError(message, focus) {
        await page.locator('#status[role=alert]').filter({ hasText: message }).waitFor();
        assert.ok(await focus.evaluate(el => document.activeElement === el));
        for (const element of [focus, status]) {
          const box = await element.boundingBox();
          assert.ok(box.y >= 0 && box.y + box.height <= height + 1, 'feedback and control visible together');
        }
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
        assert.equal(await submit.isEnabled(), true);
      }
      await page.fill('#name', 'Fixture');
      await phone.fill('1235550194');
      await page.fill('#email', 'request@example.com');
      await page.selectOption('#service', { index: 1 });
      await page.fill('#zip', '90001');
      await page.check('#consent');
      const choice = page.locator('label[for=sms_consent_no]');
      assert.ok((await choice.boundingBox()).height >= 44);
      if (hasTouch) {
        await choice.tap();
        await submit.tap();
        assert.equal(await submit.evaluate(el => getComputedStyle(el).filter), 'none');
      } else {
        await choice.click();
        await submit.click();
      }
      await checkError('valid US phone', phone);
      assert.equal(posts, 0);
      for (const invalid of ['(202) 555-0194 ext 4', '202555019412345678901']) {
        await phone.fill(invalid);
        assert.equal(await phone.inputValue(), invalid);
        assert.equal(await phone.evaluate(el => el.validity.patternMismatch), true);
        await submit.click();
        await checkError('valid US phone', phone);
        assert.equal(posts, 0);
      }
      await phone.fill('');
      await phone.pressSequentially('20255');
      assert.equal(await phone.inputValue(), '(202) 55');
      await phone.pressSequentially('50194');
      assert.equal(await phone.inputValue(), '(202) 555-0194');
      assert.equal(await phone.evaluate(el => el.validity.patternMismatch), false);
      await phone.fill('+1 (202) 555-0194');
      await submit.click();
      await checkError('Check your phone', phone);
      assert.equal(posts, 1);
      assert.equal(await phone.getAttribute('aria-describedby'), 'status');
      assert.equal(await phone.getAttribute('aria-invalid'), 'true');
      assert.equal(await page.getAttribute('#sms_consent_no', 'aria-describedby'), 'sms-disclosure');
      assert.equal(await page.getAttribute('#email', 'aria-describedby'), null);
      await phone.fill('2025550199');
      assert.equal(await phone.getAttribute('aria-invalid'), null);
      assert.equal(await phone.getAttribute('aria-describedby'), null);
      assert.equal(await status.textContent(), '');
      await page.evaluate(() => { window.broken = true; });
      await submit.click();
      await checkError('confirm you are human', submit);
      assert.equal(posts, 1);
      await page.evaluate(() => { window.broken = false; });
      await submit.press('Enter');
      await checkError('Check Leads before trying again', submit);
      assert.equal(posts, 2);
      assert.equal(await phone.inputValue(), '(202) 555-0199');
      assert.ok(await page.isChecked('#sms_consent_no'));
      await submit.press('Enter');
      await page.locator('.joined:focus').waitFor();
      assert.equal(posts, 3);
      assert.deepEqual(errors, []);
    });
  }
});
