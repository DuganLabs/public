// Build site in apps/pendingbusiness/private/workspace first (pnpm exec nx run site:build).
// Run with node --test services/tenant-site/test/treasury-history-browser.mjs from the root.
import { d1 } from '../../leads/test/_d1.mjs';
import { buildSeedSql } from '../../../tools/greenput/seed-all-domains.mjs';
import { signOwnerSession } from '@duganlabs/basenative';
import { createTenantSiteWorker } from '../src/index.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { compiledWorker, fingerprint } from './_compiled-worker.mjs';
import { trackDocument, observeJourney, treasuryBundle, treasurySite } from './_journeys.mjs';
import { digest, layouts } from './_portfolio-evidence.mjs';
import { launchBrowser } from '../../../tools/audit/visual-qa.mjs';
const root = new URL('../../../apps/pendingbusiness/private/workspace/', import.meta.url);
// The same compiled upstream bytes are imported and pinned when selected.
const bundle=treasuryBundle();
if(process.env.TENANT_JOURNEY==='pendingbusiness'){
  const expected=JSON.parse(process.env.TENANT_TREASURY_FINGERPRINT);
  assert.equal(digest(bundle),expected.workerBundle,'PendingBusiness Worker bundle changed');
  assert.deepEqual(treasurySite(),expected);
}
const { default: treasury } = await import('data:text/javascript;base64,' + Buffer.from(bundle).toString('base64'));
const { createSqliteD1 } = await import(new URL('worker/test/helpers/sqlite-d1.ts', root));

const { chromium } = createRequire(new URL('../../../tools/audit/package.json', import.meta.url))('playwright');
const launch = () => process.env.CHROMIUM_PATH
  ? chromium.launch({ executablePath: process.env.CHROMIUM_PATH }) : launchBrowser(chromium);
const origin = 'https://app.pendingbusiness.com';
const out = 'dist/audit/treasury';
const mime = { html: 'text/html', css: 'text/css', js: 'text/javascript', png: 'image/png', svg: 'image/svg+xml', ico: 'image/x-icon' };
const assets = {
  fetch(request) {
    const file = new URL(request.url).pathname.slice(1);
    if (file === 'manifest.json') {
      return new Response(readFileSync(new URL('dist/site/manifest.json', root)),
        { headers: { 'content-type': 'application/manifest+json' } });
    }
    if (!/^[\w.-]+\.(?:html|css|js|png|svg|ico)$/.test(file)) return new Response(null, { status: 404 });
    const body = readFileSync(new URL('dist/site/' + file, root));
    return new Response(body, { headers: { 'content-type': mime[file.split('.').at(-1)] } });
  },
};

async function checkFocusRing(target) {
  const visible = () => target.evaluate(el => {
    const style = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    const halo = Math.max(0, parseFloat(style.outlineWidth) + parseFloat(style.outlineOffset));
    // A scroll container can crop the outline while leaving the link and
    // its center fully visible. The clip is inside its border.
    for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
      const css = getComputedStyle(p);
      if (css.overflowX === 'visible' && css.overflowY === 'visible') continue;
      const box = p.getBoundingClientRect();
      const left = box.left + p.clientLeft, top = box.top + p.clientTop;
      if (css.overflowX !== 'visible' && (r.left - halo < left - 1 || r.right + halo > left + p.clientWidth + 1)) return false;
      if (css.overflowY !== 'visible' && (r.top - halo < top - 1 || r.bottom + halo > top + p.clientHeight + 1)) return false;
    }
    // Fragment navigation to a heading marks its text. Actual controls
    // still need their complete focus ring, including inside scrollports.
    const heading = el.matches('h1[tabindex="-1"],h2[tabindex="-1"],h3[tabindex="-1"]');
    const visible = heading
      ? style.textDecorationLine.includes('underline') && parseFloat(style.textDecorationThickness) >= 2 &&
        style.textDecorationColor !== 'rgba(0, 0, 0, 0)'
      : style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) > 0;
    return document.documentElement.lang === 'en' && el.matches(':focus-visible') && el.contains(hit) && visible &&
      r.left - halo >= -1 && r.right + halo <= innerWidth + 1 &&
      r.top - halo >= -1 && r.bottom + halo <= innerHeight + 1;
  });
  // Native focus scrolling can finish after the key event.
  for (let i = 0; i < 20 && !await visible(); i++) await new Promise(resolve => setTimeout(resolve, 50));
  assert.ok(await visible(), 'expected page language and visible, unobscured keyboard focus');
}

async function setup(t, status = 'mfj') {
  const site = d1();
  site.db.exec(buildSeedSql());
  let worker=createTenantSiteWorker();
  if(process.env.TENANT_JOURNEY==='pendingbusiness'){
    const artifact=fingerprint();assert.equal(artifact.sha256,process.env.TENANT_WORKER_SHA256);
    worker=trackDocument(await compiledWorker(artifact.sha256),artifact.sha256,'pendingbusiness');
  }
  const { db, raw } = createSqliteD1();
  t.after(() => { site.db.close(); raw.close(); });
  const env = { DB: site.DB, PENDINGBUSINESS_APP_ENABLED: 'true', GREENPUT_OWNER_ID: crypto.randomUUID(),
    OWNER_AUTH_SECRET: crypto.randomUUID(), OWNER_EMAILS: 'studio@example.com,other@example.com',
    LEADS: { async fetch() { return new Response(null, { status: 404 }); } } };
  const signed = async email => 'dl_owner_session=' + await signOwnerSession(email, env.OWNER_AUTH_SECRET);
  const owner = await signed('studio@example.com');
  raw.prepare(`INSERT INTO users(email,display_name,filing_status,state,handle,role)
    VALUES ('studio@example.com','Fixture',?,'CA','fixture','admin')`).run(status);
  const product = { DB: db, ASSETS: assets, OWNER: {
    fetch: (url, init) => worker.fetch(new Request(url, init), env),
  } };
  env.APP_PENDINGBUSINESS = { fetch: req => {
    assert.ok(!new URL(req.url).pathname.startsWith('/api/plaid/'), 'provider ingress must stay held');
    return treasury.fetch(req, product, { waitUntil() {} });
  } };
  const run = (path, init) => worker.fetch(new Request('https://' + path, init), env);
  const fetch = (path, cookie = owner) => worker.fetch(new Request(origin + path, { headers: { cookie } }), env);
  return { env, worker, signed, owner, raw, product, fetch, run };
}
async function sectionNavigation(page, name, section) {
  const nav = page.getByRole('navigation', { name: 'primary' });
  const link = title => nav.getByRole('link', { name: title, exact: true });
  for (let i = 0; i < 5; i++) {
    await page.keyboard.press('Tab');
    if (await link('Dashboard').evaluate(el => el === document.activeElement)) break;
  }
  for (const title of ['Dashboard', 'Account', 'Settings']) {
    if (title !== 'Dashboard') await page.keyboard.press('Tab');
    const target = link(title);
    assert.ok(await target.evaluate(el => el === document.activeElement), section + ' → ' + title);
    await checkFocusRing(target);
    if (title === 'Account') await page.screenshot({ path: out + '/' + name + '-' + section + '-nav.png', scale: 'css' });
  }
}

async function checkTheme(page, preference, scheme, shot) {
  const theme = page.getByRole('group', { name: 'Theme', exact: true });
  assert.equal(await theme.count(), 1);
  assert.ok(await theme.getByRole('radio', { name: preference, exact: true }).isChecked());
  await page.waitForFunction(({ mode, background }) =>
    (document.documentElement.dataset.theme || 'system') === mode &&
    getComputedStyle(document.body).backgroundColor === background, {
    mode: preference.toLowerCase(), background: scheme === 'dark' ? 'rgb(11, 12, 14)' : 'rgb(251, 251, 250)',
  });
  const sizes = await theme.getByRole('radio').evaluateAll(options => options.map(option => {
    const r = option.getBoundingClientRect();
    return [r.width, r.height, r.left, innerWidth - r.right];
  }));
  assert.equal(sizes.length, 3);
  for (const [w, h, left, right] of sizes) {
    assert.ok(w >= 44 && h >= 44 && left >= 0 && right >= -1, 'Theme target ' + [w, h, left, right].join(', '));
  }
  if (shot) await page.locator('footer').screenshot({ path: out + '/' + shot + '.png', scale: 'css' });
}


async function settingsFixture(t) {
  const app = await setup(t);
  const { raw } = app;
  const { lastInsertRowid: peer } = raw.prepare(
    `INSERT INTO users(email,display_name,filing_status,state,handle,role,monthly_living_expenses)
     VALUES ('other@example.com','Separate','mfj','CA','separate','admin',321)`).run();
  const { lastInsertRowid: income } = raw.prepare(
    "INSERT INTO income_sources(user_id,label,type,gross_annual) VALUES (?,'Separate wages','w2',321)").run(peer);
  const { lastInsertRowid: liability } = raw.prepare(
    "INSERT INTO liabilities(user_id,label,type,principal,rate_apr) VALUES (?,'Separate balance','cc',321,0.02)").run(peer);
  const peerValues = () => raw.prepare(
    `SELECT monthly_living_expenses AS living, gross_annual AS wages, principal
       FROM users u JOIN income_sources i ON i.user_id=u.id JOIN liabilities l ON l.user_id=u.id
       WHERE u.id=? AND i.id=? AND l.id=?`).get(peer, income, liability);
  return { ...app, income, liability, peerValues };
}


const readable = new Set([
  '/manifest.json', '/bn-appearance.css', '/bn-appearance.js',
  '/app', '/settings', '/main.js', '/settings.js', '/brand.pendingbusiness.css', '/styles.css',
  '/favicon.ico', '/favicon.svg', '/favicon-light.png', '/favicon-dark.png', '/api/auth/me', '/api/situation',
  '/api/scenarios', '/api/household', '/api/income-sources', '/api/liabilities',
  '/api/plaid/credentials', '/api/plaid/accounts',
]);


test('settings corrections, saves and edits survive reload and refresh the protected dashboard offline', async t => {
  const browser = await launch();
  t.after(() => browser.close());
  const network = t.mock.method(globalThis, 'fetch', () => assert.fail('Unexpected outside request'));
  mkdirSync(out, { recursive: true });
  for (const width of process.env.PB_BROWSER_FOCUS ? [390] : [390, 768, 1440]) for (const colorScheme of process.env.PB_BROWSER_FOCUS ? ['light'] : ['light', 'dark']) {
    await t.test(width + '-' + colorScheme, async t => {
      const { owner, worker, env, fetch, peerValues, raw, run } = await settingsFixture(t);
      const before = peerValues();
      const page = await browser.newPage({
        viewport: { width, height: width === 390 ? 844 : 900 }, colorScheme,
        offline: true, bypassCSP: false, serviceWorkers: 'block', hasTouch: width === 390, reducedMotion: 'reduce',
      });
      t.after(() => page.close());
      page.setDefaultTimeout(4500);
      await page.context().addCookies([{ url: origin, name: 'dl_owner_session', value: owner.split('=')[1],
        httpOnly: true, secure: true }]);
      const errors = [];
      const writes = [];
      let scenarioPosts = 0;
      let expectReserveError = false;
      // Only the two deliberate Save actions below may persist a simulation.
      let allowSave = false;
      let saves = 0;
      const late = Promise.withResolvers();
      t.after(() => late.resolve());
      page.on('pageerror', e => errors.push(e.name));
      await page.route('**/*', async route => {
        const req = route.request();
        const { origin: host, pathname, search } = new URL(req.url());
        const method = req.method();
        if (method === 'POST' && pathname === '/api/scenario') scenarioPosts++;
        const preview = method === 'POST' && pathname === '/api/scenario' && req.postDataJSON().persist === false;
        const saving = allowSave && method === 'POST' && pathname === '/api/scenario' &&
          req.postDataJSON().persist === true;
        const edit = method === 'PATCH' && /^\/api\/(household|(?:income-sources|liabilities)\/\d+)$/.test(pathname);
        const add = method === 'POST' && ['/api/income-sources', '/api/liabilities'].includes(pathname);
        if (host !== origin || search || !(edit || add || preview || saving || (method === 'GET' && readable.has(pathname)))) {
          errors.push('unexpected request');
          return route.abort();
        }
        if (saving) {
          allowSave = false;
          saves++;
        }
        const response = await worker.fetch(new Request(req.url(), {
          method, body: req.postDataBuffer(), headers: await req.allHeaders(),
        }), env);
        if (preview && req.postDataJSON().oneTimeIncome === 6000) await late.promise;
        if (preview && req.postDataJSON().oneTimeIncome === 6100) return route.fulfill({ status: 503 });
        // An earlier Worker response has no display metadata. Even the previous
        // successful preview's targets cannot identify this calculation's basis.
        if (preview && req.postDataJSON().oneTimeIncome === 5340.28) {
          const { targetBalances, ...previousFormat } = await response.json();
          assert.ok(targetBalances.length);
          return route.fulfill({ status: response.status, headers: Object.fromEntries(response.headers),
            json: previousFormat });
        }
        const expected = pathname.startsWith('/api/plaid/') ? 403 : preview && expectReserveError ? 409 : add ? 201 : 200;
        if (response.status !== expected) errors.push([method, pathname, response.status]);
        // Brand icons are public. All documents, bundles and data stay private.
        if (!pathname.startsWith('/favicon') && (!response.headers.get('cache-control')?.includes('no-store') ||
            !response.headers.get('x-robots-tag')?.includes('noindex') ||
            response.headers.get('referrer-policy') !== 'no-referrer')) errors.push(['privacy headers', pathname]);
        if (edit || add) writes.push(method + ' ' + pathname.replace(/\/\d+$/, '/id'));
        return route.fulfill({ status: response.status, headers: Object.fromEntries(response.headers),
          body: Buffer.from(await response.arrayBuffer()) });
      });
      const activate = async control => {
        await control.waitFor();
        if (width === 390) return control.tap();
        await control.press('Enter');
      };
      const button = name => page.getByRole('button', { name, exact: true });
      const link = name => page.getByRole('link', { name, exact: true }).first();
      const label = name => page.getByLabel(name, { exact: true });
      const capture = async (key, target = page) => {
        assert.deepEqual(errors, []);
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
        assert.equal(await page.locator('iframe,script[src^="http"]').count(), 0);
        assert.doesNotMatch(await page.locator('main').innerText(), /Separate wages|Separate balance/);
        // Capture the complete section below the sticky app bar, without
        // scrolling the heading underneath it or including integration forms.
        let clip;
        if (target !== page) {
          await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
          clip = await target.boundingBox();
          assert.ok(clip);
        }
        await page.screenshot({ path: out + '/' + t.name + '-settings-' + key + '.png', animations: 'disabled',
          fullPage: !!clip, clip });
      };
      const receive = (path, method) => page.waitForResponse(r => r.url() === origin + '/api/' + path
        && (!method || r.request().method() === method));
      const screen = async (path, navigate, endpoints) => {
        const [responses] = await Promise.all([Promise.all(endpoints.map(key => receive(key))), navigate()]);
        await page.waitForURL(origin + path);
        assert.ok(responses.every(response => response.ok() || (new URL(response.url()).pathname.startsWith('/api/plaid/') && response.status() === 403)));
        await page.evaluate(() => document.fonts.ready);
        assert.deepEqual(errors, []);
        return Promise.all(responses.map(response => response.ok() ? response.json() : null));
      };
      const dashboard = navigate => screen('/app', navigate, ['situation', 'scenario']);
      const settings = navigate => screen('/settings', navigate, ['household', 'income-sources', 'liabilities',
        'plaid/credentials', 'plaid/accounts']);
      const save = async (name, path, message) => {
        // Each ledger reloads its own list after a write. Finish that request
        // before navigating so the next screen cannot observe a stale response.
        const list = path.split('/')[0];
        const [response, refreshed] = await Promise.all([
          receive(path, list === 'household' || list !== path ? 'PATCH' : 'POST'),
          list === 'household' ? null : receive(list, 'GET'), activate(button(name)),
        ]);
        if (refreshed) assert.equal(await refreshed.finished(), null);
        assert.ok(response.ok());
        await page.getByText(message, { exact: true }).waitFor();
        return response.json();
      };
      const invalid = async (control, name, message, correction, key) => {
        const count = writes.length;
        const hint = await control.getAttribute('aria-describedby');
        assert.equal(await control.getAttribute('aria-invalid'), 'false');
        await activate(button(name));
        const status = page.getByText(message);
        await status.waitFor();
        assert.equal(await status.getAttribute('aria-live'), 'polite');
        assert.equal(await control.getAttribute('aria-invalid'), 'true');
        assert.ok(await control.evaluate(el => document.activeElement === el));
        assert.ok((await control.getAttribute('aria-describedby')).split(' ').includes(await status.getAttribute('id')));
        assert.ok(await status.evaluate(el => el.closest('[data-bn="field"]')?.contains(document.activeElement)));
        if (key) await capture(key, page.getByRole('region', { name: name === 'Save liability' ? /^Liabilities/ : /^Household/ }));
        await control.fill(correction);
        await status.waitFor({ state: 'hidden' });
        assert.equal(await control.getAttribute('aria-invalid'), 'false');
        assert.equal(await control.getAttribute('aria-describedby'), hint);
        assert.equal(writes.length, count);
      };
      const [initial] = await dashboard(() => page.goto(origin + '/app'));
      assert.equal(initial.projectedMagi, 0);
      assert.equal(initial.situation.fixedObligationsMonthly, 0);
      const [, , , connection, accounts] = await settings(() => activate(link('Settings')));
      assert.equal(connection, null);
      assert.equal(accounts, null);
      assert.ok(await page.locator('#btn-connect').isDisabled());
      assert.equal(await page.getByRole('form').count(), 4);
      const provider = page.getByRole('form', { name: /^Plaid credentials/ });
      assert.equal(await provider.getAttribute('method'), 'post');
      assert.equal(await provider.getAttribute('action'), '/settings');
      await sectionNavigation(page, t.name, 'settings');
      await checkTheme(page, 'System', colorScheme, t.name + '-settings-theme');
      const living = label('Monthly living expenses');
      const floor = label('Liquidity floor, monthly');
      await living.fill('-1');
      await invalid(living, 'Save household', /Monthly living expenses must be a number/, '915.25', 'validation');
      if (width !== 390) {
        await page.keyboard.press('Tab');
        assert.ok(await floor.evaluate(el => el === document.activeElement && el.matches(':focus-visible')));
      }
      await living.fill('915.254');
      await invalid(living, 'Save household', /Monthly living expenses.*two decimal places/, '915.25');
      await floor.fill('105.001');
      await invalid(floor, 'Save household', /Liquidity floor, monthly.*two decimal places/, '105', 'reserve-validation');
      await label('S-Corp salary share (%)').fill('55');
      const { household } = await save('Save household', 'household', 'Saved. The dashboard now runs on these figures.');
      assert.equal(household.scorpSalarySplit, 0.55);
      assert.equal(household.monthlyLivingExpenses, 915.25);
      await capture('household', page.getByRole('region', { name: /^Household/ }));

      const gross = label('Gross, annual');
      await label('Source').fill('Sample wages');
      await invalid(gross, 'Save income source', /Gross, annual is required/, '24000');
      const { incomeSource } = await save('Save income source', 'income-sources', 'Added Sample wages. The dashboard now uses it.');
      await activate(button('Edit income source Sample wages'));
      assert.equal(await gross.inputValue(), '24000');
      await gross.fill('36000');
      await save('Save income source', 'income-sources/' + incomeSource.id, 'Updated Sample wages. The dashboard now uses it.');

      const apr = label('APR (%)');
      await label('Liability').fill('Sample card');
      await label('Principal').fill('9600');
      await label('Minimum payment, monthly').fill('70');
      await apr.fill('101');
      await invalid(apr, 'Save liability', /APR \(%\) must be a number/, '8.75');
      const principal = label('Principal');
      const minimum = label('Minimum payment, monthly');
      const checkCents = async (field, correction, key, action = 'Save liability') => {
        await field.fill('0.001');
        await invalid(field, action, /must have at most two decimal places\./, correction, key);
      };
      await checkCents(principal, '9600');
      await checkCents(minimum, '70', 'minimum-validation');
      const { liability } = await save('Save liability', 'liabilities', /^Added Debt #\d+ · Sample card\. The dashboard now uses it\.$/);
      assert.equal(liability.rateApr, 0.0875);
      const editCard = button('Edit Debt #' + liability.id + ' · Sample card');
      const saveCard = 'Save liability #' + liability.id;
      await activate(editCard);
      assert.equal(await apr.inputValue(), '8.75');
      await checkCents(principal, '9600', undefined, saveCard);
      await checkCents(minimum, '80', undefined, saveCard);
      await save(saveCard, 'liabilities/' + liability.id,
        'Updated Debt #' + liability.id + ' · Sample card. The dashboard now uses it.');

      const [profile, wages, debt] = await settings(() => page.reload());
      assert.deepEqual(profile.household, household);
      assert.equal(await living.inputValue(), '915.25');
      assert.equal(await floor.inputValue(), '105');
      assert.equal(await label('S-Corp salary share (%)').inputValue(), '55');
      assert.deepEqual(wages.incomeSources, [{ ...incomeSource, grossAnnual: 36000 }]);
      assert.deepEqual(debt.liabilities, [{ ...liability, minPaymentMonthly: 80 }]);
      await activate(button('Edit income source Sample wages'));
      assert.equal(await gross.inputValue(), '36000');
      await capture('income', page.getByRole('region', { name: /^Income sources/ }));
      await gross.fill('900');
      await activate(button('Cancel edit'));
      assert.equal(await gross.inputValue(), '');
      await activate(editCard);
      assert.equal(await label('Minimum payment, monthly').inputValue(), '80');
      await capture('liability', page.getByRole('region', { name: /^Liabilities/ }));
      await activate(button('Cancel edit'));
      assert.ok(await editCard.evaluate(el => el === document.activeElement));
      const [refreshed, scenario] = await dashboard(() => activate(link('Dashboard')));
      assert.equal(refreshed.projectedMagi, 36000);
      assert.equal(refreshed.situation.fixedObligationsMonthly, 995.25);
      assert.equal(refreshed.situation.liquidityFloorMonthly, 105);
      assert.equal(scenario.waterfall.fixedObligations, 995.25);
      assert.equal(scenario.waterfall.liquidityReserve, 105);
      assert.equal(await page.locator('#stat-magi').innerText(), '$36,000');
      assert.equal(await page.locator('#stat-debt').innerText(), '−$9,600');
      assert.match(await page.locator('#waterfall-rows').innerText(), /−\$995\.25/);
      assert.match(await page.locator('#income-rows').innerText(), /Sample wages/);
      assert.match(await page.locator('#liability-rows').innerText(), /Sample card/);
      await capture('dashboard');
      const projection = page.getByRole('form', { name: /Scenario runner/ });
      const extra = projection.locator('#onetime-input');
      const message = page.getByRole('status', { name: 'Allocation check' });
      assert.equal(await message.getAttribute('aria-live'), 'polite');
      assert.equal(await message.textContent(), '');
      assert.equal(scenario.waterfall.debtAvalanche.amount, 4259.75);
      assert.match(await page.locator('#liability-rows').innerText(), /avalanche target/i);
      const preview = async value => {
        const [response] = await Promise.all([receive('scenario', 'POST'), extra.fill(value)]);
        assert.ok(response.ok());
        const result = await response.json();
        assert.equal(result.waterfall.debtAvalanche.liabilityId, liability.id);
        return [result.waterfall.debtAvalanche.amount, result.waterfall.discretionary];
      };
      // $80 is in fixed obligations already. The extra amount may only fill
      // the $9,520 gap, even when the month's surplus reaches $9,600.01.
      assert.deepEqual(await preview('5340.26'), [9520, 80.01]);
      await message.filter({ hasText: /\$80\.01 remains unallocated/ }).waitFor();
      assert.match(await message.textContent(), /extra amount for Sample card at \$9,520\.00/);
      assert.match(await page.locator('#waterfall-rows').innerText(), /\$9,600\.00 balance.*\$80\.00 minimum reserved.*Unallocated\s+\$80\.01/is);
      assert.match(await page.locator('#scenario-help').innerText(), /Exact payoff amounts are unknown/);
      await capture('allocation', page.locator('#scenario'));
      // Simulate a Settings tab changing the balance without refreshing this
      // dashboard. The next preview must explain the same record it calculated.
      const changeCard = raw.prepare('UPDATE liabilities SET label=?,principal=?,rate_apr=?,min_payment_monthly=? WHERE id=? AND user_id=?');
      changeCard.run('Revised sample', 9680, 0.09, 81, liability.id, liability.userId);
      assert.deepEqual(await preview('5340.27'), [9599, 0.02]);
      await message.filter({ hasText: /extra amount for Revised sample at \$9,599\.00.*\$0\.02 remains unallocated/ }).waitFor();
      const currentRows = page.locator('#waterfall-rows');
      assert.ok((await currentRows.innerText()).includes('Debt #' + liability.id + ' · Revised sample @ 9.00%'));
      assert.match(await currentRows.innerText(), /\$9,680\.00 balance.*\$81\.00 minimum reserved.*−\$9,599\.00/s);
      assert.doesNotMatch(await currentRows.innerText(), /Sample card|\$9,600\.00/);
      assert.match(await page.locator('#liability-rows').innerText(), /Reload to check/);
      assert.doesNotMatch(await page.locator('#liability-rows').innerText(), /avalanche target/i);
      await capture('revised-balance', page.locator('#scenario'));
      assert.deepEqual(await preview('5340.28'), [9599, 0.03]);
      await message.filter({ hasText: /unavailable.*\$0\.03 remains unallocated/ }).waitFor();
      assert.ok((await currentRows.innerText()).includes('Debt #' + liability.id + ' · Balance unavailable'));
      assert.doesNotMatch(await currentRows.innerText(), /Sample card|Revised sample/);
      assert.equal(saves, 0);
      changeCard.run(liability.label, liability.principal, liability.rateApr, 80, liability.id, liability.userId);
      assert.deepEqual(await preview('5340.26'), [9520, 80.01]);
      await message.filter({ hasText: /extra amount for Sample card at \$9,520\.00/ }).waitFor();
      assert.match(await page.locator('#liability-rows').innerText(), /avalanche target/i);
      const noCurrentPreview = async error => {
        await page.locator('#scenario-status').filter({ hasText: error }).waitFor();
        assert.equal(await page.locator('#allocation-note').textContent(), '');
        assert.equal(await page.locator('#waterfall').isVisible(), false);
        assert.equal(await page.locator('#wf-magi').textContent(), '—');
        assert.equal(await page.locator('#wf-threshold').textContent(), '—');
        assert.doesNotMatch(await page.locator('#liability-rows').innerText(), /avalanche target|preview #/i);
      };
      await extra.fill('-1');
      await noCurrentPreview(/non-negative/);
      assert.equal(await extra.getAttribute('aria-invalid'), 'true');
      assert.equal(await extra.getAttribute('aria-describedby'), 'scenario-status');
      await activate(button('Save scenario'));
      assert.equal(await extra.evaluate(el => document.activeElement === el), true);
      await capture('invalid-preview', page.locator('#scenario'));
      await preview('5340.26');
      await message.filter({ hasText: /remains unallocated/ }).waitFor();
      assert.equal(await extra.getAttribute('aria-describedby'), null);
      assert.equal(await extra.getAttribute('aria-invalid'), 'false');
      const net = projection.locator('#greenput-input');
      for (const [field, value] of [[extra, '5260.259'], [net, '8000.009']]) {
        const before = scenarioPosts;
        assert.equal(await field.getAttribute('step'), '0.01');
        await field.fill(value);
        await noCurrentPreview(/two decimal places/);
        assert.equal(await field.getAttribute('aria-invalid'), 'true');
        assert.equal(await field.getAttribute('aria-describedby'), 'scenario-status');
        await activate(button('Save scenario'));
        assert.equal(await field.evaluate(el => document.activeElement === el), true);
        assert.equal(scenarioPosts, before);
        if (field === extra) {
          await capture('precision-preview', page.locator('#scenario'));
          assert.deepEqual(await preview('5260.29'), [9520, 0.04]);
        } else {
          const [corrected] = await Promise.all([receive('scenario', 'POST'), net.fill('8000')]);
          assert.equal((await corrected.json()).waterfall.discretionary, 0.04);
        }
        await message.filter({ hasText: /\$0\.04 remains unallocated/ }).waitFor();
        assert.equal(await field.getAttribute('aria-invalid'), 'false');
        assert.equal(await field.getAttribute('aria-describedby'), null);
      }
      await extra.fill('6100');
      await noCurrentPreview(/HTTP 503/);
      await capture('unavailable-preview', page.locator('#scenario'));
      await Promise.all([
        page.waitForRequest(req => req.url() === origin + '/api/scenario' && req.postDataJSON().oneTimeIncome === 6000),
        extra.fill('6000'),
      ]);
      assert.equal(await message.textContent(), '');
      assert.doesNotMatch(await page.locator('#liability-rows').innerText(), /avalanche target/i);
      assert.deepEqual(await preview('5260.25'), [9520, 0]);
      await page.locator('#waterfall-rows').getByText('−$9,520.00', { exact: true }).waitFor();
      await page.locator('#allocation-note:empty').waitFor({ state: 'attached' });
      const [older] = await Promise.all([receive('scenario', 'POST'), late.resolve()]);
      const earlier = (await older.json()).waterfall;
      assert.equal(earlier.debtAvalanche.amount, 9520);
      assert.equal(earlier.discretionary, 739.75);
      await page.waitForFunction(() => document.readyState === 'complete');
      assert.equal(await message.textContent(), '');
      assert.match(await page.locator('#waterfall-rows').innerText(), /−\$9,520\.00/);
      assert.deepEqual(await preview('0'), [4259.75, 0]);
      const [short] = await Promise.all([receive('scenario', 'POST'),
        projection.locator('#greenput-input').fill('0')]);
      assert.deepEqual((await short.json()).waterfall.debtAvalanche, { liabilityId: null, amount: 0, allocations: [] });
      await page.locator('#waterfall-rows').getByText('Shortfall', { exact: true }).waitFor();
      assert.doesNotMatch(await page.locator('#liability-rows').innerText(), /avalanche target/i);
      assert.deepEqual((await (await fetch('/api/scenarios')).json()).scenarios, []);

      // New current balances must neither rewrite nor relabel an older uncapped calculation.
      const { targetBalances: initialTargets, ...initialResult } = scenario;
      assert.deepEqual(initialTargets.map(row => row.id), [liability.id]);
      const historical = { ...initialResult, inputs: { ...scenario.inputs, oneTimeIncome: 5340.26 },
        waterfall: { ...scenario.waterfall, grossIn: 13340.26,
          debtAvalanche: { liabilityId: liability.id, amount: 9600.01 } } };
      delete historical.waterfall.shortfall;
      raw.prepare('INSERT INTO scenarios(user_id,label,inputs_json,computed_json) VALUES (?,?,?,?)')
        .run(liability.userId, 'Previous model', JSON.stringify(historical.inputs), JSON.stringify(historical));
      const addDebt = raw.prepare('INSERT INTO liabilities(user_id,label,type,principal,rate_apr) VALUES (?,?,?,?,?)');
      const zero = addDebt.run(liability.userId, 'Zero balance', 'cc', 0, 0.25).lastInsertRowid;
      const next = addDebt.run(liability.userId, 'Second sample', 'cc', 10.01, 0.06).lastInsertRowid;
      // The lowest rate should still come last even with the lowest priority number.
      raw.prepare('UPDATE liabilities SET priority=1 WHERE id=? AND user_id=?').run(next, liability.userId);
      // A separate zero-minimum fixture retains the full-principal rollover
      // case. Neither preview changes the recorded balances or saved history.
      raw.prepare('UPDATE liabilities SET min_payment_monthly=0 WHERE id=? AND user_id=?')
        .run(liability.id, liability.userId);
      await dashboard(() => page.reload());
      await page.getByText('Earlier single-target model', { exact: true }).waitFor();
      assert.match(await page.locator('#saved-rows').innerText(), /−\$9,600\.01/);
      await page.getByText('No balance', { exact: true }).waitFor();
      // Display the stored IDs used by saved scenarios. The highest APR here
      // is a paid balance, so neither ledger order nor allocation order is an ID.
      const list = page.locator('#liability-rows');
      const checkDebtIds = async first => {
        await list.getByText(first, { exact: true }).waitFor();
        const identities = list.locator('tbody [data-ident]');
        assert.deepEqual(await identities.locator('[data-ident-name]').allInnerTexts(),
          ['Zero balance', first, 'Second sample']);
        const ids = identities.locator('[data-ident-meta]');
        assert.deepEqual(await ids.allInnerTexts(), [zero, liability.id, next].map(id => 'Debt #' + id + ' · Credit card'));
        assert.ok(await ids.evaluateAll(nodes => nodes.every(el => el.scrollWidth <= el.clientWidth + 1)));
      };
      await checkDebtIds('Sample card');
      const split = async (value, second, unallocated) => {
        const [response] = await Promise.all([receive('scenario', 'POST'), extra.fill(value)]);
        const { waterfall } = await response.json();
        assert.deepEqual(waterfall.debtAvalanche, {
          liabilityId: null, amount: 9600 + second, allocations: [
            { liabilityId: liability.id, amount: 9600 }, { liabilityId: next, amount: second },
          ],
        });
        assert.equal(waterfall.discretionary, unallocated);
        await message.filter({ hasText: 'across 2 balances. $' + unallocated.toFixed(2) + ' remains unallocated' }).waitFor();
        const rows = await page.locator('#waterfall-rows').innerText();
        assert.match(rows, /Debt 1 of 2.*Sample card.*−\$9,600\.00.*Debt 2 of 2.*Second sample/s);
        assert.ok(rows.includes('Debt #' + liability.id + ' · Sample card'));
        assert.ok(rows.includes('Debt #' + next + ' · Second sample'));
        assert.ok(rows.includes('−$' + second.toFixed(2)));
        assert.match(await page.locator('#liability-rows').innerText(), /No balance.*avalanche target.*Preview #2/is);
      };
      await split('5260.26', 0.01, 0);
      await split('5270.27', 10.01, 0.01);
      assert.match(await page.locator('#liability-rows').innerText(), /Second sample.*−\$10\.01.*−\$9,610\.01/s);
      await capture('multi-allocation', page.locator('#scenario'));
      // These examples run in the browser only, separately from the monthly
      // form, the owner's balances and the Worker snapshot endpoint.
      const requests = [];
      page.on('request', req => requests.push(req.method()));
      const monthly = await page.locator('#scenario').innerText();
      // An appearance change must not recalculate, clear or save a split preview.
      const opposite = colorScheme === 'dark' ? 'Light' : 'Dark';
      const chooseTheme = async name => {
        const option = page.getByRole('radio', { name, exact: true });
        if (width === 390) await option.tap();
        else await option.press('Space');
      };
      await chooseTheme(opposite);
      await checkTheme(page, opposite, opposite.toLowerCase());
      assert.equal(await extra.inputValue(), '5270.27');
      assert.equal(await page.locator('#scenario').innerText(), monthly);
      await chooseTheme('System');
      await checkTheme(page, 'System', colorScheme);
      assert.deepEqual(requests, []);
      const daily = page.locator('#daily-liquidity');
      const choices = daily.getByRole('group', { name: /Compare a fictional deposit/ });
      const deadlines = daily.getByRole('group', { name: /fictional bill deadline/i });
      const summary = daily.getByRole('status', { name: 'Daily example result' });
      const rows = daily.getByRole('table', { name: /Example only/ }).locator('tbody tr');
      const cells = index => rows.nth(index).locator('td').allTextContents();
      const compare = async (low, gap, days, deadline = 'March 1') => {
        const table = daily.getByRole('table', { name: /Same ledger and \$20 floor/ });
        assert.equal(await deadlines.getByRole('button', { pressed: true }).innerText(), deadline);
        const caption = await table.locator('caption').textContent();
        assert.ok(caption.includes('On ' + deadline + ' '));
        assert.match(caption, /remaining \$60.*ordinary autopay.*exclude fees and interest/);
        assert.match(await summary.innerText(), /same daily lows and gaps/);
        assert.deepEqual(await table.locator('th').allTextContents(),
          ['Example', 'Lowest cash', 'Largest gap', 'Days below floor']);
        assert.deepEqual(await table.locator('tbody td').allTextContents(),
          ['Daily preview', low, gap, days, 'Ordinary autopay', low, gap, days]);
      };
      assert.match(await daily.innerText(), /opening and independently verified closing balances/i);
      assert.equal(await choices.getByRole('button').count(), 3);
      assert.equal(await choices.getByRole('button', { pressed: true }).count(), 0);
      assert.equal(await deadlines.count(), 0);
      assert.equal(await daily.getByRole('table').count(), 0);
      const change = async (name, pressed = true, group = choices) => {
        const option = group.getByRole('button', { name, exact: true });
        assert.equal(await option.evaluate(el => el.form), null);
        assert.ok((await option.boundingBox()).height >= 48);
        await activate(option);
        assert.equal(await option.getAttribute('aria-pressed'), String(pressed));
        assert.equal(await group.getByRole('button', { pressed: true }).count(), Number(pressed));
        assert.match(await daily.locator('h2').innerText(), /Unknown for your accounts/i);
      };
      await change('Pending');
      await summary.filter({ hasText: '$10.00 below the floor on 2028-03-01' }).waitFor();
      assert.match(await summary.innerText(), /\$70\.00.*pending deposit/);
      assert.equal(await daily.getByRole('table', { name: /Example only/ }).count(), 1);
      assert.deepEqual(await cells(0), ['2028-02-28', '$30.00', '$70.00', '$70.00', '$0.00']);
      assert.deepEqual(await cells(1), ['2028-02-29', '$0.00', '$70.00', '$70.00', '$0.00']);
      assert.deepEqual(await cells(2), ['2028-03-01', '$60.00', '—', '$10.00', '$10.00']);
      await compare('$10.00', '$10.00', '1');
      await capture('daily', daily);
      await change('Settled');
      await summary.filter({ hasText: 'at or above the floor through March 1' }).waitFor();
      assert.deepEqual(await cells(1), ['2028-02-29', '$0.00', '$130.00', '$70.00', '$0.00']);
      assert.deepEqual(await cells(2), ['2028-03-01', '$60.00', '—', '$70.00', '$0.00']);
      await compare('$70.00', '$0.00', '0');
      await capture('daily-settled', daily);
      // Only the deadline changes. The same $130 close can hide a $10 gap.
      await change('February 29', true, deadlines);
      assert.match(await summary.innerText(), /\$130\.00.*bill first.*\$10\.00 below the floor on 2028-02-29/);
      assert.doesNotMatch(await summary.innerText(), /pending deposit/i);
      assert.deepEqual(await cells(1), ['2028-02-29', '$60.00', '$130.00', '$10.00', '$10.00']);
      assert.deepEqual(await cells(2), ['2028-03-01', '$0.00', '—', '$70.00', '$0.00']);
      await compare('$10.00', '$10.00', '1', 'February 29');
      if (width === 390 && colorScheme === 'light') await capture('daily-earlier-deadline', daily);
      await change('Pending');
      assert.match(await summary.innerText(), /pending deposit.*2028-02-29/);
      await compare('$10.00', '$10.00', '2', 'February 29');
      await change('Mismatch');
      for (const date of ['February 29', 'March 1']) {
        if (date === 'March 1') await change(date, true, deadlines);
        assert.equal(await deadlines.getByRole('button', { pressed: true }).innerText(), date);
        await summary.filter({ hasText: 'Daily coverage is unknown.' }).waitFor();
        assert.match(await summary.innerText(), /\$129\.99.*differs.*\$0\.01/);
        assert.match(await summary.innerText(), /No autopay comparison is available/);
        assert.equal(await daily.getByRole('table').count(), 0);
        assert.doesNotMatch(await daily.innerText(), /above the floor|\$130\.00|\$70\.00|\$10\.00|Ordinary autopay|same daily lows/i);
      }
      await capture('daily-mismatch', daily);
      await change('Mismatch', false);
      assert.equal(await deadlines.count(), 0);
      assert.equal(await summary.textContent(), '');
      assert.equal(await daily.getByRole('table').count(), 0);
      assert.doesNotMatch(await daily.innerText(), /\$129\.99|\$100/);
      assert.equal(await page.locator('#scenario').innerText(), monthly);
      assert.deepEqual(requests, []);
      const history = (await (await fetch('/api/scenarios')).json()).scenarios;
      assert.equal(history.length, 1);
      assert.deepEqual(history[0].result, historical);
      const [, , ledger] = await settings(() => activate(link('Settings')));
      assert.deepEqual(ledger.liabilities.map(row => row.label), ['Zero balance', 'Sample card', 'Second sample']);
      await checkDebtIds('Sample card');
      assert.match(await list.innerText(), /Zero balance.*\$0\.00.*Sample card.*Second sample.*−\$10\.01/s);
      assert.match(await list.locator('caption').textContent(), /Highest APR first.*lower priority number.*lower record ID/);
      assert.equal(await label('Priority').getAttribute('aria-describedby'), 'liability-priority-help');
      assert.match(await page.locator('#liability-priority-help').innerText(), /equal APRs.*never overrides a higher APR/);
      await capture('ledger-order', page.getByRole('region', { name: /^Liabilities/ }));

      // Compare equal inputs and identical totals. Only the original stored
      // order distinguishes a first-cent rollover from a single allocation.
      const saved = page.locator('#saved-rows');
      const saveRun = async () => {
        await net.fill('8000.01');
        const [run] = await Promise.all([
          page.waitForResponse(r => r.url() === origin + '/api/scenario' &&
            r.request().postDataJSON().oneTimeIncome === 5260.25), extra.fill('5260.25'),
        ]);
        const { targetBalances, ...model } = await run.json();
        assert.deepEqual(targetBalances.map(row => row.id).sort(),
          model.waterfall.debtAvalanche.allocations.map(row => row.liabilityId).sort());
        assert.equal(model.waterfall.debtAvalanche.amount, 9600.01);
        assert.equal(model.waterfall.discretionary, 0);
        allowSave = true;
        const [stored, refreshed] = await Promise.all([
          receive('scenario', 'POST'), receive('scenarios', 'GET'), activate(button('Save scenario')),
        ]);
        assert.deepEqual(await stored.json(), { ...model, targetBalances });
        assert.deepEqual((await refreshed.json()).scenarios[0].result, model);
        return model;
      };
      await dashboard(() => page.goto(origin + '/app'));
      const splitRun = await saveRun();
      assert.deepEqual(splitRun.waterfall.debtAvalanche.allocations, [
        { liabilityId: liability.id, amount: 9600 }, { liabilityId: next, amount: 0.01 },
      ]);
      raw.prepare('UPDATE liabilities SET principal=9601,label=? WHERE id=? AND user_id=?')
        .run('Updated sample', liability.id, liability.userId);
      await dashboard(() => page.reload());
      const oneRun = await saveRun();
      assert.deepEqual(oneRun.waterfall.debtAvalanche.allocations, [{ liabilityId: liability.id, amount: 9600.01 }]);
      // Same user, timestamp, income and totals. Only the saved allocation
      // and persistent scenario number can identify the intended run.
      const originalRuns = (await (await fetch('/api/scenarios')).json()).scenarios;
      assert.equal(originalRuns.length, 3);
      raw.prepare("UPDATE scenarios SET created_at='2026-10-15 12:10:00' WHERE user_id=? AND id IN (?,?)")
        .run(liability.userId, originalRuns[0].id, originalRuns[1].id);
      await dashboard(() => page.reload());
      await saved.getByText('Earlier single-target model', { exact: true }).waitFor();
      await checkDebtIds('Updated sample');
      await capture('ledger-ids', page.locator('#liabilities'));
      const compared = saved.locator('tbody tr');
      assert.equal(await compared.count(), 3);
      const inspect = async (index, name, entries) => {
        const row = compared.nth(index);
        assert.deepEqual(await row.locator('[data-numeric]').allInnerTexts(),
          ['$8,000.01', '$5,260.25', '−$9,600.01', '$0.00']);
        const toggle = row.locator('summary');
        assert.equal(await toggle.innerText(), name);
        assert.ok((await toggle.getAttribute('aria-label')).startsWith(name));
        assert.ok(await toggle.evaluate(el => el.getBoundingClientRect().height >= 44));
        await activate(toggle);
        assert.deepEqual(await row.locator('ol li').allInnerTexts(), entries);
        if (width !== 390) assert.ok(await toggle.evaluate(el => document.activeElement === el));
      };
      const viewed = [];
      page.on('request', req => viewed.push(req.method()));
      assert.deepEqual(await saved.locator('th[data-numeric]').allTextContents(),
        ['SE net / mo', 'One-time', 'Avalanche', 'Unallocated']);
      await inspect(0, '1 balance', ['Debt #' + liability.id + '\n−$9,600.01']);
      await inspect(1, '2 balances', ['Debt #' + liability.id + '\n−$9,600.00', 'Debt #' + next + '\n−$0.01']);
      assert.equal(await compared.nth(2).locator('details').count(), 0);
      assert.deepEqual(await compared.nth(2).locator('td[data-numeric]').allInnerTexts(),
        ['$8,000.00', '$5,340.26', '−$9,600.01', '$0.00']);
      assert.doesNotMatch(await saved.innerText(), /Updated sample|Second sample/);
      assert.equal(await saved.locator('[data-bn="table-container"]').evaluate(el => el.scrollWidth <= el.clientWidth + 1), true);
      await capture('saved-comparison', page.locator('#saved'));
      const meta = row => row.locator('[data-ident-meta]').first().innerText();
      assert.equal(await meta(compared.nth(0)), await meta(compared.nth(1)));
      const checkRemoval = async (index, allocation, shot) => {
        const { id } = originalRuns[index];
        const row = compared.nth(index);
        assert.equal(await row.locator('[data-ident-name]').first().innerText(), 'Scenario #' + id);
        const label = 'Delete scenario #' + id + ' saved ' + await meta(row);
        const remove = row.getByRole('button', { name: label, exact: true });
        assert.equal(await remove.count(), 1);
        assert.ok(await remove.evaluate(el => el.getBoundingClientRect().height >= 44));
        await row.locator('summary').focus();
        await page.keyboard.press('Tab');
        await checkFocusRing(remove);
        await page.keyboard.press('Enter');
        const dialog = page.getByRole('dialog', { name: 'Delete scenario #' + id + '?', exact: true });
        await dialog.waitFor();
        assert.ok((await dialog.innerText()).includes(allocation));
        const keep = dialog.getByRole('button', { name: 'Keep', exact: true });
        assert.ok(await keep.evaluate(el => el === document.activeElement));
        assert.equal(await dialog.getByRole('button').count(), 2);
        assert.ok(await dialog.getByRole('button').evaluateAll(buttons => buttons.every(el => {
          const rect = el.getBoundingClientRect();
          return rect.height >= 44 && rect.width >= 44 && rect.left >= 0 && rect.right <= innerWidth;
        })));
        assert.ok(await dialog.evaluate(el => {
          const r = el.getBoundingClientRect();
          const [a,b] = [...el.querySelectorAll('button')].map(node => node.getBoundingClientRect());
          return el.scrollWidth <= el.clientWidth + 1 && r.bottom <= innerHeight && r.top >= 0 &&
            r.left >= 8 && r.right <= innerWidth - 8 && (b.left - a.right >= 8 || b.top - a.bottom >= 8);
        }));
        if (shot) await capture(shot);
        await page.keyboard.press(index === 0 ? 'Escape' : 'Enter');
        await dialog.waitFor({ state: 'detached' });
        assert.ok(await remove.evaluate(el => el === document.activeElement));
        await checkFocusRing(remove);
        assert.equal(await compared.count(), 3);
      };
      await checkRemoval(0, '1 balance', 'keep-one');
      await checkRemoval(1, '2 balances', 'keep-split');
      if (width === 390) {
        await page.setViewportSize({ width: 320, height: 568 });
        await capture('compare-narrow', page.locator('#saved'));
        await checkRemoval(1, '2 balances', 'keep-narrow');
        await page.setViewportSize({ width, height: 844 });
      }
      const disclosure = compared.nth(1).locator('summary');
      if (width === 390) await disclosure.tap();
      else await disclosure.press('Space');
      assert.equal(await compared.nth(1).locator('ol').isVisible(), false);
      assert.equal(await compared.nth(0).locator('ol').isVisible(), true);
      assert.deepEqual(viewed, []);
      assert.equal(saves, 2);
      // A legacy reserve cannot silently change how much reaches the next
      // balance. Withhold the preview and preserve the owner's saved splits.
      const floorUpdate = raw.prepare('UPDATE users SET liquidity_floor_monthly=? WHERE id=?');
      floorUpdate.run(105.001, liability.userId);
      expectReserveError = true;
      const [unavailable] = await Promise.all([receive('scenario', 'POST'), extra.fill('5260.26')]);
      assert.equal(unavailable.status(), 409);
      assert.equal((await unavailable.json()).error.field, 'liquidityFloorMonthly');
      await noCurrentPreview(/Preview unavailable.*liquidity floor.*Settings.*two decimal places/);
      await capture('reserve-unknown', page.locator('#scenario'));
      assert.deepEqual((await (await fetch('/api/scenarios')).json()).scenarios.map(s => s.result),
        [oneRun, splitRun, historical]);
      floorUpdate.run(105, liability.userId);
      expectReserveError = false;
      const [recovered] = await Promise.all([receive('scenario', 'POST'), extra.fill('5260.27')]);
      assert.equal(recovered.status(), 200);
      await page.locator('#waterfall').waitFor();
      assert.doesNotMatch(await page.locator('#scenario-status').innerText(), /liquidity floor/);
      // A historical sub-cent minimum makes the available surplus uncertain.
      // The preview must explain why both targets are withheld and leave
      // previous snapshots and other households alone.
      raw.prepare('UPDATE liabilities SET min_payment_monthly=? WHERE id=? AND user_id=?')
        .run(0.001, next, liability.userId);
      const [, withheld] = await dashboard(() => page.reload());
      assert.equal(withheld.waterfall.debtAvalanche.withheld, 'minimums');
      assert.deepEqual(withheld.waterfall.debtAvalanche.allocations, []);
      await message.filter({ hasText: /on hold.*monthly minimum.*Settings.*unverified/i }).waitFor();
      assert.doesNotMatch(await message.innerText(), /No eligible target|remains unallocated/);
      assert.doesNotMatch(await list.innerText(), /avalanche target|preview #/i);
      const unverified = page.locator('#waterfall-rows');
      assert.match(await unverified.innerText(), /Fixed obligations.*Unverified.*Unallocated.*Unverified/is);
      assert.doesNotMatch(await unverified.innerText(), /\$4,339\.75|\$915\.25/);
      assert.equal(await unverified.locator('[data-bar]').count(), 0);
      await capture('withheld-minimum', page.locator('#scenario'));
      const [noIncome] = await Promise.all([receive('scenario', 'POST'), net.fill('0')]);
      assert.equal((await noIncome.json()).waterfall.debtAvalanche.withheld, 'minimums');
      await unverified.getByText('Shortfall', { exact: true }).waitFor();
      assert.match(await unverified.innerText(), /Shortfall.*Unverified/is);
      assert.equal(saves, 2);
      const snapshots = (await (await fetch('/api/scenarios')).json()).scenarios;
      assert.deepEqual(snapshots.map(s => s.result), [oneRun, splitRun, historical]);

      // Separate historical example. A corrected minimum cannot make a
      // previous uncertain comparison usable. A malformed principal cannot
      // take the first allocation away from the next eligible debt.
      raw.prepare('INSERT INTO scenarios(user_id,label,inputs_json,computed_json) VALUES (?,?,?,?)')
        .run(liability.userId, 'Unavailable minimum', JSON.stringify(withheld.inputs), JSON.stringify(withheld));
      raw.prepare('UPDATE liabilities SET min_payment_monthly=0 WHERE id=? AND user_id=?')
        .run(next, liability.userId);
      raw.prepare('UPDATE liabilities SET principal=9600.001,min_payment_monthly=80 WHERE id=? AND user_id=?')
        .run(liability.id, liability.userId);
      const [, corrected] = await dashboard(() => page.reload());
      assert.equal(corrected.waterfall.fixedObligations, 995.25);
      assert.deepEqual(corrected.waterfall.debtAvalanche.allocations, [{ liabilityId: next, amount: 10.01 }]);
      await list.getByText('Check principal', { exact: true }).waitFor();
      assert.equal(await page.locator('#stat-debt').innerText(), 'Unverified');
      const held = compared.filter({ hasText: /On hold.*check minimums/ });
      await held.waitFor();
      assert.match(await held.innerText(), /Unverified/);
      assert.doesNotMatch(await held.innerText(), /4,339\.75/);
      await capture('withheld-history', page.locator('#saved'));

      // Identical inputs and zero extra payments can hide very different months.
      // Seed the actual preview results, then restore the floor before reading history.
      const inputs = { greenputMonthlyNet: 0, oneTimeIncome: 1100.25 };
      const insert = raw.prepare('INSERT INTO scenarios(user_id,label,inputs_json,computed_json) VALUES (?,?,?,?)');
      for (const [floor, gap] of [[105, 0], [185.01, 80.01], [105.01, 0.01]]) {
        floorUpdate.run(floor, liability.userId);
        const result = await run('app.pendingbusiness.com/api/scenario', {
          method: 'POST', headers: { cookie: owner, origin, 'content-type': 'application/json' },
          body: JSON.stringify({ ...inputs, persist: false }),
        });
        assert.equal(result.status, 200);
        const snapshot = await result.json();
        assert.equal(snapshot.waterfall.shortfall, gap);
        assert.equal(snapshot.waterfall.discretionary, 0);
        assert.equal(snapshot.waterfall.debtAvalanche.amount, 0);
        insert.run(liability.userId, 'Monthly comparison', JSON.stringify(inputs), JSON.stringify(snapshot));
      }
      floorUpdate.run(105, liability.userId);
      await dashboard(() => page.reload());
      await saved.getByText('Earlier single-target model', { exact: true }).waitFor();
      assert.equal(await compared.count(), 7);
      assert.match(await compared.nth(0).innerText(), /Monthly shortfall · \$0\.01/);
      assert.match(await compared.nth(1).innerText(), /Monthly shortfall · \$80\.01/);
      assert.match(await compared.nth(2).innerText(), /Monthly break-even/);
      assert.doesNotMatch(await held.innerText(), /shortfall|break-even/i);
      assert.doesNotMatch(await compared.last().innerText(), /shortfall|break-even/i);
      assert.ok(await saved.locator('[data-bn="table-container"]').evaluate(el => el.scrollWidth <= el.clientWidth + 1));
      await capture('saved-shortfalls', page.locator('#saved'));
      const remove = compared.first().getByRole('button', { name: /^Delete scenario #/ });
      const actions = viewed.length;
      // Open from the keyboard at every size, then use touch to keep the
      // saved row on phones. Neither action should issue a request.
      await remove.press('Enter');
      const prompt = page.getByRole('dialog', { name: /^Delete scenario #/ });
      assert.match(await prompt.innerText(), /Monthly shortfall · \$0\.01/);
      const keep = prompt.getByRole('button', { name: 'Keep', exact: true });
      assert.ok(await keep.evaluate(el => el === document.activeElement));
      await capture('keep-shortfall');
      await activate(keep);
      await prompt.waitFor({ state: 'detached' });
      assert.ok(await remove.evaluate(el => el === document.activeElement));
      assert.equal(viewed.length, actions);
      assert.equal(await compared.count(), 7);
      await settings(() => activate(link('Settings')));
      await checkDebtIds('Updated sample');
      assert.match(await list.innerText(), /Updated sample.*Unverified/is);
      // Same label, amount and APR. The row reference must match the edit
      // form, confirmation and keyboard return even after changing a field.
      const other = addDebt.run(liability.userId, 'Second sample', 'cc', 10.01, 0.06).lastInsertRowid;
      const [, , original] = await settings(() => page.reload());
      assert.deepEqual(original.liabilities.slice(-2).map(row => [row.id, row.priority]), [[next, 1], [other, 100]]);
      const checkDuplicate = async (id, priority, dismiss) => {
        const name = 'Debt #' + id + ' · Second sample';
        const edit = button('Edit ' + name);
        const remove = button('Delete ' + name);
        await edit.waitFor();
        const row = list.locator('tbody tr').filter({ has: edit });
        assert.equal(await row.locator('[data-ident-meta]').innerText(), 'Debt #' + id + ' · Credit card');
        const pair = row.getByRole('group', { name, exact: true });
        const boxes = await pair.getByRole('button').evaluateAll(buttons => buttons.map(button => {
          const { x, y, width, height, right } = button.getBoundingClientRect();
          return { x, y, width, height, right };
        }));
        assert.equal(boxes.length, 2);
        for (const b of boxes) {
          assert.ok(b.width >= 44 && b.height >= 44 && b.x >= 0 && b.right <= page.viewportSize().width,
            'Ledger action target ' + JSON.stringify(b));
        }
        const [first, second] = boxes;
        assert.ok(first.y === second.y ? second.x > first.right :
          second.y > first.y + first.height && second.x === first.x, 'Keep wrapped actions in one column');
        if (id === other) {
          // The preceding row's confirmation restored focus to its Delete
          // button. One Tab must reach this row without a scripted focus.
          await page.keyboard.press('Tab');
          await checkFocusRing(edit);
          await page.keyboard.press('Enter');
        } else await edit.press('Enter');
        assert.equal(await page.locator('#liabilities-status').innerText(), 'Editing ' + name + '.');
        assert.ok(await label('Liability · Debt #' + id).evaluate(el => el === document.activeElement));
        assert.equal(await label('Priority').inputValue(), String(priority));
        await label('Priority').fill('17');
        await page.keyboard.press('Tab');
        assert.ok(await button('Save liability #' + id).evaluate(el => el === document.activeElement));
        await page.keyboard.press('Tab');
        await checkFocusRing(button('Cancel edit'));
        for (const control of [button('Save liability #' + id), button('Cancel edit')]) {
          const target = await control.boundingBox();
          assert.ok(target && target.width >= 44 && target.height >= 44 && target.x >= 0 &&
            target.x + target.width <= page.viewportSize().width, 'Ledger form target ' + JSON.stringify(target));
        }
        if (id === other) await capture('duplicate-edit', page.getByRole('region', { name: /^Liabilities/ }));
        await page.keyboard.press('Enter');
        await checkFocusRing(edit);
        assert.equal(await label('Liability').inputValue(), '');
        assert.equal(await button('Save liability').count(), 1);
        assert.equal(await button('Cancel edit').count(), 0);
        await page.keyboard.press('Tab');
        await checkFocusRing(remove);
        await page.keyboard.press('Enter');
        const dialog = page.getByRole('dialog', { name: 'Delete Debt #' + id + '?', exact: true });
        await dialog.waitFor();
        assert.ok((await dialog.innerText()).includes('Second sample'));
        await checkFocusRing(dialog.getByRole('button', { name: 'Keep', exact: true }));
        if (id === other) await capture('duplicate-keep');
        await page.keyboard.press(dismiss);
        await dialog.waitFor({ state: 'detached' });
        await checkFocusRing(remove);
      };
      await checkDuplicate(next, 1, 'Escape');
      if (width === 390) await page.setViewportSize({ width: 320, height: 568 });
      await checkDuplicate(other, 100, 'Enter');
      if (width === 390) await page.setViewportSize({ width, height: 844 });
      assert.deepEqual((await (await fetch('/api/liabilities')).json()).liabilities, original.liabilities);
      assert.equal(saves, 2);
      assert.deepEqual(peerValues(), before);
      assert.deepEqual(writes, ['PATCH /api/household', 'POST /api/income-sources', 'PATCH /api/income-sources/id',
        'POST /api/liabilities', 'PATCH /api/liabilities/id']);
      assert.deepEqual(errors, []);
      assert.equal(network.mock.callCount(), 0);
    });
  }
});


if(process.env.TENANT_JOURNEY==='pendingbusiness')test('native treasury dashboard and account use the selected Worker and compiled local product',async t=>{
  assert.equal(process.env.TENANT_JOURNEY,'pendingbusiness');
  const browser=await launch();t.after(()=>browser.close());
  const network=t.mock.method(globalThis,'fetch',()=>assert.fail('Unexpected outside request'));
  const pages=new Set(['/app','/account','/account.js','/api/auth/credentials',...readable]);
  for(const {width,colorScheme} of layouts) await t.test(width+'-'+colorScheme,async t=>{
    const {owner,worker,env,peerValues,raw}=await settingsFixture(t);
    const before=peerValues(),changes=raw.prepare('SELECT total_changes() AS count').get().count;
    const page=await browser.newPage({viewport:{width,height:900},colorScheme,offline:true,bypassCSP:false,serviceWorkers:'block',hasTouch:width===390,reducedMotion:'reduce'});
    t.after(()=>page.close());await page.context().addCookies([{url:origin,name:'dl_owner_session',value:owner.split('=')[1],httpOnly:true,secure:true}]);
    const blocked=[],errors=[];let previews=0;page.on('pageerror',e=>errors.push(e.name));
    await page.route('**/*',async route=>{
      const req=route.request(),url=new URL(req.url());
      const preview=req.method()==='POST'&&url.pathname==='/api/scenario'&&req.postDataJSON().persist===false;
      const allowed=req.method()==='GET'&&pages.has(url.pathname);
      if(url.origin!==origin||url.search||!(allowed||preview)){blocked.push(req.resourceType());return route.abort();}
      const response=await worker.fetch(new Request(url,{method:req.method(),body:req.postDataBuffer(),headers:await req.allHeaders()}),env);
      if(preview){assert.equal(response.status,200);previews++;}
      if(url.pathname.startsWith('/api/plaid/'))assert.equal(response.status,403,'Provider routes remain blocked');
      return route.fulfill({status:response.status,headers:Object.fromEntries(response.headers),body:Buffer.from(await response.arrayBuffer())});
    });
    const capture=observeJourney(t,page,worker);
    const [initial,situation,document]=await Promise.all([
      page.waitForResponse(r=>r.url()===origin+'/api/scenario'&&r.request().method()==='POST'),
      page.waitForResponse(r=>r.url()===origin+'/api/situation'),page.goto(origin+'/app')]);
    assert.equal(document.status(),200);assert.equal(initial.status(),200);assert.equal(situation.status(),200);
    assert.equal((await situation.json()).projectedMagi,0);
    const [preview]=await Promise.all([page.waitForResponse(r=>r.url()===origin+'/api/scenario'&&r.request().method()==='POST'&&r.request().postDataJSON().oneTimeIncome===1000),page.locator('#onetime-input').fill('1000')]);
    assert.equal(preview.status(),200);assert.ok(previews>=2);
    assert.equal(preview.request().postDataJSON().persist,false);
    await page.evaluate(()=>document.fonts.ready);
    assert.equal(await page.getByRole('heading',{name:'Dashboard',exact:true}).count(),1);
    assert.doesNotMatch(await page.locator('main').innerText(),/Separate wages|Separate balance/);
    await capture();
    await page.keyboard.press('Enter');await page.waitForURL(origin+'/account');
    await page.getByText(/Signed in as fixture/).waitFor();
    assert.equal(await page.getByRole('heading',{name:'Account',exact:true}).count(),1);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
    assert.deepEqual(peerValues(),before);
    assert.equal(raw.prepare('SELECT total_changes() AS count').get().count,changes,'Preview and account must be read-only');
    assert.deepEqual(blocked,[]);assert.deepEqual(errors,[]);
  });
  assert.equal(network.mock.callCount(),0);
});
