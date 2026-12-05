#!/usr/bin/env node
// node tools/pm/seed.mjs [app...]  Seeds apps/<app>/pm/{product,project}.md from repo facts
// (content.json, the app's sub-product PRD/README) for apps that don't have them yet.
// Never overwrites: once seeded, the markdown belongs to the owner and the PM agents.
// Unknowns stay out (AGENTS.md: don't invent facts); the PM agents fill gaps through PRs.
import { readFileSync, writeFileSync, mkdirSync, readdirSync, existsSync } from 'node:fs';

// Sub-products that live in their own folder next to the domain's coming-soon Worker.
const SUBPRODUCTS = {
  basenative: [{ dir: 'apps/basenative-framework', doc: 'apps/basenative-framework/workspace/docs/PRD.md', what: 'BaseNative framework (packages, docs site)' }],
  greenput: [{ dir: 'apps/greenput-platform', doc: 'apps/greenput-platform/workspace/docs/PRD.md', what: 'GreenPut platform (app, api, tenant sites)' }],
  pendingbusiness: [{ dir: 'apps/pendingbusiness-app', doc: 'apps/pendingbusiness-app/workspace/docs/PRD.md', what: 'PendingBusiness app (private.pendingbusiness.com)' }],
  t4bs: [{ dir: 'apps/t4bs-game', doc: 'apps/t4bs-game/docs/PRD.md', what: 'T4BS game' }],
  duganlabs: [{ dir: 'apps/duganlabs-private', doc: 'apps/duganlabs-private/README.md', what: 'Previous duganlabs.com site (private.duganlabs.com)' }],
};

// One extra persona per app, only where content.json itself names the audience.
const AUDIENCE = {
  basenative: ['Developer', 'Builds web UIs and wants accessible components on native HTML, in light and dark, without lock-in.'],
  greenput: ['Trade contractor', 'Wants booked jobs, paying one price per delivered lead instead of buying leads.'],
  pendingbusiness: ['Invited member', 'One of a small invited group; wants float captured and bills paid at the last responsible moment.'],
  t4bs: ['Player', 'Plays the daily phrase puzzle: pick a category, solve the hidden phrase, stake lives tile by tile.'],
  boxsized: ['Reader', 'Reads notes and essays from the work of building software.'],
  visitnorthwood: ['Local reader', 'Wants to know about the shops, people and happenings around Northwood.'],
};

const PM_LIVE = new Set(['basenative']); // apps whose Worker serves /pm in this change

function seed(app) {
  const c = JSON.parse(readFileSync(`apps/${app}/content.json`, 'utf8'));
  const src = readFileSync(`apps/${app}/src/index.js`, 'utf8');
  const apexOwner = /apexOwner:\s*true/.test(src);
  const live = PM_LIVE.has(app);
  const name = c.name;
  const vision = [c.headline && c.headline !== name ? `${c.headline}.` : '', c.idea ?? ''].filter(Boolean).join(' ').replace(/\.\./g, '.');
  const personas = [
    `- **Owner**: Runs ${name}; wants to see what's shipping and decide what's next from private.${c.domain}/pm.`,
    ...(AUDIENCE[app] ? [`- **${AUDIENCE[app][0]}**: ${AUDIENCE[app][1]}`] : []),
    ...(c.form === false ? [] : [`- **Visitor**: Finds ${c.domain}, wants to know what ${name} is, and can leave an email to hear more.`]),
  ];
  const roadmap = [
    `- [done] R1 — Standard landing on ${c.domain} (libs/coming-soon)`,
    '  - horizon: now',
    `  - why: Every DuganLabs domain shares one landing${c.form === false ? '' : ', lead form'} and privacy page.`,
    apexOwner
      ? `- [accepted] R2 — Owner area only on private.${c.domain} behind the shared passkey login`
      : `- [done] R2 — Owner area only on private.${c.domain} behind the shared passkey login`,
    '  - horizon: now',
    apexOwner
      ? `  - why: private.${c.domain} is still a separate app; the apex /app owner hub moves to private.* when they merge.`
      : '  - why: Replaced Cloudflare Access; nothing private lives on the apex.',
    ...(apexOwner ? [] : ['  - pr: https://github.com/DuganLabs/public/pull/86']),
    `- [${live ? 'review' : 'accepted'}] R3 — Product + project board at private.${c.domain}/pm (libs/pm)`,
    '  - horizon: now',
    '  - why: One PM model per app, run by product- and project-manager agents through PRs.',
  ];
  const specs = (SUBPRODUCTS[app] ?? []).filter((s) => existsSync(s.doc)).map((s, i) => [
    `- [accepted] S${i + 1} — ${s.what}`,
    `  - doc: ${s.doc}`,
  ].join('\n'));
  const metrics = c.form === false ? [] : [
    '- [accepted] K1 — Lead signups',
    `  - source: dl-leads D1, ${c.leadsScope === 'all' ? 'all sources' : `source=${c.source}`} (private.${c.domain}/leads)`,
    '  - target: todo',
  ];
  const product = [
    `# ${name} — product`, '',
    '## Vision', '', vision, '',
    '## Personas', '', ...personas, '',
    '## Roadmap', '', ...roadmap, '',
    '## Specs', '', ...specs, '',
    '## Metrics', '', ...metrics, '',
  ].join('\n');
  const project = [
    `# ${name} — project`, '',
    '## Milestones', '',
    `- [${live ? 'in_progress' : 'proposed'}] M1 — PM board live on private.${c.domain}/pm`,
    '  - roadmap: R3', '',
    '## Backlog', '',
    `- [${live ? 'review' : 'accepted'}] T1 — Serve /pm from the ${app} Worker (pmUpstream behind createPrivateGate)`,
    '  - roadmap: R3', '  - milestone: M1', '  - size: S',
    ...(live ? [] : ['  - lane: openclaw@mini']),
    '- [proposed] T2 — First product-manager pass: roadmap and specs from the README/PRD',
    '  - roadmap: R3', '  - milestone: M1', '  - size: S', '  - lane: openclaw@mini',
    '',
  ].join('\n');
  return { product, project };
}

const only = process.argv.slice(2);
const apps = readdirSync('apps').filter((a) => existsSync(`apps/${a}/content.json`) && (!only.length || only.includes(a)));
for (const app of apps) {
  const dir = `apps/${app}/pm`;
  if (existsSync(`${dir}/product.md`)) { console.log(`${app}: already seeded, left alone`); continue; }
  const { product, project } = seed(app);
  mkdirSync(dir, { recursive: true });
  writeFileSync(`${dir}/product.md`, product);
  writeFileSync(`${dir}/project.md`, project);
  console.log(`${app}: seeded ${dir}/product.md + project.md`);
}
