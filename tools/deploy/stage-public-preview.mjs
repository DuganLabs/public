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

export async function stagePublicPreview({ previous, source, bytes, account, token, beforeActivate = async () => {}, fetcher = fetch }) {
  require(uuid(previous) && /^[a-f0-9]{40}$/.test(source ?? '')
    && /^[a-f0-9]{32}$/.test(account ?? '') && token?.trim() && bytes instanceof Uint8Array && bytes.length > 0,
  'Missing reviewed public staging pins or artifact');
  const base = 'https://api.cloudflare.com/client/v4/accounts/' + account;
  const endpoint = '/workers/scripts/' + worker;
  async function request(path, body) {
    const headers = { Authorization: 'Bearer ' + token, Accept: 'application/json' };
    if (typeof body === 'string') headers['Content-Type'] = 'application/json';
    try {
      const response = await fetcher(base + path, { method: body === undefined ? 'GET' : 'POST',
        headers, body, redirect: 'error', credentials: 'omit', signal: AbortSignal.timeout(20000) });
      const data = response.ok && await response.json();
      if (data?.success === true && data.result && !data.errors?.length) return data.result;
    } catch { /* Never emit provider errors or credentials. */ }
    throw new Error('Public staging metadata request failed');
  }
  async function serving(id, deployment, latest = id) {
    const { items } = await request(endpoint + '/versions');
    const { deployments } = await request(endpoint + '/deployments');
    const active = deployments?.[0];
    require(items?.[0]?.id === latest && uuid(active?.id) && (!deployment || active.id === deployment)
      && active.strategy === 'percentage' && active.versions?.length === 1
      && active.versions[0].version_id === id && active.versions[0].percentage === 100,
    'Public staging version or deployment changed');
    return active.id;
  }
  async function exposure() {
    const value = await request(endpoint + '/subdomain');
    require(value.enabled === true && value.previews_enabled === false, 'Unexpected public staging exposure');
    const domains = await request('/workers/domains?service=' + worker);
    require(Array.isArray(domains) && domains.length === 0, 'Public staging has custom domains');
  }
  const identity = await request('/d1/database/' + db);
  require(identity.uuid === db && identity.name === 'dl-leads-staging', 'Unexpected public staging database');
  await exposure();
  const original = await serving(previous);
  const prior = await request(endpoint + '/versions/' + previous);
  require(prior.id === previous && prior.resources?.bindings?.some(value => value.name === 'DB'
    && value.type === 'd1' && (value.database_id ?? value.id) === db), 'Unexpected previous staging database');
  const code = new Uint8Array(bytes);
  const digest = createHash('sha256').update(code).digest('hex');
  const form = new FormData();
  form.set('metadata', JSON.stringify({ main_module: 'index.js', compatibility_date: date,
    compatibility_flags: [], bindings, keep_bindings: [], annotations: { 'workers/message': source } }));
  form.set('index.js', new Blob([code], { type: 'application/javascript+module' }), 'index.js');
  const { id: candidate } = await request(endpoint + '/versions?bindings_inherit=strict', form);
  require(uuid(candidate) && candidate !== previous, 'Invalid staging candidate');
  assertPreviewVersion(await request(endpoint + '/versions/' + candidate), candidate);
  await exposure();
  await serving(previous, original, candidate);
  await beforeActivate();
  const deployed = await request(endpoint + '/deployments', JSON.stringify({ strategy: 'percentage',
    versions: [{ version_id: candidate, percentage: 100 }], annotations: { 'workers/message': source } }));
  require(uuid(deployed.id), 'Invalid public staging deployment');
  await serving(candidate, deployed.id);
  assertPreviewVersion(await request(endpoint + '/versions/' + candidate), candidate);
  await exposure();
  // No rollback to the old version: it may contain inherited production bindings.
  // A failed post-check is not a successful release and requires operator reconciliation.
  return { source, digest, previous, version: candidate, deployment: deployed.id };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { PUBLIC_STAGE_PREVIOUS: previous, GITHUB_SHA: source, CLOUDFLARE_ACCOUNT_ID: account,
    CLOUDFLARE_API_TOKEN: token, RELEASE_TARGET: target } = process.env;
  require(target === 'staging', 'Public preview requires a separate staging-only release');
  const result = await stagePublicPreview({ previous, source, account, token,
    bytes: readFileSync('dist/apps/tenant-site-worker/index.js') });
  console.log('Public staging metadata verified:', JSON.stringify(result));
}
