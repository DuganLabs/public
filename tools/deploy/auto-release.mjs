import { readFileSync, mkdirSync, appendFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { digest, publish, receipt, review } from './release-receipt.mjs';
import { greenputProduction, poolPaths, poolMetadata, metadataRows } from './pool-schema.mjs';
import { productionPoolProof } from './production-schema.mjs';
import { account as schemaAccount } from './schema-rehearsal.mjs';

const repo = 'DuganLabs/public';
const owner = 23459839;
const sha = /^[a-f0-9]{40}$/;
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const paths = { 'CI': '.github/workflows/ci.yml', 'GreenPut (apps/greenput-platform)': '.github/workflows/greenput.yml' };
const workerTargets = new Set(['gp-tenant-site','greenput-api']);
const rootTargets = new Set(['gp-tenant-site','gp-tenant-site-staging']);
const apiBase = 'apps/greenput-platform/workspace/';
const prBrowserSelector = apiBase + 'scripts/ci/e2e-scope.mjs';
const releaseGit = args => execFileSync('git', args, { encoding: 'utf8', timeout: 30_000, stdio: ['ignore', 'pipe', 'ignore'] });
function check(ok, message) { if (!ok) throw new Error(message); }

export function autoContext(env, event = JSON.parse(readFileSync(env.GITHUB_EVENT_PATH, 'utf8'))) {
  const run = event.workflow_run;
  check(run?.status === 'completed' && run.conclusion === 'success', 'Source checks failed or incomplete');
  const root = event.workflow?.path === paths.CI;
  check(!root || run.head_sha === env.GITHUB_SHA, 'Main advanced. Use the current successful main build.');
  check(env.GITHUB_EVENT_NAME === 'workflow_run' && env.GITHUB_REF === 'refs/heads/main'
    && env.GITHUB_REPOSITORY === repo && event.action === 'completed' && run?.event === 'push'
    && run.head_branch === 'main' && run.head_repository?.full_name === repo && event.repository?.full_name === repo
    && run.actor?.id === owner && run.run_attempt === 1 && run.status === 'completed' && run.conclusion === 'success'
    && Object.values(paths).includes(event.workflow?.path) && (!run.name || paths[run.name] === event.workflow.path)
    && (!run.path || run.path === event.workflow.path) && sha.test(run.head_sha) && Number.isSafeInteger(run.id) && run.id > 0
    && sha.test(env.GITHUB_SHA), 'Expected current, successful owner main push');
  return { source: run.head_sha, run: String(run.id), root };
}

// A known safe code-only allowlist. New/changed schemas, configuration, provider
// authorization and unknown build inputs stay held, not silently treated as code.
const operational = /(?:^|\/)(?:migrations?|seeds?|schema|wrangler[^/]*|deploy[^/]*|\.env[^/]*|package(?:-lock)?\.json|pnpm-lock\.yaml|project\.json|tsconfig[^/]*|vite\.config[^/]*)(?:\/|\.|$)/i;
const sensitive = /(?:^|[\/_.-])(?:auth|passkeys?|sessions?|permissions?|grants?|oauth|provider|payments?|billing|stripe|lead-fees?|lead-meter|usage-balance|twilio|plaid|webhooks?|secrets?|retention|revocation|configs?|flags?|routes?|routing|router|hostnames?|origins?|redirects?|csp|login|signin|signup|onboarding|invites?|policy|access|consent|identity)(?:[\/_.-]|$)/i;
const code = /\.(?:[cm]?[jt]sx?|css|html|svg|json|webmanifest)$/i;
// Existing ordinary browser view modules, not route registration or server
// handlers. Their enclosing `routes/` directory alone is not a security change.
const ordinaryPlatformView = /^apps\/platform\/src\/routes\/(?:activity\/activity|chat\/(?:chat|chat-list)|customers\/(?:customers|customer-detail)|dashboard\/dashboard|inventory\/inventory|reports\/reports|jobs\/jobs|opportunities\/opportunities|estimates\/estimates|shared\/field|not-found\/not-found)\.(?:ts|css|html)$/;
const sharedPhone = new Set(['libs/basenative/src/phone-input.js', 'apps/basenative-framework/workspace/packages/runtime/src/shared/phone-input.js']);
const sharedAppearance = /^libs\/basenative\/src\/(?:appearance|components|danger|escape|icons|icon-reference|liquid-glass|native-controls|picker|standalone-appearance|temporal-picker)\.js$|^libs\/basenative\/src\/record-detail\.css$/;
const evidence = /(?:^|\/)(?:test|tests|docs|pm)(?:\/|$)|\.(?:spec|test)\.[cm]?[jt]sx?$/i;
const waitlistPhotos = 'services/tenant-site/tenants/greenput/photos.json';
const maxPhotoBytes = 239_999;
const maxPhotoManifestBytes = 2 * (4 * Math.ceil(maxPhotoBytes / 3) + 80);

function tenantBrowserEvidence(path) {
  // The nested Playwright configurations alone consume these exact fixtures.
  // Keep source, browser configuration, and other build inputs in scope.
  if (!path.startsWith(apiBase)) return false;
  const relative = path.slice(apiBase.length);
  return relative === 'e2e/responsive/tenant-env.ts'
    || relative === 'scripts/e2e/tenant-dev.sh'
    || /^e2e\/responsive\/(?:tenant|marketing)-visual\.spec\.ts-snapshots\/[a-z0-9][a-z0-9-]*-(?:320|768|1280)-(?:light|dark)-chromium-linux\.png$/.test(relative);
}

// Portfolio inputs and the post-promotion evidence recorder are outside the
// nested API and Pages builds. Match the verified paths individually.
const greenputPortfolioEvidence = new Set([
  'libs/pm/src/intelligence.js',
  'libs/pm/test/portfolio.test.mjs',
  'tools/experience/history.test.mjs',
  'tools/experience/record.mjs',
  'tools/experience/regressions.mjs',
]);

// The nested targets may reuse an older artifact across known independent inputs.
function independentGreenPutPath(path) {
  return greenputPortfolioEvidence.has(path)
    || /^(?:docs|standards)\/(?:[a-z0-9_-]+\/)*[a-z0-9][a-z0-9_.-]*\.md$/.test(path)
    || /^services\/tenant-site\/test\/[a-z0-9_-]+\.test\.mjs$/.test(path)
    || /^services\/tenant-site\/src\/(?:overview|workspaces)\.js$/.test(path)
    || /^libs\/greenput\/src\/(?:reader-interface|project-page)\.js$/.test(path);
}

export function automaticMainSafety({ target, source, main, git = releaseGit }) {
  if (!['gp-tenant-site', 'greenput-api', 'greenput-app'].includes(target)
    || typeof source !== 'string' || typeof main !== 'string' || !sha.test(source) || !sha.test(main)) return false;
  if (source === main) return true;
  if (target === 'gp-tenant-site') return false;
  try {
    git(['merge-base', '--is-ancestor', source, main]);
    // Inspect first-parent changes, including an edit later reverted. Rename
    // detection is off so a move out of a shared input still blocks reuse.
    const paths = git(['log', '--first-parent', '--diff-merges=first-parent', '--format=', '--name-only',
      '--no-renames', '-z', source + '..' + main]).split('\0').filter(Boolean);
    return paths.every(independentGreenPutPath);
  } catch { return false; }
}

// Accept only the two GreenPut showcase stills in the existing immutable
// media URL format. Canonical JSON rejects duplicate and extra fields.
function validWaitlistPhotos(raw) {
  if (typeof raw !== 'string' || Buffer.byteLength(raw) > maxPhotoManifestBytes) return false;
  let photos;
  try { photos = JSON.parse(raw); } catch { return false; }
  if (!photos || Array.isArray(photos) || typeof photos !== 'object'
    || JSON.stringify(photos, null, 2) + '\n' !== raw) return false;
  const entries = Object.entries(photos);
  if (entries.length !== 2) return false;
  const roles = new Set();
  for (const [path, base64] of entries) {
    const match = /^\/_bn\/media\/(business|customer)-([a-f0-9]{16})\.webp$/.exec(path);
    if (!match || typeof base64 !== 'string') return false;
    const [, role, hash] = match;
    const bytes = Buffer.from(base64, 'base64');
    const chunkSize = bytes.length >= 20 ? bytes.readUInt32LE(16) : 0;
    // Plain, single-chunk VP8 keyframe. No animation, EXIF, XMP, or trailers.
    if (bytes.length < 30 || bytes.length > maxPhotoBytes || bytes.toString('base64') !== base64
      || bytes.toString('latin1', 0, 4) !== 'RIFF' || bytes.readUInt32LE(4) !== bytes.length - 8
      || bytes.toString('latin1', 8, 16) !== 'WEBPVP8 '
      || chunkSize < 10 || chunkSize + (chunkSize % 2) + 20 !== bytes.length
      || (chunkSize % 2 && bytes.at(-1) !== 0)
      || (bytes[20] & 1) || bytes.subarray(23, 26).toString('hex') !== '9d012a'
      || (bytes.readUInt16LE(26) & 0x3fff) !== 1440 || (bytes.readUInt16LE(28) & 0x3fff) !== 960
      || !createHash('sha256').update(bytes).digest('hex').startsWith(hash)) return false;
    roles.add(role);
  }
  return roles.size === 2;
}

function exactWaitlistPhotos(source, git) {
  if (!sha.test(source)) return;
  const entry = git(['ls-tree', '--format=%(objectmode) %(objecttype) %(objectname)', source, '--', waitlistPhotos]).trim();
  const blob = /^100644 blob ([a-f0-9]{40})$/.exec(entry)?.[1];
  if (!blob) return;
  const size = Number(git(['cat-file', '-s', blob]));
  if (!Number.isSafeInteger(size) || size < 1 || size > maxPhotoManifestBytes) return;
  return git(['cat-file', 'blob', blob]);
}

export function eligible(target, files, manifest) {
  check(['gp-tenant-site','greenput-api','greenput-app'].includes(target) && Array.isArray(files), 'Unknown release target');
  let changed = false;
  for (const file of files) {
    if (typeof file !== 'string' || !file || file.includes('\\') || file.startsWith('/')) return 'hold';
    // Shared by recovery, signup and contact validation, including Worker consumers.
    if (sharedPhone.has(file)) { changed = true; continue; }
    if (file === prBrowserSelector || tenantBrowserEvidence(file) || evidence.test(file) || /\.md$/i.test(file)) continue;
    if (target === 'gp-tenant-site' && file === waitlistPhotos && validWaitlistPhotos(manifest)) {
      changed = true;
      continue;
    }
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
        if (target === 'greenput-app' && sharedAppearance.test(file)) {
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

// workflow_run omits the triggering push's before SHA. A first-parent diff
// alone would miss earlier commits in a batch. Narrow only a confirmed main
// ref update, never the cumulative serving diff of an affected product.
function controlFile(file) {
  return /^\.github\/workflows\/[^/]+\.ya?ml$/.test(file)
    || file === prBrowserSelector || file === apiBase + 'scripts/ci/e2e-scope.test.mjs'
    || file === '.nxignore' || file === 'apps/basenative-framework/project.json'
    || file === 'tools/ci/platform-cache-proof.mjs'
    || file === 'tools/deploy/marketing-assets.mjs' || file === 'tools/deploy/verify-marketing.mjs'
    // The loopback harness and its SQLite test shim never enter a Worker bundle.
    || file === '.codex/environments/environment.toml' || file === 'services/leads/test/_d1.mjs'
    || /^services\/tenant-site\/(?:README\.md|test\/(?:local-replica-browser|local\/(?:cli|offline|rows|server))\.mjs)$/.test(file)
    || /^tools\/deploy\/(?:(?:auto-release|promote|promote-worker|verify-greenput-tenant|public-stage-candidate|release-receipt|pool-schema|production-schema)\.mjs|release_archive\.py)$/.test(file)
    || /^tools\/deploy\/test\/[^/]+\.(?:test\.mjs|py)$/.test(file)
    || /^(?:(?:docs|standards)\/.*\.md|AGENTS\.md|(?:apps\/[^/]+\/(?:workspace\/)?)?README\.md)$/.test(file)
    || /^(?:libs\/(?:basenative|greenput|pm)|services\/tenant-site)\/test\/[^/]+\.test\.mjs$/.test(file);
}

export async function controlOnlyBase(source, git, gh) {
  try {
    if (!sha.test(source)) return;
    const [head, before] = git(['rev-parse', source, source + '^1']).trim().split('\n');
    if (head !== source || !sha.test(before) || before === source) return;
    const files = git(['diff', '--name-only', '--no-renames', '-z', before, source]).split('\0').filter(Boolean);
    if (!files.length || !files.every(controlFile)) return;
    const activity = await gh('activity?ref=refs%2Fheads%2Fmain&per_page=100');
    const updates = activity.filter(a => a.ref === 'refs/heads/main' && a.after === source);
    if (updates.length === 1 && updates[0].before === before && updates[0].actor?.id === owner
        && ['pr_merge', 'push'].includes(updates[0].activity_type)) return before;
  } catch { /* Missing history or activity retains normal scope and holds. */ }
}

// Pin only supported archives. In particular, a generic dist or a preview
// alone is never evidence of a tenant production build.
export function releasePlan(context, pool, controlBase) {
  const { root, source, run } = context;
  check(Array.isArray(pool.artifacts) && pool.artifacts.length === pool.total_count, 'Incomplete artifact inventory');
  const dist = 'dist-' + source, proof = 'tenant-product-review-' + source + '-1';
  const stage = 'public-stage-' + source, game = 't4bs-review-' + source + '-1';
  const labels = root ? [stage, dist, proof, game] : ['worker-bundle', 'platform-dist', 'marketing-worker-bundle'];
  check(!pool.artifacts.some(a => /^(?:public-stage-|dist-|tenant-product-review-|t4bs-review-|worker-bundle$|platform-dist$|marketing-worker-bundle$)/.test(a.name)
    && !labels.includes(a.name)), 'Unexpected release artifact scope');
  const artifacts = {};
  for (const name of labels) {
    const matches = pool.artifacts.filter(a => a.name === name);
    if (!matches.length) continue;
    const a = matches[0], build = a.workflow_run;
    check(matches.length === 1 && Number.isSafeInteger(a.id) && a.id > 0 && a.expired === false &&
      a.size_in_bytes > 0 && a.size_in_bytes < 100 * 1024 ** 2 && /^sha256:[a-f0-9]{64}$/.test(a.digest) &&
      build?.id === Number(run) && build.head_sha === source && build.head_branch === 'main',
    'Invalid, ambiguous, expired or out-of-scope release artifact');
    artifacts[name] = { id: a.id, sha256: a.digest.slice(7), expires: a.expires_at };
  }
  if (artifacts[proof] && !artifacts[dist]) throw new Error('Tenant proof has no matching archive');
  const targets = {};
  if (controlBase) return { source, run, artifacts, targets, controlBase };
  for (const target of root ? ['gp-tenant-site'] : ['greenput-api', 'greenput-app']) {
    const archive = retainedArtifact(context, target, pool.artifacts);
    if (archive) targets[target] = { archive, status: 'queued', reason: 'Awaiting environment gate, serving pin and changed-input checks.' };
  }
  if (artifacts[game]) targets.t4bs = { status: 'manual', reason: 'Owner dispatch requires the reviewed tree and any co-selected Worker pin.' };
  if (artifacts[dist] && !targets['gp-tenant-site']) targets.dist = { status: 'manual', reason: 'Generic archive only. Reconcile scope and proof before any owner dispatch.' };
  if (artifacts['marketing-worker-bundle']) targets['greenput-marketing'] = { status: 'retained', reason: 'No automatic selection. Owner dispatch only after marketing input and serving checks.' };
  return { source, run, artifacts, targets };
}

export function admission(plan, mode, expected) {
  const fingerprint = digest(plan);
  const production = ['gp-tenant-site','greenput-api','greenput-app'].some(t => plan.targets[t]?.status === 'queued');
  if (mode !== 'ready') {
    check(expected === fingerprint, 'Artifact digest, identity or scope changed after queue admission');
    check(mode === 'production' && production, 'Target outside the queued scope');
  }
  return { fingerprint, production };
}

// A client-only build must not promote older, unrelated API changes simply
// because the build also retained a Worker bundle. Compare the delta from
// serving Pages, not the lifetime of the independently deployed Worker.
function presentationOnly(files) {
  // The Jobs, portal and other views can also call API mutations.
  // Only shared appearance assets can be independent of application contracts.
  return files.some(file => sharedAppearance.test(file))
    && files.every(file => file === prBrowserSelector || tenantBrowserEvidence(file)
      || sharedAppearance.test(file) || evidence.test(file) || file.endsWith('.md'));
}

export async function runAutomatic({ context, mode, artifact, pin, changes, current, health, release, evidence, ancestor, schema, readWaitlistPhotos }) {
  check(mode === 'production', 'Unknown release mode');
  const result = [];
  const targets = context.root ? ['gp-tenant-site'] : ['greenput-api','greenput-app'];
  let client, servingApi, proof;
  // Both product selection and the client's API compatibility check must see
  // the same evidence. An unverified receipt leaves the original holds intact.
  const inputs = async (from, item) => {
    const files = await changes(from);
    if (context.root || !schema || !poolPaths.every(path => files.includes(path))) return files;
    // A modification or removal is not the additive pair that was applied.
    if (!sha.test(from) || execFileSync('git', ['ls-tree','--name-only',from,'--',...poolPaths]).length) return files;
    proof ??= Promise.resolve().then(() => schema(servingApi)).catch(() => null);
    const applied = await proof;
    if (!applied) return files;
    item.appliedSchema = applied;
    return files.filter(path => !poolPaths.includes(path));
  };
  for (const target of targets) {
    const item = { ...evidence?.[target], status: 'failed', phase: 'Current source check', smoke: 'not run',
      reason: 'Could not confirm that this build is still current.', next: 'Use the newest successful main build.' };
    if (evidence) evidence[target] = item;
    const finish = (status, reason, next) => {
      result.push({ target, status });
      Object.assign(item, { status: status.startsWith('hold') || status.startsWith('held') ? 'held' : status, reason, next });
    };
    const stale = () => {
      item.phase = 'Current source check';
      finish('held: main advanced', 'Main advanced.', 'Use the newest successful main build.');
    };
    if (!await current(target)) { stale(); break; }
    Object.assign(item, { phase: 'Serving pin', reason: 'Could not verify the serving source or version.',
      next: 'Check the active deployment and its source annotation.' });
    const active = await pin(target);
    if (target === 'greenput-api') servingApi = active;
    item.previous = active.previous;
    if (sha.test(active.source)) item.from = active.source;
    if (active.source === context.source) { finish('unchanged', 'Source already serving. No new activation.'); continue; }
    Object.assign(item, { phase: 'Changed inputs', reason: 'Could not compare this build with the serving source.',
      next: 'Inspect the cumulative source diff and serving revision.' });
    const files = await inputs(active.source, item);
    if (target === 'greenput-api' && ancestor) {
      const app = await pin('greenput-app');
      check(await ancestor(app.source, context.source), 'Serving app is newer than or unrelated to this build');
      if (app.source !== context.source && await ancestor(active.source, app.source)
          && presentationOnly(await changes(app.source))) {
        client = { app, api: active };
        finish('unchanged', 'Only presentation inputs changed since the serving app. Keep the existing API.');
        continue;
      }
    }
    let manifest;
    if (target === 'gp-tenant-site' && files.includes(waitlistPhotos) && readWaitlistPhotos) {
      try { manifest = await readWaitlistPhotos(context.source); }
      catch { /* The file remains outside the code allowlist. */ }
    }
    const status = eligible(target, files, manifest);
    if (status === 'hold') {
      item.inputs = files.filter(file => eligible(target, [file], manifest) === 'hold')
        .map(file => /^[a-zA-Z0-9._/@-]+$/.test(file) ? file : '(see source diff)');
      item.categories = [...new Set(item.inputs.map(file => operational.test(file) ? 'operational'
        : sensitive.test(file) ? 'sensitive' : 'outside code allowlist'))];
      finish(status, item.categories.join(', ') + ' inputs need release review.', review);
      continue;
    }
    if (status === 'unchanged') { finish(status, 'No applicable changes since the serving source.'); continue; }
    Object.assign(item, { phase: 'Artifact selection', reason: 'Could not select the build archive.',
      next: 'Check the exact build run for the target archive and its required proof.' });
    const archive = await artifact(target);
    if (!archive) { finish('held: eligible source has no verified artifact', 'Missing exact archive or proof.', item.next); continue; }
    item.archive = archive;
    if (target === 'greenput-app') {
      Object.assign(item, { phase: 'API compatibility', reason: 'Could not verify a healthy, compatible serving API.',
        next: 'Verify the API release and health before releasing the app.' });
      const api = await pin('greenput-api');
      if (client) {
        check(client.app.previous === active.previous && client.app.source === active.source
          && client.api.previous === api.previous && client.api.source === api.source
          && presentationOnly(files), 'Serving app or API changed during presentation release');
      } else if (api.source !== context.source && eligible('greenput-api', await inputs(api.source, item)) !== 'unchanged') {
        finish('held: API not compatible with this revision', 'The serving API is incompatible with this revision.', item.next); continue;
      }
      await health();
    }
    Object.assign(item, { phase: 'Current source check', reason: 'Could not confirm that this build is still current.',
      next: 'Use the newest successful main build.' });
    if (!await current(target)) { stale(); break; }
    Object.assign(item, { phase: 'Promotion', reason: 'A verified serving receipt is missing.', smoke: 'unconfirmed',
      next: 'Check the active deployment and any rollback before retrying.' });
    const proof = await release({ target, previous: active.previous, archive });
    if (evidence) {
      check(proof?.status === 'verified' && uuid.test(proof.version) && proof.version !== active.previous &&
        uuid.test(proof.deployment), 'Missing serving verification');
      Object.assign(item, proof);
    }
    Object.assign(item, { phase: 'Serving verification', smoke: 'passed' });
    finish('verified', 'Serving identity and postchecks passed.');
  }
  return result;
}

async function automatic(mode, env, event, record) {
  const context = autoContext(env, event);
  const { source, run } = context;
  const control = env.GITHUB_SHA;
  if (source !== control) record.control = control;
  const { GH_TOKEN, CLOUDFLARE_API_TOKEN: token, CLOUDFLARE_ACCOUNT_ID: account } = env;
  check(GH_TOKEN?.trim(), 'Missing build metadata access');
  async function json(url, credential, sql) {
    try {
      const response = await fetch(url, { headers: { Authorization: 'Bearer ' + credential, Accept: 'application/json',
        ...(sql ? { 'Content-Type':'application/json' } : {}) },
        ...(sql ? { method:'POST', body:JSON.stringify({ sql }) } : {}),
        redirect: 'error', signal: AbortSignal.timeout(20000) });
      if (response.ok) return await response.json();
    } catch { /* Do not disclose provider responses or credentials. */ }
    throw new Error('Release metadata unavailable');
  }
  const gh = path => json('https://api.github.com/repos/' + repo + '/' + path, GH_TOKEN);
  const cf = async (path, sql) => {
    const r = await json('https://api.cloudflare.com/client/v4/accounts/' + account + path, token, sql);
    check(r.success === true && r.result && !r.errors?.length, 'Cloudflare metadata unavailable'); return r.result;
  };
  const pool = await gh('actions/runs/' + run + '/artifacts?per_page=100');
  const git = releaseGit;
  const current = async target => {
    if ((mode === 'production' || source !== control) && git(['rev-parse', 'HEAD']).trim() !== control) return false;
    if ((await gh('git/ref/heads/main')).object?.sha !== control) return false;
    return automaticMainSafety({ target, source, main: control, git });
  };
  const plan = releasePlan(context, pool, await controlOnlyBase(source, git, gh));
  record.artifacts = plan.artifacts;
  record.targets = {};
  for (const [target, item] of Object.entries(plan.targets)) {
    const outcome = { ...item, phase: 'Artifact selection', smoke: 'not run' };
    if (item.status === 'queued') {
      outcome.phase = 'Queue admission';
      outcome.next = 'Open the auto-promote job to check its queue or environment approval.';
      if (mode === 'production') {
        outcome.status = 'not attempted';
        outcome.reason = 'This build was queued, but this target did not start.';
        outcome.next = 'Resolve the release-level or earlier target result before retrying.';
      }
    }
    record.targets[target] = outcome;
  }
  const queue = admission(plan, mode, env.RELEASE_FINGERPRINT);
  if (plan.controlBase) record.controlBase = plan.controlBase;
  record.fingerprint = queue.fingerprint;
  if (mode === 'ready') {
    // The current proof admits the same independent inputs for both nested targets.
    check(await current(context.root ? 'gp-tenant-site' : 'greenput-api'),
      'Main advanced. Use the current successful main build.');
    for (const [key, value] of Object.entries(queue)) appendFileSync(env.GITHUB_OUTPUT, key + '=' + value + '\n');
    record.status = queue.production ? 'queued' : Object.values(plan.targets).some(t => t.status === 'manual') ? 'held' : 'no-op';
    record.reason = record.status === 'queued' ? 'Awaiting scoped checks and any required environment approval. No release yet.'
      : record.status === 'held' ? 'Only manual review targets are retained. Obtain scoped approval before promotion.'
      : plan.controlBase ? 'Only release controls, documentation or tests changed. No product target selected.'
      : Object.keys(plan.targets).length ? 'Artifacts retained for owner dispatch. No automatic target selected.'
      : 'No supported release artifacts. Check the build’s affected targets and retained artifacts.';
    return;
  }
  check(token?.trim() && /^[a-f0-9]{32}$/.test(account), 'Missing release configuration');
  const artifact = async target => plan.targets[target]?.archive;
  const pin = async target => {
    if (workerTargets.has(target)) {
      const base = '/workers/scripts/' + target;
      const { deployments } = await cf(base + '/deployments');
      const active = deployments?.[0]?.versions;
      check(active?.length === 1 && active[0].percentage === 100 && uuid.test(active[0].version_id), 'Unverified serving Worker');
      const previous = active[0].version_id;
      const latest = (await cf(base + '/versions')).items?.[0]?.id;
      check(latest === previous, 'Worker has an unreviewed version');
      const detail = await cf(base + '/versions/' + previous);
      const deployedSource = detail.annotations?.['workers/message'];
      check(detail.id === previous && sha.test(deployedSource ?? ''), 'Unverified serving Worker source');
      const db = detail.resources?.bindings?.filter(b => b.name === 'DB');
      return { previous, source: deployedSource, database: db?.length === 1 && db[0].type === 'd1' ? db[0].id : undefined };
    }
    check(target === 'greenput-app', 'Unexpected Pages project');
    const p = await cf('/pages/projects/' + target);
    const a = p.canonical_deployment;
    const deployedSource = a?.deployment_trigger?.metadata?.commit_hash;
    check(p.name === target && a?.environment === 'production' && a.latest_stage?.status === 'success'
      && uuid.test(a.id) && sha.test(deployedSource ?? ''), 'Unverified serving Pages source');
    return { previous: a.id, source: deployedSource };
  };
  const ancestor = async (from, to) => {
    try { git(['merge-base','--is-ancestor',from,to]); return true; } catch { return false; }
  };
  const changes = async from => {
    check(sha.test(from ?? ''), 'Missing verified serving source');
    check(await ancestor(from, source), 'Serving source is not an ancestor');
    return git(['diff','--name-only','--no-renames','-z',from,source]).split('\0').filter(Boolean);
  };
  const schema = async api => {
    check(account === schemaAccount && api.database === greenputProduction.id, 'Wrong production store');
    return productionPoolProof({ source, gh, ancestor,
      query: async sql => {
        check(poolMetadata.includes(sql), 'Expected schema metadata only');
        return metadataRows(await cf('/d1/database/' + greenputProduction.id + '/query', sql));
      },
    });
  };
  const health = async () => {
    const r = await fetch('https://api.greenput.com/api/health', { redirect: 'error', signal: AbortSignal.timeout(10000) });
    const body = (await r.json()).data;
    check(r.ok && body?.status === 'ok' && body.db === 'ok', 'API health check failed');
  };
  const release = async ({ target, previous, archive }) => {
    const temp = join(env.RUNNER_TEMP, 'auto-' + target);
    mkdirSync(temp);
    const child = { ...env, TARGET: target, SOURCE: source, RUN_ID: run, ARCHIVE: archive, PREVIOUS: previous, RUNNER_TEMP: temp };
    const item = record.targets[target];
    Object.assign(item, { phase: 'Archive verification', reason: 'The exact retained artifact could not be verified.', smoke: 'not run',
      next: 'Inspect the archive verification step and the selected build receipt.' });
    execFileSync('python3',['-I','-B','tools/deploy/release_archive.py'],{ env: child, stdio:'inherit', timeout:180000 });
    Object.assign(item, { phase: 'Current source check', reason: 'Could not confirm that this build is still current.',
      next: 'Use the newest successful main build.' });
    const active = await pin(target);
    check(active.previous === previous && active.source === item.from && await ancestor(active.source, source),
      'Serving source or version changed after artifact verification');
    check(await current(target), 'Main advanced after artifact verification');
    Object.assign(item, { phase: 'Promotion and smoke checks', reason: 'A verified serving receipt is missing.', smoke: 'unconfirmed',
      next: 'Check the active deployment and any rollback before retrying.' });
    execFileSync(process.execPath,['tools/deploy/promote.mjs'],{ env: child, stdio:'inherit', timeout:600000 });
    return JSON.parse(readFileSync(join(temp, 'serving.json'), 'utf8'));
  };
  await runAutomatic({ context, mode, artifact, pin, changes, current, health, release, ancestor, schema,
    readWaitlistPhotos: head => exactWaitlistPhotos(head, git), evidence: record.targets });
  const outcomes = Object.values(record.targets);
  record.status = outcomes.some(t => t.status === 'held' || t.status === 'manual') ? 'held'
    : outcomes.some(t => t.status === 'verified') ? 'verified' : 'no-op';
  record.reason = record.status === 'held' ? 'Release held. Resolve the target reasons below before retrying.'
    : record.status === 'verified' ? 'Only targets with a serving receipt were promoted.' : 'No new activation.';
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const env = process.env, mode = process.argv[2];
  if (mode === 'verify-main') {
    const [target, source, main] = process.argv.slice(3);
    check(process.argv.length === 6 && releaseGit(['rev-parse', 'HEAD']).trim() === main
      && automaticMainSafety({ target, source, main }), 'Main advanced without verified target isolation');
    process.exit(0);
  }
  const event = JSON.parse(readFileSync(env.GITHUB_EVENT_PATH, 'utf8'));
  const build = event.workflow_run;
  const record = receipt(env, { source: build.head_sha, run: String(build.id) }, mode, build.head_commit?.message);
  record.buildAttempt = build.run_attempt;
  try {
    await automatic(mode, env, event, record);
  } catch (error) {
    if (/^(Source checks|Main advanced|Expected current|Missing release|Unexpected release|Release metadata|Invalid, ambiguous|Artifact digest|Target outside|Tenant proof|Incomplete artifact)/.test(error.message)) {
      record.reason = error.message;
    }
    throw error;
  } finally {
    publish(record, env);
  }
}
