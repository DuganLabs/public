import test from 'node:test';
import assert from 'node:assert/strict';
import { verifySelectedPortfolio } from './verify-portfolio.mjs';

const selected = { sha256: 'a'.repeat(64), uncompressedBytes: 100 };
const totals = { journeys: 66, screenshots: 396, actions: 462 };

test('every supplemental suite and compiled receipt retain the selected Worker', () => {
  const calls = [];
  const result = verifySelectedPortfolio({ readFingerprint: () => selected, expected: selected.sha256,
    run: (file, digest) => calls.push([file, digest]), verify: digest => {
      assert.equal(digest, selected.sha256);
      return totals;
    } });
  assert.deepEqual(calls.map(([file]) => file), ['signup-browser.mjs', 'portfolio-browser.mjs', 'signin-reflow-browser.mjs']);
  assert.ok(calls.every(([, digest]) => digest === selected.sha256));
  assert.deepEqual(result, { ...selected, ...totals });
});

test('missing, mismatched, changed, partial and interrupted selected evidence cannot pass', () => {
  const base = { readFingerprint: () => selected, expected: selected.sha256, run: () => {}, verify: () => totals };
  assert.throws(() => verifySelectedPortfolio({ ...base, expected: 'b'.repeat(64) }), /Unexpected selected Worker/);
  assert.throws(() => verifySelectedPortfolio({ ...base, readFingerprint: () => ({ ...selected, uncompressedBytes: 0 }) }));
  let bytes = selected;
  assert.throws(() => verifySelectedPortfolio({ ...base, readFingerprint: () => bytes,
    run: () => { bytes = { ...selected, sha256: 'b'.repeat(64) }; } }), /changed after/);
  assert.throws(() => verifySelectedPortfolio({ ...base, run: () => { throw Error('interrupted'); } }), /interrupted/);
  assert.throws(() => verifySelectedPortfolio({ ...base, verify: () => ({ ...totals, screenshots: 395 }) }));
  bytes = selected;
  assert.throws(() => verifySelectedPortfolio({ ...base, readFingerprint: () => bytes,
    verify: () => { bytes = { ...selected, uncompressedBytes: 101 }; return totals; } }), /changed during receipt/);
});
