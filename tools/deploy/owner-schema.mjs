import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { targets, ledgerQuery } from './schema-rehearsal.mjs';
import { sitePlan, verifySiteSchema } from './site-schema.mjs';

// Only these reviewed blobs may extend the already connected Sites pair.
// Rehearsal uses the existing isolated stores. No runtime or grant writes.
const migrations = [
  [['0029_site_operations.sql','1ee0e08c9d8a945e10a6b02be8cb844dee2ff4ee95844041343b239cd85adcc6']],
  [['066-vertical-services.sql','5bc3bce89b7b74f07643efcf4d0801ec2cc9da4b5c56c0126bdbb2e389545636'],
   ['067-vertical-contributions.sql','e610b591d0fe73dc1b1fc2dcc713580106032b8dc19566223a7ee3d3932750a6']],
];
const clean = sql => sql.replaceAll(' IF NOT EXISTS','').replace(/\s+/g,' ').trim();
const inspected = [
  "SELECT name,sql FROM sqlite_schema WHERE lower(name) IN ('tenant_site_receipts','site_receipt')",
  "SELECT name,sql FROM sqlite_schema WHERE lower(name) IN ('vertical_service_subscriptions','idx_vertical_service_current','vertical_service_proposals','vertical_service_releases')",
];
const columns = "SELECT name,type,[notnull] AS required,dflt_value FROM pragma_table_info('tenants') WHERE name IN ('site_private','site_managed','site_review') UNION ALL SELECT name,type,[notnull],dflt_value FROM pragma_table_info('tenant_site_preparations') WHERE name='site_purpose' ORDER BY name";
const signature = rows => rows.map(r=>clean(r.sql)).sort();

function reviewed(index, source) {
  const plan = sitePlan(index, source);
  const t = targets[index];
  const blobs = migrations[index].map(([name,digest]) => {
    const sql = execFileSync('git',['show',source+':'+t.dir+'/'+name],{encoding:'utf8'});
    assert.equal(createHash('sha256').update(sql).digest('hex'),digest,'Owner migration changed');
    return {name,digest,sql};
  });
  const db = new DatabaseSync(':memory:');
  try {
    if (!index) db.exec('CREATE TABLE tenants(id INTEGER PRIMARY KEY, site_generation INTEGER); CREATE TABLE tenant_site_preparations(slug TEXT);');
    for (const {sql} of blobs) db.exec(sql);
    return {plan,blobs,objects:signature(db.prepare(inspected[index]).all()),
      fields:index ? [] : db.prepare(columns).all().map(row=>({...row}))};
  } finally { db.close(); }
}

export async function applyOwnerSchema({source, stores, request, receipt, rehearsal}) {
  const checks=[];
  for (const [i,store] of stores.entries()) {
    const meta=await request(store,'GET','');
    assert(meta.uuid===store.id && meta.name===store.name);
    const {plan,blobs,objects,fields}=reviewed(i,source);
    const query=async sql=>{
      const batch=await request(store,'POST','/query',{sql});
      assert(batch.length && batch.every(r=>r.success===true),'Owner schema batch failed');
      return batch.flatMap(r=>r.results??[]);
    };
    const bookmark=async()=>{
      const {bookmark}=await request(store,'GET','/time_travel/bookmark');
      assert.match(bookmark,/^[a-zA-Z0-9-]+$/);
      return bookmark;
    };
    const ledger=async()=> (await query(ledgerQuery(targets[i]))).map(row=>row.name);
    const expected=plan.names.concat(blobs.map(row=>row.name));
    const check=async complete=>{
      const names=await ledger();
      if (!complete) await verifySiteSchema(i,plan,query,true);
      assert.deepEqual(names,complete ? expected : plan.names,'Unexpected owner migration ledger');
      assert.deepEqual(signature(await query(inspected[i])),complete ? objects : [],'Owner schema drift');
      if (!i) assert.deepEqual((await query(columns)).map(row=>({...row})),complete ? fields : [],'Site column drift');
      if (complete) {
        const [{n}]=await query(i ?
          'SELECT (SELECT COUNT(*) FROM vertical_service_subscriptions)+(SELECT COUNT(*) FROM vertical_service_proposals)+(SELECT COUNT(*) FROM vertical_service_releases) AS n' :
          'SELECT (SELECT COUNT(*) FROM tenant_site_receipts)+(SELECT COUNT(*) FROM tenants WHERE site_review IS NOT NULL OR site_managed<>0 OR site_private<>0)+(SELECT COUNT(*) FROM tenant_site_preparations WHERE site_purpose IS NOT NULL) AS n');
        assert.equal(n,0,'Expected empty owner additions');
      }
      return names;
    };
    const complete=!!rehearsal && (await ledger()).includes(blobs.at(-1).name);
    const record={id:store.id,beforeLedger:await check(complete),beforeBookmark:await bookmark(),
      inputs:blobs.map(({name,digest})=>({name,digest}))};
    receipt.databases[store.name]=record;
    checks.push({i,record,complete,check,query,blobs,bookmark});
  }
  assert(checks.length===2 && checks[0].complete===checks[1].complete,'Partial rehearsal requires independent review');
  for (const {i,record,complete,check,query,blobs,bookmark} of checks) {
    if (!complete) {
      await check(false);
      await query(blobs.map(({sql,name})=>sql+"\nINSERT INTO "+targets[i].ledger+"(name) VALUES ('"+name+"');").join('\n'));
    }
    record.finalLedger=await check(true);
    record.finalBookmark=await bookmark();
    if (!complete) assert.notEqual(record.beforeBookmark,record.finalBookmark);
  }
}
