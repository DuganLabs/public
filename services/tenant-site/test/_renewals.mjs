import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { householdFixture } from './_household-projects.mjs';
import { registrationDb } from '../../../libs/greenput/test/registration-d1.mjs';
export const host='app.theduganhouse.com',path=host+'/renewals',origin='https://'+host;
export const migration=readFileSync(new URL('../migrations/household/0001-renewals.sql',import.meta.url),'utf8');
export async function renewalFixture(t){
  const site=await householdFixture(t);
  const business=registrationDb(t);
  site.env.GREENPUT_DB=business.DB;
  site.env.GREENPUT_OWNER_ID='synthetic-renewal-owner';
  const signed=site.signed;site.signed=name=>signed(name.split('@')[0]==='other'?'second':name.split('@')[0]);
  site.run=(host,init)=>site.worker.fetch(new Request('https://'+host,init),site.env);
  site.get=(host,cookie=site.owner)=>site.run(host,{headers:{cookie}});
  if(process.env.TEST_RENEWAL_WORKER) {
    const {createTenantSiteWorker}=await import(pathToFileURL(resolve(process.env.TEST_RENEWAL_WORKER)).href);
    site.worker=createTenantSiteWorker();
    site.run=(host,init)=>site.worker.fetch(new Request('https://'+host,init),site.env);
    site.get=(host,cookie=site.owner)=>site.run(host,{headers:{cookie}});
  }
  const calendar=site.db,home=site.env.HOUSEHOLD_DB;
  calendar.exec(migration);
  site.env.HOUSEHOLD_RENEWALS_ENABLED='true';
  async function open(suffix=''){
    const response=await site.get(path+suffix);assert.equal(response.status,200);const html=await response.text();
    const cookie=site.owner+'; '+response.headers.get('set-cookie')?.split(';')[0];
    const forms=[...html.matchAll(/<form[^>]*>([\s\S]*?)<\/form>/g)].map(([,fragment])=>Object.fromEntries([...fragment.matchAll(/<input type="hidden"[^>]*name="([^"]+)" value="([^"]+)"/g)].map(([,key,value])=>[key,value])));
    const submit=(command,values,headers={})=>{const fields=forms.find(form=>form.command===command);assert.ok(fields,command);return site.run(path,{method:'POST',headers:{origin,cookie,...headers},body:new URLSearchParams({...fields,...values})});};
    return {html,response,forms,submit};
  }
  const changes=()=>calendar.prepare('SELECT * FROM household_renewals ORDER BY rowid').all();
  return {...site,db:site.catalog,business,home,calendar,open,changes};
}
