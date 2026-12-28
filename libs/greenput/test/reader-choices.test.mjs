import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { fixture, sql } from './governance-fixture.mjs';
import { createGovernance } from '../src/governance.js';
import { makeEditorialArticle } from '../src/editorial-collections.js';
import { readerPublicationProjection } from '../src/reader-choices.js';
import { createD1TenantConfigStore } from '../../../services/tenant-site/src/index.js';
import { editorialFixture, story } from '../../../services/tenant-site/test/_editorial-collections.mjs';
const first = { email:'member@example.com',email_verified_at:'2026-01-01T00:00:00Z' };
const second = { ...first,email:'other@example.com' };
const code = status => err => err.status === status;
const evidence = (entry, site, now=Date.parse('2026-01-01T00:00Z')) => ({entry,publicationSite:site,launchSite:site,now});

function example(site, version=1, articles=[]) {
  return { hostname:site+'.com',role:'public_apex',slug:site,tenantId:1,customDomainActive:true,
    canonicalOrigin:'https://'+site+'.com',config:{tenantId:1,slug:site,version,status:'published',
      manifest:{siteId:site,pages:[{path:'/',meta:{},sections:[]},...articles]}} };
}
function article(site, slug, extra={}) {
  return makeEditorialArticle({slug,title:'Shared title',author:'Editor',category:'Notes',summary:'A sample.',body:'Sample text.',
    source:'https://example.org/sample',...extra},site);
}

test('reader choice storage has matching fresh and migrated schema and constrained minimal fields', t => {
  const db = new DatabaseSync(':memory:');t.after(()=>db.close());
  db.exec(sql('schema.sql'));
  const baseline = db.prepare('PRAGMA table_info(consumer_reader_choices)').all();
  const indexes = db.prepare('PRAGMA index_list(consumer_reader_choices)').all();
  db.exec('DROP TABLE consumer_reader_choices');db.exec(sql('migrations/058-reader-choices.sql'));
  assert.deepEqual(db.prepare('PRAGMA table_info(consumer_reader_choices)').all(),baseline);
  assert.deepEqual(db.prepare('PRAGMA index_list(consumer_reader_choices)').all(),indexes);
  assert.deepEqual(baseline.map(row=>row.name),['id','consumer_id','site_id','kind','slug']);
  db.exec("INSERT INTO consumer_accounts (id,email,first_name,last_name) VALUES ('fixture','fixture@example.com','First','Last')");
  for(const [site,kind,slug] of [['greenput','follow',''],['boxsized','follow','article'],['boxsized','save','bad--path']])
    assert.throws(()=>db.prepare('INSERT INTO consumer_reader_choices VALUES (?,?,?,?,?)').run('id','fixture',site,kind,slug));
});

test('only current listed public articles from all four publishers can supply links',()=>{
  for(const site of ['boxsized','visitnorthwood','warrendugan','warrenmd']) {
    const valid=article(site,'first');const unlisted=article(site,'unlisted',{listing:'unlisted'});
    const scheduled=article(site,'future',{release:'2096-01-01T09:00'});
    const held=article(site,'held');held.meta.editorialHold=true;
    const entry=example(site,3,[valid,unlisted,scheduled,held]);
    assert.deepEqual(readerPublicationProjection(entry,site,evidence(entry,site)).records.map(row=>row.slug),['first']);
    assert.equal(readerPublicationProjection(entry,site,{publicationSite:site}),null);
    assert.equal(readerPublicationProjection({...entry,hostname:'wrong.example'},site,evidence(entry,site)),null);
    assert.equal(readerPublicationProjection({...entry,role:'public_www'},site,evidence(entry,site)),null);
    assert.equal(readerPublicationProjection({...entry,config:{...entry.config,status:'draft'}},site,evidence(entry,site)),null);
    assert.equal(readerPublicationProjection(example(site,1,[valid,valid]),site,evidence(entry,site)),null);
  }
});

test('the dormant universal account stays scoped against actual published correction, hold, and rollback',async t=>{
  t.mock.method(globalThis,'fetch',()=>assert.fail('Unexpected external call'));
  const accountFixture=fixture(t);
  const site=await editorialFixture(t);
  const store=createD1TenantConfigStore(site.env.DB);
  const resolveReaderPublication=async id=>id==='visitnorthwood' ? {
    entry:await store.getActiveByHostname(site.domain),publicationSite:site.env.TENANT_PUBLICATION_SITE,
    launchSite:site.env.TENANT_LAUNCH_SITE } : evidence(example(id,1,[article(id,'sample')]),id);
  const service=createGovernance({db:accountFixture.env.GREENPUT_DB,resolveReaderPublication});
  const owner=service.account({consumerId:'member',verifiedIdentity:first}).readers;
  const other=service.account({consumerId:'other',verifiedIdentity:second}).readers;
  assert.equal(service.account({consumerId:'member',verifiedIdentity:first,workspaceId:'north'}).readers,undefined);
  assert.equal(service.account({consumerId:'member',verifiedIdentity:first,relationship:{link_id:'link-n'}}).readers,undefined);
  assert.equal(service.account({consumerId:'member'}).readers,undefined);
  assert.equal(accountFixture.service.account({consumerId:'member',verifiedIdentity:first}).readers,undefined);
  assert.deepEqual(await owner.list(),[]);
  await assert.rejects(owner.add({site:'visitnorthwood',kind:'follow',version:1}),code(409));
  assert.equal((await site.article(story)).status,303);
  assert.equal((await site.article({...story,slug:'west',title:'Café & Workshop',place:'West bank'})).status,303);
  const firstVersion=await site.publish();await site.launch();
  let visible=readerPublicationProjection(await store.getActiveByHostname(site.domain),'visitnorthwood',{
    publicationSite:'visitnorthwood',launchSite:'visitnorthwood'});
  assert.equal(visible.directory.length,2);assert.deepEqual(visible.directory.map(row=>row.place),['West bank','East bank']);
  for(const id of ['boxsized','warrendugan','warrenmd']) await owner.add({site:id,kind:'follow',version:1});
  await owner.add({site:'visitnorthwood',kind:'follow',version:firstVersion});
  for(const slug of ['workshop','west','workshop']) await owner.add({site:'visitnorthwood',kind:'save',slug,version:firstVersion});
  await other.add({site:'boxsized',kind:'follow',version:1});
  assert.equal((await owner.list()).length,6);assert.equal((await other.list()).length,1);
  const saved=(await owner.list()).find(row=>row.slug==='workshop');
  await assert.rejects(other.remove({id:saved.id,fromSaved:true}),code(409));
  assert.equal((await site.article({...story,editing:'workshop',place:'North district'})).status,303);
  const corrected=await site.publish();
  await assert.rejects(owner.remove({id:saved.id,version:firstVersion}),code(409));
  assert.equal((await owner.list()).find(row=>row.id===saved.id).place,'North district');
  assert.equal((await site.send('hold',{slug:'workshop'},site.editor+'/articles')).status,303);
  await site.publish();
  const hidden=(await owner.list()).find(row=>row.id===saved.id);
  assert.deepEqual(hidden,{id:saved.id,site:'visitnorthwood',kind:'save',available:false});
  await assert.rejects(owner.remove({id:saved.id,version:corrected}),code(409));
  assert.equal((await site.send('rollback',{version:firstVersion})).status,303);
  assert.equal((await owner.list()).find(row=>row.id===saved.id).place,'East bank');
  assert.deepEqual(await owner.remove({id:saved.id,version:firstVersion}),{removed:true});
  assert.equal((await owner.list()).length,5);assert.equal((await other.list()).length,1);
  // Revocation/reverification of the existing account invalidates the old principal.
  accountFixture.db.exec("UPDATE consumer_accounts SET email_verified_at='2026-01-02T00:00:00Z' WHERE id='member'");
  await assert.rejects(owner.list(),code(403));
  await assert.rejects(owner.add({site:'boxsized',kind:'follow',version:1}),code(403));
  assert.equal((await other.list()).length,1);
});

test('bounded saves, scoped removal while held, and concurrent account re-verification remain safe',async t=>{
  const {db,env}=fixture(t);
  let entry=example('boxsized',1,Array.from({length:41},(_,i)=>article('boxsized','story-'+i)));
  let changeIdentity=false;
  const service=createGovernance({db:env.GREENPUT_DB,resolveReaderPublication:async site=>{
    if(changeIdentity) db.exec("UPDATE consumer_accounts SET email_verified_at='2026-01-03T00:00:00Z' WHERE id='member'");
    return evidence(entry,site);
  }});
  const owner=service.account({consumerId:'member',verifiedIdentity:first}).readers;
  for(let i=0;i<40;i++) await owner.add({site:'boxsized',kind:'save',slug:'story-'+i,version:1});
  await owner.add({site:'boxsized',kind:'save',slug:'story-0',version:1});
  assert.equal((await owner.list()).length,40);
  await assert.rejects(owner.add({site:'boxsized',kind:'save',slug:'story-40',version:1}),code(409));
  const saved=(await owner.list()).find(row=>row.slug==='story-0');
  entry=example('boxsized',2,entry.config.manifest.pages.slice(2));
  assert.deepEqual((await owner.list()).find(row=>row.id===saved.id),{id:saved.id,site:'boxsized',kind:'save',available:false});
  assert.deepEqual(await owner.remove({id:saved.id,fromSaved:true}),{removed:true});
  assert.equal((await owner.list()).length,39);
  changeIdentity=true;
  await assert.rejects(owner.add({site:'boxsized',kind:'save',slug:'story-40',version:2}),code(403));
  assert.equal(db.prepare('SELECT count(*) n FROM consumer_reader_choices').get().n,39);
});
