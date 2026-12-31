// T940301: use the real nested Nx build, no provider, staging or deploy steps.
// --check-selection is read-only. --isolated mutates two clean tracked inputs
// temporarily and restores their exact bytes, so use a disposable Linux worktree.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { stripVTControlCharacters } from 'node:util';
import { platformInputs } from '../../apps/greenput-platform/workspace/apps/platform/basenative-inputs.mjs';
import { invoiceInputs } from '../../apps/greenput-platform/workspace/scripts/ci/invoice-inputs.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const workspace = join(root, 'apps/greenput-platform/workspace');
const output = join(workspace, 'dist/apps/platform');
const css = 'libs/basenative/src/record-detail.css';
const fonts = 'apps/basenative-framework/workspace/packages/fonts/src';
const font = `${fonts}/alata-latin.woff2`;
const alternate = `${fonts}/instrument-sans-latin-variable.woff2`;
const workflow = readFileSync(join(root, '.github/workflows/greenput.yml'), 'utf8');

// Fail closed if a future fingerprint input is not selected by the release
// push and pull request paths; derive this list from the actual input reader.
const external = new Set();
for (const target of ['build', 'test']) {
  platformInputs(target, url => {
    external.add(relative(root, fileURLToPath(url)).replaceAll('\\', '/'));
    return readFileSync(url);
  });
}
invoiceInputs(url => {
  const path = relative(root, fileURLToPath(url)).replaceAll('\\', '/');
  external.add(path);
  assert.ok(workflow.includes(`':(top)${path}'`), `missing invoice input selection: ${path}`);
  return readFileSync(url);
});
for (const path of external) {
  assert.equal(workflow.split(`      - '${path}'`).length - 1, 2, `missing shared input selection: ${path}`);
}
console.log(`Shared build/test path selection verified for ${external.size} external inputs.`);
if (process.argv[2] === '--check-selection') process.exit(0);
assert.deepEqual(process.argv.slice(2), ['--isolated']);
assert.equal(process.platform, 'linux', 'run actual Nx cache rehearsal in a disposable Linux checkout');

const clean = () => {
  const result = spawnSync('git', ['status', '--porcelain', '--', css, font], { cwd: root, encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout.trim(), '', 'the two rehearsal inputs must be tracked and clean');
};
clean();
const originals = new Map([css, font].map(path => [path, readFileSync(join(root, path))]));
const temporary = join(workspace, 'tmp');
mkdirSync(temporary, { recursive: true });
const proof = mkdtempSync(join(temporary, 'platform-cache-proof-'));
const env = { ...process.env, NX_NO_CLOUD: 'true', NX_DAEMON: 'false',
  NX_CACHE_DIRECTORY: join(proof, 'cache'), NX_WORKSPACE_DATA_DIRECTORY: join(proof, 'workspace-data') };

function digestOutput() {
  const hash = createHash('sha256');
  let files = 0;
  function walk(dir) {
    for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a,b) => a.name.localeCompare(b.name))) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) walk(path);
      else if (entry.isFile()) {
        const bytes = readFileSync(path);
        hash.update(JSON.stringify([relative(output, path), bytes.length])).update(bytes);
        files++;
      } else throw new Error(`Unexpected non-file build output: ${path}`);
    }
  }
  walk(output);
  assert.ok(files > 0, 'platform build did not produce files');
  return hash.digest('hex');
}

function build(label, expectedHit) {
  const start = performance.now();
  const result = spawnSync('pnpm', ['exec', 'nx', 'run', 'platform:build', '--outputStyle=static'], {
    cwd: workspace, env, encoding: 'utf8', maxBuffer: 8 * 1024 * 1024,
  });
  assert.equal(result.status, 0, `${label}: ${result.error ?? ''}\n${result.stdout}\n${result.stderr}`);
  const log = stripVTControlCharacters(`${result.stdout}\n${result.stderr}`);
  const hit = /Nx read the output from the cache instead of running the command for 1 out of 1 tasks\./.test(log);
  assert.equal(hit, expectedHit, `${label}: unexpected cache result\n${log}`);
  const digest = digestOutput();
  console.log(`${label}: ${hit ? 'local CACHE HIT' : 'CACHE MISS / rebuild'}, ${Math.round(performance.now()-start)}ms, ${digest}`);
  return digest;
}

function withInput(path, bytes, fn) {
  assert.notDeepEqual(bytes, originals.get(path));
  writeFileSync(join(root, path), bytes);
  try { return fn(); }
  finally { writeFileSync(join(root, path), originals.get(path)); }
}

const baseline = build('clean baseline', false);
let cssDigest;
try {
  cssDigest = withInput(css, Buffer.concat([originals.get(css), Buffer.from('\n:root{--platform-cache-proof:1}\n')]), () => {
    const digest = build('CSS-only change', false);
    assert.notEqual(digest, baseline, 'CSS rebuild did not change the artifact');
    return digest;
  });
  withInput(font, readFileSync(join(root, alternate)), () => {
    const digest = build('font-only change', false);
    assert.notEqual(digest, baseline, 'font rebuild did not change the artifact');
    assert.notEqual(digest, cssDigest, 'font-only output reused the CSS-mutated artifact');
    assert.deepEqual(readFileSync(join(output, '_bn/fonts/alata-latin.woff2')), readFileSync(join(root, font)));
  });
} finally {
  // Preserve the worktree even if a build or assertion failed.
  for (const [path, bytes] of originals) writeFileSync(join(root, path), bytes);
  clean();
}
assert.equal(build('restored original inputs', true), baseline, 'cache restore must reproduce identical artifact bytes');
console.log('External CSS and valid font changes rebuilt independently; restored inputs hit the original local cache.');
