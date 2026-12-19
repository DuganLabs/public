
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// basenative/T13 (F9): one component count, taken from the BaseNative component
// registry, and one written rule on the retired --bn-* prefix.
const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../../..');
const read = (p) => readFileSync(resolve(root, p), 'utf8');
const W = 'apps/basenative-framework/workspace/';

// The loader registers exactly the component modules its generated catalog imports
// (loadRegistry -> registry.registerComponent). Read statically: the catalog's modules
// import @basenative/runtime, which the root CI install does not provide.
const catalogModules = [...read(W + 'packages/components/src/generated/catalog.js').matchAll(/^import \* as \w+ from '\.\.\/([a-z0-9-]+)\/index\.js';/gm)].map((m) => m[1]);
const registryCount = catalogModules.length;
const componentDirs = readdirSync(resolve(root, W + 'packages/components/src'), { withFileTypes: true })
  .filter((d) => d.isDirectory())
  .map((d) => d.name)
  .filter((name) => {
    try { readFileSync(resolve(root, W + 'packages/components/src', name, 'index.js')); return true; } catch { return false; }
  });

test('T13: the registry registers every component directory (packages/components/src/<name>/index.js)', () => {
  assert.ok(registryCount > 0, 'registry is not empty');
  assert.equal(registryCount, componentDirs.length);
  const names = new Set(catalogModules);
  for (const d of componentDirs) assert.ok(names.has(d), d + ' is registered');
});

// Current docs and site copy that state the BaseNative component count.
// Historical notes (CHANGELOG, blog, PRD, migration guides) are intentionally not checked.
const COUNT_SOURCES = [
  'apps/basenative/www/content.json',
  W + 'README.md',
  W + 'packages/components/package.json',
  W + 'llms.txt',
  W + 'llms-full.txt',
  'repo-index/basenative.md',
  'apps/basenative/pm/product.md',
];
const COUNT_RE = /\b(\d+)\+?\s+(?:accessible\s+|semantic\s+|UI\s+)*components\b/gi;

test('T13: every documented BaseNative component count equals the registry count', () => {
  let seen = 0;
  for (const file of COUNT_SOURCES) {
    const text = read(file);
    for (const m of text.matchAll(COUNT_RE)) {
      seen++;
      assert.equal(Number(m[1]), registryCount, file + ' says "' + m[0] + '" but the registry has ' + registryCount + ' components');
    }
  }
  assert.ok(seen >= 4, 'expected the count to be stated in the docs, found ' + seen);
  for (const file of ['apps/basenative/www/content.json', W + 'README.md', W + 'packages/components/package.json']) {
    assert.ok(new RegExp(COUNT_RE.source, 'i').test(read(file)), file + ' states the component count');
  }
});

test('T13: one written rule on --bn-*: retired, stated consistently across the BaseNative docs', () => {
  const design = read(W + 'DESIGN.md');
  assert.match(design, /\x60--bn-\*\x60 is retired/);
  for (const file of [
    W + 'packages/theme/README.md',
    'apps/basenative-framework/README.md',
    'libs/basenative/README.md',
  ]) {
    assert.match(read(file), /\x60--bn-\*\x60 is retired/, file + ' states the --bn-* rule');
  }
  assert.match(read('libs/basenative/TOKEN-MAP.md'), /--bn-\* is retired/);
  // No doc may still present --bn-* as the current ladder or bridge.
  for (const file of [W + 'packages/theme/README.md', W + 'README.md', 'apps/basenative-framework/README.md', 'libs/basenative/README.md']) {
    assert.doesNotMatch(read(file), /--bn-\*\x60? (ladder|bridge)\b(?![^.]*\bnot\b)/, file);
    assert.doesNotMatch(read(file), /semantic \x60--bn-\*\x60 tokens/, file);
  }
});

test('T13: the DS009 baseline is banked at the current debt and never grows past 337 occurrences', () => {
  const baseline = JSON.parse(read(W + 'design-system.baseline.json'));
  const sum = Object.values(baseline.entries).reduce((a, b) => a + b, 0);
  assert.equal(baseline.occurrences, sum, 'occurrences field matches the entries');
  assert.ok(baseline.occurrences <= 337, 'DS009 baseline grew to ' + baseline.occurrences + ' (ceiling 337; shrink it, never grow it)');
  const out = execFileSync(process.execPath, [resolve(root, W + 'scripts/ds-lint.js')], { encoding: 'utf8' });
  const known = Number(out.match(/known debt \(baselined\):\s+(\d+)/)[1]);
  const real = Number(out.match(/real violations found:\s+(\d+)/)[1]);
  assert.equal(real, known, 'no new DS009 violations');
  assert.equal(baseline.occurrences, known, 'baseline is banked: regenerate with node scripts/ds-lint.js --update-baseline after paying debt down');
});
