// Focused distinct product journeys, not a rerun of the comprehensive package
// catalog or studio cost suite. Every request is answered by the selected local
// Worker with fixtures, and no production credential or provider is used.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { greenputIconPath } from '@duganlabs/basenative/logo';
import { launchBrowser } from '../../../tools/audit/visual-qa.mjs';
import { compiledWorker, fingerprint } from './_compiled-worker.mjs';
import { layouts } from './_portfolio-evidence.mjs';
import { observeJourney, trackDocument } from './_journeys.mjs';
import { packageGuides } from '../../../libs/basenative/src/package-guides.js';
import { fixture } from './_studio-fixture.mjs';
import { studioSource } from './_studio.mjs';
import { exampleCosts } from './_studio-costs.mjs';
import { requestFixture, submit, choose } from './_service-requests.mjs';

const { chromium } = createRequire(new URL('../../../tools/audit/package.json', import.meta.url))('playwright');
const selected = async slug => {
  assert.equal(process.env.TENANT_JOURNEY, slug);
  const artifact = fingerprint();
  assert.equal(process.env.TENANT_WORKER_SHA256, artifact.sha256);
  const worker = await compiledWorker(artifact.sha256);
  return trackDocument(worker, artifact.sha256, slug);
};

async function localPage(browser, t, worker, env, origin, cookie, allowed) {
  const {width, colorScheme} = layouts.find(l => t.name === l.width + '-' + l.colorScheme);
  const context = await browser.newContext({ viewport: {width,height:900}, colorScheme, offline:true,
    serviceWorkers:'block', bypassCSP:false, javaScriptEnabled:false, hasTouch:width<768, reducedMotion:'reduce' });
  t.after(() => context.close());
  if (cookie) {
    const [name,value] = cookie.split('=');
    await context.addCookies([{url:origin,name,value,httpOnly:true,secure:true}]);
  }
  const blocked = [], navigations = [];
  await context.route('**/*',async route=>{
    const request=route.request(),url=new URL(request.url());
    if(url.origin!==origin||request.method()!=='GET'||url.search||!allowed(url.pathname)){
      blocked.push(request.resourceType()); return route.abort();
    }
    if(request.isNavigationRequest())navigations.push(url.pathname);
    const response=await worker.fetch(new Request(url,{headers:await request.allHeaders()}),env);
    return route.fulfill({status:response.status,headers:Object.fromEntries(response.headers),body:Buffer.from(await response.arrayBuffer())});
  });
  const page=await context.newPage();
  return { page, blocked, navigations, capture:observeJourney(t,page,worker) };
}
const assets = path => /^\/favicon(?:\.ico|\.svg|-(?:light|dark)\.png)$/.test(path) || path === '/apple-touch-icon.png' || /^\/_bn\/fonts\/[a-z-]+\.woff2$/.test(path) || path === '/_bn/glass.css';

test('package tutorials support a selected code example and native reference navigation', async t => {
  const worker=await selected('basenative');
  const browser=await launchBrowser(chromium);t.after(()=>browser.close());
  const origin='https://docs.basenative.com';
  const env={GREENPUT_DOCS_ENABLED:'true',DB:{prepare(){assert.fail('unexpected data lookup')}},LEADS:{fetch(){assert.fail('unexpected service call')}}};
  const guide=packageGuides.find(g=>g.slug==='components');
  for(const {width,colorScheme} of layouts) await t.test(width+'-'+colorScheme,async t=>{
    const {page,blocked,navigations,capture}=await localPage(browser,t,worker,env,origin,null,path=>assets(path)||['/packages/components','/components/button'].includes(path));
    const response=await page.goto(origin+'/packages/components');assert.equal(response.status(),200);
    assert.match(response.headers()['content-security-policy'],/script-src 'none'/);
    assert.equal(await page.getByRole('heading',{name:'Guard a busy button',exact:true}).count(),1);
    const toggle=page.locator('summary').filter({hasText:'Select JavaScript for copying'});
    await toggle.press('Enter');await page.keyboard.press('Tab');
    const field=page.locator('#guide-js');assert.ok(await field.evaluate(e=>document.activeElement===e&&e.readOnly&&e.form===null&&!e.name));
    await page.keyboard.press('ControlOrMeta+a');
    assert.equal(await field.evaluate(e=>e.value.slice(e.selectionStart,e.selectionEnd)),guide.code);
    await capture();
    await page.keyboard.press('Enter');await page.waitForURL(origin+'/components/button');
    await page.getByRole('heading',{name:'Button',exact:true}).waitFor();
    assert.deepEqual(navigations,['/packages/components','/components/button']);
    assert.deepEqual(blocked,[]);
  });
});

test('owner operations separates reviewed local cost and project evidence', async t=>{
  const worker=await selected('duganlabs');
  const browser=await launchBrowser(chromium);t.after(()=>browser.close());
  const origin='https://admin.duganlabs.com';
  for(const {width,colorScheme} of layouts) await t.test(width+'-'+colorScheme,async t=>{
    const local=await fixture();t.after(()=>local.db.close());
    const {source}=studioSource(), costs=exampleCosts();
    local.env.STUDIO_USAGE={get:source.get,getWithMetadata:(key,type)=>key.startsWith('cost-centers/')?costs.source.getWithMetadata(key,type):source.getWithMetadata(key,type)};
    const before=local.db.prepare('SELECT total_changes() AS count').get().count;
    const {page,blocked,navigations,capture}=await localPage(browser,t,worker,local.env,origin,local.owner,path=>assets(path)||['/operations','/operations/costs'].includes(path));
    const response=await page.goto(origin+'/operations');assert.equal(response.status(),200);
    assert.match(response.headers()['cache-control'],/no-store/);
    assert.equal(await page.getByRole('heading',{name:'Studio operations',exact:true}).count(),1);
    await capture();
    await page.keyboard.press('Enter');await page.waitForURL(origin+'/operations/costs');
    assert.equal(await page.getByRole('heading',{name:'Portfolio costs',exact:true}).count(),1);
    const text=await page.locator('main').innerText();assert.match(text,/\$103\.05/);assert.match(text,/No measured expenses/);
    assert.deepEqual(navigations,['/operations','/operations/costs']);
    assert.deepEqual(blocked,[]);
    assert.equal(local.db.prepare('SELECT total_changes() AS count').get().count,before);
  });
});


test('owner can reach scoped tools from the canonical GreenPut workspace directory', async t=>{
  const worker=await selected('greenput');
  const browser=await launchBrowser(chromium);t.after(()=>browser.close());
  const origin='https://admin.greenput.com';
  for(const {width,colorScheme} of layouts) await t.test(width+'-'+colorScheme,async t=>{
    const local=await fixture();t.after(()=>local.db.close());
    // Scope to the real configured directory; no product provider access or write.
    const unexpected=()=>assert.fail('Unexpected provider request');
    Object.assign(local.env,{LEADS:{fetch:unexpected},GREENPUT_DB:{prepare:unexpected},STUDIO_USAGE:{get:unexpected}});
    const before=local.db.prepare('SELECT total_changes() AS count').get().count;
    const {page,blocked,navigations,capture}=await localPage(browser,t,worker,local.env,origin,local.owner,path=>assets(greenputIconPath(path))||['/','/workspaces','/projects'].includes(path));
    const response=await page.goto(origin+'/workspaces');assert.equal(response.status(),200);
    assert.match(response.headers()['cache-control'],/no-store/);
    assert.equal(await page.getByRole('heading',{name:'Workspaces',exact:true}).count(),1);
    assert.ok(await page.getByRole('link',{name:/Projects/}).count());
    await capture();
    await page.keyboard.press('Enter');await page.waitForURL(origin+'/workspaces#tools');
    const projects=page.getByRole('link',{name:/Projects/});assert.equal(await projects.count(),1);
    assert.equal(await projects.getAttribute('href'),origin+'/projects');
    assert.deepEqual(navigations,['/workspaces']);
    assert.deepEqual(blocked,[]);
    assert.equal(local.db.prepare('SELECT total_changes() AS count').get().count,before);
  });
});


test('a separate account request reaches the scheduled job and provider review', async t=>{
  const worker=await selected('hipowerinc');
  const browser=await launchBrowser(chromium);t.after(()=>browser.close());
  const origin='https://admin.hipowerinc.com';
  for(const {width,colorScheme} of layouts) await t.test(width+'-'+colorScheme,async t=>{
    const site=await requestFixture(t,{worker});
    site.env.HIPOWER_JOBS_ENABLED='true';
    // All actions travel through the same compiled Worker and isolated SQLite.
    const path=await submit(site);const {book,start}=await choose(site,path);
    assert.equal((await book()).status,303);
    const job=site.portal.prepare('SELECT scheduled_start,scheduled_end,status FROM jobs').get();
    assert.equal(job.status,'scheduled');assert.equal(Date.parse(job.scheduled_start),Date.parse(start));
    assert.equal(Date.parse(job.scheduled_end)-Date.parse(start),90*60000);
    const counts=()=>['consumer_service_requests','jobs','lead_meter_events','payments'].map(table=>site.portal.prepare('SELECT count(*) AS n FROM '+table).get().n);
    assert.deepEqual(counts(),[1,1,1,0]);
    const context=await browser.newContext({viewport:{width,height:900},colorScheme,offline:true,serviceWorkers:'block',bypassCSP:false,javaScriptEnabled:false,hasTouch:width<768,reducedMotion:'reduce'});
    t.after(()=>context.close());const [name,value]=site.owner.split('=');await context.addCookies([{url:origin,name,value,httpOnly:true,secure:true}]);
    const blocked=[];await context.route('**/*',async route=>{
      const req=route.request(),url=new URL(req.url());
      if(url.origin!==origin||req.method()!=='GET'||!(url.pathname==='/jobs'&&['','?view=requests'].includes(url.search)||!url.search&&assets(url.pathname))){blocked.push(req.resourceType());return route.abort();}
      const response=await worker.fetch(new Request(url,{headers:await req.allHeaders()}),site.env);
      return route.fulfill({status:response.status,headers:Object.fromEntries(response.headers),body:Buffer.from(await response.arrayBuffer())});
    });
    const page=await context.newPage(), capture=observeJourney(t,page,worker);
    const response=await page.goto(origin+'/jobs');assert.equal(response.status(),200);assert.match(response.headers()['content-security-policy'],/script-src 'none'/);
    const reference=await page.getByText(/^Request reference/).innerText();
    await capture();await page.keyboard.press('Enter');await page.waitForURL(origin+'/jobs?view=requests');
    assert.equal(await page.getByRole('heading',{name:'Service requests',exact:true}).count(),1);
    // The current request queue intentionally contains only unbooked requests.
    assert.equal(await page.getByText(reference,{exact:true}).count(),0);
    assert.match(await page.locator('main').innerText(),/Requests without a linked booking/);
    const appointment=await site.open(path);assert.equal((await appointment.post('withdraw')).status,303);
    assert.deepEqual(counts(),[1,1,1,0]);assert.deepEqual(site.portal.prepare('SELECT scheduled_start,scheduled_end,status FROM jobs').get(),job);
    await page.goto(origin+'/jobs');assert.equal(await page.getByText(/Contact withdrawn/).count(),1);
    assert.deepEqual(blocked,[]);
  });
});
