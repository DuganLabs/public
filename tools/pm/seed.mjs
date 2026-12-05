#!/usr/bin/env node
// node tools/pm/seed.mjs [app...]  Starts apps/<app>/pm/ for apps that have none yet:
// product.md (vision from content.json), BOARD.md (the epic E1 cards) and an empty briefs/.
// Never overwrites: once seeded, the files belong to the owner and the PM agents.
// Unknowns stay out (AGENTS.md: don't invent facts); the product-manager agent writes briefs.
import { readFileSync, writeFileSync, mkdirSync, readdirSync, existsSync } from 'node:fs';
import { serializeBoard } from '../../libs/pm/src/model.js';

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
    `- [done] R1 — Standard landing on ${c.domain} (libs/coming-soon)`,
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
    { id: 'T2', kind: 'task', status: 'proposed', title: 'First product-manager pass: briefs from content.json and the README/PRD', props: { epic: 'E1', roadmap: 'R2', size: 'S', lane: 'openclaw@mini' } },
  ];
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const only = process.argv.slice(2);
  const apps = readdirSync('apps').filter((a) => existsSync(`apps/${a}/content.json`) && (!only.length || only.includes(a)));
  for (const app of apps) {
    const dir = `apps/${app}/pm`;
    if (existsSync(`${dir}/BOARD.md`)) { console.log(`${app}: already has pm/, left alone`); continue; }
    const c = JSON.parse(readFileSync(`apps/${app}/content.json`, 'utf8'));
    mkdirSync(`${dir}/briefs`, { recursive: true });
    writeFileSync(`${dir}/product.md`, seedProduct(c));
    writeFileSync(`${dir}/BOARD.md`, serializeBoard({ name: c.name, cards: seedCards(app) }));
    writeFileSync(`${dir}/briefs/.gitkeep`, '');
    console.log(`${app}: seeded ${dir}/ (run node tools/pm/sync.mjs next)`);
  }
}
