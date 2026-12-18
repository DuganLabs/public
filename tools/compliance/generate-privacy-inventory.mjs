#!/usr/bin/env node
// greenput T14 (brief F12): Deterministic privacy inventory + notice-at-collection + privacy-policy DRAFT generator,
// version history, and CI freshness/drift check.
// Usage:
//   node tools/compliance/generate-privacy-inventory.mjs          # write docs/compliance/privacy/**
//   node tools/compliance/generate-privacy-inventory.mjs --check  # exit 1 on drift (artifacts, history, or undeclared form field)
import { mkdirSync, readFileSync, writeFileSync, existsSync, readdirSync, realpathSync } from 'node:fs';
import { dirname, resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildPrivacyArtifacts,
  checkInventoryDrift,
  nextVersionHistory,
  scanSites,
  serializeVersionHistory,
  validatePrivacyInventory,
} from '../../services/leads/src/privacy-inventory.js';

const argRoot = process.argv.find((a) => a.startsWith('--root='));
const ROOT = argRoot ? resolve(argRoot.slice(7)) : resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const checkOnly = process.argv.includes('--check');
const HISTORY = 'docs/compliance/privacy/version-history.json';

const readFile = (rel) => {
  const abs = resolve(ROOT, rel);
  return existsSync(abs) ? readFileSync(abs, 'utf8') : null;
};

export function listSites() {
  const appsDir = resolve(ROOT, 'apps');
  const out = [];
  for (const d of readdirSync(appsDir, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name).sort()) {
    for (const sub of ['', 'www/']) {
      const contentPath = 'apps/' + d + '/' + sub + 'content.json';
      if (existsSync(resolve(ROOT, contentPath))) {
        const entry = 'apps/' + d + '/' + sub + 'src/index.js';
        out.push({ site: d, contentPath, entryPath: existsSync(resolve(ROOT, entry)) ? entry : null });
        break;
      }
    }
  }
  return out;
}

export function run() {
  const problems = [];
  const v = validatePrivacyInventory();
  if (!v.ok) problems.push(...v.errors.map((e) => 'inventory invalid: ' + e));
  const scanned = scanSites({ readFile, listSites });
  problems.push(...checkInventoryDrift(scanned));

  const artifacts = buildPrivacyArtifacts();
  let previous = null;
  const histRaw = readFile(HISTORY);
  if (histRaw) {
    try { previous = JSON.parse(histRaw); } catch { problems.push('version history is not valid JSON'); }
  }
  // History only advances from valid content; a drifted scan must not mint a new policy version.
  const history = nextVersionHistory(previous, artifacts);
  if (checkOnly && previous) {
    const prevVersions = previous.versions ?? [];
    const kept = history.versions.slice(0, prevVersions.length);
    if (JSON.stringify(kept) !== JSON.stringify(prevVersions)) problems.push('version history rewrites an earlier version');
  }
  artifacts.set(HISTORY, serializeVersionHistory(history));

  let drifted = false;
  for (const [rel, content] of artifacts) {
    const abs = resolve(ROOT, rel);
    if (checkOnly) {
      if (!existsSync(abs)) { console.error('privacy-inventory: missing artifact ' + rel + ' (run pnpm compliance:privacy)'); drifted = true; continue; }
      const actual = readFileSync(abs, 'utf8').replace(/\r\n/g, '\n');
      if (actual !== content) { console.error('privacy-inventory: drifted artifact ' + rel + ' (run pnpm compliance:privacy)'); drifted = true; }
    } else if (problems.length === 0) {
      mkdirSync(dirname(abs), { recursive: true });
      writeFileSync(abs, content, 'utf8');
      console.log('privacy-inventory: wrote ' + rel);
    }
  }
  if (problems.length) {
    for (const p of problems) console.error('privacy-inventory: ' + p);
    return 1;
  }
  if (checkOnly) {
    if (drifted) return 1;
    console.log('privacy-inventory: ok (' + artifacts.size + ' artifacts fresh, ' + scanned.length + ' sites scanned, no undeclared form fields)');
  }
  return 0;
}

// realpath both sides: on macOS the temp dir (/var -> /private/var) is a symlink, so plain paths differ.
const isMain = (() => {
  if (!process.argv[1]) return false;
  try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); } catch { return false; }
})();
if (isMain) process.exit(run());
