import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { launchBrowser } from '../../../tools/audit/visual-qa.mjs';
import { bnField } from '../src/components.js';
import { bnPickerSource, PICKER_CSS } from '../src/picker.js';
import { iconSprite, pickerIcons } from '../src/icons.js';

const { chromium, webkit, devices } = createRequire(new URL('../../../tools/audit/package.json', import.meta.url))('playwright');
const fields = String(bnField({
  type: 'select', id: 'method', name: 'method', label: 'Delivery', required: true,
  options: [{ value: '', label: 'Choose' }, { value: 'rail', label: 'Rail' }],
})) + '<label>Day<input type="date" name="day" id="day" value="2028-02-28" min="2028-02-27" max="2028-02-29" required></label>';
const markup = (sheet = true) => `<meta name="viewport" content="width=device-width,initial-scale=1">
  <style>form {display:grid; gap:1rem} label {display:block;line-height:2rem} ${sheet ? PICKER_CSS : ''}</style><form>${fields}<button>Send</button></form>${iconSprite(pickerIcons)}
  <script>
    window.nativeEvents = []; window.changes = [];
    for (const type of ['pointerdown','touchstart','mousedown','click','focus','keydown']) {
      document.addEventListener(type, e => {
        if (e.target.matches?.('#method,#day')) nativeEvents.push(type + ':' + e.target.id);
      }, true);
    }
    for (const type of ['input','change']) {
      document.addEventListener(type, e => changes.push(type + ':' + e.target.id));
    }
    ${bnPickerSource()}
  </script>`;

// WebKit with mobile emulation cannot observe an iOS system sheet. Assert the
// underlying condition: no native activation or focus alongside a custom panel.
for (const engine of [webkit, chromium]) {
  test(engine.name() + ' mobile touch: single picker activation and native fallback', async t => {
    const browser = engine === webkit ? await webkit.launch() : process.env.CHROMIUM_PATH
      ? await chromium.launch({ executablePath: process.env.CHROMIUM_PATH }) : await launchBrowser(chromium);
    t.after(() => browser.close());
    const device = engine === webkit ? devices['iPhone 13'] : devices['Pixel 7'];
    const options = { ...device, offline: true, serviceWorkers: 'block', locale: 'fr-FR' };
    for (const colorScheme of ['light','dark']) {
      const page = await browser.newPage({ ...options, colorScheme });
      page.setDefaultTimeout(4000);
      const errors = [];
      page.on('pageerror', e => errors.push(e.message));
      await page.setContent(markup());
      const panel = page.locator('[data-bn="picker-panel"]');
      const method = page.getByRole('combobox', { name: 'Delivery' });
      const day = page.getByRole('button', { name: 'Day', exact: true });
      const native = page.locator('#method');
      const data = () => page.evaluate(() => Object.fromEntries(new FormData(document.forms[0])));
      const restored = async trigger => {
        assert.equal(await panel.count(), 0);
        assert.ok(await trigger.evaluate(el => document.activeElement === el));
      };
      await method.waitFor();
      assert.ok(await native.evaluate(el => el.inert && el.tabIndex === -1 && el.getAttribute('aria-hidden') === 'true'));
      assert.ok(await method.evaluate(el => el.labels[0].control === el));
      assert.equal(await method.getAttribute('aria-required'), 'true');
      assert.equal(await native.evaluate(el => el.willValidate && el.validity.valueMissing), true);
      assert.equal(await page.evaluate(() => document.forms[0].reportValidity()), false);
      await restored(method);
      assert.equal(await method.getAttribute('aria-invalid'), 'true');
      assert.ok(await page.getByRole('alert').innerText());

      async function activate(trigger, label, role) {
        for (const action of [() => trigger.tap(), () => label.tap({position:{x:12,y:12}}), () => trigger.press('Alt+ArrowDown')]) {
          await action();
          await panel.waitFor();
          assert.equal(await panel.count(), 1);
          assert.equal(await panel.getAttribute('role'), role);
          assert.equal(await trigger.getAttribute('aria-controls'), await panel.getAttribute('id'));
          await page.keyboard.press('Escape');
          await restored(trigger);
        }
      }
      await activate(method, page.locator('label[for]').first(), 'listbox');
      assert.equal((await data()).method, '');
      assert.deepEqual(await page.evaluate(() => changes), []);
      await method.press('Enter');
      await page.keyboard.press('End');
      await page.keyboard.press('Enter');
      await restored(method);
      assert.equal((await data()).method, 'rail');
      assert.equal(await page.getByRole('alert').count(), 0);
      const events = ['input:method', 'change:method'];
      assert.deepEqual(await page.evaluate(() => changes), events);

      // Windows WebKit may expose date as a text input. Keep that real
      // fallback and always exercise the enhanced date on Chromium.
      const typed = await page.locator('#day').evaluate(el => el.type === 'date');
      if (typed) {
        await activate(day, page.locator('label').filter({ hasText: 'Day' }), 'dialog');
        assert.equal((await data()).day, '2028-02-28');
        await day.press('Space');
        assert.equal(await panel.locator('[data-day="2028-02-26"]').getAttribute('aria-disabled'), 'true');
        await panel.locator('[data-day="2028-02-29"]').tap();
        await panel.getByRole('button', { name: 'Apply' }).tap();
        await restored(day);
        assert.equal((await data()).day, '2028-02-29');
        assert.match(await day.textContent(), /février/);
        events.push('input:day', 'change:day');
        await day.tap();
        await panel.waitFor();
        await page.locator('#day').evaluate(el => { el.readOnly = true; });
        await panel.waitFor({ state:'detached' });
        assert.equal(await day.count(), 0);
        await page.locator('#day').evaluate(el => { el.readOnly = false; });
        await day.waitFor();
        assert.equal((await data()).day, '2028-02-29');
      } else {
        assert.equal(engine, webkit);
        assert.equal(await day.count(), 0);
        assert.equal(await page.locator('#day').evaluate(el => el.inert), false);
      }
      t.diagnostic(colorScheme + ' · date ' + (typed ? 'enhanced' : 'unsupported, native text fallback'));
      assert.deepEqual(await page.evaluate(() => changes), events);
      assert.equal(await page.evaluate(() => document.forms[0].reportValidity()), true);

      await native.evaluate(el => { el.focus(); el.disabled = true; });
      assert.equal(await method.isDisabled(), true);
      assert.equal('method' in await data(), false);
      await native.evaluate(el => { el.disabled = false; el.form.reset(); });
      assert.equal((await data()).method, '');
      await method.tap();
      await panel.waitFor();
      await page.locator('form').evaluate((form, html) => { form.innerHTML = html; }, fields);
      await panel.waitFor({ state: 'detached' });
      await page.addScriptTag({ content: bnPickerSource() });
      await method.tap();
      await panel.waitFor();
      await native.evaluate(el => { el.dataset.bnPicker = 'native'; });
      await panel.waitFor({ state: 'detached' });
      assert.equal(await native.evaluate(el => el.inert || el.tabIndex !== 0), false);
      assert.equal(await page.locator('label').first().getAttribute('for'), 'method');
      assert.equal(await native.getAttribute('aria-hidden'), null);
      await native.evaluate(el => { delete el.dataset.bnPicker; });
      await method.tap();
      await panel.waitFor();
      await page.keyboard.press('Escape');
      await restored(method);
      assert.deepEqual(await page.evaluate(() => nativeEvents), []);
      assert.deepEqual(errors, []);
      await page.close();
    }
    for (const javaScriptEnabled of [false, true]) {
      const page = await browser.newPage({ ...options, javaScriptEnabled });
      await page.setContent(markup(!javaScriptEnabled));
      assert.equal(await page.locator('[data-bn-picker-trigger]').count(), 0);
      await page.getByRole('combobox', { name: 'Delivery' }).selectOption('rail');
      assert.equal(await page.locator('#method').inputValue(), 'rail');
      assert.equal(await page.locator('#day').evaluate(el => el.inert), false);
      await page.close();
    }
  });
}
