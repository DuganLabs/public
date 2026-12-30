import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

// A fully explicit new version: no inherited bindings, no runtime secrets,
// no route/settings mutations, no migrations or seeds. The old version is retained.
const worker = 'gp-tenant-site-staging';
const db = '5e540ab4-2957-4974-bf54-040af4d9a461';
const date = '2026-11-01';
const bindings = [
  { name: 'DB', type: 'd1', database_id: db },
  { name: 'ALLOW_PREVIEW_HOST', type: 'plain_text', text: 'true' },
  { name: 'DEFAULT_PREVIEW_HOST', type: 'plain_text', text: 'greenput.com' },
];
const uuid = value => typeof value === 'string' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(value);
function require(ok, message) { if (!ok) throw new Error(message); }

export function assertPreviewVersion(version, id) {
  const { script_runtime: runtime, bindings: actual } = version?.resources ?? {};
  require(version?.id === id && runtime?.compatibility_date === date
    && Array.isArray(runtime.compatibility_flags ?? []) && (runtime.compatibility_flags ?? []).length === 0
    && !runtime.migration_tag && Array.isArray(actual) && actual.length === bindings.length,
  'Public staging version has unexpected runtime or bindings');
  for (const binding of bindings) {
    const found = actual.filter(value => value.name === binding.name);
    require(found.length === 1 && found[0].type === binding.type
      && (binding.type === 'd1' ? (found[0].database_id ?? found[0].id) === db : found[0].text === binding.text),
    'Public staging version has unexpected resource binding');
  }
}

function serves(deployment, version) {
  return uuid(deployment?.id) && deployment.strategy === 'percentage'
    && deployment.versions?.length === 1
    && deployment.versions[0].version_id === version && deployment.versions[0].percentage === 100;
}

export function assertPublicStageRollback(deployments, previous, latest, rejectedVersion) {
  const [restored, rejected, original] = deployments ?? [];
  const source = rejected?.annotations?.['workers/message'];
  require(serves(restored, previous) && serves(rejected, latest) && serves(original, previous)
    && new Set([restored.id, rejected.id, original.id]).size === 3
    && /^[0-9a-f]{40}$/.test(source ?? '')
    && restored.annotations?.['workers/message'] === 'Rollback ' + source
    && rejectedVersion?.annotations?.['workers/message'] === source, 'Unverified public staging rollback history');
  assertPreviewVersion(rejectedVersion, latest);
}

export async function assertPublicStageRoutes(account, get) {
  const zones = await get('/zones?account.id=' + account + '&per_page=50');
  require(zones.success === true && Array.isArray(zones.result)
    && zones.result.length === zones.result_info?.total_count, 'Incomplete staging route inventory');
  for (const zone of zones.result) {
    require(/^[a-f0-9]{32}$/.test(zone.id), 'Invalid zone metadata');
    const routes = await get('/zones/' + zone.id + '/workers/routes');
    require(routes.success === true && Array.isArray(routes.result)
      && !routes.result.some(route => route.script === worker), 'Public staging has zone routes');
  }
}

async function verifyDisplay(fetcher) {
  try {
    const response = await fetcher('https://gp-tenant-site-staging.greenput.workers.dev/?host=greenput.com', {
      method: 'GET', credentials: 'omit', redirect: 'error', signal: AbortSignal.timeout(10000),
    });
    const valid = response.ok && response.headers.get('x-greenput-tenant') === 'greenput'
      && response.headers.get('cache-control')?.includes('no-store')
      && response.headers.get('content-security-policy')?.includes("form-action 'none'")
      && !response.headers.has('set-cookie');
    await response.body?.cancel();
    if (valid) return;
  } catch { /* Keep provider responses and transport errors out of release logs. */ }
  throw new Error('Public staging display failed');
}

export async function stagePublicPreview({ previous, source, bytes, account, token, requireRestorable = false,
  beforeActivate = async () => {}, fetcher = fetch }) {
  require(uuid(previous) && /^[a-f0-9]{40}$/.test(source ?? '')
    && /^[a-f0-9]{32}$/.test(account ?? '') && token?.trim() && bytes instanceof Uint8Array && bytes.length > 0,
  'Missing reviewed public staging pins or artifact');
  const api = 'https://api.cloudflare.com/client/v4';
  const base = api + '/accounts/' + account;
  const endpoint = '/workers/scripts/' + worker;
  async function envelope(url, body) {
    const headers = { Authorization: 'Bearer ' + token, Accept: 'application/json' };
    if (typeof body === 'string') headers['Content-Type'] = 'application/json';
    try {
      const response = await fetcher(url, { method: body === undefined ? 'GET' : 'POST',
        headers, body, redirect: 'error', credentials: 'omit', signal: AbortSignal.timeout(20000) });
      const data = response.ok && await response.json();
      if (data?.success === true && data.result && !data.errors?.length) return data;
    } catch { /* Never emit provider errors or credentials. */ }
    throw new Error('Public staging metadata request failed');
  }
  const request = async (path, body) => (await envelope(base + path, body)).result;
  async function serving(id, deployment, latest = id, recover = false) {
    const { items } = await request(endpoint + '/versions');
    const { deployments } = await request(endpoint + '/deployments');
    const active = deployments?.[0];
    const newest = items?.[0]?.id;
    require(serves(active, id) && (!deployment || active.id === deployment), 'Public staging deployment changed');
    if (newest !== latest) {
      require(recover && uuid(newest), 'Public staging version changed');
      assertPublicStageRollback(deployments, id, newest, await request(endpoint + '/versions/' + newest));
    }
    return active.id;
  }
  async function exposure() {
    const value = await request(endpoint + '/subdomain');
    require(value.enabled === true && value.previews_enabled === false, 'Unexpected public staging exposure');
    const domains = await request('/workers/domains?service=' + worker);
    require(Array.isArray(domains) && domains.length === 0, 'Public staging has custom domains');
    if (requireRestorable) {
      const { schedules } = await request(endpoint + '/schedules');
      require(Array.isArray(schedules) && schedules.length === 0, 'Public staging has scheduled triggers');
    }
  }
  async function isolation() {
    await exposure();
    if (requireRestorable) await assertPublicStageRoutes(account, path => envelope(api + path));
  }
  const identity = await request('/d1/database/' + db);
  require(identity.uuid === db && identity.name === 'dl-leads-staging', 'Unexpected public staging database');
  await isolation();
  const prior = await request(endpoint + '/versions/' + previous);
  require(prior.id === previous && prior.resources?.bindings?.some(value => value.name === 'DB'
    && value.type === 'd1' && (value.database_id ?? value.id) === db), 'Unexpected previous staging database');
  let restorable = false;
  try { assertPreviewVersion(prior, previous); restorable = true; } catch { /* Legacy bootstrap is never restored. */ }
  require(restorable || !requireRestorable, 'Retained staging requires a verified isolated rollback version');
  const original = await serving(previous, undefined, previous, restorable);
  if (restorable) await verifyDisplay(fetcher);
  const code = new Uint8Array(bytes);
  const digest = createHash('sha256').update(code).digest('hex');
  const form = new FormData();
  form.set('metadata', JSON.stringify({ main_module: 'index.js', compatibility_date: date,
    compatibility_flags: [], bindings, keep_bindings: [], annotations: { 'workers/message': source } }));
  form.set('index.js', new Blob([code], { type: 'application/javascript+module' }), 'index.js');
  if (requireRestorable) await beforeActivate();
  const { id: candidate } = await request(endpoint + '/versions?bindings_inherit=strict', form);
  require(uuid(candidate) && candidate !== previous, 'Invalid staging candidate');
  assertPreviewVersion(await request(endpoint + '/versions/' + candidate), candidate);
  await isolation();
  await serving(previous, original, candidate);
  await beforeActivate();
  async function deploy(version, message) {
    const { id } = await request(endpoint + '/deployments', JSON.stringify({ strategy: 'percentage',
      versions: [{ version_id: version, percentage: 100 }], annotations: { 'workers/message': message } }));
    require(uuid(id), 'Invalid public staging deployment');
    return id;
  }
  async function verifyServing(version, deployment) {
    await serving(version, deployment, candidate);
    assertPreviewVersion(await request(endpoint + '/versions/' + version), version);
    await isolation();
    await verifyDisplay(fetcher);
    await serving(version, deployment, candidate);
  }
  const deployment = await deploy(candidate, source);
  try {
    await verifyServing(candidate, deployment);
  } catch (error) {
    if (!restorable) throw error;
    // Confirm ownership of the failed rollout and revalidate the isolated predecessor.
    await serving(candidate, deployment);
    assertPreviewVersion(await request(endpoint + '/versions/' + previous), previous);
    await isolation();
    await serving(candidate, deployment);
    const rollback = await deploy(previous, 'Rollback ' + source);
    await verifyServing(previous, rollback);
    throw new Error('Public staging postcheck failed. Previous isolated version restored and verified: '
      + previous + ' in deployment ' + rollback + '.');
  }
  return { source, digest, previous, version: candidate, deployment };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { PUBLIC_STAGE_PREVIOUS: previous, GITHUB_SHA: source, CLOUDFLARE_ACCOUNT_ID: account,
    CLOUDFLARE_API_TOKEN: token, RELEASE_TARGET: target } = process.env;
  require(target === 'staging', 'Public preview requires a separate staging-only release');
  const result = await stagePublicPreview({ previous, source, account, token,
    bytes: readFileSync('dist/apps/tenant-site-worker/index.js') });
  console.log('Public staging metadata verified:', JSON.stringify(result));
}
