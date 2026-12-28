import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { launchBrowser } from '../../../tools/audit/visual-qa.mjs';
import { historyFixture, accountOrigin } from './_t4bs-history.mjs';
import { observeJourney, trackDocument } from './_journeys.mjs';
import { fingerprint } from './_compiled-worker.mjs';
import { fileURLToPath } from 'node:url';
const {chromium}=createRequire(new URL('../../../tools/audit/package.json',import.meta.url))('playwright');

test('member history appears at phone and desktop widths with real completed rounds, no external requests or script',async t=>{
  const selected = process.env.TENANT_JOURNEY === 't4bs';
  if (selected) {
    assert.equal(process.env.TENANT_WORKER_SHA256, fingerprint().sha256, 'selected Worker changed');
    assert.equal(process.env.TEST_HISTORY_WORKER, fileURLToPath(new URL('../../../dist/apps/tenant-site-worker/index.js', import.meta.url)), 'compiled history fixture required');
  }
  const browser=await launchBrowser(chromium);t.after(()=>browser.close());
  const cases = selected ? [390,768,1440].flatMap(width => ['light','dark'].map(colorScheme => [width,colorScheme])) : [[390,'dark'],[1440,'light']];
  for(const [width,colorScheme] of cases)await t.test(`${width}-${colorScheme}`,async t=>{
    // Fresh local invitation and completed daily fixture for each viewport.
    const x=await historyFixture(t),a=await x.enroll('synthetic-browser-member');await x.finish(a);

    const page=await browser.newPage({viewport:{width,height:844},colorScheme,hasTouch:width===390,serviceWorkers:'block',offline:true,bypassCSP:false});t.after(()=>page.close());
    const [name,value]=a.accountCookie.split('=');await page.context().addCookies([{url:accountOrigin,name,value,secure:true,httpOnly:true}]);
    const errors=[];page.on('pageerror',e=>errors.push(e.name));
    const tracked = trackDocument({ fetch: x.call }, selected ? process.env.TENANT_WORKER_SHA256 : 'unused', selected ? 't4bs' : undefined);
    const checkpoint = observeJourney(t,page,tracked);
    await page.route('**/*',async route=>{const req=route.request(),url=new URL(req.url());if(url.origin!==accountOrigin){errors.push('external resource '+url.hostname);return route.abort()}const res=await tracked.fetch(new Request(url,{headers:await req.allHeaders(),method:req.method(),body:req.postDataBuffer()}));if(res.status>=400)errors.push(url.pathname+' '+res.status);return route.fulfill({status:res.status,headers:Object.fromEntries(res.headers),body:Buffer.from(await res.arrayBuffer())})});
    const response=await page.goto(accountOrigin+'/membership');assert.equal(response.status(),200);assert.match(response.headers()['content-security-policy'],/script-src 'none'/);
    await page.getByRole('heading',{name:'T4BS membership'}).waitFor();await page.getByText(/Solved · \d+ points/).waitFor();
    const link=page.getByRole('link',{name:'Return to GreenPut'});
    if (selected) await checkpoint();
    else await link.focus();
    assert.equal(await link.evaluate(el=>document.activeElement===el),true);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));assert.deepEqual(errors,[]);
    assert.equal(await page.locator('script').count(),0);
  });
});
