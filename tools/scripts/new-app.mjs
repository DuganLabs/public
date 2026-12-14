#!/usr/bin/env node
// Scaffold a DuganLabs micro-site as a GreenPut tenant (ADR 0008, duganlabs F33).
//   node tools/scripts/new-app.mjs <domain> [--ready] [--live] [--prod] [--billing=greenput] [--sitekey=0x...] [--no-sync]
//   node tools/scripts/new-app.mjs <domain> --checklist      # print the live steps only, write nothing
// Writes apps/<name>/{content.json,src/index.js,wrangler.toml,deploy.json,project.json,package.json}:
// a createTenant Worker (BaseNative createSite plus GreenPut: footer credit, lead and signup
// flow) with the owner PM board at private.<domain>/pm, and the email signup vertical switched on
// (content.json signup; docs/greenput/onboarding-micro-site.md). Seeds apps/<name>/pm/ (product.md,
// BOARD.md, briefs/.gitkeep) via tools/pm/seed.mjs and writes pm/pm.generated.js, then runs
// tools/pm/sync.mjs (root BOARD.md and the repo index) when the repo has pm/EPICS.md.
// The signup synthetic (tools/synthetic/signup-check.mjs) finds the app by its content.json.
// Existing files are never overwritten. Nothing live is touched: production stays blocked in
// deploy.json until the printed live steps are done (--prod leaves it unblocked).
import { mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { seedApp } from '../pm/seed.mjs';
import { readApp, readEpics, generatedPm, EPICS_FILE } from '../pm/lib.mjs';
import { TURNSTILE_WIDGETS } from '../../libs/greenput/src/signup.js';

// Turnstile widget "DuganLabs landing pages (staging)": public sitekey every staging Worker uses.
const STAGING_SITEKEY = '0x4AAAAAAGUyuK_Dx6XpaYx2';

const USAGE = 'usage: new-app.mjs <domain> [--ready] [--live] [--prod] [--billing=greenput] [--sitekey=0x...] [--no-sync] [--checklist]';
const [domain, ...flags] = process.argv.slice(2);
if (!domain || !/^[a-z0-9-]+\.[a-z]{2,}$/.test(domain)) {
  console.error(USAGE);
  process.exit(2);
}
const name = domain.split('.')[0];
const dir = join('apps', name);
const todo = !flags.includes('--ready');
const live = flags.includes('--live'); // domain has a live site today; prod cut-over waits for its move to private.<domain>
const prod = flags.includes('--prod'); // production unblocked from the first merge (live steps already done)
const billing = flags.find((f) => f.startsWith('--billing='))?.split('=')[1];
if (billing && !['duganlabs', 'greenput'].includes(billing)) {
  console.error('new-app: --billing must be duganlabs or greenput');
  process.exit(2);
}

// Signup sitekey: --sitekey, else the first production widget with room (max 10 hostnames).
const sitekey = flags.find((f) => f.startsWith('--sitekey='))?.split('=')[1]
  ?? Object.entries(TURNSTILE_WIDGETS).find(([, hosts]) => hosts.length < 10)?.[0];
if (!sitekey || !(sitekey in TURNSTILE_WIDGETS)) {
  console.error('new-app: no Turnstile widget with room; pass --sitekey=<a key in TURNSTILE_WIDGETS> (libs/greenput/src/signup.js)');
  process.exit(2);
}

/** Steps that touch live state. new-app never does them; each names who does it. */
function liveSteps(d, n) {
  return [
    ['Cloudflare zone for ' + d + ' in the DuganLabs account (registrar nameservers)', 'Warren (registrar login), CTO adds the zone'],
    ['DNS: none by hand. The production deploy attaches ' + d + ', www.' + d + ' and private.' + d + ' as Worker custom domains (wrangler.toml routes)', 'SEM merges, CTO watches the deploy'],
    ['Worker route: remove stages.production.blocked from apps/' + n + '/deploy.json in the go-live PR; deploy.yml then ships dl-' + n + ' (staging deploys from the first merge)', 'SEM'],
    ['D1 tenant row: tenants (name, slug ' + n + ', domain ' + d + ') in dl-leads and dl-leads-staging', 'CAO (signup vertical)'],
    ['Doppler config: OWNER_EMAILS for dl-' + n + ' in duganlabs (pushed with wrangler secret bulk at deploy; never committed)', 'CTO (Doppler duganlabs)'],
    ['Turnstile: add ' + d + ' to widget ' + sitekey + ' (infra/cloudflare/turnstile.tf, a Cloudflare settings change: ask Chief) and to TURNSTILE_WIDGETS in libs/greenput/src/signup.js; until then nx check fails on the widget', 'CTO for the widget, CAO for signup.js'],
    ['Signup: none by hand. content.json signup.enabled is on with sitekey ' + sitekey + '; the Signup synthetic covers the apex once it is live', 'CAO (signup vertical)'],
    ['Brand: add content.brand, run pnpm brand:build ' + n + ', then pass brandAssets in src/index.js', 'CAO, CDO review'],
  ];
}

function printChecklist() {
  console.log('\nLive steps for ' + domain + ' (new-app does none of these):');
  liveSteps(domain, name).forEach(([step, owner], i) => console.log('  ' + (i + 1) + '. ' + step + ' [owner: ' + owner + ']'));
  console.log('\nIn the repo next: pnpm install, then (once the widget lists the domain, step 6) pnpm exec nx run ' + name + ':build && node tools/pm/sync.mjs --check, and open the PR.');
}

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
put('content.json', JSON.stringify(todo
  ? { name: domain, domain, source: name, status: 'coming-soon', todo: true, ...hosting, signup, theme: NEUTRAL }
  : { name, domain, source: name, status: 'coming-soon', ...hosting, signup, headline: name + ' is coming soon', idea: domain + ' is currently in development.', theme: NEUTRAL }, null, 2) + '\n');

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

// PM files come from the existing seed (product.md from content.json, BOARD.md, empty briefs/).
// A second run leaves product.md, BOARD.md, briefs/ and content.json untouched.
const seeded = seedApp(name);
if (seeded.action === 'seed') console.log('write ' + join(dir, 'pm') + '/ (product.md, BOARD.md, briefs/.gitkeep)');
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

// Root BOARD.md and the repo index list every app: regenerate them so pm sync --check passes.
if (hasEpics && !flags.includes('--no-sync')) {
  const sync = fileURLToPath(new URL('../pm/sync.mjs', import.meta.url));
  const args = existsSync('tools/repo-index/build.mjs') ? [] : ['--no-index'];
  const r = spawnSync(process.execPath, [sync, ...args], { stdio: 'inherit' });
  if (r.status !== 0) {
    console.error('new-app: tools/pm/sync.mjs failed; fix the errors above and run it again');
    process.exit(1);
  }
}

printChecklist();
