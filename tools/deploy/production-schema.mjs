import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { account, targets, plan, ledgerQuery, schemaQuery } from './schema-rehearsal.mjs';
import { applyPool, confirmPool, greenputProduction, metadataRows, poolMetadata } from './pool-schema.mjs';

import { applySites, confirmSiteRevision } from './site-schema.mjs';
import { applyOwnerSchema } from './owner-schema.mjs';
const ownerRehearse = 'rehearse-owner-0029-066-067';
const ownerApply = 'apply-owner-0029-066-067';
const siteRehearse = 'rehearse-sites-0028-062';
const siteApply = 'apply-sites-0028-062';
const poolRehearse = 'rehearse-greenput-060-061';
const poolRecheck = 'recheck-greenput-060-061';
const originalRehearsal = '886eb810d8e1662f98fd2c306af93aee5a31c0d2';
const poolApply = 'apply-greenput-060-061';
const approvalPath = 'tools/deploy/reviewed-schema-approval-20261228.json';
const approvalManifestSha256 = '9c9cb5e00cbd60edc70530ad2dfed51b25834b5475a3697c219e5c71d18cbbd0';
export const production = Object.freeze([
  Object.freeze({ id: '18f13f55-ba7d-4323-ac39-0b67e5703d79', name: 'dl-leads', contract: targets[0] }),
  greenputProduction,
]);
const hash = value => createHash('sha256').update(value).digest('hex');
const git = (...args) => execFileSync('git', args, { encoding: 'utf8' });

export function approve(env, gitRead = git) {
  assert.equal(env.GITHUB_ACTIONS, 'true');
  assert(['workflow_dispatch','push'].includes(env.GITHUB_EVENT_NAME));
  assert.equal(env.GITHUB_REPOSITORY, 'DuganLabs/public');
  assert.equal(env.GITHUB_REF, 'refs/heads/main');
  assert.equal(env.GITHUB_ACTOR_ID, '23459839');
  const mode = env.PRODUCTION_SCHEMA_APPROVAL;
  if (mode === siteApply || mode === ownerApply) {
    const versions = (env.SITE_VERSIONS ?? '').split(',');
    assert.equal(versions.length,3);
    for(const version of versions)assert.match(version,/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/);
    assert.equal(new Set(versions).size,3);
  } else assert(!env.SITE_VERSIONS);
  if ([poolRehearse, poolRecheck, poolApply, siteRehearse, siteApply, ownerRehearse, ownerApply].includes(mode)) {
    assert.equal(env.GITHUB_EVENT_NAME, 'workflow_dispatch');
    assert.equal(env.GITHUB_RUN_ATTEMPT, '1');
    if (mode !== poolRehearse && mode !== siteRehearse && mode !== ownerRehearse) {
      assert.match(env.REHEARSAL_RUN ?? '', /^[1-9]\d{0,18}$/);
      assert.match(env.REHEARSAL_DIGEST ?? '', /^sha256:[a-f0-9]{64}$/);
    } else {
      assert(!env.REHEARSAL_RUN && !env.REHEARSAL_DIGEST);
    }
  } else assert.equal(mode, 'apply-reviewed-15-schema-only');
  assert.equal(env.CLOUDFLARE_ACCOUNT_ID, account);
  assert.equal(env.RELEASE_SOURCE, env.GITHUB_SHA);
  assert.match(env.RELEASE_SOURCE, /^[a-f0-9]{40}$/);
  assert.equal(env.RELEASE_SOURCE, gitRead('rev-parse', 'HEAD').trim());
  if (env.GITHUB_EVENT_NAME === 'push') {
    assert.equal(env.GITHUB_RUN_ATTEMPT, '1');
    assert.match(env.APPROVAL_BEFORE, /^[a-f0-9]{40}$/);
    assert.notEqual(env.APPROVAL_BEFORE, '0'.repeat(40));
    gitRead('merge-base', '--is-ancestor', env.APPROVAL_BEFORE, env.RELEASE_SOURCE);
    assert.equal(gitRead('diff','--diff-filter=A','--name-only',env.APPROVAL_BEFORE,env.RELEASE_SOURCE,'--',approvalPath).trim(),approvalPath,'Approval manifest must be newly added on this main push');
    const manifest = JSON.parse(gitRead('show',env.RELEASE_SOURCE+':'+approvalPath));
    assert.equal(hash(JSON.stringify(manifest)),approvalManifestSha256,'Exact approved manifest differs');
  }
  return env.RELEASE_SOURCE;
}

export async function applyReviewed({ source, request, receipt }) {
  const plans = production.map(t => ({ t, p: plan(t.contract, source) }));
  const query = async (t, sql) => {
    const result = await request(t, 'POST', '/query', { sql });
    assert(Array.isArray(result) && result.length && result.every(r => r.success === true), 'SQL batch unsuccessful');
    return result.flatMap(r => r.results ?? []);
  };
  const ledger = async t => (await query(t, ledgerQuery(t.contract))).map(r => r.name);
  const schema = async t => (await query(t, schemaQuery)).map(({name,type,sql}) => ({name,type,ddlSha256:hash(sql ?? '')}));
  const bookmark = async t => {
    const r = await request(t, 'GET', '/time_travel/bookmark');
    assert.match(r.bookmark, /^[a-zA-Z0-9-]+$/);
    return r.bookmark;
  };
  // Before writing either database, validate both actual ledgers, IDs, and rollback bookmarks.
  for (const { t, p } of plans) {
    const meta = await request(t, 'GET', '');
    assert.equal(meta.uuid, t.id);
    assert.equal(meta.name, t.name);
    assert.deepEqual(await ledger(t), p.names, 'Unexpected production baseline; stop without applying');
    receipt.databases[t.name] = { id:t.id, beforeLedger:p.names, beforeSchema:await schema(t), beforeBookmark:await bookmark(t), applied:[] };
  }
  for (const { t, p } of plans) {
    const entry = receipt.databases[t.name];
    const expected = [...p.names];
    for (const c of p.candidates) {
      // No retries, seeds, deletes, or baseline reconstruction. Only explicitly rehearsed SQL.
      assert.deepEqual(await ledger(t), expected, 'Ledger advanced unexpectedly');
      await query(t, c.sql);
      expected.push(c.name);
      assert.deepEqual(await ledger(t), expected, 'Candidate ledger not recorded');
      entry.applied.push({ name:c.name, sha256:c.digest });
    }
    entry.finalSchema = await schema(t);
    entry.finalLedger = await ledger(t);
    entry.finalBookmark = await bookmark(t);
  }
}
export function verifyRehearsal({ run, artifacts, source, id, digest, pool, sites, owner }) {
  assert.equal(run.conclusion, 'success');
  assert.equal(run.head_sha, source);
  assert.equal(run.head_branch, 'main');
  assert.equal(run.actor.id, 23459839);
  if (pool || sites || owner) {
    assert.equal(String(run.id), id);
    assert.equal(run.repository.full_name, 'DuganLabs/public');
    assert.equal(run.path, '.github/workflows/production-schema.yml');
    assert.equal(run.event, 'workflow_dispatch');
    assert.equal(run.run_attempt, 1);
    assert((owner ? [ownerRehearse] : sites ? [siteRehearse] : [poolRehearse, poolRecheck]).some(mode => run.display_title === mode + ' · ' + source));
  }
  const name = (owner ? 'owner-rehearsal-' : sites ? 'sites-rehearsal-' : pool ? 'pool-rehearsal-' : 'schema-rehearsal-') + source;
  assert(artifacts.some(a => a.name === name && a.digest === digest && a.expired === false), 'Exact successful rehearsal receipt missing');
}

function readArchive(id, digest) {
  const { GH_TOKEN, PATH, HOME } = process.env;
  return JSON.parse(execFileSync('python3', ['-I','-B','tools/deploy/release_archive.py','--pool-receipt',String(id),digest],
    { env:{ GH_TOKEN, PATH, HOME }, encoding:'utf8', timeout:100000, maxBuffer:65536, stdio:['ignore','pipe','ignore'] }));
}

// Revalidate the original rehearsal against today's SQL and synthetic metadata.
// No new DDL, migration ledger write or invented recovery bookmark.
export async function recheckPool({ source, run, artifacts, receipt, query, readReceipt = readArchive }) {
  assert.equal(run.display_title, poolRehearse + ' · ' + originalRehearsal);
  verifyRehearsal({run, artifacts, source:originalRehearsal, id:receipt.rehearsalRun, digest:receipt.rehearsalDigest, pool:true});
  assert.equal(artifacts.length, 1);
  const [archive] = artifacts;
  assert(archive.workflow_run?.id === run.id && archive.workflow_run.head_sha === originalRehearsal &&
    archive.size_in_bytes > 0 && archive.size_in_bytes <= 65536 && Date.parse(archive.expires_at) > Date.now());
  git('merge-base','--is-ancestor',originalRehearsal,source);
  const prior = await readReceipt(archive.id, archive.digest);
  assert.equal(prior.source, originalRehearsal);
  await confirmPool({source, receipt:prior, query, target:targets[1]});
  receipt.revalidated = { source:originalRehearsal, database:targets[1].id, ledgerEntries:prior.databases[targets[1].name].finalLedger.length };
}

// Read-only release evidence. Never fall back to an older successful run if
// a more recent attempt failed, was cancelled or only rehearsed.
export async function productionPoolProof({ source, gh, ancestor, readReceipt = readArchive, query }) {
  const repo = 'DuganLabs/public';
  const { workflow_runs: [run] } = await gh('actions/workflows/production-schema.yml/runs?branch=main&event=workflow_dispatch&per_page=1');
  const reviewed = run?.head_sha;
  assert(run?.repository?.full_name === repo && run.head_repository?.full_name === repo
    && run.path === '.github/workflows/production-schema.yml' && run.event === 'workflow_dispatch'
    && run.status === 'completed' && run.conclusion === 'success' && run.run_attempt === 1
    && run.actor?.id === 23459839 && run.triggering_actor?.id === 23459839
    && Number.isSafeInteger(run.id) && run.id > 0 && run.head_branch === 'main'
    && /^[0-9a-f]{40}$/.test(reviewed) && run.display_title === poolApply + ' · ' + reviewed);
  assert(await ancestor(originalRehearsal, reviewed) && await ancestor(reviewed, source));
  git('diff','--quiet',reviewed,source,'--','.github/workflows/production-schema.yml',
    'tools/deploy/production-schema.mjs','tools/deploy/pool-schema.mjs','tools/deploy/schema-rehearsal.mjs',targets[1].dir);
  const { total_count, artifacts } = await gh('actions/runs/' + run.id + '/artifacts');
  assert(total_count === 1 && artifacts.length === 1);
  const [archive] = artifacts;
  assert(archive.name === 'production-schema-' + reviewed && archive.expired === false
    && Date.parse(archive.expires_at) > Date.now() && archive.size_in_bytes > 0 && archive.size_in_bytes <= 65536
    && Number.isSafeInteger(archive.id) && archive.id > 0 && /^sha256:[a-f0-9]{64}$/.test(archive.digest)
    && archive.workflow_run?.id === run.id && archive.workflow_run?.head_branch === 'main'
    && archive.workflow_run?.head_sha === reviewed);
  const proof = await readReceipt(archive.id, archive.digest);
  assert.equal(proof.source, reviewed);
  assert.match(proof.rehearsalRun, /^[1-9]\d{0,18}$/);
  assert.match(proof.rehearsalDigest, /^sha256:[a-f0-9]{64}$/);
  const path = 'actions/runs/' + proof.rehearsalRun;
  verifyRehearsal({ run: await gh(path), artifacts: (await gh(path + '/artifacts')).artifacts,
    source: reviewed, id: proof.rehearsalRun, digest: proof.rehearsalDigest, pool: true });
  await confirmPool({ source, receipt: proof, query });
  return { source: reviewed, run: run.id, artifact: archive.id, digest: archive.digest };
}

async function main() {
  const source = approve(process.env);
  const recheck = process.env.PRODUCTION_SCHEMA_APPROVAL === poolRecheck;
  const owner = [ownerRehearse, ownerApply].includes(process.env.PRODUCTION_SCHEMA_APPROVAL);
  const sites = owner || [siteRehearse, siteApply].includes(process.env.PRODUCTION_SCHEMA_APPROVAL);
  const rehearsal = process.env.PRODUCTION_SCHEMA_APPROVAL === ownerRehearse || process.env.PRODUCTION_SCHEMA_APPROVAL === siteRehearse || recheck || process.env.PRODUCTION_SCHEMA_APPROVAL === poolRehearse;
  const pool = (rehearsal && !sites) || process.env.PRODUCTION_SCHEMA_APPROVAL === poolApply;
  const target = rehearsal ? targets[1] : production[1];
  const rehearsalSource = pool || sites ? source : '6d965b3f190a0843eadc3510f8bf7f8cc8f1bc78';
  const rehearsalRun = pool || sites ? process.env.REHEARSAL_RUN : '52402247996';
  const rehearsalDigest = pool || sites ? process.env.REHEARSAL_DIGEST : 'sha256:cc02986f717724e1c7859d8ee39591ec145663b2d8469d60ea70377f858ae147';
  const { GH_TOKEN, CLOUDFLARE_API_TOKEN: token } = process.env;
  assert(GH_TOKEN && token, 'Required existing CI tokens unavailable');
  const gh = async path => {
    const response = await fetch('https://api.github.com/repos/DuganLabs/public/actions/runs/' + rehearsalRun + path, {headers:{Authorization:'Bearer '+GH_TOKEN,Accept:'application/vnd.github+json'},redirect:'error'});
    assert(response.ok, 'Rehearsal receipt metadata unavailable');
    return response.json();
  };
  if (!rehearsal) {
    const run = await gh('');
    const { artifacts } = await gh('/artifacts');
    verifyRehearsal({ run, artifacts, source: rehearsalSource, id: rehearsalRun, digest: rehearsalDigest, pool, sites, owner });
  }
  // The separate one-shot concurrency group avoids pending-run replacement. It
  // must nevertheless never overlap an existing code promotion. All active
  // Promote workflow runs (including queued, waiting and pending) hold writes.
  const promotionRuns = await fetch('https://api.github.com/repos/DuganLabs/public/actions/workflows/promote.yml/runs?per_page=100',{headers:{Authorization:'Bearer '+GH_TOKEN,Accept:'application/vnd.github+json'},redirect:'error'});
  assert(promotionRuns.ok,'Cannot establish promotion concurrency state');
  const promotions = (await promotionRuns.json()).workflow_runs;
  assert(Array.isArray(promotions) && promotions.every(r=>r.status==='completed'),'Another promotion run is active; hold schema without writes');
  // Do not migrate against an unexpected serving revision or a superseded approval.
  const readMetadata = async path => {
    const response = await fetch('https://api.cloudflare.com/client/v4/accounts/'+account+path,{headers:{Authorization:'Bearer '+token},redirect:'error'});
    const json = await response.json();
    assert(response.ok && json.success===true, 'Serving metadata unavailable');
    return json.result;
  };
  // These are public Cloudflare deployment-version identifiers, not credentials.
  if (rehearsal) {
    for (const name of ['gp-role-proof-tenant', 'gp-role-proof-runner']) {
      const urls = await readMetadata('/workers/scripts/'+name+'/subdomain');
      assert(urls.enabled === false && urls.previews_enabled === false, 'Synthetic Worker ingress changed');
    }
  } else {
    const versions = process.env.SITE_VERSIONS?.split(',');
    const servingWorkers = sites ? [
      { name: 'gp-tenant-site', version: versions[0] },
      { name: 'greenput-api', version: versions[1] },
    ] : [
      { name: 'gp-tenant-site', version: pool ? 'df5090dd-29e3-4b62-ac23-d6c62f756d50' : '758c4c7a-a681-4840-91b7-d1da6bd887f7' },
      { name: 'greenput-api', version: pool ? 'd1d0149a-8873-4ec8-9de7-44a56726e86c' : '3d85cde7-39c7-41aa-a750-6ee6c0229d11' },
    ];
    for (const { name, version: expected } of servingWorkers) {
      const deployed = (await readMetadata('/workers/scripts/'+name+'/deployments')).deployments[0];
      if (sites) confirmSiteRevision(deployed.annotations?.['workers/message'],source);
      const current = deployed.versions;
      assert(current.length===1 && current[0].version_id===expected && current[0].percentage===100,'Serving Worker changed: '+name);
    }
    const pages = await readMetadata('/pages/projects/greenput-app');
    if (sites) confirmSiteRevision(pages.canonical_deployment.deployment_trigger.metadata.commit_hash,source);
    assert.equal(pages.canonical_deployment.id, sites ? versions[2] : pool ? '01f7d27b-cb4b-4d28-bd7c-d46424b8c173' : '0dcfb507-ee3c-4582-b0d6-5942cd161b1a','Serving app changed');
  }
  const currentMain = await fetch('https://api.github.com/repos/DuganLabs/public/git/ref/heads/main',{headers:{Authorization:'Bearer '+GH_TOKEN,Accept:'application/vnd.github+json'},redirect:'error'});
  assert(currentMain.ok && (await currentMain.json()).object.sha===source,'Main advanced before schema apply');
  const request = async (t, method, suffix, body) => {
    assert(sites ? (rehearsal ? targets : production).includes(t) : pool ? t === target : production.includes(t));
    if (recheck) assert(t === targets[1] && suffix === '/query' && poolMetadata.includes(body?.sql));
    assert(['', '/query', '/time_travel/bookmark'].includes(suffix));
    assert.equal(method, suffix === '/query' ? 'POST' : 'GET');
    const response = await fetch('https://api.cloudflare.com/client/v4/accounts/'+account+'/d1/database/'+t.id+suffix, {method,redirect:'error',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});
    const json = await response.json();
    assert(response.ok && json.success === true, 'D1 request failed ('+t.name+suffix+')');
    return json.result;
  };
  const receipt = { source, rehearsalRun, rehearsalDigest, scope:process.env.PRODUCTION_SCHEMA_APPROVAL, databases:{}, complete:false };
  try {
    if (sites) await (owner ? applyOwnerSchema : applySites)({source,stores:rehearsal ? targets : production,request,receipt,rehearsal});
    else if (recheck) {
      await recheckPool({ source, run:await gh(''), artifacts:(await gh('/artifacts')).artifacts, receipt,
        query:async sql=>metadataRows(await request(target,'POST','/query',{sql})) });
    } else if (pool) await applyPool({source,target,request,receipt});
    else await applyReviewed({source,request,receipt});
    receipt.complete = true;
  } finally {
    writeFileSync('production-schema-receipt.json',JSON.stringify(receipt,null,2)+'\n');
  }
}
if (import.meta.main) await main();
