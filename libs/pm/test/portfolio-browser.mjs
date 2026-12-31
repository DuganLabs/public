import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import { launchBrowser } from '../../../tools/audit/visual-qa.mjs';
import { getPrivateHandler } from '../../../services/tenant-site/src/private-hosts.js';
import { signOwnerSession, OWNER_SESSION_COOKIE } from '../../basenative/src/auth/webauthn.js';

const { chromium } = createRequire(new URL('../../../tools/audit/package.json', import.meta.url))('playwright');

test('all private tiles expand to exactly the unresolved cards on the same source', async t => {
  const browser = process.env.CHROMIUM_PATH
    ? await chromium.launch({ executablePath: process.env.CHROMIUM_PATH }) : await launchBrowser(chromium);
  t.after(() => browser.close());
  const env = { OWNER_EMAILS:'owner@example.org', OWNER_AUTH_SECRET:'local-pm-board-browser-test-only' };
  const cookie = OWNER_SESSION_COOKIE + '=' + await signOwnerSession(env.OWNER_EMAILS, env.OWNER_AUTH_SECRET);
  const host = 'https://private.duganlabs.com/pm';
  const worker = getPrivateHandler('duganlabs');
  const get = path => worker.fetch(new Request(host+path,{headers:{cookie}}),env,{waitUntil(){}});
  const res = await get('');
  assert.equal(res.status,200);
  const body = await res.text();
  const model = await (await get('.json')).json();
  assert.equal(model.totals.failed,0);
  assert.equal(model.apps.length,11);
  for (const [width,colorScheme] of [[320,'light'],[390,'dark'],[1440,'light'],[1440,'dark']]) {
    const page = await browser.newPage({offline:true,viewport:{width,height:860},colorScheme,reducedMotion:'reduce'});
    page.setDefaultTimeout(4000);
    await page.route('**/*', route => route.request().url() === host
      ? route.fulfill({headers:Object.fromEntries(res.headers),body}) : route.abort());
    await page.goto(host);
    assert.equal(await page.locator('.stats .stat').evaluateAll(nodes =>
      new Set(nodes.map(node=>node.offsetTop)).size),width < 512 ? 3 : 1);
    const tiles = page.locator('li.tile');
    assert.equal(await tiles.count(),model.apps.length);
    if (process.env.PM_SCREENSHOTS) {
      mkdirSync('dist/audit/portfolio',{recursive:true});
      await page.screenshot({path:'dist/audit/portfolio/'+width+'-'+colorScheme+'.png'});
    }
    for (const row of model.apps) {
      const tile=page.locator('li.tile[data-app="'+row.app+'"]');
      const briefs=tile.locator('summary').filter({hasText:'Open briefs'});
      if (row.openBriefs) {
        await briefs.press('Enter');
        assert.equal(await tile.locator('details[open] li.item').count(),row.openBriefs);
        await briefs.press('Space');
      } else assert.equal(await briefs.count(),0);
      const summary=tile.locator('summary').filter({hasText:'Open work'});
      if (!row.open) {
        assert.equal(await summary.count(),0);
        continue;
      }
      assert.ok((await summary.innerText()).includes('Open work ('+row.open+')'));
      await summary.focus();
      await page.keyboard.press('Enter');
      const items=tile.locator('details[open] li.item');
      assert.deepEqual(await items.locator('.id').allTextContents(),row.work.map(c=>c.id));
      assert.equal(await items.count(),row.open);
      assert.equal(await tile.locator('[data-status=done],[data-status=dropped]').count(),0);
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
      await page.keyboard.press('Space');
      assert.equal(await items.count(),0);
    }
    await page.close();
  }
});
