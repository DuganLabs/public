#!/usr/bin/env node
// greenput T14 (brief F12): Deterministic privacy inventory + notice-at-collection + privacy-policy DRAFT generator,
// version history, and CI freshness/drift check.
// Usage:
//   node tools/compliance/generate-privacy-inventory.mjs          # write docs/compliance/privacy/**
//   node tools/compliance/generate-privacy-inventory.mjs --check  # exit 1 on drift (artifacts, history, or undeclared form field)
// greenput T20 (brief F18): also runs the SPI guard: fails on a sensitive field declared or collected without an
// approved review entry, and on precise geolocation (field or browser geolocation API) where ZIP/region suffices.
import { mkdirSync, readFileSync, writeFileSync, existsSync, readdirSync, realpathSync, statSync } from 'node:fs';
import { dirname, resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildPrivacyArtifacts,
  checkInventoryDrift,
  nextVersionHistory,
  scanSites,
  serializeVersionHistory,
  validatePrivacyInventory,
  checkSensitiveDataGuard,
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
  const bySite = new Map();
  if (existsSync(appsDir)) {
    for (const d of readdirSync(appsDir, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name).sort()) {
      for (const sub of ['', 'www/']) {
        const contentPath = 'apps/' + d + '/' + sub + 'content.json';
        if (existsSync(resolve(ROOT, contentPath))) {
          const entry = 'apps/' + d + '/' + sub + 'src/index.js';
          bySite.set(d, { site: d, contentPath, entryPath: existsSync(resolve(ROOT, entry)) ? entry : null });
          break;
        }
      }
    }
  }
  const tenantsDir = resolve(ROOT, 'services/tenant-site/tenants');
  if (existsSync(tenantsDir)) {
    for (const d of readdirSync(tenantsDir, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name).sort()) {
      if (bySite.has(d)) continue;
      const contentPath = 'services/tenant-site/tenants/' + d + '/content.json';
      if (existsSync(resolve(ROOT, contentPath))) {
        const entry = 'services/tenant-site/src/private-hosts.js';
        bySite.set(d, {
          site: d,
          contentPath,
          entryPath: d === 'greenput' && existsSync(resolve(ROOT, entry)) ? entry : null,
        });
      }
    }
  }
  return [...bySite.values()].sort((a, b) => (a.site < b.site ? -1 : a.site > b.site ? 1 : 0));
}

const SOURCE_EXT = /\.(m?js|cjs|ts|html|astro|svelte|jsx|tsx)$/;
const SKIP_DIRS = new Set(['node_modules', 'dist', 'test', 'tests', '__tests__', 'e2e', '.git']);

function siteOf(rel) {
  const m = /^apps\/([^/]+)\//.exec(rel);
  return m ? m[1] : 'shared';
}

/** Repo sources scanned for browser geolocation API use: apps/**, libs/**, services/** (excluding tests and builds). */
export function listSources() {
  const out = [];
  const walk = (rel) => {
    const abs = resolve(ROOT, rel);
    if (!existsSync(abs)) return;
    for (const e of readdirSync(abs, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
      const child = rel + '/' + e.name;
      if (e.isDirectory()) { if (!SKIP_DIRS.has(e.name)) walk(child); }
      else if (e.isFile() && SOURCE_EXT.test(e.name) && !/\.test\./.test(e.name) && statSync(resolve(ROOT, child)).size < 4_000_000) {
        out.push({ site: siteOf(child), path: child, text: readFileSync(resolve(ROOT, child), 'utf8') });
      }
    }
  };
  for (const d of ['apps', 'libs', 'services']) walk(d);
  return out;
}

export function run() {
  const problems = [];
  const v = validatePrivacyInventory();
  if (!v.ok) problems.push(...v.errors.map((e) => 'inventory invalid: ' + e));
  const scanned = scanSites({ readFile, listSites });
  problems.push(...checkInventoryDrift(scanned));
  problems.push(...checkSensitiveDataGuard({ scanned, sources: listSources() }).map((e) => 'sensitive-data guard: ' + e));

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
