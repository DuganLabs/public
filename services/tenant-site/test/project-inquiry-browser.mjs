import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { launchBrowser } from '../../../tools/audit/visual-qa.mjs';
import { inquiryFixture } from './_project-inquiry.mjs';
const {chromium}=createRequire(new URL('../../../tools/audit/package.json',import.meta.url))('playwright');

test('compiled inquiry and owner review retain native form access in both themes and all target widths', async t => {
  const {x,open}=await inquiryFixture(t);
  assert.equal((await (await open())()).status,201);
  const browser=await launchBrowser(chromium); t.after(()=>browser.close());
  for(const width of [320,390,768,1440]) for (const colorScheme of ['light','dark']) await t.test(`${width} ${colorScheme}`,async t=>{
    const context=await browser.newContext({viewport:{width,height:880},colorScheme,hasTouch:true,offline:true,javaScriptEnabled:false,serviceWorkers:'block'});
    t.after(()=>context.close());
    await context.route('**/*',async route=>{
      const u=new URL(route.request().url());
      if(route.request().method()!=='GET' || !['warrendugan.com','admin.warrendugan.com'].includes(u.hostname) || !['/inquiries','/inquiries/sample'].includes(u.pathname)) return route.abort();
      const response=await x.worker.fetch(new Request(u,{headers:u.hostname.startsWith('admin.')?{cookie:x.owner}:{}}),x.env);
      await route.fulfill({status:response.status,headers:Object.fromEntries(response.headers),body:Buffer.from(await response.arrayBuffer())});
    });
    const page=await context.newPage();
    assert.equal((await page.goto('https://warrendugan.com/inquiries/sample')).status(),200);
    const email=page.getByLabel('Email address',{exact:true}), question=page.getByLabel('Your question',{exact:true});
    const consent=page.getByRole('checkbox');
    await email.focus(); await page.keyboard.type('fixture@example.org');
    await page.keyboard.press('Tab'); assert.equal(await question.evaluate(el=>el===document.activeElement),true);
    await page.keyboard.type('Synthetic question.');
    await consent.tap(); assert.equal(await consent.isChecked(),true);
    assert.equal(await page.getByRole('button',{name:'Submit for review'}).isVisible(),true);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    assert.equal((await page.goto('https://admin.warrendugan.com/inquiries')).status(),200);
    assert.equal(await page.getByText('Example question',{exact:true}).isVisible(),true);
    const review=page.getByRole('button',{name:'Mark reviewed'});
    assert.ok(await review.isVisible()); await review.focus();
    assert.equal(await review.evaluate(el=>el===document.activeElement),true);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  });
});
