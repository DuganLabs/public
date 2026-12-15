// basenative T16 / brief F12: ensureOnTint steps OKLCH lightness only. accent-strong keeps the brand hue (within 5 deg of the Dec 5 sheet hex,
// the hard gate of F6/F11 design AC 3) and reads at 4.5:1 or better on the surface, the card and its own accent-soft tint. The measuring code is
// tools/brand/color-metrics.mjs, written independently of brand.js so a bug in brand.js cannot hide from it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { deriveTheme, ensureOnTint, hexToHsl, hslToHex, SURFACE_LIGHT, CARD_LIGHT, SURFACE_DARK, CARD_DARK } from '@duganlabs/basenative/brand';
import { fidelity, hueDelta, minContrast, wcag, oklch } from '../../../tools/brand/color-metrics.mjs';
import { appDir, siteNames } from '../../../tools/deploy/app-dir.mjs';

const HUE_GATE = 5; // degrees, OKLCH
const MIN_CONTRAST = 4.5;
const TEXT_DE_LIMIT = 15; // F6 design AC 3: accent-strong text within dE2000 15 of the sheet hex, waived when the sheet hex itself fails 4.5:1 (CDO amendment, Dec 14)
const load = (a) => JSON.parse(readFileSync(`${appDir(a)}/content.json`, 'utf8'));
const SCHEME = { light: { surfaces: [SURFACE_LIGHT, CARD_LIGHT], alpha: 0.1, dir: 'darken' }, dark: { surfaces: [SURFACE_DARK, CARD_DARK], alpha: 0.16, dir: 'lighten' } };

/** The ensureOnTint that shipped before T16: HSL lightness steps. Kept only as a negative control, to show the gate below can fail. */
function hslEnsureOnTint(hex, surfaces, alpha, direction) {
  const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const soft = (h, bg) => '#' + rgb(h).map((v, i) => Math.round(alpha * v + (1 - alpha) * rgb(bg)[i]).toString(16).padStart(2, '0')).join('');
  const ok = (h) => surfaces.every((bg) => wcag(h, bg) >= 4.5 && wcag(h, soft(h, bg)) >= 4.5);
  if (ok(hex)) return hex;
  const [h, s, l] = hexToHsl(hex);
  for (let i = 1; i <= 100; i++) {
    const next = hslToHex([h, s, Math.min(1, Math.max(0, l + (direction === 'lighten' ? i : -i) * 0.01))]);
    if (ok(next)) return next;
  }
  return direction === 'lighten' ? '#ffffff' : '#000000';
}

/** [scheme, Dec 5 sheet hex, derived accent-strong] for a site: light uses the primary, dark uses the secondary when it reads on the dark surface. */
function pairsFor(app) {
  const { brand } = load(app);
  const t = deriveTheme(brand.primary, brand.secondary);
  const darkSheet = brand.secondary && wcag(brand.secondary, SURFACE_DARK) >= 4.5 ? brand.secondary : brand.primary;
  return [['light', brand.primary.toLowerCase(), t.accentStrong], ['dark', darkSheet.toLowerCase(), t.accentStrongDark]];
}

test('accent-strong keeps the Dec 5 sheet hue (<= 5 deg OKLCH) and reads at 4.5:1 on surface, card and tint, all 11 brand blocks, light and dark (T16, F12)', () => {
  const apps = siteNames();
  assert.equal(apps.length, 11);
  for (const app of apps) {
    for (const [scheme, sheet, strong] of pairsFor(app)) {
      const f = fidelity(sheet, strong, scheme);
      assert.ok(f.hue <= HUE_GATE, `${app} ${scheme}: hue drift ${f.hue.toFixed(2)} deg > ${HUE_GATE} (sheet ${sheet} -> ${strong})`);
      assert.ok(f.min >= MIN_CONTRAST, `${app} ${scheme}: accent-strong ${strong} lowest contrast ${f.min.toFixed(2)} < ${MIN_CONTRAST}`);
      if (f.sheetMin >= MIN_CONTRAST) assert.ok(f.dE <= TEXT_DE_LIMIT, `${app} ${scheme}: sheet hex passes ${MIN_CONTRAST}:1 so dE2000 ${f.dE.toFixed(1)} must be <= ${TEXT_DE_LIMIT}`);
    }
  }
});

test('ensureOnTint steps OKLCH lightness only: hue within 5 deg and 4.5:1 for a sweep of hues, saturations and lightnesses, both directions', () => {
  let stepped = 0;
  for (const [scheme, { surfaces, alpha, dir }] of Object.entries(SCHEME)) {
    for (let h = 0; h < 360; h += 10) {
      for (const s of [0.35, 0.65, 0.95]) {
        for (const l of [0.2, 0.35, 0.5, 0.65, 0.8]) {
          const start = hslToHex([h, s, l]);
          const out = ensureOnTint(start, surfaces, alpha, dir);
          assert.ok(minContrast(out, scheme) >= MIN_CONTRAST, `${scheme} ${start} -> ${out}: contrast ${minContrast(out, scheme).toFixed(2)}`);
          if (out === start) continue;
          stepped++;
          if (oklch(start).C < 0.03) continue; // near-gray: hue is not defined to within 5 deg on an 8-bit grid
          assert.ok(hueDelta(start, out) <= HUE_GATE, `${scheme} ${start} -> ${out}: hue drift ${hueDelta(start, out).toFixed(2)} deg`);
        }
      }
    }
  }
  assert.ok(stepped > 100, 'the sweep must actually step colors (' + stepped + ')');
});

test('negative controls: the gates above do fail for the HSL stepping T16 replaced, and for a sheet hex under 4.5:1', () => {
  // warrendugan dark: HSL lightness steps drifted 7.96 deg (22.3 -> 14.4) before T16.
  const old = hslEnsureOnTint('#c8102e', SCHEME.dark.surfaces, SCHEME.dark.alpha, 'lighten');
  assert.ok(hueDelta('#c8102e', old) > HUE_GATE, `old HSL stepping gave ${old}, drift ${hueDelta('#c8102e', old).toFixed(2)}`);
  const now = ensureOnTint('#c8102e', SCHEME.dark.surfaces, SCHEME.dark.alpha, 'lighten');
  assert.ok(hueDelta('#c8102e', now) <= HUE_GATE && now !== old);
  // The contrast metric flags a sub-4.5 text color (the unadjusted sheet hex on dark) instead of passing everything.
  assert.ok(minContrast('#c8102e', 'dark') < MIN_CONTRAST);
  assert.ok(fidelity('#c8102e', '#f84d55', 'dark').hue < HUE_GATE && fidelity('#c8102e', '#f25770', 'dark').hue > HUE_GATE);
});
