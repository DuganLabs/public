#!/usr/bin/env node
/**
 * Generate the committed DuganLabs monorepo index:
 *   repo-index/INDEX.md      slim top level (read this first; under 600 lines and 14 KB)
 *   repo-index/{apps,routes,secrets,basenative,boards}.md
 *                            sub-indexes: the detail, opened only when the task needs it
 *   repo-index/index.json    same data, machine-readable
 *   repo-index/symbols.tsv   exported functions, classes, components, CSS vars
 *
 *   node tools/repo-index/build.mjs           write the files
 *   node tools/repo-index/build.mjs --check   exit 1 if any committed copy is stale
 *
 * Extends AGENTS.md, the Nx graph, wrangler/deploy.json, and content.json.
 * Does not replace those sources. No timestamps (so --check is byte-identical).
 * Secret values are never written; only names.
 */
import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readAll as readPmBoards } from '../pm/lib.mjs';

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const ROOT = join(SCRIPT_DIR, '..', '..');
const OUT_DIR = join(ROOT, 'repo-index');
const OUT_MD = join(OUT_DIR, 'INDEX.md');
const OUT_JSON = join(OUT_DIR, 'index.json');
const OUT_TSV = join(OUT_DIR, 'symbols.tsv');
const INDEX_LINE_BUDGET = 600;
// INDEX.md is read by every agent on every task, so it is also capped in bytes
// (about 3.5k tokens). Detail belongs in the sub-indexes, not here.
const INDEX_BYTE_BUDGET = 14 * 1024;

const SKIP_DIRS = new Set([
  '.git',
  '.nx',
  '.wrangler',
  '.wrangler-dry',
  'node_modules',
  'dist',
  'coverage',
  'repo-index',
  '.agents',
]);

/** Known one-line purposes when package.json / content.json are too thin. */
const PURPOSE = {
  'coming-soon':
    'Shared landing, lead form, passkey login, and owner hub for every DuganLabs domain.',
  leads:
    'Shared dl-leads Worker + D1 lead store. No public route; reached only via the LEADS service binding.',
  basenative: 'Coming-soon site for basenative.com (BaseNative marketing).',
  'basenative-framework':
    'BaseNative design system and runtime; npm packages under @basenative/*.',
  greenput: 'Coming-soon site for greenput.com, with a private-host gate to the marketing Worker.',
  'greenput-platform':
    'GreenPut product workspace: API, platform app, marketing, tenant sites, brand assets.',
  pendingbusiness: 'Coming-soon site for pendingbusiness.com, with an APP binding to the private app.',
  'pendingbusiness-app':
    'Private PendingBusiness app, served at private.pendingbusiness.com.',
  t4bs: 'Coming-soon site for t4bs.com.',
  't4bs-game': 'T4BS word-puzzle game (Cloudflare Pages) at private.t4bs.com.',
  duganlabs: 'Coming-soon site for duganlabs.com, with a private-host gate to the legacy site Worker.',
  'duganlabs-private':
    'Legacy duganlabs.com site, now served at private.duganlabs.com.',
  'warrendugan-private':
    'Legacy warrendugan.com site, now served at private.warrendugan.com/site.',
  warrendugan: 'Coming-soon site for warrendugan.com, with a private-host gate to the legacy site.',
  warrenmd: 'Coming-soon site for warrenmd.com (games, builds, side quests).',
  boxsized: 'Coming-soon site for boxsized.com (dev notes).',
  hipowerinc:
    'Coming-soon site for hipowerinc.com, the reference GreenPut tenant (createTenant). Built on BaseNative, Grown on GreenPut (GreenPut-billed).',
  theduganhouse: 'Coming-soon site for theduganhouse.com (family hub).',
  visitnorthwood: 'Coming-soon site for visitnorthwood.com (local guide).',
  audit: 'Post-deploy Lighthouse audit (report-only).',
  'deploy-tools':
    'Deploy plan and fingerprint: CI skips a deploy when the built bundle is unchanged (tests for tools/deploy).',
  'duganlabs-pages': 'Pages assets for the legacy private.duganlabs.com site (part of duganlabs-private).',
  'duganlabs-worker': 'Worker entry for the legacy private.duganlabs.com site (part of duganlabs-private).',
};

/**
 * Where to make a change that should land on every site, or in a shared product.
 * Paths must exist or the row is dropped, so the list stays accurate as files move.
 */
const HOTSPOTS = [
  {
    area: 'Shared UI, runtime, site Worker, owner login (BaseNative)',
    path: 'libs/basenative/src',
    change: 'createSite (the site Worker), page layouts and stylesheet, brand and marks, security headers, tokens, page shell. Owner passkey login, its HTTP handlers and the private-host gate live in src/auth/ (protected path). Never imports GreenPut (ADR 0008).',
    files: [
      'libs/basenative/src/site.js',
      'libs/basenative/src/render.js',
      'libs/basenative/src/styles.js',
      'libs/basenative/src/brand.js',
      'libs/basenative/src/headers.js',
      'libs/basenative/src/auth/passkeys.js',
      'libs/basenative/src/auth/gate.js',
      'libs/basenative/src/auth/webauthn.js',
      'libs/basenative/src/auth/access.js',
      'libs/basenative/src/auth-store.js',
    ],
  },
  {
    area: 'Tenant hosting: lead flow, consent, booking, billing (GreenPut)',
    path: 'libs/greenput/src',
    change: 'createTenant (BaseNative createSite plus GreenPut), /api/lead and email subscribe, private lead form, consent version, booking links, Stripe webhook proxy, leads view, dl-leads passkey storage, content.json contract, footer credit. Lead routing changes need Warren.',
    files: [
      'libs/greenput/src/tenant.js',
      'libs/greenput/src/site.js',
      'libs/greenput/src/consent.js',
      'libs/greenput/src/content.js',
      'libs/greenput/src/leads-store.js',
      'libs/greenput/src/footer.js',
    ],
  },
  {
    area: 'Site kit shim',
    path: 'libs/coming-soon/src',
    change: 'Re-exports BaseNative and GreenPut so the 11 site Workers and libs/pm keep importing @duganlabs/coming-soon until P6. Do not add code here.',
    files: [
      'libs/coming-soon/src/index.js',
      'libs/coming-soon/src/site.js',
    ],
  },
  {
    area: 'Per-site brand and copy',
    path: 'apps/<domain>/content.json',
    change: 'Name, description, colors, OG, logo mark. Do not fork the kit; edit content.json.',
    files: [],
  },
  {
    area: 'New domain app',
    path: 'tools/scripts/new-app.mjs',
    change: 'Scaffolds apps/<name> as a GreenPut tenant (content.json tenant contract, createTenant src/index.js with the /pm board, wrangler, deploy with production blocked, project), seeds apps/<name>/pm from tools/pm/seed.mjs, runs pm sync and prints the live-steps checklist (--checklist).',
    files: ['tools/scripts/new-app.mjs', 'tools/nx/coming-soon-site.js', 'tools/pm/seed.mjs'],
  },
  {
    area: 'Deploy and routes',
    path: 'tools/deploy',
    change: 'Build once, deploy staging then production. Per-app routes and secrets live in wrangler.toml and deploy.json.',
    files: [
      'tools/deploy/deploy.sh',
      'tools/deploy/build-worker.mjs',
      'tools/deploy/deploy.schema.json',
      'tools/deploy/plan.mjs',
      'tools/deploy/fingerprint.mjs',
    ],
  },
  {
    area: 'Brand marks, favicons, OG template',
    path: 'tools/brand',
    change: 'Shared brand-sheet tooling and generated marks used by the kit.',
    files: ['tools/brand/build.mjs', 'tools/brand/lib.mjs', 'libs/basenative/src/logo.js'],
  },
  {
    area: 'BaseNative theme and tokens',
    path: 'apps/basenative-framework/workspace/packages/theme',
    change: 'Product UI tokens, fonts, and components. Sites that import @basenative/* change here, not in each app.',
    files: [
      'apps/basenative-framework/workspace/packages/theme',
      'apps/basenative-framework/workspace/packages/fonts',
      'apps/basenative-framework/workspace/packages/components',
    ],
  },
  {
    area: 'GreenPut product (nested workspace)',
    path: 'apps/greenput-platform/workspace',
    change: 'API, platform, marketing, tenant-site, brand-assets. Billing and IaC for GreenPut-hosted apps live here.',
    files: [
      'apps/greenput-platform/workspace/apps/api',
      'apps/greenput-platform/workspace/apps/platform',
      'apps/greenput-platform/workspace/apps/marketing',
    ],
  },
  {
    area: 'Agent rules and standards',
    path: 'AGENTS.md',
    change: 'Standing rules. Detail in standards/. This index does not replace them.',
    files: ['AGENTS.md', 'standards/README.md'],
  },
];

const SECRET_NAME_RE =
  /(SECRET|TOKEN|PASSWORD|_PASS\b|PRIVATE_KEY|_SALT\b|_KEK|PLAID_|API_KEY|AUTH_SECRET|CREDENTIAL|OWNER_EMAILS|ACCOUNT_ID)/i;
const EXPLICIT_SECRETS = new Set([
  'OWNER_EMAILS',
  'OWNER_AUTH_SECRET',
  'OWNER_SETUP_TOKEN',
  'ADMIN_SETUP_TOKEN',
  'DOPPLER_TOKEN',
  'NX_CLOUD_ACCESS_TOKEN',
  'CLOUDFLARE_API_TOKEN',
  'CLOUDFLARE_ACCOUNT_ID',
  'IP_SALT',
  'TURNSTILE_SECRETS',
  'TURNSTILE_SECRET_KEY',
]);
const VAR_DENY = new Set([
  'PATH', 'USER', 'HOME', 'PWD', 'SHELL', 'TERM', 'TMPDIR', 'EDITOR', 'LANG',
  'NODE_ENV', 'NODE_OPTIONS', 'NODE_VERSION', 'PNPM_VERSION', 'CI', 'COLOR',
  'FORCE_COLOR', 'NO_COLOR', 'DEV', 'DEBUG', 'PORT', 'PWD', 'OLDPWD',
  'GITHUB_ENV', 'GITHUB_OUTPUT', 'GITHUB_STEP_SUMMARY', 'GITHUB_PATH',
  'GITHUB_ACTION', 'GITHUB_ACTIONS', 'GITHUB_ACTOR', 'GITHUB_REF', 'GITHUB_SHA',
  'GITHUB_WORKSPACE', 'GITHUB_EVENT_NAME', 'GITHUB_HEAD_REF', 'GITHUB_BASE_REF',
  'RUNNER_TEMP', 'RUNNER_OS', 'RUNNER_ARCH', 'RUNNER_TOOL_CACHE',
  'ACTIONS_ID_TOKEN_REQUEST_TOKEN', 'ACTIONS_ID_TOKEN_REQUEST_URL',
  'NX_DAEMON', 'NX_NO_CLOUD', 'NX_BRANCH', 'NX_CLOUD_AUTHOR_EMAIL',
  'DISABLE_TELEMETRY', 'WHAT', 'OUT', 'CMD', 'URL', 'NAME', 'BODY', 'JSON',
  'ROOT', 'REPO', 'NOTES', 'STATUS', 'FAILED', 'FOUND', 'FLAGS', 'MODE',
  'TARGET', 'DOMAIN', 'CONFIG', 'BRANCH', 'PROJECT', 'SCRIPT_DIR', 'OUT_DIR',
  'OUT_FILE', 'FILE_PATH', 'TMP_DIR', 'TESTDIR', 'STDIN_JSON', 'RESP',
  'HTTP_CODE', 'EXISTING', 'FRESH', 'STAGED', 'REMAINING', 'OPEN_PRS',
  'PR_NUMBERS', 'PR_STATE', 'STILL_OPEN', 'MATCHES', 'MATCH_COUNT',
  'FAILURES', 'FAILED_RESOURCES', 'E2E_EXIT', 'CREATE_OUT', 'CHANGESETS_OUTPUT',
  'HAS_PRETTIER', 'PLAYWRIGHT_MODULE', 'CHROME', 'CHROMIUM_PATH', 'SERVER_PID',
  'VISUAL', 'SUMMARY', 'TABLE_NAMES', 'TABLES_JSON', 'STATEMENTS', 'SEED_SQL',
  'SEED_LIST', 'DROP_SQL_FILE', 'DEMO_SQL', 'STUB_DB', 'STUB_FILE', 'STUB_JSON',
  'STUB_Q', 'STUB_SQL', 'DB_PATH', 'DB_NAME', 'MIGRATIONS_DIR', 'MIGRATION_COUNT',
  'DELETED_OK', 'DELETE_FAILED', 'EXISTING_COMMENT_ID', 'COMMENT_MARKER',
  'NONEXISTENT_A', 'NONEXISTENT_B', 'BN_TEST_FOO', 'BN_TEST_BAR', 'PROVIDER_UNDER_TEST',
  'KIT_REFERENCE_DIR', 'CAPTURE_PNG_DIR', 'SITE_DIR', 'REPO_ROOT',
  'DEPLOY_RE', 'DEPLOY_URL', 'BASE_URL', 'BASE_DOMAIN', 'SUBDOMAIN',
  'CF_API', 'ZONE_API', 'ZONE_ID', 'D1_ID', 'D1_CREATED', 'D1_PREVIEW_ID',
  'KV_CREATED', 'KV_MATCHES', 'KV_NAME', 'KV_PREVIEW_ID', 'R2_NAME',
  'WORKER_NAME', 'MARKETING_WORKER_NAME', 'TENANT_WORKER_NAME',
  'TENANT_MODE', 'TENANT_PORT', 'TENANT_TARGET', 'TENANT_TEMPLATE',
  'API_TARGET', 'API_TEMPLATE', 'ACCT_API', 'APP_NAME', 'APP_ENV', 'APP_ORIGIN',
  'AUTH', 'AUTH_HEADER', 'BLOG', 'ASSETS', 'FILES', 'REGISTRY', 'LEADS', 'APP',
  'DB', 'SESSIONS', 'OG_CACHE', 'INTAKE_PHOTOS', 'UPSTREAM', 'CHAT_ROOM',
  'MY_BUCKET', 'bulk', 'put', 'list', 'delete',
]);
const PUBLIC_VAR_ALLOW = new Set([
  'TURNSTILE_SITE_KEY',
  'ACCESS_TEAM_DOMAIN',
  'ACCESS_AUD',
  'PRIVATE_HOST',
  'ENVIRONMENT',
  'RP_NAME',
  'RP_ID',
  'RP_ORIGIN',
  'PUBLIC_ORIGIN',
  'ADMIN_HANDLES',
  'OWNER_HANDLES',
  'SESSION_TTL_DAYS',
  'BRAND_ORIGIN',
  'API_ORIGIN',
  'CONTACT_WORKSPACE_SLUG',
  'NX_CLOUD_AUTHOR_EMAIL',
]);

const SOURCE_EXTS = new Set([
  '.js',
  '.mjs',
  '.cjs',
  '.ts',
  '.tsx',
  '.mts',
  '.cts',
  '.css',
  '.html',
]);
const CONFIG_EXTS = new Set([
  '.js',
  '.mjs',
  '.cjs',
  '.ts',
  '.tsx',
  '.toml',
  '.json',
  '.jsonc',
  '.yml',
  '.yaml',
  '.md',
  '.example',
  '.sh',
]);

function posix(p) {
  return p.split(sep).join('/');
}

function rel(p) {
  return posix(relative(ROOT, p));
}

function read(p) {
  return readFileSync(p, 'utf8');
}

function readJson(p) {
  return JSON.parse(read(p));
}

function tryRead(p) {
  try {
    return read(p);
  } catch {
    return null;
  }
}

function tryJson(p) {
  try {
    return readJson(p);
  } catch {
    return null;
  }
}

function uniq(arr) {
  return [...new Set(arr.filter(Boolean))];
}

function sorted(arr) {
  return [...arr].sort((a, b) => String(a).localeCompare(String(b)));
}

function exists(p) {
  return existsSync(join(ROOT, p)) || existsSync(p);
}

function walk(dir, out = []) {
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const ent of entries) {
    const p = join(dir, ent.name);
    if (ent.isDirectory()) {
      if (SKIP_DIRS.has(ent.name)) continue;
      walk(p, out);
    } else if (ent.isFile()) {
      out.push(p);
    }
  }
  return out;
}

function parseWrangler(text) {
  if (!text) return null;
  return {
    names: uniq([...text.matchAll(/^\s*name\s*=\s*"([^"]+)"/gm)].map((m) => m[1])),
    main: (text.match(/^\s*main\s*=\s*"([^"]+)"/m) || [])[1] || null,
    routes: uniq([...text.matchAll(/pattern\s*=\s*"([^"]+)"/g)].map((m) => m[1])),
    bindings: uniq([...text.matchAll(/^\s*binding\s*=\s*"([^"]+)"/gm)].map((m) => m[1])),
    services: uniq([...text.matchAll(/^\s*service\s*=\s*"([^"]+)"/gm)].map((m) => m[1])),
    d1: uniq([...text.matchAll(/database_name\s*=\s*"([^"]+)"/g)].map((m) => m[1])),
    vars: uniq([...text.matchAll(/^\s*([A-Z][A-Z0-9_]+)\s*=/gm)].map((m) => m[1])),
    pagesOutput:
      (text.match(/pages_build_output_dir\s*=\s*"([^"]+)"/) || [])[1] || null,
  };
}

function isSecretName(name) {
  if (!name || VAR_DENY.has(name) || PUBLIC_VAR_ALLOW.has(name)) return false;
  if (EXPLICIT_SECRETS.has(name)) return true;
  if (name.startsWith('ACTIONS_') || name.startsWith('GITHUB_') || name.startsWith('RUNNER_')) {
    return false;
  }
  return SECRET_NAME_RE.test(name);
}

function isKeptVar(name) {
  if (!name || VAR_DENY.has(name)) return false;
  if (name.startsWith('ACTIONS_') || name.startsWith('GITHUB_') || name.startsWith('RUNNER_')) {
    return false;
  }
  // Ignore lowercase toml/shell keys accidentally captured.
  if (name !== name.toUpperCase()) return false;
  return true;
}

function targetCommand(target) {
  if (!target || !target.options) return null;
  const o = target.options;
  if (typeof o.command === 'string') return o.command;
  if (Array.isArray(o.commands)) return o.commands.join(' && ');
  return null;
}

function testCommand(targets = {}) {
  for (const key of ['test', 'product-test', 'product-check', 'e2e']) {
    const cmd = targetCommand(targets[key]);
    if (cmd) return cmd;
  }
  return null;
}

function entryFromPkg(pkg, root) {
  if (!pkg) return [];
  const out = [];
  if (typeof pkg.exports === 'string') out.push(posix(join(root, pkg.exports)));
  else if (pkg.exports && typeof pkg.exports === 'object') {
    const main = pkg.exports['.'] ?? pkg.exports['./'];
    if (typeof main === 'string') out.push(posix(join(root, main)));
    else if (main && typeof main === 'object') {
      const t = main.import || main.default || main.require;
      if (typeof t === 'string') out.push(posix(join(root, t)));
    }
  }
  if (pkg.main) out.push(posix(join(root, pkg.main)));
  if (pkg.module) out.push(posix(join(root, pkg.module)));
  return uniq(out);
}

function findWranglerFiles(root) {
  const abs = join(ROOT, root);
  if (!existsSync(abs)) return [];
  return walk(abs)
    .filter((f) => {
      const base = f.split(sep).pop();
      return base === 'wrangler.toml' || base === 'wrangler.json' || base === 'wrangler.jsonc';
    })
    .map(rel)
    .sort();
}

function mergeWrangler(files) {
  if (!files.length) return null;
  const merged = {
    path: files[0],
    paths: files,
    files: [],
    names: [],
    main: null,
    routes: [],
    bindings: [],
    services: [],
    d1: [],
    vars: [],
    pagesOutput: null,
  };
  for (const f of files) {
    const parsed = parseWrangler(tryRead(join(ROOT, f)));
    if (!parsed) continue;
    const main = parsed.main
      ? parsed.main.startsWith(f.split('/').slice(0, -1).join('/'))
        ? parsed.main
        : posix(join(dirname(f), parsed.main))
      : null;
    merged.files.push({ path: f, ...parsed, main });
    merged.names.push(...parsed.names);
    merged.routes.push(...parsed.routes);
    merged.bindings.push(...parsed.bindings);
    merged.services.push(...parsed.services);
    merged.d1.push(...parsed.d1);
    merged.vars.push(...parsed.vars);
    if (!merged.main && main) merged.main = main;
    if (!merged.pagesOutput && parsed.pagesOutput) merged.pagesOutput = parsed.pagesOutput;
  }
  merged.names = uniq(merged.names);
  merged.routes = uniq(merged.routes);
  merged.bindings = uniq(merged.bindings);
  merged.services = uniq(merged.services);
  merged.d1 = uniq(merged.d1);
  merged.vars = uniq(merged.vars);
  return merged;
}

function keyFilesFor(root, wranglerPath, deployPath) {
  const candidates = [
    `${root}/content.json`,
    `${root}/src/index.js`,
    `${root}/src/index.ts`,
    `${root}/package.json`,
    `${root}/project.json`,
    wranglerPath,
    deployPath,
    `${root}/README.md`,
  ];
  return uniq(candidates.filter((p) => p && existsSync(join(ROOT, p))));
}

function serviceToProject(service) {
  if (!service) return null;
  const map = {
    'dl-leads': 'leads',
    'dl-leads-staging': 'leads',
    'pending-business': 'pendingbusiness-app',
    'greenput-marketing': 'greenput-platform',
    'greenput-marketing-staging': 'greenput-platform',
    duganlabs: 'duganlabs-private', // legacy script name (before 2026-12-05)
    'duganlabs-private': 'duganlabs-private',
    'warrendugan-www': 'warrendugan', // legacy script name (before 2026-12-05)
    'warrendugan-private': 'warrendugan-private',
  };
  return map[service] || null;
}

async function loadNxGraph() {
  process.env.NX_DAEMON ??= 'false';
  process.env.NX_NO_CLOUD ??= 'true';
  try {
    const { createProjectGraphAsync } = await import(
      'nx/src/project-graph/project-graph.js'
    );
    const graph = await createProjectGraphAsync({ exitOnError: false });
    return graph;
  } catch (err) {
    console.error(
      `Nx project graph unavailable (${err.message}). Falling back to project.json scan.`,
    );
    return null;
  }
}

function loadProjectsFromDisk() {
  const files = walk(ROOT).filter((p) => p.endsWith(`${sep}project.json`));
  const projects = {};
  for (const f of files) {
    const r = rel(f);
    // Nested product workspaces have their own Nx graphs; index them as packages,
    // not as root monorepo projects.
    if (r.includes('/workspace/packages/') || r.includes('/workspace/examples/')) {
      continue;
    }
    if (r.includes('/workspace/apps/') && r.startsWith('apps/greenput-platform/')) {
      continue;
    }
    const cfg = tryJson(f);
    if (!cfg?.name) continue;
    projects[cfg.name] = {
      type: cfg.projectType === 'library' ? 'lib' : 'app',
      name: cfg.name,
      data: { ...cfg, root: posix(dirname(r)) },
    };
  }
  return { nodes: projects, dependencies: {}, externalNodes: {} };
}

function collectEnvNames(text) {
  const names = [];
  const patterns = [
    /\b(?:env|process\.env|c\.env)\.([A-Z][A-Z0-9_]{2,})\b/g,
    /\b(?:env|process\.env|c\.env)\[['"']([A-Z][A-Z0-9_]{2,})['"']\]/g,
    /(?:secrets?\.(?:get|put)|wrangler\s+secret|secret\s+put)\s+['"`]?([A-Z][A-Z0-9_]{2,})/gi,
    /^\s*([A-Z][A-Z0-9_]{2,})\s*=/gm,
  ];
  for (const re of patterns) {
    re.lastIndex = 0;
    for (const m of text.matchAll(re)) names.push(m[1]);
  }
  return names;
}

function collectSecrets(projects) {
  const byProject = {};
  const allVars = new Set();
  const allSecrets = new Set();

  const consider = (project, names, kindHint) => {
    if (!project) project = '_repo';
    byProject[project] ??= { secrets: new Set(), vars: new Set() };
    for (const name of names) {
      if (!name || name === 'TODO' || name.length < 3) continue;
      if (!isSecretName(name) && !isKeptVar(name) && kindHint !== 'secret') continue;
      const secret = kindHint === 'secret' || isSecretName(name);
      if (secret) {
        byProject[project].secrets.add(name);
        allSecrets.add(name);
      } else {
        byProject[project].vars.add(name);
        allVars.add(name);
      }
    }
  };

  for (const p of projects) {
    if (p.deploy?.secrets) consider(p.name, p.deploy.secrets, 'secret');
    if (p.wrangler?.vars) consider(p.name, p.wrangler.vars, 'var');
  }

  const files = walk(ROOT);
  const projectFor = (r) => {
    let best = null;
    for (const p of projects) {
      if (r === p.path || r.startsWith(`${p.path}/`)) {
        if (!best || p.path.length > best.path.length) best = p;
      }
    }
    return best?.name || '_repo';
  };
  for (const f of files) {
    const r = rel(f);
    const base = f.split(sep).pop();
    const ext = base.includes('.') ? base.slice(base.lastIndexOf('.')) : '';
    const isEnvExample =
      base === '.env.example' ||
      base === '.dev.vars.example' ||
      base.endsWith('.env.example');
    const isWrangler = base === 'wrangler.toml' || base === 'wrangler.json' || base === 'wrangler.jsonc';
    const isYaml = ext === '.yml' || ext === '.yaml';
    const isSource = SOURCE_EXTS.has(ext) && !r.includes('/test/') && !r.includes('/tests/');
    const isDeploy = base === 'deploy.json';
    if (!isEnvExample && !isWrangler && !isYaml && !isSource && !isDeploy) continue;
    if (base === 'pnpm-lock.yaml' || base.endsWith('-lock.yaml') || base === 'package-lock.json') {
      continue;
    }
    let st;
    try {
      st = statSync(f);
    } catch {
      continue;
    }
    if (st.size > 1_500_000) continue;
    const text = tryRead(f);
    if (!text) continue;
    const project = projectFor(r);
    let names;
    if (isSource && !isWrangler && !isEnvExample) {
      // Source: only env.FOO / process.env.FOO / c.env.FOO, not every assignment.
      names = [
        ...text.matchAll(/\b(?:env|process\.env|c\.env)\.([A-Z][A-Z0-9_]{2,})\b/g),
        ...text.matchAll(/\b(?:env|process\.env|c\.env)\[['"']([A-Z][A-Z0-9_]{2,})['"']\]/g),
      ].map((m) => m[1]);
    } else if (isYaml) {
      names = [
        ...text.matchAll(/secrets\.([A-Z][A-Z0-9_]{2,})/g),
        ...text.matchAll(/secrets:\s*\n(?:[ \t]+[A-Z][A-Z0-9_]{2,}:.*\n)*/g),
      ].flatMap((m) => (m[1] ? [m[1]] : [...m[0].matchAll(/([A-Z][A-Z0-9_]{2,}):/g)].map((x) => x[1])));
    } else {
      names = collectEnvNames(text);
    }
    if (names.length) consider(project, names);
    if (isDeploy) {
      const json = tryJson(f);
      if (Array.isArray(json?.secrets)) consider(project, json.secrets, 'secret');
    }
  }

  const byProjectOut = {};
  for (const name of sorted(Object.keys(byProject))) {
    const row = byProject[name];
    byProjectOut[name] = {
      secrets: sorted(row.secrets),
      vars: sorted(row.vars),
    };
  }
  return {
    secrets: sorted(allSecrets),
    vars: sorted(allVars),
    byProject: byProjectOut,
  };
}

function extractSymbols(text, file) {
  const rows = [];
  const isCss = file.endsWith('.css');
  const lines = text.split(/\r?\n/);

  const push = (name, kind, line) => {
    if (!name || name === 'default') return;
    rows.push({ name, kind, file, line });
  };

  // CSS custom property definitions (also in JS/HTML template strings).
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const re = /(--[a-zA-Z_][\w-]*)\s*:/g;
    let m;
    while ((m = re.exec(line))) {
      // Skip CSS comments on the same slice when obvious.
      const before = line.slice(0, m.index);
      if (before.includes('/*') && !before.includes('*/')) continue;
      push(m[1], 'css-var', i + 1);
    }
    if (isCss) continue;
    let cm;
    const def = /\bcustomElements\.define\(\s*['"]([a-z][\w-]+)['"]/g;
    while ((cm = def.exec(line))) push(cm[1], 'component', i + 1);
  }
  if (isCss) return rows;

  const exportLine =
    /^\s*export\s+(?:async\s+)?(function|class|const|let|var|enum|type|interface)\s+(\*?)\s*([A-Za-z_$][\w$]*)/;
  const exportDefault =
    /^\s*export\s+default\s+(?:async\s+)?(function|class)\s+([A-Za-z_$][\w$]*)/;
  const moduleExports =
    /^\s*(?:module\.)?exports\.([A-Za-z_$][\w$]*)\s*=/;
  const exportsAssign = /^\s*module\.exports\s*=\s*\{/;

  let pendingExport = null; // { kind, names started, brace }
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    const line = raw.replace(/\s*\/\/.*$/, '');

    if (pendingExport) {
      const names = [...line.matchAll(/([A-Za-z_$][\w$]*)(?:\s+as\s+([A-Za-z_$][\w$]*))?/g)];
      for (const m of names) {
        const keyword = m[1];
        if (['as', 'from', 'type', 'default'].includes(keyword)) continue;
        push(m[2] || m[1], 'export', i + 1);
      }
      if (line.includes('}')) pendingExport = null;
      continue;
    }

    let m = exportDefault.exec(line);
    if (m) {
      push(m[2], m[1] === 'class' ? 'class' : 'function', i + 1);
      continue;
    }
    m = exportLine.exec(line);
    if (m) {
      const kind =
        m[1] === 'function' ? 'function' : m[1] === 'class' ? 'class' : 'export';
      push(m[3], kind, i + 1);
      continue;
    }
    m = moduleExports.exec(line);
    if (m) {
      push(m[1], 'export', i + 1);
      continue;
    }
    if (/^\s*export\s+(?:type\s+)?\{/.test(line) || exportsAssign.test(line)) {
      pendingExport = { brace: true };
      const names = [...line.matchAll(/([A-Za-z_$][\w$]*)(?:\s+as\s+([A-Za-z_$][\w$]*))?/g)];
      for (const n of names) {
        if (['export', 'type', 'as', 'from', 'default', 'module', 'exports'].includes(n[1])) {
          continue;
        }
        push(n[2] || n[1], 'export', i + 1);
      }
      if (line.includes('}')) pendingExport = null;
      continue;
    }
  }
  return rows;
}

function collectSymbols() {
  const rows = [];
  const files = walk(ROOT);
  for (const f of files) {
    const r = rel(f);
    const ext = r.slice(r.lastIndexOf('.'));
    if (!SOURCE_EXTS.has(ext)) continue;
    if (r.endsWith('.min.js') || r.endsWith('.min.css')) continue;
    let st;
    try {
      st = statSync(f);
    } catch {
      continue;
    }
    if (st.size > 1_500_000) continue;
    const text = tryRead(f);
    if (!text) continue;
    rows.push(...extractSymbols(text, r));
  }
  rows.sort(
    (a, b) =>
      a.name.localeCompare(b.name) ||
      a.file.localeCompare(b.file) ||
      a.line - b.line ||
      a.kind.localeCompare(b.kind),
  );
  // De-dupe identical triples
  const seen = new Set();
  const out = [];
  for (const row of rows) {
    const k = `${row.name}\t${row.kind}\t${row.file}\t${row.line}`;
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(row);
  }
  return out;
}

function loadBasenativePackages() {
  const dir = join(ROOT, 'apps/basenative-framework/workspace/packages');
  if (!existsSync(dir)) return [];
  const pkgs = [];
  for (const name of sorted(readdirSync(dir))) {
    const pkgPath = join(dir, name, 'package.json');
    if (!existsSync(pkgPath)) continue;
    const pkg = tryJson(pkgPath);
    if (!pkg?.name) continue;
    pkgs.push({
      name: pkg.name,
      path: `apps/basenative-framework/workspace/packages/${name}`,
      description: (pkg.description || '').trim(),
      private: !!pkg.private,
      entry: entryFromPkg(pkg, `apps/basenative-framework/workspace/packages/${name}`),
    });
  }
  return pkgs;
}

function purposeOf(name, pkg, content) {
  if (PURPOSE[name]) return PURPOSE[name];
  const fromPkg = (pkg?.description || '').trim();
  if (fromPkg) return fromPkg.endsWith('.') ? fromPkg : `${fromPkg}.`;
  if (content?.idea) {
    const idea = String(content.idea).trim();
    return idea.endsWith('.') ? idea : `${idea}.`;
  }
  if (content?.domain) return `Coming-soon site for ${content.domain}.`;
  return 'No description found.';
}

function deployLabel(p) {
  if (!p.deploy && !p.wrangler) return '';
  const kind = p.deploy?.kind || (p.wrangler?.pagesOutput ? 'pages' : 'worker');
  const names = p.wrangler?.names?.length
    ? p.wrangler.names
    : p.deploy
      ? [p.name]
      : [];
  const primary = names[0] || '';
  const urls = [];
  if (p.deploy?.stages) {
    for (const stage of ['production', 'staging']) {
      const u = p.deploy.stages[stage]?.url;
      if (u && u !== 'service-binding-only') urls.push(`${stage}: ${u}`);
      else if (u === 'service-binding-only') urls.push(`${stage}: service-binding only`);
    }
  }
  const routes = (p.wrangler?.routes || []).join(', ');
  const blocked = Object.entries(p.deploy?.stages || {})
    .filter(([, v]) => v?.blocked)
    .map(([k]) => `${k} blocked`);
  const parts = [
    kind === 'pages' ? 'Pages' : 'Worker',
    primary,
    routes ? `routes ${routes}` : '',
    urls.join('; '),
    blocked.length ? blocked.join(', ') : '',
  ].filter(Boolean);
  return parts.join(' · ');
}

function buildProject(name, node, graph) {
  const data = node.data || {};
  const root = posix(data.root || '');
  const pkg = tryJson(join(ROOT, root, 'package.json'));
  const content = tryJson(join(ROOT, root, 'content.json'));
  const deployPath = existsSync(join(ROOT, root, 'deploy.json'))
    ? `${root}/deploy.json`
    : existsSync(join(ROOT, 'apps', name, 'deploy.json'))
      ? `apps/${name}/deploy.json`
      : null;
  const wranglerFiles = findWranglerFiles(root);
  const wranglerPath = wranglerFiles[0] || null;
  const wrangler = mergeWrangler(wranglerFiles);
  const deploy = deployPath ? tryJson(join(ROOT, deployPath)) : null;

  const deps = uniq(
    (graph.dependencies?.[name] || [])
      .map((d) => d.target)
      .filter((t) => graph.nodes[t]),
  );
  const usedBy = uniq(
    Object.entries(graph.dependencies || {})
      .flatMap(([src, list]) => (list || []).filter((d) => d.target === name).map(() => src))
      .filter((src) => graph.nodes[src] && src !== name),
  );

  // Service-binding edges that Nx may not see.
  const extraDeps = (wrangler?.services || [])
    .map(serviceToProject)
    .filter((n) => n && n !== name);
  const dependsOn = sorted(uniq([...deps, ...extraDeps]));

  const type =
    node.type === 'lib' || data.projectType === 'library'
      ? 'lib'
      : data.tags?.includes('type:coming-soon')
        ? 'app'
        : data.projectType === 'application' || node.type === 'app'
          ? 'app'
          : node.type || 'app';

  const entryCandidates = [
    wrangler?.main
      ? wrangler.main.startsWith(root)
        ? wrangler.main
        : wrangler.main.includes('/')
          ? wrangler.main
          : posix(join(root, wrangler.main))
      : null,
    ...entryFromPkg(pkg, root),
    existsSync(join(ROOT, root, 'src/index.js')) ? `${root}/src/index.js` : null,
    existsSync(join(ROOT, root, 'index.html')) ? `${root}/index.html` : null,
  ];
  const entries = uniq(entryCandidates.filter((p) => p && existsSync(join(ROOT, p))));

  return {
    name,
    type,
    path: root,
    purpose: purposeOf(name, pkg, content),
    domain: content?.domain || null,
    tags: sorted(data.tags || []),
    entry: entries,
    deploy: deploy
      ? {
          kind: deploy.kind || null,
          config: deploy.config || wranglerPath,
          artifact: deploy.artifact || null,
          pagesProject: deploy.pagesProject || null,
          secrets: sorted(deploy.secrets || []),
          stages: deploy.stages || null,
        }
      : null,
    wrangler: wrangler
      ? { path: wranglerPath, ...wrangler }
      : wranglerPath
        ? { path: wranglerPath }
        : null,
    deployLabel: '',
    keyFiles: keyFilesFor(root, wranglerPath, deployPath),
    test: testCommand(data.targets),
    dependsOn,
    usedBy: sorted(usedBy),
  };
}

function finalize(p) {
  p.deployLabel = deployLabel(p);
  return p;
}

function collectRoutes(projects) {
  const rows = [];
  for (const p of [...projects].sort((a, b) => a.name.localeCompare(b.name))) {
    const stages = p.deploy?.stages || {};
    const files = p.wrangler?.files?.length
      ? p.wrangler.files
      : p.wrangler
        ? [p.wrangler]
        : [];
    let anyRoute = false;
    for (const file of files) {
      const worker = (file.names || []).find((n) => !n.includes('staging')) || file.names?.[0] || '';
      for (const pattern of file.routes || []) {
        anyRoute = true;
        rows.push({ project: p.name, pattern, worker, stage: 'production', config: file.path || p.wrangler?.path });
      }
    }
    const fallbackWorker = p.wrangler?.names?.[0] || '';
    if (!anyRoute && stages.production?.url) {
      rows.push({
        project: p.name,
        pattern: stages.production.url,
        worker: fallbackWorker,
        stage: 'production',
      });
    }
    if (stages.staging?.url && stages.staging.url !== stages.production?.url) {
      rows.push({
        project: p.name,
        pattern: stages.staging.url,
        worker: (p.wrangler?.names || []).find((n) => n.includes('staging')) || fallbackWorker,
        stage: 'staging',
      });
    }
  }
  rows.sort(
    (a, b) =>
      a.pattern.localeCompare(b.pattern) || a.project.localeCompare(b.project),
  );
  return rows;
}

function renderHotspots() {
  return HOTSPOTS.map((h) => ({
    ...h,
    files: (h.files || []).filter((f) => existsSync(join(ROOT, f))),
    present: h.path.includes('<') ? true : existsSync(join(ROOT, h.path)),
  })).filter((h) => h.present);
}

function mdEscape(s) {
  return String(s ?? '').replace(/\|/g, '\\|').replace(/\n/g, ' ');
}

const SUB_INDEXES = [
  ['apps.md', 'Projects: full tables', 'entry points, full deploy label (routes, staging), test commands, depends on / used by, nested workspace packages'],
  ['routes.md', 'Routes', 'route pattern to project, Worker / Pages name, stage'],
  ['secrets.md', 'Secret names', 'secret and var NAMES per project and for CI (never values)'],
  ['basenative.md', 'BaseNative packages', '@basenative/* package table: path and purpose'],
  ['boards.md', 'Product boards', 'per-app kanban column counts, briefs, epics'],
];

function prodHost(p) {
  const u = p.deploy?.stages?.production?.url;
  if (!u) return '—';
  return u === 'service-binding-only' ? 'service binding only' : u.replace(/^https?:\/\//, '');
}

function workerName(p) {
  return p.wrangler?.names?.[0] || (p.deploy ? p.name : '—');
}

function mdTable(w, head, rows) {
  w(`| ${head.join(' | ')} |`);
  w(`|${head.map(() => '---').join('|')}|`);
  for (const r of rows) w(`| ${r.join(' | ')} |`);
}

function renderIndex(data) {
  const lines = [];
  const w = (s = '') => lines.push(s);

  w('# DuganLabs repo index');
  w('');
  w('Read this first before searching or editing the monorepo. It is generated by `pnpm repo-index` (`tools/repo-index/build.mjs`) from the Nx graph, `project.json`, `wrangler.toml`, `deploy.json`, and `content.json`. Do not edit these files by hand; regenerate them. This file is the slim top level (map, apps, hotspots). Detail lives in the sub-indexes below, `repo-index/index.json`, and `repo-index/symbols.tsv` (grep: `rg -n "^name\\t" repo-index/symbols.tsv`).');
  w('');
  w('This index extends, and does not replace, `AGENTS.md`, `standards/`, `docs/`, and BaseNative `llms.txt`.');
  w('');
  w('## How to use');
  w('');
  w('- Cross-site UI, owner login, or private-host gate: `libs/basenative` (auth in `src/auth/`, protected). Lead form and site routing: `libs/coming-soon`. Boundary and phases: `docs/adr/0008-basenative-greenput-boundary.md`. New micro site (tenant entry + domain + Turnstile hostname): `docs/greenput/onboarding-micro-site.md`.');
  w('- Per-site name, colors, copy, OG: `apps/<domain>/content.json`.');
  w('- New domain: `node tools/scripts/new-app.mjs example.com` (GreenPut tenant on createTenant; seeds `apps/<name>/pm/` and prints the live-steps checklist).');
  w('- Routes and Worker/Pages names: `repo-index/routes.md`, or each app\u2019s `wrangler.toml`.');
  w('- Secret *names* only (never values): `repo-index/secrets.md`. Values live in Doppler (`duganlabs`; only `repository` is synced to GitHub — see docs/org/DOPPLER.md).');
  w('- BaseNative packages: `repo-index/basenative.md`; source in `apps/basenative-framework/workspace/packages/`.');
  w('- Keep this current: `pnpm repo-index`. CI and the local Mac check: `pnpm repo-index --check`.');
  w('- What to work on next: root `BOARD.md` (generated rollup), each app\u2019s `apps/<app>/pm/BOARD.md` and `pm/briefs/`; per-app columns and briefs in `repo-index/boards.md`.');
  w('');

  const top = data.projects.filter((p) => !p.parent);
  const apps = top.filter((p) => p.type === 'app');
  const libs = top.filter((p) => p.type === 'lib');
  const other = top.filter((p) => p.type !== 'app' && p.type !== 'lib');

  const compactTable = (title, list) => {
    w(`## ${title}`);
    w('');
    mdTable(w, ['Project', 'Path', 'Purpose', 'Worker / Pages', 'Production'], list.map((p) => [
      mdEscape(p.name),
      `\`${mdEscape(p.path)}\``,
      mdEscape(p.purpose),
      workerName(p) === '—' ? '—' : `\`${mdEscape(workerName(p))}\``,
      mdEscape(prodHost(p)),
    ]));
    w('');
  };
  compactTable('Apps', apps);
  if (libs.length) compactTable('Libraries', libs);
  if (other.length) compactTable('Other projects', other);

  w('## Shared-code hotspots');
  w('');
  mdTable(w, ['Area', 'Path', 'Where to change', 'Key files'], data.hotspots.map((h) => [
    mdEscape(h.area),
    `\`${mdEscape(h.path)}\``,
    mdEscape(h.change),
    mdEscape((h.files || []).map((f) => `\`${f}\``).join(', ') || '—'),
  ]));
  w('');

  w('## Sub-indexes (open only what the task needs)');
  w('');
  w('| File | Open when you need |');
  w('|---|---|');
  for (const [file, , what] of SUB_INDEXES) w(`| \`repo-index/${file}\` | ${what} |`);
  w('');

  w('## Architecture notes');
  w('');
  w('- Every DuganLabs domain shares IaC, auth, and the BaseNative UI runtime. Shared site UI and owner auth are `libs/basenative`; `libs/coming-soon` is the site kit (routing, lead form) and re-exports the moved modules until P6. Anything that involves billing or hosting runs through GreenPut.');
  w('- Placement in the single DuganLabs Cloudflare account follows billing: DuganLabs-paid apps sit alongside GreenPut; GreenPut-billed apps (for example HiPowerInc) sit under GreenPut. Hosting is at cost; revenue is from the leads architecture.');
  w('- `private.<domain>` is the owner area. The public apex is the coming-soon page and lead form. `/app` on the apex redirects to `private.`. A site with `privateForm: true` (hipowerinc) has no public form: its lead form is at `private.<domain>/lead-form` behind the owner login and posts to the same dl-leads pipeline.');
  w('- `services/leads` has no public route. Sites reach it through the `LEADS` service binding.');
  w('- Archive D1 `pendingbusiness-legacy` (the former YieldPay database, renamed Dec 5 2026) holds old PendingBusiness finance tables. It is not bound to any Worker. The live PendingBusiness D1 is `pendingbusiness` (`apps/pendingbusiness-app`).');
  w('');

  return lines.join('\n') + '\n';
}

/** Sub-indexes: the detail that used to live in INDEX.md, loaded on demand. Same content, split by area. */
function renderSubIndexes(data) {
  const out = {};
  const mk = (file, title, intro) => {
    const lines = [`# ${title}`, '', `${intro} Generated by \`pnpm repo-index\`; do not edit by hand. Top level: \`repo-index/INDEX.md\`.`, ''];
    out[file] = lines;
    return (s = '') => lines.push(s);
  };

  {
    const w = mk('apps.md', 'Projects (full tables)', 'Entry points, deploy labels, tests, and dependency edges for every Nx project.');
    const top = data.projects.filter((p) => !p.parent);
    const nested = data.projects.filter((p) => p.parent);
    const table = (title, list) => {
      w(`## ${title}`);
      w('');
      mdTable(w, ['Project', 'Type', 'Path', 'Purpose', 'Entry', 'Deploy', 'Test', 'Depends on', 'Used by'], list.map((p) => [
        mdEscape(p.name),
        mdEscape(p.type),
        `\`${mdEscape(p.path)}\``,
        mdEscape(p.purpose),
        mdEscape((p.entry || []).map((e) => `\`${e}\``).join(', ') || '—'),
        mdEscape(p.deployLabel || '—'),
        mdEscape(p.test ? `\`${p.test}\`` : '—'),
        mdEscape((p.dependsOn || []).join(', ') || '—'),
        mdEscape((p.usedBy || []).join(', ') || '—'),
      ]));
      w('');
    };
    table('Apps', top.filter((p) => p.type === 'app'));
    const libs = top.filter((p) => p.type === 'lib');
    const other = top.filter((p) => p.type !== 'app' && p.type !== 'lib');
    if (libs.length) table('Libraries', libs);
    if (other.length) table('Other projects', other);
    if (nested.length) {
      w('## Nested workspace packages');
      w('');
      w('These are Nx projects inside a parent listed above. Detail is in `index.json`.');
      w('');
      for (const p of nested) {
        w(`- **${mdEscape(p.name)}** (\`${mdEscape(p.path)}\`, under ${mdEscape(p.parent)}): ${mdEscape(p.purpose)}`);
      }
      w('');
    }
  }

  {
    const w = mk('routes.md', 'Route / domain map', 'Route pattern to project, Worker or Pages name, and stage.');
    mdTable(w, ['Pattern', 'Project', 'Worker / Pages', 'Stage'], data.routes.map((r) => [
      `\`${mdEscape(r.pattern)}\``, mdEscape(r.project), `\`${mdEscape(r.worker || '—')}\``, mdEscape(r.stage),
    ]));
    w('');
  }

  {
    const w = mk('secrets.md', 'Secret names (names only, never values)', 'Values live in Doppler (`duganlabs`; synced config `repository`, plus unsynced per-target configs — docs/org/DOPPLER.md) or in gitignored local files. Public site keys and non-secret wrangler `[vars]` are listed separately.');
    w(`- **Secrets:** ${data.secrets.secrets.map((n) => `\`${n}\``).join(', ') || '—'}`);
    w(`- **Public / non-secret vars:** ${data.secrets.vars.map((n) => `\`${n}\``).join(', ') || '—'}`);
    w('');
    const rows = [];
    for (const name of sorted(Object.keys(data.secrets.byProject))) {
      const row = data.secrets.byProject[name];
      if (!row.secrets.length && !row.vars.length) continue;
      rows.push([
        mdEscape(name === '_repo' ? 'repo / CI' : name),
        mdEscape(row.secrets.map((n) => `\`${n}\``).join(', ') || '—'),
        mdEscape(row.vars.map((n) => `\`${n}\``).join(', ') || '—'),
      ]);
    }
    mdTable(w, ['Project', 'Secrets', 'Vars'], rows);
    w('');
  }

  {
    const w = mk('basenative.md', 'BaseNative packages', 'Source of truth: `apps/basenative-framework`. Published to npm as `@basenative/*`. Agent docs for the design system: `apps/basenative-framework/workspace/llms.txt`.');
    mdTable(w, ['Package', 'Path', 'Purpose'], data.basenativePackages.map((pkg) => [
      `\`${mdEscape(pkg.name)}\``, `\`${mdEscape(pkg.path)}\``, mdEscape(pkg.description || '—'),
    ]));
    w('');
  }

  {
    const w = mk('boards.md', 'Product boards', 'Kanban + feature briefs per app (`libs/pm`, `docs/agentic/pm.md`). Rollup: `BOARD.md`. Cross-app epics: `pm/EPICS.md`. Agents: `node tools/pm/agent.mjs <app> status|queue|propose`.');
    if (data.boards?.apps?.length) {
      mdTable(w, ['App', 'Board', 'Backlog / Ready / In Progress / Review / Done', 'Briefs'], data.boards.apps.map((b) => [
        mdEscape(b.app), `\`${b.board}\``, b.columns.join(' / '),
        mdEscape(b.briefs.map((x) => `${x.id} ${x.title} (${x.status})`).join('; ') || '—'),
      ]));
      w('');
      w(`Epics: ${mdEscape(data.boards.epics.map((e) => `${e.id} ${e.title} (${e.status})`).join('; ') || '—')}`);
    } else {
      w('No product boards yet.');
    }
    w('');
  }

  return Object.fromEntries(Object.entries(out).map(([f, l]) => [f, l.join('\n') + '\n']));
}

/** Product boards (libs/pm): per-app column counts and briefs, plus epics. Empty when none exist. */
function collectBoards() {
  if (!existsSync(join(ROOT, 'pm', 'EPICS.md'))) return { apps: [], epics: [] };
  const { pms, epics, errors } = readPmBoards(ROOT);
  if (errors.length) throw new Error(`PM files invalid (run node tools/pm/sync.mjs):\n${errors.join('\n')}`);
  const COLS = [['proposed', 'idea'], ['accepted'], ['in_progress', 'blocked'], ['review'], ['done', 'dropped']];
  return {
    apps: pms.map((pm) => ({
      app: pm.app,
      board: `apps/${pm.app}/pm/BOARD.md`,
      columns: COLS.map((states) => pm.project.backlog.filter((c) => states.includes(c.status)).length),
      briefs: pm.briefs.map((b) => ({ id: b.id, title: b.title, status: b.status, file: `apps/${pm.app}/pm/briefs/${b.file}` })),
    })),
    epics: epics.map((e) => ({ id: e.id, title: e.title, status: e.status, apps: e.props.apps ?? '' })),
  };
}

function renderTsv(symbols) {
  const header = 'name\tkind\tfile\tline';
  const body = symbols.map((s) => `${s.name}\t${s.kind}\t${s.file}\t${s.line}`);
  return [header, ...body, ''].join('\n');
}

function sha256(s) {
  return createHash('sha256').update(s).digest('hex');
}

async function build() {
  const nxGraph = (await loadNxGraph()) || loadProjectsFromDisk();
  const names = sorted(Object.keys(nxGraph.nodes).filter((n) => !n.startsWith('npm:')));
  const projects = names
    .map((name) => finalize(buildProject(name, nxGraph.nodes[name], nxGraph)));
  // Longest-prefix usedBy, including service-binding edges Nx does not see.
  const byName = Object.fromEntries(projects.map((p) => [p.name, p]));
  for (const p of projects) p.usedBy = [];
  for (const p of projects) {
    for (const dep of p.dependsOn || []) {
      if (byName[dep] && dep !== p.name) byName[dep].usedBy.push(p.name);
    }
  }
  for (const p of projects) p.usedBy = sorted(uniq(p.usedBy));
  // A project whose path sits inside another is a nested workspace package.
  for (const p of projects) {
    const parent = projects
      .filter((o) => o.name !== p.name && (p.path === o.path || p.path.startsWith(`${o.path}/`)))
      .sort((a, b) => b.path.length - a.path.length)[0];
    p.parent = parent ? parent.name : null;
  }
  projects.sort((a, b) => a.type.localeCompare(b.type) || a.name.localeCompare(b.name));

  const data = {
    version: 1,
    projects,
    hotspots: renderHotspots(),
    routes: collectRoutes(projects),
    secrets: collectSecrets(projects),
    basenativePackages: loadBasenativePackages(),
    boards: collectBoards(),
    symbolsCount: 0,
  };

  const symbols = collectSymbols();
  data.symbolsCount = symbols.length;

  const json = `${JSON.stringify(
    {
      version: data.version,
      projects: data.projects,
      hotspots: data.hotspots,
      routes: data.routes,
      secrets: data.secrets,
      basenativePackages: data.basenativePackages,
      boards: data.boards,
      symbolsCount: data.symbolsCount,
    },
    null,
    2,
  )}\n`;
  const md = renderIndex(data);
  const subs = renderSubIndexes(data);
  const tsv = renderTsv(symbols);
  const mdLines = md.split('\n').length - (md.endsWith('\n') ? 1 : 0);
  if (mdLines > INDEX_LINE_BUDGET) {
    throw new Error(
      `INDEX.md is ${mdLines} lines, over the ${INDEX_LINE_BUDGET}-line budget. Tighten the renderer.`,
    );
  }
  const mdBytes = Buffer.byteLength(md);
  if (mdBytes > INDEX_BYTE_BUDGET) {
    throw new Error(
      `INDEX.md is ${mdBytes} bytes, over the ${INDEX_BYTE_BUDGET}-byte budget. Move detail to a sub-index.`,
    );
  }
  return { md, subs, json, tsv, mdLines, mdBytes, symbolCount: symbols.length, projectCount: projects.length };
}

function compareOrWrite({ md, subs, json, tsv, mdLines, mdBytes, symbolCount, projectCount }) {
  const check = process.argv.includes('--check');
  if (check) {
    const readOrEmpty = (p) => {
      try {
        return readFileSync(p, 'utf8');
      } catch {
        return '';
      }
    };
    const stale = [
      ['repo-index/INDEX.md', readOrEmpty(OUT_MD), md],
      ['repo-index/index.json', readOrEmpty(OUT_JSON), json],
      ['repo-index/symbols.tsv', readOrEmpty(OUT_TSV), tsv],
      ...Object.entries(subs).map(([f, text]) => [`repo-index/${f}`, readOrEmpty(join(OUT_DIR, f)), text]),
    ].filter(([, current, expected]) => current !== expected);
    if (stale.length) {
      for (const [name, current, expected] of stale) {
        console.error(
          `${name} is stale (committed ${sha256(current).slice(0, 12)}, generated ${sha256(expected).slice(0, 12)})`,
        );
      }
      console.error('run: pnpm repo-index');
      process.exit(1);
    }
    console.log(
      `repo-index is current (${projectCount} projects, ${symbolCount} symbols, INDEX.md ${mdLines} lines, ${mdBytes} bytes, ${Object.keys(subs).length} sub-indexes)`,
    );
    return;
  }
  mkdirSync(OUT_DIR, { recursive: true });
  writeFileSync(OUT_MD, md);
  writeFileSync(OUT_JSON, json);
  writeFileSync(OUT_TSV, tsv);
  for (const [f, text] of Object.entries(subs)) writeFileSync(join(OUT_DIR, f), text);
  console.log(
    `wrote repo-index/INDEX.md (${mdLines} lines, ${mdBytes} bytes), ${Object.keys(subs).length} sub-indexes, index.json, symbols.tsv (${symbolCount} symbols) for ${projectCount} projects`,
  );
}

const started = Date.now();
const result = await build();
compareOrWrite(result);
console.log(`repo-index generated in ${Date.now() - started}ms`);
