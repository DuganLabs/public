import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fixture } from './_grant-review.mjs';
const {chromium}=createRequire(new URL('../../../tools/audit/package.json',import.meta.url))('playwright');
const origin='https://admin.greenput.com';

test('owner receives only aggregate or explicit unknown evidence in the compiled native page',async t=>{
 const site=await fixture(t);
 const minute=Math.floor(Date.now()/60000)*60000-120000;
 site.event('deny',minute);site.event('deny',minute+1000);site.event('rate_limit',minute+2000);
 const browser=await chromium.launch(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{});
 t.after(()=>browser.close());
 const before=site.data.prepare('SELECT total_changes() AS n').get().n;
 for(const width of [320,768,1440])for(const colorScheme of ['light','dark'])await t.test(`${width}-${colorScheme}`,async t=>{
  const page=await browser.newPage({viewport:{width,height:900},colorScheme,offline:true,javaScriptEnabled:false,serviceWorkers:'block',hasTouch:width<768});
  t.after(()=>page.close());
  const rejected=[];
  await page.route('**/*',async route=>{
   const req=route.request(), url=new URL(req.url());
   if(url.origin!==origin||req.method()!=='GET'||url.search){rejected.push(req.url());return route.abort();}
   if(/^\/(favicon|apple-touch-icon)/.test(url.pathname))return route.fulfill({status:204});
   const response=await site.run(url.host+url.pathname,{headers:{cookie:site.owner}});
   return route.fulfill({status:response.status,headers:Object.fromEntries(response.headers),body:Buffer.from(await response.arrayBuffer())});
  });
  site.env.GREENPUT_DB=site.binding;
  assert.equal((await page.goto(origin+'/')).status(),200);
  const link=page.getByRole('link',{name:'Grant activity',exact:true});
  if(width===320)await link.tap();else{await link.focus();await page.keyboard.press('Enter');}
  await page.waitForURL(origin+'/grant-review');
  assert.equal(await page.locator('h1').innerText(),'Grant activity');
  assert.match(await page.locator('main').innerText(),/Review repeated denials or rate limits/);
  assert.equal(await page.locator('form,script,iframe,button').count(),0);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  delete site.env.GREENPUT_DB;
  assert.equal((await page.reload()).status(),503);
  assert.equal(await page.getByText('Unknown',{exact:true}).count(),8);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  assert.deepEqual(rejected,[]);
 });
 assert.equal(site.data.prepare('SELECT total_changes() AS n').get().n,before);
 assert.equal(site.serviceCalls(),0);
});
