import assert from 'node:assert/strict';
export const event={slug:'evening',title:'Evening fair',summary:'A local event.',body:'Organizer announcement.',author:'Example editor',category:'Events',collection:'event',subjectDate:'2096-09-17',endDate:'2096-09-18',startTime:'20:00',endTime:'01:00',timeZone:'America/New_York',place:'Example hall',source:'https://example.org/event'};
export const cancelled={...event,editing:event.slug,collection:'',subjectDate:'',endDate:'',startTime:'',endTime:'',timeZone:'',place:'',title:'Cancelled evening',summary:'The organizer cancelled the evening.',body:'See the announcement.',source:'https://example.org/notice'};
export async function cancelWithNews(x){
  assert.equal((await x.article(cancelled)).status,303);
  for(let i=1;i<=6;i++)assert.equal((await x.article({slug:'news-'+i,title:'News '+i,summary:'Community update.',body:'Local test only.',author:event.author,category:'News'})).status,303);
  return x.publish();
}
export async function read(x,path,init){const r=await x.run(x.domain+path,init);assert.equal(r.status,200,path);return r;}
