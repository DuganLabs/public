#!/usr/bin/env node
// One-time backfill (Dec 5, 2026): add the required `tier:` and `worker:` header fields to every brief.
// tier defaults to 0 (script, no model). worker is the owning role from the brief's epic, plus 1 helper.
// Existing values are kept. Policy: docs/agentic/brief-dispatch-policy.md. Usage: node tools/pm/backfill-tier-worker.mjs
import { readdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const ROLE_BY_EPIC = {
  E1: 'TPM', // PM boards and briefs
  E2: 'CDO', // brand sheet
  E3: 'CAO', // owner area on private.<domain>
  E4: 'CDO', // OG cards
  E5: 'CAO', // PM platform phase 2 (code)
  E6: 'CDO', // design baseline
  E7: 'CIO', // usage and cost plan
  E8: 'CAO', E9: 'CAO', E10: 'CAO', E11: 'CAO', E12: 'CAO',
};
const root = new URL('../../', import.meta.url).pathname;
let changed = 0;
for (const app of readdirSync(join(root, 'apps'))) {
  const dir = join(root, 'apps', app, 'pm', 'briefs');
  if (!existsSync(dir)) continue;
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.md'))) {
    const path = join(dir, f);
    const md = readFileSync(path, 'utf8');
    const head = md.split('\n## ')[0];
    const epic = /^- epic: (E\d+)$/m.exec(head)?.[1];
    const add = [];
    if (!/^- tier: /m.test(head)) add.push('- tier: 0');
    if (!/^- worker: /m.test(head)) add.push(`- worker: ${ROLE_BY_EPIC[epic] ?? 'CAO'} +1`);
    if (!add.length) continue;
    const out = md.replace(/^(- owner: .*)$/m, `$1\n${add.join('\n')}`);
    if (out === md) throw new Error(`${app}/${f}: no "- owner:" line to anchor on`);
    writeFileSync(path, out);
    changed++;
  }
}
console.log(`backfill: ${changed} briefs updated`);
