#!/usr/bin/env node
// Fails the build if an app's content.json breaks the kit contract or the GreenPut tenant
// contract (including onboarding vertical #1: a working apex email signup).
import { readFileSync } from 'node:fs';
import { validateContent } from '../../libs/coming-soon/src/content.js';
import { validateTenant } from '../../libs/greenput/src/tenant.js';
let bad = 0;
for (const f of process.argv.slice(2)) {
  const c = JSON.parse(readFileSync(f, 'utf8'));
  const errs = [...validateContent(c), ...validateTenant(c)];
  if (errs.length) { bad++; console.error(`✗ ${f}\n  - ${errs.join('\n  - ')}`); } else console.log(`✓ ${f}`);
}
process.exit(bad ? 1 : 0);
