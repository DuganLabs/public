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
  assert.match(review,/<details data-bn="accordion" data-variant="default"><summary>Changes 9-10 of 10<svg[^>]*>\s*<use href="#bn-icon-down"\/>/);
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

// Source-backed biographies never escape their own released profile. A broken
// imported linked credit is reviewable but cannot be published or restored.
test('profile release boundary, summary fallback and imported linked project repair preserve the reviewed source and schedule',async t=>{
  const clock=t.mock.method(Date,'now',()=>Date.parse('2099-01-01T01:00Z')-120000);
  const x=await editorialFixture(t,'warrendugan'),editor=x.editor+'/articles';
  const author={slug:'writer',title:'Public writer',summary:'Public profile summary',biography:'Editing & production.\n\nPublic credits.',source:'https://example.org/profile',citation:'Studio & team'};
  assert.equal((await x.send('author',author,editor+'/authors')).status,303);
  const project={...entry,slug:'project',title:'Linked project',collection:'project',subjectDate:'2025',source:'https://example.org/work',authorSlug:'writer',release:'2099-01-01T01:00'};
  assert.equal((await x.article(project)).status,303);const future=await x.publish();await x.launch();
  assert.equal((await x.run(x.domain+'/authors/writer')).status,404);assert.equal((await x.run(x.domain+'/projects')).status,404);
  const preview=await read(x,'private.'+x.domain+'/preview/authors/writer',true);
  assert.match(preview,/https:\/\/example.org\/profile/);assert.doesNotMatch(preview,/href="https:\/\/example.org|<script|<form/);
  clock.mock.mockImplementation(()=>Date.parse('2099-01-01T01:00Z'));
  const published=await read(x,'/authors/writer');assert.match(published,/Editing &amp; production/);assert.match(published,/Public credits/);assert.match(published,/Studio &amp; team/);assert.match(published,/href="https:\/\/example.org\/profile"/);assert.match(published,/href="\/articles\/project"/);
  for(const route of ['/','/articles','/projects','/articles/project','/feed.xml','/sitemap.xml'])assert.doesNotMatch(await read(x,route),/Public credits|Studio &amp; team|example.org\/profile/);
  assert.equal((await x.run('boxsized.com/authors/writer')).status,404);
  assert.match(await read(x,'/articles/project'),/href="\/authors\/writer"/);
  assert.equal((await x.send('author',{...author,editing:'writer',biography:'',source:'',citation:''},editor+'/authors')).status,303);await x.publish();
  const summary=await read(x,'/authors/writer');assert.match(summary,/Public profile summary/);assert.doesNotMatch(summary,/Public credits|example.org\/profile/);
  assert.equal((await x.send('rollback',{version:future})).status,303);assert.match(await read(x,'/authors/writer'),/Public credits/);
  // Import a synthetically corrupted linked draft via the same version schema.
  assert.equal((await x.article({...project,editing:'project'})).status,303);
  const tenant=x.db.prepare('SELECT id FROM tenants WHERE slug=?').get('warrendugan').id,version=x.draftVersion();
  const row=x.db.prepare('SELECT manifest_json FROM tenant_site_configs WHERE tenant_id=? AND version=?').get(tenant,version);
  const imported=JSON.parse(row.manifest_json);imported.pages.find(p=>p.path==='/articles/project').sections[0].props.authorSlug='missing-writer';
  const raw=JSON.stringify(imported),digest=Buffer.from(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(raw))).toString('hex');
  x.db.prepare("INSERT INTO tenant_site_configs(tenant_id,version,status,manifest_json,manifest_sha256) VALUES(?,?,'draft',?,?)").run(tenant,version+1,raw,digest);
  const blocked=await x.send('publish',{version:version+1});assert.equal(blocked.status,422);assert.match(await blocked.text(),/missing or ambiguous linked credits/i);
  assert.equal(x.db.prepare('SELECT marketing_version FROM tenants WHERE id=?').get(tenant).marketing_version,future);
  const repair={...project,editing:'project'};delete repair.release;
  assert.equal((await x.article(repair)).status,303);await x.publish();
  assert.match(await read(x,'/articles/project'),/href="\/authors\/writer"/);assert.match(await read(x,'/authors/writer'),/href="\/articles\/project"/);
  const repaired=x.draftVersion(),saved=x.db.prepare('SELECT manifest_json FROM tenant_site_configs WHERE tenant_id=? AND version=?').get(tenant,repaired);assert.equal(JSON.parse(saved.manifest_json).pages.find(p=>p.path==='/articles/project').meta.releaseAt,'2099-01-01T01:00:00Z');
  x.db.prepare("INSERT INTO tenant_site_configs(tenant_id,version,status,manifest_json,manifest_sha256,published_at) VALUES(?,?,'archived',?,?,'2099-01-01T01:00:00Z')").run(tenant,repaired+1,raw,digest);
  assert.equal((await x.send('rollback',{version:repaired+1})).status,422);
  const ambiguous=JSON.parse(saved.manifest_json);ambiguous.editorial.authors.push({...author,title:'Duplicate writer'});
  const duplicateRaw=JSON.stringify(ambiguous),duplicateDigest=Buffer.from(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(duplicateRaw))).toString('hex');
  x.db.prepare("INSERT INTO tenant_site_configs(tenant_id,version,status,manifest_json,manifest_sha256) VALUES(?,?,'draft',?,?)").run(tenant,repaired+2,duplicateRaw,duplicateDigest);
  assert.equal((await x.send('publish',{version:repaired+2})).status,422);
  assert.equal(x.db.prepare('SELECT marketing_version FROM tenants WHERE id=?').get(tenant).marketing_version,repaired);
  assert.match(await read(x,'/authors/writer'),/href="\/articles\/project"/);
  clock.mock.restore();
});

for(const site of ['boxsized','visitnorthwood','warrenmd','warrendugan'])test('restore review covers direct, held, scheduled and removed work in '+site,async t=>{
  const clock=t.mock.method(Date,'now',()=>Date.parse('2099-01-01T01:00Z')-120000);
  const x=await editorialFixture(t,site),base={...entry,source:'https://example.org/work'};
  const add=async fields=>assert.equal((await x.article({...base,...fields})).status,303);
  await add({slug:'held',title:'Held article'});await add({slug:'direct',title:'Direct article'});await add({slug:'scheduled',title:'Scheduled article'});
  const target=await x.publish();await x.launch();
  assert.equal((await x.send('hold',{slug:'held'},x.editor+'/articles')).status,303);
  await add({slug:'direct',editing:'direct',title:'Direct article',listing:'unlisted'});
  await add({slug:'scheduled',editing:'scheduled',title:'Scheduled article',release:'2099-01-01T01:00'});
  await add({slug:'added',title:'Added article'});const current=await x.publish();
  await add({slug:'direct',editing:'direct',title:'Never published title',listing:'unlisted'});
  clock.mock.mockImplementation(()=>Date.parse('2099-01-01T01:00Z')-1);
  const address=x.editor+'?revision='+target;
  const comparison=await x.get(address);assert.equal(comparison.status,200);assert.match(comparison.headers.get('cache-control'),/no-store/);
  const html=await comparison.text(),row=slug=>html.split('</li>').find(item=>item.includes('/articles/'+slug+'<'));
  assert.match(html,/4 article visibility/);assert.match(html,/Newly readable - 2/);assert.match(html,/No longer readable - 1/);
  assert.match(row('held'),/Before - On hold[\s\S]*After restore - Listed/);
  assert.match(row('direct'),/Before - Direct link only[\s\S]*After restore - Listed/);
  assert.match(row('scheduled'),/Before - Scheduled - 2099-01-01 01:00 UTC[\s\S]*After restore - Listed/);
  assert.match(row('added'),/Before - Listed[\s\S]*After restore - Not in revision/);assert.doesNotMatch(html,/Never published title/);
  clock.mock.mockImplementation(()=>Date.parse('2099-01-01T01:00Z'));
  const boundary=await read(x,address,true);assert.match(boundary,/3 article visibility/);assert.match(boundary,/Newly readable - 1/);assert.doesNotMatch(boundary,/Before - Scheduled - 2099/);
  // Stale generation cannot use a previously reviewed form for a write.
  const old=await x.form(address);await add({slug:'draft-only',title:'New private draft'});
  assert.equal((await old('rollback',{version:target})).status,409);
  assert.equal(x.db.prepare('SELECT marketing_version FROM tenants WHERE slug=?').get(site).marketing_version,current);
  // Current immutable evidence can fail independently of a reviewed target.
  const tenant=x.db.prepare('SELECT id FROM tenants WHERE slug=?').get(site).id;
  const corrupt=x.draftVersion()+1;
  x.db.prepare("INSERT INTO tenant_site_configs(tenant_id,version,status,manifest_json,manifest_sha256,published_at) SELECT tenant_id,?,'archived',manifest_json,?,'2099-01-01T01:00:00Z' FROM tenant_site_configs WHERE tenant_id=? AND version=?").run(corrupt,'0'.repeat(64),tenant,current);
  const corruptReview=await x.get(x.editor+'?revision='+corrupt);assert.equal(corruptReview.status,422);assert.deepEqual(await corruptReview.json(),{error:'request-rejected'});
  assert.equal((await x.send('rollback',{version:corrupt})).status,422);
  assert.equal(x.db.prepare('SELECT marketing_version FROM tenants WHERE id=?').get(tenant).marketing_version,current);
  x.db.prepare('UPDATE tenants SET marketing_version=?,site_generation=site_generation+1 WHERE id=?').run(corrupt,tenant);
  const unknown=await read(x,address,true);assert.match(unknown,/could not be compared/);assert.doesNotMatch(unknown,/Newly readable|No changes to current|Never published title/);assert.match(unknown,/Restore revision/);
  assert.equal((await x.send('rollback',{version:target})).status,303);
  assert.equal((await x.run(x.domain+'/articles/held')).status,200);assert.equal((await x.run(x.domain+'/articles/added')).status,404);
  clock.mock.restore();
});

// The server rejects a multiline search description without losing the
// submitted choice; a stale retry displays only the newer saved revision.
test('metadata correction keeps the raw leading newline and does not replay a stale draft',async t=>{
  const x=await editorialFixture(t,'boxsized');assert.equal((await x.article(entry)).status,303);const first=await x.publish();await x.launch();
  const edit=x.editor+'/articles';const rejected=await x.article({...entry,editing:entry.slug,searchTitle:'Review title',searchDescription:'\nPasted summary.\nAnother line.',listing:'unlisted'});
  assert.equal(rejected.status,422);const html=await rejected.text();
  assert.match(html,/aria-describedby="revision-error search-discovery-help" aria-invalid="true" autofocus/);
  assert.match(html,/<textarea[^>]*name="searchDescription"[^>]*>\n\nPasted summary\.\nAnother line\.<\/textarea>/);
  assert.match(html,/id="revision-error"/);assert.match(html,/value="unlisted" selected/);assert.match(html,/value="Review title"/);assert.equal(x.draftVersion(),first);
  const stale=await x.form(edit+'?edit='+entry.slug);
  assert.equal((await x.article({...entry,editing:entry.slug,searchTitle:'Newer saved title'})).status,303);
  const conflict=await stale('article',{...entry,editing:entry.slug,searchDescription:'\nUnsubmitted older text',searchTitle:'Stale title',listing:'unlisted'});
  assert.equal(conflict.status,409);const current=await conflict.text();assert.match(current,/Newer saved title/);
  assert.doesNotMatch(current,/Stale title|Unsubmitted older text|autofocus/);
  assert.doesNotMatch(current, /<[a-z][^>]*\saria-invalid="true"/i);
});
