// Local synthetic data only. Fulfil all browser requests through the real Worker.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { checkFocusRing } from './_journeys.mjs';
import { fixture } from './_studio-fixture.mjs';
import { studioSource } from './_studio.mjs';
import { exampleCosts } from './_studio-costs.mjs';
import { launchBrowser } from '../../../tools/audit/visual-qa.mjs';
const { chromium } = createRequire(new URL('../../../tools/audit/package.json', import.meta.url))('playwright');

test('studio drill-down opens a scoped cost center on desktop and phone', async t => {
  const site = await fixture();
  t.after(() => site.db.close());
  const stale = exampleCosts();
  const recent = exampleCosts(new Date(Date.now() - 86400000).toISOString().slice(0, 10));
  const other = await site.signed('other@example.com');
  // Reassign only the synthetic public apex. The authenticating hosts stay
  // intact, and the normal publication query decides which links to omit.
  const mapApex = site.db.prepare(`UPDATE tenant_hostnames SET tenant_id=(SELECT id FROM tenants WHERE slug=?)
    WHERE hostname='t4bs.com'`);
  const { DB } = site.env;
  let catalog;
  site.env.DB = { ...DB, prepare(sql) {
    if (catalog && sql.includes('t.marketing_version, a.version AS active')) {
      return { bind: () => ({ all: async () => catalog }) };
    }
    return DB.prepare(sql);
  } };
  const browser = process.env.CHROMIUM_PATH ? await chromium.launch({ executablePath: process.env.CHROMIUM_PATH })
    : await launchBrowser(chromium);
  t.after(() => browser.close());
  const out = 'dist/audit/studio/cost-catalog';
  mkdirSync(out, { recursive: true });
  const origin = 'https://admin.duganlabs.com', project = 'https://admin.greenput.com';
  for (const width of [320, 390, 1440]) for (const colorScheme of ['dark', 'light']) {
    const { source } = studioSource();
    site.env.STUDIO_USAGE = { get: source.get, getWithMetadata: (key, type) =>
      key.startsWith('cost-centers/') ? stale.source.getWithMetadata(key, type) : source.getWithMetadata(key, type) };
    const page = await browser.newPage({ viewport: { width, height: 900 }, colorScheme,
      hasTouch: width < 768, serviceWorkers: 'block', offline: true, reducedMotion: 'reduce' });
    page.setDefaultTimeout(4500);
    const signIn = cookie => page.context().addCookies([origin, project].map(url => ({
      url, name: cookie.split('=')[0], value: cookie.split('=')[1], secure: true, httpOnly: true,
    })));
    await signIn(site.owner);
    const blocked = [];
    await page.route('**/*', async route => {
      const req = route.request();
      if (![origin, project].includes(new URL(req.url()).origin) || req.method() !== 'GET') {
        blocked.push(req.resourceType());
        return route.abort();
      }
      const res = await site.worker.fetch(new Request(req.url(), { headers: await req.allHeaders() }), site.env);
      if (req.isNavigationRequest() && res.status === 200) {
        if (!res.headers.has('content-security-policy') || !res.headers.get('cache-control')?.includes('no-store')) {
          blocked.push('Missing private response headers');
        }
      }
      return route.fulfill({ status: res.status, headers: Object.fromEntries(res.headers),
        body: Buffer.from(await res.arrayBuffer()) });
    });
    async function follow(href) {
      const link = page.locator('a[href="' + href + '"]').first();
      if (width < 768) await link.tap();
      else {
        if (href.startsWith(project)) {
          for (let i = 0; i < 12 && !await link.evaluate(el => el === document.activeElement); i++) {
            await page.keyboard.press('Tab');
          }
          assert.ok(await link.evaluate(el => el.matches(':focus-visible') && getComputedStyle(el).outlineStyle !== 'none'));
        } else await link.focus();
        await page.keyboard.press('Enter');
      }
      await page.waitForURL(new URL(href, origin).href);
    }
    async function capture(name, title) {
      assert.equal(await page.locator('h1').innerText(), title);
      assert.match(await page.locator('main').innerText(), /Through 2026-01-02 · Stale · USD/);
      await page.evaluate(() => document.fonts.ready);
      const plan = page.getByRole('list', { name: /plans and estimates/i }).locator('.grouped-detail');
      assert.ok(await plan.evaluate((el, date) => {
        const start = el.firstChild.textContent.indexOf(date);
        if (start < 0) return false;
        const range = document.createRange();
        range.setStart(el.firstChild, start);
        range.setEnd(el.firstChild, start + date.length);
        return range.getClientRects().length === 1;
      }, stale.ledger.asOf), 'Keep the plan date together');
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
      assert.equal(await page.locator('form,input:not([name="bn-appearance"])').count(), 0);
      assert.equal(await page.locator('footer input[name="bn-appearance"]').count(), 3);
      await page.screenshot({ path: out + '/' + name + '-' + width + '-' + colorScheme + '.png', fullPage: true });
    }
    const directory = page.getByRole('list', { name: 'Project costs' });
    const t4bs = directory.getByRole('listitem').filter({ hasText: 't4bs.com' });
    async function checkCatalog(links) {
      const text = await page.locator('main').innerText();
      assert.match(text, /\$103\.05/);
      assert.match(text, /2 of 11/);
      assert.equal(await directory.getByRole('listitem').count(), 11);
      assert.equal(await directory.getByRole('link').count(), links ?? 0);
      assert.equal(await directory.locator('a.grouped-link > svg[aria-hidden="true"] use[href="#bn-icon-right"]').count(), links ?? 0);
      if (links) {
        const chevron = directory.locator('a.grouped-link > svg').first();
        assert.ok(await chevron.evaluate(el => {
          const link = el.closest('a');
          const ltr = getComputedStyle(el).scale === 'none';
          link.dir = 'rtl';
          const rtl = getComputedStyle(el).scale === '-1 1' && getComputedStyle(el).transform === 'none';
          link.removeAttribute('dir');
          return ltr && rtl && getComputedStyle(link, '::after').content === 'none';
        }), 'The row has one directional SVG chevron');
      }
      await page.evaluate(() => document.fonts.ready);
      const names = directory.locator('b');
      assert.equal(await names.count(), 11);
      const splitDomains = await names.evaluateAll(labels => labels.filter(label => {
        const range = document.createRange();
        range.selectNodeContents(label);
        return range.getClientRects().length > 1;
      }).map(label => label.textContent));
      assert.deepEqual(splitDomains, [], 'Project names should fit without breaking a domain in the middle');
      const unmeasured = directory.getByRole('listitem').filter({ hasText: 'pendingbusiness.com' });
      assert.match(await unmeasured.innerText(), /No measured expenses/);
      assert.doesNotMatch(await unmeasured.innerText(), /\$0\.00/);
      if (links === null) {
        assert.match(text, /Site catalog unavailable/);
        assert.doesNotMatch(text, /project links verified/);
      } else {
        assert.ok(text.includes(links + ' of 11 project links verified.'));
        assert.doesNotMatch(text, /Site catalog unavailable/);
      }
      assert.match(await t4bs.innerText(), /\$87\.33/);
      if (links === 11) {
        assert.equal(await t4bs.getByRole('link').getAttribute('href'), 'https://admin.t4bs.com/costs');
        assert.doesNotMatch(text, /Link unavailable/);
      } else {
        assert.match(await t4bs.innerText(), /Link unavailable/);
        assert.equal(await t4bs.locator('a,button,[tabindex],[role=link]').count(), 0);
        assert.ok(await t4bs.evaluate(row => row.tabIndex < 0));
      }
    }
    const response = await page.goto(origin + '/operations');
    assert.equal(response.status(), 200);
    assert.equal(await page.locator('h1').innerText(), 'Studio operations');
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: out + '/operations-' + width + '-' + colorScheme + '.png' });
    const readings = site.env.STUDIO_USAGE;
    const staleText = await page.locator('main').innerText();
    assert.match(staleText, /2024-03-14 01:22 UTC/);
    assert.match(staleText, /0 of 5 within cadence · 4 stale · 1 undated · 0 unknown/);
    assert.match(staleText, /Monthly usage 1\.25 USD · Capture time unknown/);
    for (const [id, label] of [['deployments', 'Releases'], ['costs', 'Costs']]) {
      // Lose the evidence source, then restore it. Force a fresh response
      // rather than a same-document navigation from the previous fragment.
      site.env.STUDIO_USAGE = id === 'deployments' ? undefined : readings;
      await page.goto('about:blank');
      await page.goto(origin + '/operations');
      if (!site.env.STUDIO_USAGE) {
        const missing = await page.locator('main').innerText();
        assert.match(missing, /deployment history is unknown/);
        assert.match(missing, /PM ledger totals are unknown/);
        assert.match(missing, /No verified usage snapshot/);
        assert.doesNotMatch(missing, /2024-03-14|1 on Gemma|USD/);
      }
      const jump = page.getByRole('link', { name: label, exact: true });
      if (width < 768) await jump.tap();
      else {
        for (let i = 0; i < 8 && !await jump.evaluate(el => el === document.activeElement); i++) {
          await page.keyboard.press('Tab');
        }
        await checkFocusRing(jump);
        await page.keyboard.press('Enter');
      }
      await page.waitForURL(origin + '/operations#' + id);
      const landed = id => page.waitForFunction(id => {
        const target = document.getElementById(id);
        const bounds = target.getBoundingClientRect();
        return target === document.activeElement && bounds.top >= document.querySelector('header').getBoundingClientRect().bottom &&
          bounds.bottom <= innerHeight;
      }, id);
      await landed(id);
      const heading = page.locator('#' + id);
      if (width >= 768) await checkFocusRing(heading);
      assert.ok(await heading.evaluate(el => {
        const firstReview = document.querySelector('h2[id^="reviews-"]');
        return !firstReview || el.getBoundingClientRect().bottom <= firstReview.getBoundingClientRect().top;
      }), label + ' should precede the review lists');
      if (id === 'costs') assert.match(await page.locator('main').innerText(), /UTC · Stale/);
      await page.screenshot({ path: out + '/' + id + '-' + width + '-' + colorScheme + '.png' });
      const back = page.locator('section').filter({ has: page.locator('#' + id) }).locator('a[href="#decisions"]');
      if (width < 768) await back.tap();
      else {
        await page.keyboard.press('Tab');
        if (id === 'costs') {
          assert.equal(await page.evaluate(() => document.activeElement.getAttribute('href')), '/operations/costs');
          await page.keyboard.press('Tab');
        }
        await checkFocusRing(back);
        await page.keyboard.press('Enter');
      }
      await landed('decisions');
      const decisions = page.getByRole('heading', {name: 'P0 decisions', exact: true});
      assert.equal(await decisions.getAttribute('id'), 'decisions');
      if (width >= 768) await checkFocusRing(decisions);
    }
    await page.goto(origin + '/operations#costs');
    await follow('/operations/costs');
    await checkCatalog(11);
    await capture('portfolio', 'Portfolio costs');
    const choice = value => page.locator('footer label:has(input[value="' + value + '"])');
    const canvas = () => page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--glass-canvas'));
    const initial = await canvas();
    const alternative = colorScheme === 'light' ? 'dark' : 'light';
    if (width < 768) await choice(alternative).tap();
    else await choice(alternative).click();
    assert.notEqual(await canvas(), initial);
    await choice('system').click();
    assert.equal(await canvas(), initial);
    await page.evaluate(() => window.scrollTo(0, 0));
    mapApex.run('greenput');
    await page.reload();
    await checkCatalog(10);
    await capture('portfolio-partial', 'Portfolio costs');
    if (width < 768) {
      await t4bs.tap();
      assert.equal(page.url(), origin + '/operations/costs');
    }
    await follow(project + '/costs');
    await capture('greenput', 'Project costs');
    const text = await page.locator('body').innerText();
    assert.match(text, /\$6\.87/);
    assert.doesNotMatch(text, /\$87\.33|\$103\.05/);
    mapApex.run('t4bs');
    catalog = { success: true, results: [] };
    await page.goto(origin + '/operations/costs');
    await checkCatalog(0);
    catalog = { success: false, results: [] };
    await page.reload();
    await checkCatalog(null);
    await capture('portfolio-unavailable', 'Portfolio costs');
    catalog = undefined;
    site.env.STUDIO_USAGE = recent.source;
    await page.reload();
    await checkCatalog(11);
    assert.ok((await page.locator('main').innerText()).includes('Through ' + recent.ledger.asOf + ' · USD'));
    await follow(project + '/costs');
    const restored = await page.locator('main').innerText();
    assert.ok(restored.includes('Through ' + recent.ledger.asOf + ' · USD'));
    assert.doesNotMatch(restored, /Stale|\$87\.33|\$103\.05/);
    site.env.STUDIO_USAGE = { getWithMetadata: () => null };
    await page.reload();
    const unavailable = await page.locator('main').innerText();
    assert.match(unavailable, /Unknown. No verified cost snapshot/);
    assert.doesNotMatch(unavailable, /No measured expenses|\$6\.87|\$0\.00/);
    site.env.STUDIO_USAGE = recent.source;
    const before = recent.reads.length;
    await signIn(other);
    for (const path of [project + '/costs', origin + '/operations/costs']) {
      assert.ok([403, 404].includes((await page.goto(path)).status()));
      assert.doesNotMatch(await page.locator('body').innerText(), /\$6\.87|\$87\.33|\$103\.05/);
    }
    assert.equal(recent.reads.length, before);
    assert.deepEqual(blocked, []);
    await page.close();
  }
});
