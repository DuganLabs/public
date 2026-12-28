import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { launchBrowser } from '../../../tools/audit/visual-qa.mjs';
import { waitlistFixture, origin, path } from './_t4bs-waitlist.mjs';
const {chromium}=createRequire(new URL('../../../tools/audit/package.json',import.meta.url))('playwright');

test('verified owner can choose masked signup by native control, review and confirm separately in the responsive browser',async t=>{
  const browser=await launchBrowser(chromium);t.after(()=>browser.close());
  for(const [width,colorScheme] of [[390,'dark'],[1440,'light']])await t.test(`${width}-${colorScheme}`,async t=>{
    const x=await waitlistFixture(t),page=await browser.newPage({viewport:{width,height:844},colorScheme,hasTouch:width===390,serviceWorkers:'block',offline:true,bypassCSP:false});t.after(()=>page.close());page.setDefaultTimeout(4000);
    const [name,value]=x.owner.split('=');await page.context().addCookies([{url:origin,name,value,secure:true,httpOnly:true}]);
    const errors=[];page.on('pageerror',e=>errors.push(e.name));
    await page.route('**/*',async route=>{const req=route.request(),url=new URL(req.url());if(url.origin!==origin){errors.push('external resource '+url.hostname);return route.abort()}const res=await x.call(new Request(url,{headers:await req.allHeaders(),method:req.method(),body:req.postDataBuffer()}));if(res.status>=400)errors.push(url.pathname+' '+res.status);return route.fulfill({status:res.status,headers:Object.fromEntries(res.headers),body:Buffer.from(await res.arrayBuffer())})});
    const response=await page.goto(origin+path);assert.equal(response.status(),200);assert.match(response.headers()['content-security-policy'],/script-src 'none'/);
    const browse=page.getByRole('button',{name:'Browse waitlist'});if(width===390)await browse.tap();else{await browse.focus();await browse.press('Enter')}
    const chooser=page.getByLabel('Confirmed signup');await chooser.waitFor();assert.equal(await chooser.locator('option').count(),7);assert.equal(x.portal.db.prepare('SELECT count(*) n FROM tenant_invitations').get().n,0);
    if(width===390)await chooser.selectOption({index:1});else{await chooser.focus();await chooser.press('ArrowDown')}
    assert.ok(await chooser.inputValue());assert.equal(x.portal.db.prepare('SELECT count(*) n FROM tenant_invitations').get().n,0);
    await page.getByRole('button',{name:'Review selected signup'}).click();await page.getByRole('heading',{name:'Check recipients'}).waitFor();
    assert.equal(x.portal.db.prepare("SELECT count(*) n FROM tenant_invitations WHERE status='review'").get().n,1);
    await page.getByLabel('Matching verified email').fill('fixture-player-8@example.com');await page.getByRole('button',{name:'Create invitation code'}).click();await page.getByRole('heading',{name:'Invitation code created'}).waitFor();
    assert.match(await page.getByRole('status').textContent(),/^[A-Za-z0-9_-]{43}$/);assert.equal(x.portal.db.prepare("SELECT count(*) n FROM tenant_invitations WHERE status='approved'").get().n,1);
    assert.equal(x.portal.db.prepare("SELECT count(*) n FROM tenant_memberships WHERE role='player'").get().n,0);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));assert.deepEqual(errors,[]);
  });
});
