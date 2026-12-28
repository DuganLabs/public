import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { launchBrowser } from '../../../tools/audit/visual-qa.mjs';
import { CMP_COOKIE_NAME,encodeConsentCookieValue } from '@duganlabs/greenput/cmp';
import { editorialFixture } from './_editorial-collections.mjs';
import { event,cancelWithNews } from './_event-recovery.mjs';
const {chromium}=createRequire(new URL('../../../tools/audit/package.json',import.meta.url))('playwright');

test('keyboard and touch distinguish repeated event rows and reach a cancellation beyond the home page',async t=>{
  const browser=await launchBrowser(chromium);t.after(()=>browser.close());
  for(const [width,scheme,enabled] of [[390,'light',true],[390,'dark',false],[1440,'light',false],[1440,'dark',true]]) await t.test(width+'-'+scheme+'-'+enabled,async t=>{
    const x=await editorialFixture(t);const touch=width===390;
    for(const item of [event,{...event,slug:'another-evening'}, {...event,slug:'different-date',subjectDate:'2096-09-19',endDate:'2096-09-20',place:'Other hall'}]) assert.equal((await x.article(item)).status,303);
    await x.publish();await x.launch();
    const context=await browser.newContext({offline:true,serviceWorkers:'block',bypassCSP:false,hasTouch:touch,viewport:{width,height:780},colorScheme:scheme,javaScriptEnabled:enabled});
    const refused=[];
    try{
      await context.addCookies([{url:x.origin,name:CMP_COOKIE_NAME,value:encodeConsentCookieValue({}),secure:true}]);
      await context.route('**/*',async route=>{
        const req=route.request(),url=new URL(req.url());
        if(url.origin!==x.origin||req.method()!=='GET'||url.search){refused.push(url.origin+url.pathname);return route.abort();}
        const r=await x.worker.fetch(new Request(url,{headers:await req.allHeaders()}),x.env);
        return route.fulfill({status:r.status,headers:Object.fromEntries(r.headers),body:Buffer.from(await r.arrayBuffer())});
      });
      const page=await context.newPage();page.setDefaultTimeout(5000);
      const activate=async link=>{const target=new URL(await link.getAttribute('href'),page.url()).href; if(touch)await Promise.all([page.waitForURL(target),link.tap()]);else{await link.focus();assert.ok(await link.evaluate(el=>el===document.activeElement));await Promise.all([page.waitForURL(target),link.press('Enter')]);}};
      for(const path of ['/', '/articles','/events']){
        await page.goto(x.origin+path);
        const one=page.getByRole('link',{name:/Evening fair.*2096-09-17.*20:00.*Example hall.*\/articles\/evening$/});
        const two=page.getByRole('link',{name:/Evening fair.*2096-09-17.*20:00.*Example hall.*\/articles\/another-evening$/});
        const three=page.getByRole('link',{name:/Evening fair.*2096-09-19.*20:00.*Other hall/});
        assert.equal(await one.count(),1,path);assert.equal(await two.count(),1,path);assert.equal(await three.count(),1,path);
        assert.equal(await one.getAttribute('href'),'/articles/evening');assert.equal(await two.getAttribute('href'),'/articles/another-evening');
        assert.equal(await three.getAttribute('href'),'/articles/different-date');
        assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
      }
      await activate(page.getByRole('link',{name:/Evening fair.*2096-09-19.*Other hall/}));
      assert.equal(page.url(),x.origin+'/articles/different-date');
      const original=x.draftVersion();
      // Actual home/index link activation (not scripted URL substitution).
      for(const path of ['/', '/articles']){
        await page.goto(x.origin+path);
        await activate(page.getByRole('link',{name:/Evening fair.*2096-09-17.*20:00.*Example hall.*\/articles\/another-evening$/}));
        assert.equal(page.url(),x.origin+'/articles/another-evening');
      }
      assert.equal((await x.article({...event,slug:'another-evening',editing:'another-evening',subjectDate:'2096-09-21',endDate:'2096-09-22',startTime:'21:00',place:'New hall'})).status,303);
      await x.publish();
      for(const path of ['/', '/articles']){
        await page.goto(x.origin+path);
        const shifted=page.getByRole('link',{name:/Evening fair.*2096-09-21.*21:00.*01:00.*New hall/});
        assert.equal(await shifted.count(),1);
        await activate(shifted);
        assert.equal(page.url(),x.origin+'/articles/another-evening');
      }
      assert.equal((await x.send('hold',{slug:'another-evening'},x.editor+'/articles')).status,303);
      await x.publish();
      for(const path of ['/', '/articles']){
        await page.goto(x.origin+path);
        assert.equal(await page.getByRole('link',{name:/Evening fair.*New hall/}).count(),0);
        await activate(page.getByRole('link',{name:/Evening fair.*2096-09-17.*20:00.*Example hall/}));
        assert.equal(page.url(),x.origin+'/articles/evening');
      }
      assert.equal((await x.send('hold',{slug:'different-date'},x.editor+'/articles')).status,303);
      await cancelWithNews(x);
      const missing=await page.goto(x.origin+'/events');assert.equal(missing.status(),404);
      await activate(page.getByRole('link',{name:'Browse all articles',exact:true}));assert.equal(page.url(),x.origin+'/articles');
      const notice=page.getByRole('link',{name:/Cancelled evening.*organizer cancelled the evening/});assert.equal(await notice.count(),1);
      await activate(notice);assert.equal(page.url(),x.origin+'/articles/evening');assert.ok(await page.getByText('The organizer cancelled the evening.').isVisible());
      assert.equal((await x.send('hold',{slug:event.slug},x.editor+'/articles')).status,303);await x.publish();
      assert.equal((await page.goto(x.origin+'/articles/evening')).status(),404);
      assert.equal((await x.send('rollback',{version:original})).status,303);
      await page.goto(x.origin+'/articles');
      await activate(page.getByRole('link',{name:/Evening fair.*2096-09-17.*20:00.*Example hall.*\/articles\/evening$/}));
      assert.equal(page.url(),x.origin+'/articles/evening');
      assert.deepEqual(refused,[]);
    }finally{await context.close();}
  });
});
