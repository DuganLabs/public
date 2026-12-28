import test from 'node:test';
import assert from 'node:assert/strict';
import { routedReader } from './_reader-routed.mjs';
import { createHash } from 'node:crypto';
import { editorialFixture, story } from './_editorial-collections.mjs';

test('owner page-two service-area correction reaches every released discovery and reader surface, while withdrawal remains independent',async t=>{
  const x=await routedReader(t,{count:15});
  x.env.GREENPUT_READER_ENABLED='true';x.env.GREENPUT_READER_EMAIL_ENABLED='true';x.mail.env.GREENPUT_READER_EMAIL_ENABLED='true';
  const host='visitnorthwood.com',slug='branch-6',path='/articles/'+slug;
  const readerDirectory='/reader/visitnorthwood/directory/2',readerPage='/reader/visitnorthwood/2',editor=x.editor+'/articles';
  const getPublic=async p=>{const response=await x.run(host+p);assert.equal(response.status,200,p);return {response,html:await response.text()}};
  const targetForm=async page=>{
    const r=await x.open(page);
    const label=[...r.html.matchAll(/<form[^>]*aria-label="([^"]*)"[^>]*>/g)].map(m=>m[1]).find(s=>s.startsWith('Save')&&s.includes('Area 6'));
    assert.ok(label,page);return x.open(page,label);
  };
  const follow=await x.open('/reader/visitnorthwood','Follow');assert.equal((await follow.submit()).status,303);
  const save=await targetForm(readerDirectory);assert.equal((await save.submit()).status,303);
  assert.equal(x.portal.db.prepare("SELECT slug FROM consumer_reader_choices WHERE kind='save'").get().slug,slug);
  assert.match((await x.open(readerPage)).html,/Area 6/);
  const before=await getPublic('/feed.xml');
  const list=editor+'?list=business&page=2';
  const page=await x.run(list,{headers:{cookie:x.owner}});assert.equal(page.status,200);const html=await page.text();
  const generation=html.match(/draft=(\d+)/)?.[1];assert.ok(generation);
  const edit=list+'&draft='+generation+'&edit='+slug;assert.match(html,new RegExp('edit='+slug));
  const draft=await x.run(edit,{headers:{cookie:x.owner}});assert.equal(draft.status,200);assert.match(await draft.text(),/name="returnList" value="business.2"/);
  const receipt=await x.send('article',{...story,slug,editing:slug,place:'Corrected seaside service area',returnList:'business.2'},edit);
  assert.equal(receipt.status,303);assert.match(receipt.headers.get('location'),/list=business&page=2&draft=\d+&result=article/);
  assert.doesNotMatch((await getPublic(path)).html,/Corrected seaside/);
  assert.doesNotMatch((await x.open('/reader/saved')).html,/Corrected seaside/);
  const version=await x.publish();
  for(const p of ['/directory',path,'/articles','/feed.xml']){
    const {html,response}=await getPublic(p);
    assert.match(html,/Corrected seaside service area/,p);
    if(p!==path)assert.match(html,new RegExp('/articles/'+slug),p);
    if(p===path){assert.match(response.headers.get('link'),/rel="canonical"/);assert.ok(response.headers.get('link').includes(path));assert.doesNotMatch(html,/<meta name="robots" content="noindex"/);}
  }
  const fresh=await x.run(host+'/feed.xml',{headers:{'if-none-match':before.response.headers.get('etag')}});
  assert.equal(fresh.status,200);assert.notEqual(fresh.headers.get('etag'),before.response.headers.get('etag'));
  for(const p of [readerDirectory,readerPage,'/reader/saved']){
    const r=await x.open(p);assert.match(r.html,/Corrected seaside service area/,p);assert.match(r.html,new RegExp('https://'+host+'/articles/'+slug),p);
  }
  await x.mail.subscribe('visitnorthwood');await x.link();
  assert.equal((await (await x.open('/reader/email','Stop VisitNorthwood email')).submit()).status,303);
  const choices=()=>x.portal.db.prepare('SELECT site_id,kind,slug FROM consumer_reader_choices ORDER BY kind,slug').all();
  const retained=choices();
  assert.equal((await x.send('hold',{slug},editor)).status,303);await x.publish();
  assert.equal((await x.run(host+path)).status,404);
  for(const p of ['/directory','/articles','/feed.xml','/sitemap.xml']){
    const content=(await getPublic(p)).html;assert.doesNotMatch(content,/Corrected seaside service area|\/articles\/branch-6(?:["<])/);assert.match(content,/\/articles\/branch-5/);
  }
  const saved=await x.open('/reader/saved');assert.match(saved.html,/Article unavailable/);assert.doesNotMatch(saved.html,/Corrected seaside|\/articles\/branch-6/);
  assert.equal((await x.send('rollback',{version})).status,303);
  assert.match((await x.open('/reader/saved')).html,/Corrected seaside service area/);assert.match((await x.open('/reader/email')).html,/Unsubscribed/);
  assert.deepEqual(choices(),retained);
  assert.deepEqual(x.mail.rows(),[{source:'visitnorthwood',status:'unsubscribed'}]);
  assert.equal(x.db.prepare("SELECT coming_soon FROM tenants WHERE slug='visitnorthwood'").get().coming_soon,0);
});

test('only the generated BoxSized index gets the local published-credit filter, never a custom or foreign index',async t=>{
  const x=await editorialFixture(t,'boxsized');
  const item={slug:'reviewed',title:'Published note',author:'Reviewed team',category:'Notes',summary:'Synthetic summary.',body:'Synthetic marker.'};
  assert.equal((await x.article(item)).status,303);
  assert.equal((await x.article({...item,slug:'peer',title:'Published peer'})).status,303);
  const version=await x.publish();await x.launch();
  assert.match(await(await x.run(x.domain+'/articles')).text(),/Find an article/);
  const foreign=await x.run('warrenmd.com/articles');assert.doesNotMatch(await foreign.text(),/Find an article|Published note/);
  const row=x.db.prepare('SELECT t.id,c.manifest_json FROM tenants t JOIN tenant_site_configs c ON c.tenant_id=t.id WHERE t.slug=? AND c.version=?').get('boxsized',version);
  const manifest=JSON.parse(row.manifest_json);
  // Imported previously published authored route; the generated filter must not override it.
  manifest.pages.push({path:'/articles',template:'LandingPage',meta:{title:'Custom index',description:'Custom index description.'},sections:[{id:'custom-list',type:'article-list',props:{heading:'Custom editorial selection',items:[{title:'Custom selection',summary:'Explicit authored index.',href:'/articles/reviewed'}]}}]});
  const raw=JSON.stringify(manifest),hash=createHash('sha256').update(raw).digest('hex');
  const next=version+1;
  x.db.prepare("INSERT INTO tenant_site_configs(tenant_id,version,status,manifest_json,manifest_sha256,published_at) VALUES(?,?,'archived',?,?,'2026-12-25T00:00:00Z')").run(row.id,next,raw,hash);
  assert.equal((await x.send('rollback',{version:next})).status,303);
  // Current portfolio route policy keeps arbitrary authored pages unavailable;
  // do not silently turn one into a generated searchable editorial index.
  const custom=await x.run(x.domain+'/articles');assert.equal(custom.status,404);
  const html=await custom.text();assert.doesNotMatch(html,/Find an article|Custom editorial selection/);
  assert.equal((await x.send('rollback',{version})).status,303);
  assert.match(await(await x.run(x.domain+'/articles')).text(),/Find an article/);
});
