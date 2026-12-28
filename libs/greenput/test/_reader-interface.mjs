import assert from 'node:assert/strict';
import { fixture } from './governance-fixture.mjs';
import { dormantReaderPage } from '../src/reader-interface.js';
import { TENANT_EXPERIENCES } from '../src/experiences.js';
import { createD1TenantConfigStore } from '../../../services/tenant-site/src/index.js';
import { editorialFixture, story } from '../../../services/tenant-site/test/_editorial-collections.mjs';
import { loadAllDomainConfigs } from '../../../tools/greenput/seed-all-domains.mjs';
export const origin='https://account.greenput.com';
const manifest=loadAllDomainConfigs().find(row=>row.slug==='greenput').manifest;
export async function setup(t) {
  t.mock.method(globalThis,'fetch',()=>assert.fail('external call'));
  const account=fixture(t), site=await editorialFixture(t);
  const store=createD1TenantConfigStore(site.env.DB);
  const env={GREENPUT_DB:account.env.GREENPUT_DB,GREENPUT_DSAR_MODE:'reviewed',GREENPUT_ACCOUNT_PERMISSIONS_ENABLED:'true',
    GREENPUT_OWNER_ID:'member',OWNER_EMAILS:'member@example.com',GREENPUT_READER_ENABLED:'true',GREENPUT_READER_EMAIL_ENABLED:'true'};
  const scope={tenant:TENANT_EXPERIENCES.greenput,identity:{verified:true,subject:'member',owner:true,
    memberships:[{siteId:'greenput',role:'owner',active:true}]},manifest,nonce:crypto.randomUUID().replaceAll('-',''),
    resolveReaderPublication:async id=>id==='visitnorthwood'?{entry:await store.getActiveByHostname(site.domain),
      publicationSite:site.env.TENANT_PUBLICATION_SITE,launchSite:site.env.TENANT_LAUNCH_SITE}:null};
  const request=(path,init={},different={})=>dormantReaderPage(new Request(origin+path,init),env,{...scope,...different});
  for(let i=0;i<8;i++) assert.equal((await site.article({...story,slug:'branch-'+i,place:'Area '+i})).status,303);
  const published=await site.publish();await site.launch();
  return {account,site,env,scope,request,published};
}
export async function opened(x,path) {
  const res=await x.request(path);assert.equal(res.status,200);const html=await res.text();
  assert.match(res.headers.get('cache-control'),/no-store/);
  const cookie=res.headers.get('set-cookie').split(';')[0];
  const csrf=html.match(/name="csrf" value="([^\"]+)"/)?.[1];
  const command=html.match(/name="command" value="([^\"]+)"/)?.[1];
  return {html,submit:(over={})=>x.request(path,{method:'POST',headers:{cookie,origin,...over.headers},
    body:new URLSearchParams({csrf,command,...over.body})})};
}
