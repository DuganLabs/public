// Run node --test services/tenant-site/test/portfolio-browser.mjs after building
// the Worker. Intercept every browser request and use a fresh D1 fixture per case.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import '../../leads/test/_ts.mjs';
import leads from '../../leads/src/index.js';
import { d1 } from '../../leads/test/_d1.mjs';
import { buildSeedSql, loadAllDomainConfigs } from '../../../tools/greenput/seed-all-domains.mjs';
import { signOwnerSession, OWNER_SESSION_COOKIE } from '@duganlabs/basenative';
import { greenputIconPath } from '@duganlabs/basenative/logo';
import { TURNSTILE_WIDGETS } from '@duganlabs/greenput';
import { CMP_COOKIE_NAME, encodeConsentCookieValue } from '@duganlabs/greenput/cmp';
import { OWNER_MOUNTS } from '../src/private-hosts.js';
import { compiledWorker, fingerprint } from './_compiled-worker.mjs';
import { digest, finishPortfolio, layouts, output, startPortfolio } from './_portfolio-evidence.mjs';

const { chromium } = createRequire(new URL('../../../tools/audit/package.json', import.meta.url))('playwright');
const keys = Object.keys(TURNSTILE_WIDGETS);
const identity = 'owner@example.com';

async function exercise(worker, workerSha256, browser, {width, colorScheme}, {slug, domain}) {
  const {db, DB} = d1();
  const origin = 'https://private.' + domain;
  const mount = OWNER_MOUNTS[slug] ?? '';
  const apex = 'https://' + domain;
  const editor = origin + mount + '/publish';
  const preview = origin + mount + '/preview';
  const folder = output + '/' + slug + '/' + width + '-' + colorScheme;
  const touch = width === 390;
  const errors = [], actions = [], shots = [], sent = [];
  const widget = keys.findIndex(key => TURNSTILE_WIDGETS[key].includes(domain));
  const store = {DB, BOOKING_LINK_SECRET: crypto.randomUUID(),
    TURNSTILE_SECRETS: JSON.stringify(Object.fromEntries(keys.map((key, i) => [key, 'widget-' + i])))};
  const env = {DB, OWNER_AUTH_SECRET: crypto.randomUUID(), OWNER_EMAILS: identity,
    TENANT_PUBLICATION_SITE: slug, TENANT_LAUNCH_SITE: slug, TURNSTILE_SITE_KEY: keys[0],
    ...(slug === 'theduganhouse' ? { HOUSEHOLD_APP_ENABLED: 'true' } : {}),
    MAIL_SENDING: 'on', EMAIL_FROM: 'sender@example.com',
    EMAIL: {async send({text}) { sent.push(text); return {messageId: 'synthetic'}; }},
    LEADS: {fetch: (url, init) => leads.fetch(new Request(url, init), store, {waitUntil() {}})}};
  let context;
  try {
    assert.ok(widget >= 0);
    db.exec(buildSeedSql());
    mkdirSync(folder, {recursive:true});
    context = await browser.newContext({viewport:{width, height: touch ? 844 : 900}, colorScheme,
      hasTouch:touch, serviceWorkers:'block', offline:true, bypassCSP:false});
    await context.addCookies([
      {url:apex + '/', name:CMP_COOKIE_NAME, value:encodeConsentCookieValue({}), secure:true},
      {url:origin + '/', name:OWNER_SESSION_COOKIE, value:await signOwnerSession(identity, env.OWNER_AUTH_SECRET),
        secure:true, httpOnly:true, sameSite:'Lax'},
    ]);
    const page = await context.newPage();
    page.setDefaultTimeout(5200);
    page.on('pageerror', e => errors.push(e.name));
    page.on('console', e => { if (/content security policy|violates|refused to/i.test(e.text())) errors.push('CSP'); });
    await context.route('**/*', async route => {
      const req = route.request();
      const url = new URL(req.url());
      const headers = await req.allHeaders();
      const method = req.method();
      if (url.origin !== origin) assert.ok(!headers.cookie?.includes(OWNER_SESSION_COOKIE + '='));
      if (url.origin === 'https://challenges.cloudflare.com' && url.pathname.startsWith('/turnstile/') &&
          method === 'GET' && req.resourceType() === 'script') {
        return route.fulfill({contentType:'text/javascript', body:
          "window.turnstile={render(){return 1},getResponse(){return 'widget-" + widget + "'},reset(){}};window.__ts();"});
      }
      const assetPath = slug === 'greenput' && !url.search ? greenputIconPath(url.pathname) : url.pathname;
      const asset = method === 'GET' && [origin,apex].includes(url.origin) &&
        /^\/(?:owner\/)?(?:_bn\/(?:fonts|media)\/[\w.-]+|favicon(?:-(?:light|dark))?\.(?:ico|png|svg))$/.test(assetPath);
      const path = url.origin + url.pathname;
      const read = method === 'GET' && [apex + '/', editor, preview, apex + '/verify'].includes(path);
      const write = method === 'POST' && [editor, apex + '/api/lead', apex + '/verify'].includes(path);
      if (!asset && !read && !write) {
        errors.push(method + ' ' + path);
        return route.abort();
      }
      let res = await worker.fetch(new Request(url, {method, headers, body:req.postDataBuffer()}), env);
      if (write && path === editor) {
        const action = new URLSearchParams(req.postData()).get('action');
        actions.push(action);
        assert.equal(res.status, 303, action);
        const target = new URL(res.headers.get('location'), origin);
        assert.equal(target.href, editor + '?result=' + action);
        res = await worker.fetch(new Request(target, {headers}), env);
      }
      if (req.isNavigationRequest()) {
        assert.equal(res.status, 200, path);
        assert.match(res.headers.get('content-security-policy') ?? '', /default-src 'none'/);
        if (url.origin === origin) assert.match(res.headers.get('cache-control') ?? '', /no-store/);
        if (path === preview) assert.match(res.headers.get('content-security-policy'), /form-action 'none'; sandbox/);
      }
      await route.fulfill({status:res.status, headers:Object.fromEntries(res.headers), body:Buffer.from(await res.arrayBuffer())});
    });
    async function capture(stage) {
      await page.evaluate(() => document.fonts.ready);
      const metrics = await page.evaluate(() => {
        const controls = [...document.querySelectorAll('main button,main a,main input:not([type=hidden]),main textarea')];
        const issues = [];
        for (const el of controls) {
          const rect = el.getBoundingClientRect();
          if (!rect.width || !rect.height) continue;
          if (rect.left < -1 || rect.right > innerWidth + 1) issues.push(el.tagName + ' overflow');
          if (el.matches('input,textarea') && !el.labels.length && !el.ariaLabel) issues.push(el.id + ' missing label');
          if (el.matches('a,button') && !el.innerText.trim() && !el.ariaLabel) issues.push(el.tagName + ' unnamed');
          if (el.matches('main button') && (rect.width < 44 || rect.height < 44)) issues.push(el.innerText + ' target');
        }
        return {issues, controls:controls.length, scrollWidth:document.documentElement.scrollWidth,
          dark:matchMedia('(prefers-color-scheme: dark)').matches};
      });
      assert.deepEqual(errors, [], stage);
      assert.deepEqual(metrics.issues, [], stage);
      assert.equal(metrics.dark, colorScheme === 'dark');
      assert.ok(metrics.scrollWidth <= width + 1, stage + ' width');
      const image = await page.screenshot({path:folder + '/' + stage + '.png', fullPage:true, animations:'disabled'});
      shots.push({stage, sha256:digest(image), controls:metrics.controls, scrollWidth:metrics.scrollWidth});
    }
    const button = name => page.getByRole('button',{name,exact:true});
    async function activate(el) {
      const loaded = page.waitForEvent('domcontentloaded', {timeout:6500});
      await Promise.all([loaded, touch ? el.tap() : el.press('Enter')]);
    }
    async function home(headline, visible) {
      await page.goto(apex + '/');
      // The household exercises the same revision transitions, but even a
      // launched revision must keep its content off the anonymous host.
      const state = db.prepare('SELECT coming_soon, marketing_version FROM tenants WHERE slug=?').get(slug);
      assert.equal(state.coming_soon, visible ? 0 : 1);
      if (visible) assert.equal(state.marketing_version, headline === first ? 2 : 3);
      const protectedHome = slug === 'theduganhouse' && visible;
      assert.equal((await page.locator('body').innerText()).includes(headline), visible && !protectedHome, headline);
      if (protectedHome) {
        assert.equal(await page.locator('script,form,iframe,object,embed').count(), 0);
        assert.equal(await page.locator('a[href="https://app.theduganhouse.com/owner/login"]').count(), 1);
        return;
      }
      assert.equal(await page.locator('#lead').count(), 1);
      await page.getByText('Coming soon', {exact:true}).first().waitFor();
    }
    await page.goto(apex + '/');
    await capture('apex');
    const email = page.locator('#lead-default-email');
    await email.fill('visitor@example.com');
    await email.press('Enter');
    await page.locator('#lead-default-consent:focus').waitFor();
    if (touch) await page.locator('label[for=lead-default-consent]').tap();
    else await page.keyboard.press('Space');
    const submit = page.locator('#lead button[type=submit]');
    if (touch) await submit.tap();
    else await submit.press('Enter');
    await page.locator('#v-code:focus').waitFor();
    assert.equal(sent.length, 1);
    await page.locator('#v-code').fill(sent[0].match(/\n(\d{6})\n/)[1]);
    await page.locator('#v-code').press('Enter');
    await page.getByRole('heading', {name:/confirmed/}).waitFor();
    assert.equal(db.prepare('SELECT status FROM leads WHERE source=?').get(slug).status, 'confirmed');
    await capture('confirmed');
    await page.goto(editor);
    const first = 'First local revision', second = 'Updated local revision';
    await page.getByLabel('Headline').fill(first);
    await page.getByLabel('Introduction').fill('Private preview for ' + domain + '.');
    await activate(button('Save draft'));
    await capture('editor');
    await activate(page.getByRole('link',{name:'Preview revision 2'}));
    assert.equal(page.url(), preview);
    assert.ok((await page.locator('body').innerText()).includes(first));
    assert.equal(await page.locator('script,form,iframe,object,embed').count(), 0);
    assert.equal((await worker.fetch(new Request(preview),env)).status, 403);
    await capture('preview');
    await home(first, false);
    await page.goto(editor);
    await activate(button('Publish revision 2'));
    await home(first, false);
    await page.goto(editor);
    await activate(button('Launch revision 2'));
    await home(first, true);
    await capture('released');
    await page.goto(editor);
    await page.getByLabel('Headline').fill(second);
    await activate(button('Save draft'));
    await activate(button('Publish revision 3'));
    await home(second, true);
    await page.goto(editor);
    await activate(page.getByRole('link',{name:/Review revision 2/}));
    await capture('restore');
    await activate(button('Restore revision 2'));
    await home(first, true);
    await page.goto(editor);
    await activate(button('Show coming-soon page'));
    await home(first, false);
    assert.equal(sent.length, 1);
    assert.deepEqual(errors, []);
    assert.equal(db.prepare('SELECT count(*) n FROM tenants WHERE draft_version IS NOT NULL AND slug<>?').get(slug).n, 0);
    return {slug, width, colorScheme, shots, actions, workerSha256};
  } finally {
    await context?.close();
    db.close();
  }
}

test('all public signups, authenticated editors and private previews', {concurrency:3}, async t => {
  const expected = process.env.TENANT_WORKER_SHA256 ?? fingerprint().sha256;
  const run = startPortfolio(expected);
  const worker = await compiledWorker(expected);
  const tenants = loadAllDomainConfigs();
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH});
  const report = [];
  try {
    t.mock.method(globalThis, 'fetch', async (url, {body}) => {
      assert.equal(String(url), 'https://challenges.cloudflare.com/turnstile/v0/siteverify');
      return Response.json({success:body.get('secret') === body.get('response')});
    });
    await Promise.all(layouts.flatMap(layout => tenants.map(tenant =>
      t.test(tenant.slug + '-' + layout.width + '-' + layout.colorScheme, async () => {
        report.push(await exercise(worker, expected, browser, layout, tenant));
      }))));
  } finally {
    await browser.close();
  }
  assert.equal(fingerprint().sha256, expected);
  finishPortfolio(run, report, tenants);
});
