#!/usr/bin/env node
// E17 (ADR 0012): Block new apps/<business> directories.
// Onboarding new GreenPut businesses must use GreenPut tenant config + BaseNative Builder.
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

function getTrackedAppDirs() {
  const out = execFileSync('git', ['ls-files', 'apps/'], { encoding: 'utf8' });
  const dirs = new Set();
  for (const line of out.split(/\r?\n/)) {
    if (!line.startsWith('apps/')) continue;
    const rest = line.slice('apps/'.length);
    const slash = rest.indexOf('/');
    if (slash > 0) dirs.add(rest.slice(0, slash));
  }
  return [...dirs].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

function main() {
  const dirs = getTrackedAppDirs();
  const { ok, violations } = checkAppDirs(dirs);
  if (!ok) {
    for (const v of violations) console.error(v);
    process.exit(1);
  }
  console.log(`no-new-business-apps: ok (${dirs.length} tracked apps/ directories, all allowlisted)`);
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
