import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { evaluateExperienceHealth, EXPERIENCE_ERRORS_SQL, EXPERIENCE_WINDOW as span } from '../src/experience-operations.js';
import { coverageWarnings, reviewWindow, verdict } from '../../../tools/experience/review.mjs';

const from = Date.UTC(2026,0,1);
const now = from + span + 900000;
const to = from + span;
const iso = n => new Date(n).toISOString();
const service = 'gp-tenant-site';
const row = (status,value,sampleInterval=1) => ({
  groups: [{key:'$metadata.service',value:service},{key:'$metadata.statusCode',value:status}],value,sampleInterval,
});
function fixture(t, { fail = '', metrics = [], contact = [], inspect = () => {} } = {}) {
  const db = new DatabaseSync(':memory:');
  t.after(()=>db.close());
  db.exec(`CREATE TABLE error_logs(path TEXT,status_code INTEGER,message TEXT,metadata TEXT,created_at TEXT);
    CREATE INDEX idx_error_logs_created ON error_logs(created_at);`);
  const add = db.prepare('INSERT INTO error_logs VALUES (?,?,?,?,?)');
  const read = async options => {
    inspect(options);
    const { path,body } = options;
    if (fail && path.endsWith(fail)) throw Error('provider details are private');
    const ok = result => ({success:true,result});
    if (path.endsWith('/d1/database')) return ok([{name:'greenput',uuid:'0'.repeat(36)}]);
    if (path.endsWith('/query') && path.includes('/d1/')) {
      assert.equal(body.sql, EXPERIENCE_ERRORS_SQL);
      return ok([{results:db.prepare(body.sql).all(...body.params)}]);
    }
    assert.equal(body.view,'calculations');
    const aggregates = body.queryId.endsWith('-contact') ? contact : metrics;
    return ok({calculations:[{aggregates}]});
  };
  return {db,add,read};
}

test('indexed, half-open windows reduce errors to fixed categories with no visitor data', async t=>{
  const calls=[];
  const {db,add,read} = fixture(t,{inspect:o=>calls.push(o),metrics:[row(200,150),row(404,490),row(503,1),row(0,5)]});
  const range=[iso(from),iso(to)];
  assert.match(db.prepare('EXPLAIN QUERY PLAN '+EXPERIENCE_ERRORS_SQL).all(...range).map(x=>x.detail).join(' '),/USING INDEX idx_error_logs_created/);
  for (const at of [from-1,from,from+1000,to-1,to]) add.run('/api/auth/webauthn/login/verify',500,'User verification required, but user could not be verified',null,iso(at));
  add.run('/api/reports/private-value',500,'private-value','broken',iso(from));
  add.run('/api/auth/webauthn/login/verify',500,'User verification required, but user could not be verified','{"origin":"client"}',iso(from));
  add.run('/other',401,'private-value',null,iso(from));
  const result=await reviewWindow(read,'fixture',now);
  assert.equal(calls.length,4);
  assert.deepEqual(calls.find(x=>x.body?.sql)?.body.params,range);
  for (const c of calls.filter(x=>x.body?.view)) assert.deepEqual(c.body.timeframe,{from,to:to-1});
  assert.equal(result.learning.find(x=>x.opportunity==='passkey').events,3);
  assert.deepEqual(result.learning.map(x=>x.opportunity),['passkey','reports','client','sites']);
  assert.equal(result.learning.filter(x=>x.decision==='investigate').length,1);
  assert.deepEqual(verdict(result),{review:true,incomplete:false});
  assert.equal(result.customerImpact,'unmeasured');
  assert.equal(result.publication,'disabled');
  assert.doesNotMatch(JSON.stringify(result),/private-value|webauthn|api\/auth|message/);
  assert.deepEqual(await reviewWindow(read,'fixture',now+1),result);
});

test('sampled observations, quiet routes and absent sources remain distinct',async t=>{
  const {read}=fixture(t,{fail:'/d1/database',metrics:[row(503,29,4)]});
  const report=await reviewWindow(read,'fixture',now);
  assert.deepEqual(report.sampled,['sites']);
  assert.deepEqual(report.missing,['api']);
  assert.deepEqual(report.quiet,['leads','contact']);
  assert.equal(report.learning[0].decision,'watch');
  assert.deepEqual(verdict(report),{review:false,incomplete:true});
  assert.doesNotMatch(JSON.stringify(report),/provider details/);
});

test('distinguish known missing contact page from general 404s and verify lag',async t=>{
  const {read}=fixture(t,{metrics:[row(404,700)],contact:[row(404,3)]});
  const report=await reviewWindow(read,'fixture',now-1);
  assert.equal(report.to,from);
  assert.deepEqual(report.learning.map(x=>x.opportunity),['public-contact']);
  assert.deepEqual(verdict(report),{review:true,incomplete:false});
});

test('intake routes match exactly and independent evidence survives malformed Worker groups',async t=>{
  const malformed = [{...row(503,333),groups:row(503,333).groups.slice(0,1)}];
  const {read,add}=fixture(t,{metrics:malformed});
  for(const root of ['/api/leads','/api/intake','/api/public/intake']){
    for(const path of [root,root+'/sessions/fixture']) add.run(path,500,'internal',null,iso(from));
  }
  add.run('/api/leads-old',500,'other',null,iso(from));
  const report=await reviewWindow(read,'fixture',now);
  assert.deepEqual(report.missing,['sites','leads']);
  assert.equal(report.learning.find(x=>x.opportunity==='intake').events,6);
  assert.equal(report.learning.find(x=>x.opportunity==='other').events,1);
  assert.deepEqual(verdict(report),{review:true,incomplete:true});
  const serviceOnly=malformed[0].groups[0];
  malformed[0].groups.push(serviceOnly);
  assert.deepEqual((await reviewWindow(read,'fixture',now)).missing,['sites','leads']);
});

test('a sampled success cannot hide exact failures and duplicate status rows never inflate a warning',async t=>{
  const metrics=[row(200,100,2),row(503,3)];
  const {read}=fixture(t,{metrics});
  const report=await reviewWindow(read,'fixture',now);
  assert.deepEqual(report.sampled,['sites']);
  assert.equal(report.learning[0].decision,'investigate');
  assert.equal(report.learning[0].estimated,false);
  metrics.push(row(503,3));
  const invalid=await reviewWindow(read,'fixture',now);
  assert.deepEqual(invalid.missing,['sites','leads']);
  assert.equal(invalid.learning.length,0);
});

test('refuse oversized scans, truncated or malformed aggregates and extra attributes',async t=>{
  const {db,read}=fixture(t,{metrics:Array(100).fill(row(200,0)),contact:[row(400,-1)]});
  db.prepare(`WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i<5001)
    INSERT INTO error_logs(created_at) SELECT ? FROM n`).run(iso(from));
  const result=await reviewWindow(read,'fixture',now);
  assert.equal(result.missing.length,4);
  const w={from,to,api:null,sites:null,leads:null,contact:null};
  for(const invalid of [{...w,raw:'x'}, {...w,api:{path:'x'}},{...w,to:to+1},
    {...w,sites:{requests:1,errors:3,missing:0,sampled:false}}]) assert.throws(()=>evaluateExperienceHealth(invalid));
});

test('coverage failures identify the source without echoing values or duplicating errors',()=>{
  assert.deepEqual(coverageWarnings(['api','sites','contact','unknown'],new Set(['Worker'])),
    ['Database aggregate unavailable.','Worker aggregate read denied.']);
  assert.deepEqual(coverageWarnings(['leads'],new Set()),['Worker aggregate unavailable.']);
  assert.deepEqual(coverageWarnings([],new Set(['Database'])),[]);
});

test('production collection is schedule or main-only dispatch, with no public artifact',()=>{
  const y=readFileSync(new URL('../../../.github/workflows/experience-operations.yml',import.meta.url),'utf8');
  assert.match(y,/github.ref == 'refs\/heads\/main'/);
  assert.match(y,/schedule:/);
  assert.match(y,/secrets\.CLOUDFLARE_API_TOKEN_READONLY\b/);
  assert.doesNotMatch(y,/secrets\.CLOUDFLARE_API_TOKEN\b/);
  assert.doesNotMatch(y,/pull_request|upload-artifact|--private|contents: write/);
});
