// Run separately with node --test services/tenant-site/test/signup-browser.mjs.
// All requests are fulfilled locally or aborted, including the Turnstile script.
import { test } from 'node:test';
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import assert from 'node:assert/strict';
import { fixture, email } from './_signup.mjs';

const { chromium } = createRequire(new URL('../../../tools/audit/package.json', import.meta.url))('playwright');
const out = 'dist/audit/signup';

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
          deviceScaleFactor: width === 390 ? 3 : 1, colorScheme, serviceWorkers: 'block', offline: true, bypassCSP: false,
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
        await page.locator('#lead-default-email').press('Enter');
        await page.locator('#status[role=alert]').waitFor();
        assert.ok(await page.locator('#lead-default-email:focus').count());
        await capture('invalid');
        await page.locator('#lead-default-email').fill(email);
        await page.locator('#lead-default-email').press('Enter');
        await page.locator('#lead-default-consent:focus').waitFor();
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
