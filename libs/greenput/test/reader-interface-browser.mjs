import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { setup, origin } from './_reader-interface.mjs';

test('offline reader interface keyboard and touch preserve the exact saved branch',async t=>{
  const x=await setup(t);
  const {chromium}=createRequire(new URL('../../../tools/audit/package.json',import.meta.url))('playwright');
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH});t.after(()=>browser.close());
  for(const width of [320,390,768,1440]) for(const colorScheme of ['light','dark']) {
    const context=await browser.newContext({viewport:{width,height:900},colorScheme,hasTouch:width<=390,offline:true,javaScriptEnabled:false,serviceWorkers:'block',bypassCSP:false});
    const page=await context.newPage();let cookie='',lastSubmit;
    await page.route('**/*',async route=>{
      const req=route.request(),url=new URL(req.url());
      if(url.origin!==origin)return route.abort();
      if(!url.pathname.startsWith('/reader'))return route.fulfill({status:404});
      const headers={...await req.allHeaders(),...(cookie?{cookie}:{})};
      let res=await x.request(url.pathname,{method:req.method(),headers,body:req.postDataBuffer()??undefined});
      if(req.method()==='POST') {
        lastSubmit=res.status;assert.equal(lastSubmit,303);
        const next=res.headers.get('location');assert.equal(next,url.pathname);
        // Resolve only the actual same-path local server redirect. Chromium
        // offline redirects cannot make a remote navigation in this harness.
        res=await x.request(next);
      }
      const set=res.headers.get('set-cookie');if(set)cookie=set.split(';')[0];
      await route.fulfill({status:res.status,headers:Object.fromEntries(res.headers),body:Buffer.from(await res.arrayBuffer())});
    });
    const path='/reader/visitnorthwood/directory/2';assert.equal((await page.goto(origin+path)).status(),200);
    const choices=page.getByRole('button',{name:/Save ·/});
    const names=await choices.evaluateAll(nodes=>nodes.map(node=>node.getAttribute('aria-label')??node.textContent.trim()));
    assert.equal(names.length,2);assert.equal(new Set(names).size,names.length);
    const links=await page.getByRole('link',{name:/Read on VisitNorthwood/}).allTextContents();
    assert.equal(links.length,2);assert.equal(new Set(links).size,links.length);
    const first=choices.first();
    await first.scrollIntoViewIfNeeded();
    const savedNavigation=page.waitForEvent('framenavigated',{predicate:frame=>frame===page.mainFrame()});
    const savedResponse=page.waitForResponse(res=>res.request().method()==='POST');
    if(width<=390)await first.tap();else{await first.focus();assert.ok(await first.evaluate(el=>el.matches(':focus-visible')));await page.keyboard.press('Enter');}
    assert.equal((await savedResponse).status(),200);assert.equal(lastSubmit,303);await savedNavigation;await page.waitForLoadState();await page.goto(origin+'/reader/saved');
    assert.equal(await page.getByRole('link',{name:/Read on VisitNorthwood/}).count(),1);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
    const remove=page.getByRole('button',{name:/Remove from saved/}).first();
    await remove.scrollIntoViewIfNeeded();
    const removedNavigation=page.waitForEvent('framenavigated',{predicate:frame=>frame===page.mainFrame()});
    const removedResponse=page.waitForResponse(res=>res.request().method()==='POST');
    if(width<=390)await remove.tap();else{await remove.focus();await page.keyboard.press('Enter');}
    assert.equal((await removedResponse).status(),200);assert.equal(lastSubmit,303);await removedNavigation;await page.waitForLoadState();
    assert.equal(x.account.db.prepare('SELECT count(*) n FROM consumer_reader_choices').get().n,0);
    await context.close();
  }
});
