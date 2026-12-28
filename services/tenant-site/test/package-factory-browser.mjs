import assert from 'node:assert/strict';
import test from 'node:test';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { launchBrowser } from '../../../tools/audit/visual-qa.mjs';
import { createTenantSiteWorker } from '../src/index.js';
import { renderSitePage, validateSiteManifest, signOwnerSession, OWNER_SESSION_COOKIE } from '@duganlabs/basenative';
import { packageGuides } from '../../../libs/basenative/src/package-guides.js';
import { componentExample } from '../../../libs/basenative/src/component-examples.js';
import { builderStarter } from '../../../libs/basenative/src/catalog.js';
import factories from '../../../libs/basenative/src/framework-factories.generated.json' with { type: 'json' };

const {chromium}=createRequire(new URL('../../../tools/audit/package.json',import.meta.url))('playwright');
const docs='https://docs.basenative.com', starter='https://starter.example.test';
const env={GREENPUT_DOCS_ENABLED:'true',OWNER_AUTH_SECRET:'synthetic-package-docs',OWNER_EMAILS:'owner@example.test',
  DB:{prepare(){assert.fail('Unexpected database access')}},LEADS:{fetch(){assert.fail('Unexpected data call')}}};
const cookie=OWNER_SESSION_COOKIE+'='+await signOwnerSession('owner@example.test',env.OWNER_AUTH_SECRET);
const worker=process.env.TENANT_WORKER_PATH?(await import(pathToFileURL(process.env.TENANT_WORKER_PATH).href)).default:createTenantSiteWorker();
function starterDocument(recipe){
  const manifest={siteId:'example',siteName:'Example',schemaVersion:1,
    brand:{mark:'example',primary:'#003366',description:'Synthetic documentation starter'},
    pages:[{path:'/',template:'LandingPage',meta:{title:'Example'},sections:[{...recipe,id:'articles'}]}]};
  assert.deepEqual(validateSiteManifest(manifest).errors,[]);
  return renderSitePage(manifest);
}
test('guides and all 52 factory references are selectable and navigable without scripts at phone and desktop widths',async t=>{
  const browser=await launchBrowser(chromium);t.after(()=>browser.close());
  for(const [width,theme] of [[320,'dark'],[1440,'light']])await t.test(width+'-'+theme,async t=>{
    const touch=width===320, page=await browser.newPage({viewport:{width,height:900},colorScheme:theme,
      javaScriptEnabled:false,offline:true,bypassCSP:false,serviceWorkers:'block',hasTouch:touch,reducedMotion:'reduce'});
    t.after(()=>page.close());page.setDefaultTimeout(5000);
    const session=await page.context().newCDPSession(page);
    if(touch)await session.send('Page.setFontSizes',{fontSizes:{standard:32,fixed:32}});
    let requests=0, copiedPage;
    const blocked=[];
    await page.route('**/*',async route=>{
      const req=route.request(),url=new URL(req.url());
      if(req.method()!=='GET'||![docs,starter].includes(url.origin)){blocked.push(req.url());return route.abort()}
      if(req.resourceType()!=='other')requests++;
      if(url.origin===starter){
        if(url.pathname==='/own-guide')return route.fulfill({status:200,contentType:'text/html',body:'<h1>Own guide</h1>'});
        if(url.pathname!=='/')return route.fulfill({status:404,body:''});
        return route.fulfill({status:200,headers:copiedPage.headers,body:copiedPage.html});
      }
      const response=await worker.fetch(new Request(req.url(),{headers:url.pathname==='/playground'?{cookie}:{}}),env);
      return route.fulfill({status:response.status,headers:Object.fromEntries(response.headers),body:Buffer.from(await response.arrayBuffer())});
    });
    const activate=async locator=>touch?locator.tap():locator.press('Enter');
    const fit=async label=>{
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),label+' no horizontal overflow');
      if(touch)assert.equal(await page.evaluate(()=>getComputedStyle(document.documentElement).fontSize),'32px',label);
    };
    const selected=async (id,code,runTarget)=>{
      const toggle=page.locator('summary').filter({hasText:'Select JavaScript for copying'});
      await page.evaluate(()=>document.fonts.ready);
      const before=requests;
      await activate(toggle);
      const field=page.locator('#'+id);
      if(touch)await field.tap();else await page.keyboard.press('Tab');
      assert.ok(await field.evaluate(e=>document.activeElement===e&&e.readOnly&&e.form===null&&!e.name));
      await page.keyboard.press('ControlOrMeta+a');
      assert.equal(await field.evaluate(e=>e.value.slice(e.selectionStart,e.selectionEnd)),code);
      const run=page.getByRole('link',{name:'How to run'});
      if(touch)await run.tap();else {await page.keyboard.press('Tab');assert.ok(await run.evaluate(e=>e===document.activeElement));await page.keyboard.press('Enter')}
      await page.locator('#'+runTarget+':focus').waitFor();
      assert.equal(requests,before,'source selection and run instructions must not request');
      await fit(id);
    };
    for(const guide of packageGuides){
      const response=await page.goto(docs+'/packages/'+guide.slug);assert.equal(response.status(),200);
      assert.match(response.headers()['content-security-policy'],/script-src 'none'/);
      await selected('guide-js',guide.code,'run');
      if(guide.slug==='components'){
        const link=page.getByRole('link',{name:'Button reference'});
        await activate(link);await page.waitForURL(docs+'/components/button');
        await page.getByRole('heading',{name:'Button',exact:true}).waitFor();
      }
    }
    for(const item of factories){
      const response=await page.goto(docs+'/components/'+item.slug);assert.equal(response.status(),200,item.slug);
      assert.match(response.headers()['content-security-policy'],/script-src 'none'/);
      await selected('factory-js',componentExample(item),'run');
      const disclosure=page.locator('summary').filter({hasText:'Inputs and variants'});
      const before=requests;
      await activate(disclosure);
      const list=page.getByRole('group',{name:item.title+' inputs'}).or(page.locator('[aria-label="'+item.title+' inputs"]'));
      const region=page.locator('summary').filter({hasText:'Inputs and variants'}).locator('xpath=..');
      assert.ok(await region.evaluate(e=>e.open),item.slug);
      assert.ok(await list.isVisible(),item.slug);
      assert.ok(await list.evaluate(e=>[...e.querySelectorAll('code')].every(n=>n.scrollWidth<=n.clientWidth+1 || getComputedStyle(n).display==='inline')),item.slug);
      assert.equal(requests,before,item.slug+' disclosure does not request');
      await fit(item.slug);
    }
    for(const [path,directory,title,working] of [
      ['/packages/not-found','/packages','Package guides','Run the Button tutorial'],
      ['/components/not-found','/components','Components','Button reference'],
    ]){
      const response=await page.goto(docs+path);assert.equal(response.status(),404);
      assert.match(response.headers()['x-robots-tag'],/noindex/);
      const main=page.getByRole('main');
      const links=main.getByRole('link');
      assert.equal(await links.first().getAttribute('href'),directory);
      await activate(main.getByRole('link',{name:working}));
      await page.getByRole('heading',{name:path.startsWith('/packages')?'Guard a busy button':'Button',exact:true}).waitFor();
      await fit(title);
    }
    // The exact two article-list recipes are copied from the owner-only
    // synthetic preview and rendered by the actual package on another origin.
    for(const variant of ['plain','dated']){
      await page.goto(docs+'/playground?example=article-list&variant='+variant);
      const toggle=page.locator('summary').filter({hasText:'Select JSON for copying'});
      await activate(toggle);const field=page.locator('#section-json');
      if(touch)await field.tap();else await page.keyboard.press('Tab');
      await page.keyboard.press('ControlOrMeta+a');
      const recipe=JSON.parse(await field.evaluate(e=>e.value.slice(e.selectionStart,e.selectionEnd)));
      copiedPage=starterDocument(recipe);
      await page.goto(starter+'/');
      await activate(page.getByRole('link',{name:'Build a page'}));
      await page.waitForURL(docs+'/#tutorial');
      await page.locator('h2#tutorial:focus').waitFor();
      await selected('starter-js',builderStarter,'starter-run');
      recipe.props.items[0].href='/own-guide';
      copiedPage=starterDocument(recipe);
      await page.goto(starter+'/');await activate(page.getByRole('link',{name:'Build a page'}));
      await page.waitForURL(starter+'/own-guide');
      await page.getByRole('heading',{name:'Own guide'}).waitFor();
    }
    assert.deepEqual(blocked,[]);
  });
});
