import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { signOwnerSession, OWNER_SESSION_COOKIE } from '@duganlabs/basenative';
import { d1 } from '../../leads/test/_d1.mjs';
import { buildSeedSql } from '../../../tools/greenput/seed-all-domains.mjs';
import { createTenantSiteWorker } from '../src/index.js';

export const origin='https://admin.basenative.com';
export async function frameworkFixture(t){
  const {db,DB}=d1();t.after(()=>db.close());db.exec(buildSeedSql());
  const env={GREENPUT_OWNER_ID:'synthetic-primary',OWNER_EMAILS:'owner@example.test,other@example.test',
    TEST_OWNER_EMAILS:'reader@example.test',OWNER_AUTH_SECRET:crypto.randomUUID(),GREENPUT_ENGINEERING_ENABLED:'true',
    DB:{prepare(sql){assert.match(sql,/^\s*SELECT\b/i,'only published config read');return DB.prepare(sql)}},LEADS:{fetch(){assert.fail('Unexpected provider operation')}}};
  const worker=process.env.TENANT_WORKER_PATH?(await import(pathToFileURL(process.env.TENANT_WORKER_PATH).href)).default
    :createTenantSiteWorker();
  const signed=email=>signOwnerSession(email,env.OWNER_AUTH_SECRET).then(value=>OWNER_SESSION_COOKIE+'='+value);
  const owner=await signed('owner@example.test');
  const run=(path,options={})=>worker.fetch(new Request(path.startsWith('https:')?path:origin+path,options),env);
  const get=(path,cookie=owner)=>run(path,cookie?{headers:{cookie}}:{});
  return {env,worker,db,owner,signed,run,get};
}
