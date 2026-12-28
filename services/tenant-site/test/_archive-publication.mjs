import assert from 'node:assert/strict';
import { editorialFixture } from './_editorial-collections.mjs';
import { archiveFixture } from '../../../libs/greenput/test/_archive-media.mjs';

export const admin='admin.warrenmd.com',apex='warrenmd.com',review='/archive/review/sample',article='/articles/sample';
export const scan=html=>html.match(/<img src="(\/archive\/media\/[^"]+)"/)?.[1];
export async function setup(t,{citation='Example record',source='https://example.org/sample',kind='document'}={}){
  const x=await editorialFixture(t,'warrenmd');
  const tenant=x.db.prepare("SELECT id FROM tenants WHERE slug='warrenmd'").get().id;
  const media=await archiveFixture(tenant,{kind,transcript:'Synthetic shapes only.\nSquare and circle.'});
  Object.assign(x.env,{GREENPUT_OWNER_ID:'synthetic-primary',WARRENMD_ARCHIVE_ENABLED:'true',ARCHIVE_OBJECTS:media.bucket});
  const item={slug:'sample',title:'Synthetic illustration',author:'Example editor',category:'Test',summary:'A reviewed example.',body:'Synthetic source note.',source,citation,collection:'timeline',subjectDate:'2001'};
  assert.equal((await x.article(item)).status,303);const version=await x.publish();await x.launch();
  const inspect=async(path=review)=>{
    const response=await x.get(admin+path);const html=await response.text();assert.equal(response.status,200,html.slice(0,200));
    const fields=Object.fromEntries([...html.matchAll(/name="(csrf|command|stamp)" value="([^"]+)"/g)].map(([,k,v])=>[k,v]));
    const cookie=x.owner+'; '+response.headers.get('set-cookie')?.split(';')[0];
    return {html,fields,submit:(values={},origin='https://'+admin)=>x.run(admin+path,{method:'POST',headers:{origin,cookie},body:new URLSearchParams({...fields,...values})})};
  };
  const release=async()=>{
    const r=await inspect();assert.match(r.html,/Publish scan/);assert.equal((await r.submit()).status,303);
    const response=await x.run(apex+article);assert.equal(response.status,200);const image=scan(await response.text());assert.ok(image);return image;
  };
  const publicText=async(path=article)=>{const res=await x.run(apex+path);assert.equal(res.status,200,path);return res.text();};
  const rows=()=>x.db.prepare('SELECT action FROM tenant_archive_decisions ORDER BY id').all().map(x=>x.action);
  return {...x,media,tenant,item,version,inspect,release,publicText,rows};
}
