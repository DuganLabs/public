// Run after building the platform. The shipped UI and headers are real, all
// network responses are in-memory fixtures. No SMS or external account is used.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';
import { contrast } from '../../../libs/basenative/src/tokens.js';
import { launchBrowser } from '../../../tools/audit/visual-qa.mjs';

const { chromium } = createRequire(new URL('../../../tools/audit/package.json', import.meta.url))('playwright');
const portal = 'https://app.greenput.com';
const api = 'https://api.greenput.com';
const headers = { 'access-control-allow-origin': portal, 'access-control-allow-credentials': 'true' };
const fakeUser = { id: 'staff', firstName: 'Example', lastName: 'Owner', role: 'owner', workspaceId: 'fixture' };

async function checkPrimary(control) {
  const { text, fill, height, radius } = await control.evaluate(async (el) => {
    await Promise.all(el.getAnimations().map((animation) => animation.finished));
    const css = getComputedStyle(el);
    return {
      text: css.color,
      fill: css.backgroundColor,
      height: el.getBoundingClientRect().height,
      radius: parseFloat(css.borderTopLeftRadius),
    };
  });
  const hex = (rgb) => {
    assert.match(rgb, /^rgb\(\d+, \d+, \d+\)$/);
    return '#' + rgb.match(/\d+/g).map((n) => Number(n).toString(16).padStart(2, '0')).join('');
  };
  assert.ok(height >= 44 && radius >= height / 2, JSON.stringify({ height, radius }));
  assert.ok(contrast(hex(text), hex(fill)) >= 4.5, JSON.stringify({ text, fill }));
}

async function exercise(page, { assets, csp }, settings, touch, capture) {
  const address = portal + (settings ? '/settings?tab=security' : '/recover');
  const send = settings ? 'recovery/start' : 'send';
  const confirm = settings ? 'recovery/confirm' : 'verify';
  const calls = [],
    problems = [];
  const fixtures = new Map([
    ['/api/auth/me', { user: settings ? fakeUser : null }],
    ...(settings
      ? [
          ['/api/workspace', { id: 'fixture', name: 'Test services', address: {} }],
          ['/api/auth/otp/recovery', { configured: true, masked: '••• 0101' }],
        ]
      : []),
  ]);
  const unavailable = { status: 503, json: { error: { code: 'SMS_UNAVAILABLE', message: 'Unavailable' } } };
  const ack = (delivery) => ({ json: { data: { sent: true, delivery } } });
  const responses = [unavailable, ack('log'), ack('sms'), unavailable];
  page.on('pageerror', (e) => problems.push(e.name));
  page.on('console', (m) => {
    if (/content.security.policy/i.test(m.text())) problems.push('CSP violation');
  });
  await page.route('**/*', async (route) => {
    const req = route.request();
    const { origin, pathname } = new URL(req.url());
    try {
      if (origin === portal && req.method() === 'GET') {
        if (req.url() === address)
          return await route.fulfill({ ...assets.get('/index.html'), headers: { 'content-security-policy': csp } });
        if (assets.has(pathname)) return await route.fulfill(assets.get(pathname));
      }
      assert.equal(origin, api);
      if (req.method() === 'OPTIONS')
        return await route.fulfill({
          status: 204,
          headers: {
            ...headers,
            'access-control-allow-methods': 'GET, POST',
            'access-control-allow-headers': 'content-type, accept',
          },
        });
      if (req.method() === 'GET' && fixtures.has(pathname))
        return await route.fulfill({ headers, json: { data: fixtures.get(pathname) } });
      assert.equal(req.method(), 'POST', pathname);
      const command = calls.length === 3 ? confirm : send;
      assert.equal(pathname, '/api/auth/otp/' + command);
      assert.deepEqual(req.postDataJSON(), {
        phone: '+19495550199',
        ...(command === confirm ? { code: '123456' } : {}),
      });
      calls.push(command);
      assert.ok(responses.length);
      return await route.fulfill({ headers, ...responses.shift() });
    } catch (e) {
      problems.push(e.message);
      await route.abort().catch(() => {});
    }
  });
  try {
    const response = await page.goto(address);
    assert.equal(response.headers()['content-security-policy'], csp);
    const id = (a, b) => page.getByTestId(settings ? 'settings-recovery-' + a : 'recover-' + b);
    const number = id('phone', 'phone-input'),
      code = id('code', 'code-input');
    const request = id('send', 'send'),
      submit = id('confirm', 'verify'),
      message = id('message', 'error');
    const next = settings ? id('remove') : page.getByRole('link', { name: 'Back to sign in' });
    const focused = async (locator) =>
      assert.ok(await locator.evaluate((el) => document.activeElement === el), String(locator));
    const press = (control) => (touch ? control.tap() : control.press('Enter'));
    await number.waitFor();
    await next.waitFor();
    await page.evaluate(() => document.fonts.ready);
    if (!settings) {
      await page.locator('[data-bn-entry-photo] img').evaluate((img) => img.decode());
      await checkPrimary(request);
      if (!touch) {
        await request.hover();
        await checkPrimary(request);
      }
    }
    await number.fill('9495550199');
    for (const reason of ['unavailable', 'legacy']) {
      await number.focus();
      await page.keyboard.press('Tab');
      await focused(request);
      await press(request);
      await message.filter({ hasText: 'unavailable' }).waitFor();
      await focused(number);
      assert.equal(await number.inputValue(), '9495550199');
      assert.equal(await code.isVisible(), false);
      assert.equal(await submit.isVisible(), false);
      assert.match(await message.innerText(), /passkey/i);
      assert.doesNotMatch(await message.innerText(), /sent|verified|worker|log|wrangler/i);
      if (settings) assert.match(await id('summary').innerText(), /0101/);
      // An inline output fragments the padded alert into overlapping lines.
      assert.equal(await message.evaluate((el) => el.getClientRects().length), 1);
      if (reason === 'unavailable') await capture(page, 'unavailable');
      await page.keyboard.press('Tab');
      await page.keyboard.press('Tab');
      await focused(next);
    }
    await press(request);
    await code.waitFor();
    await focused(code);
    if (!settings) await checkPrimary(submit);
    if (!settings) assert.equal(await number.isVisible(), false);
    const notice = settings ? message : page.getByTestId('recover-sent-notice');
    assert.match(await notice.innerText(), /check your messages/i);
    assert.doesNotMatch(await notice.innerText(), /sent|saved|verified|on its way/i);
    await capture(page, 'code');
    await code.fill('123456');
    await page.keyboard.press('Tab');
    await focused(submit);
    await press(submit);
    await message.filter({ hasText: 'unavailable' }).waitFor();
    await focused(number);
    assert.equal(await code.isVisible(), false);
    assert.equal(await code.inputValue(), '');
    assert.equal(page.url(), address);
    if (settings) assert.match(await id('summary').innerText(), /0101/);
    assert.deepEqual(calls, [send, send, send, confirm]);
    assert.deepEqual(problems, []);
  } catch (error) {
    if (problems.length) throw new Error(problems.join('\n'), { cause: error });
    throw error;
  }
}

export async function checkRecovery(bundle, capture = async () => {}) {
  const browser = await launchBrowser(chromium);
  try {
    for (const width of [390, 1440])
      for (const colorScheme of ['light', 'dark'])
        for (const settings of [false, true]) {
          const touch = width === 390;
          const name = (settings ? 'settings' : 'recover') + '-' + width + '-' + colorScheme;
          const page = await browser.newPage({
            viewport: { width, height: 900 },
            colorScheme,
            hasTouch: touch,
            offline: true,
            serviceWorkers: 'block',
            bypassCSP: false,
          });
          page.setDefaultTimeout(4000);
          try {
            await exercise(page, bundle, settings, touch, async (page, step) => {
              assert.ok(
                await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
                name + ' overflow',
              );
              await capture(page, name + '-' + step);
            });
          } catch (e) {
            throw new Error(name, { cause: e });
          } finally {
            await page.close();
          }
        }
  } finally {
    await browser.close();
  }
}

if (import.meta.main)
  test('Recovery and Security only offer code entry for acknowledged SMS', async () => {
    const { platformAssets } = await import('./_service-authoring.mjs');
    await checkRecovery(platformAssets());
  });
