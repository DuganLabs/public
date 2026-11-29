import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

import { CTI_BRIDGED, BRIDGE_CSS, UPSTREAM_OWNED, bridgeToCti, validateBridge } from './bridge.js';
import { defineTheme, emitThemeCss, toCss } from './theme.js';
import { AA_NONTEXT, AA_TEXT, parseCustomProperties, resolveColor } from './contrast.js';
import { assertPairings } from './audit.js';
import { darkOnlyTheme, dualTheme, minimalTheme } from './test-fixtures.js';

const BRIDGE_FILE = fileURLToPath(new URL('./bridge.css', import.meta.url));
const COMPONENTS_SRC = fileURLToPath(new URL('../../components/src/', import.meta.url));
const TRINITY_CSS = fileURLToPath(new URL('../../components/dist/trinity.css', import.meta.url));

const coreCss = readdirSync(COMPONENTS_SRC)
  .filter((f) => f.endsWith('.css'))
  .sort()
  .map((f) => readFileSync(join(COMPONENTS_SRC, f), 'utf8').replace(/\r\n/g, '\n'))
  .join('\n');
const trinityCss = readFileSync(TRINITY_CSS, 'utf8').replace(/\r\n/g, '\n');
const componentsCss = `${coreCss}\n${trinityCss}`;

// Tokens declared in the global token sheet (`tokens.css`). Any custom property
// declared inside `dist/trinity.css` that is NOT in `tokens.css` is a
// component-local override hook (e.g. `--color-bkg-button`) rather than a
// global design token, so `validateBridge` excludes those local hooks.
const tokensCss = readFileSync(join(COMPONENTS_SRC, 'tokens.css'), 'utf8').replace(/\r\n/g, '\n');
const declaredGlobal = new Set(
  [...tokensCss.matchAll(/^\s*(--[a-z0-9-]+)\s*:/gm)].map((m) => m[1]),
);
const exclude = new Set(
  [...trinityCss.matchAll(/(--[a-z0-9-]+)\s*:/g)]
    .map((m) => m[1])
    .filter((name) => !declaredGlobal.has(name)),
);

describe('bridge.css and BRIDGE_CSS are one artifact', () => {
  test('the shipped stylesheet is byte-identical to the exported string', () => {
    assert.equal(
      readFileSync(BRIDGE_FILE, 'utf8').replace(/\r\n/g, '\n'),
      BRIDGE_CSS,
      'src/bridge.css has drifted from BRIDGE_CSS in src/bridge.js — regenerate it from bridge.js',
    );
  });

  test('bridgeToCti() returns it unchanged', () => {
    assert.equal(bridgeToCti(), BRIDGE_CSS);
  });
});

describe('the bridge covers what @basenative/components actually reads', () => {
  test('every consumed global name is either bridged or explicitly left upstream', () => {
    const { ok, unbridged } = validateBridge(componentsCss, { exclude });
    assert.equal(
      ok,
      true,
      `@basenative/components reads names this package neither bridges nor lists as ` +
        `upstream-owned:\n  ${unbridged.join('\n  ')}\n` +
        'Add each to the bridge in src/bridge.js, or to UPSTREAM_OWNED with the reason.',
    );
  });

  test('nothing is claimed by both lists', () => {
    const both = CTI_BRIDGED.filter((n) =>
      Object.prototype.hasOwnProperty.call(UPSTREAM_OWNED, n),
    );
    assert.deepEqual(both, []);
  });

  test('UPSTREAM_OWNED carries a reason for every name, not just a name', () => {
    for (const [name, why] of Object.entries(UPSTREAM_OWNED)) {
      assert.ok(why && why.length > 8, `${name} is listed as upstream-owned with no real reason`);
    }
  });

  test('every name it claims to bridge is a name components declares', () => {
    const phantom = CTI_BRIDGED.filter((n) => !declaredGlobal.has(n));
    assert.deepEqual(phantom, [], 'the bridge re-points names components does not declare');
  });
});

describe('the bridge reads only theme names a theme actually emits', () => {
  const consumed = [...new Set([...BRIDGE_CSS.matchAll(/var\(\s*(--[a-z0-9-]+)/g)].map((m) => m[1]))];

  test('every referenced theme property resolves against a real theme', () => {
    assert.ok(consumed.length >= 40, `expected a real bridge, found ${consumed.length} references`);
    const css = emitThemeCss(defineTheme(minimalTheme()), { layer: false, bridge: false });
    const props = parseCustomProperties(css);
    const missing = consumed.filter((n) => !props.has(n));
    assert.deepEqual(
      missing,
      [],
      'the bridge reads theme properties that toCss() never emits — a theme would render them invalid',
    );
  });

  test('every colour it reads resolves to a literal, so nothing renders transparent', () => {
    const props = parseCustomProperties(
      emitThemeCss(defineTheme(minimalTheme()), { layer: false, bridge: false }),
    );
    for (const name of consumed) {
      const raw = props.get(name);
      if (!/^(var\(|#)/.test(raw)) continue;
      assert.doesNotThrow(() => resolveColor(name, props), `${name} does not resolve`);
    }
  });
});

describe('the bridge wins over the components dark modes', () => {
  test('both selectors carry html + :root + one attribute', () => {
    assert.match(BRIDGE_CSS, /html:root\[data-theme\],\n\s*html:root:not\(\[data-theme="light"\]\) \{/);
  });

  test('between them they match every value of data-theme, including its absence', () => {
    assert.ok(BRIDGE_CSS.includes('html:root[data-theme]'), 'no branch matches data-theme="light"');
    assert.ok(
      BRIDGE_CSS.includes('html:root:not([data-theme="light"])'),
      'no branch matches an absent data-theme',
    );
  });

  test('is emitted unlayered, so it beats @layer tokens at any specificity', () => {
    assert.equal(BRIDGE_CSS.includes('@layer'), false);
    assert.match(BRIDGE_CSS, /^\/\* @basenative\/theme — the CTI\+ bridge\./);
  });

  test('declares nothing but custom properties', () => {
    const body = BRIDGE_CSS.replace(/\/\*[\s\S]*?\*\//g, '');
    for (const decl of body.matchAll(/^\s*([a-z0-9-]+)\s*:\s*[^;{]*;/gm)) {
      assert.ok(decl[1].startsWith('--'), `the bridge sets a real property: ${decl[1]}`);
    }
  });
});

describe('a dark-only theme through the bridge', () => {
  const css = toCss(defineTheme(darkOnlyTheme()));

  test('--color-danger-fill has exactly one source and it is the dark one', () => {
    assert.equal(css.match(/--color-danger-fill:/g).length, 1);
    const props = parseCustomProperties(css);
    assert.equal(resolveColor('--color-danger-fill', props), '#27272A');
  });

  test('the emitted theme contributes no prefers-color-scheme rule of its own', () => {
    const themeOnly = toCss(defineTheme(darkOnlyTheme()), { bridge: false });
    assert.equal(themeOnly.includes('prefers-color-scheme'), false);
  });
});

describe('bridged Trinity CTI+ tokens pass WCAG contrast in both light and dark schemes', () => {
  const theme = defineTheme(dualTheme());
  const trinityPairings = [
    ['Trinity primary label on background', '--color-text-label', '--color-background', AA_TEXT],
    ['Trinity secondary label on background-2', '--color-text-label-2', '--color-background-2', AA_TEXT],
    ['Trinity tertiary label on background-3', '--color-text-label-3', '--color-background-3', AA_TEXT],
    ['Trinity label on grouped surface', '--color-text-label', '--color-background-grouped', AA_TEXT],
    ['Trinity text on tint (primary button)', '--color-text-on-tint', '--color-tint', AA_TEXT],
    ['Trinity strong tint on tint fill', '--color-tint-strong', '--color-tint-fill', AA_TEXT],
    ['Trinity text on danger solid', '--color-text-on-danger', '--color-danger-solid', AA_TEXT],
    ['Trinity danger strong on danger fill', '--color-danger-strong', '--color-danger-fill', AA_TEXT],
    ['Trinity success strong on success fill', '--color-success-strong', '--color-success-fill', AA_TEXT],
    ['Trinity warning strong on warning fill', '--color-warning-strong', '--color-warning-fill', AA_TEXT],
    ['Trinity opaque separator on background', '--color-border-separator-opaque', '--color-background', AA_NONTEXT],
  ];

  for (const scheme of ['light', 'dark']) {
    test(`all bridged Trinity pairings clear WCAG AA in ${scheme} mode`, () => {
      const css = emitThemeCss(theme, { only: scheme, layer: false, bridge: true });
      assert.doesNotThrow(() =>
        assertPairings(css, trinityPairings, `bridged Trinity (${scheme}) contrast failure:`),
      );
    });
  }
});
