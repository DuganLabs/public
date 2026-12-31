import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createRequire } from 'node:module';
import { gzipSync } from 'node:zlib';
import { d1 } from '../../leads/test/_d1.mjs';
import { buildSeedSql } from '../../../tools/greenput/seed-all-domains.mjs';
import { signOwnerSession, OWNER_SESSION_COOKIE } from '@duganlabs/basenative';
import { createTenantSiteWorker } from '../src/index.js';
import { launchBrowser } from '../../../tools/audit/visual-qa.mjs';

const { chromium } = createRequire(new URL('../../../tools/audit/package.json',import.meta.url))('playwright');
const origin='https://private.hipowerinc.com';
const sample='synthetic+one@example.test';

test('actual private editor and populated leads retain native focus, values and appearance without a write',async t=>{
  const {db, DB}=d1();
  db.exec(buildSeedSql());
  t.after(()=>db.close());
  const calls=[];
  const env={DB, OWNER_AUTH_SECRET:crypto.randomUUID(), OWNER_EMAILS:'owner@example.test',
    TENANT_PUBLICATION_SITE:'hipowerinc', LEADS:{fetch: async (u,init)=>{
      const url=new URL(String(u));
      assert.ok(url.pathname.endsWith('/leads'), 'only the fixture lead-list read is expected');
      assert.ok(!init?.method || init.method==='GET');
      calls.push(url.toString());
      return new Response(JSON.stringify({leads:[{email:sample,name:'Synthetic reader',interest:'Example visit',
        source:'hipowerinc',created_at:'2026-12-01T20:00:00.000Z'}],stats:{total:1,last7:1,last1:1,sources:1},
        sourceList:['hipowerinc']}),{headers:{'content-type':'application/json'}});
    }}};
  const worker=createTenantSiteWorker();
  const owner=OWNER_SESSION_COOKIE+'='+await signOwnerSession(env.OWNER_EMAILS,env.OWNER_AUTH_SECRET);
  const baseline=db.prepare('SELECT SUM(site_generation) AS edits FROM tenants').get().edits;
  const browser=process.env.CHROMIUM_PATH?await chromium.launch({executablePath:process.env.CHROMIUM_PATH}):await launchBrowser(chromium);
  t.after(()=>browser.close());
  for(const width of [320,390,768,1440])for(const colorScheme of ['light','dark']){
    await t.test(width+'-'+colorScheme,async t=>{
      const touch=width<768, blocked=[],errors=[],visits=[];
      const page=await browser.newPage({offline:true,bypassCSP:false,serviceWorkers:'block',colorScheme,
        reducedMotion:'reduce',hasTouch:touch,viewport:{width,height:900}});
      t.after(()=>page.close());
      page.setDefaultTimeout(4500);
      page.on('pageerror', error=>errors.push(error.message));
      await page.route('**/*',async route=>{
        const req=route.request(), url=new URL(req.url());
        if(req.method()!=='GET'||url.origin!==origin||
            (!['/publish','/leads'].includes(url.pathname)&&!url.pathname.startsWith('/_bn/fonts/')&&!url.pathname.startsWith('/favicon'))){
          blocked.push(req.method()+' '+url.pathname);return route.abort();
        }
        if(['/publish','/leads'].includes(url.pathname))visits.push(url.pathname+url.search);
        const response=await worker.fetch(new Request(url.href,{headers:{cookie:owner}}),env);
        return route.fulfill({status:response.status,headers:Object.fromEntries(response.headers),body:Buffer.from(await response.arrayBuffer())});
      });
      const fit=async()=>assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'document fits viewport');
      const focus=async locator=>{
        await locator.waitFor();
        assert.ok(await locator.evaluate(el=>{
          const c=getComputedStyle(el),r=el.getBoundingClientRect();
          return document.activeElement===el&&el.matches(':focus-visible')&&
            c.outlineStyle!=='none'&&parseFloat(c.outlineWidth)>=2&&
            r.left>=0&&r.right<=innerWidth+1&&r.top>=0&&r.bottom<=innerHeight+1;
        }), 'painted visible focus: '+await locator.evaluate(el=>el.id||el.textContent.trim()));
      };
      const response=await page.goto(origin+'/publish');
      assert.equal(response.status(),200);
      assert.match(response.headers()['content-security-policy'],/script-src 'nonce-/);
      assert.ok(gzipSync(await response.body()).length<20*1024,'editor response budget');
      assert.equal(await page.locator('h1').count(),1);
      assert.equal(await page.getByRole('main').count(),1);
      await fit();
      await page.keyboard.press('Tab');
      await page.locator('a.skip:focus').waitFor();
      await page.keyboard.press('Enter');
      const main=page.locator('main#main:focus');
      await main.waitFor();
      assert.equal(await main.evaluate(el=>getComputedStyle(el).outlineStyle),'none','fragment navigation must not outline the entire panel');
      assert.ok(await main.evaluate(el=>{
        const title=el.querySelector('h1'), style=getComputedStyle(title), rect=title.getBoundingClientRect();
        return el.matches(':focus-visible') && style.textDecorationLine.includes('underline') &&
          parseFloat(style.textDecorationThickness)>=2 &&
          title.contains(document.elementFromPoint(rect.left+rect.width/2,rect.top+rect.height/2));
      }), 'skip focus is visible on the heading below the sticky header');
      await page.keyboard.press('Tab');
      const headline=page.locator('#headline');
      const intro=page.locator('#summary');
      // The first editor control is the headline; no wrapper adds a Tab stop.
      await focus(headline);
      await headline.fill('Synthetic unpublished headline');
      await page.keyboard.press('Tab');
      await focus(intro);
      await intro.fill('Synthetic introduction awaiting review.');
      await page.keyboard.press('Tab');
      const save=page.getByRole('button',{name:'Save draft',exact:true});
      await focus(save);
      const values=()=>page.locator('form[aria-label="Edit home page"]').evaluate(f=>Object.fromEntries(new FormData(f)));
      const entered=await values();
      const themes=page.locator('footer fieldset[data-bn="appearance"]');
      await themes.waitFor({state:'visible'});
      const dark=themes.locator('input[value="dark"]'), light=themes.locator('input[value="light"]'), system=themes.locator('input[value="system"]');
      const geometry=await themes.evaluate(el=>{
        const footer=el.closest('footer').getBoundingClientRect();
        const controls=[...el.querySelectorAll('input[type=radio]')].map(r=>r.getBoundingClientRect());
        return controls.length===3&&controls.every((r,i)=>r.width>=44&&r.height>=44&&
          r.left>=footer.left&&r.right<=footer.right&&r.right<=innerWidth+1&&r.left>=0&&
          r.top>=footer.top&&r.bottom<=footer.bottom&&(!i||r.left>=controls[i-1].right-.1));
      });
      assert.ok(geometry,'narrow footer contains three independent 44px theme targets');
      for(const [radio,value] of [[light,'light'],[dark,'dark'],[system,null]]){
        if(touch)await radio.tap();else await radio.check();
        assert.equal(await page.locator('html').getAttribute('data-theme'),value);
        assert.deepEqual(await values(),entered,'theme switching must not change draft values');
        assert.equal(await radio.evaluate(el=>el.form===null),true);
      }
      await system.focus();
      await page.keyboard.press('ArrowRight');
      assert.equal(await light.isChecked(),true);
      assert.ok(await light.evaluate(el=>document.activeElement===el&&getComputedStyle(el.nextElementSibling).outlineStyle!=='none'&&parseFloat(getComputedStyle(el.nextElementSibling).outlineWidth)>=2),'keyboard theme focus is painted on the choice');
      assert.equal(await light.evaluate(el=>getComputedStyle(el.closest('label')).outlineStyle),'none',
        'the segmented control must not paint a second focus ring around the theme choice');
      assert.deepEqual(await values(),entered,'keyboard theme switching retains unsaved values');
      assert.equal(await themes.evaluate(el=>getComputedStyle(el).outlineStyle),'none','theme group has no whole-panel ring');
      if(touch)await headline.tap();else await headline.click();
      assert.ok(await headline.evaluate(el=>document.activeElement===el&&getComputedStyle(el).outlineStyle!=='none'),'pointer or touch can focus the editable field');
      assert.equal(await page.locator('main#main').evaluate(el=>getComputedStyle(el).outlineStyle),'none');
      await fit();
      await headline.fill('');
      await save.press('Enter');
      await headline.waitFor();
      assert.equal(await headline.evaluate(el=>el.validity.valueMissing&&document.activeElement===el),true);
      assert.equal(visits.length,1,'native missing-value validation prevents a navigation or write');
      const read=await page.goto(origin+'/leads?q=synthetic');
      assert.equal(read.status(),200);
      assert.ok(gzipSync(await read.body()).length<20*1024,'populated leads response budget');
      await fit();
      assert.equal(await page.getByText(sample,{exact:true}).count(),1);
      const search=page.getByRole('searchbox',{name:'Search leads'});
      assert.equal(await search.inputValue(),'synthetic');
      await search.press('Tab');
      const find=page.getByRole('button',{name:'Search',exact:true});
      await focus(find);
      await page.keyboard.press('Tab');
      await focus(page.getByRole('link',{name:'Clear search'}));
      assert.equal(await page.locator('.owner-tools').evaluate(el=>getComputedStyle(el).outlineStyle), 'none');
      assert.deepEqual(blocked,[]);
      assert.deepEqual(errors,[]);
    });
  }
  assert.ok(calls.length>=8,'each populated owner view queried the isolated list fixture');
  assert.ok(calls.every(url=>new URL(url).searchParams.get('source')==='hipowerinc'));
  assert.equal(db.prepare('SELECT SUM(site_generation) AS edits FROM tenants').get().edits,baseline);
});

test('owner can save branding, build a page and preview the persisted revision', async t => {
  const browser = process.env.CHROMIUM_PATH ? await chromium.launch({ executablePath: process.env.CHROMIUM_PATH }) : await launchBrowser(chromium);
  t.after(() => browser.close());
  for (const width of [390, 1440]) for (const colorScheme of ['light', 'dark']) {
    await t.test(width + '-' + colorScheme, async t => {
      const { db, DB } = d1();
      db.exec(buildSeedSql());
      t.after(() => db.close());
      const env = { DB, OWNER_AUTH_SECRET: crypto.randomUUID(), OWNER_EMAILS: 'owner@example.com', TENANT_PUBLICATION_SITE: 'hipowerinc' };
      const touch = width === 390;
      const page = await browser.newPage({ offline: true, serviceWorkers: 'block', colorScheme, reducedMotion: 'reduce',
        hasTouch: touch, viewport: { width, height: touch ? 844 : 900 }, deviceScaleFactor: touch ? 3 : 1 });
      t.after(() => page.close());
      page.setDefaultTimeout(4500);
      await page.context().addCookies([{ name: OWNER_SESSION_COOKIE, url: origin,
        value: await signOwnerSession(env.OWNER_EMAILS, env.OWNER_AUTH_SECRET), secure: true, httpOnly: true }]);
      const worker = createTenantSiteWorker();
      // Intercept every hop, including the native 303 follow-up after a save.
      const cdp = await page.context().newCDPSession(page);
      await cdp.send('Fetch.enable');
      cdp.on('Fetch.requestPaused', async ({ requestId, request }) => {
        const url = new URL(request.url);
        if (url.origin !== origin) return cdp.send('Fetch.failRequest', { requestId, errorReason: 'BlockedByClient' });
        const response = await worker.fetch(new Request(url, {
          method: request.method, headers: request.headers, body: request.postData,
        }), env);
        await cdp.send('Fetch.fulfillRequest', {
          requestId, responseCode: response.status,
          responseHeaders: Array.from(response.headers, ([name, value]) => ({ name, value })),
          body: Buffer.from(await response.arrayBuffer()).toString('base64'),
        });
      });
      const activate = async (role, name) => {
        const target = page.getByRole(role, { name, exact: true });
        if (touch) await target.tap();
        else await target.press('Enter');
      };
      const fit = async key => {
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
        if (process.env.EDITOR_SCREENSHOTS) await page.screenshot({
          path: process.env.EDITOR_SCREENSHOTS + '/' + key + '-' + width + '-' + colorScheme + '.png', fullPage: true, scale: 'css',
        });
      };
      await page.goto(origin + '/publish');
      await page.getByLabel('Display name').fill('Sample Workshop');
      await page.getByLabel('Primary color').fill('#27644D');
      await activate('button', 'Save brand');
      await page.waitForURL(origin + '/publish?result=brand');
      await page.reload();
      assert.equal(await page.getByLabel('Display name').inputValue(), 'Sample Workshop');
      await fit('brand');
      await activate('link', 'New page');
      await page.getByLabel('URL ending').fill('our-team');
      await page.getByLabel('Page title').fill('Our team');
      await page.getByLabel('Introduction').fill('Meet the people behind the work.');
      await page.getByLabel('Highlight 1 heading').fill('In the workshop');
      await page.getByLabel('Highlight 1 description').fill('Our first project.');
      await activate('button', 'Save page');
      await page.waitForURL(origin + '/publish/pages?result=page&edit=our-team');
      await page.reload();
      assert.equal(await page.getByLabel('Page title').inputValue(), 'Our team');
      await fit('page');
      await activate('link', 'Preview saved page');
      await page.waitForURL(origin + '/preview/pages/our-team?revision=3');
      await page.getByText('Our first project.', { exact: true }).waitFor();
      assert.match(await page.locator('header').innerText(), /Sample Workshop/);
      assert.equal(await page.locator('form,script').count(), 0);
      await fit('preview');
    });
  }
});
