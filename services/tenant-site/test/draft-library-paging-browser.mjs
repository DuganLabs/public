import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { launchBrowser } from '../../../tools/audit/visual-qa.mjs';
import { editorialFixture } from './_editorial-collections.mjs';
import { interceptRenewal } from './_renewal-navigation.mjs';
const {chromium}=createRequire(new URL('../../../tools/audit/package.json',import.meta.url))('playwright');

test('native draft-library navigation at narrow and wide viewports',async t=>{
  const browser=await launchBrowser(chromium);t.after(()=>browser.close());
  const x=await editorialFixture(t,'visitnorthwood'),owner='https://private.'+x.domain,editor=owner+'/publish/articles';
  for(let i=1;i<=10;i++){
    const profile={slug:'writer-'+i,title:'Writer '+i,summary:'Synthetic profile'};
    assert.equal((await x.send('author',profile,x.editor+'/articles/authors')).status,303);
    assert.equal((await x.article({slug:'note-'+i,title:'Repeated title',summary:'Synthetic note.',body:'First paragraph.\nSecond paragraph.',authorSlug:profile.slug,category:'General',source:'https://example.org/source',listing:'unlisted'})).status,303);
  }
  for(const width of [320,390,768,1440])for(const colorScheme of ['light','dark'])await t.test(width+'-'+colorScheme,async t=>{
    const touch=width<=390, context=await browser.newContext({offline:true,serviceWorkers:'block',javaScriptEnabled:false,hasTouch:touch,colorScheme,viewport:{width,height:900},reducedMotion:'reduce'});
    const [name,value]=x.owner.split('=');await context.addCookies([{url:owner,name,value,httpOnly:true,secure:true}]);
    try{
      const page=await context.newPage(),failures=[];page.setDefaultTimeout(5500);
      await interceptRenewal(page,x,{owner,failures},req=>x.worker.fetch(req,x.env));
      const activate=async link=>{const nav=page.waitForNavigation();if(touch)await link.tap();else{await link.focus();await page.keyboard.press('Enter');}await nav;};
      const fit=async()=>assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
      await page.goto(editor+'?list=all');
      await fit();
      await activate(page.getByRole('link',{name:'Next page',exact:true}));
      await page.getByText('9-10 of 10. Page 2 of 2.').waitFor();
      const selected=page.getByRole('link',{name:/Repeated title.*note-1$/});
      assert.equal(await selected.count(),1);
      await activate(selected);
      const byline=page.getByRole('combobox',{name:'Linked author (optional)'});
      assert.equal(await byline.inputValue(),'writer-1');
      assert.equal(await page.getByRole('combobox',{name:'Discovery',exact:true}).inputValue(),'unlisted');
      assert.ok(await byline.evaluate(el=>el.nextElementSibling?.matches('svg[aria-hidden=true]')));
      if(width===320)await page.evaluate(()=>document.documentElement.style.fontSize='200%');
      await fit();
      await activate(page.getByRole('link',{name:'Back to draft list',exact:true}));
      await page.getByText('9-10 of 10. Page 2 of 2.').waitFor();
      assert.deepEqual(failures,[]);
    }finally{await context.close();}
  });
});

test('editor retains native discovery choices, credit adjacency and skips unused collection fields',async t=>{
 const browser=await launchBrowser(chromium);t.after(()=>browser.close());
 const x=await editorialFixture(t,'boxsized'),owner='https://private.'+x.domain,editor=owner+'/publish/articles';
 assert.equal((await x.send('author',{slug:'writer',title:'Synthetic writer',summary:'Synthetic profile'},x.editor+'/articles/authors')).status,303);
 assert.equal((await x.send('category',{slug:'category',title:'Synthetic category',summary:'Synthetic profile'},x.editor+'/articles/categories')).status,303);
 assert.equal((await x.article({slug:'sample',title:'Synthetic article',summary:'Synthetic note.',body:'First paragraph.\nSecond paragraph.',authorSlug:'writer',categorySlug:'category',source:'https://example.org/source',listing:'unlisted'})).status,303);
 for(const [width,colorScheme,touch] of [[320,'dark',true],[1440,'light',false]])await t.test(width+'-'+colorScheme,async t=>{
  const context=await browser.newContext({viewport:{width,height:900},colorScheme,hasTouch:touch,offline:true,serviceWorkers:'block',javaScriptEnabled:false});t.after(()=>context.close());
  const [name,value]=x.owner.split('=');await context.addCookies([{url:owner,name,value,httpOnly:true,secure:true}]);
  const page=await context.newPage(),failures=[];await interceptRenewal(page,x,{owner,failures},req=>x.worker.fetch(req,x.env));
  assert.equal((await page.goto(editor+'?edit=sample')).status(),200);
  if(width===320)await page.evaluate(()=>document.documentElement.style.fontSize='200%');
  const byline=page.getByRole('combobox',{name:'Linked author (optional)'}), category=page.getByRole('combobox',{name:'Linked category (optional)'}), discovery=page.getByRole('combobox',{name:'Discovery',exact:true});
  assert.equal(await byline.inputValue(),'writer');assert.equal(await category.inputValue(),'category');
  assert.equal(await discovery.inputValue(),'unlisted');
  assert.deepEqual(await discovery.locator('option').evaluateAll(rows=>rows.map(r=>r.value)),['listed','unlisted']);
  for(const picker of [byline,category,discovery])assert.ok(await picker.evaluate(el=>el.tagName==='SELECT'&&el.nextElementSibling?.matches('svg[aria-hidden=true]')&&!el.nextElementSibling.nextElementSibling?.matches('svg')));
  if(width===1440){const first=await byline.boundingBox(),second=await category.boundingBox();assert.ok(Math.abs(first.y-second.y)<2&&second.x>first.x+first.width);}
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  assert.equal((await page.goto(editor)).status(),200);
  for(const label of ['Collection','Source date','Public venue or service area','End date','Start time','End time','Time zone for these times'])assert.equal(await page.getByLabel(label,{exact:true}).count(),0,label);
  assert.deepEqual(failures,[]);
 });
});
