import assert from 'node:assert/strict';
import test from 'node:test';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DERIVED_INDEX_FILES, assertDerivedUntracked, isDerivedIndexPath, validateIndexData } from '../policy.mjs';

const fixture = () => ({
  data: {
    version: 1, projects: [{ name: 'example', deploy: { secrets: ['API_TOKEN'] }, wrangler: { vars: ['PUBLIC_FLAG'] } }],
    routes: [{ pattern: 'example.com/*', project: 'example' }],
    secrets: { secrets: ['API_TOKEN'], vars: ['PUBLIC_FLAG'], byProject: { example: { secrets: ['API_TOKEN'], vars: ['PUBLIC_FLAG'] } } },
    basenativePackages: [{ name: '@basenative/example' }],
  },
  symbols: [{ name: 'example', kind: 'function', file: 'example.js', line: 1 }],
  inventory: new Set(['example.js']),
});

test('independent validation rejects missing, invalid or duplicate names and invalid symbol references', () => {
  let f = fixture();
  assert.doesNotThrow(() => validateIndexData(f.data, f.symbols, f.inventory));
  f.data.secrets.secrets.push('should-not-be-a-value');
  assert.throws(() => validateIndexData(f.data, f.symbols, f.inventory), (error) =>
    /name-only/.test(error.message) && !error.message.includes('should-not-be-a-value'));
  f = fixture(); f.data.secrets.secrets.push('UNUSED_NAME');
  assert.throws(() => validateIndexData(f.data, f.symbols, f.inventory), /Incomplete secret-name rollup/);
  f = fixture(); f.data.projects[0].deploy.secrets.push('OTHER_TOKEN');
  assert.throws(() => validateIndexData(f.data, f.symbols, f.inventory), /missing from index/);
  f = fixture(); f.data.routes[0].project = 'missing';
  assert.throws(() => validateIndexData(f.data, f.symbols, f.inventory), /Route without indexed project/);
  f = fixture(); f.symbols[0].file = 'missing.js';
  assert.throws(() => validateIndexData(f.data, f.symbols, f.inventory), /Invalid symbol reference/);
  f = fixture(); f.symbols.push({ ...f.symbols[0] });
  assert.throws(() => validateIndexData(f.data, f.symbols, f.inventory), /Duplicate symbol reference/);
});

test('exact derived path policy: parallel source PRs merge; divergent index output never enters Git', () => {
  const dir = mkdtempSync(join(tmpdir(), 'duganlabs-derived-index-'));
  const git = (...args) => execFileSync('git', args, { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  const write = (file, text) => writeFileSync(join(dir, file), text);
  try {
    git('init', '-b', 'main');
    git('config', 'core.autocrlf', 'false');
    git('config', 'user.name', 'Synthetic fixture');
    git('config', 'user.email', 'fixture@example.com');
    mkdirSync(join(dir, 'repo-index'));
    write('.gitignore', DERIVED_INDEX_FILES.map((f) => '/' + f).join('\n') + '\n');
    write('repo-index/README.md', 'human-owned entrypoint\n');
    write('a.js', 'export const a = 1;\n');
    write('b.js', 'export const b = 1;\n');
    git('add', '.'); git('commit', '-m', 'baseline');
    assert.doesNotThrow(() => assertDerivedUntracked(dir));
    for (const [branch, file, n] of [['alpha', 'a.js', 2], ['beta', 'b.js', 3]]) {
      git('switch', '-c', branch, 'main');
      write(file, 'export const ' + file[0] + ' = ' + n + ';\n');
      for (const derived of DERIVED_INDEX_FILES) write(derived, branch + ': generated view\n');
      git('add', '.');
      assert.equal(git('diff', '--cached', '--name-only'), file);
      assert.doesNotThrow(() => assertDerivedUntracked(dir));
      git('commit', '-m', branch);
    }
    git('switch', 'main');
    git('merge', '--no-edit', 'alpha');
    git('merge', '--no-edit', 'beta');
    assert.equal(readFileSync(join(dir, 'a.js'), 'utf8'), 'export const a = 2;\n');
    assert.equal(readFileSync(join(dir, 'b.js'), 'utf8'), 'export const b = 3;\n');
    assert.equal(git('diff', '--name-only', '--diff-filter=U'), '');
    assert.deepEqual(git('ls-files', '--', 'repo-index').split('\n'), ['repo-index/README.md']);
    assert.ok(DERIVED_INDEX_FILES.every(isDerivedIndexPath));
    assert.equal(isDerivedIndexPath('repo-index/README.md'), false);
    git('add', '-f', 'repo-index/symbols.tsv');
    assert.throws(() => assertDerivedUntracked(dir), /must not be tracked/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
