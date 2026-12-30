import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { promoteWorker, verifyLeadsBoundary } from '../promote-worker.mjs';
import { runAutomatic } from '../auto-release.mjs';
import { verifyTenantSites } from '../verify-tenant-sites.mjs';

// Inert fixtures, in the test process only. No request leaves the stub below.
const account = '0'.repeat(32);
process.env.CLOUDFLARE_ACCOUNT_ID = account;
process.env.CLOUDFLARE_API_TOKEN = 'unused-local-fixture';
const id = digit => '00000000-0000-4000-8000-' + digit.repeat(12);
const previous = id('1');
const candidate = id('2');
const bytes = Buffer.from('export default {};');
const sha256 = createHash('sha256').update(bytes).digest('hex');
const source = 'a'.repeat(40);

function fixture(project = 'greenput-api') {
  const api = project === 'greenput-api';
  const marketing = project === 'greenput-marketing';
  const leads = project === 'dl-leads';
  const script_runtime = api
    ? { compatibility_date: '2026-04-23', compatibility_flags: ['nodejs_compat'], migration_tag: 'v1' }
    : marketing ? { compatibility_date: '2026-04-23', compatibility_flags: ['nodejs_compat'] }
      : { compatibility_date: '2026-11-01', compatibility_flags: [] };
  const bindings = leads ? [
    { name: 'DB', type: 'd1', id: '18f13f55-ba7d-4323-ac39-0b67e5703d79' },
    { name: 'EMAIL', type: 'send_email' },
    { name: 'EMAIL_FROM', type: 'plain_text', text: 'leads@notify.greenput.com' },
    ...['TURNSTILE_SECRETS', 'IP_SALT', 'BOOKING_LINK_SECRET'].map(name => ({ name, type: 'secret_text' })),
  ] : api ? [
    { name: 'DB', type: 'd1', id: 'ec38a8c4-b992-4a92-b809-27554ae806af' },
    { name: 'CHAT_ROOM', type: 'durable_object_namespace', class_name: 'ChatRoom', namespace_id: 'room' },
    { name: 'SESSIONS', type: 'kv_namespace', namespace_id: 'bd581f8f43214a1f96463bcaf13b4f82' },
    { name: 'FILES', type: 'r2_bucket', bucket_name: 'greenput-files' },
    { name: 'ENVIRONMENT', type: 'plain_text', text: 'production' },
  ] : marketing ? [
    { name: 'DB', type: 'd1', id: 'ec38a8c4-b992-4a92-b809-27554ae806af' },
    { name: 'EMAIL', type: 'send_email' },
    { name: 'ENVIRONMENT', type: 'plain_text', text: 'production' },
    { name: 'CONTACT_WORKSPACE_SLUG', type: 'plain_text', text: 'duganlabs' },
    { name: 'EMAIL_FROM', type: 'plain_text', text: 'leads@notify.greenput.com' },
  ] : [
    { name: 'DB', type: 'd1', id: '18f13f55-ba7d-4323-ac39-0b67e5703d79' },
    { name: 'GAME_DB', type: 'd1', id: '390583c4-e2b5-434b-8939-6f69d842b1af' },
    { name: 'EMAIL', type: 'send_email' },
    { name: 'LEADS', type: 'service', service: 'dl-leads' },
    { name: 'UPSTREAM_DUGANLABS', type: 'service', service: 'duganlabs-private' },
    { name: 'UPSTREAM_WARRENDUGAN', type: 'service', service: 'warrendugan-private' },
    { name: 'UPSTREAM_GREENPUT', type: 'service', service: 'greenput-marketing' },
    { name: 'APP_PENDINGBUSINESS', type: 'service', service: 'pending-business' },
  ];
  if (!marketing) bindings.push({ name: 'ALIAS', type: 'secret_text', text: 'never-echo' });
  const resources = { bindings, script_runtime };
  const uploaded = structuredClone(resources);
  uploaded.bindings.reverse();
  if (!marketing) delete uploaded.bindings[0].text;
  const state = {
    resources, uploaded, latest: previous, predecessor: previous, exposure: { enabled: marketing, previews_enabled: marketing },
    active: { id: id('3'), strategy: 'percentage', versions: [{ version_id: previous, percentage: 100 }] },
    calls: [], traffic: [], checks: 0,
  };
  const base = 'https://api.cloudflare.com/client/v4/accounts/' + account + '/workers/scripts/' + project;
  async function fetcher(url, options) {
    if (!url.startsWith(base + '/') || options.redirect !== 'error') throw new Error('unexpected request');
    const path = url.slice(base.length);
    state.calls.push(options.method + ' ' + path);
    const ok = result => Response.json({ success: true, result });
    if (options.method === 'GET') {
      if (path === '/versions') return ok({ items: [{ id: state.latest }, { id: state.predecessor }] });
      if (path === '/deployments') return ok({ deployments: [state.active, ...(state.history ?? [])] });
      if (state.failed && path === '/versions/' + state.failed.id) {
        state.onRecovery?.();
        return ok(state.failed);
      }
      if (path === '/subdomain') return ok(state.exposure);
      if (path === '/versions/' + previous) return ok({ id: previous, resources });
      if (path === '/versions/' + candidate) return ok({ id: candidate, resources: uploaded });
    }
    if (options.method === 'POST' && path === '/versions?bindings_inherit=strict') {
      state.form = options.body;
      state.latest = candidate;
      state.onUpload?.();
      return ok({ id: candidate });
    }
    if (options.method === 'POST' && path === '/deployments') {
      const body = JSON.parse(options.body);
      state.traffic.push(body);
      state.active = { id: id(state.traffic.length === 1 ? '4' : '5'), ...body };
      return ok(state.active);
    }
    throw new Error('unexpected route');
  }
  state.run = overrides => promoteWorker({
    project, previous, source, bytes, sha256, fetcher, verify: async () => { state.checks++; }, ...overrides,
  });
  return state;
}

function leadsDispatch(t) {
  const before = process.env;
  t.after(() => { process.env = before; });
  return { ...before, GITHUB_EVENT_NAME: 'workflow_dispatch', GITHUB_ACTOR_ID: '23459839',
    GITHUB_REF: 'refs/heads/main', GITHUB_REPOSITORY: 'DuganLabs/public', GITHUB_RUN_ATTEMPT: '1',
    GITHUB_SHA: source, TARGET: 'dl-leads', PREVIOUS: previous, ENABLE_HIPOWER_RECEIPTS: 'false' };
}

test('leads requires an owner dispatch on this main build and inherits only the pinned resources', async t => {
  const project = 'dl-leads';
  const dispatch = leadsDispatch(t);
  for (const change of [{ GITHUB_EVENT_NAME: 'workflow_run' }, { GITHUB_SHA: 'f'.repeat(40) },
    { GITHUB_ACTOR_ID: '1' }, { GITHUB_RUN_ATTEMPT: '2' }, { PREVIOUS: candidate }]) {
    process.env = { ...dispatch, ...change };
    const f = fixture(project);
    await assert.rejects(f.run(), /manual owner/);
    assert.deepEqual(f.calls, []);
  }
  process.env = dispatch;
  for (const mutate of [
    f => { f.resources.bindings[0].id = 'wrong'; },
    f => { f.resources.bindings[1].type = 'service'; },
    f => { f.resources.bindings[2].text = 'other@example.com'; },
    f => { f.resources.bindings.splice(3, 1); },
    f => { f.resources.bindings.push({ name: 'EXTRA', type: 'plain_text' }); },
    f => { f.exposure.enabled = true; },
    f => { f.exposure.previews_enabled = true; },
    f => { f.active.versions[0].version_id = candidate; },
    f => { f.onUpload = () => { f.predecessor = candidate; }; },
    f => { f.onUpload = () => { f.uploaded.bindings.shift(); }; },
  ]) {
    const f = fixture(project);
    mutate(f);
    await assert.rejects(f.run());
    assert.equal(f.traffic.length, 0);
  }
  const f = fixture(project);
  assert.deepEqual(await f.run(), { version: candidate, deployment: id('4') });
  assert.deepEqual([...f.form.keys()], ['metadata', 'index.js']);
  assert.deepEqual(JSON.parse(f.form.get('metadata')).bindings,
    f.resources.bindings.map(({ name }) => ({ name, type: 'inherit' })));
  assert.deepEqual(f.calls.filter(c => c.startsWith('POST')), ['POST /versions?bindings_inherit=strict', 'POST /deployments']);
  const rollback = fixture(project);
  await assert.rejects(rollback.run({ verify: phase => phase !== 'post' }), /Previous deployment restored/);
  assert.deepEqual(rollback.traffic.map(t => t.versions[0].version_id), [candidate, previous]);
});

const flag = { name: 'HIPOWER_RECEIPTS_ENABLED', type: 'plain_text', text: 'true' };

test('only explicit manual Leads activation can add the exact receipt flag, then code-only releases inherit it', async t => {
  const dispatch = leadsDispatch(t);
  process.env = { ...dispatch, ENABLE_HIPOWER_RECEIPTS: 'true' };
  const first = fixture('dl-leads');
  first.uploaded.bindings.push(flag);
  assert.deepEqual(await first.run(), { version: candidate, deployment: id('4'), hipowerReceiptsEnabled: true });
  assert.deepEqual(JSON.parse(first.form.get('metadata')).bindings,
    [...first.resources.bindings.map(({ name }) => ({ name, type: 'inherit' })), flag]);
  const next = fixture('dl-leads');
  next.resources.bindings.push(flag);
  next.uploaded.bindings.push(flag);
  await assert.rejects(next.run(), /already enabled/);
  assert.equal(next.form, undefined);
  process.env = dispatch;
  assert.equal((await next.run()).hipowerReceiptsEnabled, true);
  assert.deepEqual(JSON.parse(next.form.get('metadata')).bindings,
    next.resources.bindings.map(({ name }) => ({ name, type: 'inherit' })));
});

test('receipt activation rejects other targets, malformed flags, auto runs, wrong owners and repeated runs', async t => {
  const dispatch = leadsDispatch(t);
  for (const [target, patch] of [
    ['gp-tenant-site', {}], ['greenput-api', {}], ['greenput-marketing', {}],
    ['dl-leads', { ENABLE_HIPOWER_RECEIPTS: '1' }], ['dl-leads', { GITHUB_EVENT_NAME: 'workflow_run' }],
    ['dl-leads', { GITHUB_ACTOR_ID: '1' }], ['dl-leads', { GITHUB_RUN_ATTEMPT: '2' }],
  ]) {
    process.env = { ...dispatch, TARGET: target, ENABLE_HIPOWER_RECEIPTS: 'true', ...patch };
    const f = fixture(target);
    await assert.rejects(f.run(), /activation|manual owner/);
    assert.deepEqual(f.calls, []);
  }
});

test('receipt activation requires an exact delta and rollback checks the original unflagged version', async t => {
  const dispatch = leadsDispatch(t);
  for (const [activation, mutate] of [
    ['false', f => f.uploaded.bindings.push(flag)],
    ['false', f => f.resources.bindings.push(flag)],
    ['true', () => undefined],
    ['true', f => f.uploaded.bindings.push({ ...flag, text: 'false' })],
    ['true', f => f.uploaded.bindings.push({ name: flag.name, type: 'secret_text' })],
    ['true', f => f.uploaded.bindings.push(flag, { name: 'UNRELATED', type: 'secret_text' })],
    ['true', f => { f.uploaded.bindings.push(flag); f.uploaded.bindings.shift(); }],
  ]) {
    process.env = { ...dispatch, ENABLE_HIPOWER_RECEIPTS: activation };
    const f = fixture('dl-leads');
    mutate(f);
    await assert.rejects(f.run(), /bindings changed|Unexpected leads binding/);
    assert.deepEqual(f.traffic, []);
  }
  process.env = { ...dispatch, ENABLE_HIPOWER_RECEIPTS: 'true' };
  const rollback = fixture('dl-leads');
  rollback.uploaded.bindings.push(flag);
  await assert.rejects(rollback.run({ verify: phase => phase !== 'post' }), /Previous deployment restored and checked/);
  assert.deepEqual(rollback.traffic.map(t => t.versions[0].version_id), [candidate, previous]);
});

test('leads boundary checks are read-only and reject routes, domains, partial inventories and wrong tenants', async () => {
  const verify = (patch = {}) => verifyLeadsBoundary(async (url, init) => {
    assert.equal(init.method, 'GET');
    assert.equal(init.redirect, 'error');
    assert.equal(init.credentials, 'omit');
    if (url === 'https://hipowerinc.com/') {
      assert.ok(!new Headers(init.headers).has('Authorization'));
      return new Response('<form action="/api/lead">', { headers: { 'x-greenput-tenant': patch.tenant ?? 'hipowerinc' } });
    }
    const base = 'https://api.cloudflare.com/client/v4';
    const data = {
      ['/accounts/' + account + '/workers/domains?service=dl-leads']: patch.domains ?? [],
      ['/zones?account.id=' + account + '&per_page=50']: [{ id: account }],
      ['/zones/' + account + '/workers/routes']: patch.routes ?? [{ script: 'gp-tenant-site' }],
    };
    assert.ok(url.startsWith(base));
    const result = data[url.slice(base.length)];
    return Response.json({ success: true, result, result_info: { total_count: patch.count ?? result.length } });
  });
  await verify();
  for (const patch of [{ tenant: 'wrong' }, { domains: [{}] }, { routes: [{ script: 'dl-leads' }] }, { count: 99 }]) {
    await assert.rejects(verify(patch));
  }
});

test('marketing inherits bindings and the pinned asset bundle without an asset upload', async () => {
  const f = fixture('greenput-marketing');
  const checks = [];
  assert.deepEqual(await f.run({ verify: async (phase, id) => checks.push([phase, id]) }),
    { version: candidate, deployment: id('4') });
  assert.deepEqual(checks, [['pre', previous], ['candidate', candidate], ['post', candidate]]);
  assert.deepEqual([...f.form.keys()], ['metadata', 'index.js']);
  assert.deepEqual(JSON.parse(f.form.get('metadata')), {
    main_module: 'index.js', compatibility_date: '2026-04-23', compatibility_flags: ['nodejs_compat'],
    bindings: f.resources.bindings.map(({ name }) => ({ name, type: 'inherit' })),
    keep_assets: true, annotations: { 'workers/message': source },
  });
  assert.deepEqual(f.traffic.map(t => t.versions), [[{ version_id: candidate, percentage: 100 }]]);
});

test('marketing refuses a different binding, exposure or asset inheritance source before activation', async () => {
  for (const mutate of [
    f => { f.resources.bindings.push({ name: 'UNREVIEWED', type: 'plain_text' }); },
    f => { f.resources.bindings[0].id = id('9'); },
    f => { f.exposure.previews_enabled = false; },
    f => { f.onUpload = () => { f.predecessor = id('9'); }; },
    f => { f.onUpload = () => { f.uploaded.bindings.find(b => b.name === 'EMAIL').type = 'service'; }; },
  ]) {
    const f = fixture('greenput-marketing');
    mutate(f);
    await assert.rejects(f.run());
    assert.equal(f.traffic.length, 0);
    assert.ok(!f.calls.some(call => call.includes('assets-upload')));
  }
  const f = fixture('greenput-marketing');
  await assert.rejects(f.run({ verify: async phase => phase !== 'candidate' }), /Unpublished marketing version/);
  assert.equal(f.traffic.length, 0);
});

test('a failed live marketing check rolls back once and verifies the restored public assets', async () => {
  const f = fixture('greenput-marketing');
  const checks = [];
  await assert.rejects(f.run({ verify: async (phase, version) => {
    checks.push([phase, version]);
    return phase !== 'post';
  } }), /Previous deployment restored and checked/);
  assert.deepEqual(f.traffic.map(t => t.versions[0].version_id), [candidate, previous]);
  assert.deepEqual(checks.at(-1), ['rollback', previous]);
});

for (const project of ['gp-tenant-site', 'greenput-api']) {
  test(project + ' uploads the pinned module with named inheritance only and verifies traffic', async () => {
    const f = fixture(project);
    assert.deepEqual(await f.run(), { version: candidate, deployment: id('4') });
    assert.deepEqual([...f.form.keys()], ['metadata', 'index.js']);
    const file = f.form.get('index.js');
    assert.equal(file.type, 'application/javascript+module');
    assert.deepEqual(Buffer.from(await file.arrayBuffer()), bytes);
    const { script_runtime, bindings } = f.resources;
    assert.deepEqual(JSON.parse(f.form.get('metadata')), {
      main_module: 'index.js',
      compatibility_date: script_runtime.compatibility_date,
      compatibility_flags: script_runtime.compatibility_flags,
      annotations: { 'workers/message': source },
      bindings: bindings.map(({ name }) => ({ name, type: 'inherit' })),
    });
    assert.deepEqual(f.traffic.map(t => t.versions), [[{ version_id: candidate, percentage: 100 }]]);
    assert.equal(f.checks, 2);
    assert.equal(f.calls.filter(c => c === 'GET /subdomain').length, 3);
  });
}

test('rejects unknown projects and stale code pins without an API call', async () => {
  const f = fixture();
  for (const change of [{ project: 'toString' }, { previous: '../' }, { sha256: '' },
    { source: 'main' }, { bytes: Buffer.from('altered') }, { verify: undefined }]) {
    await assert.rejects(f.run(change), /release pins|digest/);
  }
  assert.deepEqual(f.calls, []);
});

test('invalid provider responses are rejected without echoing provider diagnostics', async () => {
  for (const fetcher of [
    async () => { throw new Error('never-echo'); },
    async () => Response.json({ success: false, errors: [{ message: 'never-echo' }] }),
    async () => new Response('never-echo', { status: 403 }),
  ]) {
    await assert.rejects(fixture().run({ fetcher }), err =>
      err.message.startsWith('Worker API request failed') && !String(err).includes('never-echo'));
  }
});

test('unexpected production state blocks upload', async () => {
  for (const change of [
    f => { f.active.versions[0].percentage = 99; },
    f => { f.active.versions.push({ version_id: id('7'), percentage: 0 }); },
    f => { f.latest = id('7'); },
    f => { f.exposure.enabled = true; },
    f => { delete f.exposure.previews_enabled; },
    f => { f.resources.script_runtime.migration_tag = 'v2'; },
    f => { f.resources.script_runtime.compatibility_flags = []; },
    f => { f.resources.bindings[1].class_name = 'Other'; },
    f => { f.resources.bindings.push(f.resources.bindings[0]); },
  ]) {
    const f = fixture();
    change(f);
    await assert.rejects(f.run());
    assert.equal(f.calls.some(c => c.startsWith('POST ')), false);
  }
});

test('a competing upload, deployment, exposure or inherited resource change prevents traffic', async () => {
  for (const change of [
    f => { f.active.id = id('8'); },
    f => { f.latest = id('9'); },
    f => { f.exposure.previews_enabled = true; },
    f => { f.uploaded.bindings[0].name = 'REPLACED'; },
    f => { f.uploaded.bindings.find(b => b.name === 'CHAT_ROOM').namespace_id = 'different'; },
    f => { f.uploaded.script_runtime.compatibility_date = '2026-01-01'; },
  ]) {
    const f = fixture();
    f.onUpload = () => change(f);
    await assert.rejects(f.run());
    assert.equal(f.traffic.length, 0);
  }
  const f = fixture('gp-tenant-site');
  f.uploaded.bindings.find(b => b.name === 'LEADS').environment = 'staging';
  await assert.rejects(f.run());
  assert.equal(f.traffic.length, 0);
});

test('a transient failure recovers, a sustained failure restores the pin, and a later release is untouched', async () => {
  const transient = fixture();
  const failed = fixture();
  const replaced = fixture();
  await Promise.all([
    transient.run({ verify: async () => !transient.traffic.length || ++transient.checks > 1 }),
    assert.rejects(failed.run({ verify: async () => {
      if (!failed.traffic.length) return;
      failed.checks++;
      throw new Error('never-echo');
    } }), error => /Previous deployment restored/.test(error.message) && !error.message.includes('never-echo')),
    assert.rejects(replaced.run({ verify: async () => {
      if (!replaced.traffic.length) return;
      replaced.active.id = id('7');
      return false;
    } }), /deployment changed/),
  ]);
  assert.equal(transient.traffic.length, 1);
  assert.equal(failed.checks, 3);
  assert.deepEqual(failed.traffic.map(t => t.versions[0].version_id), [candidate, previous]);
  assert.equal(failed.active.id, id('5'));
  assert.equal(replaced.traffic.length, 1);
});

function rolledBack() {
  const f = fixture('gp-tenant-site');
  const sha = 'b'.repeat(40);
  f.latest = id('6');
  f.failed = { id: f.latest, resources: structuredClone(f.uploaded), annotations: { 'workers/message': sha } };
  f.history = [
    { id: id('7'), strategy: 'percentage', versions: [{ version_id: f.latest, percentage: 100 }],
      annotations: { 'workers/message': sha } },
    { ...structuredClone(f.active), id: id('8') },
  ];
  f.active.annotations = { 'workers/message': 'Rollback ' + sha };
  return f;
}

test('a reviewed fix may follow the exact automatic rollback after checking the inheritance source', async () => {
  const f = rolledBack();
  assert.deepEqual(await f.run(), { version: candidate, deployment: id('4') });
  const upload = f.calls.indexOf('POST /versions?bindings_inherit=strict');
  assert.ok(f.calls.slice(0, upload).includes('GET /versions/' + id('6')));
  assert.deepEqual(f.calls.slice(upload - 2, upload), ['GET /versions', 'GET /deployments']);
  assert.equal(f.traffic[0].annotations['workers/message'], source);
  assert.equal(f.checks, 2);
});

test('rollback recovery refuses unknown history, divergent resources and competing changes before upload', async () => {
  for (const alter of [
    f => { delete f.active.annotations; },
    f => { f.active.annotations['workers/message'] = 'Rollback ' + source; },
    f => { f.history.pop(); },
    f => { f.history[1].id = f.active.id; },
    f => { f.history[1].versions[0].version_id = id('9'); },
    f => { f.history[0].strategy = 'other'; },
    f => { f.history[0].versions[0].version_id = id('9'); },
    f => { f.history[0].versions.push({ version_id: previous, percentage: 0 }); },
    f => { f.history[0].versions[0].percentage = 99; },
    f => { f.history[0].annotations['workers/message'] = source; },
    f => { delete f.failed.annotations; },
    f => { f.failed.annotations['workers/message'] = source; },
    f => { f.failed.resources.bindings[0].name = 'DIFFERENT'; },
    f => { f.failed.resources.bindings.find(b => b.name === 'LEADS').environment = 'staging'; },
    f => { f.failed.resources.script_runtime.compatibility_flags = ['nodejs_compat']; },
    f => { f.onRecovery = () => { f.exposure.enabled = true; }; },
    f => { f.onRecovery = () => { f.active.id = id('9'); }; },
    f => { f.onRecovery = () => { f.latest = id('9'); }; },
  ]) {
    const f = rolledBack();
    alter(f);
    await assert.rejects(f.run());
    assert.ok(f.calls.every(call => call.startsWith('GET ')));
  }
});

const offlineFailure = () => verifyTenantSites({ retryMs: 0, fetchImpl: () => new Response('never-echo', { status: 503 }) });
test('public preflight fails before upload with only safe host and reason', async () => {
  for (const verify of [offlineFailure, () => false, () => { throw Error('never-echo'); }]) {
    const f = rolledBack();
    await assert.rejects(f.run({ verify }), error => {
      assert.match(error.message, /Worker preflight failed/);
      assert.doesNotMatch(error.message, /never-echo/);
      if (verify === offlineFailure) assert.ok(error.message.includes('greenput.com (HTTP 503)'));
      return true;
    });
    assert.equal(f.calls.length, 0);
  }
});

test('a public failure survives automatic rollback without logging raw diagnostics', async () => {
  const f = rolledBack();
  await assert.rejects(f.run({ verify: () => f.traffic.length ? offlineFailure() : true }), error => {
    assert.match(error.message, /Previous deployment restored/);
    assert.ok(error.message.includes('greenput.com (HTTP 503)'));
    assert.doesNotMatch(error.message, /never-echo/);
    return true;
  });
  assert.deepEqual(f.traffic.map(t => t.versions[0].version_id), [candidate, previous]);
});

test('trusted eligible automatic merge reaches the real mocked Worker promotion and verifies traffic', async () => {
  const f = fixture('greenput-api');
  const result = await runAutomatic({ context: { source, root: false }, mode: 'production',
    artifact: async target => target === 'greenput-api' ? 'c'.repeat(64) : null,
    pin: async () => ({ source: 'b'.repeat(40), previous }),
    changes: async () => ['apps/greenput-platform/workspace/apps/api/src/lib/format.ts'],
    current: async () => true, health: async () => assert.fail('unexpected Pages release'),
    release: async ({ target, previous: pin, archive }) => {
      assert.equal(target, 'greenput-api'); assert.equal(pin, previous); assert.equal(archive, 'c'.repeat(64));
      await f.run();
    },
  });
  assert.equal(result[0].status, 'verified');
  assert.deepEqual(f.traffic.map(t => t.versions), [[{ version_id: candidate, percentage: 100 }]]);
  assert.equal(f.checks, 2);
});

test('a stale-main guard prevents candidate activation even after verified upload', async () => {
  const f = fixture();
  await assert.rejects(f.run({ beforeActivate: async () => { throw new Error('Main advanced'); } }), /Main advanced/);
  assert.equal(f.traffic.length, 0);
});
