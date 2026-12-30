import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { launchBrowser } from '../../../tools/audit/visual-qa.mjs';
import { waitlistFixture, origin, path } from './_t4bs-waitlist.mjs';
const {chromium}=createRequire(new URL('../../../tools/audit/package.json',import.meta.url))('playwright');

test('verified owner uses the shared BaseNative picker and separate review/approval, with script-free fallback',async t=>{
  const browser=await launchBrowser(chromium);t.after(()=>browser.close());
  for(const [width,colorScheme,mode] of [[390,'dark','touch'],[1440,'light','keyboard'],[320,'dark','viewport'],[390,'light','no-script']])await t.test(`${width}-${colorScheme}-${mode}`,async t=>{
    const x=await waitlistFixture(t),page=await browser.newPage({viewport:{width,height:844},colorScheme,hasTouch:width!==1440,javaScriptEnabled:mode!=='no-script',serviceWorkers:'block',offline:true,bypassCSP:false});t.after(()=>page.close());page.setDefaultTimeout(4000);
    if(mode==='viewport')await page.addInitScript(()=>{
      Object.defineProperty(HTMLElement.prototype,'showPopover',{value:undefined});
      const supports=CSS.supports.bind(CSS);
      CSS.supports=(...args)=>!args.join(' ').includes('anchor')&&supports(...args);
    });
    const [name,value]=x.owner.split('=');await page.context().addCookies([{url:origin,name,value,secure:true,httpOnly:true}]);
    const errors=[];page.on('pageerror',e=>errors.push(e.name));page.on('console',m=>{if(m.type()==='error')errors.push(m.text())});
    await page.route('**/*',async route=>{const req=route.request(),url=new URL(req.url());if(url.origin!==origin){errors.push('external resource '+url.hostname);return route.abort()}const res=await x.call(new Request(url,{headers:await req.allHeaders(),method:req.method(),body:req.postDataBuffer()}));if(res.status>=400)errors.push(url.pathname+' '+res.status);return route.fulfill({status:res.status,headers:Object.fromEntries(res.headers),body:Buffer.from(await res.arrayBuffer())})});
    const response=await page.goto(origin+path);assert.equal(response.status(),200);assert.match(response.headers()['content-security-policy'],/script-src 'none'/);
    const browse=page.getByRole('button',{name:'Browse waitlist'});if(mode==='keyboard'){await browse.focus();await browse.press('Enter')}else await browse.tap();
    const choice=page.locator('select[name="choice"]');
    const chooser=page.getByRole('combobox',{name:'Confirmed signup'});await chooser.waitFor();assert.equal(await choice.locator('option').count(),7);assert.equal(x.portal.db.prepare('SELECT count(*) n FROM tenant_invitations').get().n,0);
    const list=page.getByRole('listbox',{name:'Confirmed signup'});
    if(mode==='no-script'){
      assert.equal(await chooser.getAttribute('data-bn-picker-control'),null);await chooser.selectOption({index:1});
    }else{
      assert.equal(await chooser.getAttribute('data-bn-picker-trigger'),'');
      assert.equal(await choice.getAttribute('data-bn-picker-control'),'');
      const open=async()=>{if(mode==='keyboard'){await chooser.focus();await chooser.press('Alt+ArrowDown')}else await chooser.tap();await list.waitFor()};
      await open();assert.equal(await chooser.getAttribute('aria-expanded'),'true');
      assert.equal(await chooser.getAttribute('aria-controls'),await list.getAttribute('id'));
      assert.equal(await list.getAttribute('data-placement'),mode==='viewport'?'viewport':'anchor');
      assert.equal(await list.evaluate(el=>el.hasAttribute('popover')&&el.matches(':popover-open')),mode!=='viewport');
      assert.ok(await list.evaluate(el=>{const r=el.getBoundingClientRect();return r.left>=0&&r.right<=innerWidth+1&&r.top>=0&&r.bottom<=innerHeight+1}));
      assert.equal(await page.locator('svg[data-bn="icon-sprite"]').count(),1);
      if(mode==='keyboard'){
        assert.ok(await chooser.evaluate(el=>el.matches(':focus-visible')));
        await chooser.press('ArrowDown');
        await chooser.press('Escape');assert.equal(await choice.inputValue(),'');assert.equal(await list.count(),0);
        assert.ok(await chooser.evaluate(el=>el===document.activeElement));
        await open();await chooser.press('ArrowDown');await chooser.press('Enter');
      }else{
        await list.getByRole('option').nth(1).tap();
      }
      assert.equal(await chooser.getAttribute('aria-expanded'),'false');assert.ok(await choice.inputValue());
      const chosen=await choice.inputValue();await open();
      const selected=list.getByRole('option',{selected:true});assert.equal(await selected.count(),1);
      assert.ok(await selected.locator('use').evaluate(el=>el.getAttribute('href')==='#bn-icon-check'&&el.getBBox().width>0));
      await chooser.press('Escape');assert.equal(await choice.inputValue(),chosen);assert.equal(await list.count(),0);
    }
    assert.ok(await choice.inputValue());assert.equal(x.portal.db.prepare('SELECT count(*) n FROM tenant_invitations').get().n,0);
    await page.getByRole('button',{name:'Review selected signup'}).click();await page.getByRole('heading',{name:'Check recipients'}).waitFor();
    assert.equal(x.portal.db.prepare("SELECT count(*) n FROM tenant_invitations WHERE status='review'").get().n,1);
    await page.getByLabel('Matching verified email').fill('fixture-player-8@example.com');await page.getByRole('button',{name:'Create invitation code'}).click();await page.getByRole('heading',{name:'Invitation code created'}).waitFor();
    assert.match(await page.getByRole('status').textContent(),/^[A-Za-z0-9_-]{43}$/);assert.equal(x.portal.db.prepare("SELECT count(*) n FROM tenant_invitations WHERE status='approved'").get().n,1);
    assert.equal(x.portal.db.prepare("SELECT count(*) n FROM tenant_memberships WHERE role='player'").get().n,0);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));assert.deepEqual(errors,[]);
  });
});
