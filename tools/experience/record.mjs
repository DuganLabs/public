// Runs only after the existing production promotion step. Never execute
// downloaded code, print provider payloads or use a PR checkout as a writer.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import { TENANT_EXPERIENCES } from '../../libs/greenput/src/experiences.js';
import { summarize } from './summary.mjs';

const repo = 'DuganLabs/public';
const sha = /^[0-9a-f]{40}$/;
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const number = /^[1-9]\d{0,19}$/;
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const targets = ['greenput-app','greenput-api','gp-tenant-site','greenput-tenant','greenput-marketing','dl-leads','t4bs'];

export function sourceStatement({snapshot:s,digest},source) {
  const json = JSON.stringify(s);
  assert(sha.test(source) && s.source===source && s.schema===1 && hash(json)===digest);
  assert(Buffer.byteLength(json)<=524288 && Number.isFinite(Date.parse(s.committedAt)));
  assert.deepEqual(s.summary,summarize(s));
  return {sql:'INSERT INTO ei_source VALUES(?,?,?,?,?) ON CONFLICT(source) DO UPDATE SET digest=excluded.digest WHERE digest<>excluded.digest',
    params:[source,1,digest,new Date(s.committedAt).toISOString(),json]};
}

export function delivery(record,committedAt,proof=null) {
  assert(record.schema===1 && record.mode==='production' && sha.test(record.source));
  for (const n of [record.run,record.attempt,record.promotion]) assert(number.test(n));
  const at = Date.parse(record.recordedAt);
  assert(Number.isFinite(at));
  const items = [];
  for (const [name,row] of Object.entries(record.targets??{})) {
    if (!targets.includes(name)) continue;
    const verified = row.status==='verified' && row.smoke==='passed' &&
      uuid.test(row.deployment) && uuid.test(row.version);
    const status = verified ? 'verified' :
      ['unchanged','held','manual','failed','not attempted'].includes(row.status)?row.status:'unknown';
    const item = {name,status};
    if (verified) {
      item.deployment=row.deployment;
      item.version=row.version;
      const elapsed = at-Date.parse(committedAt);
      item.leadSeconds = elapsed>=0?Math.round(elapsed/1000):null;
      if (name==='gp-tenant-site' && proof?.scope==='tenant-production-offline' && proof.schemaVersion===1 &&
          proof.source===record.source && proof.run===record.run && proof.attempt==='1' &&
          /^[a-f0-9]{64}$/.test(row.moduleSha256) && row.moduleSha256===proof.sha256 &&
          proof.total===66 && proof.screenshots===132) {
        item.synthetic={journeys:proof.total,screenshots:proof.screenshots,sha256:proof.sha256};
      }
    }
    items.push(item);
  }
  return {schema:1,source:record.source,committedAt,recordedAt:new Date(at).toISOString(),
    build:String(record.run),promotion:String(record.promotion),attempt:String(record.attempt),items};
}

export function eventStatement(event, historical=false) {
  const id = 'promotion/'+event.promotion+'/'+event.attempt;
  // An archived promotion cannot tell us which content was published then.
  if (historical) return {sql:'INSERT INTO ei_receipt VALUES(?,?,?,?) ON CONFLICT(event_id) DO NOTHING',
    params:[id,event.source,event.recordedAt,JSON.stringify(event)]};
  // Read only the published version pointer at observation time. Replaying
  // the same promotion after a content edit must preserve its original data.
  const slugs=Object.keys(TENANT_EXPERIENCES);
  return {sql:`INSERT INTO ei_receipt VALUES(?,?,?,json_set(?, '$.content', json((
      SELECT json_group_object(t.slug,c.version) FROM tenants t
      JOIN tenant_site_configs c ON c.tenant_id=t.id AND c.status='published'
      WHERE t.slug IN (${slugs.map(()=>'?').join(',')})
    )))) ON CONFLICT(event_id) DO UPDATE SET payload=excluded.payload
      WHERE json_remove(payload,'$.content')<>json_remove(excluded.payload,'$.content')`,
    params:[id,event.source,event.recordedAt,JSON.stringify(event),...slugs]};
}

// Use the exact main workflow archive. Read one bounded JSON entry in memory.
function extract(bytes,file) {
  const code = [
    'from zipfile import ZipFile','from io import BytesIO','import sys',
    'z=ZipFile(BytesIO(sys.stdin.buffer.read()))',
    'i,=[i for i in z.infolist() if i.filename==sys.argv[1]]',
    'assert i.file_size<=530000','sys.stdout.buffer.write(z.read(i))',
  ].join('\n');
  return JSON.parse(execFileSync('python3',['-I','-B','-c',code,file],{input:bytes,env:{PATH:process.env.PATH},stdio:['pipe','pipe','pipe']}));
}
async function github(path,binary=false) {
  const res=await fetch('https://api.github.com/repos/'+repo+'/'+path,{
    headers:{Authorization:'Bearer '+process.env.GH_TOKEN,'User-Agent':'DuganLabs-EI'},
    signal:AbortSignal.timeout(10000),
  });
  assert(res.ok);
  if (!binary) return res.json();
  const bytes=Buffer.from(await res.arrayBuffer());
  assert(bytes.length<=8*1024*1024);
  return bytes;
}
async function artifact(run,name,file) {
  const {artifacts}=await github('actions/runs/'+run+'/artifacts?name='+encodeURIComponent(name));
  if (!artifacts.length) return null;
  const [entry]=artifacts;
  assert(artifacts.length===1 && entry.name===name && !entry.expired && entry.size_in_bytes<=8*1024*1024);
  const bytes=await github('actions/artifacts/'+entry.id+'/zip',true);
  assert(entry.digest==='sha256:'+hash(bytes));
  return extract(bytes,file);
}

export async function observe(record,write,{historical=false,api=github,archive=artifact}={}) {
  assert(sha.test(record.source) && number.test(record.run));
  const source=record.source;
  const list=await api('actions/runs?event=push&branch=main&per_page=100&head_sha='+source);
  const runs=list.workflow_runs.filter(r=>r.head_sha===source && r.head_branch==='main' && r.event==='push' &&
    r.head_repository.full_name===repo && r.actor.id===23459839);
  const build=runs.find(r=>String(r.id)===String(record.run));
  assert(build && build.conclusion==='success' && build.run_attempt===1 &&
    ['.github/workflows/ci.yml','.github/workflows/greenput.yml'].includes(build.path));
  const ci=runs.find(r=>r.path==='.github/workflows/ci.yml' && r.conclusion==='success' && r.run_attempt===1);
  const time=build.head_commit.timestamp;
  const event=delivery(record,time);
  if (historical) event.recovered=true;
  const peers=runs.filter(r=>r.workflow_id===build.workflow_id);
  event.repeatBuilds=list.total_count<=100?peers.length-1:null;
  event.workflow=build.workflow_id;
  event.buildAt=build.created_at;
  try {
    const jobs=await api('actions/runs/'+build.id+'/jobs?per_page=100&filter=all');
    const names=jobs.jobs.map(job=>job.name);
    const warm=jobs.jobs.flatMap(job=>job.steps??[]).filter(step=>step.name==='Synthetic warm picker upgrade');
    event.warm=warm.length===1 && ['success','failure'].includes(warm[0].conclusion)?warm[0].conclusion:null;
    event.repeatJobs=jobs.total_count===names.length?names.length-new Set(names).size:null;
  } catch { event.repeatJobs=null; }
  if (ci?.id===build.id && event.items.some(i=>i.name==='gp-tenant-site' && i.status==='verified')) {
    try {
      const proof=await archive(ci.id,'tenant-product-review-'+source+'-1','receipt.json');
      event.items=delivery(record,time,proof).items;
    } catch { console.warn('::warning::EI synthetic coverage unknown'); }
  }
  // Persist the small receipt independently of the optional index archive.
  await write(eventStatement(event,historical));
  console.log('EI receipt retained',record.promotion,record.attempt,historical?'recovered':'current');
  if (ci && !historical) {
    try {
      const graph=await archive(ci.id,'repo-index-'+source,'ei.json');
      if (graph) await write(sourceStatement(graph,source));
      else console.warn('::warning::EI source index unavailable');
    } catch { console.warn('::warning::EI source not retained. Check archive or schema.'); }
  }
}

// Reconcile only recent, trusted promotion jobs that actually ran the EI
// step. Never rerun a deploy, infer success from a job, or execute an archive.
export async function recover(query,api=github,archive=artifact) {
  const {workflow_runs:runs}=await api('actions/workflows/promote.yml/runs?branch=main&status=completed&per_page=12');
  const candidates=runs.filter(r=>r.path==='.github/workflows/promote.yml' && r.head_branch==='main' &&
    r.head_repository?.full_name===repo && r.actor?.id===23459839 && r.triggering_actor?.id===23459839 &&
    ['workflow_dispatch','workflow_run'].includes(r.event) && ['success','failure'].includes(r.conclusion) &&
    number.test(r.id) && number.test(r.run_attempt) && sha.test(r.head_sha));
  if (!candidates.length) return;
  const ids=candidates.map(r=>'promotion/'+r.id+'/'+r.run_attempt);
  const present=await query({sql:'SELECT event_id FROM ei_receipt WHERE event_id IN ('+ids.map(()=>'?').join(',')+')',params:ids});
  const missing=candidates.filter((_,i)=>!present.some(row=>row.event_id===ids[i]));
  for (const run of missing.slice(0,3)) {
    const name=run.event==='workflow_dispatch'?'promote':'auto-promote';
    const {jobs}=await api('actions/runs/'+run.id+'/attempts/'+run.run_attempt+'/jobs');
    const eligible=jobs.some(job=>job.name===name && job.head_sha===run.head_sha &&
      job.steps?.some(step=>step.name==='Record approved portfolio evidence' &&
        ['success','failure'].includes(step.conclusion)));
    if (!eligible) continue;
    const record=await archive(run.id,'release-'+name+'-'+run.id+'-'+run.run_attempt,'release.json');
    if (!record) continue;
    assert(record.promotion===String(run.id) && record.attempt===String(run.run_attempt) &&
      record.mode==='production' && record.buildAttempt===1 && sha.test(record.source));
    await observe(record,query,{historical:true,api,archive});
    return;
  }
}

export async function queryD1(statement,request=fetch,wait=pause,env=process.env) {
  const config=readFileSync('services/tenant-site/wrangler.toml','utf8');
  const database=/binding = "DB"\s+database_name = "dl-leads"\s+database_id = "([a-f0-9-]+)"/.exec(config)?.[1];
  assert(uuid.test(database) && /^[a-f0-9]{32}$/.test(env.CLOUDFLARE_ACCOUNT_ID));
  const operation=statement.sql.startsWith('SELECT')?'lookup':statement.sql.includes('ei_receipt')?'receipt':'source';
  for (let attempt=1;attempt<=3;attempt++) {
    let status=0;
    try {
      const response=await request('https://api.cloudflare.com/client/v4/accounts/'+env.CLOUDFLARE_ACCOUNT_ID+'/d1/database/'+database+'/query',{
        method:'POST',headers:{Authorization:'Bearer '+env.CLOUDFLARE_API_TOKEN,'Content-Type':'application/json'},
        body:JSON.stringify(statement),signal:AbortSignal.timeout(8000),redirect:'error',
      });
      status=response.status;
      const result=(await response.json()).result?.[0];
      if(response.ok && result?.success===true) return result.results;
    } catch { /* A lost response may follow a commit. Retry the same immutable key. */ }
    console.warn('::warning::EI D1 '+operation+' attempt '+attempt+' HTTP '+status);
    if(status>=400 && status<500 && ![408,429].includes(status)) break;
    if(attempt<3) await wait(attempt*500);
  }
  throw Error('D1 observation failed');
}

if (import.meta.main) {
  let phase='identity';
  try {
    const env=process.env;
    assert(env.GITHUB_REPOSITORY===repo && env.GITHUB_REF==='refs/heads/main' && env.GITHUB_ACTOR_ID==='23459839');
    const record=JSON.parse(readFileSync(join(env.RUNNER_TEMP,'release.json'),'utf8'));
    assert(record.promotion===env.GITHUB_RUN_ID && record.attempt===env.GITHUB_RUN_ATTEMPT);
    phase='current promotion';
    await observe(record,queryD1);
    phase='prior promotion reconciliation';
    await recover(queryD1);
  } catch {
    console.warn('::warning::EI observation unavailable during '+phase+'.');
    process.exitCode=1;
  }
}
