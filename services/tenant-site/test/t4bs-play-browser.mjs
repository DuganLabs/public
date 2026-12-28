// Run after building apps/t4bs/private locally; all browser requests are
// intercepted into independent SQLite fixtures. No hosted origin is contacted.
import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { generateKeyPairSync, randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const {chromium}=createRequire(new URL('../../../tools/audit/package.json',import.meta.url))('playwright');
import { registrationDb } from '../../../libs/greenput/test/registration-d1.mjs';
import { registrationRoute } from '../src/registration-routes.js';
import { onRequest } from '../../../apps/t4bs/private/functions/_middleware.js';
import { launchBrowser } from '../../../tools/audit/visual-qa.mjs';

const origin='https://play.t4bs.com', issuer='https://account.greenput.com';
const root=new URL('../../../apps/t4bs/private/',import.meta.url);
const types={js:'text/javascript',css:'text/css',svg:'image/svg+xml',json:'application/json',woff2:'font/woff2',png:'image/png',ico:'image/x-icon',txt:'text/plain'};
function fixture(t) {
  const portal=registrationDb(t,['053-tenant-handoffs']);
  const game=new DatabaseSync(':memory:'); t.after(()=>game.close());
  for(const name of ['schema.sql','migrations/0001_roles_and_share_cards.sql','migrations/0002_share_cards_puzzle_id.sql','migrations/0004_v2_engine.sql','migrations/0005_daily_schedule.sql','migrations/0006_submission_reason.sql']) game.exec(readFileSync(new URL(name,root),'utf8'));
  game.exec("INSERT INTO puzzles(category,phrase,anchors) VALUES ('Testing','OPEN THE BOX','[]')");
  const stmt=(sql,args=[])=>({bind:(...values)=>stmt(sql,values),all:()=>({results:game.prepare(sql).all(...args)}),first:()=>game.prepare(sql).get(...args)??null,run:()=>({meta:game.prepare(sql).run(...args)})});
  const env={T4BS_PLAY_ENABLED:'true',GREENPUT_DB:portal.DB,GREENPUT_SESSIONS:portal.SESSIONS,INVITATION_KEY:crypto.randomUUID(),GREENPUT_HANDOFF_KEY:btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32)))), LEADS:{fetch: async url=>new URL(url).pathname==='/invitations/eligible'?Response.json({eligible:true}):new Response(null,{status:404})}};
  const challenges=new Map();
  env.OWNER_AUTH_SECRET=crypto.randomUUID();env.OWNER_EMAILS='owner@example.com';env.GREENPUT_OWNER_ID='fixture-owner';env.OWNER_HANDLES='studio';env.GAME_DB={prepare:sql=>stmt(sql)};
  env.LEADS.fetch=async (url,init)=>{const path=new URL(url).pathname;if(path==='/invitations/eligible')return Response.json({eligible:true});if(path==='/auth/passkeys')return Response.json({passkeys:[]});const data=JSON.parse(init?.body||'{}');if(path==='/auth/challenge'){challenges.set(data.challenge,data);return Response.json({ok:true})}if(path==='/auth/challenge/consume'){const match=challenges.get(data.challenge);challenges.delete(data.challenge);return new Response(null,{status:match?.purpose===data.purpose&&match?.rpId===data.rpId?200:404})}return new Response(null,{status:404})};
  const store={getActiveByHostname:hostname=>({hostname,canonicalOrigin:'https://'+hostname,role:'public_apex',config:{status:'published',manifest:{siteId:hostname.split('.')[0]}}})};
  const worker=(request)=>registrationRoute(request,env,{store});
  const asset={fetch(request){const name=new URL(request.url).pathname.slice(1); if(!/^(?:[\w.-]+\/)*[\w.-]+$/.test(name)||name.includes('..'))return new Response(null,{status:404});try{return new Response(readFileSync(new URL('dist/'+name,root)),{headers:{'content-type':types[name.split('.').at(-1)]??'application/octet-stream'}})}catch{return new Response(null,{status:404})}}};
  const gameEnv={DB:{prepare:sql=>stmt(sql)},ASSETS:asset,ADMIN_HANDLES:'studio',OWNER:{fetch:(url,init)=>worker(new Request(url,init))}};
  const play=request=>onRequest({request,env:gameEnv,next:()=>asset.fetch(request)});
  const post=(who,path,body)=>worker(new Request(issuer+path,{method:'POST',headers:{origin:issuer,cookie:who.cookie,'content-type':'application/json'},body:JSON.stringify(body)}));
  const admin=portal.account('manager');portal.assign('t4bs',admin.subject,'admin');
  async function enroll(name){
    const member=portal.account(name);
    const {result:[{id}]}=await(await post(admin,'/api/registration/t4bs/review',{emails:[member.email]})).json();
    const {result:{token}}=await(await post(admin,'/api/registration/t4bs/approve',{id,email:member.email})).json();
    assert.equal((await post(member,'/api/registration/t4bs/accept',{token})).status,200);
    const {proof}=await(await post(member,'/api/session/authorize',{hostname:'play.t4bs.com'})).json();
    const res=await play(new Request(origin+'/api/session/claim',{method:'POST',headers:{origin:issuer},body:new URLSearchParams({proof})}));
    assert.equal(res.status,303);return {...member,cookie:res.headers.get('set-cookie').split(';')[0]};
  }
  return {play,enroll,game,portal};
}

test('invited game accepts touch and keyboard guesses and safely logs out on the compiled browser surface',async t=>{
  const browser=await launchBrowser(chromium); t.after(()=>browser.close());
  for(const [width,touch,colorScheme] of [[390,true,'dark'],[1440,false,'light']]) await t.test(String(width),async t=>{
    const {play,enroll}=fixture(t);
    const who=await enroll('player');
    const page=await browser.newPage({viewport:{width,height:844},hasTouch:touch,colorScheme,serviceWorkers:'block',offline:true});
    t.after(()=>page.close()); page.setDefaultTimeout(5000);
    await page.context().addCookies([{url:origin,name:who.cookie.split('=')[0],value:who.cookie.split('=')[1],secure:true,httpOnly:true}]);
    const errors=[];page.on('pageerror',e=>errors.push(e.message));
    await page.route('**/*',async route=>{
      const req=route.request(),url=new URL(req.url());
      if(url.origin!==origin){errors.push('external resource '+url.hostname);return route.abort()}
      const res=await play(new Request(url,{headers:await req.allHeaders(),method:req.method(),body:req.postDataBuffer()}));
      if(res.status>=400) errors.push(url.pathname+" "+res.status); return route.fulfill({status:res.status,headers:Object.fromEntries(res.headers),body:Buffer.from(await res.arrayBuffer())});
    });
    const received=path=>page.waitForResponse(r=>r.url()===origin+path);
    const [home,session]=await Promise.all([page.goto(origin),received('/api/session')]);
    assert.equal(home.status(),200);assert.equal(session.status(),200);
    const key=k=>page.locator('[data-kb-key="'+k+'"]:enabled').first();
    await key('O').waitFor();
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
    const guess=received('/api/guess');
    if(touch) for(const k of [...'OPEN','ENTER']) await key(k).tap();
    else for(const k of [...'open','Enter']) await page.keyboard.press(k);
    const res=await guess;assert.equal(res.status(),200);
    const round=await res.json();assert.deepEqual(round.wordSolved,[true,false,false]);
    assert.deepEqual(errors,[]);
    await page.reload(); await page.getByRole('button',{name:/^Sign out of player_/}).waitFor();
    const logout=received('/owner/logout');await page.getByRole('button',{name:/^Sign out of player_/}).click();
    assert.equal((await logout).status(),303); await page.waitForURL(origin+'/signed-out');
    assert.match(await page.locator('body').innerText(),/Signed out/);
    assert.deepEqual(errors,[]);
  });
});

test('forwarded owner passkey login verifies a newly generated synthetic credential on the unchanged t4bs.com RP', async t => {
  const {play,game}=fixture(t);
  const credentialId=randomBytes(32), {privateKey,publicKey}=generateKeyPairSync('ec',{namedCurve:'prime256v1'});
  game.prepare("INSERT INTO users(id,handle,role) VALUES('fixture-owner','studio','admin')").run();
  game.prepare('INSERT INTO credentials(id,user_id,public_key,counter) VALUES(?,?,?,0)').run(credentialId.toString('base64url'),'fixture-owner',publicKey.export({type:'spki',format:'der'}).toString('base64url'));
  const browser=await launchBrowser(chromium);t.after(()=>browser.close());
  const page=await browser.newPage({viewport:{width:390,height:844},serviceWorkers:'block',offline:true});t.after(()=>page.close());page.setDefaultTimeout(5000);
  const cdp=await page.context().newCDPSession(page);
  await cdp.send('WebAuthn.enable');
  const {authenticatorId}=await cdp.send('WebAuthn.addVirtualAuthenticator',{options:{protocol:'ctap2',transport:'internal',hasResidentKey:true,hasUserVerification:true,isUserVerified:true,automaticPresenceSimulation:true}});
  await cdp.send('WebAuthn.addCredential',{authenticatorId,credential:{credentialId:credentialId.toString('base64'),isResidentCredential:false,rpId:'t4bs.com',privateKey:privateKey.export({type:'pkcs8',format:'der'}).toString('base64'),signCount:1}});
  const errors=[];page.on('pageerror',e=>errors.push(e.name));
  await page.route('**/*',async route=>{const req=route.request(),url=new URL(req.url());if(url.origin!==origin){errors.push('external resource '+url.hostname);return route.abort()}const res=await play(new Request(url,{headers:await req.allHeaders(),method:req.method(),body:req.postDataBuffer()}));if(res.status>=400)errors.push(url.pathname+' '+res.status);return route.fulfill({status:res.status,headers:Object.fromEntries(res.headers),body:Buffer.from(await res.arrayBuffer())})});
  const home=await page.goto(origin+'/owner/login');assert.equal(home.status(),200);
  const options=page.waitForResponse(r=>r.url()===origin+'/owner/api/auth/login/options');
  const verified=page.waitForResponse(r=>r.url()===origin+'/owner/api/auth/login/verify');
  await page.getByRole('button',{name:'Sign in with passkey'}).click();
  assert.equal((await(await options).json()).rpId,'t4bs.com');
  assert.equal((await verified).status(),200);
  await page.waitForURL(origin+'/');
  await page.getByRole('button',{name:/Sign out of studio/}).waitFor();
  assert.ok(game.prepare('SELECT counter FROM credentials WHERE id=?').get(credentialId.toString('base64url')).counter>0);
  assert.deepEqual(errors,[]);
});