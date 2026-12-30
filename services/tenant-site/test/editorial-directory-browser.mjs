import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { CMP_COOKIE_NAME, encodeConsentCookieValue } from '@duganlabs/greenput/cmp';
import { launchBrowser } from '../../../tools/audit/visual-qa.mjs';
import { editorialFixture, story } from './_editorial-collections.mjs';
import { observeJourney, trackDocument } from './_journeys.mjs';
import { fingerprint } from './_compiled-worker.mjs';
import { fileURLToPath } from 'node:url';

const { chromium } = createRequire(new URL('../../../tools/audit/package.json', import.meta.url))('playwright');

test('directory search and category use only published page text, with no stored or transmitted query', async t => {
  t.mock.method(globalThis, 'fetch', () => assert.fail('Unexpected external fetch'));
  const journeySelected = process.env.TENANT_JOURNEY === 'visitnorthwood';
  if (journeySelected) {
    assert.equal(process.env.TENANT_WORKER_SHA256, fingerprint().sha256, 'selected Worker changed');
    assert.equal(process.env.TEST_COLLECTION_WORKER, fileURLToPath(new URL('../../../dist/apps/tenant-site-worker/index.js', import.meta.url)), 'compiled directory fixture required');
  }
  const x = await editorialFixture(t);
  const tracked = trackDocument(x.worker, process.env.TENANT_WORKER_SHA256, journeySelected ? 'visitnorthwood' : undefined);
  const entries = [
    { ...story, title: "O'Brien’s Café", summary: 'Chef’s specials and oven‑baked goods.', category: 'Food & drink' },
    { ...story, slug:'cycle', title:'Avenue Cycles', summary:'Bicycle tune-ups and parts.', category:'Café supplies', place:'North shore' },
    { ...story, slug:'dock', title:'Riverside Repair', category:'Cafe\u0301   supplies', place:'West bank', summary:'Small appliance repair.' },
  ];
  for (const entry of entries) assert.equal((await x.article(entry)).status, 303);
  await x.publish(); await x.launch();
  const writes = () => x.db.prepare('SELECT total_changes() AS count').get().count;
  const baseline = writes();
  const browser = await launchBrowser(chromium);
  t.after(() => browser.close());
  const directory = x.origin + '/directory';
  const intercept = async (context, navigations, blocked) => {
    await context.route('**/*', async route => {
      const request = route.request(), url = new URL(request.url());
      if (url.origin !== x.origin || request.method() !== 'GET' ||
        !/^\/(?:directory|articles\/(?:workshop|cycle|dock)|favicon(?:-light|-dark)?\.(?:svg|ico|png)|_bn\/fonts\/[a-z-]+\.woff2)$/.test(url.pathname)
        || url.search) {
        blocked.push(request.url());
        return route.abort();
      }
      if (request.isNavigationRequest()) navigations.push(url.href);
      const response = await tracked.fetch(new Request(url, { headers: await request.allHeaders() }), x.env);
      return route.fulfill({ status: response.status, headers: Object.fromEntries(response.headers),
        body: Buffer.from(await response.arrayBuffer()) });
    });
  };

  for (const width of journeySelected ? [390,768,1440] : [320,390,768,1440]) for (const scheme of ['light','dark']) {
    await t.test(width + '-' + scheme, async t => {
      const context = await browser.newContext({ offline:true, serviceWorkers:'block', bypassCSP:false,
        colorScheme:scheme, hasTouch:width < 768, viewport:{ width,height:width < 768 ? 720 : 960 } });
      t.after(() => context.close());
      await context.addCookies([{ url:x.origin, name:CMP_COOKIE_NAME, value:encodeConsentCookieValue({}), secure:true }]);
      const navigations=[], blocked=[], errors=[];
      await intercept(context,navigations,blocked);
      const page = await context.newPage();
      const checkpoint = observeJourney(t,page,tracked);
      page.on('pageerror', e => errors.push(e.message));
      page.on('console', entry => { if (/content.security.policy/i.test(entry.text())) errors.push(entry.text()); });
      page.setDefaultTimeout(5000);
      await page.goto(directory);
      const query = page.getByRole('searchbox', { name:'Find a business' });
      const category = page.locator('[data-bn="filterable-list"] select');
      const trigger = page.getByRole('combobox', { name:'Category' });
      const chooseSupplies = async () => {
        const option = page.getByRole('option', { name:'Café supplies', exact:true });
        if (width < 768) { await trigger.tap(); await option.tap(); }
        else { await trigger.click(); await option.click(); }
      };
      const reset = page.getByRole('button', { name:'Clear filters' });
      const list = page.getByRole('list', { name:'Businesses' });
      const shown = () => list.locator('li:visible').count();
      assert.equal(await shown(),3);
      assert.equal(await category.locator('option').count(),3);
      const saved = await page.evaluate(() => ({
        local:Object.entries(localStorage), session:Object.entries(sessionStorage), history:history.state,
      }));
      for (const term of ["O'Brien's Cafe", 'O’Brien’s Café', 'oven-baked', 'oven‑baked']) {
        await query.fill(term);
        assert.equal(await shown(),1,term);
        assert.match(await list.locator('li:visible').textContent(), /Café/);
      }
      await query.fill('West bank');
      await chooseSupplies();
      assert.equal(await shown(),1);
      assert.match(await list.locator('li:visible').textContent(), /Riverside Repair/);
      await query.fill('no matching business');
      assert.equal(await shown(),0);
      assert.ok(await page.getByText('Try a different name or area, or clear the filters to see all listings.').isVisible());
      if (width < 768) await reset.tap(); else await reset.click();
      assert.equal(await shown(),3);
      assert.equal(await query.inputValue(),'');
      assert.equal(await category.inputValue(),'');
      assert.ok(await query.evaluate(el => el === document.activeElement));
      await query.fill('North shore');
      await chooseSupplies();
      assert.equal(await shown(),1);
      assert.match(await list.locator('li:visible').textContent(), /Avenue Cycles/);
      if (journeySelected) await checkpoint();
      // Theme changes do not change the applied local filters.
      await page.emulateMedia({ colorScheme:scheme === 'light' ? 'dark' : 'light' });
      assert.equal(await shown(),1);
      await query.focus();
      await page.keyboard.press('Tab');
      assert.ok(await trigger.evaluate(el => el === document.activeElement));
      assert.deepEqual(await page.evaluate(() => ({
        local:Object.entries(localStorage), session:Object.entries(sessionStorage), history:history.state,
      })), saved);
      assert.deepEqual(await page.evaluate(() => {
        const bad=[];
        if(document.documentElement.scrollWidth > innerWidth) bad.push('overflow');
        const el=document.activeElement, rect=el.getBoundingClientRect();
        if(rect.top < 0 || rect.bottom > innerHeight) bad.push('focus outside viewport');
        return bad;
      }), []);
      await list.getByRole('link',{ name:/Avenue Cycles/ }).focus();
      await Promise.all([page.waitForURL(x.origin + '/articles/cycle'), page.keyboard.press('Enter')]);
      assert.equal(page.url(),x.origin + '/articles/cycle');
      const sourceLink = page.getByRole('link',{name:'View source'});
      await sourceLink.focus();
      assert.ok(await sourceLink.evaluate(el => el === document.activeElement));
      assert.equal(await sourceLink.getAttribute('href'), 'https://example.org/workshop');
      await page.goBack();
      assert.equal(page.url(),directory);
      const returnedQuery=await query.inputValue(), returnedCategory=await category.inputValue();
      // A retained page restores both; a fresh document clears both.
      assert.ok((returnedQuery==='North shore' && returnedCategory==='Café supplies') ||
        (!returnedQuery && !returnedCategory), JSON.stringify([returnedQuery,returnedCategory]));
      assert.deepEqual(navigations.slice(0,2),[directory,x.origin + '/articles/cycle']);
      assert.ok(navigations.length === 2 || navigations.length === 3 && navigations[2] === directory);
      // A category-only decision is deliberately distinct from combined text.
      await query.fill('');
      await chooseSupplies();
      assert.equal(await shown(),2);
      const branch = list.getByRole('link',{name:/Riverside Repair/});
      if (width < 768) await Promise.all([page.waitForURL(x.origin + '/articles/dock'), branch.tap()]);
      else await Promise.all([page.waitForURL(x.origin + '/articles/dock'), branch.click()]);
      await page.goBack();
      assert.equal(page.url(),directory);
      assert.equal(await query.inputValue(),'');
      assert.ok(['','Café supplies'].includes(await category.inputValue()));
      assert.deepEqual(blocked,[]);
      assert.deepEqual(errors,[]);
      assert.equal(writes(),baseline);
    });
  }

  const context=await browser.newContext({ javaScriptEnabled:false, offline:true, serviceWorkers:'block', viewport:{width:320,height:720} });
  // Close this parent-scoped browser before the fixture database teardown.
  try {
  const nav=[],blocked=[];
  await intercept(context,nav,blocked);
  const page=await context.newPage();
  await page.goto(directory);
  assert.equal(await page.getByRole('list',{name:'Businesses'}).locator('li:visible').count(),3);
  assert.equal(await page.getByRole('searchbox').count(),0);
  assert.deepEqual(blocked,[]);
  assert.equal(writes(),baseline);
  } finally { await context.close(); }
});
