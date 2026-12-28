// Select only a public-stage archive, never another deploy matrix entry.
import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const releaseControls = new Set([
  '.github/workflows/ci.yml', '.github/workflows/promote.yml',
  'tools/deploy/auto-release.mjs', 'tools/deploy/release_archive.py',
  'tools/deploy/promote.mjs', 'tools/deploy/stage-public-preview.mjs',
  'tools/deploy/public-stage-candidate.mjs',
]);
const worker = 'tenant-site-worker';
const sha = /^[a-f0-9]{40}$/;

export function publicStageCandidate(files, builtApps) {
  if (!Array.isArray(files) || !Array.isArray(builtApps)) throw new TypeError('Invalid candidate inputs');
  const built = builtApps.includes(worker);
  const relevant = built || files.some(file => releaseControls.has(file));
  // Reuse the already-built module when available, but retain the exact
  // stage-only name. A generic archive has no trustworthy target inventory.
  // Never add this candidate to generic staging/production/T4BS matrices.
  const retain = relevant;
  return { retain, build: retain && !built };
}

function run(env) {
  const { NX_BASE: base, NX_HEAD: head, GITHUB_SHA: source } = env;
  if (![base, head, source].every(value => sha.test(value ?? '')) || head !== source) throw new Error('Unverified candidate source');
  const git = args => execFileSync('git', args, { encoding:'utf8', stdio:['ignore','pipe','ignore'] });
  if (git(['rev-parse','HEAD']).trim() !== source) throw new Error('Unverified candidate checkout');
  git(['merge-base','--is-ancestor',base,head]);
  const files = git(['diff','--name-only','--no-renames','-z',base,head]).split('\0').filter(Boolean);
  const selection = publicStageCandidate(files, JSON.parse(env.BUILT_APPS));
  for (const [key,value] of Object.entries(selection)) appendFileSync(env.GITHUB_OUTPUT, `${key}=${value}\n`);
  console.log('Public stage artifact only:', selection);
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) run(process.env);
