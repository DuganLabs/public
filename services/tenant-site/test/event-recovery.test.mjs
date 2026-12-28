import test from 'node:test';
import assert from 'node:assert/strict';
import { editorialFixture } from './_editorial-collections.mjs';
import {event,cancelWithNews,read} from './_event-recovery.mjs';

test('cancelled final event leaves a non-indexable 404 with only a current article recovery, including HEAD and rollback',async t=>{
  t.mock.method(globalThis,'fetch',()=>assert.fail('unexpected external request'));
  const x=await editorialFixture(t);const calendar='/events',article='/articles/evening';
  const before=await x.run(x.domain+calendar);assert.equal(before.status,404);assert.doesNotMatch(await before.text(),/Browse all articles/);
  assert.equal((await x.article(event)).status,303);const first=await x.publish();await x.launch();
  const r=await read(x,calendar),etag=r.headers.get('etag');const oldFeed=await(await read(x,'/feed.xml')).text();
  assert.match(await r.text(),/2096-09-17[\s\S]*20:00[\s\S]*Example hall/);
  await cancelWithNews(x);
  const gone=await x.run(x.domain+calendar,{headers:{'if-none-match':etag}});assert.equal(gone.status,404);assert.match(gone.headers.get('cache-control'),/no-store/);
  const markup=await gone.text();assert.match(markup,/noindex/);assert.match(markup,/href="\/articles"[^>]*>Browse all articles<\/a>/);assert.doesNotMatch(markup,/Example hall|2096-09-17|Cancelled evening/);
  const head=await x.run(x.domain+calendar,{method:'HEAD',headers:{'if-none-match':etag}});assert.equal(head.status,404);assert.equal(head.body,null);
  assert.doesNotMatch(await(await read(x,'/')).text(),/Cancelled evening|href="\/events"/);
  assert.match(await(await read(x,'/articles')).text(),/href="\/articles\/evening"/);
  for(const path of ['/articles',article,'/feed.xml']){
    const body=await(await read(x,path)).text();assert.match(body,/The organizer cancelled the evening/);assert.doesNotMatch(body,/Example hall|2096-09-17|America\/New_York/);
  }
  assert.equal((await x.send('hold',{slug:event.slug},x.editor+'/articles')).status,303);await x.publish();
  assert.equal((await x.run(x.domain+article)).status,404);assert.doesNotMatch(await(await read(x,'/feed.xml')).text(),/Cancelled evening/);
  assert.equal((await x.send('rollback',{version:first})).status,303);assert.match(await(await read(x,calendar)).text(),/Example hall/);assert.equal(await(await read(x,'/feed.xml')).text(),oldFeed);
  assert.equal((await x.send('pause')).status,303);assert.doesNotMatch(await(await x.run(x.domain+calendar)).text(),/Browse all articles/);
});

test('only tied public event rows show their paths; different dates, organizer times and venues remain distinguishable',async t=>{
  const x=await editorialFixture(t);
  for(const item of [event,{...event,slug:'another-evening'}, {...event,slug:'different-date',subjectDate:'2096-09-19',endDate:'2096-09-20',place:'Other hall'}]) assert.equal((await x.article(item)).status,303);
  const first=await x.publish();await x.launch();
  const check=async (tied)=>{
    for(const path of ['/', '/articles','/events']){
      const html=await(await read(x,path)).text();
      for(const slug of ['evening','another-evening','different-date']){
        const matches=[...html.matchAll(new RegExp('<a[^>]+href="/articles/'+slug+'"[^>]*>([\\s\\S]*?)</a>','g'))];assert.equal(matches.length,1,path+' '+slug);
        const row=matches[0][1];assert.match(row,/Evening fair/);assert.match(row,/20:00/);assert.match(row,/01:00/);assert.match(row,/America\/New_York/);
        const date=slug==='different-date'?'2096-09-19':'2096-09-17';assert.ok(row.includes(date));
        if(tied&&slug!=='different-date')assert.ok(row.includes('/articles/'+slug));else assert.ok(!row.includes('/articles/'+slug));
      }
    }
  };await check(true);
  assert.equal((await x.article({...event,slug:'another-evening',editing:'another-evening',place:'New hall'})).status,303);await x.publish();
  await check(false);assert.equal((await x.send('rollback',{version:first})).status,303);await check(true);
});

test('legacy event edits preserve omitted release/range; only valid date and venue corrections reach RSS',async t=>{
  const mock=t.mock.method(Date,'now',()=>Date.parse('2096-09-16T00:00Z'));
  const x=await editorialFixture(t),item={...event,release:'2096-09-15T00:00'};
  assert.equal((await x.article(item)).status,303);
  const original=await x.publish();await x.launch();
  // The old editor lacks release and range controls. Preserve exact values.
  const legacy={slug:item.slug,editing:item.slug,title:item.title,summary:'Reviewed source note.',body:item.body,author:item.author,category:item.category,collection:item.collection,subjectDate:item.subjectDate,place:item.place,source:item.source};
  assert.equal((await x.article(legacy)).status,303);await x.publish();
  let feed=await read(x,'/feed.xml'),xml=await feed.text();
  assert.match(xml,/2096-09-17 20:00 to 2096-09-18 01:00/);assert.match(xml,/Example hall/);
  const pubDate=xml.match(/<pubDate>([^<]+)<\/pubDate>/)[1];
  const generation=x.draftVersion();
  assert.equal((await x.article({...legacy,subjectDate:'2096-09-19'})).status,422);
  assert.equal(x.draftVersion(),generation);
  // Change date pair only, then venue only; both refresh the RSS validator.
  assert.equal((await x.article({...legacy,subjectDate:'2096-09-19',endDate:'2096-09-20'})).status,303);await x.publish();
  feed=await read(x,'/feed.xml',{headers:{'if-none-match':feed.headers.get('etag')}});xml=await feed.text();
  assert.match(xml,/2096-09-19 20:00 to 2096-09-20 01:00/);assert.match(xml,/Example hall/);assert.equal(xml.match(/<pubDate>([^<]+)<\/pubDate>/)[1],pubDate);
  assert.equal((await x.article({...legacy,subjectDate:'2096-09-19',place:'Changed hall'})).status,303);await x.publish();
  const next=await read(x,'/feed.xml',{headers:{'if-none-match':feed.headers.get('etag')}});xml=await next.text();
  assert.match(xml,/2096-09-19 20:00 to 2096-09-20 01:00/);assert.match(xml,/Changed hall/);assert.equal(xml.match(/<pubDate>([^<]+)<\/pubDate>/)[1],pubDate);
  assert.equal((await x.send('rollback',{version:original})).status,303);
  assert.match(await(await read(x,'/feed.xml')).text(),/2096-09-17 20:00 to 2096-09-18 01:00.*Example hall/);
  mock.mock.restore();
});

test('a site without generated public index cannot supply calendar recovery',async t=>{
  const x=await editorialFixture(t);
  // The zero-entry site has no generated article list; no recovery link appears.
  assert.equal((await x.run(x.domain+'/events')).status,404);
  assert.doesNotMatch(await(await x.run(x.domain+'/events')).text(),/Browse all articles/);
  assert.equal((await x.article(event)).status,303);await x.publish();await x.launch();
  assert.equal((await x.send('hold',{slug:event.slug},x.editor+'/articles')).status,303);await x.publish();
  const missing=await x.run(x.domain+'/events');assert.equal(missing.status,404);assert.doesNotMatch(await missing.text(),/Browse all articles/);
  assert.equal((await x.run(x.domain+'/articles')).status,404);
});
