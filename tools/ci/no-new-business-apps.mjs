#!/usr/bin/env node
// E17 / E19 (ADR 0012): Block new apps/<business> directories AND forbid any
// retired apps/<domain>/www/ folder or bespoke marketing Worker directly under
// apps/<domain>/{src,wrangler.toml,content.json,deploy.json,project.json,package.json}.
// Onboarding GreenPut businesses must use GreenPut tenant config + BaseNative Builder.
// Usage:
//   node tools/ci/no-new-business-apps.mjs
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const ALLOWED_APPS = Object.freeze([
  'basenative',
  'basenative-framework',
  'boxsized',
  'duganlabs',
  'greenput',
  'greenput-platform',
  'hipowerinc',
  'pendingbusiness',
  't4bs',
  'theduganhouse',
  'visitnorthwood',
  'warrendugan',
  'warrenmd',
]);

export const PLATFORM_WORKSPACES = Object.freeze([
  'basenative-framework',
  'greenput-platform',
]);

const RETIRED_ROOT_FILES = new Set([
  'wrangler.toml',
  'content.json',
  'deploy.json',
  'project.json',
  'package.json',
]);

export function checkAppDirs(dirs, allowed = ALLOWED_APPS) {
  const allowedSet = new Set(allowed);
  const violations = [];
  const sorted = [...new Set(dirs)].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  for (const name of sorted) {
    if (!allowedSet.has(name)) {
      violations.push(
        `FAIL [no-new-business-apps] apps/${name}: new apps/<business> folders are forbidden by ADR 0012. Onboard via GreenPut tenant config + BaseNative Builder (E17).`,
      );
    }
  }
  return { ok: violations.length === 0, violations };
}

/**
 * Reject any tracked `apps/<any>/www/...` folder or bespoke root marketing Worker
 * under `apps/<domain>/{src/,wrangler.toml,content.json,deploy.json,project.json,package.json}`
 * outside PLATFORM_WORKSPACES (all 11 domains run on services/tenant-site as of E19).
 */
export function checkRetiredSitePaths(trackedFiles, platformWorkspaces = PLATFORM_WORKSPACES) {
  const platformSet = new Set(platformWorkspaces);
  const violations = [];
  const seen = new Set();
  for (const file of trackedFiles) {
    if (!file.startsWith('apps/')) continue;
    const parts = file.split('/');
    if (parts.length < 3) continue;
    const app = parts[1];
    const second = parts[2];
    if (second === 'www') {
      const key = `apps/${app}/www`;
      if (!seen.has(key)) {
        seen.add(key);
        violations.push(
          `FAIL [no-new-business-apps] ${key}: retired marketing www/ folders are forbidden (E19). Host tenant configs in services/tenant-site/tenants/${app}/.`,
        );
      }
      continue;
    }
    if (!platformSet.has(app) && (second === 'src' || RETIRED_ROOT_FILES.has(second))) {
      const key = `apps/${app}/${second}`;
      if (!seen.has(key)) {
        seen.add(key);
        violations.push(
          `FAIL [no-new-business-apps] ${key}: bespoke marketing Workers under apps/<domain>/ are forbidden (E19). Host tenant configs in services/tenant-site/tenants/${app}/.`,
        );
      }
    }
  }
  violations.sort();
  return { ok: violations.length === 0, violations };
}

function getTrackedAppFiles() {
  const out = execFileSync('git', ['ls-files', 'apps/'], { encoding: 'utf8' });
  return out.split(/\r?\n/).filter((line) => line.startsWith('apps/'));
}

function dirsFromFiles(files) {
  const dirs = new Set();
  for (const line of files) {
    const rest = line.slice('apps/'.length);
    const slash = rest.indexOf('/');
    if (slash > 0) dirs.add(rest.slice(0, slash));
  }
  return [...dirs].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

function main() {
  const files = getTrackedAppFiles();
  const dirs = dirsFromFiles(files);
  const dirCheck = checkAppDirs(dirs);
  const siteCheck = checkRetiredSitePaths(files);
  const violations = [...dirCheck.violations, ...siteCheck.violations];
  if (violations.length > 0) {
    for (const v of violations) console.error(v);
    process.exit(1);
  }
  console.log(`no-new-business-apps: ok (${dirs.length} tracked apps/ directories, all allowlisted, zero retired www/ or bespoke Workers)`);
}

function isMainModule() {
  if (!process.argv[1]) return false;
  const selfPath = resolve(fileURLToPath(import.meta.url));
  const argPath = resolve(process.argv[1]);
  if (process.platform === 'win32') {
    return selfPath.toLowerCase() === argPath.toLowerCase();
  }
  return selfPath === argPath || import.meta.url === pathToFileURL(argPath).href;
}

if (import.meta.main || isMainModule()) main();
