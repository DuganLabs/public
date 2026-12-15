// Proves the verify runner fails closed: blank, warning, skipped, thrown or missing checks never print VERIFIED.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createReport, pass, fail, warn, skip, normalise } from './verify-lib.mjs';

const run = async (checks) => {
  const out = [];
  const rep = createReport('T', (s) => out.push(s));
  for (const [n, fn] of checks) await rep.check(n, fn);
  return { code: rep.finish(), out: out.join('\n') };
};

test('all checks passed: VERIFIED, exit 0', async () => {
  const r = await run([['a', () => pass()], ['b', async () => pass('ok')]]);
  assert.equal(r.code, 0); assert.match(r.out, /VERIFIED/);
});

test('a blank check (returns undefined) fails', async () => {
  const r = await run([['a', () => pass()], ['blank', () => undefined]]);
  assert.equal(r.code, 1); assert.match(r.out, /FAILED/); assert.match(r.out, /BLANK: blank/); assert.doesNotMatch(r.out, /VERIFIED/);
});

test('a warning fails', async () => {
  const r = await run([['a', () => pass()], ['warns', () => warn('partial')]]);
  assert.equal(r.code, 1); assert.match(r.out, /WARNING: warns/); assert.doesNotMatch(r.out, /VERIFIED/);
});

test('a skipped check is INCOMPLETE, not verified', async () => {
  const r = await run([['a', () => pass()], ['skipped', () => skip('no credentials')]]);
  assert.equal(r.code, 1); assert.match(r.out, /INCOMPLETE/); assert.match(r.out, /SKIPPED: skipped/);
});

test('a thrown or failed check fails, and no checks at all is INCOMPLETE', async () => {
  const r = await run([['boom', () => { throw new Error('x'); }], ['f', () => fail('nope')]]);
  assert.equal(r.code, 1); assert.match(r.out, /FAILED/);
  const none = await run([]);
  assert.equal(none.code, 1); assert.match(none.out, /INCOMPLETE/);
});

test('truthy non-result values are blank', () => {
  for (const v of [true, 'OK', 1, {}, { status: 'ok' }]) assert.equal(normalise(v).status, 'BLANK');
});
