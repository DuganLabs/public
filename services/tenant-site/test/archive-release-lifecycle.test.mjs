import test from 'node:test';
import assert from 'node:assert/strict';
import { setup, admin, apex, review, article, scan } from './_archive-publication.mjs';

for(const target of ['index','category','article','image','HEAD']) test('archive expiry during final read suppresses '+target,async t=>{
  const x=await setup(t);
  const realNow=Date.now(), expires=realNow+60000;let now=realNow;
  t.mock.method(Date,'now',()=>now);
  x.media.item.review.expiresAt=expires;
  const image=await x.release();
  const path=target==='index'?'/archive':target==='category'?'/archive/documents':target==='article'?article:image;
  const original=await x.run(apex+path);assert.equal(original.status,200);
  let catalogs=0;
  const get=x.media.bucket.get.bind(x.media.bucket);
  x.media.bucket.get=async key=>{
    const result=await get(key);
    if(key.endsWith('/catalog.json')&&++catalogs===2)now=expires;
    return result;
  };
  const response=await x.run(apex+path,{...(target==='HEAD'?{method:'HEAD'}:{}),headers:{'if-none-match':original.headers.get('etag')??'none'}});
  assert.ok(catalogs>=2);
  assert.equal(response.status,target==='article'?200:404);
  const html=await response.text();assert.doesNotMatch(html,/Synthetic composition|archive\/media/);
  if(target==='article')assert.match(html,/Synthetic source note/);
  const timeline=await x.publicText('/timeline');assert.doesNotMatch(timeline,/href="\/archive"/);
});

for(const mode of ['withdrawal','replacement'])test('cached archive shelves recheck catalog '+mode+' during approval lookup',async t=>{
  const x=await setup(t);await x.release();
  for(const path of ['/archive','/archive/documents']){
    x.media.item.review.withdrawnAt=null;x.media.bucket.version='fixture-upload-1';
    const prior=await x.run(apex+path);assert.equal(prior.status,200);
    const get=x.media.bucket.get.bind(x.media.bucket);let catalogs=0;
    x.media.bucket.get=async key=>{
      if(key.endsWith('/catalog.json')&&++catalogs===2){
        if(mode==='withdrawal')x.media.item.review.withdrawnAt=Date.now();
        else x.media.bucket.version='replaced-catalog';
      }
      return get(key);
    };
    const response=await x.run(apex+path,{headers:{'if-none-match':prior.headers.get('etag')}});
    assert.ok(catalogs>=2);assert.equal(response.status,404);assert.doesNotMatch(await response.text(),/Synthetic composition/);
    x.media.bucket.get=get;
  }
});

test('duplicate scans distinguish published citations on both shelves and withdraw only the selected scan',async t=>{
  const x=await setup(t);
  const second={...x.media.item,slug:'second',source:'https://example.org/second',review:{...x.media.item.review,id:'review_0123456789abcdee'}};
  x.media.catalog.items.push(second);
  assert.equal((await x.article({...x.item,slug:'second',source:second.source,citation:'Second citation'})).status,303);
  await x.publish();const first=await x.release();
  const review2=await x.inspect('/archive/review/second');
  assert.equal((await review2.submit()).status,303);
  for(const path of ['/archive','/archive/documents']){
    const html=await x.publicText(path);
    assert.match(html,/Example record/);assert.match(html,/Second citation/);
    assert.match(html,/href="\/articles\/sample"/);assert.match(html,/href="\/articles\/second"/);
  }
  const withdrawal=await x.inspect('/archive/review/second');assert.equal((await withdrawal.submit()).status,303);
  for(const path of ['/archive','/archive/documents']){
    const html=await x.publicText(path);assert.doesNotMatch(html,/Second citation|Example record|\/articles\/second/);
    assert.match(html,/href="\/articles\/sample"/);
  }
  assert.equal((await x.run(apex+first)).status,200);
  const unavailable=await x.get(admin+'/archive/review/missing');assert.equal(unavailable.status,404);
  const html=await unavailable.text();assert.match(html,/All materials/);assert.doesNotMatch(html,/<form/);
});

test('same citation disambiguates published paths, corrected transcription requires new decision even with same bytes',async t=>{
  const x=await setup(t);
  x.media.catalog.items.push({...x.media.item,slug:'second',source:'https://example.org/second',review:{...x.media.item.review,id:'review_0123456789abcdee'}});
  assert.equal((await x.article({...x.item,slug:'second',source:'https://example.org/second'})).status,303);
  await x.publish();
  const image=await x.release();
  const second=await x.inspect('/archive/review/second');assert.equal((await second.submit()).status,303);
  for(const path of ['/archive','/archive/documents']){
    const page=await x.publicText(path);
    assert.match(page,/Synthetic illustration[^<]*\/articles\/sample/);
    assert.match(page,/Synthetic illustration[^<]*\/articles\/second/);
  }
  x.media.item.transcript='Corrected transcription of synthetic image.';
  const previous=await x.inspect();
  assert.match(previous.html,/Previous approval/);assert.match(previous.html,/Approved revision/);assert.match(previous.html,/Article path/);
  assert.doesNotMatch(previous.html,/Corrected transcription|archive\/media/);
  assert.equal((await x.run(apex+image)).status,404);
  assert.equal((await previous.submit()).status,303);
  const latest=await x.inspect();assert.match(latest.html,/Corrected transcription/);assert.match(latest.html,/Publish scan/);
  const fresh=await x.release();assert.notEqual(fresh,image);
  assert.equal((await x.run(apex+fresh)).status,200);
});
