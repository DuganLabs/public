// Same API dispatcher, owner Worker and two independent SQLite stores as the
// deployed topology. Only KV, the two private bindings and test logins are local.
import { readFileSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { randomBytes, generateKeyPairSync } from 'node:crypto';
import { guardMailer } from '../../../libs/greenput/src/unsubscribe.js';
import { memberRehearsal } from './member-rehearsal.mjs';
import leads from '../../leads/src/index.js';
import { signOwnerSession, OWNER_SESSION_COOKIE } from '@duganlabs/basenative';
import { passkeySubject } from '@duganlabs/basenative/auth/webauthn';
import api, { PublicationGrants } from '../../../apps/greenput-platform/workspace/apps/api/src/index.ts';
import { hashEmail } from '../../leads/src/suppression.js';
import { createHash } from 'node:crypto';
import tenant, { SiteDirectory, OwnerVerification } from '../src/index.js';
import { buildSeedSql } from '../../../tools/greenput/seed-all-domains.mjs';
import { d1 } from '../../leads/test/_d1.mjs';

import { siteJourney } from './_sites-journey.mjs';

it('prepares two new sites and serves only the reviewed independent revisions',async()=>{
  const x=await fixture();
  try { await siteJourney(x); } finally { x.close(); }
},120000);

const portal = 'https://app.greenput.com';
const apiBase = 'https://api.greenput.com';
const email = 'owner@example.com';
const bind = (handler, env) => ({ fetch: (url, init) => handler.fetch(new Request(url, init), env) });
let index = 0;

async function fixture({unverified=false}={}) {
  const catalog = d1();
  catalog.db.exec(buildSeedSql());
  const account = d1(db => db.exec(readFileSync(new URL('../../../apps/greenput-platform/workspace/schema.sql', import.meta.url), 'utf8')));
  const now = Date.now();
  account.db.exec(`
    INSERT INTO workspaces(id,name,slug,billing_status) VALUES('portfolio','Fixture','unrelated','active');
    INSERT INTO users(id,workspace_id,email,first_name,last_name,role,password_hash,email_verified_at)
      VALUES('subject','portfolio','operator@example.com','Test','Owner','owner','',${unverified?"NULL":"datetime('now')"});
  `);
  const sessions = new Map([['session:fixture', JSON.stringify({
    id:'subject', workspaceId:'portfolio', role:'owner', email:'operator@example.com',
    firstName:'Test',lastName:'Owner',createdAt:now,expiresAt:now+3600000,
  })]]);
  const owner = { DB:catalog.DB, OWNER_AUTH_SECRET:crypto.randomUUID(), OWNER_EMAILS:email,
    LEADS:bind(leads,{DB:catalog.DB}) };
  const app = { DB:account.DB, ENVIRONMENT:'production', SITE_DIRECTORY:bind(SiteDirectory,owner),
    SESSIONS:{get:async key=>sessions.get(key)??null, put:async(key,value)=>sessions.set(key,value),delete:async key=>sessions.delete(key)} };
  owner.SITE_GRANTS = bind(PublicationGrants,app);
  const cookies = new Map();
  for (const {id,slug,domain} of catalog.db.prepare('SELECT id,slug,domain FROM tenants WHERE domain IS NOT NULL').all()) {
    const origin='https://private.'+domain;
    const credential=randomBytes(32).toString('base64url');
    const subject=await passkeySubject(origin,domain,credential);
    catalog.db.prepare('INSERT INTO owner_passkeys(credential_id,email,public_key_spki,rp_id) VALUES(?,?,?,?)')
      .run(credential,email,'synthetic',domain);
    account.db.prepare(`INSERT INTO site_management_grants(id,workspace_id,user_id,tenant_id,site_id,apex_host,owner_subject,can_plan_dns,reviewed_at,expires_at)
      VALUES(?,'portfolio','subject',?,?,?,?,1,?,?)`).run(slug,id,slug,domain,subject,now-1000,now+3600000);
    cookies.set(origin,OWNER_SESSION_COOKIE+'='+await signOwnerSession(email,owner.OWNER_AUTH_SECRET,now,{origin,rpId:domain,subject}));
  }
  const ip='192.0.2.'+ ++index;
  const call=(path='/api/sites',options={})=>api.fetch(new Request(apiBase+path,{
    ...options, headers:{'cf-connecting-ip':ip,origin:portal,cookie:'gp_session=fixture',...options.headers},
  }),app,{waitUntil(){}});
  const run=(url,init={})=>tenant.fetch(new Request(url,{...init,headers:{
    cookie:cookies.get(new URL(url).origin)??'',...init.headers,
  }}),owner);
  const list=async()=>{
    const res=await call();
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toContain('no-store');
    return (await res.json()).data.sites;
  };
  async function form(editor) {
    const page=await run(editor);
    expect(page.status).toBe(200);
    const html=await page.text();
    const token=html.match(/name="token" value="([^"]+)"/)?.[1];
    const generation=html.match(/name="generation" value="(\d+)"/)?.[1];
    const origin=new URL(editor).origin;
    const cookie=cookies.get(origin)+'; '+page.headers.get('set-cookie')?.split(';')[0];
    expect(token && generation).toBeTruthy();
    return (action,fields={})=>run(editor,{method:'POST',headers:{origin,cookie},
      body:new URLSearchParams({token,generation,action,...fields})});
  }
  return {catalog,account,app,owner,call,list,run,cookies,form,close(){catalog.db.close();account.db.close();}};
}

const verifyPath='/api/auth/email/owner-verification';
const postOwner=(x,body,headers={})=>x.call(verifyPath,{method:'POST',headers:{'content-type':'application/json',...headers},body:JSON.stringify(body)});
function localDelivery(x,approvalId='test-approval') {
  const inbox=[];
  const scope={approvalId,expiresAt:Date.now()+3600000,
    emailSha256:createHash('sha256').update('operator@example.com').digest('hex')};
  const transport={OWNER_EMAIL_SCOPE:JSON.stringify(scope),LEADS:x.owner.LEADS,
    MAIL_SENDING:'on',EMAIL_FROM:'hello@notify.greenput.com',
    EMAIL:{send:async message=>{inbox.push(message);return {messageId:'fixture'};}}};
  x.app.OWNER_VERIFICATION=bind(OwnerVerification,transport);
  x.app.OWNER_EMAIL_PILOT=JSON.stringify({...scope,userId:'subject',workspaceId:'portfolio'});
  const receipt='owner-email:'+approvalId;
  return {inbox,transport,scope,receipt,request:{action:'request',receipt},
    code:()=>inbox[0].text.split('\n\n')[1],confirm:code=>postOwner(x,{action:'confirm',receipt,code})};
}

it('requires explicit owner action, spends one approval once and never adds a grant',async()=>{
  const x=await fixture({unverified:true});
  try {
    x.account.db.exec('DELETE FROM site_management_grants');
    const status=async()=> (await (await postOwner(x,{action:'status'})).json()).data;
    expect(await status()).toEqual({state:'unavailable'});
    const m=localDelivery(x);
    expect((await status()).state).toBe('ready');
    expect(m.inbox).toHaveLength(0);
    for (const headers of [{origin:'https://private.greenput.com'},{authorization:'Bearer fixture'},{cookie:''}])
      expect((await postOwner(x,m.request,headers)).ok).toBe(false);
    expect((await postOwner(x,{...m.request,to:'other@example.com'})).status).toBe(403);
    x.account.db.exec("UPDATE users SET role='admin'");
    expect((await postOwner(x,m.request)).status).toBe(403);
    x.account.db.exec("UPDATE users SET role='owner'");
    expect(m.inbox).toHaveLength(0);
    const requests=await Promise.all([postOwner(x,m.request),postOwner(x,m.request)]);
    expect(requests.map(r=>r.status).sort()).toEqual([200,429]);
    expect(m.inbox).toHaveLength(1);
    expect(m.inbox[0].from.email).toBe('hello@notify.greenput.com');
    expect(m.inbox[0].to).toBe('operator@example.com');
    expect(m.inbox[0].text).not.toMatch(/waitlist|unsubscribe|https:/);
    expect(m.inbox[0].html).toContain(m.code());
    const result=await status();
    expect(result.state).toBe('accepted');
    expect(JSON.stringify(result)).not.toContain(m.code());
    expect((await x.call('/api/auth/email/verify?token='+m.code())).ok).toBe(false);
    expect((await x.call()).status).toBe(403);
    x.account.db.exec("UPDATE users SET email='other@example.com'");
    expect((await m.confirm(m.code())).status).toBe(403);
    x.account.db.exec("UPDATE users SET email='operator@example.com'");
    const changed=await Promise.all([m.confirm(m.code()),m.confirm(m.code())]);
    expect(changed.filter(r=>r.ok)).toHaveLength(1);
    expect((await m.confirm(m.code())).ok).toBe(false);
    expect(await x.list()).toHaveLength(0);
    expect(x.account.db.prepare('SELECT count(*) n FROM email_verification_tokens WHERE used_at IS NOT NULL').get().n).toBe(1);
    expect(x.account.db.prepare("SELECT count(*) n FROM activity_log WHERE action='owner_email_verified'").get().n).toBe(1);
  } finally { x.close(); }
});

it('fails closed for suppression, unknown suppression, disabled or wrong sender, mismatched scope and missing acceptance',async()=>{
  for(const reason of ['suppressed','unknown','off','sender','scope','no-receipt','timeout']) {
    const x=await fixture({unverified:true});
    try {
      const m=localDelivery(x);
      if(reason==='suppressed') x.catalog.db.prepare("INSERT INTO suppressions(email_hash,reason,created_at) VALUES(?,'complaint',datetime('now'))")
        .run(await hashEmail({},'operator@example.com'));
      if(reason==='unknown') m.transport.LEADS={fetch:async()=>Response.json({})};
      if(reason==='off') m.transport.MAIL_SENDING='off';
      if(reason==='sender') m.transport.EMAIL_FROM='another@example.com';
      if(reason==='scope') m.transport.OWNER_EMAIL_SCOPE=JSON.stringify({...m.scope,emailSha256:'mismatch'});
      if(reason==='no-receipt') m.transport.EMAIL={send:async()=>({})};
      if(reason==='timeout') x.app.OWNER_VERIFICATION={fetch:async()=>{throw Error('offline');}};
      expect((await (await postOwner(x,m.request)).json()).data.state).toBe('closed');
      expect((await postOwner(x,m.request)).status).toBe(429);
      const next=localDelivery(x,'second-review');
      expect((await postOwner(x,next.request)).status).toBe(429);
      expect(m.inbox.concat(next.inbox)).toHaveLength(0);
      expect(x.account.db.prepare('SELECT count(*) n FROM email_verification_tokens').get().n).toBe(0);
      expect((await x.call()).status).toBe(403);
    } finally { x.close(); }
  }
});

it('rejects expired approvals, expired codes and confirmation after five guesses',async()=>{
  for(const reason of ['approval','code','limit']) {
    const x=await fixture({unverified:true});
    try {
      const m=localDelivery(x);
      if(reason==='approval') {
        x.app.OWNER_EMAIL_PILOT=JSON.stringify({...JSON.parse(x.app.OWNER_EMAIL_PILOT),expiresAt:Date.now()-1});
        expect((await postOwner(x,m.request)).status).toBe(403);
        expect(m.inbox).toHaveLength(0);
      } else {
        await postOwner(x,m.request);
        if(reason==='code') {
          x.account.db.exec("UPDATE email_verification_tokens SET expires_at=datetime('now','-1 second')");
          expect((await (await m.confirm(m.code())).json()).data.state).toBe('closed');
        } else {
          const wrong=(m.code()[0]==='0'?'1':'0')+m.code().slice(1);
          for(let i=0;i<5;i++) expect((await m.confirm(wrong)).status).toBe(400);
          expect((await m.confirm(m.code())).status).toBe(429);
        }
      }
      expect((await x.call()).status).toBe(403);
    } finally { x.close(); }
  }
});

it('selects 11 real site mappings from one unrelated workspace and keeps two revision histories independent',async()=>{
  const x=await fixture();
  try {
    const sites=await x.list();
    expect(sites).toHaveLength(11);
    expect(sites.flatMap(s=>s.hosts)).toHaveLength(73);
    expect(sites.flatMap(s=>s.hosts).filter(h=>h.catalogTls==='active')).toHaveLength(43);
    expect(JSON.stringify(sites)).not.toMatch(/manifest|subject|credential|@example|@|portfolio/);
    const a=sites.find(s=>s.siteId==='boxsized'), b=sites.find(s=>s.siteId==='t4bs');
    expect(a.editor).toBe('https://private.boxsized.com/publish');
    expect(b.editor).toBe('https://private.t4bs.com/owner/publish');
    const stale=await x.form(a.editor);
    const command=async(site,...args)=>(await x.form(site.editor))(...args);
    for(const n of [2,3]) {
      for (const site of [a,b]) {
        const version=String(n);
        const name=site.siteId+' sample '+version;
        expect((await command(site,'brand',{displayName:name,primary:'#27644d'})).status).toBe(303);
        const preview=await x.run(site.editor.replace('/publish','/preview')+'?revision='+version);
        expect(preview.status).toBe(200);
        expect(await preview.text()).toContain(name);
        expect((await command(site,'publish',{version})).status).toBe(409);
        expect((await command(site,'approve',{version})).status).toBe(303);
        expect((await command(site,'publish',{version})).status).toBe(303);
        expect((await command(site,'launch')).status).toBe(403);
      }
    }
    expect((await stale('brand',{displayName:'stale',primary:'#27644d'})).status).toBe(409);
    expect((await command(a,'rollback',{version:'2'})).status).toBe(303);
    const after=await x.list();
    expect(after.find(s=>s.siteId===a.siteId).revisions).toMatchObject({marketing:2,visible:1,comingSoon:true});
    expect(after.find(s=>s.siteId===b.siteId).revisions).toMatchObject({marketing:3,visible:1,comingSoon:true});
    expect(after.filter(s=>s.revisions.marketing===null)).toHaveLength(9);
    expect((await x.run(a.editor,{headers:{cookie:x.cookies.get(new URL(b.editor).origin)}})).status).toBe(403);
    expect((await x.run(a.editor,{headers:{cookie:'gp_session=fixture'}})).status).toBe(403);
    const pending=await x.form(b.editor);
    x.account.db.exec("UPDATE site_management_grants SET revoked_at=reviewed_at+1 WHERE site_id='t4bs'");
    expect((await pending('rollback',{version:'2'})).status).toBe(403);
    expect(await x.list()).toHaveLength(10);
    x.catalog.db.exec("DELETE FROM owner_passkeys WHERE rp_id='boxsized.com'");
    expect((await x.run(a.editor)).status).toBe(403);
  } finally {x.close();}
});

it('round-trips a distinct brand and BaseNative information page through every portfolio owner mount',async()=>{
  const x=await fixture();
  try {
    const sites=await x.list();
    expect(sites).toHaveLength(11);
    for (const {editor,siteId} of sites) {
      const displayName='Studio '+siteId;
      const brand=await x.form(editor);
      expect((await brand('brand',{displayName,primary:'#27644d'})).status,siteId).toBe(303);
      const page=await x.form(editor+'/pages');
      const title='About '+siteId;
      expect((await page('page',{slug:'about',title,summary:'Draft only',title1:'First',body1:'Sample text'})).status,siteId).toBe(303);
      const preview=await x.run(editor.replace('/publish','/preview/pages/about')+'?revision=3');
      expect(preview.status,siteId).toBe(200);
      const html=await preview.text();
      expect(html).toContain(displayName);
      expect(html).toContain(title);
      expect(html).toContain('Sample text');
    }
    for (const site of await x.list()) {
      expect(site.revisions).toMatchObject({visible:1,draft:3,approved:false,marketing:null,comingSoon:true});
      expect(await (await x.run(site.editor)).text()).toContain('Studio '+site.siteId);
    }
  } finally {x.close();}
});

it('keeps DNS plans inert and versioned, checks membership, billing, origin, mapping and scope',async()=>{
  const x=await fixture();
  try {
    const plan=(site,label,revision=0)=>x.call('/api/sites/'+site+'/hostname-plan',{method:'PUT',
      headers:{'content-type':'application/json'},body:JSON.stringify({label,revision})});
    expect((await x.call('/api/sites',{headers:{cookie:''}})).status).toBe(401);
    expect((await x.call('/api/sites',{headers:{origin:'https://demo.greenput.com'}})).status).toBe(403);
    expect((await x.call('/api/sites?workspace=portfolio')).status).toBe(404);
    expect((await x.call('/api/sites',{headers:{authorization:'Bearer invalid'}})).status).toBe(403);
    expect((await plan('t4bs','play')).status).toBe(409);
    expect((await plan('t4bs','private')).status).toBe(422);
    expect((await plan('t4bs','elsewhere.com')).status).toBe(422);
    expect((await plan('greenput','other')).status).toBe(403);
    expect((await plan('t4bs','news')).status).toBe(200);
    expect((await plan('t4bs','blog')).status).toBe(409);
    expect((await plan('t4bs','blog',1)).status).toBe(200);
    const site=(await x.list()).find(s=>s.siteId==='t4bs');
    expect(site.plan).toEqual({hostname:'blog.t4bs.com',revision:2});
    expect(site.hosts.some(h=>h.hostname==='blog.t4bs.com')).toBe(false);
    x.account.db.exec("UPDATE workspaces SET billing_status='past_due'");
    expect((await plan('t4bs','blog',2)).status).toBe(402);
    expect((await x.run(site.editor)).status).toBe(403);
    expect((await x.list()).every(s=>!s.editor)).toBe(true);
    x.account.db.exec("UPDATE workspaces SET billing_status='active'; UPDATE users SET role='admin'");
    expect((await x.call()).status).toBe(403);
    expect((await x.run(site.editor)).status).toBe(403);
    x.account.db.exec("UPDATE users SET role='owner'; UPDATE site_management_grants SET apex_host='other.example.com' WHERE site_id='t4bs'");
    const healthy=await x.list();
    expect(healthy).toHaveLength(10);
    expect(healthy.some(row=>row.siteId==='t4bs')).toBe(false);
    expect((await plan('t4bs','blog',2)).status).toBe(404);
    expect((await x.run(site.editor)).status).toBe(403);
    delete x.app.SITE_DIRECTORY;
    expect((await x.call()).status).toBe(503);
  } finally {x.close();}
});

it('checks the Dugan Labs hub, scoped publishing, rollback and a different domain owner',async()=>{
  const x=await fixture();
  try {
    const hub='https://private.duganlabs.com/';
    const editor=hub+'publish';
    const binding=x.owner.SITE_GRANTS;
    delete x.owner.SITE_GRANTS;
    expect(await (await x.run(hub)).text()).toContain('GreenPut publishing is not connected');
    expect((await x.list()).find(s=>s.siteId==='duganlabs').editor).toBeNull();
    x.owner.SITE_GRANTS=binding;
    expect(await (await x.run(hub)).text()).toContain('href="/publish"');
    expect((await x.run(editor,{headers:{cookie:x.cookies.get('https://private.t4bs.com')}})).status).toBe(403);
    const command=async(...args)=>(await x.form(editor))(...args);
    for(const version of ['2','3']){
      expect((await command('brand',{displayName:'Dugan Labs '+version,primary:'#27644d'})).status).toBe(303);
      expect((await command('approve',{version})).status).toBe(303);
      expect((await command('publish',{version})).status).toBe(303);
    }
    expect((await command('rollback',{version:'2'})).status).toBe(303);
    expect((await x.list()).find(s=>s.siteId==='duganlabs').revisions).toMatchObject({marketing:2,visible:1,comingSoon:true});
    x.account.db.exec("UPDATE workspaces SET billing_status='trial_expired'");
    expect((await x.run(editor)).status).toBe(403);
    x.account.db.exec("UPDATE workspaces SET billing_status='active'; UPDATE site_management_grants SET revoked_at=reviewed_at+1 WHERE site_id='duganlabs'");
    expect((await x.run(editor)).status).toBe(403);
  } finally { x.close(); }
});

it('separates a reviewed product invitation from platform, workspace and other product roles',async()=>{
  let close;
  const r=await memberRehearsal({after:fn=>{close=fn;}});
  try {
    const form={...r.scope,recipient:r.player.email,command:'review'};
    const post=(data,grant=r.grant)=>r.action({...form,...data},grant);
    expect((await post({},null)).status).toBe(403);
    for(const bad of [{role:'admin'},{role:'owner'},{siteId:'boxsized'},{recipient:r.peer.email}])
      expect((await post(bad)).status).toBe(403);
    expect(await r.audit()).toEqual([]);
    const issue={command:'issue',confirmation:(await (await post({})).json()).proof};
    expect((await post(issue)).status).toBe(200);
    expect((await post(issue)).status).toBe(403);
    const token=r.inbox[0].token;
    await expect(r.accept(r.peer,token)).rejects.toThrow();
    const pending=await (await post({})).json();
    expect((await post({command:'revoke',confirmation:pending.proof})).status).toBe(200);
    await expect(r.accept(r.player,token)).rejects.toThrow();
    const retry=await (await post({})).json();
    await post({command:'issue',confirmation:retry.proof});
    r.advance(7*86400000+1);
    await expect(r.accept(r.player,r.inbox[1].token)).rejects.toThrow();
    expect((await r.audit()).map(row=>row.status).sort()).toEqual(['expired','revoked']);
    expect((await post({})).status).toBe(403);
    expect((await r.access()).play).toBe(false);
  } finally {close();}
});

// Optional built-app proof. All requests terminate in this process and all
// credentials, accounts and revisions live solely in the synthetic fixture.
it.runIf(process.env.SITE_BROWSER === '1')('opens the right private editor from the compiled app with a domain passkey',async()=>{
  const {chromium}=createRequire(new URL('../../../tools/audit/package.json',import.meta.url))('playwright');
  const browser=await chromium.launch({headless:true,channel:process.env.VISUAL_QA_BROWSER_CHANNEL || undefined});
  const build=new URL('../../../apps/greenput-platform/workspace/dist/apps/platform/',import.meta.url);
  const out=new URL('../../../artifacts/site-management/',import.meta.url);
  mkdirSync(out,{recursive:true});
  const policy=readFileSync(new URL('_headers',build),'utf8').match(/^\s*Content-Security-Policy: (.+)$/m)[1];

  try {
    for (const width of [390,1440]) for (const colorScheme of ['light','dark']) {
      const siteId=colorScheme==='light'?'duganlabs':'boxsized';
      const domain=siteId+'.com', origin='https://private.'+domain;
      const x=await fixture({unverified:true});
      let closeMembership;
      const member=await memberRehearsal({after:fn=>{closeMembership=fn;}});
      const page=await browser.newPage({viewport:{width,height:width===390?844:900},colorScheme,serviceWorkers:'block',offline:true});
      try {
        page.setDefaultTimeout(5000);
        const errors=[];
        page.on('pageerror',e=>errors.push(e.message));
        const {privateKey,publicKey}=generateKeyPairSync('ec',{namedCurve:'prime256v1'});
        const row=x.catalog.db.prepare('SELECT credential_id FROM owner_passkeys WHERE rp_id=?').get(domain);
        x.catalog.db.prepare('UPDATE owner_passkeys SET public_key_spki=? WHERE rp_id=?')
          .run(publicKey.export({type:'spki',format:'der'}).toString('base64url'),domain);
        const cdp=await page.context().newCDPSession(page);
        await cdp.send('WebAuthn.enable');
        const {authenticatorId}=await cdp.send('WebAuthn.addVirtualAuthenticator',{options:{
          protocol:'ctap2',transport:'internal',hasResidentKey:true,hasUserVerification:true,
          isUserVerified:true,automaticPresenceSimulation:true,
        }});
        await cdp.send('WebAuthn.addCredential',{authenticatorId,credential:{
          credentialId:Buffer.from(row.credential_id,'base64url').toString('base64'),
          isResidentCredential:false,rpId:domain,privateKey:privateKey.export({type:'pkcs8',format:'der'}).toString('base64'),signCount:1,
        }});
        await page.route('**/*',async route=>{
          const req=route.request(), url=new URL(req.url());
          const respond=async res=>route.fulfill({status:res.status,body:Buffer.from(await res.arrayBuffer()),headers:Object.fromEntries(res.headers)});
          if(url.origin===portal && req.method()==='GET'){
            if(url.pathname==='/settings'||url.pathname==='/verify-email')return route.fulfill({path:fileURLToPath(new URL('index.html',build)),headers:{'content-security-policy':policy}});
            if(/^\/(assets\/)?[\w./-]+$/.test(url.pathname) && !url.pathname.includes('..')){
              try{return await route.fulfill({path:fileURLToPath(new URL('.'+url.pathname,build))});}catch{return route.abort();}
            }
          }
          const init={method:req.method(),headers:await req.allHeaders(),body:req.postData()??undefined};
          if(url.origin==='https://account.greenput.com' && url.pathname==='/join/t4bs')
            return respond(await member.join(new Request(url,init)));
          if(url.origin===apiBase && url.pathname.startsWith('/api/admin/portal') && req.method()!=='OPTIONS'){
            const gate=await x.call('/api/admin/portal',{headers:init.headers});
            if(!gate.ok)return respond(gate);
            const envelope=await gate.json();
            const session=init.headers.cookie?.split('; ').find(p=>p.startsWith('gp_admin_session='))?.split('=')[1];
            const approval=JSON.parse(await x.app.SESSIONS.get('admin_session:'+session))?.adminId===member.grant.administrator
              ?member.grant:null;
            if(url.pathname==='/api/admin/portal/rehearsal' && req.method()==='POST'){
              const result=await member.action(req.postDataJSON(),approval);
              return respond(new Response(result.body,{status:result.status,headers:gate.headers}));
            }
            if(approval)envelope.data.rehearsal=member.scope;
            return respond(Response.json(envelope,{headers:gate.headers}));
          }
          if(url.origin===apiBase) return respond(await x.call(url.pathname+url.search,init));
          if(url.origin==='https://private.greenput.com') return respond(await x.run(url.href,{...init,headers:{...init.headers,cookie:x.cookies.get(url.origin)}}));
          if(url.origin===origin) return respond(await tenant.fetch(new Request(url,init),x.owner));
          return route.abort();
        });
        // A business owner has no platform projection. Step up on the existing
        // private origin with an independent, resident virtual admin credential.
        const review=portal+'/settings?tab=platform';
        await page.context().addCookies([{name:'gp_session',value:'fixture',domain:'.greenput.com',path:'/',secure:true,httpOnly:true}]);
        // With no approval there is no email action. Preserve the separate
        // local preview journey and then exercise the owner-only sender.
        await page.goto(portal+'/settings?tab=sites');
        const restricted=page.getByTestId('managed-sites');
        await restricted.getByText('Website setup',{exact:true}).waitFor();
        expect(await restricted.locator('form').count()).toBe(0);
        expect(await restricted.innerText()).not.toContain(domain);
        expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
        await page.screenshot({path:fileURLToPath(new URL(width+'-'+colorScheme+'-verification.png',out))});
        const issue='/api/auth/email/send-verification';
        expect((await x.call()).status).toBe(403);
        expect((await x.call(issue,{method:'POST',headers:{cookie:''}})).status).toBe(401);
        expect(await (await x.call(issue,{method:'POST'})).json()).toEqual({data:{sent:false}});
        const count=()=>x.account.db.prepare('SELECT COUNT(*) AS n FROM email_verification_tokens').get().n;
        expect(count()).toBe(0);
        x.app.ENVIRONMENT='development';
        const {data:preview}=await (await x.call(issue,{method:'POST'})).json();
        x.app.ENVIRONMENT='production';
        expect(preview.sent).toBe(false);
        expect(count()).toBe(1);
        const inbox=[];
        const local={send:async message=>{inbox.push(message);return {success:true};}};
        const recipient=x.account.db.prepare("SELECT email FROM users WHERE id='subject'").get().email;
        const message={to:recipient,text:preview.devVerifyUrl};
        for(const check of [async()=>true,async()=>{throw new Error('Offline');}])
          expect((await guardMailer(local,check).send(message)).success).toBe(false);
        expect(inbox).toHaveLength(0);
        await guardMailer(local,async address=>address!=='operator@example.com').send(message);
        expect(inbox).toHaveLength(1);
        const receipt=new URL(inbox[0].text,portal);
        expect(receipt.origin).toBe(portal);
        expect(receipt.pathname).toBe('/verify-email');
        await page.goto(receipt.href);
        await page.getByText('Your email address (operator@example.com) is verified.',{exact:true}).waitFor();
        expect(await page.getByTestId('verify-email-continue').getAttribute('href')).toBe('/dashboard');
        expect((await x.call('/api/auth/email/verify'+receipt.search)).status).toBe(400);
        expect((await x.call()).status).toBe(200);
        x.account.db.exec("UPDATE users SET email_verified_at=NULL WHERE id='subject'");
        const mailbox=localDelivery(x);
        await page.goto(portal+'/settings?tab=sites');
        const send=restricted.getByRole('button',{name:'Send verification code'});
        await send.waitFor();
        await restricted.getByRole('button',{name:'Check request status'}).click();
        await send.waitFor();
        expect(mailbox.inbox).toHaveLength(0);
        expect(await restricted.innerText()).toContain('operator@example.com');
        await page.screenshot({path:fileURLToPath(new URL(width+'-'+colorScheme+'-owner-request.png',out))});
        await send.click();
        const codeField=restricted.getByLabel('12-character code (required)');
        await codeField.waitFor();
        expect(mailbox.inbox).toHaveLength(1);
        expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
        await page.screenshot({path:fileURLToPath(new URL(width+'-'+colorScheme+'-owner-code.png',out))});
        await page.reload();
        await codeField.fill(mailbox.code());
        await restricted.getByRole('button',{name:'Verify email'}).click();
        await restricted.getByText(/Email verified\. Choose a site/).waitFor();
        expect(mailbox.inbox).toHaveLength(1);
        await page.goto(review);
        const verify=page.getByRole('link',{name:'Verify administrator access'});
        await verify.waitFor();
        expect(await page.getByText('Rivertown Electric').count()).toBe(0);
        const key=generateKeyPairSync('ec',{namedCurve:'prime256v1'});
        const point=key.publicKey.export({format:'jwk'});
        const cose=Buffer.concat([Buffer.from('a5010203262001215820','hex'),Buffer.from(point.x,'base64url'),
          Buffer.from('225820','hex'),Buffer.from(point.y,'base64url')]);
        const id=randomBytes(32);
        x.account.db.exec(`INSERT INTO admin_users(id,email) VALUES('operator','admin@example.com');
          INSERT INTO workspaces(id,name,slug) VALUES('00000000-0000-4000-8000-000000000001','Rivertown Electric','demo');`);
        x.account.db.prepare('INSERT INTO admin_webauthn_credentials(id,admin_user_id,credential_id,public_key) VALUES(?,?,?,?)')
          .run('admin-key','operator',id.toString('base64url'),cose.toString('base64url'));
        await cdp.send('WebAuthn.addCredential',{authenticatorId,credential:{
          credentialId:id.toString('base64'),isResidentCredential:true,userHandle:Buffer.from('operator').toString('base64'),
          rpId:'greenput.com',privateKey:key.privateKey.export({type:'pkcs8',format:'der'}).toString('base64'),signCount:1,
        }});
        await verify.click();
        await page.getByRole('button',{name:'Verify administrator access'}).click();
        await page.waitForURL(review);
        await page.getByText('Rivertown Electric',{exact:true}).waitFor();
        expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
        await page.screenshot({path:fileURLToPath(new URL('platform-'+width+'-'+colorScheme+'.png',out)),fullPage:true});
        await page.getByLabel('Verified player email').fill(member.player.email);
        const press=name=>page.getByRole('button',{name,exact:true}).click();
        await press('Review invitation');
        await press('Confirm invitation');
        await press('Replace pending invitation');
        await page.getByRole('button',{name:'Revoke invitation'}).waitFor();
        expect(member.inbox).toHaveLength(2);
        await expect(member.accept(member.player,member.inbox[0].token)).rejects.toThrow();
        await page.context().addCookies([{name:'gp_portal',value:member.player.token,url:'https://account.greenput.com/',secure:true,httpOnly:true}]);
        await page.goto('https://account.greenput.com/join/t4bs');
        await page.getByLabel('Invitation code').fill(member.inbox[1].token);
        await press('Accept invitation');
        await page.getByText('Your player access is active.').waitFor();
        expect(await member.access()).toMatchObject({claim:expect.any(String),play:true,admin:false,other:false});
        expect((await member.access(member.peer)).play).toBe(false);
        await page.goto(review);
        await page.getByLabel('Verified player email').fill(member.player.email);
        await press('Review invitation');
        await page.getByText(/Accepted · membership active/).waitFor();
        await page.getByText(/Accepted · membership active/).scrollIntoViewIfNeeded();
        await page.screenshot({path:fileURLToPath(new URL('membership-'+width+'-'+colorScheme+'.png',out))});
        await press('End player access');
        await page.getByText(/Access ended/).waitFor();
        expect(await member.access()).toMatchObject({claim:null,play:false});
        expect((await member.audit()).map(row=>row.status).sort()).toEqual(['accepted','revoked']);
        await press('Sign out of platform administration');
        await verify.waitFor();
        await page.reload();
        await verify.waitFor();
        expect(await page.getByText('Rivertown Electric').count()).toBe(0);
        await page.goto(portal+'/settings?tab=branding');
        const color=page.getByTestId('settings-branding-primaryColor');
        const save=page.getByTestId('settings-branding-save');
        await page.locator('[data-testid="settings-branding-primaryColor"]:enabled').waitFor();
        await color.fill('#436247');
        await save.click();
        await page.getByText('Saved',{exact:true}).waitFor();
        await page.reload();
        await page.waitForFunction(()=>document.querySelector('[data-testid="settings-branding-primaryColor"]')?.value==='#436247');
        await page.getByRole('button',{name:'Manage sites and domains'}).click();
        const root=page.getByTestId('managed-sites');
        const choose=root.locator('select[name=site]');
        await choose.waitFor({state:'attached'});
        expect(await choose.locator('option').count()).toBe(11);
        await choose.selectOption(siteId,{force:true});
        await root.getByRole('heading',{name:domain,exact:true}).waitFor();
        expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
        await page.screenshot({path:fileURLToPath(new URL('sites-'+width+'-'+colorScheme+'.png',out))});
        await root.locator('input[name=label]').fill('news');
        await root.getByRole('button',{name:'Save plan'}).click();
        await root.getByText('Plan saved for review. No DNS records changed.').waitFor();
        await root.getByRole('link',{name:'Open site editor'}).click();
        await page.getByRole('button',{name:'Sign in with passkey'}).click();
        await page.waitForURL(origin+'/publish');
        await page.locator('#displayName').fill('Studio sample');
        await page.locator('#primary').fill('#27644d');
        await page.getByRole('button',{name:'Save brand'}).click();
        await page.waitForURL(origin+'/publish?result=brand');
        await page.reload();
        expect(await page.locator('#displayName').inputValue()).toBe('Studio sample');
        await page.getByRole('link',{name:'Back to sites'}).click();
        await root.getByRole('heading',{name:domain,exact:true}).waitFor();
        expect(await choose.inputValue()).toBe(siteId);
        expect(await root.textContent()).toContain('Revision 2');
        expect(await root.textContent()).toContain('news.'+domain);
        await page.goto(portal+'/settings?tab=branding');
        await page.waitForFunction(()=>document.querySelector('[data-testid="settings-branding-primaryColor"]')?.value==='#436247');
        expect(errors).toEqual([]);
      } finally {await page.close();closeMembership();x.close();}
    }
  } finally {await browser.close();}
},90000);
