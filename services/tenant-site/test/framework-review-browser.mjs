import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { launchBrowser } from '../../../tools/audit/visual-qa.mjs';
import { frameworkFixture, origin } from './_framework-review.mjs';
const {chromium}=createRequire(new URL('../../../tools/audit/package.json',import.meta.url))('playwright');

test('mapped owner navigates populated release and component evidence with native navigation and no writes',async t=>{
  const browser=await launchBrowser(chromium);t.after(()=>browser.close());
  for(const [width,theme] of [[390,'dark'],[1440,'light']])await t.test(width+'-'+theme,async t=>{
    const touch=width<768,site=await frameworkFixture(t);
    const page=await browser.newPage({viewport:{width,height:900},colorScheme:theme,hasTouch:touch,offline:true,
      javaScriptEnabled:false,bypassCSP:false,serviceWorkers:'block'});
    t.after(()=>page.close());page.setDefaultTimeout(5000);
    const [name,value]=site.owner.split('=');
    await page.context().addCookies([{url:origin,name,value,secure:true,httpOnly:true}]);
    const blocked=[];
    await page.route('**/*',async route=>{
      const req=route.request(),url=new URL(req.url());
      if(url.origin!==origin||req.method()!=='GET'){blocked.push(req.url());return route.abort()}
      const response=await site.worker.fetch(new Request(req.url(),{headers:await req.allHeaders()}),site.env);
      return route.fulfill({status:response.status,headers:Object.fromEntries(response.headers),body:Buffer.from(await response.arrayBuffer())});
    });
    const activate=async link=>touch?link.tap():link.press('Enter');
    const fit=async title=>{
      await page.getByRole('heading',{name:title,exact:true}).waitFor();
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),title+' fits '+JSON.stringify(await page.evaluate(()=>[...document.querySelectorAll('body *')].map(e=>({tag:e.tagName,cl:e.className?.baseVal??e.className,rect:e.getBoundingClientRect().toJSON()})).filter(e=>e.rect.width&&e.rect.right>innerWidth+1).slice(0,15))));
      assert.equal(await page.locator('main form, main button, main input, main textarea').count(),0);
    };
    assert.equal((await page.goto(origin+'/')).status(),200);
    await activate(page.getByRole('link',{name:'Framework releases',exact:true}));
    await fit('Framework release readiness');
    assert.ok(await page.getByText('45 local packages',{exact:true}).isVisible());
    assert.equal(await page.getByText('Not checked',{exact:true}).count(),2);
    await activate(page.getByRole('link',{name:'Component review',exact:true}));
    await fit('Component parity review');
    const appShell=page.getByRole('link',{name:/App Shell/});
    await activate(appShell);
    await fit('App Shell review');
    assert.ok(await page.getByText(/focusable main target/).isVisible());
    assert.ok(await page.getByText('No proposal has been written to a board, changeset or release.',{exact:false}).isVisible());
    await activate(page.getByRole('link',{name:'Component review',exact:true}));
    await fit('Component parity review');
    await activate(page.getByRole('link',{name:'Framework releases',exact:true}));
    await fit('Framework release readiness');
    assert.deepEqual(blocked,[]);
  });
});
