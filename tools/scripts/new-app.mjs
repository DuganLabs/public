#!/usr/bin/env node
// Scaffold a standard DuganLabs domain app from the coming-soon kit.
//   node tools/scripts/new-app.mjs <domain> [--todo] [--live]
// Writes apps/<name>/{content.json,src/index.js,wrangler.toml,deploy.json,project.json,package.json}
// and seeds apps/<name>/pm/ (product.md, BOARD.md, briefs/.gitkeep) via tools/pm/seed.mjs.
// Existing files are never overwritten. The seed does not write project.md.
import { mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { seedApp } from '../pm/seed.mjs';

const [domain, ...flags] = process.argv.slice(2);
if (!domain || !/^[a-z0-9-]+\.[a-z]{2,}$/.test(domain)) {
  console.error('usage: new-app.mjs <domain> [--todo] [--live]');
  process.exit(2);
}
const name = domain.split('.')[0];
const dir = join('apps', name);
const todo = flags.includes('--todo') || !flags.includes('--ready');
const live = flags.includes('--live'); // domain has a live site today; prod cut-over waits for its move to private.<domain>
mkdirSync(join(dir, 'src'), { recursive: true });
const put = (f, s) => {
  const p = join(dir, f);
  if (existsSync(p)) return console.log(`keep  ${p}`);
  writeFileSync(p, s);
  console.log(`write ${p}`);
};

const NEUTRAL = { accent: '#1d1d1f', accentInk: '#ffffff', accentDark: '#f5f5f7', accentInkDark: '#111113', accentStrongDark: '#f5f5f7' };
put('content.json', JSON.stringify(todo
  ? { name: domain, domain, source: name, status: 'coming-soon', todo: true, theme: NEUTRAL }
  : { name, domain, source: name, status: 'coming-soon', headline: `${name} is coming soon`, idea: `${domain} is currently in development.`, theme: NEUTRAL }, null, 2) + '\n');

put('src/index.js', `import { createSite } from '@duganlabs/coming-soon';
import content from '../content.json';

export default createSite(content);
`);

put('wrangler.toml', `# ${domain}: standard DuganLabs site Worker (libs/coming-soon).
# Config as code. Nothing here has been deployed; routes go live only with
# the owner's approval (PLAN.md D2 for live sites).
name = "dl-${name}"
main = "src/index.js"
compatibility_date = "2026-11-01"
workers_dev = false

observability = { enabled = true }

# Every public page is served by this Worker; /app/* and private.<domain> are
# gated by the shared owner passkey login (libs/coming-soon).
routes = [
  { pattern = "${domain}", custom_domain = true },
  { pattern = "www.${domain}", custom_domain = true },
]

[[services]]
binding = "LEADS"
service = "dl-leads"

# Secrets (never committed; this repo is public). Pushed from Doppler
# duganlabs/repository at deploy with \`wrangler secret bulk\`:
#   OWNER_EMAILS   who may open /app and private.<domain> (passkey gate)
[vars]
TURNSTILE_SITE_KEY = "TODO-phase3"          # public site key (infra/cloudflare/turnstile.tf)

[env.staging]
name = "dl-${name}-staging"
workers_dev = true
routes = []
[[env.staging.services]]
binding = "LEADS"
service = "dl-leads-staging"
[env.staging.vars]
TURNSTILE_SITE_KEY = "TODO-phase3"
`);

put('deploy.json', JSON.stringify({
  $schema: '../../tools/deploy/deploy.schema.json',
  kind: 'worker',
  config: `apps/${name}/wrangler.toml`,
  artifact: `dist/apps/${name}/index.js`,
  stages: {
    staging: { env: 'staging', url: `https://dl-${name}-staging.greenput.workers.dev` },
    production: live
      ? { env: null, url: `https://${domain}`, blocked: `cut-over pending: move the current ${domain} site to private.${domain} (behind Access) first; see PLAN.md migration order` }
      : { env: null, url: `https://${domain}` },
  },
  lighthouse: ['/', '/login'],
}, null, 2) + '\n');

// Targets (check/build/serve/deploy) are inferred from content.json by
// tools/nx/coming-soon-site.js; project.json only carries identity.
put('project.json', JSON.stringify({
  name,
  $schema: '../../node_modules/nx/schemas/project-schema.json',
  projectType: 'application',
  sourceRoot: `apps/${name}/src`,
  tags: ['scope:site', 'type:coming-soon'],
  implicitDependencies: ['coming-soon'],
}, null, 2) + '\n');

put('package.json', JSON.stringify({ name: `@duganlabs/app-${name}`, private: true, type: 'module', dependencies: { '@duganlabs/coming-soon': 'workspace:*' } }, null, 2) + '\n');

// PM files come from the existing seed (product.md from content.json, BOARD.md, empty briefs/).
// A second run leaves product.md, BOARD.md, briefs/ and content.json untouched.
const seeded = seedApp(name);
if (seeded.action === 'seed') console.log(`write ${join(dir, 'pm')}/ (product.md, BOARD.md, briefs/.gitkeep)`);
else if (seeded.action === 'keep') console.log(`keep  ${join(dir, 'pm')}/`);
else {
  console.error(`new-app: ${name} has no content.json to seed pm/ from`);
  process.exit(1);
}
