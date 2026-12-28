import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { appDir, siteNames } from '../../../tools/deploy/app-dir.mjs';
import { contrast, emitBrandTokens } from '../src/brand.js';
import { CSS, PAGE_CSS } from '../src/styles.js';

const root = new URL('../../../', import.meta.url);
const rule = (sheet, selector) => sheet.split('\n').find(line => line.startsWith(selector + '{')) ?? '';

test('controls pair the semantic fill and ring with the brand label outside a template', () => {
  // A page-only owner shell has no data-template aliases. Its --accent
  // fallback is neutral even when the label is ink for a light brand fill.
  for (const sheet of [CSS, PAGE_CSS]) {
    for (const selector of ['.btn', '.btn.glass-prominent', '.signup .btn[disabled]', '.btn[disabled]:where(:not(.ghost,.ok))']) {
      const style = rule(sheet, selector);
      assert.ok(style.includes('var(--accent-fill,var(--color-tint))'), selector + ' uses the paired fill');
      assert.ok(style.includes('var(--color-text-on-tint)'), selector + ' keeps its label');
      if (!selector.includes('[disabled]')) assert.ok(style.includes('var(--color-tint-ring,'), selector + ' keeps its ring');
    }
    const danger = rule(sheet, '.btn.destructive[disabled]');
    assert.match(danger, /color:var\(--color-danger-strong\)/);
    assert.match(danger, /opacity:1[;}]/);
    assert.match(rule(sheet, '.navlink'), /color:var\(--color-text-label\)/);
  }
});

test('all domain themes supply legible primary labels, rings and disabled danger text', () => {
  const dir = fileURLToPath(root);
  for (const site of siteNames(dir)) {
    const { brand } = JSON.parse(readFileSync(new URL(appDir(site, dir) + '/content.json', root), 'utf8'));
    const tokens = emitBrandTokens(brand, site);
    for (const scheme of ['light', 'dark']) {
      const { tint, tintRing, textOnTint, dangerStrong, backgroundGrouped2 } = tokens[scheme];
      const id = site + ' ' + scheme;
      assert.ok(contrast(tint, textOnTint) >= 4.5, id + ' primary');
      const boundary = tintRing === 'transparent' ? tint : tintRing;
      assert.ok(contrast(boundary, backgroundGrouped2) >= 3, id + ' edge');
      assert.ok(contrast(dangerStrong, backgroundGrouped2) >= 4.5, id + ' disabled danger');
    }
  }
});
