#!/usr/bin/env node
// node tools/pm/seed.mjs [app...]  Starts apps/<app>/pm/ for apps that have none yet:
// product.md (vision from content.json), cards/T1.md and cards/T2.md (the epic E1 cards) and an empty briefs/.
// Never overwrites: once seeded, the files belong to the owner and the PM agents.
// Unknowns stay out (AGENTS.md: don't invent facts); the TPM agent writes briefs.
import { readFileSync, writeFileSync, mkdirSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { serializeCard } from '../../libs/pm/src/model.js';

export function seedProduct(c) {
  const vision = [c.headline && c.headline !== c.name ? `${c.headline}.` : '', c.idea ?? ''].filter(Boolean).join(' ').replace(/\.\./g, '.');
  return [
    `# ${c.name} — product`, '',
    '## Vision', '', vision || 'todo', '',
    '## Personas', '',
    `- **Owner**: Runs ${c.name}; wants to see what's shipping and decide what's next from private.${c.domain}/pm.`,
    ...(c.form === false ? [] : [`- **Visitor**: Finds ${c.domain}, wants to know what ${c.name} is, and can leave an email to hear more.`]),
    '',
    '## Roadmap', '',
    `- [done] R1 — Standard landing on ${c.domain} (GreenPut tenant, libs/greenput)`,
    '  - horizon: now',
    `- [accepted] R2 — Product board and briefs at private.${c.domain}/pm (libs/pm)`,
    '  - horizon: now',
    '',
    '## Metrics', '',
    ...(c.form === false ? [] : ['- [accepted] K1 — Lead signups', `  - source: dl-leads D1, source=${c.source} (private.${c.domain}/leads)`, '  - target: todo']),
  ].join('\n').replace(/\n+$/, '\n');
}

export function seedCards(app) {
  return [
    { id: 'T1', kind: 'task', status: 'accepted', title: `Serve /pm from the ${app} Worker (pmUpstream behind createPrivateGate)`, props: { epic: 'E1', roadmap: 'R2', size: 'S', lane: 'openclaw@mini' } },
    { id: 'T2', kind: 'task', status: 'proposed', title: 'First TPM pass: briefs from content.json and the README/PRD', props: { epic: 'E1', roadmap: 'R2', size: 'S', lane: 'openclaw@mini' } },
  ];
}

/** Write apps/<app>/pm/{product.md,cards/T1.md,cards/T2.md,briefs/.gitkeep} from content.json. Never overwrites. */
export function seedApp(app, { root = '.' } = {}) {
  const dir = join(root, 'apps', app, 'pm');
  const contentPath = join(root, 'apps', app, 'content.json');
  if (!existsSync(contentPath)) return { app, action: 'missing', dir };
  if (existsSync(join(dir, 'product.md'))) return { app, action: 'keep', dir };
  const c = JSON.parse(readFileSync(contentPath, 'utf8'));
  mkdirSync(join(dir, 'briefs'), { recursive: true });
  mkdirSync(join(dir, 'cards'), { recursive: true });
  writeFileSync(join(dir, 'product.md'), seedProduct(c));
  for (const card of seedCards(app)) writeFileSync(join(dir, 'cards', `${card.id}.md`), serializeCard(card));
  writeFileSync(join(dir, 'briefs', '.gitkeep'), '');
  return { app, action: 'seed', dir };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const only = process.argv.slice(2);
  const apps = readdirSync('apps').filter((a) => existsSync(`apps/${a}/content.json`) && (!only.length || only.includes(a)));
  for (const app of apps) {
    const r = seedApp(app);
    if (r.action === 'keep') console.log(`${app}: already has pm/, left alone`);
    else if (r.action === 'seed') console.log(`${app}: seeded apps/${app}/pm/ (run node tools/pm/sync.mjs next)`);
  }
}
