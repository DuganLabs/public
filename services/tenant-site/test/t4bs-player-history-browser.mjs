import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { launchBrowser } from '../../../tools/audit/visual-qa.mjs';
import { historyFixture, accountOrigin } from './_t4bs-history.mjs';
const {chromium}=createRequire(new URL('../../../tools/audit/package.json',import.meta.url))('playwright');

test('member history appears at phone and desktop widths with real completed rounds, no external requests or script',async t=>{
  const x=await historyFixture(t),a=await x.enroll('synthetic-browser-member');await x.finish(a);
  const browser=await launchBrowser(chromium);t.after(()=>browser.close());
  for(const [width,colorScheme] of [[390,'dark'],[1440,'light']])await t.test(`${width}-${colorScheme}`,async t=>{
    const page=await browser.newPage({viewport:{width,height:844},colorScheme,hasTouch:width===390,serviceWorkers:'block',offline:true,bypassCSP:false});t.after(()=>page.close());
    const [name,value]=a.accountCookie.split('=');await page.context().addCookies([{url:accountOrigin,name,value,secure:true,httpOnly:true}]);
    const errors=[];page.on('pageerror',e=>errors.push(e.name));
    await page.route('**/*',async route=>{const req=route.request(),url=new URL(req.url());if(url.origin!==accountOrigin){errors.push('external resource '+url.hostname);return route.abort()}const res=await x.call(new Request(url,{headers:await req.allHeaders(),method:req.method(),body:req.postDataBuffer()}));if(res.status>=400)errors.push(url.pathname+' '+res.status);return route.fulfill({status:res.status,headers:Object.fromEntries(res.headers),body:Buffer.from(await res.arrayBuffer())})});
    const response=await page.goto(accountOrigin+'/membership');assert.equal(response.status(),200);assert.match(response.headers()['content-security-policy'],/script-src 'none'/);
    await page.getByRole('heading',{name:'T4BS membership'}).waitFor();await page.getByText(/Solved · \d+ points/).waitFor();
    const link=page.getByRole('link',{name:'Return to GreenPut'});await link.focus();assert.equal(await link.evaluate(el=>document.activeElement===el),true);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));assert.deepEqual(errors,[]);
    assert.equal(await page.locator('script').count(),0);
  });
});
