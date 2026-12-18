#!/usr/bin/env node
// greenput T19 (brief F17): Deterministic ROPA + subprocessor registry generator and CI freshness check.
// Usage:
//   node tools/compliance/generate-ropa.mjs          # write docs/compliance/{ropa.json,subprocessors.json,subprocessors.md}
//   node tools/compliance/generate-ropa.mjs --check  # exit 1 if any generated artifact is missing or drifted
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildRopaDocument,
  buildSubprocessorFeed,
  buildSubprocessorMarkdown,
} from '../../services/leads/src/compliance-register.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const checkOnly = process.argv.includes('--check');

const artifacts = [
  {
    rel: 'docs/compliance/ropa.json',
    content: JSON.stringify(buildRopaDocument(), null, 2) + '\n',
  },
  {
    rel: 'docs/compliance/subprocessors.json',
    content: JSON.stringify(buildSubprocessorFeed(), null, 2) + '\n',
  },
  {
    rel: 'docs/compliance/subprocessors.md',
    content: buildSubprocessorMarkdown(),
  },
];

let drifted = false;
for (const { rel, content } of artifacts) {
  const abs = resolve(ROOT, rel);
  if (checkOnly) {
    if (!existsSync(abs)) {
      console.error('compliance-ropa: missing artifact ' + rel + ' (run pnpm compliance:ropa)');
      drifted = true;
      continue;
    }
    const actual = readFileSync(abs, 'utf8').replace(/\r\n/g, '\n');
    if (actual !== content) {
      console.error('compliance-ropa: drifted artifact ' + rel + ' (run pnpm compliance:ropa)');
      drifted = true;
    }
  } else {
    mkdirSync(dirname(abs), { recursive: true });
    writeFileSync(abs, content, 'utf8');
    console.log('compliance-ropa: wrote ' + rel);
  }
}

if (checkOnly) {
  if (drifted) process.exit(1);
  console.log('compliance-ropa: ok (' + artifacts.length + ' artifacts fresh)');
}
