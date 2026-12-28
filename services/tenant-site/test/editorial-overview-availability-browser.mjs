import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { launchBrowser } from '../../../tools/audit/visual-qa.mjs';
import { articleOverviewFixture, boundary } from './_editorial-overview.mjs';
const {chromium}=createRequire(new URL('../../../tools/audit/package.json',import.meta.url))('playwright');

test('verified article overview is read-only and opens the protected editor through keyboard or touch',async t=>{
  t.mock.method(Date,'now',()=>boundary-120000);const x=await articleOverviewFixture(t);await x.launch();
  const browser=await launchBrowser(chromium);t.after(()=>browser.close());const admin='https://'+x.admin,owner='https://private.'+x.domain;
  for(const width of [320,390,768,1440])for(const colorScheme of ['light','dark'])await t.test(width+'-'+colorScheme,async()=>{
    const touch=width<=390,context=await browser.newContext({offline:true,serviceWorkers:'block',bypassCSP:false,javaScriptEnabled:false,hasTouch:touch,colorScheme,viewport:{width,height:900}});
    const [name,value]=x.owner.split('=');await context.addCookies([admin,owner].map(url=>({url,name,value,secure:true,httpOnly:true})));
    const blocked=[];try{
      await context.route('**/*',async route=>{const req=route.request(),url=new URL(req.url());if(req.method()!=='GET'||![admin,owner].includes(url.origin)){blocked.push(req.url());return route.abort();}const res=await x.worker.fetch(new Request(url,{headers:await req.allHeaders()}),x.env);return route.fulfill({status:res.status,headers:Object.fromEntries(res.headers),body:Buffer.from(await res.arrayBuffer())});});
      const page=await context.newPage();const before=x.db.prepare('SELECT total_changes() AS count').get().count;
      const response=await page.goto(admin+'/overview');assert.equal(response.status(),200);
      const group=page.getByRole('list',{name:'Article availability'});assert.ok(await group.getByText('Readable now').isVisible());assert.ok(await group.getByText('2099-05-17 09:30 UTC').isVisible());assert.equal(await group.getByText('2 articles',{exact:true}).count(),2);assert.equal(await group.getByText('Private synthetic article').count(),0);
      const manage=page.getByRole('link',{name:'Manage articles'});assert.equal(await manage.getAttribute('href'),owner+'/publish/articles');assert.ok((await manage.boundingBox()).height>=44);assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
      if(touch)await manage.tap();else{await manage.focus();assert.ok(await manage.evaluate(el=>el===document.activeElement&&el.matches(':focus-visible')));await page.keyboard.press('Enter');}
      await page.waitForURL(owner+'/publish/articles');assert.equal(await page.getByRole('heading',{name:'Articles',exact:true}).count(),1);assert.equal(x.db.prepare('SELECT total_changes() AS count').get().count,before);assert.deepEqual(blocked,[]);
    }finally{await context.close();}
  });
});
