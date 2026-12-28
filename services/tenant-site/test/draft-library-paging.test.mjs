import test from 'node:test';
import assert from 'node:assert/strict';
import { editorialFixture } from './_editorial-collections.mjs';

for(const siteId of ['visitnorthwood','warrenmd','boxsized','warrendugan']) test('owner draft paging and slug context '+siteId,async t=>{
  const x=await editorialFixture(t,siteId), editor=x.editor+'/articles';
  for(let i=1;i<=19;i++){
    const profile={slug:'writer-'+i,title:'Writer '+i,summary:'Synthetic profile'};
    assert.equal((await x.send('author',profile,editor+'/authors')).status,303);
    assert.equal((await x.article({slug:'note-'+i,title:'Synthetic Note '+i,summary:'Synthetic summary.',body:'Synthetic first paragraph.\nSecond paragraph.',authorSlug:profile.slug,category:'General',source:'https://example.org/source',...(i%3===0?{release:'2099-10-10T06:30'}:{}),...(i%4===0?{listing:'unlisted'}:{})})).status,303);
    if(i<=9) assert.equal((await x.send('hold',{slug:'note-'+i},editor)).status,303);
  }
  const start=await (await x.get(editor)).text();
  assert.match(start,/Browse all articles \(19\)/);
  assert.doesNotMatch(start,/href="[^"]+\?edit=note-1"/);
  const read=async(q,status=200)=>{const r=await x.get(editor+q);assert.equal(r.status,status,q);return r.text()};
  const page=await read('?list=held&page=2');
  assert.match(page,/9-9 of 9/);
  assert.match(page,/note-1"/);
  const gen=page.match(/draft=(\d+)/)[1];
  const address='?list=held&page=2&draft='+gen+'&edit=note-1';
  const entry=await read(address);
  assert.match(entry,/name="returnList" value="held.2"/);
  assert.match(entry,/Back to draft list/);
  assert.match(entry,/Article URL.*note-1/);
  const form=await x.form(editor+address);
  const bad=await form('article',{editing:'note-1',slug:'note-1',returnList:'held.2',title:'',summary:'Synthetic summary.',body:'Synthetic first paragraph.\nSecond paragraph.',source:'https://example.org/source',authorSlug:'writer-1',category:'General'});
  assert.equal(bad.status,422);
  assert.match(await bad.text(),/name="returnList" value="held.2"/);
  const resumed=await form('resume',{slug:'note-1',returnList:'held.2'});
  assert.equal(resumed.status,303);
  assert.match(resumed.headers.get('location'),/list=held&page=1&draft=\d+&result=resume/);
  assert.match(await read(address,409),/Open latest draft list/);
  assert.equal((await x.get(editor+'/authors?list=all&page=3')).status,200);
  assert.equal((await x.run(editor+'?list=all')).status!==200,true);
});

test('full length multiline events and biographies survive native CRLF submission',async t=>{
  const x=await editorialFixture(t,'visitnorthwood'), editor=x.editor+'/articles';
  const word=String.fromCodePoint(0x4e2d);
  const body=word.repeat(2999)+'\r\n'+word.repeat(3000);
  const values={slug:'long-event',title:word.repeat(120),author:word.repeat(80),category:word.repeat(60),summary:word.repeat(260),body,collection:'event',subjectDate:'2099-10-10',startTime:'09:30',endTime:'10:30',timeZone:'UTC',place:word.repeat(120),source:'https://example.org/source',citation:word.repeat(260),searchTitle:word.repeat(120),searchDescription:word.repeat(260),release:'2099-10-09T00:00',listing:'unlisted'};
  assert.ok(new URLSearchParams(values).toString().length>65536);
  assert.equal((await x.article(values)).status,303);
  assert.equal((await x.send('hold',{slug:values.slug},editor)).status,303);
  const read=await (await x.get(editor+'?edit=long-event')).text();
  assert.ok(read.includes(body.replace('\r\n','\n')));
  const send=await x.form(editor+'?edit=long-event');
  assert.equal((await send('article',{...values,editing:values.slug,subjectDate:'2099-10-11'})).status,303);
  const mismatch=await x.form(editor+'?edit=long-event');
  const rejected=await mismatch('article',{...values,editing:values.slug,collection:'business'});
  assert.equal(rejected.status,422);
  assert.match(await rejected.text(),/<input id="subjectDate"[^>]*aria-invalid="true"/);
  const updated=await (await x.get(editor+'?edit=long-event')).text();
  assert.ok(updated.includes(body.replace('\r\n','\n')));
  assert.match(updated,/Lift hold/);
  assert.match(updated,/value="2099-10-11"/);
  const biography=word.repeat(799)+'\r\n'+word.repeat(800);
  const profile={slug:'reviewed-writer',title:'Reviewed writer',summary:'Synthetic biography',biography,source:'https://example.org/source'};
  assert.equal((await x.send('author',profile,editor+'/authors')).status,303);
  const edit=await (await x.get(editor+'/authors?edit=reviewed-writer')).text();
  assert.ok(edit.includes(biography));
  const form=await x.form(editor+'/authors?edit=reviewed-writer');
  assert.equal((await form('author',{...profile,editing:profile.slug,biography:biography+word})).status,422);
});

test('paged category profiles retain exact repeated-title URL context and reject stale edits',async t=>{
 const x=await editorialFixture(t,'boxsized'), editor=x.editor+'/articles/categories';
 for(let i=1;i<=10;i++)assert.equal((await x.send('category',{slug:'category-'+i,title:'Repeated category',summary:'Synthetic summary'},editor)).status,303);
 const list=await x.get(editor+'?list=all&page=2');assert.equal(list.status,200);
 const html=await list.text();assert.match(html,/9-10 of 10/);assert.match(html,/category-1/);
 const generation=html.match(/draft=(\d+)/)[1];
 const edit=editor+'?list=all&page=2&draft='+generation+'&edit=category-1';
 const form=await x.get(edit);assert.equal(form.status,200);const content=await form.text();
 assert.match(content,/name="returnList" value="all.2"/);
 assert.match(content,/name="slug" value="category-1"/);
 assert.match(content,/Back to draft list/);
 const save=await x.form(edit);
 const invalid=await save('category',{editing:'category-1',slug:'category-1',title:'',summary:'Synthetic summary',returnList:'all.2'});
 assert.equal(invalid.status,422);assert.match(await invalid.text(),/name="returnList" value="all.2"/);
 const changed=await x.send('category',{editing:'category-2',slug:'category-2',title:'Changed category',summary:'Synthetic summary'},editor);
 assert.equal(changed.status,303);assert.equal((await x.get(edit)).status,409);
});
