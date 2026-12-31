import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { createTenant } from '../src/tenant.js';
import { emitBrandTokens } from '@duganlabs/basenative';
import { appDir } from '../../../tools/deploy/app-dir.mjs';

const sites = ['basenative','boxsized','duganlabs','greenput','hipowerinc','pendingbusiness','t4bs','theduganhouse','visitnorthwood','warrendugan','warrenmd'];

test('no-JS branded consent settings reflow and contrast with page-only appearance', async t => {
  const { chromium } = createRequire(new URL('../../../tools/audit/package.json',import.meta.url))('playwright');
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
  t.after(() => browser.close());
  let minimum = Infinity, states = 0;
  for (const width of [390, 1440]) for (const colorScheme of ['light','dark']) {
    const context = await browser.newContext({ viewport: { width, height: 900 }, colorScheme, offline: true,
      javaScriptEnabled: false, serviceWorkers: 'block', bypassCSP: false, hasTouch: width===390 });
    try {
      const page = await context.newPage();
      for (const name of sites) {
        const raw = JSON.parse(readFileSync(new URL('../../../' + appDir(name) + '/content.json',import.meta.url),'utf8'));
        const worker = createTenant({ ...raw, cmp: { enabled: true } });
        const origin = 'https://' + raw.domain;
        const url = origin + '/cookie-settings';
        let requests = 0, submissions = 0;
        await page.route('**/*', async route => {
          const req = route.request();
          if (req.method() === 'POST') submissions++;
          if (req.url() !== url || req.method() !== 'GET') return route.abort();
          requests++;
          const response = await worker.fetch(new Request(url, { headers: { 'sec-gpc': '1' } }), {});
          await route.fulfill({ status: response.status, headers: Object.fromEntries(response.headers), body: await response.text() });
        });
        assert.equal((await page.goto(url)).status(), 200, name);
        const palette = emitBrandTokens(raw.brand,raw.domain);
        const check = async (scheme, explicit = false) => {
          const result = await page.evaluate(() => {
            const rgb = value => value.match(/[\d.]+/g).map(Number);
            const lum = c => c.slice(0,3).map(x=>x/255).map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4)
              .reduce((a,b,i)=>a+b*[.2126,.7152,.0722][i],0);
            const footer = document.querySelector('[data-bn-footer-identity] > span');
            const bg = rgb(getComputedStyle(footer.closest('footer')).backgroundColor);
            const fg = rgb(getComputedStyle(footer).color);
            const ink = fg.slice(0,3).map((x,i)=>x*(fg[3]??1)+bg[i]*(1-(fg[3]??1)));
            const ratio = (Math.max(lum(ink),lum(bg))+.05)/(Math.min(lum(ink),lum(bg))+.05);
            return { width: document.documentElement.scrollWidth, viewport: innerWidth, ratio,
              scheme: getComputedStyle(document.documentElement).colorScheme,
              tint: getComputedStyle(document.documentElement).getPropertyValue('--color-tint').trim(),
              checkbox: document.querySelector('[data-cmp-toggle="advertising"]').checked };
          });
          const label = name + ' ' + width + ' ' + scheme;
          assert.ok(result.width <= result.viewport+1, label + ' horizontal overflow');
          assert.ok(result.ratio >= 5, label + ' copyright contrast ' + result.ratio);
          minimum = Math.min(minimum, result.ratio); states++;
          if (explicit) assert.equal(result.scheme, scheme, label + ' explicit color scheme');
          assert.equal(result.tint.toLowerCase(), palette[scheme].tint.toLowerCase(), label + ' canonical tint');
          assert.equal(result.checkbox, false, label + ' GPC advertising remains off');
        };
        await check(colorScheme);
        const appearance = page.locator('fieldset[data-bn="appearance"]');
        const next = colorScheme==='light'?'dark':'light';
        await appearance.locator('label[title="'+next[0].toUpperCase()+next.slice(1)+'"]').click();
        await check(next,true);
        assert.equal(requests,1,name+' appearance is local');
        assert.equal(submissions,0,name+' appearance never submits consent');
        await page.unroute('**/*');
      }
    } finally { await context.close(); }
  }
  t.diagnostic('Verified ' + states + ' rendered brand/viewport/theme states; minimum footer contrast ' + minimum.toFixed(2) + ':1');
});
