import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import '../../leads/test/_ts.mjs';
import leads from '../../leads/src/index.js';
import { d1 } from '../../leads/test/_d1.mjs';
import { buildSeedSql, loadAllDomainConfigs } from '../../../tools/greenput/seed-all-domains.mjs';
import { signOwnerSession, OWNER_SESSION_COOKIE } from '@duganlabs/basenative';
import { createTenantSiteWorker } from '../src/index.js';
import { OWNER_MOUNTS } from '../src/private-hosts.js';
import { launchBrowser } from '../../../tools/audit/visual-qa.mjs';

const { chromium } = createRequire(new URL('../../../tools/audit/package.json',import.meta.url))('playwright');
const identity='owner@example.test';
const mailbox=slug=>'synthetic-'+slug+'+'+'long'.repeat(12)+'@example.test';

async function fixture(t) {
  const {db,DB}=d1();
  db.exec(buildSeedSql());
  t.after(()=>db.close());
  const configs=loadAllDomainConfigs();
  const rows=configs.filter(c=>c.slug!=='boxsized');
  const insert=db.prepare("INSERT INTO leads (email,name,interest,source,host,consent_version,status,confirmed_at) VALUES (?,?,?,?,?,'synthetic','confirmed','2026-12-01T20:00:00.000Z')");
  for(const {slug,domain} of rows) insert.run(mailbox(slug),'Synthetic '+slug,'Example visit',slug,domain);
  db.prepare("INSERT INTO leads (email,source,host,consent_version,status) VALUES ('pending@example.test','hipowerinc','hipowerinc.com','synthetic','pending')").run();
  const calls=[]; let unavailable=false;
  const env={DB,OWNER_AUTH_SECRET:crypto.randomUUID(),OWNER_EMAILS:identity,LEADS:{
    fetch:async(input,init)=>{
      const req=new Request(input,init);
      const url=new URL(req.url);
      calls.push({path:url.pathname,source:url.searchParams.get('source'),q:url.searchParams.get('q'),format:url.searchParams.get('format')});
      if(unavailable&&url.pathname==='/leads')return new Response(null,{status:503});
      return leads.fetch(req,{DB},{waitUntil(){}});
    }
  }};
  const worker=createTenantSiteWorker();
  const token=await signOwnerSession(identity,env.OWNER_AUTH_SECRET);
  const request=(url,init={})=>worker.fetch(new Request(url,{...init,headers:{cookie:OWNER_SESSION_COOKIE+'='+token,...(init.headers??{})}}),env);
  return {configs,rows,calls,request,worker,env,token,setUnavailable:v=>{unavailable=v;}};
}

test('all eleven owner mounts enforce scoped records, CSV, retries and logout destinations on isolated D1',async t=>{
  const x=await fixture(t);
  assert.equal(x.configs.length,11);
  for(const {slug,domain} of x.configs){
    const origin='https://private.'+domain,mount=OWNER_MOUNTS[slug]??'',leadsUrl=origin+mount+'/leads';
    const filter=slug==='duganlabs'?'hipowerinc':slug;
    const q='synthetic-'+filter;
    // The studio can select a source; all other owner hubs have a fixed site scope.
    const query='?source='+encodeURIComponent(slug==='duganlabs'?filter:'duganlabs')+'&q='+encodeURIComponent(q);
    const res=await x.request(leadsUrl+query);
    assert.equal(res.status,200,slug);
    const html=await res.text();
    const found=filter!=='boxsized';
    assert.equal(html.includes(mailbox(filter)),found,slug+' exact scoped record');
    assert.doesNotMatch(html,/Leads unavailable/);
    if(!found)assert.match(html,/No matching signups/);
    assert.doesNotMatch(html,/pending@example\.test/);
    for(const row of x.rows.filter(c=>c.slug!==filter))assert.ok(!html.includes(mailbox(row.slug)),slug+' excludes '+row.slug);
    const csv=await x.request(leadsUrl+'.csv'+query);
    assert.equal(csv.status,200,slug+' csv');
    assert.match(csv.headers.get('content-type'),/^text\/csv/);
    const csvText=await csv.text();
    assert.equal(csvText.includes(mailbox(filter)),found);
    for(const row of x.rows.filter(c=>c.slug!==filter))assert.ok(!csvText.includes(mailbox(row.slug)));
    assert.ok(x.calls.some(c=>c.path==='/leads'&&c.source===filter&&c.q===q&&c.format==='csv'));
    x.setUnavailable(true);
    const unavailable=await x.request(leadsUrl+query);
    const body=await unavailable.text();
    assert.match(body,/Leads unavailable/);
    assert.match(body,/Retry leads/);
    assert.ok(body.includes('q='+q));
    if(slug==='duganlabs')assert.ok(body.includes('source='+filter+'&amp;q='+q));
    assert.ok(!body.includes(mailbox(filter)));
    const failedCsv=await x.request(leadsUrl+'.csv'+query);
    const retry=await failedCsv.text();
    assert.match(retry,/CSV unavailable/);
    assert.match(retry,/Retry export/);
    assert.ok(retry.includes('q='+q));
    if(slug==='duganlabs')assert.ok(retry.includes('source='+filter+'&amp;q='+q));
    const unavailableHub=await x.request(origin+mount+'/');
    assert.match(await unavailableHub.text(),/Signup counts unavailable/);
    x.setUnavailable(false);
    const recovered=await x.request(leadsUrl+query);
    assert.equal((await recovered.text()).includes(mailbox(filter)),found);
    const out=await x.request(origin+mount+'/logout');
    assert.equal(out.status,302,slug+' sign out');
    const target=new URL(out.headers.get('location'),origin);
    assert.equal(target.pathname,mount+'/login');
    assert.match(out.headers.get('set-cookie'),new RegExp(OWNER_SESSION_COOKIE+'=;[^]*Max-Age=0','i'));
    const jsonLogout=await x.request(origin+mount+'/api/auth/logout',{method:'POST'});
    assert.equal(jsonLogout.status,200,slug+' JSON sign out');
    assert.deepEqual(await jsonLogout.json(),{ok:true});
    assert.match(jsonLogout.headers.get('set-cookie'),/Max-Age=0/i);
  }
});

test('private hubs and Leads retain mounted navigation, appearance and keyboard focus on every origin',async t=>{
  const x=await fixture(t);
  const browser=process.env.CHROMIUM_PATH?await chromium.launch({executablePath:process.env.CHROMIUM_PATH}):await launchBrowser(chromium);
  t.after(()=>browser.close());
  for(const {slug,domain} of x.configs)for(const {width,colorScheme} of [{width:390,colorScheme:'dark'},{width:1440,colorScheme:'light'}]){
    await t.test(slug+'-'+width+'-'+colorScheme,async t=>{
      const mount=OWNER_MOUNTS[slug]??'',origin='https://private.'+domain;
      const blocked=[],errors=[];
      const allowed=path=>[mount||'/',mount+'/',mount+'/leads',mount+'/logout',mount+'/login'].includes(path)||
        path.startsWith(mount+'/_bn/fonts/')||path.startsWith('/favicon')||path.startsWith(mount+'/favicon');
      // The browser talks only to an ephemeral loopback server. It forwards
      // local requests into the synthetic Worker (not DNS/the Internet), so
      // native redirect and Set-Cookie processing are exercised by Chromium.
      const server=createServer(async (req,res)=>{
        try {
          const target=new URL(req.url,origin);
          if(req.method!=='GET'||target.origin!==origin||!allowed(target.pathname)){
            blocked.push(req.method+' '+target.pathname);res.writeHead(403);res.end();return;
          }
          const headers=new Headers();
          for(const [key,value] of Object.entries(req.headers))if(value!==undefined)headers.set(key,Array.isArray(value)?value.join(', '):value);
          headers.set('host',target.hostname);
          const response=await x.worker.fetch(new Request(target,{headers}),x.env);
          for(const [key,value] of response.headers) {
            if(key==='set-cookie') continue;
            if(key==='location'){
              const dest=new URL(value,origin);
              assert.equal(dest.origin,origin);
              res.setHeader(key,dest.pathname+dest.search+dest.hash);
            } else res.setHeader(key,value);
          }
          if(response.headers.getSetCookie().length)res.setHeader('set-cookie',response.headers.getSetCookie());
          res.writeHead(response.status);res.end(Buffer.from(await response.arrayBuffer()));
        }catch(error){errors.push(error.message);if(!res.headersSent)res.writeHead(500);res.end();}
      });
      await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
      t.after(()=>new Promise(resolve=>server.close(resolve)));
      const loopback='http://127.0.0.1:'+server.address().port;
      const context=await browser.newContext({bypassCSP:false,serviceWorkers:'block',reducedMotion:'reduce',
        colorScheme,hasTouch:width<768,viewport:{width,height:900}});
      t.after(()=>context.close());
      await context.addCookies([{url:loopback+'/',name:OWNER_SESSION_COOKIE,value:x.token,secure:true,httpOnly:true,sameSite:'Lax'}]);
      await context.route('**/*',async route=>{
        const req=route.request(),url=new URL(req.url());
        // The login page starts an optional passkey-options probe on load.
        // This regression verifies logout navigation, not a new enrollment
        // or sign-in. Keep that single background probe inert and local.
        if(url.origin===loopback&&req.method()==='POST'&&url.pathname===mount+'/api/auth/login/options'){
          return route.fulfill({status:503,contentType:'application/json',body:'{"error":"fixture-only"}'});
        }
        if(url.origin!==loopback||req.method()!=='GET'){
          blocked.push(req.method()+' '+url.origin+url.pathname);return route.abort();
        }
        return route.continue();
      });
      const page=await context.newPage();page.setDefaultTimeout(4500);
      page.on('pageerror',e=>errors.push(e.message));
      async function fit(){
        assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'document fits width');
        assert.equal(await page.getByRole('main').count(),1);
        assert.equal(await page.locator('h1').count(),1);
      }
      const hub=await page.goto(loopback+mount+'/');
      assert.equal(hub.status(),200);await fit();
      assert.match(hub.headers()['cache-control'],/no-store/);
      await page.keyboard.press('Tab');await page.locator('a.skip:focus').waitFor();
      await page.keyboard.press('Enter');await page.locator('main#main:focus').waitFor();
      const theme=page.locator('footer fieldset[data-bn="appearance"]');
      await theme.waitFor({state:'visible'});
      const chosen=colorScheme==='light'?'dark':'light';
      const radio=theme.locator('input[value="'+chosen+'"]');
      if(width<768)await radio.tap();else await radio.check();
      assert.equal(await page.locator('html').getAttribute('data-theme'),chosen);
      const filter=slug==='duganlabs'?'hipowerinc':slug;
      const q='synthetic-'+filter;
      const url=loopback+mount+'/leads?source='+encodeURIComponent(filter)+'&q='+encodeURIComponent(q);
      const response=await page.goto(url);
      assert.equal(response.status(),200);await fit();
      assert.equal(await page.locator('html').getAttribute('data-theme'),chosen);
      assert.equal(await page.getByText(mailbox(filter),{exact:true}).count(),filter==='boxsized'?0:1);
      if(slug==='duganlabs'){
        const filterSummary=page.locator('summary').filter({hasText:'Filter by site'});
        if(width<768)await filterSummary.tap();else await filterSummary.press('Enter');
        const filterNav=page.getByRole('navigation',{name:'Filter by site'});
        assert.equal(await filterNav.getByRole('link',{name:filter,exact:true}).getAttribute('aria-current'),'page');
        await filterNav.getByRole('link',{name:'duganlabs',exact:true}).click();
        await page.waitForURL(url=>url.searchParams.get('source')==='duganlabs');
        assert.equal(new URL(page.url()).searchParams.get('q'),q);
        assert.equal(await page.getByText(mailbox(filter),{exact:true}).count(),0);
        assert.match(await page.locator('main').innerText(),/No matching signups/);
        await page.goto(url);
      }
      const input=page.getByRole('searchbox',{name:'Search leads'});
      assert.equal(await input.inputValue(),q);
      await input.press('Tab');
      const search=page.getByRole('button',{name:'Search',exact:true});
      assert.ok(await search.evaluate(el=>document.activeElement===el&&el.matches(':focus-visible')&&getComputedStyle(el).outlineStyle!=='none'));
      await page.keyboard.press('Tab');
      const clear=page.getByRole('link',{name:'Clear search'});
      assert.ok(await clear.evaluate(el=>document.activeElement===el&&el.matches(':focus-visible')));
      const system=theme.locator('input[value="system"]');
      if(width<768)await system.tap();else await system.check();
      assert.equal(await page.locator('html').getAttribute('data-theme'),null);
      assert.equal(await input.inputValue(),q);
      await page.reload();
      assert.equal(await page.locator('html').getAttribute('data-theme'),null);
      const signOut=page.getByRole('link',{name:'Sign out',exact:true});
      await Promise.all([page.waitForURL(loopback+mount+'/login'),signOut.click()]);
      assert.equal(new URL(page.url()).pathname,mount+'/login');
      assert.equal((await context.cookies()).some(c=>c.name===OWNER_SESSION_COOKIE),false);
      await page.goto(loopback+mount+'/');
      assert.equal(new URL(page.url()).pathname,mount+'/login');
      assert.deepEqual(blocked,[]);
      assert.deepEqual(errors,[]);
    });
  }
});
