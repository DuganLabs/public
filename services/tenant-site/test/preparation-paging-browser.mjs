import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { setup, proposal, current } from './_preparation-fixture.mjs';
import { seedPreparations } from './_preparation.mjs';
const {chromium}=createRequire(new URL('../../../tools/audit/package.json',import.meta.url))('playwright');
const origin='https://admin.greenput.com', privateOrigin='https://private.greenput.com';

test('compiled owner paging reaches old preparations and private correction previews in both themes',async t=>{
 const site=await setup(t);
 assert.equal((await (await site.open()).post('stage',proposal)).status,303);
 assert.equal((await (await site.open(current)).post('prepare')).status,303);
 assert.equal((await (await site.open(current)).post('correct')).status,303);
 await seedPreparations(site,53);
 const before=site.db.prepare('SELECT total_changes() AS n').get().n;
 const browser=await chromium.launch(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{});
 t.after(()=>browser.close());
 for(const width of [320,1440])for(const colorScheme of ['light','dark'])await t.test(`${width}-${colorScheme}`,async t=>{
   const page=await browser.newPage({viewport:{width,height:900},colorScheme,offline:true,javaScriptEnabled:false,serviceWorkers:'block',hasTouch:width===320});
   t.after(()=>page.close());
   const blocked=[];
   await page.route('**/*',async route=>{
     const req=route.request(), url=new URL(req.url());
     if(![origin,privateOrigin].includes(url.origin)||req.method()!=='GET'){blocked.push(req.url());return route.abort();}
     if(/^\/(favicon|apple-touch-icon)/.test(url.pathname))return route.fulfill({status:204});
     const res=await site.run(url.host+url.pathname+url.search,{headers:{cookie:site.owner}});
     return route.fulfill({status:res.status,headers:Object.fromEntries(res.headers),body:Buffer.from(await res.arrayBuffer())});
   });
   const activate=async link=>{
     await link.scrollIntoViewIfNeeded();
     if(width===320)await link.tap();else{
       await link.focus();
       assert.ok(await link.evaluate(el=>el.matches(':focus-visible')&&getComputedStyle(el).outlineStyle!=='none'));
       await page.keyboard.press('Enter');
     }
   };
   assert.equal((await page.goto(origin+'/provision?sites=latest')).status(),200);
   const visited=[];
   for(let i=0;i<7;i++){
     assert.equal(await page.locator('h1').innerText(),'Site preparations');
     assert.equal(await page.locator('form,script').count(),0);
     assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
     visited.push(...await page.locator('main a[href^="/provision/"]').evaluateAll(links=>links.map(link=>link.getAttribute('href'))));
     const next=page.getByRole('link',{name:'Older sites',exact:true});
     if(i<6){const href=await next.getAttribute('href');await activate(next);await page.waitForURL(origin+href);}
     else assert.equal(await next.count(),0);
   }
   assert.equal(new Set(visited).size,54);
   assert.equal(visited.length,54);
   const older=page.getByRole('link',{name:/shop\.example\.com/});
   await activate(older);await page.waitForURL(origin+'/provision/sample-shop');
   const preview=page.getByRole('link',{name:'Preview the draft',exact:true});
   await activate(preview);await page.waitForURL(privateOrigin+'/preview/provision/sample-shop');
   assert.match(await page.locator('main').innerText(),/Preview reference [A-F0-9]{12}/);
   assert.equal(await page.locator('form,script').count(),0);
   assert.deepEqual(blocked,[]);
 });
 assert.equal(site.db.prepare('SELECT total_changes() AS n').get().n,before);
});
