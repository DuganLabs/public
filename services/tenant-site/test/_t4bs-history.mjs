import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { registrationDb } from '../../../libs/greenput/test/registration-d1.mjs';
import { d1 } from '../../leads/test/_d1.mjs';
import { buildSeedSql } from '../../../tools/greenput/seed-all-domains.mjs';
import { createTenantSiteWorker } from '../src/index.js';
import { onRequest } from '../../../apps/t4bs/private/functions/_middleware.js';

export const accountOrigin='https://account.t4bs.com', gameOrigin='https://play.t4bs.com', issuer='https://account.greenput.com';
const gameRoot=new URL('../../../apps/t4bs/private/',import.meta.url);
export async function historyFixture(t) {
  const db=d1(); db.db.exec(buildSeedSql());t.after(()=>db.db.close());
  const portal=registrationDb(t,['053-tenant-handoffs']);
  const game=new DatabaseSync(':memory:');t.after(()=>game.close());
  for(const name of ['schema.sql','migrations/0001_roles_and_share_cards.sql','migrations/0002_share_cards_puzzle_id.sql','migrations/0004_v2_engine.sql','migrations/0005_daily_schedule.sql','migrations/0006_submission_reason.sql'])game.exec(readFileSync(new URL(name,gameRoot),'utf8'));
  game.exec("INSERT INTO puzzles(category,phrase,anchors) VALUES ('Testing','OPEN THE BOX','[]')");
  const stmt=(sql,args=[])=>({bind:(...values)=>stmt(sql,values),all:()=>({results:game.prepare(sql).all(...args)}),first:()=>game.prepare(sql).get(...args)??null,run:()=>({meta:game.prepare(sql).run(...args)})});
  const env={DB:db.DB,T4BS_PLAY_ENABLED:'true',GREENPUT_DB:portal.DB,GREENPUT_SESSIONS:portal.SESSIONS,GAME_DB:{prepare:sql=>stmt(sql)},INVITATION_KEY:crypto.randomUUID(),GREENPUT_HANDOFF_KEY:btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32)))),LEADS:{fetch:async url=>new URL(url).pathname==='/invitations/eligible'?Response.json({eligible:true}):new Response(null,{status:404})}};
  const worker=process.env.TEST_HISTORY_WORKER?(await import(pathToFileURL(resolve(process.env.TEST_HISTORY_WORKER)).href)).createTenantSiteWorker():createTenantSiteWorker();
  const call=(request)=>worker.fetch(request,env);
  const gameEnv={DB:env.GAME_DB,ADMIN_HANDLES:'studio',OWNER:{fetch:(url,init)=>call(new Request(url,init))}};
  const play=request=>onRequest({request,env:gameEnv,next:()=>new Response(null,{status:404})});
  const post=(who,path,body)=>call(new Request(issuer+path,{method:'POST',headers:{origin:issuer,cookie:who.cookie,'content-type':'application/json'},body:JSON.stringify(body)}));
  const admin=portal.account('manager');portal.assign('t4bs',admin.subject,'admin');
  const register=(who,action,body)=>post(who,'/api/registration/t4bs/'+action,body);
  async function handoff(who,host){
    const auth=await post(who,'/api/session/authorize',{hostname:host}); assert.equal(auth.status,200);
    const {proof}=await auth.json();const request=new Request('https://'+host+'/api/session/claim',{method:'POST',headers:{origin:issuer},body:new URLSearchParams({proof})});
    const res=host==='play.t4bs.com'?await play(request):await call(request);assert.equal(res.status,303);
    if(host==='account.t4bs.com') assert.equal(res.headers.get('location'),'/membership');
    return res.headers.get('set-cookie').split(';')[0];
  }
  async function enroll(name){
    const visitor=portal.account(name);
    const {result:[{id}]}=await(await register(admin,'review',{emails:[visitor.email]})).json();
    const {result:{token}}=await(await register(admin,'approve',{id,email:visitor.email})).json();
    assert.equal((await register(visitor,'accept',{token})).status,200);
    const [gameCookie,accountCookie]=await Promise.all([handoff(visitor,'play.t4bs.com'),handoff(visitor,'account.t4bs.com')]);
    const claim=portal.db.prepare('SELECT claim_id FROM tenant_invitations WHERE id=?').get(id).claim_id;
    return {...visitor,id,claim,gameCookie,accountCookie};
  }
  const request=(who,path,body)=>play(new Request(gameOrigin+path,{method:body?'POST':'GET',headers:{origin:gameOrigin,cookie:who.gameCookie,'content-type':'application/json'},...(body?{body:JSON.stringify(body)}:{})}));
  async function finish(who,mode='daily'){
    const started=await request(who,'/api/session',{mode,puzzleId:1}); assert.equal(started.status,200);
    const {sessionId}=await started.json();
    const completed=await request(who,'/api/allin',{sessionId,wordsGuess:['OPEN','THE','BOX']});assert.equal(completed.status,200);
    const result=await completed.json();assert.equal(result.finished,'won');return result;
  }
  const read=(cookie,path='/membership',method='GET',origin=accountOrigin)=>call(new Request(origin+path,{method,headers:{cookie}}));
  return {env,portal,game,db,admin,register,enroll,request,finish,read,call,handoff};
}
