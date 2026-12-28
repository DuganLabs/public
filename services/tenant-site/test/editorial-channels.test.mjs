import '../../leads/test/_ts.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { editorialFixture } from './_editorial-collections.mjs';
import { publicationChannels } from '@duganlabs/greenput/editorial-collections';
import { CONSENT_VERSION, renderedConsent } from '@duganlabs/greenput/consent';
import { TURNSTILE_WIDGETS } from '@duganlabs/greenput';
import leads from '../../leads/src/index.js';

const sample={slug:'example',title:'Reader article',summary:'A public summary',body:'Synthetic body.',author:'Example desk',category:'Notes',source:'https://example.org/reference'};
const noChannels=/<link rel="alternate" type="application\/rss\+xml"|href="\/feed\.xml"|href="\/#lead"/;
const ownerArticlePath='/articles/example';
const publicRead=async(x,path)=>{const result=await x.run(x.domain+path);assert.equal(result.status,200,path);return result;};

test('each editorial tenant exposes the published RSS and existing email choice only after launch, including 304 and pauses',async t=>{
  t.mock.method(globalThis,'fetch',()=>assert.fail('Unexpected external request'));
  for(const site of ['boxsized','warrenmd','visitnorthwood','warrendugan']){
    const x=await editorialFixture(t,site);
    assert.doesNotMatch(await(await publicRead(x,'/')).text(),noChannels);
    assert.equal((await x.article(sample)).status,303);
    const first=await x.publish();
    assert.doesNotMatch(await(await publicRead(x,'/')).text(),noChannels);
    await x.launch();
    let calls=0;x.env.LEADS={fetch(){calls++;throw Error('reader link must not call a service');}};
    for(const path of ['/', '/articles', ownerArticlePath]){
      const response=await publicRead(x,path),markup=await response.text();
      const href=x.origin+'/feed.xml';
      assert.match(response.headers.get('link'), /rel="alternate"/);
      assert.ok(response.headers.get('link').includes(href));
      assert.equal((markup.match(/<link rel="alternate" type="application\/rss\+xml"/g)??[]).length,1);
      assert.ok(markup.slice(0,markup.indexOf('</head>')).includes('href="'+href+'"'));
      assert.match(markup,/href="\/feed\.xml"/);
      if(path==='/'){
        assert.match(markup,/Latest articles/);assert.match(markup,/Reader article/);
        const form=markup.match(/<form id="lead"[\s\S]*?<\/form>/)?.[0];assert.ok(form,site);
        assert.match(form,/action="\/api\/lead"/);assert.ok(form.includes('name="consent_version" value="'+CONSENT_VERSION+'"'));
        assert.doesNotMatch(form,/checked/);
      }else{
        assert.equal((markup.match(/href="\/#lead"/g)??[]).length,1);
        assert.match(markup,/does not create an account/);assert.match(markup,/unsubscribe link/);
        assert.doesNotMatch(markup,/action="\/api\/lead"|name="consent"/);
      }
      const cached=await x.run(x.domain+path,{headers:{'if-none-match':response.headers.get('etag')}});
      assert.equal(cached.status,304);assert.equal(cached.headers.get('link'),response.headers.get('link'));
    }
    for(const path of ['/privacy','/terms','/missing'])assert.doesNotMatch(await(await x.run(x.domain+path)).text(),noChannels);
    assert.match(await(await publicRead(x,'/feed.xml')).text(),new RegExp(x.domain+'/articles/example'));
    assert.equal(calls,0);delete x.env.LEADS;
    const preview=await x.get('private.'+x.domain+'/preview/articles');assert.equal(preview.status,200);assert.doesNotMatch(await preview.text(),noChannels);
    assert.equal((await x.article({...sample,editing:'example',listing:'unlisted'})).status,303);await x.publish();
    assert.doesNotMatch(await(await publicRead(x,ownerArticlePath)).text(),noChannels);
    assert.equal((await x.run(x.domain+'/feed.xml')).status,404);
    assert.equal((await x.send('rollback',{version:first})).status,303);
    assert.match(await(await publicRead(x,ownerArticlePath)).text(),/href="\/feed\.xml"/);
    assert.equal((await x.send('pause')).status,303);
    assert.doesNotMatch(await(await publicRead(x,'/')).text(),noChannels);
    assert.equal((await x.run(x.domain+'/feed.xml')).status,404);
  }
});

test('missing, duplicate, private or single opt-in source does not create a reader email relationship',async t=>{
  const x=await editorialFixture(t,'boxsized');assert.equal((await x.article(sample)).status,303);
  const version=await x.publish();await x.launch();
  const row=x.db.prepare('SELECT t.id,c.manifest_json FROM tenants t JOIN tenant_site_configs c ON c.tenant_id=t.id WHERE t.slug=? AND c.version=?').get('boxsized',version);
  for(const [i,variant] of ['missing','duplicate','private','single'].entries()){
    const manifest=JSON.parse(row.manifest_json),home=manifest.pages.find(page=>page.path==='/');
    const form=home.sections.find(section=>section.type==='lead-capture-form');assert.ok(form);
    if(variant==='missing')home.sections=home.sections.filter(section=>section!==form);
    if(variant==='duplicate')home.sections.push({...form,id:'second-form'});
    if(variant==='private')form.props.mode='private-lead';
    if(variant==='single')form.props.doubleOptIn=false;
    const channels=publicationChannels(manifest,x.origin);assert.ok(channels.feed);assert.equal(channels.email,false);
    const raw=JSON.stringify(manifest),hash=Buffer.from(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(raw))).toString('hex');
    const next=version+i+1;
    x.db.prepare("INSERT INTO tenant_site_configs(tenant_id,version,status,manifest_json,manifest_sha256,published_at) VALUES(?,?,'archived',?,?,'2026-12-25T00:00:00Z')").run(row.id,next,raw,hash);
    x.db.prepare('UPDATE tenants SET marketing_version=?,site_generation=site_generation+1 WHERE id=?').run(next,row.id);
    for(const path of ['/', '/articles',ownerArticlePath]){
      const markup=await(await publicRead(x,path)).text();assert.match(markup,/href="\/feed\.xml"/);
      assert.doesNotMatch(markup,/href="\/#lead"|action="\/api\/lead"/);
    }
  }
});

test('released reader signup confirms by code or link without delivery promise or implicit account, and verified withdrawal stays private',async t=>{
  const keys=Object.keys(TURNSTILE_WIDGETS);
  t.mock.method(globalThis,'fetch',async(url,{body})=>{assert.equal(String(url),'https://challenges.cloudflare.com/turnstile/v0/siteverify');return Response.json({success:body.get('secret')===body.get('response')});});
  for(const [site,method] of [['boxsized','code'],['warrendugan','link']]){
    const x=await editorialFixture(t,site);
    const mail=[];
    const leadEnv={DB:x.env.DB,BOOKING_LINK_SECRET:crypto.randomUUID(),TURNSTILE_SECRETS:JSON.stringify(Object.fromEntries(keys.map((k,i)=>[k,'fixture-'+i])))};
    x.env.LEADS={fetch:(url,init)=>leads.fetch(new Request(url,init),leadEnv,{waitUntil(){}})};
    x.env.TURNSTILE_SITE_KEY=keys[0];x.env.MAIL_SENDING='on';x.env.EMAIL_FROM='fixture@example.org';x.env.EMAIL={send:async message=>{mail.push(message);return {messageId:'fixture-mail'};}};
    assert.equal((await x.article(sample)).status,303);await x.publish();await x.launch();
    const home=await(await publicRead(x,'/')).text();
    const visible=home.match(/<span class="consent-text">([^]*?)<\/span>/)[1].replace(/<[^>]*>/g,'').replaceAll('&#39;',"'").replaceAll('&amp;','&');
    const email='reader@example.org';
    const widget='fixture-'+keys.findIndex(key=>TURNSTILE_WIDGETS[key].includes(x.domain));
    const post=(path,fields={})=>x.run(x.domain+path,{method:'POST',body:new URLSearchParams(fields)});
    const signup=await post('/api/lead',{'cf-turnstile-response':widget,consent:'yes',email});assert.equal(signup.status,303);
    assert.equal(mail.length,1);const message=mail[0];const code=message.text.match(/\n(\d{6})\n/)[1],link=message.text.match(/\/confirm\/[\w.-]+/)[0];
    const confirmed=method==='code'?await post('/verify',{email,code}):await post(link,{});
    assert.equal(confirmed.status,200);const text=await confirmed.text();
    assert.match(text,/email address is confirmed/);assert.match(text,/Existing email preferences and delivery restrictions still apply/);
    assert.doesNotMatch(text,/on its way|will receive|reader@example.org|href="https:\/\/account\./);
    const evidence=x.db.prepare("SELECT c.text FROM consent_events e JOIN consent_texts c ON c.text_hash=e.text_hash WHERE e.source=? AND e.event='submit'").get(site);
    assert.equal(evidence.text,visible);
    const unsubscribe=message.headers['List-Unsubscribe'].match(/\/unsubscribe\/[\w.-]+/)[0];
    assert.equal((await post(unsubscribe,{'List-Unsubscribe':'One-Click'})).status,200);
    assert.equal(x.db.prepare('SELECT status FROM leads WHERE source=?').get(site).status,'unsubscribed');
    assert.equal(mail.length,1);
  }
});
