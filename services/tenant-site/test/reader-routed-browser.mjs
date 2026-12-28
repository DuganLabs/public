import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { routedReader, origin } from './_reader-routed.mjs';
const {chromium}=createRequire(new URL('../../../tools/audit/package.json',import.meta.url))('playwright');

test('actual routed owner reader native choices retain precise saved destinations in eight layouts',async t=>{
  const x=await routedReader(t);x.env.GREENPUT_READER_ENABLED='true';
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH});t.after(()=>browser.close());
  const path='/reader/visitnorthwood/directory/2';
  for(const width of [320,390,768,1440]) for(const colorScheme of ['light','dark']) {
    const context=await browser.newContext({viewport:{width,height:900},colorScheme,hasTouch:width<=390,offline:true,
      javaScriptEnabled:false,serviceWorkers:'block',bypassCSP:false});
    const page=await context.newPage();let formCookie='',lastSubmit;
    await page.route('**/*',async route=>{
      const req=route.request(),url=new URL(req.url());
      if(url.origin!==origin)return route.abort();
      const headers={...await req.allHeaders(),cookie:[x.owner,formCookie].filter(Boolean).join('; ')};
      let res=await x.run(url.host+url.pathname+url.search,{method:req.method(),headers,body:req.postDataBuffer()??undefined});
      if(req.method()==='POST') {
        lastSubmit=res.status;assert.equal(lastSubmit,303);const next=res.headers.get('location');assert.equal(next,url.pathname);
        res=await x.get(next);
      }
      const set=res.headers.get('set-cookie');if(set?.startsWith('__Host-reader-form='))formCookie=set.split(';')[0];
      await route.fulfill({status:res.status,headers:Object.fromEntries(res.headers),body:Buffer.from(await res.arrayBuffer())});
    });
    assert.equal((await page.goto(origin+path)).status(),200);
    const saves=page.getByRole('button',{name:/Save ·/});const names=await saves.evaluateAll(nodes=>nodes.map(n=>n.getAttribute('aria-label')??n.textContent.trim()));
    assert.equal(names.length,2);assert.equal(new Set(names).size,2);
    const links=await page.getByRole('link',{name:/Read on VisitNorthwood/}).allTextContents();assert.equal(new Set(links).size,2);
    const chosen=await page.getByRole('link',{name:/Read on VisitNorthwood/}).first().getAttribute('href');
    const operate=async button=>{await button.scrollIntoViewIfNeeded();
      const navigation=page.waitForEvent('framenavigated',{predicate:frame=>frame===page.mainFrame()});
      const result=page.waitForResponse(res=>res.request().method()==='POST');
      if(width<=390)await button.tap();else{await button.focus();assert.ok(await button.evaluate(el=>el.matches(':focus-visible')));await page.keyboard.press('Enter');}
      assert.equal((await result).status(),200);assert.equal(lastSubmit,303);await navigation;await page.waitForLoadState();
    };
    await operate(saves.first());await page.goto(origin+'/reader/saved');
    assert.equal(await page.getByRole('link',{name:/Read on VisitNorthwood/}).getAttribute('href'),chosen);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
    await operate(page.getByRole('button',{name:/Remove from saved/}).first());
    assert.equal(x.portal.db.prepare('SELECT count(*) n FROM consumer_reader_choices').get().n,0);
    await context.close();
    console.log(width,colorScheme,'routed private native choice verified');
  }
});
test('BoxSized missing last page recovers through the current publication by keyboard and touch without changing Saved',async t=>{
  const x=await routedReader(t,{siteId:'boxsized',count:7});x.env.GREENPUT_READER_ENABLED='true';
  const path='/reader/boxsized/2';assert.equal((await (await x.open(path,'Save')).submit()).status,303);
  const row=x.portal.db.prepare('SELECT slug FROM consumer_reader_choices').get();
  assert.equal((await x.send('hold',{slug:row.slug},x.editor+'/articles')).status,303);await x.publish();
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH});t.after(()=>browser.close());
  for(const width of [320,1440]) for(const colorScheme of ['light','dark']) {
    const context=await browser.newContext({viewport:{width,height:900},colorScheme,hasTouch:width===320,offline:true,javaScriptEnabled:false,serviceWorkers:'block',bypassCSP:false});
    const page=await context.newPage();
    await page.route('**/*',async route=>{
      const req=route.request(),url=new URL(req.url());if(url.origin!==origin)return route.abort();
      assert.equal(req.method(),'GET');const res=await x.run(url.host+url.pathname+url.search,{headers:{cookie:x.owner}});
      await route.fulfill({status:res.status,headers:Object.fromEntries(res.headers),body:Buffer.from(await res.arrayBuffer())});
    });
    assert.equal((await page.goto(origin+path)).status(),404);
    const recover=page.getByRole('link',{name:'Open BoxSized'});await recover.scrollIntoViewIfNeeded();
    if(width===320)await recover.tap();else{await recover.focus();assert.ok(await recover.evaluate(el=>el.matches(':focus-visible')));await page.keyboard.press('Enter');}
    await page.waitForURL(origin+'/reader/boxsized');assert.equal(await page.getByRole('button',{name:/Save ·/}).count(),6);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
    assert.equal(x.portal.db.prepare('SELECT count(*) n FROM consumer_reader_choices').get().n,1);
    await context.close();
  }
});
