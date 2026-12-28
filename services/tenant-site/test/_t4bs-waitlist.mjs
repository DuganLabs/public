import '../../leads/test/_ts.mjs';
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import leads from '../../leads/src/index.js';
import { ledger, recordConsentText } from '../../leads/src/ledger.js';
import { d1 } from '../../leads/test/_d1.mjs';
import { registrationDb } from '../../../libs/greenput/test/registration-d1.mjs';
import { signOwnerSession, OWNER_SESSION_COOKIE } from '@duganlabs/basenative';
import { buildSeedSql } from '../../../tools/greenput/seed-all-domains.mjs';
import { createTenantSiteWorker } from '../src/index.js';

export const origin='https://admin.t4bs.com', path='/invitations';
export async function waitlistFixture(t){
  const source=d1();source.db.exec(buildSeedSql());t.after(()=>source.db.close());
  const portal=registrationDb(t,['053-tenant-handoffs']);
  const le=new Date('2026-01-01T00:00:00Z').getTime();
  const leadEnv={DB:source.DB,T4BS_WAITLIST_REVIEW_ENABLED:'true'};
  const env={DB:source.DB,GREENPUT_DB:portal.DB,GREENPUT_SESSIONS:portal.SESSIONS,INVITATION_KEY:crypto.randomUUID(),GREENPUT_OWNER_ID:'fixture-owner',OWNER_EMAILS:'owner@example.com,secondary@example.com',TEST_OWNER_EMAILS:'reader@example.com',OWNER_AUTH_SECRET:crypto.randomUUID(),T4BS_PLAY_ENABLED:'true',T4BS_WAITLIST_REVIEW_ENABLED:'true',LEADS:{fetch:(url,init)=>leads.fetch(new Request(url,init),leadEnv,{waitUntil:()=>assert.fail('Unexpected delivery or background task')})}};
  const worker=process.env.TEST_WAITLIST_WORKER?(await import(pathToFileURL(resolve(process.env.TEST_WAITLIST_WORKER)).href)).createTenantSiteWorker():createTenantSiteWorker();
  const text=await recordConsentText(leadEnv,'v2','Synthetic waitlist fixture',le);
  async function signup(id,sourceName='t4bs',host='t4bs.com'){
    const row={id,email:`fixture-player-${id}@example.com`,source:sourceName,host,consent_version:'v2',consent_text_hash:text};
    source.db.prepare("INSERT INTO leads(id,email,source,host,status,confirmed_at,consent_version,consent_text_hash) VALUES(?,?,?,?,'confirmed',?,'v2',?)").run(id,row.email,sourceName,host,new Date(le+id*1000).toISOString(),text);
    const ref=await ledger(leadEnv,row,'submit',null,{checkbox:true,turnstile:'pass'},le+id*1000-500);
    await ledger(leadEnv,row,'confirm',crypto.randomUUID(),{refEventId:ref,method:'code'},le+id*1000);
    return row;
  }
  for(let id=1;id<=8;id++)await signup(id);
  await signup(9,'basenative','basenative.dev');await signup(10,'t4bs','example.com');
  const signed=async email=>OWNER_SESSION_COOKIE+'='+await signOwnerSession(email,env.OWNER_AUTH_SECRET);
  const owner=await signed('owner@example.com');
  const call=request=>worker.fetch(request,env);
  const read=(cookie=owner)=>call(new Request(origin+path,{headers:{cookie}}));
  async function open(){const response=await read();assert.equal(response.status,200);const html=await response.text();const csrf=html.match(/name="csrf"[^>]*value="([a-f0-9]{32})"/)?.[1];assert.ok(csrf);const cookie=owner+'; '+response.headers.get('set-cookie').split(';')[0];return {html,submit:(command,fields={},where=origin)=>call(new Request(origin+path,{method:'POST',headers:{origin:where,cookie},body:new URLSearchParams({command,csrf,...fields})}))};}
  const manager=portal.account('fixture-manager');portal.assign('t4bs',manager.subject,'admin');
  return {env,leadEnv,source,portal,owner,signed,manager,call,read,open};
}
export function choices(html){return [...html.matchAll(/<option value="(\d+\.\d+\.[a-f0-9]{64})"/g)].map(m=>m[1]);}
