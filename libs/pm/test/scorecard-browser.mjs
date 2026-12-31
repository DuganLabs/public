import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { withScorecard } from '../src/scorecard.js';

const { chromium } = createRequire(new URL('../../../tools/audit/package.json', import.meta.url))('playwright');
const content = { name: 'Example', source: 'example', domain: 'example.com', brand: { primary: '#403aba' } };
const render = withScorecard(() => assert.fail('unexpected route'), { content });
const rows = [
  { domain: 'alpha.example', sent: 1234567, confirmed: 80, pending: 20, intakeMs: [98765] },
  { domain: 'averylongdomainwithoutbreakpoints.example' },
];
const response = await render(new Request('https://private.example.com/scorecard'), {
  LEADS: { fetch: async () => Response.json(rows) },
});
const html = await response.text();

// A badge rule once made values overlap adjacent cells. Check text ranges,
// including expanded records, rather than relying only on page scroll width.
function geometry() {
  const failures=[];
  if(document.documentElement.scrollWidth>innerWidth) failures.push('page overflow');
  for(const el of document.querySelectorAll('.record-summary>span,dd,dt,li strong')){
    if(!el.getClientRects().length) continue;
    const rect=el.getBoundingClientRect();
    if(rect.right>innerWidth+1 || rect.left<0 || el.scrollWidth>el.clientWidth+1) failures.push(el.textContent);
    for(const child of el.childNodes) if(child.nodeType===Node.TEXT_NODE) {
      const range=document.createRange();
      range.selectNodeContents(child);
      for(const line of range.getClientRects()) if(line.left<rect.left-1 || line.right>rect.right+1) failures.push(child.textContent);
    }
  }
  return failures;
}

test('scorecard compares summary metrics and expands labelled records without horizontal scrolling',async t=>{
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH});
  t.after(()=>browser.close());
  for(const width of [320,410,900,1440]) for(const colorScheme of ['light','dark']) {
    await t.test(width+' '+colorScheme,async t=>{
      const page=await browser.newPage({offline:true,viewport:{width,height:844},colorScheme,reducedMotion:'reduce'});
      t.after(()=>page.close());
      page.setDefaultTimeout(5000);
      await page.setContent(html);
      const records=page.locator('details[data-bn="record"]');
      assert.equal(await records.count(),rows.length);
      assert.equal(await page.locator('[data-bn="stat"]').count(),9);
      const trigger=records.first().locator('summary');
      assert.match(await trigger.innerText(),/alpha.example/);
      assert.deepEqual(await page.evaluate(geometry),[]);
      await page.locator('main').focus();
      await page.keyboard.press('Tab');
      assert.ok(await trigger.evaluate(el=>el.matches(':focus-visible') && getComputedStyle(el).outlineStyle!=='none'),await page.evaluate(()=>document.activeElement.outerHTML.slice(0,130)));
      await page.keyboard.press('Enter');
      assert.equal(await records.first().locator('dl').isVisible(),true);
      assert.match(await records.first().innerText(),/98,?765 ms/);
      assert.deepEqual(await page.evaluate(geometry),[]);
      await page.keyboard.press('Space');
      assert.equal(await records.first().locator('dl').isVisible(),false);
      await page.keyboard.press('Tab');
      await page.keyboard.press('Enter');
      assert.match(await records.last().innerText(),/no data/i);
      if(width>=900) {
        const header=page.locator('div.record-summary');
        assert.equal(await header.isVisible(),true);
        const coords=await page.locator('.record-summary').evaluateAll(rows=>rows.map(r=>Array.from(r.children,c=>Math.round(c.getBoundingClientRect().right))));
        assert.deepEqual(coords[0],coords[1]);
        assert.deepEqual(coords[0],coords[2]);
        await page.locator('[data-bn="metric-report"]').evaluate(el=>el.style.width='300px');
        assert.equal(await header.isVisible(),false);
      }
      assert.deepEqual(await page.evaluate(geometry),[]);
    });
  }
});
