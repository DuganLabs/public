import assert from 'node:assert/strict';
import test from 'node:test';
import { checkProject, verifyPublic } from '../verify-pages.mjs';

const before = '11111111-1111-4111-8111-111111111111';
const after = '22222222-2222-4222-8222-222222222222';
const sha = 'a'.repeat(40);
const account = 'b'.repeat(32);
function offline(t) {
  const original = process.env;
  process.env = { CLOUDFLARE_ACCOUNT_ID: account, CLOUDFLARE_API_TOKEN: 'mock-only' };
  t.after(() => { process.env = original; });
  t.mock.method(globalThis, 'fetch', () => assert.fail('unexpected uninjected fetch'));
}
function metadata(name, activated = false) {
  const game = name === 't4bs';
  return {
    name, production_branch: 'main', source: null, domains: [game ? 'private.t4bs.com' : 'app.greenput.com'],
    canonical_deployment: { id: activated ? after : before, environment: 'production', latest_stage: { status: 'success' },
      deployment_trigger: { metadata: { branch: 'main', commit_hash: activated ? sha : '' } } },
    deployment_configs: { production: game ? {
      d1_databases: { DB: { id: '390583c4-e2b5-434b-8939-6f69d842b1af' } },
      kv_namespaces: { OG_CACHE: { namespace_id: '2ff81a1e263a42d69cfa92584eedfa65' } },
      services: { OWNER: { service: 'gp-tenant-site', environment: '' } },
      compatibility_date: '2024-09-23', compatibility_flags: ['nodejs_compat'],
      env_vars: { ADMIN_HANDLES: {}, OWNER_EMAILS: {}, OWNER_SETUP_TOKEN: {}, RP_NAME: {}, SESSION_TTL_DAYS: {},
        RP_ID: { value: 't4bs.com' }, PUBLIC_ORIGIN: { value: 'https://private.t4bs.com' },
        RP_ORIGIN: { value: 'https://private.t4bs.com' } },
    } : {} },
  };
}

test('pins the current and new production deployments, never reading private variable values', async t => {
  offline(t);
  for (const project of ['t4bs', 'greenput-app']) for (const active of [false, true]) {
    const p = metadata(project, active);
    const vars = p.deployment_configs.production.env_vars;
    if (vars) Object.defineProperty(vars.OWNER_SETUP_TOKEN, 'value', { get() { throw Error('private'); } });
    const id = await checkProject(project, before, sha, active, async (url, opts) => {
      assert.equal(url, 'https://api.cloudflare.com/client/v4/accounts/' + account + '/pages/projects/' + project);
      assert.equal(opts.method, 'GET');
      assert.equal(opts.credentials, 'omit');
      assert.equal(opts.redirect, 'manual');
      assert.equal(opts.headers.Authorization, 'Bearer mock-only');
      return { status: 200, json: async () => ({ success: true, result: p }) };
    });
    assert.equal(id, active ? after : before);
  }
});

test('rejects project, deployment or binding drift on both sides of activation', async t => {
  offline(t);
  for (const active of [false, true]) {
    for (const mutate of [
      p => { p.production_branch = 'preview'; }, p => { p.domains = []; },
      p => { p.canonical_deployment.latest_stage.status = 'failure'; },
      p => { p.canonical_deployment.deployment_trigger.metadata.branch = 'preview'; },
      p => { p.canonical_deployment.id = active ? before : after; },
      (_, c) => { c.services.OWNER.environment = 'preview'; }, (_, c) => { c.services.OWNER.service = 'other'; },
      (_, c) => { c.d1_databases.DB.id = 'other'; }, (_, c) => { c.kv_namespaces.OG_CACHE.namespace_id = 'other'; },
      (_, c) => { c.compatibility_flags.push('extra'); }, (_, c) => { c.compatibility_date = '2024-01-01'; },
      (_, c) => { delete c.env_vars.OWNER_EMAILS; }, (_, c) => { c.env_vars.EXTRA = {}; },
      ...['RP_ORIGIN', 'PUBLIC_ORIGIN', 'RP_ID'].map(key => (_, c) => { c.env_vars[key].value = 'other'; }),
    ]) {
      const p = metadata('t4bs', active);
      mutate(p, p.deployment_configs.production);
      await assert.rejects(checkProject('t4bs', before, sha, active, () => Response.json({ success: true, result: p })), /mismatch/);
    }
  }
  const p = metadata('greenput-app', true);
  const get = () => Response.json({ success: true, result: p });
  await assert.rejects(checkProject(p.name, before, 'c'.repeat(40), true, get), /deployment mismatch/);
  p.deployment_configs.production.env_vars = { unexpected: {} };
  await assert.rejects(checkProject(p.name, before, sha, true, get), /configuration mismatch/);
  await assert.rejects(checkProject('t4bs', before, sha, false, () => { throw Error('private'); }), /^Error: Pages project read failed$/);
  await assert.rejects(checkProject('../test', before, sha, false, get), /pins/);
});

test('public checks are fixed anonymous GETs and reject redirects, stale shells and leaked access', async t => {
  offline(t);
  const routes = {
    'https://app.greenput.com/login': '<title>GreenPut</title><div data-bn-app><footer></footer></div><script type="module" crossorigin src="/assets/index-example.js"></script>',
    'https://private.t4bs.com/moderate': 'You need moderator access to view the queue.',
    'https://private.t4bs.com/admin': 'You need admin access.',
  };
  const visited = [];
  function request(url, opts) {
    visited.push(url);
    assert.equal(opts.method, 'GET');
    assert.equal(opts.redirect, 'manual');
    assert.equal(opts.credentials, 'omit');
    assert.deepEqual(Object.keys(opts.headers), ['Cache-Control']);
    if (url === 'https://private.t4bs.com/login') return new Response(null, { status: 301, headers: { location: '/owner/login?next=%2F' } });
    if (['https://private.t4bs.com/api/moderate/pending', 'https://private.t4bs.com/api/admin/catalogue'].includes(url)) {
      return Response.json({ error: 'auth-required' }, { status: 401, headers: { 'cache-control': 'no-store' } });
    }
    return new Response(routes[url.replace('/portal/login', '/login')], { headers: { 'content-type': 'text/html', 'x-t4bs-ssr': 'bn' } });
  }
  await verifyPublic('t4bs', request);
  await verifyPublic('greenput-app', request);
  assert.equal(new Set(visited).size, 7);
  const checks = visited.slice();
  for (const target of checks) {
    const project = target.startsWith('https://app.') ? 'greenput-app' : 't4bs';
    await assert.rejects(verifyPublic(project, (url, opts) => url === target ? new Response('private') : request(url, opts)), /public check failed/);
  }
  await assert.rejects(verifyPublic('t4bs', () => Response.redirect('https://elsewhere.invalid/login', 301)),
    { message: 'Pages public check failed for private.t4bs.com/login (redirect)' });
  await assert.rejects(verifyPublic('t4bs', () => new Response('never-echo', { status: 503 })),
    { message: 'Pages public check failed for private.t4bs.com/login (HTTP 503)' });
  await assert.rejects(verifyPublic('greenput-app', () => { throw Error('never-echo'); }),
    { message: 'Pages public check failed for app.greenput.com/login (request failed)' });
  await assert.rejects(verifyPublic('../t4bs', request), /Invalid/);
});
