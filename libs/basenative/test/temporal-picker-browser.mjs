import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { launchBrowser } from '../../../tools/audit/visual-qa.mjs';
import { TEMPORAL_PICKER_CSS, TEMPORAL_PICKER_SOURCE } from '../src/temporal-picker.js';

const { chromium } = createRequire(new URL('../../../tools/audit/package.json', import.meta.url))('playwright');

test('temporal panel preserves local form values and native constraints', async t => {
  const browser = process.env.CHROMIUM_PATH ?
    await chromium.launch({ executablePath: process.env.CHROMIUM_PATH }) : await launchBrowser(chromium);
  t.after(() => browser.close());
  const page = await browser.newPage({
    offline: true, bypassCSP: false, serviceWorkers: 'block', hasTouch: true,
    timezoneId: 'America/Los_Angeles', viewport: { width: 320, height: 740 },
  });
  page.setDefaultTimeout(3500);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.setContent('<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'nonce-test\'; style-src \'nonce-test\'">' +
    '<style nonce="test">' + TEMPORAL_PICKER_CSS + '</style>' +
    '<form><label>Appointment<input name="slot"></label><div data-bn="picker-panel" role="dialog" aria-label="Appointment"></div></form>' +
    '<script nonce="test">' + TEMPORAL_PICKER_SOURCE + '</script>');
  const open = attrs => page.evaluate(attrs => {
    const panel = document.querySelector('[role="dialog"]');
    const input = document.createElement('input');
    input.name = 'slot';
    for (const [name,value] of Object.entries(attrs)) input.setAttribute(name, value);
    document.querySelector('[name="slot"]').replaceWith(input);
    panel.replaceChildren();
    window.calls = [];
    input.form.onsubmit = event => { event.preventDefault(); calls.push('submit'); };
    renderTemporalPicker({
      input, panel,
      icon: () => document.createElementNS('http://www.w3.org/2000/svg','svg'),
      cancel: () => calls.push('cancel'),
      commit: value => {
        input.value = value;
        calls.push([...new FormData(input.form)]);
      },
    }).focus();
  }, attrs);
  const calls = () => page.evaluate(() => window.calls);
  const button = name => page.getByRole('button', { name, exact: true });
  const clock = name => page.getByRole('spinbutton', { name, exact: true });
  const activeDay = () => page.evaluate(() => document.activeElement.dataset.day);
  const fits = async () => assert.ok(await page.evaluate(() =>
    document.documentElement.scrollWidth <= innerWidth &&
    [...document.querySelectorAll('button,input')].every(el => el.getBoundingClientRect().right <= innerWidth)));

  await t.test('one tab stop in the month grid and explicit approval on leap day', async () => {
    await open({ type: 'date', value: '2024-01-31' });
    assert.equal(await activeDay(), '2024-01-31');
    await page.keyboard.press('PageDown');
    assert.equal(await activeDay(), '2024-02-29');
    assert.match(await page.getByRole('status').innerText(), /January 31, 2024/);
    await page.keyboard.press('Home');
    assert.equal(await activeDay(), '2024-02-25');
    await page.keyboard.press('End');
    assert.equal(await activeDay(), '2024-03-02');
    await page.keyboard.press('ArrowUp');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowLeft');
    assert.equal(await activeDay(), '2024-02-29');
    assert.equal(await page.locator('[role="grid"] [tabindex="0"]').count(), 1);
    await page.keyboard.press('Enter');
    assert.deepEqual(await calls(), []);
    await button('Apply').tap();
    assert.deepEqual(await calls(), [[['slot','2024-02-29']]]);
    await fits();
  });

  await t.test('unavailable days, cancellation and optional clearing', async () => {
    await open({ type: 'date', min: '2024-02-27', max: '2024-03-01', step: '2' });
    assert.equal(await button('Wednesday, February 28, 2024').getAttribute('aria-disabled'), 'true');
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowLeft');
    assert.equal(await activeDay(), '2024-02-28');
    await page.keyboard.press('Enter');
    await button('Apply').tap();
    assert.deepEqual(await calls(), []);
    await button('Thursday, February 29, 2024').tap();
    await button('Cancel').tap();
    assert.deepEqual(await calls(), ['cancel']);
    await open({ type: 'time', value: '07:15' });
    await button('Clear').tap();
    assert.deepEqual(await calls(), [[['slot','']]]);
  });

  await t.test('a spring clock gap stays a wall-clock value; ranges and minute steps remain enforced', async () => {
    await open({ type: 'datetime-local', value: '2024-03-10T01:45',
      min: '2024-03-10T01:30', max: '2024-03-10T03:00', step: '900', required: '' });
    assert.equal(await button('Clear').count(), 0);
    await clock('Hours').fill('04');
    await button('Apply').tap();
    assert.deepEqual(await calls(), []);
    await clock('Hours').fill('02');
    await clock('Minutes').fill('22');
    await button('Apply').tap();
    assert.deepEqual(await calls(), []);
    await clock('Minutes').fill('15');
    await page.keyboard.press('ArrowUp');
    await page.keyboard.press('Enter');
    assert.deepEqual(await calls(), [[['slot','2024-03-10T02:30']]]);
    await fits();
  });

  await t.test('sub-second precision, invalid segments and a wrapping time range', async () => {
    await open({ type: 'time', value: '23:59:59.125', step: '0.125', min: '21:00', max: '04:00' });
    await fits();
    await clock('Minutes').fill('71');
    await button('Apply').tap();
    assert.deepEqual(await calls(), []);
    assert.equal(await clock('Minutes').getAttribute('aria-invalid'), 'true');
    await clock('Minutes').fill('59');
    await button('Increase millis').tap();
    await button('Apply').tap();
    assert.deepEqual(await calls(), [[['slot','23:59:59.250']]]);
  });
  assert.deepEqual(errors, []);
});
