import test from 'node:test';
import assert from 'node:assert/strict';
import { collectionManifest } from '@duganlabs/greenput/editorial-collections';
import { editorialFixture,story } from './_editorial-collections.mjs';
const record=(slug,date,extra={})=>({...story,slug,title:'Sourced '+slug,collection:'timeline',subjectDate:date,place:'',...extra});
const decades=html=>[...html.matchAll(/href="#decade-(\d{4})"/g)].map(m=>m[1]);

test('indexed timeline decades follow exact release boundaries, hold, direct access, draft and rollback',async t=>{
  const at=Date.parse('2096-01-01T00:00Z'),clock=t.mock.method(Date,'now',()=>at-120000);
  const x=await editorialFixture(t,'warrenmd'),path=x.domain+'/timeline',preview='private.'+x.domain+'/preview/timeline';
  const rows=[record('year','1800'),record('month','1809-12'),record('day','1820-02-29',{release:'2096-01-01T00:00'}),record('unlisted','1850',{listing:'unlisted'})];
  for(const entry of rows)assert.equal((await x.article(entry)).status,303);
  const draft=await x.get(preview);assert.equal(draft.status,200);const draftText=await draft.text();assert.deepEqual(decades(draftText),['1800','1820']);assert.match(draftText,/href="\/preview\/articles\/day"/);assert.doesNotMatch(draftText,/href="\/articles\/|1850s|<script|<form/);
  assert.equal((await x.run(path)).status,404);const initial=await x.publish();await x.launch();const first=await x.run(path);assert.equal(first.status,200);const single=await first.text();assert.deepEqual(decades(single),[]);assert.match(single,/Historical records/);assert.doesNotMatch(single,/Sourced day|Sourced unlisted/);
  clock.mock.mockImplementation(()=>at);
  const changed=await x.run(path,{headers:{'if-none-match':first.headers.get('etag')}});assert.equal(changed.status,200);assert.match(changed.headers.get('link'),/rel="canonical"/);const grouped=await changed.text();assert.deepEqual(decades(grouped),['1800','1820']);assert.equal((grouped.match(/<h1>/g)||[]).length,1);assert.match(grouped,/<time datetime="1800">1800<\/time>/);assert.match(grouped,/<time datetime="1809-12">December 1809<\/time>/);assert.match(grouped,/<time datetime="1820-02-29">February 29, 1820<\/time>/);
  for(const route of ['/articles','/feed.xml','/sitemap.xml']){const response=await x.run(x.domain+route);const html=await response.text();assert.match(html,/\/articles\/day/);assert.doesNotMatch(html,/#decade-|Browse by decade|\/articles\/unlisted/);}
  assert.equal((await x.run(x.domain+'/articles/unlisted')).status,200);
  assert.equal((await x.send('hold',{slug:'day'},x.editor+'/articles')).status,303);assert.deepEqual(decades(await(await x.run(path)).text()),['1800','1820']);await x.publish();assert.deepEqual(decades(await(await x.run(path)).text()),[]);assert.equal((await x.run(x.domain+'/articles/day')).status,404);
  assert.equal((await x.send('rollback',{version:initial})).status,303);assert.deepEqual(decades(await(await x.run(path)).text()),['1800','1820']);assert.equal((await x.run(x.domain+'/articles/day')).status,200);
  assert.equal((await x.send('resume',{slug:'day'},x.editor+'/articles')).status,303);assert.equal((await x.article({...rows[2],editing:'day',listing:'unlisted'})).status,303);await x.publish();assert.deepEqual(decades(await(await x.run(path)).text()),[]);assert.equal((await x.run(x.domain+'/articles/day')).status,200);
  // An authored route is never replaced by the generated index.
  const tenant=x.db.prepare('SELECT id FROM tenants WHERE slug=?').get('warrenmd').id;
  const raw=x.db.prepare('SELECT manifest_json FROM tenant_site_configs WHERE tenant_id=? AND version=?').get(tenant,x.draftVersion()).manifest_json;
  const manifest=JSON.parse(raw);manifest.pages.push({path:'/timeline',template:'LandingPage',meta:{title:'Authored timeline'},sections:[{id:'custom',type:'article-list',props:{pageTitle:'Authored timeline',items:[]}}]});
  assert.equal(collectionManifest(manifest,'/timeline'),null);
});
