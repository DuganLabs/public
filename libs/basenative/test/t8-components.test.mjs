// basenative T8: the shared landing consumes BaseNative token roles and marks the five BaseNative components.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CSS } from '../src/styles.js';

const render = readFileSync(new URL('../src/render.js', import.meta.url), 'utf8');

test('T8: pages read BaseNative role names, which alias the landing values', () => {
  for (const role of ['--color-background', '--color-text-label', '--color-tint', '--color-border-separator-opaque', '--spacing-4', '--size-target-min', '--shadow-raised']) {
    assert.ok(CSS.includes(role + ':'), role + ' is declared');
  }
  assert.match(CSS, /--color-background:var\(--bg\)/);
  assert.match(CSS, /--color-tint:var\(--accent\)/);
  assert.doesNotMatch(CSS, /--bn-/);
  // No rule outside the alias block reads a legacy short name.
  const body = CSS.slice(CSS.indexOf('a{color:inherit}'));
  assert.doesNotMatch(body, /var\(--(bg|surface|fg|muted|faint|line|control-border|accent-ink|accent-strong|accent-soft|ok|err|radius|shadow)\)/);
});

test('T8: button, field, checkbox, card and site-footer carry the BaseNative component markers', () => {
  for (const c of ['button', 'field', 'checkbox', 'card', 'site-footer']) {
    assert.ok(render.includes('data-bn="' + c + '"'), c + ' marker');
  }
  assert.match(render, /data-bn="button" data-variant="primary"/);
  assert.match(render, /Built|footer/);
});
