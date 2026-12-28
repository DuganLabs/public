import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { setTimeout as sleep } from 'node:timers/promises';

// Release only code. A different production resource or runtime needs its own review.
const profiles = {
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
};
const uuid = value => typeof value === 'string' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(value);
function check(ok, message) {
  if (!ok) throw new Error(message);
}

function resources(project, details) {
  const { date, flags, migration, required } = profiles[project];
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
  return byName;
}

export async function promoteWorker({ project, previous, source, bytes, sha256, verify, fetcher = fetch }) {
  check(typeof project === 'string' && Object.hasOwn(profiles, project) && uuid(previous)
    && typeof source === 'string' && /^[a-f0-9]{40}$/.test(source)
    && bytes instanceof Uint8Array && bytes.length > 0 && typeof verify === 'function'
    && typeof fetcher === 'function', 'Invalid Worker release pins');
  const code = new Uint8Array(bytes);
  check(createHash('sha256').update(code).digest('hex') === sha256, 'Worker artifact digest mismatch');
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

  async function current(active, latest, deployment) {
    const versions = await request('/versions');
    check(Array.isArray(versions.items) && versions.items[0]?.id === latest, 'Latest Worker version changed');
    const { deployments } = await request('/deployments');
    const head = Array.isArray(deployments) && deployments[0];
    check(uuid(head?.id) && (!deployment || head.id === deployment) && head.strategy === 'percentage'
      && Array.isArray(head.versions) && head.versions.length === 1
      && head.versions[0]?.version_id === active && head.versions[0].percentage === 100,
    'Active Worker deployment changed');
    return head.id;
  }

  async function inspect(id, reference) {
    const details = await request('/versions/' + id);
    check(details.id === id, 'Unexpected Worker version');
    const bindings = resources(project, details);
    if (reference) check(isDeepStrictEqual(bindings, reference), 'Worker bindings changed');
    const exposure = await request('/subdomain');
    check(exposure.enabled === false && exposure.previews_enabled === false, 'Unexpected Worker exposure');
    return bindings;
  }

  const initial = await inspect(previous);
  const original = await current(previous, previous);
  const { date, flags } = profiles[project];
  const form = new FormData();
  // This endpoint inherits from latest. Do not allow an intervening upload to select new resources.
  form.set('metadata', JSON.stringify({
    main_module: 'index.js', compatibility_date: date, compatibility_flags: flags,
    bindings: [...initial.keys()].map(name => ({ name, type: 'inherit' })),
    annotations: { 'workers/message': source },
  }));
  form.set('index.js', new Blob([code], { type: 'application/javascript+module' }), 'index.js');
  const { id: version } = await request('/versions?bindings_inherit=strict', form);
  check(uuid(version) && version !== previous, 'Invalid Worker candidate');
  await inspect(version, initial);
  await current(previous, version, original);

  async function deploy(target) {
    const result = await request('/deployments', JSON.stringify({
      strategy: 'percentage', versions: [{ version_id: target, percentage: 100 }],
      annotations: { 'workers/message': (target === previous ? 'Rollback ' : '') + source },
    }));
    check(uuid(result.id), 'Invalid Worker deployment result');
    return result.id;
  }

  const deployment = await deploy(version);
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      await current(version, version, deployment);
      await inspect(version, initial);
      check(await verify() !== false, 'Worker public check failed');
      await current(version, version, deployment);
      return { version, deployment };
    } catch {
      if (attempt < 2) await sleep(2000);
    }
  }

  // Never undo another rollout, even if it happens to use the same version.
  await current(version, version, deployment);
  const rollback = await deploy(previous);
  await current(previous, version, rollback);
  await inspect(previous, initial);
  throw new Error('Worker postcheck failed. Previous deployment restored and checked.');
}
