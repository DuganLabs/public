import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { launchBrowser } from '../../../tools/audit/visual-qa.mjs';
import { interceptRenewal } from './_renewal-navigation.mjs';
import { setup, admin, apex, review, article } from './_archive-publication.mjs';
import { fingerprint } from './_compiled-worker.mjs';
import { trackDocument, observeJourney } from './_journeys.mjs';
import { layouts } from './_portfolio-evidence.mjs';
const {chromium}=createRequire(new URL('../../../tools/audit/package.json',import.meta.url))('playwright');

test('actual primary owner reviews synthetic scan by keyboard or touch without script; public scan remains independent',async t=>{
  const browser=await launchBrowser(chromium);t.after(()=>browser.close());
  const selected=process.env.TENANT_JOURNEY==='warrenmd';
  const artifact=selected?fingerprint():null;
  if(selected)assert.equal(artifact.sha256,process.env.TENANT_WORKER_SHA256);
  const cases=selected?layouts.map(({width,colorScheme})=>[width,colorScheme,width<768]):[[320,'dark',true],[1440,'light',false]];
  for(const [width,colorScheme,hasTouch] of cases)await t.test(width+'-'+colorScheme,async t=>{
    const x=await setup(t);if(selected)x.worker=trackDocument(x.worker,artifact.sha256,'warrenmd');const owner='https://'+admin,publicOrigin='https://'+apex;
    const options={offline:true,serviceWorkers:'block',javaScriptEnabled:false,bypassCSP:false,colorScheme,hasTouch,viewport:{width,height:900}};
    const context=await browser.newContext(options),publicContext=await browser.newContext(options);
    const [name,value]=x.owner.split('=');await context.addCookies([{url:owner,name,value,httpOnly:true,secure:true}]);
    try{
      const page=await context.newPage(),reader=await publicContext.newPage(),failures=[],posts=[];
      const capture=observeJourney(t,reader,x.worker);
      await interceptRenewal(page,x,{owner,failures},async(req)=>{if(req.method==='POST')posts.push(req.url);return x.worker.fetch(req,x.env);});
      await interceptRenewal(reader,x,{owner:publicOrigin,failures},async req=>{assert.equal(req.method,'GET');assert.ok(!req.headers.get('cookie')?.includes(name+'='));return x.worker.fetch(req,x.env);});
      const response=await page.goto(owner+review);assert.equal(response.status(),200);
      const figure=page.locator('figure[data-bn="document-figure"]'),image=figure.locator('img');assert.equal(await figure.count(),1);await image.waitFor();await image.evaluate(img=>img.decode());assert.equal(await image.evaluate(img=>img.naturalWidth),480);
      const summary=figure.locator('summary');assert.equal(await summary.locator('svg use[href="#bn-icon-down"]').count(),1);assert.ok((await summary.boundingBox()).height>=44);
      if(hasTouch)await summary.tap();else{await summary.focus();await page.keyboard.press('Enter');}
      assert.equal(await figure.getByText('Synthetic shapes only.',{exact:false}).isVisible(),true);
      const publish=page.getByRole('button',{name:/Publish scan/});assert.ok((await publish.boundingBox()).height>=44);
      if(hasTouch)await Promise.all([page.waitForURL(owner+'/archive'),publish.tap()]);else{await publish.focus();await Promise.all([page.waitForURL(owner+'/archive'),page.keyboard.press('Enter')]);}
      assert.equal(posts.length,1);assert.deepEqual(x.rows(),['release']);
      const publicPage=await reader.goto(publicOrigin+article);assert.equal(publicPage.status(),200);
      const publicImage=reader.locator('figure[data-bn="document-figure"] img');await publicImage.evaluate(img=>img.decode());assert.equal(await publicImage.evaluate(img=>img.naturalWidth),480);
      assert.equal(await reader.getByRole('link',{name:'View full size - Synthetic composition'}).count() || await reader.getByRole('link',{name:/View full size.*Synthetic composition/}).count(),1);
      await page.goto(owner+review);const withdraw=page.getByRole('button',{name:/Withdraw scan/});
      if(hasTouch)await Promise.all([page.waitForURL(owner+'/archive'),withdraw.tap()]);else{await withdraw.focus();await Promise.all([page.waitForURL(owner+'/archive'),page.keyboard.press('Enter')]);}
      assert.equal(posts.length,2);assert.deepEqual(x.rows(),['release','withdraw']);
      await reader.reload();assert.equal(await publicImage.count(),0);assert.equal(await reader.getByRole('link',{name:'View source'}).isVisible(),true);await capture();assert.deepEqual(failures,[]);
    }finally{await context.close();await publicContext.close();}
  });
});
