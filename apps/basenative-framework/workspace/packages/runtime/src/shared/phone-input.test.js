import assert from 'node:assert/strict';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import { formatPhoneNumber, normalizePhoneNumber, phoneInputSource } from './phone-input.js';

test('formats US telephone values without altering unsupported or excessive input', () => {
  assert.equal(formatPhoneNumber('202'), '(202');
  assert.equal(formatPhoneNumber('2025'), '(202) 5');
  assert.equal(formatPhoneNumber('+12025550110'), '+1 (202) 555-0110');
  assert.equal(formatPhoneNumber('12025550110'), '+1 (202) 555-0110');
  for (const raw of ['+44 20 7946 0100', '(202) 555-01109', '2025550110 ext 2']) {
    assert.equal(formatPhoneNumber(raw), raw);
  }
  assert.equal(formatPhoneNumber('2025550110', { country: 'GB' }), '2025550110');
});

test('normalizes supported spellings and retains explicit country identity', () => {
  const samples = [
    ['(202) 555-0110', '+12025550110'],
    ['12025550110', '+12025550110'],
    ['+1 202 555 0110', '+12025550110'],
    ['+47 22 95 60 00', '+4722956000'],
    ['+44 20 7946 0100', '+442079460100'],
    ['+44 (0)20 7946 0100', null],
    ['20255501109', null],
    ['2025550110 ext 2', null],
    ['1025550110', null],
    ['+120255501109', null],
  ];
  for (const [raw, result] of samples) {
    assert.equal(normalizePhoneNumber(raw), result);
    if (result) assert.equal(normalizePhoneNumber(result), result);
  }
});

test('ships the same portable behavior to inline hosts without module globals', () => {
  const api = runInNewContext(`${phoneInputSource}\n({ bindPhoneInput, formatPhoneNumber, normalizePhoneNumber })`);
  assert.equal(api.formatPhoneNumber('2025550110'), '(202) 555-0110');
  assert.equal(api.normalizePhoneNumber('2025550110'), '+12025550110');
  assert.equal(typeof api.bindPhoneInput, 'function');
});
