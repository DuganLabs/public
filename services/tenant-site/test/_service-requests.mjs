import assert from 'node:assert/strict';
import { estimateFixture, path } from './_estimates.mjs';
import { d1Adapter } from '../../../libs/greenput/test/governance-fixture.mjs';
import { createGovernance } from '../../../libs/greenput/src/governance.js';
import { acceptCurrentTerms } from '../../leads/test/_d1.mjs';
import leads from '../../leads/src/index.js';

export const account = 'account.hipowerinc.com';
export const value = (html, field) => html.match(new RegExp('name="'+field+'" value="([^"]+)"'))?.[1];
export async function requestFixture(t,{approved = true, worker} = {}) {
  const site = await estimateFixture(t,{worker});
  const { env, portal: db } = site;
  // Run only the existing read-only terms check, in memory. fixture() rejects global fetch.
  const unexpected = [];
  t.after(() => assert.deepEqual(unexpected, []));
  acceptCurrentTerms(site.db);
  site.db.exec('UPDATE contractors SET active=1 WHERE id=1');
  db.exec(`UPDATE workspaces SET slug='test-business' WHERE id='test-business';
    INSERT INTO consumer_accounts (id,email,first_name,last_name,email_verified_at)
      VALUES ('member','sample@example.invalid','Sample','Client','2026-01-01T00:00:00Z');
    INSERT INTO customers (id,workspace_id,first_name,last_name,created_by)
      VALUES ('linked','test-business','Sample','Client','tester');
    INSERT INTO consumer_provider_links (id,consumer_id,workspace_id,customer_id)
      VALUES ('link','member','test-business','linked');
    INSERT INTO consumer_data_policies
      (id,workspace_id,version,purpose,explanation,mode,fields_json,access_ms,retention_ms,retention_trigger,approved_at)
      VALUES ('policy','test-business','v1','quote','Use the saved details for this quote.','grant_keep',
        '["firstName","email"]',3600000,7200000,'granted',1);
    UPDATE workspace_availability SET closes_at='17:00'`);
  for (let i=0;i<7;i++) if(i!==1) db.prepare(`INSERT INTO workspace_availability(id,workspace_id,weekday,is_open,opens_at,closes_at)
     VALUES (?,'test-business',?,1,'09:00','17:00')`).run('day-'+i,i);
  Object.assign(env, {
    GREENPUT_OWNER_ID:'member', GREENPUT_DB:d1Adapter(db),
    GREENPUT_PROVIDER_OPERATOR:{subject:'member',workspaceId:'test-business',actorId:'tester'},
    HIPOWER_REQUESTS_ENABLED:'true', HIPOWER_REQUEST_POLICY:{id:'policy',version:'v1',workspaceId:'test-business'},
    LEADS:{ fetch(url,init) {
      const request = new Request(url,init);
      if (request.method !== 'GET' || new URL(request.url).pathname !== '/compliance/terms/status') {
        unexpected.push('unexpected lead request');
        throw new Error('Only terms checks are available');
      }
      return leads.fetch(request,{DB:env.DB});
    } },
  });
  const customer = createGovernance({db:env.GREENPUT_DB,leads:env.LEADS}).account({consumerId:'member',workspaceId:'test-business'});
  const grant = () => customer.grant({policyId:'policy',version:'v1',fields:['firstName','email']});
  if(approved) await grant();
  async function estimate() {
    const token=value(await (await site.visit()).text(),'token');
    const response=await site.post({token,action:'next',previous:'yes',answer:'no'});
    assert.equal(response.status,200);
    const html=await response.text();
    const target=html.match(/href="https:\/\/account\.hipowerinc\.com(\/requests\/estimate\/[^"]+)"/)?.[1];
    return {target,html,token};
  }
  async function open(target) {
    const response=await site.get(account+target);
    const html=await response.text();
    const cookie=site.owner+'; '+response.headers.get('set-cookie')?.split(';')[0];
    const form = key=>html.match(/<form [\s\S]*?<\/form>/g)?.find(form=>form.includes('name="action" value="'+key+'"'));
    function post(action,options={},headers={}) {
      const content=form(action);
      assert.ok(content,'missing form '+action+' at '+response.status);
      const hidden=Object.fromEntries([...content.matchAll(/<input [^>]*type="hidden"[^>]*name="([^"]+)" value="([^"]*)"/g)]
        .map(m=>[m[1],m[2]]));
      return site.run(account+target.split('?')[0],{method:'POST',headers:{origin:'https://'+account,cookie,...headers},
        body:new URLSearchParams({...hidden,action,...options})});
    }
    return {response,html,form,post,cookie};
  }
  return {...site,grant,customer,estimate,open,path};
}

export async function submit(s) {
  const {target}=await s.estimate();
  const screen=await s.open(target);
  const response=await screen.post('request', { agree: 'yes' });
  assert.equal(response.status,303);
  return response.headers.get('location');
}

export async function choose(s, path, index=0) {
  const list=await s.open(path);
  const start=[...list.html.matchAll(/name="start" value="([^"]+)"/g)][index]?.[1];
  assert.ok(start);
  const response=await list.post('review',{start});
  assert.equal(response.status,200);
  const html=await response.text();
  assert.match(html,/Confirm appointment/);
  const book=(overrides={})=>s.run(account+path,{method:'POST',headers:{
    origin:'https://'+account,cookie:list.cookie,
  },body:new URLSearchParams({token:value(html,'token'),stamp:value(html,'stamp'),action:'book',start,...overrides})});
  return {book,start};
}

export async function bookedRequest(t) {
  const s=await requestFixture(t);
  const path=await submit(s);
  const {book}=await choose(s,path);
  assert.equal((await book()).status,303);
  return {s,path};
}
