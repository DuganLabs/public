import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

// Pure, conservative allowlist. Do not infer browser safety from Nx project names
// or a filename suffix. Every uncertain change runs the full checks. Main and
// dispatch ALWAYS run full; only a trusted base-version selector scopes a PR.
const root = 'apps/greenput-platform/workspace/';
const ordinaryViews = new Set(['activity', 'dashboard', 'inventory', 'reports', 'reviews', 'vehicles']);
const marketingCopy = new Set([
  'apps/marketing/src/worker/gp4-content.ts',
  'apps/marketing/src/worker/page-data.ts',
  'apps/marketing/src/worker/geo/guides.ts',
  'apps/marketing/src/worker/geo/documents.ts',
]);
const harmlessDocs = /^(?:docs\/.*\.md|standards\/.*\.md|apps\/[^/]+\/pm\/.*\.md|README\.md)$/;
const full = (reason) => ({ e2e: [], responsive: 'full', reason });
const hex = /^[a-f0-9]{40}$/;

export function classifyChanges(changes) {
  if (!Array.isArray(changes) || !changes.length) return full('No proven change set');
  const views = new Set();
  let marketing = false;
  for (const change of changes) {
    const { status, path } = change ?? {};
    if (typeof path !== 'string' || !path || path.includes('\\') || path.startsWith('/') || path.split('/').includes('..') || path.includes('\0')) return full('Invalid path');
    // Adds/deletes/renames and other changes are deliberately not inferred.
    if (status !== 'M') return full('Non-modification change');
    if (harmlessDocs.test(path)) continue;
    if (!path.startsWith(root)) return full('Unreviewed shared or tooling input');
    const rel = path.slice(root.length);
    if (marketingCopy.has(rel)) { marketing = true; continue; }
    const route = /^apps\/platform\/src\/routes\/([^/]+)\/([a-z-]+)\.(?:spec\.)?ts$/.exec(rel);
    if (route && route[1] === route[2] && ordinaryViews.has(route[1])) {
      views.add(route[1]); continue;
    }
    const spec = /^e2e\/src\/([^/]+)\.spec\.ts$/.exec(rel);
    if (spec && ordinaryViews.has(spec[1])) { views.add(spec[1]); continue; }
    return full('Unknown, shared, external, or high-consequence input');
  }
  if (!marketing && !views.size) return full('No eligible product change');
  // All selected PRs still exercise business/customer sign-in and redirect
  // smoke; the existing route test is additionally run for every allowed view.
  const e2e = ['e2e/src/example.spec.ts', ...[...views].sort().map((name) => 'e2e/src/' + name + '.spec.ts')];
  if (['reviews', 'vehicles', 'inventory'].some(name => views.has(name))) e2e.push('e2e/src/list-controls.spec.ts');
  return { e2e, responsive: marketing ? 'full' : 'smoke', reason: 'Verified ordinary PR scope' };
}

export function parseNameStatus(raw) {
  if (typeof raw !== 'string' || !raw || !raw.endsWith('\0')) return null;
  const parts = raw.slice(0, -1).split('\0');
  if (parts.length % 2 !== 0) return null;
  const changes = [];
  for (let i = 0; i < parts.length; i += 2) {
    if (!/^[MADTUXB]$/.test(parts[i])) return null;
    changes.push({ status: parts[i], path: parts[i + 1] });
  }
  return changes;
}

export function getPlan(env = process.env, git = (args) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 4 * 1024 * 1024 })) {
  if (env.GITHUB_EVENT_NAME !== 'pull_request') return full('Every main/dispatch run is full');
  const base = env.PR_BASE_SHA;
  if (!hex.test(base ?? '') || !hex.test(env.GITHUB_SHA ?? '')) return full('Missing exact PR revisions');
  try {
    // checkout's first parent is the exact event base; fetch-depth 2 suffices.
    // If the merge-ref/base changed or was stale, never use the narrower set.
    if (git(['rev-parse', 'HEAD']).trim() !== env.GITHUB_SHA ||
        git(['rev-parse', 'HEAD^1']).trim() !== base) return full('Unverified PR checkout');
    const diff = parseNameStatus(git(['diff', '--name-status', '-z', '--no-renames', base, 'HEAD']));
    return classifyChanges(diff);
  } catch {
    return full('Unavailable exact Git evidence');
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const plan = getPlan();
  console.error('Browser verification scope: ' + plan.reason);
  if (process.argv[2] === '--e2e') process.stdout.write(plan.e2e.join('\n'));
  else if (process.argv[2] === '--responsive') process.stdout.write(plan.responsive);
  else process.exitCode = 2;
}
