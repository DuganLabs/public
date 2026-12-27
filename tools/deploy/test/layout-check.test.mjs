// ADR 0009 layout rules: the map obeys them, the checker catches violations, and the ADR embeds the same tables.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { checkCoverage, checkNames, dirProblems, expectedName, loadMap, markdown, parseDir, status, validateMap } from '../layout-check.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '../../..');
const row = (o) => ({ kind: 'dir', unit: 'x', from: 'a', to: 'apps/x/www', tag: 'path-only', status: 'pending', ...o });

test('expectedName: apps are <stem>-<sub>, packages add the part, libs and services use the directory name', () => {
  assert.equal(expectedName('apps/duganlabs/www'), 'duganlabs-www');
  assert.equal(expectedName('apps/greenput/api'), 'greenput-api');
  assert.equal(expectedName('apps/duganlabs/private/worker'), 'duganlabs-private-worker');
  assert.equal(expectedName('libs/basenative'), 'basenative');
  assert.equal(expectedName('services/leads'), 'leads');
  assert.equal(expectedName('tools/audit'), null);
  assert.equal(expectedName('apps/basenative'), null, 'a flat apps/<name> directory is not covered until it moves');
  assert.deepEqual(parseDir('apps/t4bs/private'), { root: 'apps', stem: 't4bs', sub: 'private', part: null });
});

test('dirProblems: no TLD, no dots, words only', () => {
  assert.deepEqual(dirProblems('apps/example/www'), []);
  assert.match(dirProblems('apps/example.com/www')[0], /no dots \(no TLD\)/);
  assert.match(dirProblems('apps/example-com/www')[0], /carries a TLD/);
  assert.match(dirProblems('apps/Example/www')[0], /lowercase/);
  assert.deepEqual(dirProblems('apps/<stem>/pm'), []);
});

test('the committed map obeys the rules', () => {
  assert.deepEqual(validateMap(loadMap()), []);
});

test('validateMap catches a wrong name, a wrong tag, a bad status, a duplicate and an uncited exception', () => {
  const base = [row({ from: 'apps/a', to: 'apps/a/www' })];
  const ok = { rows: [...base, row({ kind: 'nx', from: 'a', to: 'a-www' })], exceptions: [] };
  assert.deepEqual(validateMap(ok), []);
  assert.match(validateMap({ rows: [...base, row({ kind: 'nx', from: 'a', to: 'a' })], exceptions: [] })[0], /should be "a-www"/);
  assert.match(validateMap({ rows: [...base, row({ kind: 'worker', from: 'dl-a', to: 'a-www', tag: 'path-only' })], exceptions: [] })[0], /tagged live/);
  assert.match(validateMap({ rows: [row({ status: 'maybe' })], exceptions: [] })[0], /unknown status/);
  assert.match(validateMap({ rows: [...base, ...base], exceptions: [] })[0], /duplicate/);
  assert.match(validateMap({ rows: [...base, row({ kind: 'worker', from: 'w', to: 'w', tag: 'live', status: 'exception' })], exceptions: [] })[0], /cite its Exception/);
  assert.match(validateMap({ rows: [row({ to: 'apps/a.com/www' })], exceptions: [] })[0], /no TLD/);
});

test('checkNames: a project must carry the rule name unless the map lists it as not yet renamed', () => {
  const map = { rows: [row({ kind: 'nx', from: 'duganlabs', to: 'duganlabs-www', status: 'pending' }), row({ kind: 'nx', from: 'leads', to: 'leads', status: 'done' })] };
  assert.deepEqual(checkNames([{ name: 'duganlabs', root: 'apps/duganlabs/www' }, { name: 'leads', root: 'services/leads' }, { name: 'audit', root: 'tools/audit' }], map), []);
  assert.deepEqual(checkNames([{ name: 'duganlabs-www', root: 'apps/duganlabs/www' }], map), []);
  assert.match(checkNames([{ name: 'surprise', root: 'apps/duganlabs/www' }], map)[0], /should be "duganlabs-www"/);
  assert.match(checkNames([{ name: 'leads2', root: 'services/leads' }], map)[0], /should be "leads"/);
});

test('checkCoverage: every project, Worker, Pages project and directory must be in the map', () => {
  const map = { rows: [row({ from: 'apps/a', to: 'apps/a/www' }), row({ kind: 'nx', from: 'a', to: 'a-www' }), row({ kind: 'worker', from: 'dl-a', to: 'a-www', tag: 'live' }), row({ kind: 'pages', from: 'p', to: 'a-docs', tag: 'live' })] };
  const good = { projects: [{ name: 'a', root: 'apps/a' }], workers: ['dl-a', 'dl-a-staging'], pages: ['p'], dirs: ['apps/a', 'apps/a/brand'] };
  assert.deepEqual(checkCoverage(good, map), []);
  const bad = { projects: [{ name: 'b', root: 'apps/b' }], workers: ['dl-b'], pages: ['q'], dirs: ['apps/b'] };
  assert.equal(checkCoverage(bad, map).length, 4);
});

test('status counts done rows per kind', () => {
  const s = status({ rows: [row({ status: 'done' }), row({ unit: 'y', status: 'pending' }), row({ kind: 'nx', status: 'done' })] });
  assert.deepEqual(s, { dir: { done: 1, total: 2 }, nx: { done: 1, total: 1 } });
});

test('the ADR embeds exactly the tables the map generates, and every row is tagged', () => {
  const adr = readFileSync(join(root, 'docs/adr/0009-monorepo-layout-and-naming.md'), 'utf8').replaceAll('\r\n', '\n');
  const m = /<!-- layout-map:begin -->\n([\s\S]*?)\n<!-- layout-map:end -->/.exec(adr);
  assert.ok(m, 'the ADR needs layout-map:begin and layout-map:end markers');
  assert.equal(m[1].trim(), markdown(loadMap()).trim());
  for (const r of loadMap().rows) assert.ok(['path-only', 'live'].includes(r.tag), r.unit);
});
