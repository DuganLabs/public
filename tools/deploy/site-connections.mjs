import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { isDeepStrictEqual } from 'node:util';
import { account } from './schema-rehearsal.mjs';
import { production } from './production-schema.mjs';
import { sitePlan, confirmSiteRevision, verifySiteSchema } from './site-schema.mjs';

// Configuration-only rollout of the exact two modules already serving. Never
// accept a custom target, service, entrypoint, host or SQL from workflow inputs.
const pins = {
  'greenput-api': {
    binding:{name:'SITE_DIRECTORY',type:'service',service:'gp-tenant-site',environment:'production',entrypoint:'SiteDirectory'},
  },
  'gp-tenant-site': {
    binding:{name:'SITE_GRANTS',type:'service',service:'greenput-api',environment:'production',entrypoint:'PublicationGrants'},
  },
};

export async function siteConnection(env, fetcher=fetch) {
  const {TARGET:project, SITE_SCHEMA_RUN:id, GITHUB_SHA:head}=env;
  assert(Object.hasOwn(pins,project) && env.GITHUB_REPOSITORY==='DuganLabs/public'
    && env.GITHUB_REF==='refs/heads/main' && env.GITHUB_ACTOR_ID==='23459839'
    && env.GITHUB_EVENT_NAME==='workflow_dispatch' && env.GITHUB_RUN_ATTEMPT==='1'
    && env.CLOUDFLARE_ACCOUNT_ID===account && env.CLOUDFLARE_API_TOKEN && env.GH_TOKEN
    && !env.TREE && !env.SHARED && env.ENABLE_HIPOWER_RECEIPTS==='false','Unexpected connection dispatch');
  assert.match(id,/^[1-9]\d{0,18}$/);
  assert.match(head,/^[0-9a-f]{40}$/);
  const pin=pins[project];
  assert.match(env.ARCHIVE,/^[a-f0-9]{64}$/);
  assert.match(env.RUN_ID,/^[1-9]\d{0,18}$/);
  confirmSiteRevision(env.SOURCE,head);
  async function read(path, sql) {
    const gh=path.startsWith('/git/') || path.startsWith('/actions/');
    const base=gh?'https://api.github.com/repos/DuganLabs/public':'https://api.cloudflare.com/client/v4/accounts/'+account;
    const response=await fetcher(base+path,{redirect:'error',signal:AbortSignal.timeout(12000),
      headers:{Authorization:'Bearer '+(gh?env.GH_TOKEN:env.CLOUDFLARE_API_TOKEN),'Content-Type':'application/json'},
      ...(sql ? {method:'POST',body:JSON.stringify({sql})} : {method:'GET'})});
    assert(response.ok,'Could not verify site connection prerequisites');
    const body=await response.json();
    if(gh)return body;
    assert(body.success===true);
    if(!sql)return body.result;
    assert(body.result.length===1 && body.result[0].success && body.result[0].meta?.changed_db===false);
    return body.result[0].results;
  }
  const run=await read('/actions/runs/'+id);
  assert(run.id===Number(id) && run.path==='.github/workflows/production-schema.yml'
    && run.head_branch==='main' && run.actor.id===23459839
    && run.event==='workflow_dispatch' && run.run_attempt===1 && run.conclusion==='success'
    && run.display_title==='apply-sites-0028-062 · '+run.head_sha,'Missing production schema receipt');
  confirmSiteRevision(run.head_sha,head);
  if(run.head_sha!==head) {
    // A reviewed deployment fix cannot replay the completed DDL. Only the
    // recorded first application is eligible, with identical schema controls.
    assert(id==='53016622169' && run.head_sha==='485c670afe40a40a5ac379f44d6c82c18949a9ea');
    execFileSync('git',['diff','--exit-code','--quiet',run.head_sha,head,'--',
      '.github/workflows/production-schema.yml','tools/deploy/production-schema.mjs','tools/deploy/site-schema.mjs',
      'tools/deploy/schema-rehearsal.mjs','tools/deploy/pool-schema.mjs',
      'services/leads/migrations/0028_tenant_publication_approval.sql',
      'apps/greenput-platform/workspace/migrations/062-site-management.sql']);
  }
  for(const [i,store] of production.entries()){
    const path='/d1/database/'+store.id+'/query';
    await verifySiteSchema(i,sitePlan(i,head),sql=>read(path,sql),true);
  }
  for(const [worker,profile] of Object.entries(pins)){
    const path='/workers/scripts/'+worker;
    const active=(await read(path+'/deployments')).deployments[0];
    const version=active.versions[0].version_id;
    const details=await read(path+'/versions/'+version);
    const revision=details.annotations['workers/message'];
    confirmSiteRevision(revision,head);
    const label=active.annotations['workers/message'];
    // The release client also checks the rejected deployment, predecessor,
    // runtime and exact binding set before it may inherit any resource.
    const restored=project==='gp-tenant-site' && worker===project && label==='Rollback '+revision;
    assert((label===revision || restored) && active.versions.length===1 && active.versions[0].percentage===100);
    if (worker===project)assert(env.SOURCE===revision && env.PREVIOUS===version,'Select the exact serving module');
    const bindings=details.resources.bindings;
    assert(!bindings.some(b=>['TENANT_PUBLICATION_SITE','TENANT_LAUNCH_SITE','INTERNAL_QA_BRANDING'].includes(b.name)),
      'Existing launch or QA configuration requires separate review');
    const current=bindings.filter(b=>b.name===profile.binding.name);
    if(project==='gp-tenant-site' && worker==='greenput-api'){
      assert(isDeepStrictEqual(current,[profile.binding]),'Connect the directory first');
    } else assert(!current.length,'Unexpected serving binding or version');
  }
  assert.equal((await read('/git/ref/heads/main')).object.sha,head,'Main advanced before connection');
  return pin.binding;
}
