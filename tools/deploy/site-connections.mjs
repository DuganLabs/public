import assert from 'node:assert/strict';
import { isDeepStrictEqual } from 'node:util';
import { account } from './schema-rehearsal.mjs';
import { production } from './production-schema.mjs';
import { sitePlan, siteSource, verifySiteSchema } from './site-schema.mjs';

// Configuration-only rollout of the exact two modules already serving. Never
// accept a custom target, service, entrypoint, host or SQL from workflow inputs.
const pins = {
  'greenput-api': {
    previous:'9f677b4c-4bc9-49f1-a041-be3d89f013e0', run:'53010949758',
    archive:'ee5b6b99a95980fb28bc9237216ce1daae7c5458ef93a375135ce36ec8648bbe',
    binding:{name:'SITE_DIRECTORY',type:'service',service:'gp-tenant-site',environment:'production',entrypoint:'SiteDirectory'},
  },
  'gp-tenant-site': {
    previous:'0fb0b572-87e2-42d0-b2d2-3f09da889073', run:'53010949892',
    archive:'ae8eff5bf8b6c3f2d4552ac47a137b2868627c0405d7ea0a71a105def8191256',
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
  assert(env.SOURCE===siteSource && env.RUN_ID===pin.run && env.ARCHIVE===pin.archive
    && env.PREVIOUS===pin.previous,'Expected reviewed module and serving pin');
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
    && run.head_sha===head && run.head_branch==='main' && run.actor.id===23459839
    && run.event==='workflow_dispatch' && run.run_attempt===1 && run.conclusion==='success'
    && run.display_title==='apply-sites-0028-062 · '+head,'Missing current production schema receipt');
  for(const [i,store] of production.entries()){
    const path='/d1/database/'+store.id+'/query';
    await verifySiteSchema(i,sitePlan(i,head),sql=>read(path,sql),true);
  }
  for(const [worker,profile] of Object.entries(pins)){
    const path='/workers/scripts/'+worker;
    const active=(await read(path+'/deployments')).deployments[0];
    const version=active.versions[0].version_id;
    assert(active.versions.length===1 && active.versions[0].percentage===100
      && active.annotations['workers/message']===siteSource,'Serving source changed');
    const bindings=(await read(path+'/versions/'+version)).resources.bindings;
    assert(!bindings.some(b=>['TENANT_PUBLICATION_SITE','TENANT_LAUNCH_SITE','INTERNAL_QA_BRANDING'].includes(b.name)),
      'Existing launch or QA configuration requires separate review');
    const current=bindings.filter(b=>b.name===profile.binding.name);
    if(project==='gp-tenant-site' && worker==='greenput-api'){
      assert(isDeepStrictEqual(current,[profile.binding]),'Connect the directory first');
    } else assert(version===profile.previous && !current.length,'Unexpected serving binding or version');
  }
  assert.equal((await read('/git/ref/heads/main')).object.sha,head,'Main advanced before connection');
  return pin.binding;
}
