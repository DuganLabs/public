import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { launchBrowser } from '../../../tools/audit/visual-qa.mjs';
import { editorialFixture,story } from './_editorial-collections.mjs';
import { interceptRenewal } from './_renewal-navigation.mjs';
const {chromium}=createRequire(new URL('../../../tools/audit/package.json',import.meta.url))('playwright');
const dates=['1892','1810-06','1849-12-31','1815','1850-01','1872-02-29','1900'];

test('native timeline decade destinations retain focus and precision in public and private preview without scripts',async t=>{
  const x=await editorialFixture(t,'warrenmd');for(const date of dates)assert.equal((await x.article({...story,slug:'sample-'+date,title:'Sample record '+date,collection:'timeline',subjectDate:date,place:'',source:'https://example.org/synthetic/'+date})).status,303);await x.publish();await x.launch();
  const browser=await launchBrowser(chromium);t.after(()=>browser.close());
  for(const width of [320,390,768,1440])for(const colorScheme of ['light','dark'])await t.test(width+'-'+colorScheme,async()=>{
    const touch=width<768,publicOrigin=x.origin,privateOrigin='https://private.'+x.domain,opts={viewport:{width,height:844},hasTouch:touch,colorScheme,reducedMotion:'reduce',offline:true,javaScriptEnabled:false,serviceWorkers:'block',bypassCSP:false};
    const context=await browser.newContext(opts),privateContext=await browser.newContext(opts),[name,value]=x.owner.split('=');await privateContext.addCookies([{url:privateOrigin,name,value,httpOnly:true,secure:true}]);
    try{
      const page=await context.newPage(),preview=await privateContext.newPage(),failures=[],requests=[];
      await interceptRenewal(page,x,{owner:publicOrigin,failures},async(req,u)=>{assert.equal(req.method,'GET');requests.push(u.pathname);return x.worker.fetch(req,x.env);});
      await interceptRenewal(preview,x,{owner:privateOrigin,failures},async(req)=>{assert.equal(req.method,'GET');return x.worker.fetch(req,x.env);});
      const open=async target=>{if(touch)await target.tap();else{await target.focus();await page.keyboard.press('Enter');}};
      const goal=async id=>{await page.waitForURL('**/timeline#'+id);const target=page.locator('h2#'+id);assert.equal(await target.count(),1);assert.ok(await target.evaluate(el=>{const r=el.getBoundingClientRect(),top=document.querySelector('header').getBoundingClientRect().bottom;return document.activeElement===el&&r.top>=top-1&&r.bottom<=innerHeight+1;}),id);};
      assert.equal((await page.goto(publicOrigin+'/timeline')).status(),200);
      const index=page.getByRole('navigation',{name:'Browse by decade'});assert.deepEqual(await index.getByRole('link').allTextContents(),['1810s','1840s','1850s','1870s','1890s','1900s']);
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
      await open(index.getByRole('link',{name:'1850s',exact:true}));await goal('decade-1850');assert.deepEqual(requests,['/timeline']);
      const record=page.getByRole('link',{name:/Sample record 1850-01/});if(!touch){await page.keyboard.press('Tab');assert.equal(await record.evaluate(el=>el===document.activeElement),true);}
      await open(record);await page.waitForURL(publicOrigin+'/articles/sample-1850-01');assert.equal(await page.locator('main time').innerText(),'January 1850');assert.equal(await page.getByRole('link',{name:'View source'}).getAttribute('href'),'https://example.org/synthetic/1850-01');
      await page.goto(publicOrigin+'/timeline#decade-1850');await goal('decade-1850');await open(page.getByRole('link',{name:'Back to decades'}).nth(2));await goal('decades');
      assert.equal((await preview.goto(privateOrigin+'/preview/timeline#decade-1850')).status(),200);assert.equal(await preview.locator('h2#decade-1850').count(),1);assert.equal(await preview.getByRole('link',{name:/Sample record 1850-01/}).getAttribute('href'),'/preview/articles/sample-1850-01');assert.equal(await preview.locator('script,form').count(),0);assert.deepEqual(failures,[]);
    }finally{await context.close();await privateContext.close();}
  });
});
