#!/usr/bin/env node
// Scaffold a DuganLabs micro-site as a GreenPut tenant (ADR 0008, duganlabs F33).
//   node tools/scripts/new-app.mjs <domain> [--ready] [--live] [--prod] [--billing=greenput] [--sitekey=0x...] [--no-sync]
//   node tools/scripts/new-app.mjs <domain> --checklist      # print the live steps only, write nothing
//   node tools/scripts/new-app.mjs <domain> --preflight      # read-only go-live check of the repo-side steps (duganlabs T61)
// Writes apps/<name>/{content.json,src/index.js,wrangler.toml,deploy.json,project.json,package.json}:
// a createTenant Worker (BaseNative createSite plus GreenPut: footer credit, lead and signup
// flow) with the owner PM board at private.<domain>/pm, and the email signup vertical switched on
// (content.json signup; docs/greenput/onboarding-micro-site.md). Seeds apps/<name>/pm/ (product.md,
// cards/T1.md, cards/T2.md, briefs/.gitkeep) via tools/pm/seed.mjs and writes pm/pm.generated.js, then runs
// tools/pm/sync.mjs (the uncommitted board views) and the repo index when the repo has pm/EPICS.md.
// The signup synthetic (tools/synthetic/signup-check.mjs) finds the app by its content.json.
// Existing files are never overwritten. Nothing live is touched: production stays blocked in
// deploy.json until the printed live steps are done (--prod leaves it unblocked).
import { mkdirSync, writeFileSync, existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { seedApp } from '../pm/seed.mjs';
import { readApp, readEpics, generatedPm, EPICS_FILE } from '../pm/lib.mjs';
import { TURNSTILE_WIDGETS, sitekeyAllows } from '../../libs/greenput/src/signup.js';
import { validateTenant } from '../../libs/greenput/src/tenant.js';

// Turnstile widget "DuganLabs landing pages (staging)": public sitekey every staging Worker uses.
const STAGING_SITEKEY = '0x4AAAAAAGUyuK_Dx6XpaYx2';

const USAGE = 'usage: new-app.mjs <domain> [--ready] [--live] [--prod] [--billing=greenput] [--sitekey=0x...] [--no-sync] [--checklist] [--preflight]';
const [domain, ...flags] = process.argv.slice(2);
if (!domain || !/^[a-z0-9-]+\.[a-z]{2,}$/.test(domain)) {
  console.error(USAGE);
  process.exit(2);
}
const name = domain.split('.')[0];
const dir = join('apps', name);
const todo = !flags.includes('--ready');
const live = flags.includes('--live'); // domain has a live site today; prod cut-over waits for its move to private.<domain>
const preflight = flags.includes('--preflight'); // read-only: no sitekey pick, no writes, no network
const prod = flags.includes('--prod'); // production unblocked from the first merge (live steps already done)
const billing = flags.find((f) => f.startsWith('--billing='))?.split('=')[1];
if (billing && !['duganlabs', 'greenput'].includes(billing)) {
  console.error('new-app: --billing must be duganlabs or greenput');
  process.exit(2);
}

// Signup sitekey: --sitekey, else the first production widget with room (max 10 hostnames).
const sitekey = flags.find((f) => f.startsWith('--sitekey='))?.split('=')[1]
  ?? Object.entries(TURNSTILE_WIDGETS).find(([, hosts]) => hosts.length < 10)?.[0];
if (!preflight && (!sitekey || !(sitekey in TURNSTILE_WIDGETS))) {
  console.error('new-app: no Turnstile widget with room; pass --sitekey=<a key in TURNSTILE_WIDGETS> (libs/greenput/src/signup.js)');
  process.exit(2);
}

/**
 * Steps that touch live state. new-app never does them; each names who does it. The third entry says
 * how --preflight treats the step: 'repo' (checkable from the repo), 'manual' (live only) or 'both'.
 */
function liveSteps(d, n, key = sitekey) {
  return [
    ['Cloudflare zone for ' + d + ' in the DuganLabs account (registrar nameservers)', 'Warren (registrar login), CTO adds the zone', 'manual'],
    ['DNS: none by hand. The production deploy attaches ' + d + ', www.' + d + ' and private.' + d + ' as Worker custom domains (wrangler.toml routes)', 'SEM merges, CTO watches the deploy', 'manual'],
    ['Worker route: remove stages.production.blocked from apps/' + n + '/deploy.json in the go-live PR; deploy.yml then ships dl-' + n + ' (staging deploys from the first merge)', 'SEM', 'repo'],
    ['D1 tenant row: tenants (name, slug ' + n + ', domain ' + d + ') in dl-leads and dl-leads-staging', 'CAO (signup vertical)', 'manual'],
    ['Doppler config: OWNER_EMAILS for dl-' + n + ' in duganlabs (pushed with wrangler secret bulk at deploy; never committed)', 'CTO (Doppler duganlabs)', 'manual'],
    ['Turnstile: add ' + d + ' to widget ' + key + ' (infra/cloudflare/turnstile.tf, a Cloudflare settings change: ask Chief) and to TURNSTILE_WIDGETS in libs/greenput/src/signup.js; until then nx check fails on the widget', 'CTO for the widget, CAO for signup.js', 'both'],
    ['Signup: none by hand. content.json signup.enabled is on with sitekey ' + key + '; the Signup synthetic covers the apex once it is live', 'CAO (signup vertical)', 'repo'],
    ['Brand: add content.brand, run pnpm brand:build ' + n + ', then pass brandAssets in src/index.js', 'CAO, CDO review', 'repo'],
  ];
}

function printChecklist() {
  console.log('\nLive steps for ' + domain + ' (new-app does none of these):');
  liveSteps(domain, name).forEach(([step, owner], i) => console.log('  ' + (i + 1) + '. ' + step + ' [owner: ' + owner + ']'));
  console.log('\nBefore the go-live PR: node tools/scripts/new-app.mjs ' + domain + ' --preflight (read-only; exits 1 while a repo-side step is open).');
  console.log('\nIn the repo next: pnpm install, then (once the widget lists the domain, step 6) pnpm exec nx run ' + name + ':build && node tools/pm/sync.mjs --check, and open the PR.');
}

/** Files tools/brand/build.mjs writes into apps/<name>/brand (a test keeps this list equal to a built site's). */
const BRAND_FILES = ['assets.generated.js', 'apple-touch-icon.png', 'favicon-coming-soon-v1.ico', 'favicon-coming-soon-v1.png', 'favicon-coming-soon-v1.svg', 'favicon-dark.png', 'favicon-light.png', 'favicon.ico', 'favicon.svg', 'logo-dark.svg', 'logo-light.svg', 'og-home.png', 'og-privacy.png', 'og-terms.png'];

/**
 * --preflight: read-only go-live check of the repo-side onboarding steps (duganlabs T61, F34). It reads
 * apps/<name>/ and libs/greenput/src/signup.js relative to the current directory (the repo root), writes
 * nothing and makes no network call. Each repo-checkable step prints "ok" or "open"; every step that only
 * a person can do prints "manual: <owner>". Exit 1 while any repo-checkable step is open.
 */
async function runPreflight() {
  const shown = 'apps/' + name;
  const text = (f) => { try { return readFileSync(join(dir, f), 'utf8'); } catch { return null; } };
  const json = (f) => { const t = text(f); if (t === null) return undefined; try { return JSON.parse(t); } catch { return null; } };
  let widgets = TURNSTILE_WIDGETS;
  const local = join(process.cwd(), 'libs/greenput/src/signup.js');
  if (existsSync(local)) widgets = (await import(pathToFileURL(local).href)).TURNSTILE_WIDGETS ?? widgets;
  const content = json('content.json');
  const results = [];
  const check = (label, errors) => results.push({ label, errors });

  // 1. content.json tenant contract. The widget half of it is its own line below, so it is not counted twice.
  const key = content?.signup?.turnstileSitekey;
  if (content === undefined) check('content.json tenant contract (validateTenant)', [shown + '/content.json is missing (run new-app first)']);
  else if (content === null) check('content.json tenant contract (validateTenant)', [shown + '/content.json is not valid JSON']);
  else {
    const withDomain = typeof key === 'string' ? { ...widgets, [key]: [...(widgets[key] ?? []), domain] } : widgets;
    const errors = validateTenant(content, { widgets: withDomain });
    if (content.domain !== domain) errors.unshift('domain: content.json says ' + JSON.stringify(content.domain) + ', not ' + domain);
    check('content.json tenant contract (validateTenant)', errors);
  }
  // 2. The sitekey's widget lists the domain in TURNSTILE_WIDGETS.
  check('Turnstile widget ' + (typeof key === 'string' ? key : '(no signup.turnstileSitekey)') + ' lists ' + domain + ' in TURNSTILE_WIDGETS (libs/greenput/src/signup.js)',
    typeof key === 'string' && sitekeyAllows(key, domain, widgets) ? [] : ['not listed: add the hostname to the widget, then to TURNSTILE_WIDGETS']);
  // 3. Brand assets are committed (content.brand and every file pnpm brand:build writes).
  const missing = BRAND_FILES.filter((f) => !existsSync(join(dir, 'brand', f)));
  check('brand assets (content.brand and ' + shown + '/brand/*)', [
    ...(content && typeof content === 'object' && content.brand ? [] : ['content.brand is not set']),
    ...(missing.length ? ['missing ' + missing.join(', ') + ' (run pnpm brand:build ' + name + ')'] : []),
  ]);
  // 4. deploy.json: production is unblocked (the go-live PR removes stages.production.blocked).
  const deploy = json('deploy.json');
  const blocked = deploy?.stages?.production?.blocked;
  check('deploy.json production unblocked (go-live PR removes stages.production.blocked)',
    deploy === undefined ? [shown + '/deploy.json is missing'] : deploy === null || !deploy.stages?.production ? [shown + '/deploy.json is not a valid deploy file'] : blocked ? ['still blocked: ' + blocked] : []);
  // 5. The pm/ board exists.
  const pmMissing = ['product.md', 'cards', 'pm.generated.js'].filter((f) => !existsSync(join(dir, 'pm', f)));
  check('pm board (' + shown + '/pm/product.md, cards/, pm.generated.js)', pmMissing.length ? ['missing ' + pmMissing.join(', ') + ' (run new-app, then node tools/pm/sync.mjs)'] : []);

  console.log('Preflight for ' + domain + ' (read-only, no network; ' + shown + '):');
  for (const { label, errors } of results) {
    console.log('  ' + (errors.length ? 'open  ' : 'ok    ') + label);
    for (const e of errors) console.log('          - ' + e);
  }
  for (const [step, owner, kind] of liveSteps(domain, name, typeof key === 'string' ? key : sitekey)) if (kind !== 'repo') console.log('  manual: ' + owner + ' | ' + step);
  const open = results.filter((r) => r.errors.length).length;
  console.log('\n' + (open ? open + ' repo-side step(s) open: not ready for the go-live PR.' : 'Every repo-side step is ok; the manual steps above are still the owners\' to confirm.'));
  process.exit(open ? 1 : 0);
}

if (preflight) await runPreflight();

if (flags.includes('--checklist')) {
  printChecklist();
  process.exit(0);
}

mkdirSync(join(dir, 'src'), { recursive: true });
const put = (f, s) => {
  const p = join(dir, f);
  if (existsSync(p)) return console.log('keep  ' + p);
  writeFileSync(p, s);
  console.log('write ' + p);
};

const NEUTRAL = { accent: '#1d1d1f', accentInk: '#ffffff', accentDark: '#f5f5f7', accentInkDark: '#111113', accentStrongDark: '#f5f5f7' };
const hosting = billing ? { billing } : {};
const signup = { enabled: true, turnstileSitekey: sitekey }; // onboarding vertical #1 (libs/greenput/src/signup.js)
const loader = { gtm: { enabled: false } }; // duganlabs T23 / F21: shared consent loader; GTM off until the app opts in via content.json loader.gtm
put('content.json', JSON.stringify(todo
  ? { name: domain, domain, source: name, status: 'coming-soon', todo: true, ...hosting, signup, loader, theme: NEUTRAL }
  : { name, domain, source: name, status: 'coming-soon', ...hosting, signup, loader, headline: name + ' is coming soon', idea: domain + ' is currently in development.', theme: NEUTRAL }, null, 2) + '\n');

put('src/index.js', '// ' + domain + ': GreenPut tenant (ADR 0008), scaffolded by tools/scripts/new-app.mjs.\n'
  + '// createTenant is BaseNative createSite plus GreenPut (footer credit, lead and signup flow);\n'
  + '// the owner PM board is mounted at private.<domain>/pm from pm/pm.generated.js.\n'
  + '// Brand: add content.brand, run pnpm brand:build ' + name + ', then import ../brand/assets.generated.js\n'
  + '// and pass it as brandAssets.\n'
  + '// Signup: the email signup vertical is on from content.json signup (docs/greenput/onboarding-micro-site.md);\n'
  + '// never add form or lead code here.\n'
  + "import { createTenant } from '@duganlabs/greenput';\n"
  + "import { mountPmBoard } from '@duganlabs/pm';\n"
  + "import content from '../content.json';\n"
  + "import pm from '../pm/pm.generated.js';\n\n"
  + 'export default mountPmBoard({ content, pm, createSite: createTenant });\n');

put('wrangler.toml', '# ' + domain + ': GreenPut tenant site Worker (libs/greenput createTenant).\n'
  + '# Config as code, scaffolded by tools/scripts/new-app.mjs. Production stays blocked in\n'
  + '# deploy.json until the live steps are done (node tools/scripts/new-app.mjs ' + domain + ' --checklist).\n'
  + 'name = "dl-' + name + '"\n'
  + 'main = "src/index.js"\n'
  + 'compatibility_date = "2026-11-01"\n'
  + 'workers_dev = false\n\n'
  + 'observability = { enabled = true }\n\n'
  + '# Every public page is served by this Worker; private.<domain> is the owner area,\n'
  + '# gated by the shared owner passkey login (libs/basenative auth).\n'
  + 'routes = [\n'
  + '  { pattern = "' + domain + '", custom_domain = true },\n'
  + '  { pattern = "www.' + domain + '", custom_domain = true },\n'
  + '  { pattern = "private.' + domain + '", custom_domain = true }, # owner area: hub, leads, passkey login\n'
  + ']\n\n'
  + '[[services]]\n'
  + 'binding = "LEADS"\n'
  + 'service = "dl-leads"\n\n'
  + '# Secrets (never committed; this repo is public). Pushed from Doppler\n'
  + '# duganlabs/repository at deploy with `wrangler secret bulk`:\n'
  + '#   OWNER_EMAILS   who may open private.<domain> (passkey gate)\n'
  + '[vars]\n'
  + 'TURNSTILE_SITE_KEY = "' + sitekey + '" # same public key as content.json signup.turnstileSitekey\n\n'
  + '[env.staging]\n'
  + 'name = "dl-' + name + '-staging"\n'
  + 'workers_dev = true\n'
  + 'routes = []\n'
  + '[[env.staging.services]]\n'
  + 'binding = "LEADS"\n'
  + 'service = "dl-leads-staging"\n'
  + '[env.staging.vars]\n'
  + 'PRIVATE_HOST = "dl-' + name + '-staging.greenput.workers.dev" # staging exercises the private-host owner area\n'
  + 'TURNSTILE_SITE_KEY = "' + STAGING_SITEKEY + '" # Turnstile widget "DuganLabs landing pages (staging)" (public)\n');

const production = live
  ? { env: null, url: 'https://' + domain, blocked: 'cut-over pending: move the current ' + domain + ' site to private.' + domain + ' (behind Access) first; see PLAN.md migration order' }
  : prod
    ? { env: null, url: 'https://' + domain }
    : { env: null, url: 'https://' + domain, blocked: 'live steps pending: node tools/scripts/new-app.mjs ' + domain + ' --checklist' };
put('deploy.json', JSON.stringify({
  $schema: '../../tools/deploy/deploy.schema.json',
  kind: 'worker',
  config: 'apps/' + name + '/wrangler.toml',
  artifact: 'dist/apps/' + name + '/index.js',
  stages: {
    staging: { env: 'staging', url: 'https://dl-' + name + '-staging.greenput.workers.dev' },
    production,
  },
  lighthouse: ['/', '/login'],
}, null, 2) + '\n');

// Targets (check/build/serve/deploy) are inferred from content.json by
// tools/nx/coming-soon-site.js; project.json only carries identity.
put('project.json', JSON.stringify({
  name,
  $schema: '../../node_modules/nx/schemas/project-schema.json',
  projectType: 'application',
  sourceRoot: 'apps/' + name + '/src',
  tags: ['scope:site', 'type:coming-soon'],
  implicitDependencies: ['greenput-kit', 'pm'],
}, null, 2) + '\n');

put('package.json', JSON.stringify({
  name: '@duganlabs/app-' + name,
  license: 'Apache-2.0',
  private: true,
  type: 'module',
  dependencies: { '@duganlabs/greenput': 'workspace:*', '@duganlabs/pm': 'workspace:*' },
}, null, 2) + '\n');

// PM files come from the existing seed (product.md from content.json, cards/, empty briefs/).
// A second run leaves product.md, cards/, briefs/ and content.json untouched.
const seeded = seedApp(name);
if (seeded.action === 'seed') console.log('write ' + join(dir, 'pm') + '/ (product.md, cards/T1.md, cards/T2.md, briefs/.gitkeep)');
else if (seeded.action === 'keep') console.log('keep  ' + join(dir, 'pm') + '/');
else {
  console.error('new-app: ' + name + ' has no content.json to seed pm/ from');
  process.exit(1);
}

// The Worker imports pm/pm.generated.js, so write it now: the site builds before any sync.
const hasEpics = existsSync(EPICS_FILE);
const gen = join(dir, 'pm', 'pm.generated.js');
if (existsSync(gen)) console.log('keep  ' + gen);
else {
  const e = hasEpics ? readEpics('.') : null;
  writeFileSync(gen, generatedPm(readApp(name, { epics: e && !e.errors.length ? e.epics : null })));
  console.log('write ' + gen);
}

// The uncommitted board views (BOARD.md files, pm.generated.js) and the repo index list every app: regenerate both.
if (hasEpics && !flags.includes('--no-sync')) {
  const sync = fileURLToPath(new URL('../pm/sync.mjs', import.meta.url));
  const r = spawnSync(process.execPath, [sync], { stdio: 'inherit' });
  if (r.status !== 0) {
    console.error('new-app: tools/pm/sync.mjs failed; fix the errors above and run it again');
    process.exit(1);
  }
  if (existsSync('tools/repo-index/build.mjs')) {
    const idx = spawnSync(process.execPath, ['tools/repo-index/build.mjs'], { stdio: 'inherit' });
    if (idx.status !== 0) {
      console.error('new-app: tools/repo-index/build.mjs failed; fix the errors above and run it again');
      process.exit(1);
    }
  }
}

printChecklist();
