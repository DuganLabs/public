import assert from 'node:assert/strict';
import { editorialFixture,story } from './_editorial-collections.mjs';
export const boundary=Date.parse('2099-05-17T09:30Z');
export const counts={ 'Readable now':2,'Listed now':1,'Direct link only now':1,'Scheduled':2,'On hold':1,'Withheld from discovery or reading':0 };
export const availability=html=>Object.fromEntries([...html.matchAll(/<b>([^<]+)<\/b><span class="grouped-detail">(\d+) articles?<\/span>/g)].map(([,title,count])=>[title,Number(count)]));
export async function articleOverviewFixture(t,site='boxsized'){
  const x=await editorialFixture(t,site),admin='admin.'+x.domain,path=admin+'/overview',calls=[];
  Object.assign(x.env,{GREENPUT_OWNER_ID:'synthetic-primary',GREENPUT_OVERVIEW_ENABLED:'true',LEADS:{async fetch(url){calls.push(url);assert.equal(url,'https://leads.internal/lead-summary?source='+site);return Response.json({source:site,total:0,last1:0,last7:0});}}});
  const item={...story,collection:'',place:'',source:'https://example.org/synthetic',title:'Private synthetic article',author:'Synthetic owner',summary:'Synthetic summary',body:'Never expose the body in overview.'};
  for(const row of [{slug:'listed'},{slug:'direct',listing:'unlisted'},{slug:'held'},{slug:'upcoming',release:'2099-05-17T09:30'},{slug:'later',listing:'unlisted',release:'2099-06-01T09:00'}])assert.equal((await x.article({...item,...row})).status,303);
  assert.equal((await x.send('hold',{slug:'held'},x.editor+'/articles')).status,303);const version=await x.publish();
  const report=async()=>{const res=await x.get(path);assert.equal(res.status,200);assert.match(res.headers.get('cache-control'),/no-store/);return res.text();};
  return {...x,site,admin,path,version,item,report,calls};
}
