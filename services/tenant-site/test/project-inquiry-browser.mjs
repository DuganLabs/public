import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { launchBrowser } from '../../../tools/audit/visual-qa.mjs';
import { inquiryFixture } from './_project-inquiry.mjs';
import { fingerprint } from './_compiled-worker.mjs';
import { trackDocument, observeJourney } from './_journeys.mjs';
import { layouts } from './_portfolio-evidence.mjs';
import { interceptRenewal } from './_renewal-navigation.mjs';
const {chromium}=createRequire(new URL('../../../tools/audit/package.json',import.meta.url))('playwright');

test('compiled inquiry and owner review retain native form access in both themes and all target widths', async t => {
  const selected = process.env.TENANT_JOURNEY === 'warrendugan';
  const artifact = selected ? fingerprint() : null;
  if (selected) assert.equal(artifact.sha256,process.env.TENANT_WORKER_SHA256);
  const matrix = selected ? layouts : [320,390,768,1440].flatMap(width=>['light','dark'].map(colorScheme=>({width,colorScheme})));
  const browser=await launchBrowser(chromium); t.after(()=>browser.close());
  for(const {width,colorScheme} of matrix) await t.test(`${width}-${colorScheme}`,async t=>{
    const {x,open}=await inquiryFixture(t);
    assert.equal((await (await open())()).status,201);
    const worker=selected?trackDocument(x.worker,artifact.sha256,'warrendugan'):x.worker;
    const blocked=[];
    const context=await browser.newContext({viewport:{width,height:880},colorScheme,hasTouch:true,offline:true,javaScriptEnabled:false,serviceWorkers:'block'});
    t.after(()=>context.close());
    await context.route('**/*',async route=>{
      const u=new URL(route.request().url());
      const asset = /^\/favicon(?:\.ico|\.svg|-(?:light|dark)\.png)$/.test(u.pathname) || u.pathname==='/apple-touch-icon.png' || /^\/_bn\/fonts\/[a-z-]+\.woff2$/.test(u.pathname);
      if(route.request().method()!=='GET' || u.search || !['warrendugan.com','admin.warrendugan.com'].includes(u.hostname) || !(['/inquiries','/inquiries/sample'].includes(u.pathname)||asset)) { blocked.push(route.request().resourceType()); return route.abort(); }
      const response=await worker.fetch(new Request(u,{headers:u.hostname.startsWith('admin.')?{cookie:x.owner}:{}}),x.env);
      await route.fulfill({status:response.status,headers:Object.fromEntries(response.headers),body:Buffer.from(await response.arrayBuffer())});
    });
    const page=await context.newPage();
    const capture=observeJourney(t,page,worker);
    assert.equal((await page.goto('https://warrendugan.com/inquiries/sample')).status(),200);
    const email=page.getByLabel('Email address',{exact:true}), question=page.getByLabel('Your question',{exact:true});
    const consent=page.getByRole('checkbox');
    await email.focus(); await page.keyboard.type('fixture@example.org');
    await page.keyboard.press('Tab'); assert.equal(await question.evaluate(el=>el===document.activeElement),true);
    await page.keyboard.type('Synthetic question.');
    await consent.tap(); assert.equal(await consent.isChecked(),true);
    assert.equal(await page.getByRole('button',{name:'Submit for review'}).isVisible(),true);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    if(selected) { await page.reload(); await capture(); }
    assert.equal((await page.goto('https://admin.warrendugan.com/inquiries')).status(),200);
    assert.equal(await page.getByText('Example question',{exact:true}).isVisible(),true);
    const review=page.getByRole('button',{name:'Mark reviewed'});
    assert.ok(await review.isVisible()); await review.focus();
    assert.equal(await review.evaluate(el=>el===document.activeElement),true);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    assert.deepEqual(blocked,[]);
  });
});

test('inquiry entry and script-free receipt preserve drafted fields while appearance changes',async t=>{
 const {x,calls}=await inquiryFixture(t),origin='https://'+x.domain;
 const browser=await launchBrowser(chromium);t.after(()=>browser.close());
 const context=await browser.newContext({viewport:{width:390,height:844},colorScheme:'light',hasTouch:true,offline:true,serviceWorkers:'block',javaScriptEnabled:false,bypassCSP:false});t.after(()=>context.close());
 const page=await context.newPage(),failures=[];
 await interceptRenewal(page,x,{owner:origin,failures},async req=>{
  // A wholly synthetic bot-check result and network metadata are provided only by this local fixture.
  if(req.method==='POST'){const headers=new Headers(req.headers);headers.set('cf-connecting-ip','192.0.2.7');return x.worker.fetch(new Request(req,{headers}),x.env);}
  return x.worker.fetch(req,x.env);
 });
 assert.equal((await page.goto(origin+'/articles/sample')).status(),200);
 const inquiry=page.getByRole('link',{name:/Ask a question about this project/});
 await inquiry.focus();await Promise.all([page.waitForNavigation(),page.keyboard.press('Enter')]);assert.equal(page.url(),origin+'/inquiries/sample');
 const email=page.getByLabel('Email address',{exact:true}),question=page.getByLabel('Your question',{exact:true}),consent=page.getByRole('checkbox');
 await email.fill('theme-fixture@example.org');await question.fill('Only a synthetic question.');await consent.tap();
 const nextTheme=page.locator('footer input[name="bn-appearance"][value="dark"]');
 assert.equal(await nextTheme.count(),1);await nextTheme.check();
 assert.equal(await nextTheme.isChecked(),true);assert.equal(await email.inputValue(),'theme-fixture@example.org');assert.equal(await question.inputValue(),'Only a synthetic question.');assert.equal(await consent.isChecked(),true);
 // The existing fixture supplies only a mock challenge token; no remote CAPTCHA or provider is used.
 await page.locator('form[aria-label="Project inquiry"]').evaluate(form=>{const input=document.createElement('input');input.type='hidden';input.name='cf-turnstile-response';input.value='fixture';form.append(input);});
 const [receipt]=await Promise.all([page.waitForNavigation(),page.getByRole('button',{name:'Submit for review'}).tap()]);
 assert.equal(receipt.status(),201);assert.equal(calls.length,1);
 assert.equal(await page.locator('script').count(),0);
 assert.match(await page.locator('main').innerText(),/Inquiry submitted for review|No email was sent/);
 const back=page.getByRole('link',{name:'Back to project'});await back.focus();assert.ok(await back.evaluate(el=>el===document.activeElement&&el.getBoundingClientRect().bottom<=innerHeight));
 await Promise.all([page.waitForNavigation(),page.keyboard.press('Enter')]);assert.equal(page.url(),origin+'/articles/sample');
 assert.equal(x.db.prepare('SELECT count(*) AS n FROM project_inquiries').get().n,1);assert.equal(x.db.prepare('SELECT count(*) AS n FROM leads').get().n,0);assert.deepEqual(failures,[]);
});
