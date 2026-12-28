import { readFileSync, mkdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { assertPreviewVersion } from './stage-public-preview.mjs';

const repo = 'DuganLabs/public';
const owner = 23459839;
const sha = /^[a-f0-9]{40}$/;
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const paths = { 'CI': '.github/workflows/ci.yml', 'GreenPut (apps/greenput-platform)': '.github/workflows/greenput.yml' };
const workerTargets = new Set(['gp-tenant-site','gp-tenant-site-staging','greenput-api']);
const rootTargets = new Set(['gp-tenant-site','gp-tenant-site-staging']);
const apiBase = 'apps/greenput-platform/workspace/';
function check(ok, message) { if (!ok) throw new Error(message); }

export function autoContext(env, event = JSON.parse(readFileSync(env.GITHUB_EVENT_PATH, 'utf8'))) {
  const run = event.workflow_run;
  check(env.GITHUB_EVENT_NAME === 'workflow_run' && env.GITHUB_REF === 'refs/heads/main'
    && env.GITHUB_REPOSITORY === repo && event.action === 'completed' && run?.event === 'push'
    && run.head_branch === 'main' && run.head_repository?.full_name === repo && event.repository?.full_name === repo
    && run.actor?.id === owner && run.run_attempt === 1 && run.status === 'completed' && run.conclusion === 'success'
    && Object.values(paths).includes(event.workflow?.path) && (!run.path || run.path === event.workflow.path) && sha.test(run.head_sha) && Number.isSafeInteger(run.id)
    && run.head_sha === env.GITHUB_SHA, 'Expected current, successful owner main push');
  return { source: run.head_sha, run: String(run.id), root: event.workflow.path === paths.CI };
}

// A known safe code-only allowlist. New/changed schemas, configuration, provider
// authorization and unknown build inputs stay held, not silently treated as code.
const operational = /(?:^|\/)(?:migrations?|seeds?|schema|wrangler[^/]*|deploy[^/]*|\.env[^/]*|package(?:-lock)?\.json|pnpm-lock\.yaml|project\.json|tsconfig[^/]*|vite\.config[^/]*)(?:\/|\.|$)/i;
const sensitive = /(?:^|[\/_.-])(?:auth|passkeys?|sessions?|permissions?|grants?|oauth|provider|payments?|billing|stripe|twilio|plaid|webhooks?|secrets?|retention|revocation|configs?|flags?|routes?|routing|router|hostnames?|origins?|redirects?|csp|login|signin|signup|onboarding|invites?|policy|access|consent|identity)(?:[\/_.-]|$)/i;
const code = /\.(?:[cm]?[jt]sx?|css|html|svg|json|webmanifest)$/i;
// Existing ordinary browser view modules, not route registration or server
// handlers. Their enclosing `routes/` directory alone is not a security change.
const ordinaryPlatformView = /^apps\/platform\/src\/routes\/(?:activity\/activity|chat\/(?:chat|chat-list)|customers\/(?:customers|customer-detail)|dashboard\/dashboard|inventory\/inventory|not-found\/not-found)\.(?:ts|css|html)$/;
const evidence = /(?:^|\/)(?:test|tests|docs|pm)(?:\/|$)|\.(?:spec|test)\.[cm]?[jt]sx?$/i;
export function eligible(target, files) {
  check(['gp-tenant-site','greenput-api','greenput-app'].includes(target) && Array.isArray(files), 'Unknown release target');
  let changed = false;
  for (const file of files) {
    if (typeof file !== 'string' || !file || file.includes('\\') || file.startsWith('/')) return 'hold';
    if (evidence.test(file) || /\.md$/i.test(file)) continue;
    // Root-wide build inputs and the reviewed target's build workflow require
    // separate release review, not inference from a changed runtime file.
    if (target === 'gp-tenant-site' && /^(?:package\.json|pnpm-lock\.yaml|pnpm-workspace\.yaml|nx\.json|\.nvmrc)$/.test(file)) return 'hold';
    let scope = false, allowed = false;
    if (target === 'gp-tenant-site') {
      scope = /^(?:services\/(?:tenant-site|leads)\/|libs\/(?:basenative|greenput|pm)\/|tools\/greenput\/)/.test(file)
        || /^apps\/(?!greenput-platform\/)[^/]+\/.*(?:content|manifest|brand|wrangler|deploy|schema|seed)/i.test(file);
      allowed = /^(?:services\/tenant-site\/src\/|libs\/(?:basenative|greenput)\/src\/)/.test(file);
    } else {
      if (!file.startsWith(apiBase)) {
        if (target === 'greenput-app' && /^libs\/basenative\/src\/(?:appearance|components|danger|escape|icons|icon-reference|liquid-glass|native-controls|picker|standalone-appearance|temporal-picker)\.js$|^libs\/basenative\/src\/record-detail\.css$/.test(file)) {
          changed = true;
        } else if (target === 'greenput-app' && /^(?:libs\/basenative\/scripts\/font-files\.mjs|apps\/basenative-framework\/workspace\/packages\/fonts\/)/.test(file)) return 'hold';
        continue;
      }
      const rel = file.slice(apiBase.length);
      scope = !/^apps\/(?:marketing|tenant-site|brand-assets)\//.test(rel)
        && !(target === 'greenput-api' && rel.startsWith('apps/platform/'))
        && !(target === 'greenput-app' && rel.startsWith('apps/api/'));
      allowed = rel.startsWith(target === 'greenput-api' ? 'apps/api/src/' : 'apps/platform/src/')
        || /^libs\/(?:shared|basenative)\/src\//.test(rel);
    }

    if (!scope) continue;
    const ordinaryView = target === 'greenput-app' && file.startsWith(apiBase) && ordinaryPlatformView.test(file.slice(apiBase.length));
    if (!allowed || operational.test(file) || (sensitive.test(file) && !ordinaryView) || !code.test(file)) return 'hold';
    changed = true;
  }
  return changed ? 'eligible' : 'unchanged';
}

// Dedicated stage archives contain only the compiled module. Production never
// consumes them; both JS selection and the Python verifier prefer this exact
// name only for public staging. Never guess membership of a generic archive.
export function retainedArtifact(context, target, artifacts) {
  check(context.root === rootTargets.has(target), 'Wrong artifact family');
  if (target === 'gp-tenant-site') {
    if (artifacts.some(a => a.name.startsWith('t4bs-review-'))) return null;
    const proofs=artifacts.filter(a=>a.name==='tenant-product-review-'+context.source+'-1');
    if(proofs.length!==1||proofs[0].expired||!/^sha256:[a-f0-9]{64}$/.test(proofs[0].digest)) return null;
  }
  const label = target === 'gp-tenant-site-staging' ? 'public-stage-' + context.source : context.root ? 'dist-' + context.source : target === 'greenput-api' ? 'worker-bundle' : 'platform-dist';
  const matches = artifacts.filter(a => a.name === label);
  if (matches.length !== 1 || matches[0].expired || !/^sha256:[a-f0-9]{64}$/.test(matches[0].digest)) return null;
  return matches[0].digest.slice(7);
}
export async function runAutomatic({ context, mode, artifact, pin, changes, current, health, release }) {
  check(mode === 'production' || mode === 'staging', 'Unknown release mode');
  const result = [];
  if (mode === 'staging' && !context.root) return result;
  const targets = mode === 'staging' ? ['gp-tenant-site-staging'] : context.root ? ['gp-tenant-site'] : ['greenput-api','greenput-app'];
  for (const target of targets) {
    if (!await current()) { result.push({ target, status: 'held: main advanced' }); break; }
    const active = await pin(target);
    if (active.source === context.source) { result.push({ target, status: 'unchanged' }); continue; }
    if (target !== 'gp-tenant-site-staging' || active.clean) {
      const status = eligible(target === 'gp-tenant-site-staging' ? 'gp-tenant-site' : target, await changes(active.source));
      if (status !== 'eligible') { result.push({ target, status }); continue; }
    }
    const archive = await artifact(target);
    if (!archive) { result.push({ target, status: 'held: eligible source has no verified artifact' }); continue; }
    if (target === 'greenput-app') {
      const api = await pin('greenput-api');
      if (api.source !== context.source && eligible('greenput-api', await changes(api.source)) !== 'unchanged') {
        result.push({ target, status: 'held: API not compatible with this revision' }); continue;
      }
      await health();
    }
    if (!await current()) { result.push({ target, status: 'held: main advanced' }); break; }
    await release({ target, previous: active.previous, archive });
    result.push({ target, status: 'verified' });
  }
  return result;
}

async function automatic(mode, env) {
  const context = autoContext(env);
  const { source, run } = context;
  const { GH_TOKEN, CLOUDFLARE_API_TOKEN: token, CLOUDFLARE_ACCOUNT_ID: account } = env;
  check(GH_TOKEN?.trim() && token?.trim() && /^[a-f0-9]{32}$/.test(account), 'Missing release configuration');
  async function json(url, credential) {
    try {
      const response = await fetch(url, { headers: { Authorization: 'Bearer ' + credential, Accept: 'application/json' }, redirect: 'error', signal: AbortSignal.timeout(20000) });
      if (response.ok) return await response.json();
    } catch { /* Do not disclose provider responses or credentials. */ }
    throw new Error('Release metadata unavailable');
  }
  const gh = path => json('https://api.github.com/repos/' + repo + '/' + path, GH_TOKEN);
  const cf = async path => {
    const r = await json('https://api.cloudflare.com/client/v4/accounts/' + account + path, token);
    check(r.success === true && r.result && !r.errors?.length, 'Cloudflare metadata unavailable'); return r.result;
  };
  const pool = await gh('actions/runs/' + run + '/artifacts?per_page=100');
  check(pool.artifacts?.length === pool.total_count, 'Incomplete artifact inventory');
  const artifact = async target => retainedArtifact(context, target, pool.artifacts);
  const pin = async target => {
    if (workerTargets.has(target)) {
      const base = '/workers/scripts/' + target;
      const active = (await cf(base + '/deployments')).deployments?.[0]?.versions;
      check(active?.length === 1 && active[0].percentage === 100 && uuid.test(active[0].version_id), 'Unverified serving Worker');
      const previous = active[0].version_id;
      check((await cf(base + '/versions')).items?.[0]?.id === previous, 'Worker has an unreviewed version');
      if (target === 'gp-tenant-site-staging') {
        const inspection = await json('https://api.cloudflare.com/client/v4/zones?account.id=' + account + '&per_page=50', token);
        check(inspection.success === true && inspection.result?.length === inspection.result_info?.total_count,
          'Incomplete staging route inventory');
        for (const zone of inspection.result) {
          check(/^[a-f0-9]{32}$/.test(zone.id), 'Invalid zone metadata');
          const routes = await json('https://api.cloudflare.com/client/v4/zones/' + zone.id + '/workers/routes', token);
          check(routes.success === true && Array.isArray(routes.result)
            && !routes.result.some(route => route.script === target), 'Public staging has zone routes');
        }
      }
      const detail = await cf(base + '/versions/' + previous);
      const deployedSource = detail.annotations?.['workers/message'];
      check(detail.id === previous && (sha.test(deployedSource ?? '') || target === 'gp-tenant-site-staging'), 'Unverified serving Worker source');
      if (target === 'gp-tenant-site-staging') {
        let clean = false;
        try { assertPreviewVersion(detail, previous); clean = sha.test(deployedSource ?? ''); } catch { /* Only the reviewed initial predecessor may be unsafe. */ }
        check(clean || previous === 'f5513ea8-b95b-4056-bcd2-18823d1a58cc', 'Unreviewed public staging predecessor');
        return { previous, source: deployedSource, clean };
      }
      return { previous, source: deployedSource };
    }
    check(target === 'greenput-app', 'Unexpected Pages project');
    const p = await cf('/pages/projects/' + target);
    const a = p.canonical_deployment;
    const deployedSource = a?.deployment_trigger?.metadata?.commit_hash;
    check(p.name === target && a?.environment === 'production' && a.latest_stage?.status === 'success'
      && uuid.test(a.id) && sha.test(deployedSource ?? ''), 'Unverified serving Pages source');
    return { previous: a.id, source: deployedSource };
  };
  const git = args => execFileSync('git', args, { encoding: 'utf8', timeout: 30000, stdio: ['ignore','pipe','ignore'] });
  const changes = async from => {
    check(sha.test(from ?? ''), 'Missing verified serving source');
    try { git(['merge-base','--is-ancestor',from,source]); } catch { throw new Error('Serving source is not an ancestor'); }
    return git(['diff','--name-only','--no-renames','-z',from,source]).split('\0').filter(Boolean);
  };
  const current = async () => git(['rev-parse','HEAD']).trim() === source && (await gh('git/ref/heads/main')).object?.sha === source;
  const health = async () => {
    const r = await fetch('https://api.greenput.com/api/health', { redirect: 'error', signal: AbortSignal.timeout(10000) });
    const body = (await r.json()).data;
    check(r.ok && body?.status === 'ok' && body.db === 'ok', 'API health check failed');
  };
  const release = async ({ target, previous, archive }) => {
    const temp = join(env.RUNNER_TEMP, 'auto-' + target);
    mkdirSync(temp);
    const child = { ...env, TARGET: target, SOURCE: source, RUN_ID: run, ARCHIVE: archive, PREVIOUS: previous, RUNNER_TEMP: temp };
    execFileSync('python3',['-I','-B','tools/deploy/release_archive.py'],{ env: child, stdio:'inherit', timeout:180000 });
    check(await current(), 'Main advanced after artifact verification');
    execFileSync(process.execPath,['tools/deploy/promote.mjs'],{ env: child, stdio:'inherit', timeout:600000 });
  };
  console.log(await runAutomatic({ context, mode, artifact, pin, changes, current, health, release }));
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await automatic(process.argv[2], process.env);
