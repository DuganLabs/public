import test from 'node:test';
import assert from 'node:assert/strict';
import { editorialFixture, story } from './_editorial-collections.mjs';
const entry = { title:'Reviewed article',slug:'reviewed',summary:'A public summary',body:'Private body search marker',author:'Plain text team',category:'Notes' };
const read = async (x,path,owner=false) => {
  const response = owner ? await x.get(path) : await x.run(x.domain+path);
  assert.equal(response.status,200,path);
  return response.text();
};
test('approved profiles and search fields release, preserve, unlist and rollback with linked work',async t=>{
  const x=await editorialFixture(t,'boxsized');
  t.mock.method(globalThis,'fetch',()=>assert.fail('no external calls'));
  const author={slug:'team',title:'Reviewed team',summary:'Author summary',biography:'First paragraph.\n\nSecond paragraph.',source:'https://example.org/biography',citation:'Reviewed source'};
  const category={slug:'notes',title:'Reviewed notes',summary:'Category summary'};
  const editor=x.editor+'/articles';
  assert.equal((await x.send('author',author,editor+'/authors')).status,303);
  assert.equal((await x.send('category',category,editor+'/categories')).status,303);
  assert.equal((await x.article({...entry,authorSlug:'missing'})).status,422);
  assert.equal((await x.article({...entry,authorSlug:'team',categorySlug:'notes',searchTitle:'Search title & more',searchDescription:'Search description'})).status,303);
  assert.equal((await x.article({...entry,slug:'peer',title:'Plain peer'})).status,303);
  const preview=await read(x,'private.'+x.domain+'/preview/authors/team',true);
  assert.match(preview,/First paragraph/); assert.match(preview,/Reviewed source/);
  assert.doesNotMatch(preview,/href="https:\/\/example.org|<script|<form/);
  assert.match(preview,/href="\/preview\/articles\/reviewed"/);
  const first=await x.publish(); await x.launch();
  const profile=await read(x,'/authors/team');
  assert.match(profile,/href="\/articles\/reviewed"/); assert.match(profile,/Reviewed source/); assert.doesNotMatch(profile,/Plain peer|Private body search marker/);
  const article=await read(x,'/articles/reviewed');
  assert.match(article,/href="\/authors\/team"/); assert.match(article,/href="\/categories\/notes"/);
  assert.match(article,/<title>Search title &amp; more<\/title>/); assert.match(article,/content="Search description"/);
  const index=await read(x,'/articles'); assert.match(index,/Find an article/); assert.match(index,/Reviewed team/); assert.doesNotMatch(index,/Private body search marker|Search title &amp; more/);
  assert.match(await read(x,'/sitemap.xml'),/\/authors\/team/);
  assert.equal((await x.article({...entry,editing:'reviewed',listing:'unlisted'})).status,303);
  await x.publish();
  const direct=await read(x,'/articles/reviewed');assert.match(direct,/Search title &amp; more/);assert.match(direct,/noindex/);assert.doesNotMatch(direct,/href="\/authors\/team"/);
  assert.equal((await x.run(x.domain+'/authors/team')).status,404);
  assert.doesNotMatch(await read(x,'/feed.xml'),/Reviewed article/);
  assert.equal((await x.send('rollback',{version:first})).status,303);
  assert.match(await read(x,'/authors/team'),/Reviewed article/);
});

test('history reviews every visibility path beyond the first group and distinguishes the working draft',async t=>{
  const x=await editorialFixture(t,'visitnorthwood');
  for(let i=0;i<10;i++) assert.equal((await x.article({...story,slug:'row-'+i,title:'History row '+i})).status,303);
  const original=await x.publish();await x.launch();
  for(let i=0;i<10;i++) assert.equal((await x.send('hold',{slug:'row-'+i},x.editor+'/articles')).status,303);
  await x.publish();
  assert.equal((await x.send('resume',{slug:'row-0'},x.editor+'/articles')).status,303);
  const review=await read(x,x.editor+'?revision='+original,true);
  assert.match(review,/10 article visibility/);assert.match(review,/Changes 9-10 of 10/);
  assert.match(review,/History row 9/); assert.match(review,/Newly readable - 10/);
  assert.match(review,/<details data-bn="accordion" data-variant="default" class="owner-states"><summary>Changes 9-10 of 10<svg[^>]*>\s*<use href="#bn-icon-down"\/>/);
  assert.match(review,/Before - On hold/);assert.match(review,/After restore - Listed/);
  assert.equal((await x.run(x.domain+'/articles/row-0')).status,404);
  assert.equal((await x.send('rollback',{version:original})).status,303);
  assert.equal((await x.run(x.domain+'/articles/row-0')).status,200);
});

// Synthetic archived rows use the same immutable schema; no production data.
test('history traverses beyond fifty releases across four editorial tenants, excludes drafts and supports pause',async t=>{
  for (const site of ['boxsized','visitnorthwood','warrenmd','warrendugan']) {
    const x=await editorialFixture(t,site);
    const item={...entry,...(site==='warrenmd'?{source:'https://example.org/archive'}:{})};
    assert.equal((await x.article(item)).status,303);
    const initial=await x.publish();await x.launch();
    const tenant=x.db.prepare('SELECT id FROM tenants WHERE slug=?').get(site).id;
    const saved=x.db.prepare('SELECT manifest_json,manifest_sha256 FROM tenant_site_configs WHERE tenant_id=? AND version=?').get(tenant,initial);
    const add=x.db.prepare("INSERT INTO tenant_site_configs(tenant_id,version,status,manifest_json,manifest_sha256,published_at) VALUES(?,?,'archived',?,?,'2026-12-25T00:00:00Z')");
    for(let v=initial+1;v<initial+60;v++)add.run(tenant,v,saved.manifest_json,saved.manifest_sha256);
    assert.equal((await x.article({...item,editing:item.slug,title:'Working draft only'})).status,303);
    await x.publish();
    let markup=await read(x,x.editor,true);
    for(let page=0;page<7;page++){
      const href=markup.match(/href="([^\"]+history=older-[0-9]+#history)"/)?.[1]; assert.ok(href,site+' page '+page);
      markup=await read(x,'private.'+x.domain+href,true);
    }
    assert.match(markup,new RegExp('revision='+initial+'(?:"|&amp;)'));
    const oldCursor=markup.match(/history=(older-[0-9]+)/); // cursor is retained in revision links
    const link=markup.match(new RegExp('href="([^\"]+revision='+initial+')"'))?.[1];assert.ok(link);
    assert.equal((await x.send('pause')).status,303);
    const review=await read(x,'private.'+x.domain+link.replaceAll('&amp;','&'),true);
    assert.match(review,/Visitors still see the coming-soon page/);
    assert.equal((await x.send('rollback',{version:initial})).status,303);
    assert.equal((await x.run(x.domain+'/articles/reviewed')).status,404);
  }
});

test('imported ambiguous credits are withheld independently and owner can repair a sourced project without rewriting its schedule',async t=>{
  const x=await editorialFixture(t,'warrendugan');
  const editor=x.editor+'/articles';
  const profile={slug:'team',title:'Reviewed team',summary:'Public profile',biography:'Reviewed biography.',source:'https://example.org/profile'};
  assert.equal((await x.send('author',profile,editor+'/authors')).status,303);
  const project={...entry,slug:'project',collection:'project',subjectDate:'2025-03',source:'https://example.org/project',authorSlug:'team',release:'2025-04-01T12:00'};
  assert.equal((await x.article(project)).status,303);
  assert.equal((await x.article({...project,slug:'peer',title:'Plain peer',authorSlug:''})).status,303);
  const good=await x.publish();await x.launch();
  const tenant=x.db.prepare('SELECT id FROM tenants WHERE slug=?').get('warrendugan').id;
  const row=x.db.prepare('SELECT manifest_json FROM tenant_site_configs WHERE tenant_id=? AND version=?').get(tenant,good);
  const imported=JSON.parse(row.manifest_json); imported.editorial.authors.push({...profile,title:'Ambiguous duplicate'});
  const raw=JSON.stringify(imported), digest=Buffer.from(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(raw))).toString('hex');
  const version=good+1;
  x.db.prepare("INSERT INTO tenant_site_configs(tenant_id,version,status,manifest_json,manifest_sha256,published_at) VALUES(?,?,'archived',?,?,'2026-12-25T00:00:00Z')").run(tenant,version,raw,digest);
  assert.equal((await x.send('rollback',{version})).status,422);
  // Simulate an old import already active; the runtime must not disclose the broken linked record.
  x.db.prepare('UPDATE tenants SET marketing_version=?, site_generation=site_generation+1 WHERE id=?').run(version,tenant);
  assert.equal((await x.run(x.domain+'/articles/project')).status,404);
  assert.equal((await x.run(x.domain+'/authors/team')).status,404);
  assert.match(await read(x,'/projects'),/Plain peer/);
  assert.doesNotMatch(await read(x,'/feed.xml'),/Reviewed article/);
  // The working draft still contains the good profile. Repair explicitly through the existing owner form.
  assert.equal((await x.article({...project,editing:'project',authorSlug:'',author:'Corrected plain byline',release:undefined})).status,422);
  const correction={...project,editing:'project',authorSlug:'',author:'Corrected plain byline'};delete correction.release;
  assert.equal((await x.article(correction)).status,303);
  await x.publish();
  const repaired=await read(x,'/articles/project');assert.match(repaired,/Corrected plain byline/);assert.doesNotMatch(repaired,/href="\/authors\/team"/);
  const stored=x.db.prepare('SELECT manifest_json FROM tenant_site_configs WHERE tenant_id=? AND version=?').get(tenant,x.draftVersion());
  assert.equal(JSON.parse(stored.manifest_json).pages.find(page=>page.path==='/articles/project').meta.releaseAt,'2025-04-01T12:00:00Z');
});
