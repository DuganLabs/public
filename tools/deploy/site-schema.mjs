import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { targets, ledgerQuery } from './schema-rehearsal.mjs';

// Frozen reviewed input. No directory glob is ever used for the write set.
export const siteSource = 'd763089b3829149ac5c17b047f4bcd2b088c4296';
const migrations = ['0028_tenant_publication_approval.sql', '062-site-management.sql'];
const git = (...args) => execFileSync('git', args, {encoding:'utf8'});
const clean = s => s.replace(/--[^\n]*/g,'').replace(/\s+/g,' ').trim().replace(/;$/,'').replaceAll(' IF NOT EXISTS','');
const sha = s => createHash('sha256').update(s).digest('hex');
const objects = ['site_management_grants','site_management_current','site_management_subject','site_hostname_plans'];

export function confirmSiteRevision(revision, head) {
  for(const sha of [revision,head])assert.match(sha,/^[0-9a-f]{40}$/);
  git('merge-base','--is-ancestor',siteSource,revision);
  git('merge-base','--is-ancestor',revision,head);
}

export function sitePlan(index, source) {
  assert.match(source,/^[0-9a-f]{40}$/);
  const t = targets[index], name = migrations[index];
  const names = git('ls-tree','--name-only',siteSource+':'+t.dir).split(/\r?\n/).filter(n=>n.endsWith('.sql'));
  assert.equal(names.length,index ? 57 : 28);
  assert.equal(names.at(-1),name);
  const path = ':'+t.dir+'/'+name;
  const sql = git('show',siteSource+path);
  assert.equal(sha(git('show',source+path)),sha(sql),'Reviewed site SQL changed');
  return {name,names,sql,digest:sha(sql)};
}

export async function verifySiteSchema(index, plan, query, applied) {
  const names = (await query(ledgerQuery(targets[index]))).map(r=>r.name);
  assert.deepEqual(names,applied ? plan.names : plan.names.slice(0,-1),'Unexpected site migration ledger');
  if (!index) {
    const triggers = git('show',siteSource+':services/leads/migrations/0024_tenant_publication.sql')
      .match(/CREATE TRIGGER [\s\S]*?\nEND;/g);
    const rows = await query("SELECT name,sql FROM sqlite_schema WHERE type='trigger' AND name IN ('site_save','site_promote','site_immutable')");
    assert.equal(rows.length,3);
    assert.deepEqual(rows.map(r=>clean(r.sql)).sort(),triggers.map(clean).sort(),'Publication trigger mismatch');
    const info = await query("SELECT name,type,[notnull] AS required,dflt_value FROM pragma_table_info('tenants') WHERE name='approved_draft_generation'");
    assert.equal(info.length,applied ? 1 : 0,'Approval column mismatch');
    if (applied) {
      assert(info[0].type==='INTEGER' && info[0].required===0 && info[0].dflt_value===null);
      assert.equal((await query("SELECT COUNT(*) AS n FROM tenants WHERE approved_draft_generation IS NOT NULL"))[0].n,0);
    }
  } else {
    const rows = await query("SELECT name,sql FROM sqlite_schema WHERE lower(name) IN ('"+objects.join("','")+"')");
    assert.equal(rows.length,applied ? objects.length : 0,'Management schema mismatch');
    if (applied) {
      assert.deepEqual(rows.map(r=>clean(r.sql)).sort(),plan.sql.split(';').map(clean).filter(Boolean).sort());
      const [{n}] = await query('SELECT (SELECT COUNT(*) FROM site_management_grants)+(SELECT COUNT(*) FROM site_hostname_plans) AS n');
      assert.equal(n,0,'Site activation requires empty management tables');
    }
  }
  return names;
}

// Both stores must be at the reviewed baseline before either write. Rehearsal
// can revalidate a completed pair on a later main without replaying DDL.
export async function applySites({source, stores, request, receipt, rehearsal}) {
  const checks=[];
  for (const [i, store] of stores.entries()) {
    const meta=await request(store,'GET','');
    assert(meta.uuid===store.id && meta.name===store.name);
    const plan=sitePlan(i,source);
    const query=async sql=>{
      const batch=await request(store,'POST','/query',{sql});
      assert(batch.length && batch.every(r=>r.success===true),'Site SQL failed');
      return batch.flatMap(r=>r.results??[]);
    };
    const bookmark=async()=>{
      const {bookmark}=await request(store,'GET','/time_travel/bookmark');
      assert.match(bookmark,/^[a-zA-Z0-9-]+$/);
      return bookmark;
    };
    const check=applied=>verifySiteSchema(i,plan,query,applied);
    const complete=rehearsal && (await query(ledgerQuery(targets[i]))).some(r=>r.name===plan.name);
    const record={id:store.id, beforeLedger:await check(complete), beforeBookmark:await bookmark(), digest:plan.digest};
    receipt.databases[store.name]=record;
    checks.push({i,record,complete,check,query,plan,bookmark});
  }
  assert(checks.length===2 && checks[0].complete===checks[1].complete,'Partial rehearsal requires independent review');
  for(const {i,record,complete,check,query,plan,bookmark} of checks) {
    if(!complete) {
      await check(false);
      await query(plan.sql+"\nINSERT INTO "+targets[i].ledger+"(name) VALUES ('"+plan.name+"');");
      record.applied=plan.name;
    }
    record.finalLedger=await check(true);
    record.finalBookmark=await bookmark();
    if(!complete) assert.notEqual(record.beforeBookmark,record.finalBookmark);
  }
}
