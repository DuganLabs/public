import './_ts.mjs';
import assert from 'node:assert/strict';
import { d1 } from './_d1.mjs';
import leads from '../src/index.js';
import { readerSubscriptions } from '../src/reader-subscriptions.js';
import { subjectIdFor } from '../src/consent-ledger.js';

// Existing real migrations; this adapter adds transactional batch support to
// the local SQLite only, with D1's result shape. No network or provider.
export function setupReaderSubscriptions(t, email='member@example.com', worker=leads) {
  const {db}=d1();t.after(()=>db.close());
  const stmt=(sql,args=[])=>({bind:(...values)=>stmt(sql,values),
    first:async()=>db.prepare(sql).get(...args)??null,all:async()=>({results:db.prepare(sql).all(...args)}),
    run:async()=>execute(sql,args),execute:()=>execute(sql,args)});
  function execute(sql,args){const r=db.prepare(sql).run(...args);return {meta:{changes:r.changes,last_row_id:Number(r.lastInsertRowid)}};}
  const DB={prepare:sql=>stmt(sql),async batch(statements){db.exec('BEGIN');try{const result=statements.map(s=>s.execute());db.exec('COMMIT');return result;}catch(error){db.exec('ROLLBACK');throw error;}}};
  const env={DB,BOOKING_LINK_SECRET:'local-fixture',TURNSTILE_SECRET_KEY:'fixture'};
  t.mock.method(globalThis,'fetch',async url=>{assert.match(String(url),/^https:\/\/challenges\.cloudflare\.com\/turnstile\//);return Response.json({success:true});});
  const doi={ttlDays:7,resendMinSeconds:60,maxSendsPerAddress:3};
  const post=(path,body)=>worker.fetch(new Request('https://leads.internal'+path,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)}),env,{waitUntil(){}});
  const subscribe=async source=>(await(await post('/lead',{email,source,host:source+'.com',consentVersion:'v1',consentChecked:true,
    consentText:'Yes, email me news.',token:'fixture',siteKey:'fixture',ip:'1.2.3.4',page:'https://'+source+'.com/',doi})).json()).doi;
  const confirm=async(source,offer,method='link')=>post(method==='code'?'/doi/code':'/doi',method==='code'?{source,email,code:offer.code}:{source,token:offer.token,act:true,doi});
  const request=async(path,extra={},contact=email)=>readerSubscriptions(new Request('https://leads.internal/reader/'+path,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({email:contact,subjectId:await subjectIdFor(env,contact),...extra})}),env);
  const rows=()=>db.prepare('SELECT source,status FROM leads ORDER BY source').all().map(x=>({...x}));
  const status=async()=>Object.fromEntries((await(await request('email')).json()).subscriptions.map(row=>[row.siteId,row]));
  return {db,env,email,subscribe,confirm,request,rows,status};
}
