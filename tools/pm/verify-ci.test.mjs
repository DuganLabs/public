// Board-status lookup for the CI verify gate: the column decides, never the card title.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { cardColumn, failedCheckIds, gateFor } from './verify-ci.mjs';

const board = (cols) => '# Board\n\n' + Object.entries(cols).map(([c, ids]) => '## ' + c + '\n\n' + ids.map((i) => '- ' + i + '\n').join('')).join('\n');

test('failed check diagnostics expose only check IDs', () => {
  const output = [
    '  [PASS] AC1 checks passed',
    '  [FAIL] AC2b assertion: hidden detail',
    '  [SKIPPED] AC3 source unavailable: hidden detail',
    '  [FAIL] arbitrary message: hidden detail',
    '  - FAIL: AC2b assertion: hidden detail',
  ].join('\n');
  assert.deepEqual(failedCheckIds(output), ['AC2b', 'AC3']);
});

test('cardColumn finds the column a card sits in', () => {
  const b = board({ Backlog: ['T1 — a'], Ready: ['T2 — b'], Done: ['T3 — c'] });
  assert.equal(cardColumn(b, 'T1'), 'backlog');
  assert.equal(cardColumn(b, 'T2'), 'ready');
  assert.equal(cardColumn(b, 'T3'), 'done');
  assert.equal(cardColumn(b, 'T9'), null);
});

test('a [DONE] or [VERIFIED] title outside the Done column does not count as Done', () => {
  const b = board({ Backlog: ['T25 — [DONE] W1: something', 'T26 — [VERIFIED] W2: something'], Done: ['T1 — x'] });
  assert.equal(cardColumn(b, 'T25'), 'backlog');
  assert.equal(cardColumn(b, 'T26'), 'backlog');
});

test('T1 does not match T10 or T1x', () => {
  const b = board({ Done: ['T10 — a', 'T1b — b'], Review: ['T1 — c'] });
  assert.equal(cardColumn(b, 'T1'), 'review');
});

function fixture(cols) {
  const root = mkdtempSync(path.join(tmpdir(), 'verify-ci-'));
  mkdirSync(path.join(root, 'apps', 'greenput', 'pm'), { recursive: true });
  writeFileSync(path.join(root, 'apps', 'greenput', 'pm', 'BOARD.md'), board(cols));
  return root;
}

test('gates only when the card is in the Done column', () => {
  const map = { 'verify-t25-turnstile.mjs': { board: 'greenput', card: 'T25' } };
  assert.equal(gateFor('verify-t25-turnstile.mjs', map, fixture({ Done: ['T25 — [x]'] })).gates, true);
  assert.equal(gateFor('verify-t25-turnstile.mjs', map, fixture({ Backlog: ['T25 — [DONE] titled done'] })).gates, false);
  assert.equal(gateFor('verify-t25-turnstile.mjs', map, fixture({ Review: ['T25 — y'] })).gates, false);
});

test('unmapped script, missing board or missing card never gates and says why', () => {
  const root = fixture({ Done: ['T1 — x'] });
  assert.equal(gateFor('verify-t99-x.mjs', {}, root).gates, false);
  assert.match(gateFor('verify-t99-x.mjs', {}, root).why, /no board mapping/);
  assert.equal(gateFor('s.mjs', { 's.mjs': { board: 'nope', card: 'T1' } }, root).gates, false);
  const g = gateFor('s.mjs', { 's.mjs': { board: 'greenput', card: 'T77' } }, root);
  assert.equal(g.gates, false); assert.match(g.why, /not on its board/);
});
