// Manual offline comparison. Only this test harness loads both packages.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { gzipSync } from 'node:zlib';
import { assembleStyles, loadRegistry, renderComponent } from '../../../apps/basenative-framework/workspace/packages/components/src/loader.js';
import { render } from '../../../apps/basenative-framework/workspace/packages/server/src/render.js';
import { d1 } from '../../leads/test/_d1.mjs';
import { buildSeedSql } from '../../../tools/greenput/seed-all-domains.mjs';
import { signOwnerSession, OWNER_SESSION_COOKIE } from '@duganlabs/basenative';
import { createTenantSiteWorker } from '../src/index.js';
import { launchBrowser } from '../../../tools/audit/visual-qa.mjs';

const { chromium } = createRequire(new URL('../../../tools/audit/package.json', import.meta.url))('playwright');
const demo = 'https://framework.example.com/';
const editor = 'https://private.hipowerinc.com/publish';

function frameworkShell() {
  const registry = loadRegistry();
  const used = new Set();
  const component = (name, props) => {
    used.add(name);
    return renderComponent(registry, render, name, props).html;
  };
  const items = [{ label: 'Review', href: '/', current: true }, { label: 'Guide', href: '/guide' }];
  const skip = component('button', { label: 'Skip to content', href: '#content' });
  const shell = component('app-shell', {
    mainId: 'content', headerHtml: '<header>' + skip + '</header>',
    sidebarHtml: component('sidebar', { label: 'Sidebar', headerHtml: skip, sections: [{ items }] }),
    appBarHtml: component('app-bar', { items }),
    contentHtml: component('hero', { title: 'Review' }) +
      component('accordion', { summary: 'Instructions', bodyHtml: '<p>Review changes.</p>' }),
  });
  // assembleStyles includes tokens and the selected components. The documented
  // package layer order and reset establish border-box sizing on the wide rail.
  const sheet = name => readFileSync(new URL('../../../apps/basenative-framework/workspace/packages/components/src/' +
    name + '.css', import.meta.url), 'utf8');
  const css = sheet('layers') + sheet('reset') + assembleStyles(registry, [...used]);
  return `<!doctype html><html lang="en"><meta charset="utf-8"><title>Framework</title>
    <style>${css}</style><body>${shell}</body></html>`;
}

test('the framework and server workspace support focus transfer without client code', async t => {
  const browser = process.env.CHROMIUM_PATH ? await chromium.launch({ executablePath: process.env.CHROMIUM_PATH }) : await launchBrowser(chromium);
  t.after(() => browser.close());
  const {db, DB} = d1();
  db.exec(buildSeedSql());
  t.after(() => db.close());
  const env={DB,OWNER_AUTH_SECRET:crypto.randomUUID(),OWNER_EMAILS:'owner@example.test',TENANT_PUBLICATION_SITE:'hipowerinc'};
  const cookie=OWNER_SESSION_COOKIE+'='+await signOwnerSession(env.OWNER_EMAILS,env.OWNER_AUTH_SECRET);
  const worker=createTenantSiteWorker();
  const shell = frameworkShell();
  const response = await worker.fetch(new Request(editor,{headers:{cookie}}),env);
  assert.equal(response.status, 200);
  const workspace = await response.text();
  for (const [name, body] of Object.entries({ shell, workspace })) {
    const bytes = gzipSync(body).length;
    t.diagnostic(name + ' gzip bytes ' + bytes);
    assert.ok(bytes < 20 * 1024, name + ' response budget');
  }
  for (const width of [320, 390, 768, 1440]) for (const colorScheme of ['light', 'dark']) {
    await t.test(width + '-' + colorScheme, async t => {
      const page = await browser.newPage({
        viewport: { width, height: 900 }, colorScheme, offline: true, javaScriptEnabled: false,
        serviceWorkers: 'block', reducedMotion: 'reduce',
      });
      t.after(() => page.close());
      page.setDefaultTimeout(2500);
      const blocked = [];
      await page.route('**/*', async route => {
        const req = route.request();
        const url=new URL(req.url());
        if(req.method()==='GET'&&url.origin===new URL(editor).origin&&
          (url.pathname.startsWith('/_bn/fonts/')||url.pathname.startsWith('/favicon'))){
          const asset=await worker.fetch(new Request(url.href,{headers:{cookie}}),env);
          return route.fulfill({status:asset.status,headers:Object.fromEntries(asset.headers),body:Buffer.from(await asset.arrayBuffer())});
        }
        if (req.method() !== 'GET' || ![demo, editor].includes(req.url())) {
          blocked.push(req.resourceType());
          return route.abort();
        }
        return req.url() === demo ? route.fulfill({ contentType: 'text/html', body: shell })
          : route.fulfill({ headers: Object.fromEntries(response.headers), body: workspace });
      });
      const skip = async url => {
        await page.goto(url);
        assert.equal(await page.locator('iframe').count(), 0);
        if(url===demo)assert.equal(await page.locator('script').count(),0);
        else assert.match(response.headers.get('content-security-policy'),/script-src 'nonce-/);
        assert.equal(await page.locator('h1').count(), 1);
        assert.equal(await page.getByRole('main').count(), 1);
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
        await page.keyboard.press('Tab');
        await page.locator('a:focus[href^="#"]').waitFor();
        await page.keyboard.press('Enter');
        await page.locator('main:focus[tabindex="-1"]').waitFor();
        await page.keyboard.press('Tab');
      };
      await skip(demo);
      assert.equal(await page.locator('header').isVisible(), width < 768);
      assert.equal(await page.locator('a[aria-current=page]:visible').count(), 1);
      await page.locator('summary:focus').waitFor();
      await page.keyboard.press('Space');
      assert.equal(await page.locator('details[open]').count(), 1);
      await page.keyboard.press('Enter');
      assert.equal(await page.locator('details[open]').count(), 0);

      await skip(editor);
      await page.locator('#headline:focus').waitFor();
      for (const label of ['Headline', 'Introduction']) {
        const field = page.getByRole('textbox', { name: label, exact: true });
        assert.equal(await field.getAttribute('aria-describedby'), 'copy-help');
        assert.ok(await field.evaluate(node => node.required && node.matches(':focus-visible') &&
          getComputedStyle(node).outlineStyle !== 'none' &&
          document.getElementById('copy-help').innerText.includes(String(node.maxLength))));
        if (label === 'Headline') await field.fill('');
        await page.keyboard.press('Tab');
      }
      await page.locator('button[value="save"]:focus[aria-describedby="save-help"]').waitFor();
      await page.keyboard.press('Enter');
      await page.locator('#headline:invalid:focus').waitFor();
      assert.deepEqual(blocked, [], 'native validation prevents a write');
    });
  }
});
