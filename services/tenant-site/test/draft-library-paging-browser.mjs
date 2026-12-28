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
