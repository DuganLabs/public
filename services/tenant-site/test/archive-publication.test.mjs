import test from 'node:test';
import assert from 'node:assert/strict';
import { signOwnerSession, OWNER_SESSION_COOKIE } from '@duganlabs/basenative';
import { setup, admin, apex, review, article, scan } from './_archive-publication.mjs';

test('dormant archive enforces exact published source and primary review before public media, keeps text independent',async t=>{
  const x=await setup(t);
  assert.doesNotMatch(await x.publicText(),/archive\/media|Synthetic composition/);
  assert.equal((await x.run(apex+'/archive')).status,404);
  x.env.WARRENMD_ARCHIVE_ENABLED='false';assert.notEqual((await x.get(admin+review)).status,200);x.env.WARRENMD_ARCHIVE_ENABLED='true';
  const secondary=OWNER_SESSION_COOKIE+'='+await signOwnerSession('other@example.com',x.env.OWNER_AUTH_SECRET);
  assert.equal((await x.run(admin+review,{headers:{cookie:secondary}})).status,403);
  const approved=await x.inspect();assert.match(approved.html,/Synthetic composition/);assert.match(approved.html,/Created for local testing/);
  const privateScan=scan(approved.html);assert.ok(privateScan);
  assert.notEqual((await x.run(admin+privateScan)).status,200);assert.equal((await x.get(admin+privateScan)).status,200);
  assert.equal((await x.run(apex+privateScan)).status,404);
  assert.equal((await approved.submit({},'https://example.org')).status,403);assert.deepEqual(x.rows(),[]);
  assert.equal((await approved.submit()).status,303);assert.deepEqual(x.rows(),['release']);
  const publicPage=await x.publicText(),image=scan(publicPage);assert.ok(image);assert.match(publicPage,/Sample record|Example record/);assert.match(publicPage,/Synthetic shapes only/);assert.match(publicPage,/data-bn="document-figure"/);
  const scanResponse=await x.run(apex+image);assert.equal(scanResponse.status,200);assert.equal(scanResponse.headers.get('content-type'),'image/png');assert.match(scanResponse.headers.get('cache-control'),/no-store/);assert.deepEqual(new Uint8Array(await scanResponse.arrayBuffer()),x.media.image);
  const head=await x.run(apex+image,{method:'HEAD'});assert.equal(head.status,200);assert.equal(head.body,null);
  assert.match(await x.publicText('/archive'),/Synthetic composition/);assert.match(await x.publicText('/archive/documents'),/Synthetic composition/);
  assert.match(await x.publicText('/timeline'),/href="\/archive"/);
  assert.equal((await approved.submit()).status,409);
  assert.equal((await x.article({...x.item,editing:'sample',title:'Private corrected text'})).status,303);
  assert.equal((await x.run(apex+image)).status,200);assert.doesNotMatch(await x.publicText(),/Private corrected text/);
  const withdrawal=await x.inspect();assert.equal((await withdrawal.submit()).status,303);assert.deepEqual(x.rows(),['release','withdraw']);
  assert.equal((await x.run(apex+image)).status,404);assert.doesNotMatch(await x.publicText(),/archive\/media|Synthetic composition/);
  assert.match(await x.publicText(),/https:\/\/example.org\/sample/);
  const missing=await x.run(apex+'/archive/documents');assert.equal(missing.status,404);assert.match(await missing.text(),/Browse the timeline/);
});

test('source mismatch, missing citation and hold suppress the scan; fresh approval is separate after rollback',async t=>{
  const x=await setup(t,{citation:'',source:'https://example.org/different'});
  assert.match(await x.publicText(),/https:\/\/example.org\/different/);
  const queue=await x.inspect('/archive');assert.match(queue.html,/Source mismatch/);assert.doesNotMatch(queue.html,/Publish scan/);
  assert.equal((await x.get(admin+review)).status,404);
  assert.equal((await x.article({...x.item,editing:'sample',source:x.media.item.source})).status,303);await x.publish();
  const absent=await x.inspect();assert.match(absent.html,/Citation needed/);assert.doesNotMatch(absent.html,/Publish scan/);
  assert.equal((await x.article({...x.item,editing:'sample',source:x.media.item.source,citation:'Example cited record'})).status,303);const reviewed=await x.publish();
  const image=await x.release();
  assert.equal((await x.send('hold',{slug:'sample'},x.editor+'/articles')).status,303);assert.equal((await x.run(apex+image)).status,200);
  await x.publish();assert.equal((await x.run(apex+article)).status,404);assert.equal((await x.run(apex+image)).status,404);assert.deepEqual(x.rows(),['release','supersede']);
  assert.equal((await x.send('rollback',{version:reviewed})).status,303);assert.doesNotMatch(await x.publicText(),/archive\/media/);
  const restored=await x.release();assert.notEqual(restored,image);assert.equal((await x.run(apex+restored)).status,200);
  assert.equal((await x.send('rollback',{version:x.version})).status,303);assert.equal((await x.run(apex+restored)).status,404);assert.match(await x.publicText(),/https:\/\/example.org\/different/);assert.doesNotMatch(await x.publicText(),/archive\/media/);
});

test('rights expiry, altered catalog and withdrawal race suppress bytes and discovery including conditional responses',async t=>{
  const x=await setup(t);const image=await x.release();
  const prior=await x.run(apex+'/archive');assert.equal(prior.status,200);const etag=prior.headers.get('etag');assert.ok(etag);
  x.media.item.review.expiresAt=Date.now()-1;
  const expired=await x.run(apex+'/archive',{headers:{'if-none-match':etag}});assert.equal(expired.status,404);assert.doesNotMatch(await expired.text(),/Synthetic composition/);
  assert.equal((await x.run(apex+image,{method:'HEAD'})).status,404);assert.doesNotMatch(await x.publicText(),/archive\/media/);
  x.media.item.review.expiresAt=Date.UTC(2100,0,1);x.media.bucket.version='replacement-upload';
  assert.equal((await x.run(apex+image)).status,404);const previous=await x.inspect();assert.match(previous.html,/Previous approval/);assert.doesNotMatch(previous.html,/archive\/media/);assert.equal((await previous.submit()).status,303);
  const next=await x.release();assert.notEqual(next,image);
  const originalGet=x.media.bucket.get.bind(x.media.bucket);let injected=false;
  x.media.bucket.get=async key=>{const object=await originalGet(key);if(key.includes('/objects/')&&!injected){injected=true;x.media.item.review.withdrawnAt=Date.now();}return object;};
  assert.equal((await x.run(apex+next)).status,404);assert.ok(injected);assert.doesNotMatch(await x.publicText(),/archive\/media/);
});

