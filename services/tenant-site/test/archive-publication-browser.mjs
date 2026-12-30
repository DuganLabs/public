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

test('owner compares conflicting sources, corrects the linked draft, publishes and separately approves the scan',async t=>{
  const browser=await launchBrowser(chromium);t.after(()=>browser.close());
  for(const [width,colorScheme,touch] of [[320,'dark',true],[1440,'light',false]])await t.test(width+'-'+colorScheme,async t=>{
    const kind=touch?'map':'photograph'; const x=await setup(t,{source:'https://example.org/conflicting-source',kind});
    const owner='https://'+admin,editor='https://private.'+apex,publicOrigin='https://'+apex;
    const context=await browser.newContext({viewport:{width,height:900},colorScheme,hasTouch:touch,offline:true,serviceWorkers:'block',javaScriptEnabled:false,bypassCSP:false});
    t.after(()=>context.close());
    const [name,value]=x.owner.split('=');
    await context.addCookies([owner,editor].map(url=>({url,name,value,httpOnly:true,secure:true})));
    const page=await context.newPage(),failures=[];
    await interceptRenewal(page,x,{owner:[owner,editor],failures},async(req)=>x.worker.fetch(req,x.env));
    const activate=async control=>{const nav=page.waitForNavigation();if(touch)await control.tap();else{await control.focus();await page.keyboard.press('Enter');}await nav;};
    assert.equal((await page.goto(owner+'/archive')).status(),200);
    assert.ok(await page.getByText('https://example.org/conflicting-source',{exact:true}).isVisible());
    assert.ok(await page.getByText('https://example.org/sample',{exact:true}).isVisible());
    assert.equal(await page.getByRole('button',{name:/Publish scan/}).count(),0);
    await activate(page.getByRole('link',{name:/Check source link/}));
    assert.match(page.url(),/\/publish\/articles\?edit=sample#source$/);
    const source=page.getByLabel('Source URL',{exact:true});assert.equal(await source.inputValue(),'https://example.org/conflicting-source');
    await source.fill(x.media.item.source);
    await activate(page.getByRole('button',{name:'Save article',exact:true}));
    assert.doesNotMatch(await x.publicText(),/archive\/media/);
    assert.equal((await page.goto(editor+'/publish')).status(),200);
    await activate(page.getByRole('button',{name:/Publish revision/}));
    assert.doesNotMatch(await x.publicText(),/archive\/media/);
    assert.equal((await page.goto(owner+'/archive/review/sample')).status(),200);
    await activate(page.getByRole('button',{name:/Publish scan/}));
    assert.deepEqual(x.rows(),['release']);
    const image=(await x.publicText()).match(/<img src="(\/archive\/media\/[^"]+)"/)?.[1];assert.ok(image);
    assert.equal((await x.run(apex+image)).status,200);
    assert.match(await x.publicText('/archive/'+kind+'s'),/Synthetic composition/);
    const reader=await context.newPage();await reader.bringToFront();await interceptRenewal(reader,x,{owner:publicOrigin,failures},req=>x.worker.fetch(req,x.env));
    assert.equal((await reader.goto(publicOrigin+article)).status(),200);
    const sourceLink=reader.getByRole('link',{name:'View source'});assert.equal(await sourceLink.getAttribute('href'),x.media.item.source);
    for(let step=0;step<30&&!await sourceLink.evaluate(el=>el===document.activeElement);step++)await reader.keyboard.press('Tab');
    assert.ok(await sourceLink.evaluate(el=>el===document.activeElement),JSON.stringify(await reader.evaluate(()=>({active:document.activeElement.outerHTML.slice(0,300),scroll:scrollY}))));
    const inView=()=>sourceLink.evaluate(el=>{const r=el.getBoundingClientRect(),top=Math.max(0,document.querySelector('header').getBoundingClientRect().bottom);return el===document.activeElement&&r.top>=top-1&&r.bottom<=innerHeight+1;});
    for(let retry=0;retry<30&&!await inView();retry++)await new Promise(done=>setTimeout(done,50));
    assert.ok(await inView(),'native source link must retain visible focus above the header');
    assert.equal((await x.send('rollback',{version:x.version})).status,303);
    assert.equal((await x.run(apex+image)).status,404);
    assert.match(await x.publicText(),/https:\/\/example.org\/conflicting-source/);
    assert.deepEqual(failures,[]);
  });
});
