// Run node --test services/tenant-site/test/signup-browser.mjs after building the Worker.
// All requests are fulfilled locally or aborted, including the Turnstile script.
import { test } from 'node:test';
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import { createServer } from 'node:http';
import assert from 'node:assert/strict';
import { fixture, email } from './_signup.mjs';
import { compiledWorker, fingerprint } from './_compiled-worker.mjs';
import { buildSeedSql, loadAllDomainConfigs } from '../../../tools/greenput/seed-all-domains.mjs';
import { TURNSTILE_WIDGETS } from '@duganlabs/greenput';
import { CMP_COOKIE_NAME, encodeConsentCookieValue } from '@duganlabs/greenput/cmp';

const { chromium } = createRequire(new URL('../../../tools/audit/package.json', import.meta.url))('playwright');
const out = 'dist/audit/signup';

test('waitlist cookie choices survive revalidation and stay editable by keyboard', async t => {
  // Playwright routing disables the HTTP cache. Forward real conditional requests
  // through loopback to the seeded Worker and block external resources instead.
  const x = fixture(t);
  let delayAccept;
  const server = createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const response = await x.dispatch(new Request('https://basenative.com' + req.url, {
      method: req.method, headers: req.headers, body: chunks.length ? Buffer.concat(chunks) : undefined,
    }));
    if (delayAccept && req.url === '/api/consent/preferences' && JSON.parse(Buffer.concat(chunks)).action === 'accept') {
      await delayAccept.promise;
    }
    res.writeHead(response.status, Object.fromEntries(response.headers));
    res.end(Buffer.from(await response.arrayBuffer()));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const origin = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
  t.after(() => browser.close());
  for (const [width, colorScheme, signal, storage] of [
    [410, 'light', 'header'], [410, 'dark', 'navigator'], [1440, 'light'], [1440, 'dark', 'header'],
    [410, 'dark', 'header', 'blocked'], [1440, 'light', '', 'throws'],
  ]) {
    await t.test([width, colorScheme, signal, storage].filter(Boolean).join('-'), async t => {
      const page = await browser.newPage({
        viewport: { width, height: width === 410 ? 844 : 900 }, colorScheme, serviceWorkers: 'block',
        extraHTTPHeaders: signal === 'header' ? { 'Sec-GPC': '1' } : {},
      });
      t.after(() => page.close());
      page.setDefaultTimeout(5000);
      page.setDefaultNavigationTimeout(20000);
      const session = await page.context().newCDPSession(page);
      await session.send('Network.enable');
      await session.send('Network.setBlockedURLs', { urls: ['https://*'] });
      await page.addInitScript(({ signal, storage }) => {
        Object.defineProperty(navigator, 'globalPrivacyControl', { value: signal === 'navigator' });
        if (storage) Object.defineProperty(document, 'cookie', {
          get() { if (storage === 'throws') throw new DOMException('Blocked'); return ''; },
          set() { if (storage === 'throws') throw new DOMException('Blocked'); },
        });
      }, { signal, storage });
      const errors = [];
      page.on('pageerror', e => errors.push(e.message));
      const banner = page.locator('#dl-cmp-banner');
      const modal = page.getByRole('dialog');
      const settings = page.getByRole('link', { name: 'Cookie settings', exact: true });
      const focused = locator => locator.evaluate(el => el === document.activeElement);
      const state = async (decided, analytics = false, ads = false) => {
        const actual = await page.evaluate(() => window.__dlCmp.getState());
        assert.equal(actual.gpc, Boolean(signal));
        assert.equal(actual.decided, decided);
        assert.equal(await banner.isVisible(), !decided);
        assert.deepEqual(actual.categories, { necessary: true, analytics, advertising: ads, personalization: ads });
        if (!analytics && !ads) {
          assert.ok(Object.values(actual.signals).every(s => s === 'denied'));
          assert.equal(await page.evaluate(() => ['analytics','advertising','personalization'].some(cat =>
            window.__dlCmp.loadOptionalTag(cat, () => true).loaded)), false);
        }
      };
      await page.goto(origin + '/#lead');
      await state(false);
      assert.equal(await banner.locator('[data-cmp-gpc-notice]').isVisible(), Boolean(signal));
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
      await banner.scrollIntoViewIfNeeded();
      const capture = async stage => page.screenshot({
        path: out + '/cmp-' + t.name + '-' + stage + '.png', scale: 'css', animations: 'disabled',
      });
      await capture('banner');
      const customize = banner.getByText('Customize');
      await customize.press('Enter');
      const close = modal.locator('[data-cmp-close]');
      assert.ok(await focused(close));
      await page.keyboard.press('Shift+Tab');
      assert.ok(await focused(modal.getByText('Save choices')));
      await page.keyboard.press('Tab');
      assert.ok(await focused(close));
      await page.keyboard.press('Escape');
      assert.ok(await focused(customize));
      await state(false);
      await banner.getByText('Reject all').press('Space');
      assert.ok(await focused(settings));
      await state(true);
      const live = page.locator('[data-cmp-live]');
      await live.filter({ hasText: storage ? /applies to this page/ : /preferences saved/ }).waitFor({ state: 'attached' });
      if (storage) assert.ok(await live.isVisible());
      assert.deepEqual((await page.context().cookies(origin)).map(c => [c.name, c.value]),
        storage ? [] : [[CMP_COOKIE_NAME, encodeConsentCookieValue({})]]);
      await capture('rejected');
      await page.reload();
      await state(!storage);
      if (!storage) {
        await page.goto(origin + '/privacy');
        await state(true);
        await page.goBack();
        await state(true);
        await settings.press('Enter');
        await modal.waitFor();
        await capture('reopened');
        for (const id of ['analytics', 'advertising', 'personalization']) {
          const box = modal.locator('[data-cmp-toggle="' + id + '"]');
          assert.equal(await box.isChecked(), false);
          assert.equal(await box.isDisabled(), Boolean(signal) && id !== 'analytics');
        }
        await modal.getByText('Accept all').press('Enter');
        assert.ok(await focused(settings));
        await page.reload();
        await state(true, true, !signal);
        await settings.press('Enter');
        const analytics = modal.getByRole('checkbox', { name: 'Analytics' });
        assert.ok(await analytics.isChecked());
        await analytics.press('Space');
        await modal.getByText('Save choices').press('Enter');
        assert.ok(await focused(settings));
        await page.reload();
        await state(true, false, !signal);
        await page.goto(origin + '/privacy');
        await state(true, false, !signal);
        await settings.press('Enter');
        await modal.getByText('Reject all').press('Enter');
        await page.goBack();
        await state(true);
        await page.reload();
        await state(true);
        if (!signal) {
          // Simulate an earlier accept finishing after the user withdraws it.
          delayAccept = Promise.withResolvers();
          const late = page.waitForResponse(r => r.url().endsWith('/api/consent/preferences') &&
            r.request().postDataJSON().action === 'accept');
          try {
            await page.evaluate(() => { window.__dlCmp.acceptAll(); window.__dlCmp.rejectAll(); });
          } finally {
            delayAccept.resolve();
          }
          assert.equal((await late).status(), 200);
          await page.reload();
          await state(true);
        }
      }
      assert.deepEqual(errors, []);
    });
  }
});

test('keyboard signup, verification and invitation notice at three widths in both themes', {timeout: 60000}, async (t) => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
  t.after(() => browser.close());
  mkdirSync(out, { recursive: true });
  for (const width of [390, 768, 1440]) {
    for (const colorScheme of ['light', 'dark']) {
      await t.test(width + '-' + colorScheme, async (t) => {
        const x = fixture(t);
        const page = await browser.newPage({
          viewport: { width, height: width === 390 ? 844 : 900 },
          deviceScaleFactor: width === 390 ? 3 : 1, hasTouch: width === 390, colorScheme, serviceWorkers: 'block', offline: true, bypassCSP: false,
        });
        t.after(() => page.close());
        page.setDefaultTimeout(5000);
        const errors = [];
        const pending = Promise.withResolvers();
        const dispatched = Promise.withResolvers();
        page.on('pageerror', (e) => errors.push(e.message));
        await page.route('**/*', async (route) => {
          const req = route.request();
          const { origin } = new URL(req.url());
          if (origin === 'https://challenges.cloudflare.com') {
            return route.fulfill({ contentType: 'text/javascript', body:
              "window.turnstile={render(){return 1}, getResponse(){return 'widget-1'}, reset(){}};window.__ts();" });
          }
          if (origin !== 'https://t4bs.com') return route.abort();
          if (req.url() === origin + '/api/lead') {
            dispatched.resolve();
            await pending.promise;
          }
          const res = await x.dispatch(new Request(req.url(), {
            method: req.method(), body: req.postDataBuffer(), headers: req.headers(),
          }));
          return route.fulfill({
            status: res.status, headers: Object.fromEntries(res.headers), body: Buffer.from(await res.arrayBuffer()),
          });
        });
        const capture = async (state) => {
          assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), state);
          await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
          await page.screenshot({ path: `${out}/${width}-${colorScheme}-${state}.png`, fullPage: true, scale: 'css' });
        };
        await page.goto('https://t4bs.com/');
        const choice = colorScheme === 'light' ? 'accept' : 'reject';
        await page.locator('[data-cmp-action="' + choice + '"]:visible').first().click();
        await capture('empty');
        const layout = await page.evaluate(() => {
          const box = selector => document.querySelector(selector).getBoundingClientRect();
          const introduction = box('.hero.solo'), panel = box('main>.wrap>.signup');
          return {
            aligned: Math.abs(box('.nav .brand').left - introduction.left) <= 1,
            stacked: introduction.bottom <= panel.top && Math.abs(introduction.left - panel.left) <= 1,
            paired: introduction.right < panel.left && panel.bottom <= innerHeight
              && Math.abs(introduction.top + introduction.bottom - panel.top - panel.bottom) <= 2,
          };
        });
        assert.deepEqual(layout, { aligned: true, stacked: width < 1024, paired: width >= 1024 });
        // The unmodified signup form fits a short screen, but browser focus
        // alone leaves its validation message below the fold. Check before
        // any screenshot helper scrolls the page back to the top.
        const checkValidation = async field => {
          for (const selector of ['#lead-default-' + field + ':focus', '#status[role=alert]']) {
            assert.ok(await page.locator(selector).evaluate(el => {
              const { top, bottom } = el.getBoundingClientRect();
              const header = document.querySelector('.nav-chrome,.bar')?.getBoundingClientRect().bottom ?? 0;
              return top >= header && bottom <= innerHeight && bottom > top;
            }), selector);
          }
        };
        if (width === 390) {
          await page.setViewportSize({ width, height: 568 });
          await page.locator('#lead button[type=submit]').tap();
          await checkValidation('email');
          await page.setViewportSize({ width, height: 844 });
        }
        await page.locator('#lead-default-email').press('Enter');
        await page.locator('#status[role=alert]').waitFor();
        await checkValidation('email');
        await capture('invalid');
        if (width === 390) await page.setViewportSize({ width, height: 480 });
        await page.locator('#lead-default-email').fill(email);
        await page.locator('#lead-default-email').press('Enter');
        await page.locator('#lead-default-consent:focus').waitFor();
        await checkValidation('consent');
        if (width === 390) await page.setViewportSize({ width, height: 844 });
        await page.keyboard.press('Space');
        await page.locator('#lead button[type=submit]').press('Enter');
        try {
          await page.locator('#lead button[aria-busy=true]:disabled').waitFor();
          await dispatched.promise;
          assert.ok(await page.locator('#lead-default-email').isDisabled());
          assert.ok(await page.locator('#lead-default-consent').isDisabled());
          await capture('loading');
        } finally {
          pending.resolve();
        }
        await page.locator('#verify').waitFor();
        await page.locator('#v-code:focus').waitFor();
        assert.equal(await page.locator('#v-code').getAttribute('aria-describedby'), 'signup-note');
        assert.equal(await page.locator('.joined[tabindex]').count(), 0);
        assert.equal(await page.locator('#v-email').inputValue(), email);
        assert.equal(x.mailer.sent.length, 1);
        await capture('code');
        await page.getByRole('link', { name: 'Start signup again' }).waitFor();
        const code = x.mailer.sent[0].text.match(/\n(\d{6})\n/)[1];
        await page.locator('#v-code').fill(code.slice(0, 3) + ' ' + code.slice(3));
        await page.locator('#v-code').press('Enter');
        await page.locator('main').getByText(/accounts require an invitation/).waitFor();
        assert.equal(x.lookup('t4bs').status, 'confirmed');
        await capture('confirmed');
        assert.deepEqual(errors, []);
      });
    }
  }
});

test('keyboard edits during the widget, an interrupted POST and a fresh start preserve explicit choices', {timeout: 30000}, async t => {
  mkdirSync(out, { recursive: true });
  const x = fixture(t);
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport:{ width:320, height:760 }, colorScheme:'dark',
    serviceWorkers:'block', offline:true, bypassCSP:false });
  page.setDefaultTimeout(5000);
  const base = 'https://t4bs.com/';
  const errors = [];
  let posts = 0;
  page.on('pageerror', e => errors.push(e.name));
  await page.route('**/*', async route => {
    const req = route.request();
    if (req.url().startsWith('https://challenges.cloudflare.com/turnstile/')) {
      return route.fulfill({contentType:'text/javascript', body:
        "window.turnstile={render(){return 1},getResponse(){return window.finished?'widget-1':''},reset(){window.finished=false}};window.__ts();"});
    }
    if (!req.url().startsWith(base)) {
      errors.push(req.resourceType());
      return route.abort();
    }
    if (req.url() === base + 'api/lead' && ++posts === 1) return route.abort('failed');
    const res = await x.dispatch(new Request(req.url(), {
      method:req.method(), body:req.postDataBuffer(), headers:req.headers(),
    }));
    return route.fulfill({ status:res.status, headers:Object.fromEntries(res.headers), body:Buffer.from(await res.arrayBuffer()) });
  });
  await page.goto(base);
  await page.locator('[data-cmp-action="reject"]:visible').first().click();
  const input = page.getByRole('textbox', { name:'Email address' });
  const consent = page.locator('#lead-default-consent');
  const submit = page.locator('#lead button[type="submit"]');
  const done = () => page.evaluate(() => { window.finished = true; });
  await input.fill('initial@example.com');
  await consent.press('Space');
  for (const edit of [() => input.fill(email), () => consent.press('Space')]) {
    await submit.press('Enter');
    await page.locator('#lead button[aria-busy=true]').waitFor();
    await edit();
    await done();
    await page.getByRole('alert').filter({hasText:'Nothing was sent'}).waitFor();
    assert.ok(await submit.isEnabled());
    assert.equal(posts, 0);
  }
  assert.equal(await consent.isChecked(), false);
  assert.equal(x.lookup('t4bs'), undefined);
  await consent.press('Space');
  await done();
  await submit.press('Enter');
  await page.getByRole('alert').filter({hasText:/could not confirm your request.*check your inbox/i}).waitFor();
  assert.equal(x.mailer.sent.length, 0);
  assert.ok(await input.isEnabled());
  assert.equal(await input.inputValue(), email);
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
  await page.screenshot({path:out + '/320-dark-interrupted.png', fullPage:true});
  await done();
  await submit.press('Enter');
  await page.locator('#verify').waitFor();
  assert.equal(await page.locator('#v-email').inputValue(), email);
  assert.equal(x.mailer.sent.length, 1);
  await page.getByRole('link', {name:'Start signup again'}).press('Enter');
  await input.waitFor();
  assert.equal(await consent.isChecked(), false);
  assert.equal(x.mailer.sent.length, 1);
  assert.equal(posts, 2);
  assert.deepEqual(errors, []);
});

test('all tenants can recover from unavailable verification with native forms and fresh code entry', {timeout: 120000}, async t => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
  t.after(() => browser.close());
  mkdirSync(out, { recursive: true });
  const x = fixture(t);
  assert.equal(x.entries.length, 11);
  for (const [i, {slug, domain}] of x.entries.entries()) {
    await t.test(domain, async t => {
      const mailCount = x.mailer.sent.length;
      t.after(() => { x.siteEnv.LEADS = x.LEADS; });
      const base = 'https://' + domain;
      const width = i % 2 ? 1440 : 320;
      const colorScheme = i % 4 < 2 ? 'dark' : 'light';
      const page = await browser.newPage({
        viewport: { width, height: 850 }, colorScheme, offline: true, javaScriptEnabled: false,
        bypassCSP: false, serviceWorkers: 'block',
      });
      // Exercise the native form at double the browser's default text size.
      if (width === 320) {
        const session = await page.context().newCDPSession(page);
        await session.send('Page.setFontSizes', {fontSizes:{standard:32, fixed:26}});
      }
      page.setDefaultTimeout(4500);
      t.after(() => page.close());
      const problems = [];
      const capture = async state => {
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
        await page.screenshot({ path: out + '/' + slug + '-' + width + '-' + colorScheme + '-' + state + '.png', fullPage:true });
      };
      let attempts = 0;
      await page.route('**/*', async route => {
        const req = route.request();
        const url = new URL(req.url());
        if (url.origin === base && req.method() === 'GET' && url.pathname.startsWith('/favicon')) return route.abort();
        const asset = url.origin === base && req.method() === 'GET' &&
          ['font', 'image'].includes(req.resourceType()) && /^\/_bn\/(?:media|fonts)\//.test(url.pathname);
        if (!asset && (!req.isNavigationRequest() ||
            !((req.method() === 'GET' && [base + '/', base + '/verify'].includes(req.url())) ||
              (req.method() === 'POST' && req.url() === base + '/verify')))) {
          problems.push(req.method() + ' ' + req.resourceType());
          return route.abort();
        }
        if (req.method() === 'POST') attempts++;
        const res = await x.dispatch(new Request(req.url(), {
          method: req.method(), body: req.postDataBuffer(), headers: req.headers(),
        }));
        if (asset) assert.equal(res.status, 200);
        else if (req.url() !== base + '/') assert.match(res.headers.get('cache-control'), /no-store/);
        if (!asset) assert.ok(res.headers.has('content-security-policy'));
        return route.fulfill({ status:res.status, headers:Object.fromEntries(res.headers), body:Buffer.from(await res.arrayBuffer()) });
      });
      const post = await x.signup(slug);
      assert.equal(post.status, 303);
      await page.goto(post.headers.get('location'));
      if (width === 320) assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement).fontSize), '32px');
      const address = page.getByLabel('Email', {exact:true});
      const digits = page.getByLabel('6-digit code');
      await address.fill(email);
      await digits.fill('123');
      await digits.press('Enter');
      assert.ok(await digits.evaluate(el => el.validity.patternMismatch));
      assert.equal(attempts, 0);
      const send = async expected => {
        const navigation = page.waitForResponse(r => r.url() === base + '/verify');
        await digits.press('Enter');
        assert.equal((await navigation).status(), expected);
        await page.waitForLoadState('domcontentloaded');
      };
      // Simulate delivery errors separately from the real local expiry and renewal.
      x.siteEnv.LEADS = { fetch: async () => new Response(null, {status:503}) };
      await digits.fill('234 567');
      await send(502);
      await page.getByRole('alert').filter({hasText:'could not confirm'}).waitFor();
      assert.equal(await address.inputValue(), email);
      assert.equal(await digits.inputValue(), '');
      assert.equal(await page.locator('[aria-invalid=true]').count(), 0);
      await capture('unavailable');
      x.siteEnv.LEADS = { fetch: async () => Response.json({ok:false, code:'invalid'}, {status:400}) };
      await digits.fill('234567');
      await send(400);
      await page.getByRole('alert').filter({hasText:'does not match'}).waitFor();
      assert.equal(await digits.getAttribute('aria-invalid'), 'true');
      assert.equal(await digits.getAttribute('aria-describedby'), 'v-status');
      assert.ok(await digits.evaluate(el => el === document.activeElement));
      assert.equal(await digits.inputValue(), '');
      await capture('incorrect');
      x.siteEnv.LEADS = x.LEADS;
      // Age only the synthetic row in this test's in-memory database.
      const past = new Date(Date.now() - 7200000).toISOString();
      const issued = x.lookup(slug);
      x.db.prepare('UPDATE leads SET doi_code_expires_at=?, doi_last_sent_at=? WHERE id=?').run(past, past, issued.id);
      await digits.fill('234567');
      await send(400);
      await page.getByRole('heading', {name:'Request a new code'}).waitFor();
      assert.equal(await page.locator('form').count(), 0);
      assert.ok(!(await page.locator('main').innerText()).includes(email));
      assert.equal(x.lookup(slug).status, 'pending');
      await capture('expired');
      await page.getByRole('link', {name:'Start signup again'}).press('Enter');
      await page.locator('#lead').waitFor();
      assert.equal(page.url(), base + '/');
      await capture('restart');
      assert.equal(await page.locator('#lead-default-consent').isChecked(), false);
      assert.equal(x.mailer.sent.length, mailCount + 1);
      // A separate explicit fixture submit provides the local widget response.
      const again = await x.signup(slug);
      assert.equal(again.status, 303);
      assert.equal(x.lookup(slug).id, issued.id);
      assert.equal(x.mailer.sent.length, mailCount + 2);
      const code = x.mailer.sent.at(-1).text.match(/\n(\d{6})\n/)[1];
      await page.goto(again.headers.get('location'));
      await address.fill(email);
      await digits.fill(code.slice(0, 3) + ' ' + code.slice(3));
      await send(200);
      await page.getByRole('heading', {name:/confirmed/}).waitFor();
      assert.equal(x.lookup(slug).status, 'confirmed');
      assert.equal(x.mailer.sent.length, mailCount + 2);
      assert.equal(page.url(), base + '/verify');
      assert.equal(attempts, 4);
      assert.deepEqual(problems, []);
      await capture('completed');
    });
  }
});

// The native test starts a replacement with a fixture. Here the user must explicitly
// resubmit through the rendered page, the compiled Worker and a fresh consent check.
test('expired code to a fresh touch signup at 320px with doubled text', { timeout: 180000 }, async t => {
  const sha = process.env.TENANT_WORKER_SHA256 ?? fingerprint().sha256;
  const worker = await compiledWorker(sha);
  const tenants = loadAllDomainConfigs();
  assert.equal(tenants.length, 11);
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
  t.after(() => browser.close());
  mkdirSync(out, { recursive: true });
  for (const { slug, domain } of tenants) for (const colorScheme of ['light', 'dark']) {
    await t.test(domain + ' ' + colorScheme, async t => {
      const x = fixture(t);
      x.db.exec(buildSeedSql());
      const base = 'https://' + domain;
      const widget = Object.keys(TURNSTILE_WIDGETS).findIndex(key => TURNSTILE_WIDGETS[key].includes(domain));
      assert.ok(widget >= 0);
      const env = { ...x.siteEnv, DB: x.env.DB, MAIL_SENDING: 'on', EMAIL_FROM: 'sender@example.com',
        EMAIL: { async send({ text }) { x.mailer.sent.push({ text }); return { messageId: 'synthetic' }; } } };
      const issued = await x.signup(slug);
      assert.equal(issued.status, 303);
      const id = x.lookup(slug).id;
      const past = new Date(Date.now() - 7200000).toISOString();
      x.db.prepare('UPDATE leads SET doi_code_expires_at=?, doi_last_sent_at=? WHERE id=?').run(past, past, id);
      const page = await browser.newPage({ viewport: { width: 320, height: 820 }, colorScheme,
        hasTouch: true, offline: true, serviceWorkers: 'block', bypassCSP: false });
      t.after(() => page.close());
      page.setDefaultTimeout(6000);
      const session = await page.context().newCDPSession(page);
      const doubleText = () => session.send('Page.setFontSizes', { fontSizes: { standard: 32, fixed: 26 } });
      await doubleText();
      await page.context().addCookies([{ url: base + '/', name: CMP_COOKIE_NAME, value: encodeConsentCookieValue({}), secure: true }]);
      const errors = [], posts = [];
      page.on('pageerror', e => errors.push(e.name));
      page.on('console', e => { if (/content security policy|violates|refused to/i.test(e.text())) errors.push('CSP'); });
      await page.route('**/*', async route => {
        const req = route.request(), url = new URL(req.url()), method = req.method();
        if (method === 'GET' && req.resourceType() === 'script' && url.origin === 'https://challenges.cloudflare.com' &&
            url.pathname === '/turnstile/v0/api.js') return route.fulfill({ contentType: 'text/javascript', body:
          "window.turnstile={render(){return 1},getResponse(){return 'widget-" + widget + "'},reset(){}};window.__ts();" });
        const read = method === 'GET' && (['/', '/verify'].includes(url.pathname) ||
          /^\/(?:_bn\/(?:fonts|media)\/[\w.-]+|favicon[.\w-]+)$/.test(url.pathname));
        const write = method === 'POST' && ['/verify', '/api/lead'].includes(url.pathname);
        if (url.origin !== base || (!read && !write)) {
          errors.push('unexpected ' + req.resourceType());
          return route.abort();
        }
        if (write) posts.push(url.pathname);
        const res = await worker.fetch(new Request(url, { method, headers: await req.allHeaders(), body: req.postDataBuffer() }), env);
        if (req.isNavigationRequest()) assert.match(res.headers.get('content-security-policy') ?? '', /default-src 'none'/);
        if (url.pathname === '/verify') assert.match(res.headers.get('cache-control') ?? '', /no-store/);
        return route.fulfill({ status: res.status, headers: Object.fromEntries(res.headers), body: Buffer.from(await res.arrayBuffer()) });
      });
      const code = () => x.mailer.sent.at(-1).text.match(/\n(\d{6})\n/)[1];
      const reflow = async stage => {
        const size = await page.evaluate(async () => {
          await document.fonts.ready;
          return [document.documentElement.scrollWidth, getComputedStyle(document.documentElement).fontSize];
        });
        assert.deepEqual(size, [320, '32px'], stage);
      };
      await page.goto(issued.headers.get('location'));
      await reflow('standalone');
      await page.locator('#v-email').fill(email);
      await page.locator('#v-code').fill(code());
      await page.locator('#v-code').press('Enter');
      await page.getByRole('heading', { name: 'Request a new code' }).waitFor();
      assert.equal(x.lookup(slug).status, 'pending');
      assert.ok(!(await page.locator('main').innerText()).includes(email));
      await reflow('expired');
      await page.getByRole('link', { name: 'Start signup again' }).tap();
      await page.locator('#lead').waitFor();
      const consent = page.locator('#lead-default-consent');
      assert.equal(await consent.isChecked(), false);
      assert.equal(page.url(), base + '/');
      await reflow('fresh');
      await page.screenshot({ path: out + '/' + slug + '-320-' + colorScheme + '-fresh.png', fullPage: true, animations: 'disabled' });
      // Full-page capture can reset Chromium's text-size emulation in this
      // document. Restore and verify it before interacting with the form.
      await doubleText();
      await reflow('before validation');
      await page.locator('#lead-default-email').fill(email);
      await page.locator('#lead button[type=submit]').tap();
      await page.locator('#lead-default-consent:focus').waitFor();
      assert.deepEqual(posts, ['/verify']);
      assert.equal(x.mailer.sent.length, 1);
      await page.waitForFunction(() => {
        const el = document.querySelector('#lead-default-consent:focus');
        if (!el) return false;
        const b = el.getBoundingClientRect();
        return document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2) === el;
      });
      await page.locator('label[for=lead-default-consent]').tap();
      assert.equal(await consent.isChecked(), true);
      await page.locator('#lead button[type=submit]').tap();
      await page.locator('#v-code:focus').waitFor();
      assert.equal(x.mailer.sent.length, 2);
      assert.equal(x.lookup(slug).id, id);
      await reflow('renewed');
      await page.locator('#v-code').fill(code());
      await page.getByRole('button', { name: 'Confirm email' }).tap();
      await page.getByRole('heading', { name: /confirmed/ }).waitFor();
      await reflow('confirmed');
      assert.equal(x.lookup(slug).status, 'confirmed');
      assert.equal(x.mailer.sent.length, 2);
      assert.deepEqual(posts, ['/verify', '/api/lead', '/verify']);
      assert.deepEqual(errors, []);
    });
  }
  assert.equal(fingerprint().sha256, sha);
});
