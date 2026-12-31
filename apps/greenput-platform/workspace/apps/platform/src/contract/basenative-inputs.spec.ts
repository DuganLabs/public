// @vitest-environment node
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { platformInputs } from '../../basenative-inputs.mjs';

function digest(target: 'build' | 'test', changed = '') {
  return platformInputs(target, (url: URL) => {
    const bytes = readFileSync(url);
    return changed && url.pathname.endsWith('/' + changed)
      ? Buffer.concat([bytes, Buffer.of(1)])
      : bytes;
  });
}

it('invalidates the platform when a shared stylesheet, icon or phone control input changes', () => {
  for (const target of ['build', 'test'] as const) {
    const original = digest(target);
    expect(digest(target, 'record-detail.css')).not.toBe(original);
    expect(digest(target, 'icon-reference.js')).not.toBe(original);
    expect(digest(target, 'libs/basenative/src/phone-input.js')).not.toBe(
      original,
    );
    expect(
      digest(target, 'packages/runtime/src/shared/phone-input.js'),
    ).not.toBe(original);
    expect(digest(target)).toBe(original);
  }
});

it('includes picker, font and sprite inputs only in the targets that read them', () => {
  for (const name of [
    'icons.js',
    'temporal-picker.js',
    'alata-latin.woff2',
    'OFL.txt',
  ]) {
    expect(digest('build', name)).not.toBe(digest('build'));
    expect(digest('test', name)).toBe(digest('test'));
  }
});

it('fails on a missing input instead of reusing a cached build', () => {
  expect(() =>
    platformInputs('build', () => {
      throw new Error('missing');
    }),
  ).toThrow('missing');
});
