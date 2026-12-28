import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { launchBrowser } from '../../../tools/audit/visual-qa.mjs';
import { routedReader, origin } from './_reader-routed.mjs';
import { story } from './_editorial-collections.mjs';
const {chromium}=createRequire(new URL('../../../tools/audit/package.json',import.meta.url))('playwright');

test('native current event destinations distinguish identical headlines through reading choices and public articles',async t=>{
 const browser=await launchBrowser(chromium);t.after(()=>browser.close());
 for(const width of [320,390,768,1440])for(const colorScheme of ['light','dark'])await t.test(width+'-'+colorScheme,async t=>{
  const x=await routedReader(t,{count:1});x.env.GREENPUT_READER_ENABLED='true';
  const editor=x.editor+'/articles',base='/reader/visitnorthwood',publicOrigin='https://visitnorthwood.com';
  const item={...story,slug:'first-event',collection:'event',title:'Repeated event',summary:'Repeated summary.',subjectDate:'2098-05-01',startTime:'10:00',timeZone:'UTC',place:'Sample hall'};
  assert.equal((await x.send('article',item,editor)).status,303);
  assert.equal((await x.send('article',{...item,slug:'second-event',subjectDate:'2098-06-01',startTime:'11:00'},editor)).status,303);
  const original=await x.publish();
  const context=await browser.newContext({offline:true,serviceWorkers:'block',javaScriptEnabled:false,hasTouch:width<=390,colorScheme,viewport:{width,height:900},reducedMotion:'reduce'});
  try{
   const page=await context.newPage();page.setDefaultTimeout(6000);let formCookie='',lastSubmit;
   await page.route('**/*',async route=>{
    const req=route.request(),u=new URL(req.url());if(u.origin!==origin&&u.origin!==publicOrigin)return route.abort();
    const headers={...await req.allHeaders(),...(u.origin===origin?{cookie:[x.owner,formCookie].filter(Boolean).join('; ')}:{})};
    let response=await x.run(u.host+u.pathname+u.search,{method:req.method(),headers,body:req.postDataBuffer()??undefined});
    if(req.method()==='POST'){lastSubmit=response.status;assert.equal(lastSubmit,303);response=await x.get(response.headers.get('location'));}
    const cookie=response.headers.get('set-cookie');if(cookie?.startsWith('__Host-reader-form='))formCookie=cookie.split(';')[0];
    await route.fulfill({status:response.status,headers:Object.fromEntries(response.headers),body:Buffer.from(await response.arrayBuffer())});
   });
   const activate=async target=>{
    const nav=page.waitForEvent('framenavigated',{predicate:f=>f===page.mainFrame()});
    if(width<=390)await target.tap();else{await target.focus();await page.keyboard.press('Enter');}
    await nav;await page.waitForLoadState();
   };
   await page.goto(origin+base);
   await activate(page.getByRole('button',{name:/Follow VisitNorthwood/}));assert.equal(lastSubmit,303);
   const first=page.getByRole('button',{name:/Save.*Repeated event.*2098-05-01.*10:00.*Sample hall/});
   assert.equal(await first.count(),1);await activate(first);assert.equal(lastSubmit,303);
   await page.goto(origin+'/reader/saved');
   const link=page.getByRole('link',{name:/Read on VisitNorthwood.*2098-05-01.*10:00.*Sample hall/});
   assert.equal(await link.getAttribute('href'),publicOrigin+'/articles/first-event');
   await activate(link);assert.equal(page.url(),publicOrigin+'/articles/first-event');
   assert.match(await page.locator('main').innerText(),/2098-05-01.*10:00/s);
   assert.equal((await x.send('article',{...item,editing:item.slug,subjectDate:'2098-07-01',startTime:'12:00'},editor)).status,303);await x.publish();
   await page.goto(origin+'/reader/saved');assert.equal(await page.getByRole('link',{name:/Read on VisitNorthwood.*2098-07-01.*12:00/}).count(),1);
   await page.goto(origin+'/reader');const reading=page.getByRole('link',{name:/Repeated event.*2098-07-01.*12:00.*Sample hall/});
   assert.equal(await reading.getAttribute('href'),publicOrigin+'/articles/first-event');
   await activate(reading);assert.equal(page.url(),publicOrigin+'/articles/first-event');
   const cancelled={...item,editing:item.slug,collection:'',subjectDate:'',startTime:'',timeZone:'',place:'',title:'Cancelled event',summary:'The organizer cancelled this event.'};
   assert.equal((await x.send('article',cancelled,editor)).status,303);await x.publish();
   await page.goto(origin+'/reader');assert.equal(await page.getByRole('link',{name:/Cancelled event/}).count(),1);
   await page.goto(origin+'/reader/saved');const cancel=page.getByRole('link',{name:/Read on VisitNorthwood.*Cancelled event/});
   assert.equal(await cancel.getAttribute('href'),publicOrigin+'/articles/first-event');
   await activate(cancel);assert.match(await page.locator('main').innerText(),/The organizer cancelled this event/);
   assert.equal((await x.send('hold',{slug:item.slug},editor)).status,303);await x.publish();await page.goto(origin+'/reader/saved');
   assert.equal(await page.getByRole('link',{name:/Read on VisitNorthwood/}).count(),0);
   assert.match(await page.locator('main').innerText(),/Article unavailable/);
   await page.goto(origin+'/reader');assert.equal(await page.getByRole('link',{name:/Cancelled event/}).count(),0);
   assert.equal(await page.getByRole('link',{name:/Repeated event.*2098-06-01/}).count(),1);
   assert.equal((await x.send('rollback',{version:original})).status,303);
   await page.goto(origin+'/reader/saved');assert.equal(await link.count(),1);
   await page.goto(origin+'/reader');assert.equal(await page.getByRole('link',{name:/Repeated event.*2098-05-01.*10:00/}).count(),1);
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
   assert.equal(x.portal.db.prepare('SELECT count(*) n FROM consumer_reader_choices').get().n,2);
  }finally{await context.close();}
 });
});
