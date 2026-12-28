import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { CMP_COOKIE_NAME, encodeConsentCookieValue } from '@duganlabs/greenput/cmp';
import { launchBrowser } from '../../../tools/audit/visual-qa.mjs';
import { editorialFixture, story } from './_editorial-collections.mjs';
import { observeJourney, trackDocument } from './_journeys.mjs';
import { fingerprint } from './_compiled-worker.mjs';
import { fileURLToPath } from 'node:url';
import { interceptRenewal } from './_renewal-navigation.mjs';
const { chromium }=createRequire(new URL('../../../tools/audit/package.json',import.meta.url))('playwright');
test('generated BoxSized index filters only published credits and remains useful without scripts',async t=>{
  const journeySelected = process.env.TENANT_JOURNEY === 'boxsized';
  if (journeySelected) {
    assert.equal(process.env.TENANT_WORKER_SHA256, fingerprint().sha256, 'selected Worker changed');
    assert.equal(process.env.TEST_COLLECTION_WORKER, fileURLToPath(new URL('../../../dist/apps/tenant-site-worker/index.js', import.meta.url)), 'compiled articles fixture required');
  }
  const x=await editorialFixture(t,'boxsized');
  const tracked = trackDocument(x.worker, process.env.TENANT_WORKER_SHA256, journeySelected ? 'boxsized' : undefined);
  const profile={slug:'team',title:'Reviewed team',summary:'Author summary'};
  const entry={slug:'reviewed',title:'Article title',summary:'Public summary',body:'Hidden body keyword',author:'Plain author',category:'Notes'};
  assert.equal((await x.send('author',profile,x.editor+'/articles/authors')).status,303);
  assert.equal((await x.article({...entry,authorSlug:'team'})).status,303);
  assert.equal((await x.article({...entry,slug:'peer',title:'Peer article',category:'Other'})).status,303);
  assert.equal((await x.article({...entry,slug:'unlisted',title:'Hidden entry',listing:'unlisted'})).status,303);
  assert.equal((await x.article({...entry,slug:'future',title:'Scheduled filter marker',release:'2099-10-10T06:30'})).status,303);
  await x.publish();await x.launch();
  assert.equal((await x.article({...entry,slug:'reviewed',editing:'reviewed',title:'Draft filter marker',authorSlug:'team'})).status,303);
  const writes=x.db.prepare('SELECT total_changes() AS count').get().count;
  const browser=await launchBrowser(chromium);t.after(()=>browser.close());
  const setup=async (options,requests)=>{
    const context=await browser.newContext({offline:true,serviceWorkers:'block',bypassCSP:false,...options});
    await context.addCookies([{url:x.origin,name:CMP_COOKIE_NAME,value:encodeConsentCookieValue({}),secure:true}]);
    await context.route('**/*',async route=>{
      const req=route.request(),u=new URL(req.url());requests.push(req.url());
      if(u.origin!==x.origin||u.search||req.method()!=='GET')return route.abort();
      const response=await tracked.fetch(new Request(u,{headers:await req.allHeaders()}),x.env);
      return route.fulfill({status:response.status,headers:Object.fromEntries(response.headers),body:Buffer.from(await response.arrayBuffer())});
    });return context;
  };
  const cases = journeySelected ? [390,768,1440].flatMap(width=>['light','dark'].map(colorScheme=>[width,colorScheme])) : [[390,'light'],[1440,'light']];
  for(const [width,colorScheme] of cases) await t.test(journeySelected ? width+'-'+colorScheme : 'filter '+width,async t=>{
    const requests=[],context=await setup({hasTouch:width===390,colorScheme,viewport:{width,height:900}},requests);t.after(()=>context.close());
    const page=await context.newPage(),errors=[];page.on('pageerror',err=>errors.push(err.message));
    const checkpoint=observeJourney(t,page,tracked);
    await page.goto(x.origin+'/articles');
    const search=page.getByRole('searchbox',{name:'Find an article'}),list=page.getByRole('list',{name:'Articles'}),reset=page.getByRole('button',{name:'Clear filters'});
    assert.equal(await list.locator('li:visible').count(),2);
    await search.fill('Reviewed team');assert.equal(await list.locator('li:visible').count(),1);
    await search.fill('Hidden body keyword');assert.equal(await list.locator('li:visible').count(),0);
    for(const privateTerm of ['Scheduled filter marker','Draft filter marker','Hidden entry']){
      await search.fill(privateTerm);assert.equal(await list.locator('li:visible').count(),0);
    }
    if(width===390) await reset.tap();else await reset.click();
    assert.equal(await list.locator('li:visible').count(),2);assert.equal(await search.inputValue(),'');
    await search.fill('Reviewed team');const link=list.getByRole('link',{name:/Article title/});
    if(journeySelected)await checkpoint();else await link.focus();
    await Promise.all([page.waitForURL(x.origin+'/articles/reviewed'),page.keyboard.press('Enter')]);
    assert.ok(await page.getByRole('link',{name:'Reviewed team'}).isVisible());
    assert.deepEqual(errors,[]);assert.ok(requests.every(url=>!new URL(url).search));
    assert.equal(await page.evaluate(()=>localStorage.length+sessionStorage.length),0);
  });
  const requests=[],context=await setup({javaScriptEnabled:false},requests);t.after(()=>context.close());
  const page=await context.newPage();await page.goto(x.origin+'/articles');
  assert.equal(await page.getByRole('list',{name:'Articles'}).locator('li:visible').count(),2);
  assert.ok(!(await page.getByRole('searchbox',{name:'Find an article'}).isVisible()));
  await page.getByRole('link',{name:/Article title/}).click();assert.equal(page.url(),x.origin+'/articles/reviewed');
  await context.close();
  assert.equal(x.db.prepare('SELECT total_changes() AS count').get().count,writes);
});

// Every later restore-review group remains available without JavaScript.
test('revision visibility uses one shared native disclosure per later group with keyboard and touch',async t=>{
  const x=await editorialFixture(t,'visitnorthwood');
  for(let i=0;i<10;i++)assert.equal((await x.article({...story,slug:'row-'+i,title:'History row '+i})).status,303);
  const original=await x.publish();await x.launch();
  for(let i=0;i<10;i++)assert.equal((await x.send('hold',{slug:'row-'+i},x.editor+'/articles')).status,303);
  await x.publish();
  const writes=x.db.prepare('SELECT total_changes() AS count').get().count;
  const browser=await launchBrowser(chromium);t.after(()=>browser.close());
  const owner='https://private.'+x.domain;
  for(const [width,colorScheme,hasTouch] of [[320,'dark',true],[1440,'light',false]])await t.test(width+'-'+colorScheme,async()=>{
    const context=await browser.newContext({offline:true,serviceWorkers:'block',javaScriptEnabled:false,bypassCSP:false,colorScheme,hasTouch,viewport:{width,height:900}});
    const [name,value]=x.owner.split('=');await context.addCookies([{url:owner,name,value,httpOnly:true,secure:true}]);
    try{
      const page=await context.newPage(),failures=[];
      await interceptRenewal(page,x,{owner,failures},async req=>{assert.equal(req.method,'GET');return x.worker.fetch(req,x.env);});
      const response=await page.goto(owner+'/publish?revision='+original);assert.equal(response.status(),200);
      const group=page.locator('details[data-bn="accordion"]').filter({hasText:'Changes 9-10 of 10'}),summary=group.locator('summary'),list=group.locator('[aria-label="Changes 9-10 of 10"]');
      assert.equal(await group.count(),1);assert.equal(await summary.innerText(),'Changes 9-10 of 10');
      assert.equal(await summary.locator('svg[data-bn="icon"] use[href="#bn-icon-down"]').count(),1);
      assert.equal(await page.locator('svg[data-bn="icon-sprite"] symbol#bn-icon-down').count(),1);
      assert.equal(await list.isVisible(),false);assert.ok((await summary.boundingBox()).height>=44);
      if(hasTouch)await summary.tap();else{await summary.focus();await page.keyboard.press('Enter');}
      assert.equal(await list.isVisible(),true);assert.equal(await list.locator('li').count(),2);
      assert.match(await list.innerText(),/Before - On hold/);assert.match(await list.innerText(),/After restore - Listed/);
      if(hasTouch)await summary.tap();else await page.keyboard.press('Space');
      assert.equal(await list.isVisible(),false);
      assert.equal(await page.getByRole('button',{name:'Restore revision '+original}).isVisible(),true);
      assert.deepEqual(failures,[]);
    }finally{await context.close();}
  });
  assert.equal(x.db.prepare('SELECT total_changes() AS count').get().count,writes);
  assert.equal((await x.run(x.domain+'/articles/row-0')).status,404);
});
