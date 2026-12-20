import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  COLOR_ROLES,
  SPACING_ROLES,
  OTHER_ROLES,
  RETIRED_BN_ALIASES,
  RULE_BN_PREFIX_DOC,
  renderTokenMapMarkdown,
} from '../src/token-map.js';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../../..');
const read = (p) => readFileSync(resolve(root, p), 'utf8');

const styles = read('libs/basenative/src/styles.js');
const renderJs = read('libs/basenative/src/render.js');
const designMd = read('apps/basenative-framework/workspace/DESIGN.md');
const themeReadme = read('apps/basenative-framework/workspace/packages/theme/README.md');
const workspaceReadme = read('apps/basenative-framework/workspace/README.md');
const tokensCss = read('apps/basenative-framework/workspace/packages/components/src/tokens.css');
const colorJson = JSON.parse(read('apps/basenative-framework/workspace/packages/components/tokens/color.json'));
const spacingJson = JSON.parse(read('apps/basenative-framework/workspace/packages/components/tokens/spacing.json'));
const sizeJson = JSON.parse(read('apps/basenative-framework/workspace/packages/components/tokens/size.json'));
const shadowJson = JSON.parse(read('apps/basenative-framework/workspace/packages/components/tokens/shadow.json'));
const layerJson = JSON.parse(read('apps/basenative-framework/workspace/packages/components/tokens/layer.json'));
const fontJson = JSON.parse(read('apps/basenative-framework/workspace/packages/components/tokens/font.json'));
const darkJson = JSON.parse(read('apps/basenative-framework/workspace/packages/components/tokens/modes/dark.json'));

function tokenDecls(css, selectorRx) {
  const m = css.match(selectorRx);
  if (!m) return {};
  const out = {};
  for (const [, name, value] of m[0].matchAll(/(--[a-z0-9-]+)\s*:\s*([^;}]+)/g)) {
    out[name] = value.trim();
  }
  return out;
}

const lightDecls = tokenDecls(styles, /:root\{[^}]+\}/);
const darkDecls = tokenDecls(styles, /prefers-color-scheme:dark\)\{:root\{[^}]+\}/);

function walkTokens(obj, prefix = '', acc = {}) {
  if (obj && typeof obj === 'object' && '$value' in obj) acc[prefix] = obj.$value;
  if (obj && typeof obj === 'object') {
    for (const [k, v] of Object.entries(obj)) {
      if (k.startsWith('$') || v == null || typeof v !== 'object') continue;
      walkTokens(v, prefix ? `${prefix}-${k}` : k, acc);
    }
  }
  return acc;
}

function resolveRef(value, tables, depth = 0) {
  if (typeof value !== 'string') return value;
  const m = value.match(/^\{([a-z0-9-]+)\}$/);
  if (!m || depth > 8) return value;
  for (const table of tables) {
    if (table[m[1]] != null) return resolveRef(table[m[1]], tables, depth + 1);
  }
  return value;
}

const lightSheet = {
  ...walkTokens(spacingJson),
  ...walkTokens(sizeJson),
  ...walkTokens(shadowJson),
  ...walkTokens(layerJson),
  ...walkTokens(fontJson),
  ...walkTokens(colorJson),
};
const darkSheet = { ...lightSheet, ...walkTokens(darkJson) };

function sheetValue(name, mode = 'light') {
  const key = name.replace(/^--/, '');
  const table = mode === 'dark' ? darkSheet : lightSheet;
  return resolveRef(table[key], [table, lightSheet]);
}

function declaredInCss(name) {
  const re = new RegExp(`(?:^|\\s)${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}:`);
  return re.test(tokensCss);
}

function normColor(s) {
  if (s == null) return '';
  let t = String(s).trim().toLowerCase().replace(/\s+/g, ' ');
  const hex = t.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/);
  if (hex) {
    const h = hex[1];
    return h.length === 3 ? `#${h[0]}${h[0]}${h[1]}${h[1]}${h[2]}${h[2]}` : `#${h}`;
  }
  const rgb = t.match(/^rgba?\(\s*(\d+)\s*[, ]\s*(\d+)\s*[, ]\s*(\d+)(?:\s*[,/]\s*([\d.]+))?\s*\)$/);
  if (rgb) {
    const a = rgb[4] == null ? '' : ` / ${Number(rgb[4])}`;
    return `rgb(${rgb[1]} ${rgb[2]} ${rgb[3]}${a})`;
  }
  return t;
}

test('every coming-soon color token maps 1:1 onto a BaseNative role or is listed unmapped', () => {
  const defined = new Set([
    ...Object.keys(lightDecls).filter((n) => !n.startsWith('--bn-') && !/^--(color|spacing|size|shadow|layer|font|material|motion|radius)-/.test(n)),
    ...Object.keys(darkDecls).filter((n) => !n.startsWith('--bn-') && !/^--(color|spacing|size|shadow|layer|font|material|motion|radius)-/.test(n)),
  ]);
  // Color-ish names plus glows (declared in render.js, used in styles).
  const colorTokens = [...defined].filter((n) =>
    !['--radius', '--shadow'].includes(n),
  );
  colorTokens.push('--glow-a', '--glow-b');
  const mapped = COLOR_ROLES.map((r) => r.token);
  assert.deepEqual([...new Set(mapped)].sort(), mapped.slice().sort(), 'COLOR_ROLES tokens must be unique');
  assert.deepEqual(
    [...new Set(colorTokens)].sort(),
    mapped.slice().sort(),
    'COLOR_ROLES must cover every coming-soon color token and no extras',
  );
  for (const row of COLOR_ROLES) {
    if (row.match === 'unmapped') {
      assert.equal(row.role, null, `${row.token} unmapped rows have no role (do not invent one)`);
    } else {
      assert.match(row.role, /^--color-/, `${row.token} maps onto a --color-* role`);
      assert.ok(declaredInCss(row.role), `${row.role} must exist in tokens.css`);
      assert.ok(sheetValue(row.role, 'light'), `${row.role} must exist in color.json`);
    }
  }
});

test('map light and dark values match styles.js (and the BaseNative sheet)', () => {
  for (const row of COLOR_ROLES) {
    if (row.token.startsWith('--glow-')) continue;
    const light = lightDecls[row.token];
    const dark = darkDecls[row.token] ?? lightDecls[row.token];
    assert.equal(normColor(light), normColor(row.light.comingSoon), `${row.token} light coming-soon value`);
    assert.equal(normColor(dark), normColor(row.dark.comingSoon), `${row.token} dark coming-soon value`);
    if (row.role && row.match !== 'brand' && row.match !== 'unmapped') {
      assert.equal(normColor(sheetValue(row.role, 'light')), normColor(row.light.baseNative), `${row.role} light sheet value`);
      assert.equal(normColor(sheetValue(row.role, 'dark')), normColor(row.dark.baseNative), `${row.role} dark sheet value`);
      const same =
        normColor(row.light.comingSoon) === normColor(row.light.baseNative) &&
        normColor(row.dark.comingSoon) === normColor(row.dark.baseNative);
      if (row.match === 'exact') assert.ok(same, `${row.token} marked exact but values differ`);
      if (row.match === 'drift') assert.ok(!same, `${row.token} marked drift but values match`);
    }
    if (row.match === 'brand') {
      assert.ok(row.role, `${row.token} brand override still names a role`);
      assert.equal(normColor(sheetValue(row.role, 'light')), normColor(row.light.baseNative), `${row.role} brand row records the sheet default`);
    }
  }
  assert.match(renderJs, /--glow-a:\$\{rgba\([^)]+0\.13\)\}/);
  assert.match(renderJs, /--glow-b:\$\{rgba\([^)]+0\.07\)\}/);
});

test('spacing roles that name a token exist on the sheet; no invented steps', () => {
  const invented = ['--spacing-16', '--spacing-half', '--spacing-9', '--spacing-10', '--spacing-11'];
  for (const name of invented) {
    assert.equal(sheetValue(name), undefined, `${name} is not on the sheet; do not invent it`);
    assert.ok(!declaredInCss(name), `${name} must not appear in tokens.css`);
  }
  for (const row of SPACING_ROLES) {
    if (!row.role) continue;
    for (const part of row.role.split('/')) {
      const name = part.trim();
      if (!name.startsWith('--spacing-') && !name.startsWith('--size-')) continue;
      assert.ok(declaredInCss(name) || sheetValue(name), `${name} must exist on the sheet`);
    }
  }
  const onScale = SPACING_ROLES.filter((r) => r.match === 'exact' && r.role?.startsWith('--spacing-'));
  assert.ok(onScale.length >= 10, 'the 1:1 spacing scale is represented');
  const off = SPACING_ROLES.filter((r) => r.match === 'drift' && !r.role);
  assert.ok(off.some((r) => r.comingSoon === '64px'), '4rem / 64px drift is listed (no --spacing-16)');
  assert.ok(off.some((r) => r.comingSoon === '2px'), '2px drift is listed (no --spacing-half)');
});

test('other roles (radius, shadow, type, layer, size) point at real tokens', () => {
  for (const row of OTHER_ROLES) {
    if (!row.role) continue;
    const primary = row.role.split(' / ')[0].trim();
    assert.ok(declaredInCss(primary) || sheetValue(primary), `${primary} must exist on the sheet`);
  }
  const radius = OTHER_ROLES.find((r) => r.token === '--radius');
  assert.equal(radius.comingSoon, lightDecls['--radius']);
  assert.equal(radius.role, '--size-radius-container');
  assert.equal(sheetValue('--size-radius-container'), sheetValue('--size-radius-xl'));
  assert.equal(sheetValue('--size-radius-xl'), '1rem');
  const shadow = OTHER_ROLES.find((r) => r.token === '--shadow');
  assert.ok(lightDecls['--shadow'].includes('8px 24px'));
  assert.equal(shadow.role, '--shadow-raised');
});

test('--bn-* aliases are removed from coming-soon and the prefix rule is one written rule', () => {
  assert.doesNotMatch(styles, /--bn-/);
  assert.doesNotMatch(renderJs, /--bn-/);
  for (const row of RETIRED_BN_ALIASES) assert.match(row.alias, /^--bn-/);
  assert.equal(RETIRED_BN_ALIASES.length, 7);
  assert.equal(RULE_BN_PREFIX_DOC, 'apps/basenative-framework/workspace/DESIGN.md');
  assert.match(designMd, /`--bn-\*` is retired/);
  assert.match(designMd, /Do not add `--bn-\*` aliases/);
  assert.match(designMd, /CTI\+ bridge/);
  assert.match(designMd, /`tokens-legacy\.css` is gone/);
  assert.doesNotMatch(themeReadme, /tokens-legacy\.css/);
  assert.doesNotMatch(themeReadme, /Its `--bn-\*` ladder/);
  assert.doesNotMatch(workspaceReadme, /the `--bn-\*` bridge/);
  assert.match(themeReadme, /`--bn-\*` is retired/);
});

test('TOKEN-MAP.md stays generated from token-map.js', () => {
  const md = read('libs/basenative/TOKEN-MAP.md');
  assert.equal(md, renderTokenMapMarkdown());
  for (const row of COLOR_ROLES) {
    assert.ok(md.includes(row.token), `markdown lists ${row.token}`);
    if (row.role) assert.ok(md.includes(row.role), `markdown lists ${row.role}`);
  }
});

test('no React or JSX in the coming-soon kit', () => {
  assert.doesNotMatch(styles, /react|jsx/i);
  assert.doesNotMatch(read('libs/basenative/src/token-map.js'), /from ['"]react['"]/);
});
