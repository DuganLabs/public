import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { launchBrowser } from '../../../tools/audit/visual-qa.mjs';
import { bnPickerSource } from '../../../libs/basenative/src/picker.js';
import { editorialFixture,story } from './_editorial-collections.mjs';
import { interceptRenewal } from './_renewal-navigation.mjs';
import { CMP_COOKIE_NAME,encodeConsentCookieValue } from '@duganlabs/greenput/cmp';
const {chromium}=createRequire(new URL('../../../tools/audit/package.json',import.meta.url))('playwright');
const draft={slug:'event',title:'Synthetic workshop',author:'Plain author',category:'Example category',summary:'Private example summary',body:'Two paragraphs.\n\nSecond paragraph.',collection:'event',subjectDate:'2096-02-28',endDate:'2096-03-01',startTime:'20:00',endTime:'01:00',timeZone:'UTC',place:'Example hall',source:'https://example.org/event',release:'2096-02-28T23:45',authorSlug:'writer-01'};
const assertSprite=async page=>{assert.equal(await page.locator('svg[data-bn="icon-sprite"]').count(),1);assert.ok(await page.evaluate(()=>{const ids=[...document.querySelectorAll('svg[data-bn="icon-sprite"] symbol')].map(el=>el.id);return ids.length===new Set(ids).size&&['bn-icon-down','bn-icon-check','bn-icon-calendar'].every(id=>ids.includes(id));}));};
async function ownerDraft(t){
  const site=await editorialFixture(t);const authorPath=site.editor+'/articles/authors';
  for(let i=1;i<=19;i++){const id=String(i).padStart(2,'0');const title='Writer '+id+(i===19?' with a deliberately long public profile label':'');assert.equal((await site.send('author',{slug:'writer-'+id,title,summary:'Synthetic biography summary'},authorPath)).status,303);}
  assert.equal((await site.article(draft)).status,303);return site;
}
async function policy(response){
  const body=await response.clone().text();const scripts=[...body.matchAll(/<script nonce="([^"]+)" data-bn-picker-runtime>([\s\S]*?)<\/script>/g)];
  assert.equal(scripts.length,1);assert.equal(scripts[0][2],bnPickerSource());assert.ok(response.headers.get('content-security-policy').includes("'nonce-"+scripts[0][1]+"'"));
  assert.equal((body.match(/data-bn="icon-sprite"/g)??[]).length,1);assert.doesNotMatch(body,/BN_DIRECTORY_NONCE/);
}

test('actual editorial private forms and generated category lists use the nonce-bound shared picker; previews remain inert',async t=>{
  const site=await ownerDraft(t);const editor=await site.get(site.editor+'/articles?edit=event');assert.equal(editor.status,200);await policy(editor);
  const preview=await site.get('private.'+site.domain+'/preview/articles/event');assert.equal(preview.status,200);assert.doesNotMatch(await preview.text(),/data-bn-picker-runtime|<script|<form/);
  const profile=await site.get(site.editor+'/articles/authors?edit=writer-01');assert.equal(profile.status,200);assert.doesNotMatch(await profile.text(),/data-bn-picker-runtime/);
  const x=await editorialFixture(t,'boxsized');for(const article of [{...story,collection:'',place:'',slug:'a',title:'Sample one',category:'A'},{...story,collection:'',place:'',slug:'b',title:'Sample two',category:'B'}]) assert.equal((await x.article(article)).status,303);
  assert.doesNotMatch(await(await x.run(x.domain)).text(),/data-bn-picker-runtime/);await x.publish();await x.launch();const index=await x.run(x.domain+'/articles');assert.equal(index.status,200);await policy(index);
  const body=await(await x.run(x.domain+'/articles/a')).text();assert.doesNotMatch(body,/data-bn-picker-runtime/);
});

test('actual protected editorial editor uses keyboard and touch with pending and committed native values',async t=>{
  const browser=await launchBrowser(chromium);t.after(()=>browser.close());
  for(const [width,scheme,touch] of [[320,'light',true],[390,'dark',true],[1440,'light',false],[768,'dark',false]]) await t.test(width+'-'+scheme,async t=>{
    const x=await ownerDraft(t),origin='https://private.'+x.domain, url=origin+'/publish/articles?edit=event';
    const context=await browser.newContext({offline:true,serviceWorkers:'block',bypassCSP:false,hasTouch:touch,viewport:{width,height:840},colorScheme:scheme});
    const [name,value]=x.owner.split('=');await context.addCookies([{url:origin,name,value,httpOnly:true,secure:true}]);
    try{
      const page=await context.newPage(),failures=[],posts=[];page.setDefaultTimeout(5000);
      await interceptRenewal(page,x,{owner:origin,failures},async(req,u)=>{if(req.method==='POST')posts.push(await req.clone().text());return x.worker.fetch(req,x.env);});
      await page.goto(url);await assertSprite(page);
      if(width===320){await page.evaluate(()=>document.documentElement.style.fontSize='200%');assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),JSON.stringify(await page.evaluate(()=>[...document.querySelectorAll('body *')].map(e=>({tag:e.tagName,cl:e.className?.baseVal??e.className,id:e.id,rect:e.getBoundingClientRect().toJSON()})).filter(e=>e.rect.width&&e.rect.right>innerWidth+1).slice(0,18))));}
      const byline=page.locator('select[name="authorSlug"]');
      const bylineTrigger=page.getByRole('combobox',{name:'Linked author (optional)'}),list=page.getByRole('listbox',{name:'Linked author (optional)'});
      assert.equal(await byline.inputValue(),'writer-01');assert.equal(await bylineTrigger.getAttribute('aria-expanded'),'false');assert.equal(await byline.evaluate(el=>el.parentElement.querySelectorAll(':scope > svg').length),1);
      await byline.evaluate(el=>{window.__changes=0;el.addEventListener('change',()=>window.__changes++);});
      const type=async()=>{await bylineTrigger.focus();await page.keyboard.type('Writer 19');await list.waitFor();};
      await type();let active=list.locator('[data-active]');assert.match(await active.getAttribute('aria-label'),/Writer 19.*writer-19/);
      assert.ok(await active.evaluate(el=>{const r=el.getBoundingClientRect(),b=el.closest('[role="listbox"]').getBoundingClientRect();return r.top>=b.top-1&&r.bottom<=b.bottom+1;}));
      assert.equal(await active.locator('[data-option-label]').getAttribute('data-option-label'),'stack');
      assert.equal(await list.getByRole('option',{name:'Writer 01 (writer-01)'}).locator('[data-option-label]').getAttribute('data-option-label'),'inline');
      assert.equal(await byline.inputValue(),'writer-01');await page.keyboard.press('Escape');assert.equal(await list.count(),0);assert.equal(await byline.inputValue(),'writer-01');
      assert.equal(await page.evaluate(()=>window.__changes),0);await type();if(touch)await list.getByRole('option',{name:/Writer 19.*writer-19/}).tap();else await page.keyboard.press('Enter');
      assert.equal(await byline.inputValue(),'writer-19');assert.equal(await page.evaluate(()=>window.__changes),1);assert.equal(posts.length,0);
      const discovery=page.getByRole('combobox',{name:'Discovery'});await discovery.press('Alt+ArrowDown');await page.keyboard.press('ArrowDown');await page.keyboard.press('Escape');assert.equal(await page.locator('select[name="listing"]').inputValue(),'listed');
      const release=page.getByRole('button',{name:'Earliest release in UTC'}),time=page.getByRole('button',{name:'Start time'}),end=page.getByRole('button',{name:'End date'});
      for(const control of [release,time,end]){assert.equal(await control.getAttribute('aria-expanded'),null);assert.equal(await control.getAttribute('aria-haspopup'),'dialog');}
      await time.press('Alt+ArrowDown');let dialog=page.getByRole('dialog',{name:'Start time'});await dialog.waitFor();assert.equal(await time.getAttribute('aria-controls'),await dialog.getAttribute('id'));await page.keyboard.press('Escape');assert.equal(await page.locator('input[name="startTime"]').inputValue(),'20:00');
      await end.press('Alt+ArrowDown');dialog=page.getByRole('dialog',{name:'End date'});await dialog.waitFor();await dialog.getByRole('button',{name:'Cancel'}).click();assert.equal(await page.locator('input[name="endDate"]').inputValue(),'2096-03-01');
      await release.press('Alt+ArrowDown');dialog=page.getByRole('dialog',{name:'Earliest release in UTC'});await dialog.waitFor();
      if(width===320){await page.setViewportSize({width:568,height:320});await page.waitForFunction(()=>{const active=document.activeElement, panel=active?.closest('[role=dialog]');if(!panel)return false;const a=active.getBoundingClientRect(),p=panel.getBoundingClientRect();return a.top>=p.top-1&&a.bottom<=p.bottom+1&&p.left>=-1&&p.right<=innerWidth+1&&p.bottom<=innerHeight+1;});await page.setViewportSize({width,height:840});}
      if(touch)await dialog.locator('[data-day="2096-02-29"]').tap();else{await page.keyboard.press('ArrowRight');await page.keyboard.press('Enter');}
      await dialog.getByRole('button',{name:'Apply'}).click();assert.equal(await page.locator('input[name="release"]').inputValue(),'2096-02-29T23:45');assert.equal(await release.getAttribute('aria-expanded'),null);
      const values=await page.locator('form[aria-label="Article"]').evaluate(el=>Object.fromEntries(new FormData(el)));await page.emulateMedia({colorScheme:scheme==='light'?'dark':'light'});assert.deepEqual(await page.locator('form[aria-label="Article"]').evaluate(el=>Object.fromEntries(new FormData(el))),values);
      await Promise.all([page.waitForURL(origin+'/publish/articles?result=article&edit=event'),page.getByRole('button',{name:'Save article'}).click()]);
      assert.equal(posts.length,1);const saved=await page.locator('form[aria-label="Article"]').evaluate(el=>Object.fromEntries(new FormData(el)));for(const field of ['authorSlug','listing','release','body','summary','place','source'])assert.equal(saved[field],values[field]);
      assert.deepEqual(failures,[]);
    }finally{await context.close();}
  });
  await t.test('script-free native editor',async t=>{
    const x=await ownerDraft(t),origin='https://private.'+x.domain;const context=await browser.newContext({offline:true,serviceWorkers:'block',javaScriptEnabled:false,viewport:{width:320,height:768}});
    const [name,value]=x.owner.split('=');await context.addCookies([{url:origin,name,value,httpOnly:true,secure:true}]);
    try{const page=await context.newPage(),failures=[];await interceptRenewal(page,x,{owner:origin,failures},(req)=>x.worker.fetch(req,x.env));await page.goto(origin+'/publish/articles?edit=event');
      const byline=page.getByRole('combobox',{name:'Linked author (optional)'});assert.equal(await byline.getAttribute('data-bn-picker-control'),null);await byline.selectOption('writer-19');
      await page.locator('input[name="release"]').fill('2096-02-29T23:45');await Promise.all([page.waitForURL(origin+'/publish/articles?result=article&edit=event'),page.getByRole('button',{name:'Save article'}).click()]);
      assert.equal(await byline.inputValue(),'writer-19');assert.equal(await page.locator('input[name="release"]').inputValue(),'2096-02-29T23:45');assert.deepEqual(failures,[]);
    }finally{await context.close();}
  });
});

test('generated public category picker filters only local released listing text; Escape and reset preserve native selection',async t=>{
  const browser=await launchBrowser(chromium);t.after(()=>browser.close());
  for(const [siteId,path] of [['visitnorthwood','/directory'],['boxsized','/articles']]) for(const [width,scheme,touch] of [[390,'dark',true],[1440,'light',false]])await t.test(siteId+'-'+width,async t=>{
    const x=await editorialFixture(t,siteId);const base=siteId==='visitnorthwood'?story:{...story,collection:'',place:''};
    for(const item of [{...base,slug:'first',title:'Cafe',category:'Food'},{...base,slug:'second',title:'Workshop',category:'Retail'}])assert.equal((await x.article(item)).status,303);await x.publish();await x.launch();
    const context=await browser.newContext({offline:true,serviceWorkers:'block',bypassCSP:false,hasTouch:touch,viewport:{width,height:800},colorScheme:scheme});const requests=[];
    try{await context.addCookies([{url:x.origin,name:CMP_COOKIE_NAME,value:encodeConsentCookieValue({}),secure:true}]);await context.route('**/*',async route=>{const req=route.request(),url=new URL(req.url());requests.push(url.href);assert.equal(url.origin,x.origin);assert.equal(url.search,'');assert.equal(req.method(),'GET');const response=await x.worker.fetch(new Request(url,{headers:await req.allHeaders()}),x.env);return route.fulfill({status:response.status,headers:Object.fromEntries(response.headers),body:Buffer.from(await response.arrayBuffer())});});
      const page=await context.newPage();await page.goto(x.origin+path);await assertSprite(page);
      const category=page.locator('[data-bn="filterable-list"] select');
      const trigger=page.getByRole('combobox',{name:'Category'}),panel=page.getByRole('listbox',{name:'Category'});
      const open=async()=>{if(touch)await trigger.tap();else await trigger.press('Alt+ArrowDown');await panel.waitFor();};
      await open();assert.equal(await trigger.getAttribute('aria-expanded'),'true');await page.keyboard.press('ArrowDown');await page.keyboard.press('Escape');assert.equal(await category.inputValue(),'');assert.equal(await panel.count(),0);
      assert.equal(await page.locator('[data-bn="filterable-list"] li:visible').count(),2);
      await open();if(touch)await panel.getByRole('option',{name:'Retail'}).tap();else{await page.keyboard.type('Retail');await page.keyboard.press('Enter');}
      assert.equal(await category.inputValue(),'Retail');await open();const selected=panel.getByRole('option',{name:'Retail'});assert.equal(await selected.getAttribute('aria-selected'),'true');assert.equal(await selected.locator('svg use[href="#bn-icon-check"]').count(),1);await page.keyboard.press('Escape');assert.equal(await category.evaluate(el=>el.parentElement.querySelectorAll(':scope > svg').length),1);assert.equal(await page.locator('[data-bn="filterable-list"] li:visible').count(),1);assert.match(await page.locator('[data-bn="filterable-list"] li:visible').textContent(),/Workshop/);
      const reset=page.getByRole('button',{name:'Clear filters'});if(touch)await reset.tap();else await reset.click();assert.equal(await category.inputValue(),'');assert.equal(await page.locator('[data-bn="filterable-list"] li:visible').count(),2);assert.equal(await page.evaluate(()=>localStorage.length+sessionStorage.length),0);assert.ok(requests.every(value=>!new URL(value).search));
    }finally{await context.close();}
  });
});
