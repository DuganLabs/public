import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { setTimeout as sleep } from 'node:timers/promises';
import { tenantFailure } from './verify-tenant-sites.mjs';

// Code-only by default. The sole binding change is a manual, owner-approved
// opt-in on the pinned production Leads Worker.
const receiptFlag = { name: 'HIPOWER_RECEIPTS_ENABLED', type: 'plain_text', text: 'true' };
const profiles = {
  'dl-leads': {
    date: '2026-11-01',
    flags: [],
    required: {
      DB: { type: 'd1', id: '18f13f55-ba7d-4323-ac39-0b67e5703d79' },
      EMAIL: { type: 'send_email' },
      EMAIL_FROM: { type: 'plain_text', text: 'leads@notify.greenput.com' },
      TURNSTILE_SECRETS: { type: 'secret_text' },
      BOOKING_LINK_SECRET: { type: 'secret_text' },
      IP_SALT: { type: 'secret_text' },
    },
  },
  'gp-tenant-site': {
    date: '2026-11-01',
    flags: [],
    required: {
      DB: { type: 'd1', id: '18f13f55-ba7d-4323-ac39-0b67e5703d79' },
      GAME_DB: { type: 'd1', id: '390583c4-e2b5-434b-8939-6f69d842b1af' },
      LEADS: { type: 'service', service: 'dl-leads' },
      UPSTREAM_DUGANLABS: { type: 'service', service: 'duganlabs-private' },
      UPSTREAM_WARRENDUGAN: { type: 'service', service: 'warrendugan-private' },
      UPSTREAM_GREENPUT: { type: 'service', service: 'greenput-marketing' },
      APP_PENDINGBUSINESS: { type: 'service', service: 'pending-business' },
      EMAIL: { type: 'send_email' },
    },
  },
  'greenput-api': {
    date: '2026-04-23',
    flags: ['nodejs_compat'],
    migration: 'v1',
    required: {
      DB: { type: 'd1', id: 'ec38a8c4-b992-4a92-b809-27554ae806af' },
      SESSIONS: { type: 'kv_namespace', namespace_id: 'bd581f8f43214a1f96463bcaf13b4f82' },
      FILES: { type: 'r2_bucket', bucket_name: 'greenput-files' },
      CHAT_ROOM: { type: 'durable_object_namespace', class_name: 'ChatRoom' },
      ENVIRONMENT: { type: 'plain_text', text: 'production' },
    },
  },
  'greenput-marketing': {
    date: '2026-04-23',
    flags: ['nodejs_compat'],
    keepAssets: true,
    exposed: true,
    required: {
      DB: { type: 'd1', id: 'ec38a8c4-b992-4a92-b809-27554ae806af' },
      EMAIL: { type: 'send_email' },
      ENVIRONMENT: { type: 'plain_text', text: 'production' },
      CONTACT_WORKSPACE_SLUG: { type: 'plain_text', text: 'duganlabs' },
      EMAIL_FROM: { type: 'plain_text', text: 'leads@notify.greenput.com' },
    },
  },
};
const uuid = value => typeof value === 'string' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(value);
function check(ok, message) {
  if (!ok) throw new Error(message);
}

function resources(project, details) {
  const { date, flags, migration, required, keepAssets } = profiles[project];
  const { script_runtime: runtime, bindings } = details.resources ?? {};
  check(runtime?.compatibility_date === date && isDeepStrictEqual(runtime.compatibility_flags ?? [], flags)
    && (runtime.migration_tag ?? undefined) === migration, 'Unexpected Worker runtime');
  check(Array.isArray(bindings), 'Missing Worker bindings');
  const byName = new Map();
  for (const binding of bindings) {
    const { name, type } = binding ?? {};
    check(typeof name === 'string' && name.trim() && !byName.has(name)
      && typeof type === 'string' && type.trim() && type !== 'inherit', 'Invalid Worker binding');
    // Never include any secret material in comparisons, multipart metadata or errors.
    byName.set(name, type.includes('secret') ? { name, type } : binding);
  }
  for (const [name, expected] of Object.entries(required)) {
    const actual = byName.get(name);
    check(Object.entries(expected).every(([key, value]) => actual?.[key] === value),
      'Production Worker resource mismatch');
  }
  if (keepAssets) check(byName.size === Object.keys(required).length, 'Unexpected marketing binding');
  if (project === 'dl-leads') {
    for (const [name, binding] of byName) {
      check(name === receiptFlag.name ? isDeepStrictEqual(binding, receiptFlag)
        : Object.hasOwn(required, name) || binding.type === 'secret_text', 'Unexpected leads binding');
    }
  }
  return byName;
}

// A service-binding-only Worker has no public health endpoint. Check its
// absence from public routing and the existing anonymous front door without
// posting a signup, reading contacts or calling the Worker directly.
export async function verifyLeadsBoundary(fetcher = fetch) {
  const { CLOUDFLARE_ACCOUNT_ID: account, CLOUDFLARE_API_TOKEN: token } = process.env;
  const get = async path => {
    const res = await fetcher('https://api.cloudflare.com/client/v4' + path, {
      method: 'GET', headers: { Authorization: 'Bearer ' + token }, redirect: 'error',
      credentials: 'omit', signal: AbortSignal.timeout(10000),
    });
    const body = res.ok && await res.json();
    check(body?.success === true && !body.errors?.length && Array.isArray(body.result)
      && (body.result_info?.total_count == null || body.result_info.total_count === body.result.length),
    'Incomplete leads route inventory');
    return body;
  };
  const domains = await get('/accounts/' + account + '/workers/domains?service=dl-leads');
  check(!domains.result.length, 'Leads has a public domain');
  const zones = await get('/zones?account.id=' + account + '&per_page=50');
  check(zones.result.length && zones.result_info?.total_count === zones.result.length, 'Incomplete leads zone inventory');
  for (const zone of zones.result) {
    check(/^[a-f0-9]{32}$/.test(zone.id), 'Invalid zone metadata');
    const routes = await get('/zones/' + zone.id + '/workers/routes');
    check(!routes.result.some(route => route.script === 'dl-leads'), 'Leads has a public route');
  }
  const home = await fetcher('https://hipowerinc.com/', {
    method: 'GET', redirect: 'error', credentials: 'omit', signal: AbortSignal.timeout(10000),
    headers: { Accept: 'text/html', 'Cache-Control': 'no-cache' },
  });
  check(home.status === 200 && home.headers.get('x-greenput-tenant') === 'hipowerinc'
    && /<form\b[^>]*\baction="\/api\/lead"/i.test(await home.text()), 'HiPower intake unavailable');
}

export async function promoteWorker({ project, previous, source, bytes, sha256, verify, beforeActivate = async () => {}, fetcher = fetch }) {
  const leads = project === 'dl-leads';
  const activation = process.env.ENABLE_HIPOWER_RECEIPTS ?? 'false';
  check(activation === 'false' || (activation === 'true' && leads), 'Invalid HiPower receipt activation');
  if (leads) {
    const env = process.env;
    check(env.GITHUB_EVENT_NAME === 'workflow_dispatch' && env.GITHUB_ACTOR_ID === '23459839'
      && env.GITHUB_REPOSITORY === 'DuganLabs/public' && env.GITHUB_REF === 'refs/heads/main'
      && env.GITHUB_RUN_ATTEMPT === '1' && env.GITHUB_SHA === source && env.PREVIOUS === previous
      && env.TARGET === project, 'Expected pinned manual owner leads release');
  }
  check(typeof project === 'string' && Object.hasOwn(profiles, project) && uuid(previous)
    && typeof source === 'string' && /^[a-f0-9]{40}$/.test(source)
    && bytes instanceof Uint8Array && bytes.length > 0 && typeof verify === 'function'
    && typeof fetcher === 'function', 'Invalid Worker release pins');
  const code = new Uint8Array(bytes);
  check(createHash('sha256').update(code).digest('hex') === sha256, 'Worker artifact digest mismatch');
  const { date, flags, keepAssets, exposed = false } = profiles[project];
  const { CLOUDFLARE_ACCOUNT_ID: account, CLOUDFLARE_API_TOKEN: token } = process.env;
  check(/^[a-f0-9]{32}$/.test(account) && token?.trim(), 'Missing Worker release configuration');
  const base = 'https://api.cloudflare.com/client/v4/accounts/' + account + '/workers/scripts/' + project;
  async function request(path, body) {
    const headers = { Authorization: 'Bearer ' + token, Accept: 'application/json' };
    if (typeof body === 'string') headers['Content-Type'] = 'application/json';
    try {
      const response = await fetcher(base + path, {
        method: body === undefined ? 'GET' : 'POST', headers, body,
        redirect: 'error', credentials: 'omit', signal: AbortSignal.timeout(20000),
      });
      const data = response.ok && await response.json();
      if (data?.success === true && data.result && !data.errors?.length) return data.result;
    } catch {
      // Transport exceptions and provider payloads can contain credentials.
    }
    throw new Error('Worker API request failed for ' + path);
  }

  function serving(entry, version) {
    return uuid(entry?.id) && entry.strategy === 'percentage'
      && Array.isArray(entry.versions) && entry.versions.length === 1
      && entry.versions[0]?.version_id === version && entry.versions[0].percentage === 100;
  }

  async function current(active, latest, deployment, recovery, inheritanceSource) {
    const { items } = await request('/versions');
    const newest = Array.isArray(items) && items[0]?.id;
    check(uuid(newest) && (newest === latest || recovery), 'Latest Worker version changed');
    if (inheritanceSource) check(items[1]?.id === inheritanceSource, 'Worker inheritance source changed');
    const { deployments } = await request('/deployments');
    const head = Array.isArray(deployments) && deployments[0];
    check(serving(head, active) && (!deployment || head.id === deployment), 'Active Worker deployment changed');
    if (newest !== latest) {
      // Initial preflight only. A rollback leaves the rejected upload as the inheritance source.
      // Match its own release SHA, not that of a subsequent reviewed fix.
      const [, rejected, prior] = deployments;
      const failed = rejected?.annotations?.['workers/message'];
      check(serving(rejected, newest) && serving(prior, active)
        && new Set([head.id, rejected.id, prior.id]).size === 3
        && typeof failed === 'string' && /^[a-f0-9]{40}$/.test(failed)
        && head.annotations?.['workers/message'] === 'Rollback ' + failed,
      'Unverified Worker rollback history');
      await inspect(newest, recovery, failed);
      return current(active, newest, head.id);
    }
    return { id: head.id, latest: newest };
  }

  async function inspect(id, reference, failed) {
    const details = await request('/versions/' + id);
    check(details.id === id, 'Unexpected Worker version');
    if (failed) check(details.annotations?.['workers/message'] === failed, 'Unexpected rollback version annotation');
    const bindings = resources(project, details);
    if (reference) check(isDeepStrictEqual(bindings, reference), 'Worker bindings changed');
    const exposure = await request('/subdomain');
    check(exposure.enabled === exposed && exposure.previews_enabled === exposed, 'Unexpected Worker exposure');
    return bindings;
  }

  async function publicFailure(phase, id) {
    try {
      if (await verify(phase, id) !== false) return '';
    } catch (error) {
      return tenantFailure(error) ?? 'Public verification failed.';
    }
    return 'Public verification failed.';
  }

  const preflight = await publicFailure('pre', previous);
  check(!preflight, 'Worker preflight failed. ' + preflight);
  const initial = await inspect(previous);
  const original = await current(previous, previous, null, project === 'gp-tenant-site' ? initial : null);
  const expected = new Map(initial);
  const bindings = [...initial.keys()].map(name => ({ name, type: 'inherit' }));
  if (activation === 'true') {
    check(!initial.has(receiptFlag.name), 'HiPower receipts are already enabled. Use a code-only release.');
    expected.set(receiptFlag.name, receiptFlag);
    bindings.push(receiptFlag);
  }
  const form = new FormData();
  // This endpoint inherits from latest. Do not allow an intervening upload to select new resources.
  form.set('metadata', JSON.stringify({
    main_module: 'index.js', compatibility_date: date, compatibility_flags: flags,
    bindings,
    ...(keepAssets ? { keep_assets: true } : {}),
    annotations: { 'workers/message': source },
  }));
  form.set('index.js', new Blob([code], { type: 'application/javascript+module' }), 'index.js');
  const { id: version } = await request('/versions?bindings_inherit=strict', form);
  check(uuid(version) && version !== previous && version !== original.latest, 'Invalid Worker candidate');
  await inspect(version, expected);
  await current(previous, version, original.id, undefined, keepAssets || leads ? previous : undefined);

  async function deploy(target) {
    const result = await request('/deployments', JSON.stringify({
      strategy: 'percentage', versions: [{ version_id: target, percentage: 100 }],
      annotations: { 'workers/message': (target === previous ? 'Rollback ' : '') + source },
    }));
    check(uuid(result.id), 'Invalid Worker deployment result');
    return result.id;
  }

  if (keepAssets) {
    check(!await publicFailure('candidate', version), 'Unpublished marketing version failed its public checks');
    await current(previous, version, original.id, undefined, previous);
  }
  await beforeActivate();
  if (leads) await current(previous, version, original.id, undefined, previous);
  const deployment = await deploy(version);
  let diagnostic = '';
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      await current(version, version, deployment);
      await inspect(version, expected);
      diagnostic = await publicFailure('post', version);
      check(!diagnostic, 'Worker public check failed');
      await current(version, version, deployment);
      return { version, deployment, ...(leads && expected.has(receiptFlag.name) ? { hipowerReceiptsEnabled: true } : {}) };
    } catch {
      if (attempt < 2) await sleep(2000);
    }
  }

  // Never undo another rollout, even if it happens to use the same version.
  await current(version, version, deployment);
  const rollback = await deploy(previous);
  await current(previous, version, rollback);
  await inspect(previous, initial);
  if (keepAssets || leads) {
    check(!await publicFailure('rollback', previous), 'Previous Worker restored but public verification failed');
    await current(previous, version, rollback);
  }
  throw new Error('Worker postcheck failed. Previous deployment restored and checked.' + (diagnostic && ' ' + diagnostic));
}
