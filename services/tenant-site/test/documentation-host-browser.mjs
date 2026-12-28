import assert from 'node:assert/strict';
import test from 'node:test';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { COMPOSITE_REGISTRY, signOwnerSession, OWNER_SESSION_COOKIE } from '@duganlabs/basenative';
import { playground } from '../../../libs/basenative/src/catalog-examples.js';
import { createTenantSiteWorker } from '../src/index.js';

const { chromium } = createRequire(new URL('../../../tools/audit/package.json', import.meta.url))('playwright');
const origin = 'https://docs.basenative.com';
const env = { GREENPUT_DOCS_ENABLED:'true', OWNER_AUTH_SECRET:'synthetic-docs-browser', OWNER_EMAILS:'owner@example.test' };
const cookie = OWNER_SESSION_COOKIE + '=' + await signOwnerSession('owner@example.test',env.OWNER_AUTH_SECRET);
const worker = process.env.TENANT_WORKER_PATH ?
  (await import(pathToFileURL(process.env.TENANT_WORKER_PATH).href)).default : createTenantSiteWorker();
const run = path => worker.fetch(new Request(origin+path),env);

test('script-free catalog links and all available native presets work with keyboard and touch at responsive sizes',async t=>{
  const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath:process.env.CHROMIUM_PATH } : {});
  t.after(()=>browser.close());
  const reference=await (await run('/llms.txt')).text();
  const links=[...reference.matchAll(/\[Open the example\]\((https:\/\/docs\.basenative\.com\/#section-([\w-]+))\)/g)];
  assert.deepEqual(links.map(m=>m[2]),Object.keys(COMPOSITE_REGISTRY));
  for (const width of [320,390,768,1440]) for (const colorScheme of ['light','dark']) {
    await t.test(width+'-'+colorScheme,async t=>{
      const touch=width<768;
      const page=await browser.newPage({viewport:{width,height:900},colorScheme,
        offline:true,javaScriptEnabled:false,serviceWorkers:'block',reducedMotion:'reduce',hasTouch:touch});
      t.after(()=>page.close());
      page.setDefaultTimeout(5000);
      let calls=0; const blocked=[], requested=[];
      await page.route('**/*',async route=>{
        const req=route.request(), url=new URL(req.url());
        if(url.origin!==origin||req.method()!=='GET'){blocked.push(req.url()); return route.abort();}
        // Browsers independently refresh their tab icons on fragment navigation.
        // Those browser-UI asset requests are not a page action or form submission.
        if (!(req.resourceType()==='other' && /^\/favicon(?:\.ico|\.svg|-(?:light|dark)\.png)$/.test(url.pathname))) {
          calls++; requested.push([req.resourceType(),url.pathname]);
        }
        const headers=url.pathname==='/playground'?{cookie}:{};
        const response=await worker.fetch(new Request(req.url(),{headers}),env);
        return route.fulfill({status:response.status,headers:Object.fromEntries(response.headers),body:Buffer.from(await response.arrayBuffer())});
      });
      const fit=async()=>assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'no horizontal overflow');
      const visible=async el=>{
        await el.scrollIntoViewIfNeeded();
        const box=await el.boundingBox();
        assert.ok(box && box.x>=-1 && box.x+box.width<=width+1 && box.y>=-1 && box.y+box.height<=901,'focused control is in viewport');
      };
      const paintedFocus = async (locator, restingBackground) => {
        assert.ok(await locator.evaluate((el, resting) => {
          if (!el.matches(':focus-visible') || document.activeElement !== el) return false;
          const style=getComputedStyle(el), rect=el.getBoundingClientRect();
          const header=document.querySelector('header').getBoundingClientRect();
          const visibleColor=color=>!['transparent','rgba(0, 0, 0, 0)'].includes(color);
          const contrast = () => {
            // Composite the actual painted tint over ancestor backgrounds.
            // Canvas parses CSS colors without loading any external resources.
            const canvas=document.createElement('canvas'); canvas.width=canvas.height=1;
            const ctx=canvas.getContext('2d',{willReadFrequently:true});
            const rgba=color=>{ctx.clearRect(0,0,1,1);ctx.fillStyle=color;ctx.fillRect(0,0,1,1);return Array.from(ctx.getImageData(0,0,1,1).data).map(x=>x/255);};
            const blend=(fg,bg)=>[0,1,2].map(i=>fg[i]*fg[3]+bg[i]*(1-fg[3]));
            const stack=[];for(let n=el;n;n=n.parentElement)stack.unshift(n);
            let bg=[1,1,1];for(const n of stack)bg=blend(rgba(getComputedStyle(n).backgroundColor),bg);
            const fg=blend(rgba(style.color),bg);
            const luminance=rgb=>rgb.map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4).reduce((sum,x,i)=>sum+x*[.2126,.7152,.0722][i],0);
            const a=luminance(fg),b=luminance(bg);return (Math.max(a,b)+.05)/(Math.min(a,b)+.05);
          };
          // The shared native disclosure paints a single contrasting underline
          // and tinted surface, not a second outline around a complete panel.
          // Forced colors and all other focused controls still require a ring.
          const summary=el.tagName==='SUMMARY'&&!matchMedia('(forced-colors: active)').matches;
          const painted=summary
            ? style.outlineStyle==='none' && style.textDecorationLine.includes('underline') &&
              parseFloat(style.textDecorationThickness)>=2 && visibleColor(style.textDecorationColor) &&
              visibleColor(style.backgroundColor) && typeof resting==='string' && style.backgroundColor!==resting && contrast()>=4.5
            : style.outlineStyle!=='none' && parseFloat(style.outlineWidth)>=2 && visibleColor(style.outlineColor);
          return painted && rect.top>=Math.max(0,header.bottom) && rect.bottom<=innerHeight+1 &&
            rect.left>=-1 && rect.right<=innerWidth+1;
        },restingBackground), 'visible keyboard focus: '+await locator.evaluate(el=>el.id||el.textContent.trim()));
      };
      // Open each reference in a fresh document on both smallest and largest viewport.
      if(width===320||width===1440) for(const [,url,type] of links){
        await page.goto('about:blank');
        const response=await page.goto(url);
        assert.match(response.headers()['content-security-policy'],/script-src 'none'/);
        const target=page.locator('#section-'+type);
        assert.ok(await target.evaluate(el=>el.closest('details').open),type);
        assert.ok(await target.evaluate(el=>document.activeElement===el),type+' fragment focus');
        const code=await target.locator('xpath=..').locator('pre code').textContent();
        const toggle=target.locator('xpath=..').locator('summary').filter({hasText:'Select JSON for copying'});
        await page.waitForLoadState('networkidle');
        const before=calls;
        if(touch)await toggle.tap();else{const resting=await toggle.evaluate(el=>getComputedStyle(el).backgroundColor);await page.keyboard.press('Tab');await paintedFocus(toggle,resting);await page.keyboard.press('Enter');}
        const field=page.locator('#json-'+type);
        if(touch)await field.tap();else await page.keyboard.press('Tab');
        assert.equal(await field.evaluate(el=>document.activeElement===el&&el.readOnly&&el.form===null&&el.name===''),true);
        await page.keyboard.press('ControlOrMeta+a');
        assert.equal(await field.evaluate(el=>el.value.slice(el.selectionStart,el.selectionEnd)),code);
        assert.equal(calls,before,'native selection never sends a request');
        await fit();
      }
      for(const [type,presets] of Object.entries(playground)) for(const {key} of presets){
        await page.goto(origin+'/playground?example='+type+'&variant='+key);
        const expected=await page.locator('pre code').textContent();
        const toggle=page.locator('summary').filter({hasText:'Select JSON for copying'});
        await page.waitForLoadState('networkidle');
        const before=calls;
        if(touch)await toggle.tap();else { const resting=await toggle.evaluate(el=>getComputedStyle(el).backgroundColor);await toggle.press('Enter');await paintedFocus(toggle,resting); }
        const field=page.locator('#section-json');
        if(touch)await field.tap();else await page.keyboard.press('Tab');
        assert.equal(await field.evaluate(el=>document.activeElement===el&&el.readOnly&&el.form===null&&!el.name),true);
        if(!touch)await paintedFocus(field);
        await visible(field);
        await page.keyboard.press('ControlOrMeta+a');
        assert.equal(await field.evaluate(el=>el.value.slice(el.selectionStart,el.selectionEnd)),expected);
        const back=page.getByRole('link',{name:'Back to preview options'});
        if(touch)await back.tap();else {await page.keyboard.press('Tab');await paintedFocus(back);await page.keyboard.press('Enter');}
        await page.locator('h2#options:focus').waitFor();
        if(!touch)await paintedFocus(page.locator('h2#options'));
        await page.keyboard.press('Tab');
        assert.equal(await page.locator('#state-'+key).evaluate(el=>el.checked&&document.activeElement===el),true);
        if(!touch)await paintedFocus(page.locator('#state-'+key));
        assert.equal(calls,before,'copy, return, focus require no network: '+JSON.stringify(requested.slice(before)));
        await fit();
      }
      if(width===1440&&colorScheme==='light'){
        await page.emulateMedia({forcedColors:'active'});
        const [type,presets]=Object.entries(playground)[0];
        await page.goto(origin+'/playground?example='+type+'&variant='+presets[0].key);
        const toggle=page.locator('summary').filter({hasText:'Select JSON for copying'});
        await toggle.press('Enter');
        assert.ok(await page.evaluate(()=>matchMedia('(forced-colors: active)').matches));
        await paintedFocus(toggle);
      }
      assert.deepEqual(blocked,[]);
    });
  }
});
