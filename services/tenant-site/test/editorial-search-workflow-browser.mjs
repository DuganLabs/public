import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { launchBrowser } from '../../../tools/audit/visual-qa.mjs';
import { editorialFixture } from './_editorial-collections.mjs';
import { interceptRenewal } from './_renewal-navigation.mjs';
const {chromium}=createRequire(new URL('../../../tools/audit/package.json',import.meta.url))('playwright');
const item={slug:'a-field-guide-to-building-an-archive-that-readers-can-use',title:'Building an archive',author:'Editorial team',category:'Publishing',summary:'A guide to organizing a growing publication.',body:'Start with the questions readers bring to each article. Use consistent titles and link related work.'};
const title='Archive planning for editors',description='A practical guide to choosing useful headings and connecting related stories.',pasted='\nA practical guide.\nUse clear titles.';

test('correct pasted metadata, review the draft, publish direct and relist through actual browser POST redirects',async t=>{
  const browser=await launchBrowser(chromium);t.after(()=>browser.close());
  for(const width of [320,390,768,1440])for(const colorScheme of ['light','dark'])await t.test(width+'-'+colorScheme,async t=>{
    const site=await editorialFixture(t,'boxsized');assert.equal((await site.article(item)).status,303);const first=await site.publish();await site.launch();
    const owner='https://private.'+site.domain,publicOrigin=site.origin,edit=owner+'/publish/articles?edit='+item.slug,detail=publicOrigin+'/articles/'+item.slug;
    const touch=width<=390,opts={offline:true,serviceWorkers:'block',javaScriptEnabled:false,bypassCSP:false,hasTouch:touch,colorScheme,viewport:{width,height:900},reducedMotion:'reduce'};
    const context=await browser.newContext(opts),readerContext=await browser.newContext(opts);
    const [name,value]=site.owner.split('=');await context.addCookies([{url:owner,name,value,httpOnly:true,secure:true}]);
    try{
      const page=await context.newPage(),reader=await readerContext.newPage(),failures=[],posts=[];page.setDefaultTimeout(5500);
      await interceptRenewal(page,site,{owner,failures},async(req,u)=>{const response=await site.worker.fetch(req,site.env);if(req.method==='POST')posts.push(response.status);assert.match(response.headers.get('cache-control'),/no-store/);return response;});
      await interceptRenewal(reader,site,{owner:publicOrigin,failures},async req=>{assert.equal(req.method,'GET');return site.worker.fetch(req,site.env);});
      const group=page.getByRole('group',{name:'Search and discovery'}),listing=group.getByRole('combobox',{name:'Discovery'}),tab=group.getByLabel('Page title (optional)'),excerpt=group.getByLabel('Search description (optional)');
      const button=async(name,destination)=>{const target=page.getByRole('button',{name,exact:true});const before=page.waitForURL(destination);if(touch)await target.tap();else{await target.focus();await page.keyboard.press('Enter');}await before;};
      const fit=async()=>assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1 && [...document.querySelectorAll('button, select, textarea, fieldset, input:not([type=hidden])')].every(el=>{const r=el.getBoundingClientRect();return !r.width || r.left>=-1&&r.right<=innerWidth+1;})));
      const checkPublic=async(expectedTitle,expectedDescription,listed)=>{const res=await reader.goto(detail);assert.equal(res.status(),200);assert.equal(await reader.title(),expectedTitle);assert.equal(await reader.locator('meta[name=description]').getAttribute('content'),expectedDescription);assert.equal(await reader.locator('meta[name=robots]').count(),listed?0:1);assert.equal(await reader.locator('h1').innerText(),item.title);if(listed)assert.ok((await res.headerValue('link')).includes('<'+detail+'>; rel="canonical"'));else assert.equal(await res.headerValue('link'),null);};
      await page.goto(edit);assert.equal(await listing.inputValue(),'listed');await listing.selectOption('unlisted');await tab.fill(title);await tab.focus();await page.keyboard.press('Tab');assert.equal(await page.evaluate(()=>document.activeElement.id),'searchDescription');await excerpt.fill(pasted);
      const bad=page.waitForResponse(r=>r.request().method()==='POST'&&r.status()===422);const save=page.getByRole('button',{name:'Save article',exact:true});if(touch)await save.tap();else{await save.focus();await page.keyboard.press('Enter');}await bad;await page.getByRole('alert').waitFor();
      assert.equal(await excerpt.inputValue(),pasted);assert.equal(await tab.inputValue(),title);assert.equal(await listing.inputValue(),'unlisted');assert.equal(await excerpt.getAttribute('aria-invalid'),'true');assert.equal(await excerpt.getAttribute('aria-describedby'),'revision-error search-discovery-help');assert.equal(await page.locator('#revision-error[role="alert"]').count(),1);assert.equal(await page.locator('[autofocus]').count(),1);await page.locator('#searchDescription:focus').waitFor();
      assert.equal(site.draftVersion(),first);await checkPublic(item.title,item.summary,true);await fit();
      await excerpt.fill(description);await button('Save article',owner+'/publish/articles?result=article&edit='+item.slug);
      assert.equal(await page.locator('[aria-invalid=true]').count(),0);assert.equal(await listing.inputValue(),'unlisted');assert.equal(await excerpt.inputValue(),description);assert.equal(await tab.inputValue(),title);
      const saved=page.getByRole('region',{name:'Saved page details'});assert.ok(await saved.getByText(detail,{exact:true}).isVisible());assert.ok(await saved.getByText('Unlisted. Direct link only after release.').isVisible());await fit();
      await checkPublic(item.title,item.summary,true);
      await page.getByRole('link',{name:'Site publishing',exact:true}).click();assert.equal(page.url(),owner+'/publish');
      await button('Publish revision '+site.draftVersion(),owner+'/publish?result=publish');await checkPublic(title,description,false);
      for(const route of ['/articles','/feed.xml','/sitemap.xml']){const res=await site.run(site.domain+route);assert.doesNotMatch(await res.text(),new RegExp(item.slug));}
      await page.goto(edit);await listing.selectOption('listed');await tab.fill('');await excerpt.fill('');await button('Save article',owner+'/publish/articles?result=article&edit='+item.slug);
      await page.getByRole('link',{name:'Site publishing',exact:true}).click();await button('Publish revision '+site.draftVersion(),owner+'/publish?result=publish');await checkPublic(item.title,item.summary,true);
      const feed=await site.run(site.domain+'/feed.xml');assert.match(await feed.text(),new RegExp(item.slug));
      assert.deepEqual(posts,[422,303,303,303,303]);assert.deepEqual(failures,[]);
    }finally{await context.close();await readerContext.close();}
  });
});
