// Run after building apps/t4bs/private locally; all browser requests are
// intercepted into independent SQLite fixtures. No hosted origin is contacted.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { generateKeyPairSync, randomBytes } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const {chromium}=createRequire(new URL('../../../tools/audit/package.json',import.meta.url))('playwright');
import { registrationDb } from '../../../libs/greenput/test/registration-d1.mjs';
import { registrationRoute } from '../src/registration-routes.js';
import { onRequest } from '../../../apps/t4bs/private/functions/_middleware.js';
import { launchBrowser } from '../../../tools/audit/visual-qa.mjs';
import { d1 } from '../../leads/test/_d1.mjs';
import { buildSeedSql } from '../../../tools/greenput/seed-all-domains.mjs';
import { compiledWorker, fingerprint } from './_compiled-worker.mjs';
import { interceptRenewal } from './_renewal-navigation.mjs';

const origin='https://play.t4bs.com', issuer='https://account.greenput.com';
const accountOrigin='https://account.t4bs.com';
const root=new URL('../../../apps/t4bs/private/',import.meta.url);
const types={js:'text/javascript',css:'text/css',svg:'image/svg+xml',json:'application/json',woff2:'font/woff2',png:'image/png',ico:'image/x-icon',txt:'text/plain'};
// A compiled run requires the *pair*. Never exercise a source router against
// a reviewed app bundle or use files from the developer build as a fallback.
const { T4BS_ARTIFACT_SHA256: pagesTree, TENANT_WORKER_SHA256: tenantSha } = process.env;
let pages, tenant;
if (pagesTree !== undefined || tenantSha !== undefined) {
  const { openArtifact, snapshot } = await import('../../../apps/t4bs/private/tests/operator-artifact.mjs');
  before(async () => {
    assert.match(pagesTree, /^[a-f0-9]{64}$/);
    assert.match(tenantSha, /^[a-f0-9]{64}$/);
    pages = await openArtifact(pagesTree);
    tenant = await compiledWorker(tenantSha);
  });
  after(() => {
    pages?.restore();
    assert.equal(snapshot().receipt.tree, pagesTree);
    assert.equal(fingerprint().sha256, tenantSha);
    console.log('T4BS Pages SHA-256', pagesTree, 'Tenant Worker SHA-256', tenantSha);
  });
}

function fixture(t) {
  const portal=registrationDb(t,['053-tenant-handoffs']);
  const game=new DatabaseSync(':memory:'); t.after(()=>game.close());
  game.exec(readFileSync(new URL('schema.sql',root),'utf8'));
  const migrations = new URL('migrations/',root);
  for (const name of readdirSync(migrations).filter(name=>name.endsWith('.sql')).sort())
    game.exec(readFileSync(new URL(name,migrations),'utf8'));
  game.exec("INSERT INTO puzzles(category,phrase,anchors) VALUES ('Testing','OPEN THE BOX','[]')");
  const stmt=(sql,args=[])=>({bind:(...values)=>stmt(sql,values),all:()=>({results:game.prepare(sql).all(...args)}),first:()=>game.prepare(sql).get(...args)??null,run:()=>({meta:game.prepare(sql).run(...args)})});
  const env={T4BS_PLAY_ENABLED:'true',GREENPUT_DB:portal.DB,GREENPUT_SESSIONS:portal.SESSIONS,INVITATION_KEY:crypto.randomUUID(),GREENPUT_HANDOFF_KEY:btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32)))), LEADS:{fetch: async url=>new URL(url).pathname==='/invitations/eligible'?Response.json({eligible:true}):new Response(null,{status:404})}};
  const challenges=new Map();
  env.OWNER_AUTH_SECRET=crypto.randomUUID();env.OWNER_EMAILS='owner@example.com';env.GREENPUT_OWNER_ID='fixture-owner';env.OWNER_HANDLES='studio';env.GAME_DB={prepare:sql=>stmt(sql)};
  env.LEADS.fetch=async (url,init)=>{const path=new URL(url).pathname;if(path==='/invitations/eligible')return Response.json({eligible:true});if(path==='/auth/passkeys')return Response.json({passkeys:[]});const data=JSON.parse(init?.body||'{}');if(path==='/auth/challenge'){challenges.set(data.challenge,data);return Response.json({ok:true})}if(path==='/auth/challenge/consume'){const match=challenges.get(data.challenge);challenges.delete(data.challenge);return new Response(null,{status:match?.purpose===data.purpose&&match?.rpId===data.rpId?200:404})}return new Response(null,{status:404})};
  const store={getActiveByHostname:hostname=>({hostname,canonicalOrigin:'https://'+hostname,role:'public_apex',config:{status:'published',manifest:{siteId:hostname.split('.')[0]}}})};
  const stores=[game,portal.db];
  if (tenant) {
    const site=d1();
    stores.push(site.db);
    t.after(()=>site.db.close());
    site.db.exec(buildSeedSql());
    env.DB=site.DB;
  }
  const worker=request=>tenant ? tenant.fetch(request,env) : registrationRoute(request,env,{store});
  const asset={fetch(request){
    const url=new URL(request.url), name=url.pathname.slice(1);
    assert.equal(url.origin,origin);
    if(!/^(?:[\w.-]+\/)*[\w.-]+$/.test(name)||name.includes('..'))return new Response(null,{status:404});
    const bytes=pages ? pages.files.get(url.pathname) : readFileSync(new URL('dist/'+name,root));
    if(!bytes) return new Response(null,{status:404});
    return new Response(bytes,{headers:{'content-type':types[name.split('.').at(-1)]??'application/octet-stream'}});
  }};
  const gameEnv={DB:{prepare:sql=>stmt(sql)},ASSETS:asset,ADMIN_HANDLES:'studio',OWNER:{fetch:(url,init)=>worker(new Request(url,init))}};
  const play=request=>pages ? pages.worker.fetch(request,gameEnv,{waitUntil(){}})
    : onRequest({request,env:gameEnv,next:()=>asset.fetch(request)});
  const post=(who,path,body)=>worker(new Request(issuer+path,{method:'POST',headers:{origin:issuer,cookie:who.cookie,'content-type':'application/json'},body:JSON.stringify(body)}));
  const admin=portal.account('manager');portal.assign('t4bs',admin.subject,'admin');
  async function claim(member, destination) {
    const auth=await post(member,'/api/session/authorize',{hostname:new URL(destination).hostname});
    assert.equal(auth.status,200);
    const {proof}=await auth.json();
    const request=new Request(destination+'/api/session/claim',{
      method:'POST',headers:{origin:issuer},body:new URLSearchParams({proof}),
    });
    const res=destination===origin ? await play(request) : await worker(request);
    assert.equal(res.status,303);
    assert.equal(res.headers.get('location'),destination===origin ? '/' : '/membership');
    const cookies=res.headers.getSetCookie();
    assert.equal(cookies.length,1);
    const [cookie,...attributes]=cookies[0].split(/;\s*/);
    assert.ok(cookie.startsWith('__Host-gp-tenant='));
    for(const required of ['Secure','HttpOnly','Path=/','SameSite=Lax']) assert.ok(attributes.includes(required));
    assert.ok(!attributes.some(attribute=>/^domain=/i.test(attribute)));
    return cookie;
  }
  async function enroll(name, paired=false){
    const member=portal.account(name);
    const {result:[{id}]}=await(await post(admin,'/api/registration/t4bs/review',{emails:[member.email]})).json();
    const {result:{token}}=await(await post(admin,'/api/registration/t4bs/approve',{id,email:member.email})).json();
    assert.equal((await post(member,'/api/registration/t4bs/accept',{token})).status,200);
    const cookie=await claim(member,origin);
    const accountCookie=paired ? await claim(member,accountOrigin) : undefined;
    return {...member,invitation:id,cookie,accountCookie};
  }
  async function endPlayer(member){
    const review=await post(admin,'/api/registration/t4bs/review-player',{email:member.email});
    assert.equal(review.status,200);
    const {result:{id,confirmation}}=await review.json();
    assert.equal(id,member.invitation);
    assert.equal((await post(admin,'/api/registration/t4bs/end-player',{id,confirmation})).status,200);
  }
  const changes=()=>stores.map(db=>db.prepare('SELECT total_changes() AS count').get().count);
  return {play,enroll,game,endPlayer,worker,changes};
}

// Preserve every Set-Cookie and intercept the redirect after logout, too.
async function intercept(page,play,errors){
  page.on('pageerror',e=>errors.push(e.name));
  page.on('console',m=>{if(/content[- ]security[- ]policy/i.test(m.text()))errors.push('CSP violation')});
  await interceptRenewal(page,{worker:{fetch:play}},{owner:origin,failures:errors},async req=>{
    const res=await play(req);
    if(res.status>=400) errors.push(new URL(req.url).pathname+' '+res.status);
    return res;
  });
}

test('invited game accepts touch and keyboard guesses and safely logs out on the compiled browser surface',async t=>{
  const browser=await launchBrowser(chromium); t.after(()=>browser.close());
  for(const [width,touch,colorScheme] of [[390,true,'dark'],[1440,false,'light']]) await t.test(String(width),async t=>{
    const {play,enroll,game}=fixture(t);
    const who=await enroll('player');
    const page=await browser.newPage({viewport:{width,height:844},hasTouch:touch,colorScheme,serviceWorkers:'block',offline:true});
    t.after(()=>page.close()); page.setDefaultTimeout(5000);
    await page.context().addCookies([{url:origin,name:who.cookie.split('=')[0],value:who.cookie.split('=')[1],secure:true,httpOnly:true}]);
    const errors=[];
    await intercept(page,play,errors);
    const received=path=>page.waitForResponse(r=>r.url()===origin+path);
    const [home,session]=await Promise.all([page.goto(origin),received('/api/session')]);
    assert.equal(home.status(),200);assert.equal(session.status(),200);
    assert.equal(home.headers()['x-t4bs-ssr'],'bn');
    assert.match(home.headers()['content-security-policy'],/script-src 'self'/);
    const key=k=>page.locator('[data-kb-key="'+k+'"]:enabled').first();
    await key('O').waitFor();
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
    const guess=received('/api/guess');
    if(touch) for(const k of [...'OPEN','ENTER']) await key(k).tap();
    else for(const k of [...'open','Enter']) await page.keyboard.press(k);
    const res=await guess;assert.equal(res.status(),200);
    const round=await res.json();assert.deepEqual(round.wordSolved,[true,false,false]);
    const row=game.prepare("SELECT state FROM sessions WHERE id=?").get(round.sessionId);
    assert.deepEqual(JSON.parse(row.state).wordSolved, round.wordSolved);
    assert.deepEqual(errors,[]);
    await page.reload(); await page.getByRole('button',{name:/^Sign out of player_/}).waitFor();
    const logout=received('/owner/logout');await page.getByRole('button',{name:/^Sign out of player_/}).click();
    assert.equal((await logout).status(),303); await page.waitForURL(origin+'/signed-out');
    assert.match(await page.locator('body').innerText(),/Signed out/);
    assert.ok(!(await page.context().cookies(origin)).some(cookie=>cookie.name==='__Host-gp-tenant'));
    assert.equal((await play(new Request(origin+'/api/auth/me',{headers:{cookie:who.cookie}}))).status,403);
    assert.deepEqual(errors,[]);
  });
});

test('one reviewed revocation ends both host-local sessions and preserves the other player and recorded result',async t=>{
  const {play,worker,enroll,endPlayer,game,changes}=fixture(t);
  const first=await enroll('first',true), other=await enroll('other',true);
  assert.equal(new Set([first.cookie,first.accountCookie,other.cookie,other.accountCookie]).size,4);
  const history=cookie=>worker(new Request(accountOrigin+'/membership',{headers:{cookie}}));
  const current=cookie=>play(new Request(origin+'/api/auth/me',{headers:{cookie}}));
  const move=async(path,body)=>{
    const response=await play(new Request(origin+path,{
      method:'POST',headers:{origin,cookie:first.cookie,'content-type':'application/json'},
      body:JSON.stringify(body),
    }));
    assert.equal(response.status,200);
    return response.json();
  };
  const {sessionId}=await move('/api/session',{mode:'daily',puzzleId:1});
  const result=await move('/api/allin',{sessionId,wordsGuess:['OPEN','THE','BOX']});
  assert.equal(result.finished,'won');
  const rows=()=>game.prepare('SELECT player_key,day,outcome,score FROM daily_results').all();
  const recorded=rows();
  assert.equal(recorded.length,1);
  assert.equal(recorded[0].score,result.daily.score);

  const active=async(member,solved)=>{
    const self=await current(member.cookie);
    assert.equal(self.status,200);
    const {user}=await self.json();
    assert.equal(user.role,'user');
    const response=await history(member.accountCookie);
    assert.equal(response.status,200);
    assert.match(response.headers.get('cache-control'),/no-store/);
    const html=await response.text();
    assert.match(html,/Your player access is active/);
    if(solved) assert.ok(html.includes('Solved · '+result.daily.score+' point'));
    else {
      assert.match(html,/Finish a daily puzzle to see your first result/);
      assert.doesNotMatch(html,/Solved ·/);
    }
    return user.progress;
  };
  const before=changes();
  const player=await active(first,true), peer=await active(other,false);
  assert.ok(player && peer && player!==peer);
  assert.equal((await history(first.cookie)).status,403);
  assert.equal((await current(first.accountCookie)).status,403);
  assert.deepEqual(changes(),before,'host checks changed storage');

  await endPlayer(first);
  const revoked=changes();
  assert.equal((await current(first.cookie)).status,403);
  const denied=await history(first.accountCookie);
  assert.equal(denied.status,403);
  assert.doesNotMatch(await denied.text(),/Solved ·|Your player access is active/);
  assert.equal(await active(other,false),peer);
  assert.deepEqual(changes(),revoked,'reads after revocation changed storage');
  assert.deepEqual(rows(),recorded);
});

test('owner passkey on t4bs.com opens staff routes denied to an invited player before and after revocation', async t => {
  const {play,game,enroll,endPlayer,changes}=fixture(t);
  const credentialId=randomBytes(32), {privateKey,publicKey}=generateKeyPairSync('ec',{namedCurve:'prime256v1'});
  game.prepare("INSERT INTO users(id,handle,role) VALUES('fixture-owner','studio','admin')").run();
  game.prepare('INSERT INTO credentials(id,user_id,public_key,counter) VALUES(?,?,?,0)').run(credentialId.toString('base64url'),'fixture-owner',publicKey.export({type:'spki',format:'der'}).toString('base64url'));
  const browser=await launchBrowser(chromium);t.after(()=>browser.close());
  const page=await browser.newPage({viewport:{width:390,height:844},serviceWorkers:'block',offline:true});t.after(()=>page.close());page.setDefaultTimeout(5000);
  const cdp=await page.context().newCDPSession(page);
  await cdp.send('WebAuthn.enable');
  const {authenticatorId}=await cdp.send('WebAuthn.addVirtualAuthenticator',{options:{protocol:'ctap2',transport:'internal',hasResidentKey:true,hasUserVerification:true,isUserVerified:true,automaticPresenceSimulation:true}});
  await cdp.send('WebAuthn.addCredential',{authenticatorId,credential:{credentialId:credentialId.toString('base64'),isResidentCredential:false,rpId:'t4bs.com',privateKey:privateKey.export({type:'pkcs8',format:'der'}).toString('base64'),signCount:1}});
  const errors=[];
  await intercept(page,play,errors);
  const home=await page.goto(origin+'/owner/login');assert.equal(home.status(),200);
  const options=page.waitForResponse(r=>r.url()===origin+'/owner/api/auth/login/options');
  const verified=page.waitForResponse(r=>r.url()===origin+'/owner/api/auth/login/verify');
  await page.getByRole('button',{name:'Sign in with passkey'}).click();
  assert.equal((await(await options).json()).rpId,'t4bs.com');
  assert.equal((await verified).status(),200);
  await page.waitForURL(origin+'/');
  await page.getByRole('button',{name:/Sign out of studio/}).waitFor();
  assert.ok(game.prepare('SELECT counter FROM credentials WHERE id=?').get(credentialId.toString('base64url')).counter>0);

  // Both identities use the same game and registration stores. A generic
  // missing route, login redirect or signed-out shell is not a role check.
  const player=await enroll('player');
  const read=path=>play(new Request(origin+path,{headers:{cookie:player.cookie}}));
  const self=await read('/api/auth/me');
  assert.equal(self.status,200);
  const {user}=await self.json();
  assert.equal(user.role,'user');
  assert.equal(user.isAdmin,false);
  assert.equal(user.isModerator,false);
  const staff=[
    ['/admin','admin-tabs','/api/admin/catalogue'],
    ['/moderate','queue','/api/moderate/pending'],
  ];
  async function denied(path){
    const res=await read(path);
    assert.equal(res.status,403,path);
    assert.match(res.headers.get('cache-control'),/no-store/);
    assert.equal(await res.text(),'');
  }
  for(const [path,region,api] of staff){
    const view=await page.goto(origin+path);
    assert.equal(view.status(),200);
    assert.equal(view.url(),origin+path);
    assert.equal(view.headers()['x-t4bs-ssr'],'bn');
    await page.locator('[data-bn-region="'+region+'"]').first().waitFor();
    const list=await page.evaluate(async url=>{
      const res=await fetch(url);
      return {status:res.status,rows:await res.json()};
    },api);
    assert.equal(list.status,200,api);
    assert.ok(Array.isArray(list.rows));
    if(path==='/admin') assert.ok(list.rows.some(row=>row.phrase==='OPEN THE BOX'));
    const beforeDenied=changes();
    await denied(path);
    await denied(api);
    assert.deepEqual(changes(),beforeDenied,'denied staff requests changed storage');
  }
  await endPlayer(player);
  const revoked=changes();
  await denied('/api/auth/me');
  for(const [path,,api] of staff){
    await denied(path);
    await denied(api);
  }
  assert.deepEqual(changes(),revoked,'revoked access changed storage');
  assert.deepEqual(errors,[]);
});
