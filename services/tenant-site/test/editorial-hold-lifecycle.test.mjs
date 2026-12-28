import test from 'node:test';
import assert from 'node:assert/strict';
import { editorialFixture } from './_editorial-collections.mjs';

for(const site of ['boxsized','visitnorthwood','warrenmd','warrendugan'])test('cross-revision hold restores only selected entries, preserves peers and credits on '+site,async t=>{
  const x=await editorialFixture(t,site),editor=x.editor+'/articles';
  const author={slug:'synthetic-author',title:'Synthetic author',summary:'Synthetic author summary.'};
  assert.equal((await x.send('author',author,editor+'/authors')).status,303);
  const base={title:'Synthetic note',authorSlug:author.slug,category:'Notes',summary:'Synthetic summary.',body:'Synthetic body.',source:'https://example.org/source'};
  for(const slug of ['old-hold','new-hold','peer','direct'])assert.equal((await x.article({...base,slug,title:'Note '+slug,...(slug==='direct'?{listing:'unlisted'}:{})})).status,303);
  assert.equal((await x.send('hold',{slug:'old-hold'},editor)).status,303);
  const before=await x.publish();await x.launch();
  const read=async path=>{const response=await x.run(x.domain+path);assert.equal(response.status,200,path);return response.text()};
  async function visible(held,open){
    assert.equal((await x.run(x.domain+'/articles/'+held)).status,404);
    assert.equal((await x.run(x.domain+'/articles/'+open)).status,200);
    assert.equal((await x.run(x.domain+'/articles/peer')).status,200);
    assert.equal((await x.run(x.domain+'/articles/direct')).status,200);
    for(const path of ['/articles','/authors/'+author.slug,'/feed.xml','/sitemap.xml']){
      const page=await read(path);assert.match(page,/\/articles\/peer/);assert.match(page,new RegExp('/articles/'+open));
      assert.doesNotMatch(page,new RegExp('/articles/'+held+'|/articles/direct'));
    }
  }
  await visible('old-hold','new-hold');
  assert.equal((await x.send('resume',{slug:'old-hold'},editor)).status,303);
  assert.equal((await x.send('hold',{slug:'new-hold'},editor)).status,303);await visible('old-hold','new-hold');
  await x.publish();await visible('new-hold','old-hold');
  const review=await (await x.get(x.editor+'?revision='+before)).text();
  const row=slug=>review.split('</li>').find(part=>part.includes('/articles/'+slug+'<'));
  assert.match(row('old-hold'),/Before - Listed[\s\S]*After restore - On hold/);
  assert.match(row('new-hold'),/Before - On hold[\s\S]*After restore - Listed/);
  assert.equal((await x.send('rollback',{version:before})).status,303);
  await visible('old-hold','new-hold');
});
