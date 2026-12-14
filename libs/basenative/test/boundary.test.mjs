import test from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { findViolations, DEFAULT_ROOT } from '../scripts/check-boundaries.mjs';

const SCRIPT = fileURLToPath(new URL('../scripts/check-boundaries.mjs', import.meta.url));
const FORBIDDEN = fileURLToPath(new URL('./fixtures/forbidden', import.meta.url));

// A throwaway repo layout: <tmp>/libs/basenative and <tmp>/libs/greenput.
function fakeRepo(files) {
  const repo = mkdtempSync(join(tmpdir(), 'bn-boundary-'));
  for (const [p, body] of Object.entries(files)) {
    mkdirSync(dirname(join(repo, p)), { recursive: true });
    writeFileSync(join(repo, p), body);
  }
  return { repo, bn: join(repo, 'libs/basenative'), gp: join(repo, 'libs/greenput') };
}

test('the real libs/basenative has no GreenPut dependency', () => {
  const v = findViolations();
  assert.deepEqual(v.map((x) => `${x.file}:${x.line} ${x.spec}`), []);
  assert.ok(v.scanned >= 6, 'scans the library sources, tests and manifests');
  const cli = spawnSync(process.execPath, [SCRIPT], { encoding: 'utf8' });
  assert.equal(cli.status, 0, cli.stderr);
  assert.match(cli.stdout, /basenative boundary: ok/);
});

test('allowed: BaseNative-internal and @basenative imports, GreenPut importing BaseNative, prose mentions', () => {
  const { repo, bn, gp } = fakeRepo({
    'libs/basenative/src/a.js': "import { esc } from './escape.js';\nimport theme from '@basenative/theme';\n// GreenPut builds on this file; never the other way round.\nconst s = 'see @duganlabs/greenput docs';\n",
    'libs/basenative/package.json': JSON.stringify({ name: '@duganlabs/basenative', dependencies: { '@basenative/theme': '^2' } }),
    'libs/greenput/src/footer.js': "import { creditLine } from '@duganlabs/basenative';\nimport x from '../../basenative/src/a.js';\n",
  });
  try {
    assert.deepEqual([...findViolations({ root: bn, greenputRoot: gp })], []);
    assert.equal(spawnSync(process.execPath, [SCRIPT, bn, gp]).status, 0);
  } finally { rmSync(repo, { recursive: true, force: true }); }
});

test('forbidden: every way BaseNative could reach GreenPut or dl-leads internals fails the check', () => {
  // Import fixtures live in test/fixtures/forbidden (the only path the checker skips);
  // they are copied to libs/basenative in a throwaway repo so relative paths resolve.
  const { repo, bn, gp } = fakeRepo({
    'libs/basenative/package.json': JSON.stringify({ name: '@duganlabs/basenative', dependencies: { '@duganlabs/greenput': 'workspace:*' } }),
    'libs/basenative/project.json': JSON.stringify({ name: 'basenative-kit', implicitDependencies: ['greenput-kit'] }),
    'libs/greenput/src/index.js': 'export {};\n',
  });
  cpSync(FORBIDDEN, bn, { recursive: true });
  try {
    const v = findViolations({ root: bn, greenputRoot: gp });
    const got = v.map((x) => x.spec).sort();
    assert.deepEqual(got, [
      '../../greenput/src/index.js', '../greenput', '@duganlabs/greenput', '@duganlabs/greenput', '@duganlabs/greenput/footer',
      '@greenput/consent', '@greenput/leads', 'greenput-kit', 'libs/greenput/src/tenant.js',
    ].concat(v.filter((x) => x.reason === 'dl-leads internal').map((x) => x.spec)).sort());
    // fixtures/forbidden/src/e.js reaches the binding and its internal host: two findings.
    const leads = v.filter((x) => x.reason === 'dl-leads internal');
    assert.equal(leads.length, 2);
    assert.ok(leads.every((x) => x.file.endsWith('e.js') && x.line === 1));
    const a = v.find((x) => x.spec === '../greenput');
    assert.equal(a.line, 3);
    assert.equal(a.reason, 'path into libs/greenput');
    const cli = spawnSync(process.execPath, [SCRIPT, bn, gp], { encoding: 'utf8' });
    assert.equal(cli.status, 1);
    assert.match(cli.stderr, /11 violation\(s\)/);
  } finally { rmSync(repo, { recursive: true, force: true }); }
});

test('the fixtures are skipped only at <root>/test/fixtures, not anywhere else', () => {
  assert.match(DEFAULT_ROOT, /libs[\\/]basenative$/);
  const { repo, bn, gp } = fakeRepo({ 'libs/greenput/src/index.js': 'export {};\n' });
  cpSync(FORBIDDEN, join(bn, 'test/fixtures'), { recursive: true });
  cpSync(FORBIDDEN, join(bn, 'src/fixtures'), { recursive: true });
  try {
    const v = findViolations({ root: bn, greenputRoot: gp });
    assert.ok(v.length > 0 && v.every((x) => x.file.includes(join('src', 'fixtures'))));
  } finally { rmSync(repo, { recursive: true, force: true }); }
});
