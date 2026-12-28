import test from 'node:test';
import assert from 'node:assert/strict';
import { createPasskeyAuth, memoryPasskeyStore, signOwnerSession, OWNER_SESSION_COOKIE } from '@duganlabs/basenative';
import { memoryTenantConfigStore } from '@duganlabs/greenput';
import { loadAllDomainConfigs } from '../../../tools/greenput/seed-all-domains.mjs';
import { privateApplication } from '../src/private-application.js';

async function setup(t) {
  t.mock.method(globalThis,'fetch', () => assert.fail('unexpected network request'));
  const store = memoryTenantConfigStore(loadAllDomainConfigs().map((c,i) => ({...c,tenantId:i+1})));
  const env = {GREENPUT_OWNER_ID:'primary', OWNER_EMAILS:'owner@example.com,other@example.com',
    TEST_OWNER_EMAILS:'reader@example.com', OWNER_AUTH_SECRET:crypto.randomUUID()};
  const keys = memoryPasskeyStore();
  const auth = createPasskeyAuth({passkeyStore:()=>keys,storeLabel:'local'});
  const cookie = async name => OWNER_SESSION_COOKIE + '=' + await signOwnerSession(name + '@example.com',env.OWNER_AUTH_SECRET);
  const owner = await cookie('owner'), other = await cookie('other'), reader = await cookie('reader');
  const visits = [];
  const handle = (req,env,{tenant,principal,manifest}) => {
    assert.equal(tenant.siteId,manifest.siteId);
    assert.equal(principal.subject,env.GREENPUT_OWNER_ID);
    visits.push(tenant.siteId);
    return new Response('synthetic');
  };
  const adapters = {game:handle,treasury:handle,household:handle};
  const request = (path, init, overrides) => privateApplication(new Request('https://' + path,init),env,
    {store,auth,nonce:'local',adapters,...overrides});
  const get = (path,value) => request(path,value ? {headers:{cookie:value}} : {});
  const post = (host,path,origin='https://' + host) => request(host + path,{method:'POST',headers:{origin,cookie:owner}});
  return {env,get,post,request,owner,other,reader,visits};
}

test('owner gates opt in by exact product and host, preserve each RP and check the live principal before dispatch',async t=>{
  const {env,get,post,request,owner,other,reader,visits} = await setup(t);
  for (const [site,host,flag] of [
    ['theduganhouse','app.theduganhouse.com','HOUSEHOLD_APP_ENABLED'],
  ]) {
    assert.equal(await get(host+'/',owner),null);
    env[flag] = 'true';
    assert.equal(await request(host+'/',{},{adapters:{}}),null);
    assert.equal(await get('private.'+site+'.com/',owner),null);
    assert.equal((await get(host+'/')).headers.get('location'),'/owner/login');
    assert.equal((await get(host+'/api/data')).status,401);
    assert.equal((await get(host+'/',other)).status,403);
    assert.equal((await get(host+'/',reader)).status,403);
    assert.equal((await get(host+':8080/',owner)).status,403);
    assert.equal((await request(host+'/',{}, {store:{getActiveByHostname: async()=>null}})).status,404);
    assert.equal((await get(host+'/owner/login?next=/irrelevant')).headers.get('location'),'/owner/login');
    const login = await get(host+'/owner/login');
    assert.match(login.headers.get('cache-control'),/no-store/);
    const html = await login.text();
    assert.match(html,/Sign in with passkey/);
    assert.ok(!html.includes('Set up a passkey'));
    const options = '/owner/api/auth/login/options';
    assert.equal((await post(host,options,'https://example.com')).status,403);
    const response = await post(host,options);
    assert.equal(response.status,200);
    assert.equal((await response.json()).rpId,site+'.com');
    assert.equal((await post(host,'/owner/api/auth/register/options')).status,404);
    assert.equal((await post(host,'/owner/logout','https://example.com')).status,403);
    const out = await post(host,'/owner/logout');
    assert.match(out.headers.get('set-cookie'),/Max-Age=0/);
    assert.equal(out.headers.get('location'),'/owner/login');
    assert.equal((await get(host+'/',owner)).status,200);
    env.ALLOW_PREVIEW_HOST = 'true';
    assert.equal((await get(host+'/',owner)).status,403);
    delete env.ALLOW_PREVIEW_HOST;
  }
  // Both have separate product-specific dispatchers. Never take their routes,
  // even if possible handlers were supplied by the caller.
  env.PENDINGBUSINESS_APP_ENABLED = env.T4BS_PLAY_ENABLED = 'true';
  assert.equal(await get('app.pendingbusiness.com/',owner),null);
  assert.equal(await get('play.t4bs.com/',owner),null);
  assert.deepEqual(visits,['theduganhouse']);
});

test('administrator entry links only explicitly enabled tools and keeps the primary owner separate',async t=>{
  const {env,get,post,owner,other} = await setup(t);
  const host = 'admin.greenput.com';
  assert.equal(await get(host+'/login'),null);
  env.GREENPUT_PROVISIONING_ENABLED = 'true';
  assert.equal(await get('admin.hipowerinc.com/login'),null);
  assert.equal((await get(host+'/')).headers.get('location'),'/login');
  assert.equal((await get(host+'/',other)).status,403);
  assert.equal((await get(host+'/login?next=/projects')).headers.get('location'),'/login');
  assert.equal((await get(host+'/login?next=/provision')).status,200);
  assert.equal((await post(host,'/api/auth/login/options')).status,200);
  const home = await (await get(host+'/',owner)).text();
  assert.match(home,/href="\/provision"/);
  assert.doesNotMatch(home,/href="\/(projects|operations|team|costs)"/);
  assert.equal((await post(host,'/logout')).headers.get('location'),'/login');
  assert.equal(await get('account.greenput.com/login',owner),null);
  assert.equal(await get('private.greenput.com/admin',owner),null);
});
