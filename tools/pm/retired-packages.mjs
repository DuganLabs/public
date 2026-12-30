#!/usr/bin/env node
// T648912 / F16. Read-only local preflight. --registry adds two anonymous npm
// metadata GETs. No credentials, npm CLI, downloads, or changes to packages.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT } from './verify-lib.mjs';

const packages = ['@basenative/platform', '@basenative/ios'];
const docs = ['README.md', 'tokens.md', 'tokens.json', 'ios-posture.md', 'components-and-behaviors.md', 'modern-web-guidance.md'];
const git = (...args) => execFileSync('git', args, { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
const read = file => readFileSync(join(ROOT, file), 'utf8');
const manifest = /(?:^|\/)(?:package\.json|(?:pnpm-lock|pnpm-workspace)\.ya?ml|(?:package-lock|npm-shrinkwrap)\.json|yarn\.lock|bun\.lock|deno\.lock|import[-_]map\.json|tsconfig[^/]*\.json)$/;
const source = /\.(?:[cm]?[jt]sx?|s?css|less|html|vue|svelte|astro|mts|cts)$/;
const legacy = /@basenative\/(?:platform|ios)(?![\w.-])/i;

// Check package keys, npm aliases, tarball URLs and lockfile resolutions. In
// code count literal module loads, not historical comments or release-test data.
export function usesRetiredPackage(file, text) {
  const normalized = text.replace(/%2f/gi, '/').replace(/%40/gi, '@');
  if (!legacy.test(normalized)) return false;
  if (manifest.test(file)) return true;
  if (!source.test(file)) return false;
  const code = normalized.replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, '');
  const loads = /(?:\bfrom\s*|\bimport\s*(?:\(\s*)?|\brequire(?:\.resolve)?\s*\(\s*|@(?:use|forward)\s*|\burl\s*\(\s*|\b(?:src|href)\s*=\s*)['"`]([^'"`\r\n]+)/g;
  return [...code.matchAll(loads)].some(match => legacy.test(match[1]));
}

export function checkLocal() {
  const main = git('rev-parse', '--verify', 'refs/remotes/origin/main').trim();
  const paths = docs.map(name => 'docs/design-system/' + name);
  const card = 'apps/basenative/pm/cards/T517284.md';
  git('diff', '--quiet', main, '--', ...paths, card, 'AGENTS.md');
  const links = ['AGENTS.md', 'repo-index/INDEX.md'].every(p => read(p).includes('docs/design-system/README.md'));
  const guide = read(paths[0]);
  const tokens = JSON.parse(read(paths[2]));
  if (!paths.every(p => read(p).trim()) || !links || !/^- status: done\s*$/m.test(read(card))
    || !guide.includes('ADR 0011') || !guide.includes('WCAG 2.2 AA') || !tokens?.provenance?.sources?.length) {
    throw new Error('incomplete knowledge base');
  }
  const files = git('ls-files', '--cached', '--others', '--exclude-standard', '-z').split('\0')
    .filter(p => source.test(p) || manifest.test(p));
  const hits = files.filter(p => usesRetiredPackage(p, read(p)));
  return { main: main.slice(0, 12), scanned: files.length, hits };
}

export async function checkRegistry(request = fetch) {
  const results = await Promise.all(packages.map(async name => {
    try {
      const url = 'https://registry.npmjs.org/' + name.replace('/', '%2F');
      const response = await request(url, { method: 'GET', credentials: 'omit', redirect: 'error', signal: AbortSignal.timeout(12000) });
      const status = response.status;
      const state = status === 404 ? 'absent' : status === 200 ? 'metadata present' : 'unknown';
      await response.body?.cancel();
      return { name, status, state };
    } catch {
      return { name, status: null, state: 'unknown' };
    }
  }));
  return { results, absent: results.every(r => r.status === 404) };
}

async function main(args) {
  if (args.length && (args.length !== 1 || args[0] !== '--registry')) {
    console.error('Usage: node tools/pm/retired-packages.mjs [--registry]');
    return 1;
  }
  const local = checkLocal();
  console.log('T648912 | docs 6/6 match origin/main ' + local.main + ' | scanned ' + local.scanned + ' | references ' + local.hits.length);
  for (const path of local.hits) console.log('Review ' + path);
  if (!args.length) {
    console.log('Local preflight only. Registry removal unverified.');
    return local.hits.length ? 1 : 0;
  }
  const { results, absent } = await checkRegistry();
  for (const r of results) console.log(r.name + ' | ' + (r.status ?? 'no response') + ' | ' + r.state);
  return local.hits.length === 0 && absent ? 0 : 1;
}

if (import.meta.main) {
  try { process.exitCode = await main(process.argv.slice(2)); }
  catch {
    console.error('T648912 preflight incomplete. Check origin/main, the design-system files, generated index and working tree.');
    process.exitCode = 1;
  }
}
