import test from 'node:test';
import assert from 'node:assert/strict';
import { collectionManifest, editorialRecord, makeEditorialArticle } from '@duganlabs/greenput/editorial-collections';
import { editorialFixture, story } from './_editorial-collections.mjs';
const body = async (x, path) => {
  const res = await x.run(x.domain + path);
  assert.equal(res.status, 200, path);
  return res.text();
};

test('VisitNorthwood publishes sourced directory, excludes restricted entries, corrects then restores exactly', async t => {
  let now = Date.parse('2096-02-28T08:00Z');
  t.mock.method(Date, 'now', () => now);
  t.mock.method(globalThis, 'fetch', () => assert.fail('Unexpected remote call'));
  const x = await editorialFixture(t);
  const listings = [
    story,
    { ...story, slug: 'cycle', title: 'Avenue Cycles', category: 'Café supplies', place: 'North shore', summary: 'Bicycle tune-ups.' },
    { ...story, slug: 'dock', title: 'Riverside Repair', category: 'Cafe\u0301   supplies', place: 'West bank', summary: 'Small appliance repairs.' },
    { ...story, slug: 'hidden', title: 'Direct only', listing: 'unlisted', category: 'Unlisted category' },
    { ...story, slug: 'future', title: 'Opening later', release: '2096-03-02T08:00', category: 'Future category' },
    { ...story, slug: 'held', title: 'Withdrawn business' },
  ];
  for (const listing of listings) assert.equal((await x.article(listing)).status, 303);
  assert.equal((await x.send('hold', { slug: 'held' }, x.editor + '/articles')).status, 303);
  assert.equal((await x.run(x.domain + '/directory')).status, 404);
  const preview = await x.get('private.' + x.domain + '/preview/directory');
  assert.equal(preview.status, 200);
  const draft = await preview.text();
  assert.match(draft, /Opening later/);
  assert.doesNotMatch(draft, /Withdrawn business|Direct only|<search|<script|<form/);
  const first = await x.publish();
  assert.equal((await x.run(x.domain + '/directory')).status, 404);
  await x.launch();
  const publicPage = await x.run(x.domain + '/directory');
  assert.equal(publicPage.status, 200);
  const index = await publicPage.text();
  assert.match(index, /<search hidden/);
  assert.match(index, /<option value="Café supplies"/);
  assert.match(index, /Food &amp; drink/);
  assert.ok(index.indexOf('Avenue Cycles') < index.indexOf('Café &amp; Workshop'));
  assert.ok(index.indexOf('Café &amp; Workshop') < index.indexOf('Riverside Repair'));
  assert.doesNotMatch(index, /Direct only|Opening later|Withdrawn business|Unlisted category|Future category/);
  const filter = index.match(/<script data-bn="list-filter" nonce="([^"]+)">([\s\S]*?)<\/script>/);
  assert.ok(filter);
  assert.ok(publicPage.headers.get('content-security-policy').includes("'nonce-" + filter[1] + "'"));
  assert.doesNotMatch(filter[2], /Avenue Cycles|Food &amp; drink|fetch\(|localStorage|sessionStorage/);
  assert.match(publicPage.headers.get('link'), /directory>; rel="canonical"/);
  const etag = publicPage.headers.get('etag');
  assert.equal((await x.run(x.domain + '/directory', { headers: { 'if-none-match': etag } })).status, 304);
  const direct = await x.run(x.domain + '/articles/hidden');
  assert.equal(direct.status, 200);
  assert.match(await direct.text(), /noindex/);
  for (const slug of ['held','future']) assert.equal((await x.run(x.domain + '/articles/' + slug)).status, 404);
  const feed = await body(x, '/feed.xml');
  assert.match(feed, /East bank - Parts, tea and baked goods/);
  assert.doesNotMatch(feed, /Direct only|Opening later|Withdrawn business/);
  const sitemap = await body(x, '/sitemap.xml');
  assert.match(sitemap, /\/directory<\/loc>/);
  assert.doesNotMatch(sitemap, /articles\/(hidden|held|future)/);
  assert.equal((await x.article({ ...story, editing:'workshop', category: 'Retail', place:'North shore' })).status, 303);
  assert.match(await body(x, '/directory'), /East bank/);
  await x.publish();
  const revised = await x.run(x.domain + '/directory', { headers: { 'if-none-match': etag } });
  assert.equal(revised.status, 200);
  assert.match(await revised.text(), /Retail/);
  assert.doesNotMatch(await body(x, '/directory'), /East bank/);
  assert.equal((await x.send('hold', { slug:'workshop' }, x.editor + '/articles')).status, 303);
  await x.publish();
  assert.doesNotMatch(await body(x, '/directory'), /Café &amp; Workshop|Retail/);
  assert.equal((await x.send('rollback', { version:first })).status, 303);
  assert.match(await body(x, '/directory'), /East bank/);
  assert.match(await body(x, '/directory'), /Food &amp; drink/);
  assert.equal((await x.send('pause')).status, 303);
  assert.equal((await x.run(x.domain + '/directory')).status, 404);
});

test('WarrenMD source precision and WarrenDugan project ordering use the same reviewed revision boundaries', async t => {
  t.mock.method(globalThis, 'fetch', () => assert.fail('Unexpected remote call'));
  for (const [siteId, collection, path, dates] of [
    ['warrenmd','timeline','/timeline',['1918','1921-02','1921-02-03']],
    ['warrendugan','project','/projects',['2024','2025-03','2025-03-10']],
  ]) {
    const x = await editorialFixture(t, siteId);
    const entry = i => ({ ...story, slug: 'record-' + i, title: 'Synthetic record ' + i, collection, subjectDate: dates[i], place: '' });
    assert.equal((await x.article({ ...entry(0), source:'' })).status, 422);
    assert.equal((await x.article({ ...entry(0), collection:'business', place:'Wrong area' })).status, 422);
    for (const i of [2,0,1]) assert.equal((await x.article(entry(i))).status, 303);
    const preview = await x.get('private.' + x.domain + '/preview' + path);
    assert.equal(preview.status, 200);
    const draft = await preview.text();
    for (const date of dates) assert.ok(draft.includes('datetime="' + date + '"'), date);
    assert.doesNotMatch(draft, /<script|<form/);
    assert.equal((await x.run(x.domain + path)).status, 404);
    const first = await x.publish();
    await x.launch();
    const content = await body(x, path);
    const ordered = collection === 'timeline' ? [0,1,2] : [2,1,0];
    for (let i=1; i<ordered.length; i++) assert.ok(content.indexOf('Synthetic record ' + ordered[i-1]) < content.indexOf('Synthetic record ' + ordered[i]));
    assert.match(await body(x, '/articles/record-0'), /href="https:\/\/example.org\/workshop"/);
    const privateArticle = await x.get('private.' + x.domain + '/preview/articles/record-0');
    assert.match(await privateArticle.text(), /Source preview: https:\/\/example.org\/workshop/);
    assert.equal((await x.article({ ...entry(0), editing:'record-0', subjectDate:'2025-13' })).status, 422);
    assert.equal((await x.article({ ...entry(0), editing:'record-0', title:'Corrected record' })).status, 303);
    await x.publish();
    assert.match(await body(x, path), /Corrected record/);
    assert.equal((await x.send('rollback', { version:first })).status, 303);
    assert.doesNotMatch(await body(x, path), /Corrected record/);
    assert.equal((await x.run('hipowerinc.com' + path)).status, 404);
  }
});

test('event correction refreshes the feed validator without changing release date; cancellation and rollback follow the release', async t => {
  let now = Date.parse('2096-02-28T07:59:59.999Z');
  t.mock.method(Date, 'now', () => now);
  t.mock.method(globalThis, 'fetch', () => assert.fail('Unexpected remote call'));
  const x = await editorialFixture(t);
  const event = { ...story, slug:'event', collection:'event', title:'Synthetic event', subjectDate:'2096-02-29',
    release:'2096-02-28T08:00', startTime:'12:00', timeZone:'UTC' };
  assert.equal((await x.article(event)).status, 303);
  const first = await x.publish(); await x.launch();
  assert.equal((await x.run(x.domain + '/events')).status, 404);
  now++;
  const feed = await x.run(x.domain + '/feed.xml');
  assert.equal(feed.status, 200);
  const before = await feed.text();
  assert.match(before, /2096-02-29 12:00 \(UTC\) · East bank/);
  const pubDate = before.match(/<pubDate>([^<]+)<\/pubDate>/)?.[1];
  assert.ok(pubDate);
  const corrected = { ...event, editing:'event', place:'West bank', subjectDate:'2096-03-01' };
  delete corrected.release;
  assert.equal((await x.article(corrected)).status, 303);
  await x.publish();
  const after = await x.run(x.domain + '/feed.xml', { headers: { 'if-none-match': feed.headers.get('etag') } });
  assert.equal(after.status, 200);
  const updated = await after.text();
  assert.match(updated, /2096-03-01 12:00 \(UTC\) · West bank/);
  assert.equal(updated.match(/<pubDate>([^<]+)<\/pubDate>/)?.[1], pubDate);
  const cancellation = { ...corrected, collection:'', subjectDate:'', place:'', startTime:'', timeZone:'',
    title:'Organizer cancelled event', summary:'No event scheduled.' };
  assert.equal((await x.article(cancellation)).status, 303);
  await x.publish();
  assert.equal((await x.run(x.domain + '/events')).status, 404);
  assert.match(await body(x, '/articles/event'), /Organizer cancelled event/);
  assert.equal((await x.send('rollback', { version:first })).status, 303);
  assert.match(await body(x, '/events'), /Synthetic event/);
});

test('custom collection routes, unsupported fields, unreleased and unlisted records never become directory entries', () => {
  const siteId = 'visitnorthwood';
  const record = makeEditorialArticle(story, siteId);
  assert.ok(record);
  assert.equal(makeEditorialArticle({ ...story, collection:'timeline', subjectDate:'1918', place:'' }, siteId), null);
  assert.equal(makeEditorialArticle({ ...story, subjectDate:'2026' }, siteId), null);
  assert.equal(makeEditorialArticle({ ...story, source:'https://example.org/item#ref' }, siteId), null);
  const manifest = { siteId, siteName:'Synthetic', pages:[record, { path:'/directory', sections:[] }] };
  assert.equal(collectionManifest(manifest, '/directory'), null);
  const unlisted = makeEditorialArticle({ ...story, listing:'unlisted' }, siteId);
  assert.ok(editorialRecord(unlisted,siteId));
  assert.equal(editorialRecord(unlisted,siteId,{listed:true}),null);
});

test('only identical directory branches show the published paths and rollback undoes the ambiguity', async t => {
  t.mock.method(globalThis, 'fetch', () => assert.fail('Unexpected remote call'));
  const x = await editorialFixture(t);
  assert.equal((await x.article(story)).status,303);
  assert.equal((await x.article({ ...story, slug:'second', category:'Retail' })).status,303);
  const distinct=await x.publish(); await x.launch();
  const names=async () => body(x,'/directory');
  assert.doesNotMatch(await names(), /East bank · \/articles\/(workshop|second)/);
  assert.equal((await x.article({ ...story, slug:'second', editing:'second' })).status,303);
  assert.doesNotMatch(await names(), /East bank · \/articles\/(workshop|second)/);
  await x.publish();
  assert.match(await names(), /East bank · \/articles\/second/);
  assert.match(await names(), /East bank · \/articles\/workshop/);
  assert.equal((await x.send('rollback',{version:distinct})).status,303);
  assert.doesNotMatch(await names(), /East bank · \/articles\/(workshop|second)/);
});