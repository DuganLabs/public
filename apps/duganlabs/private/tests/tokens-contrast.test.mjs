// Contrast is a property of the token pairs the stylesheets actually paint,
// so these tests read pages/css and compute WCAG ratios from whatever is
// declared there today — they do not pin a hex value. Changing --accent to
// another colour is fine; changing it to one that cannot carry its own
// foreground is what fails.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  read, themes, resolveToken, contrastRatio, declarationBlocks,
} from './helpers/css.mjs';

const AA = 4.5;
const { dark, light } = themes();
const PALETTES = { dark, light };

function ratioOf(theme, fgToken, bgToken) {
  const fg = resolveToken(PALETTES[theme], fgToken);
  const bg = resolveToken(PALETTES[theme], bgToken);
  assert.ok(fg, `${fgToken} is not declared for the ${theme} theme`);
  assert.ok(bg, `${bgToken} is not declared for the ${theme} theme`);
  return contrastRatio(fg, bg);
}

describe('--color-text-on-tint carries text on a --color-tint background', () => {
  for (const theme of Object.keys(PALETTES)) {
    it(`${theme}: --color-text-on-tint on --color-tint clears AA`, () => {
      const ratio = ratioOf(theme, '--color-text-on-tint', '--color-tint');
      assert.ok(
        ratio >= AA,
        `--color-text-on-tint on --color-tint is ${ratio}:1 in the ${theme} theme, needs ${AA}:1`,
      );
    });
  }

  // Any rule that fills with --color-tint has to take its foreground from
  // --color-text-on-tint, which is defined per theme in brand.duganlabs.css.
  it('every rule that fills with --color-tint declares color: var(--color-text-on-tint)', () => {
    const offenders = [];
    for (const { selector, body } of declarationBlocks(read('pages/css/components.css'))) {
      const fillsWithAccent = /(?:^|[\s;])background(?:-color)?\s*:\s*var\(\s*--color-tint\s*\)/.test(body);
      if (!fillsWithAccent) continue;
      const foreground = body.match(/(?:^|[\s;])color\s*:\s*([^;}]+)/);
      const usesOnAccent = foreground && /var\(\s*--color-text-on-tint\s*\)/.test(foreground[1]);
      if (!usesOnAccent) {
        offenders.push(`${selector} → color: ${foreground ? foreground[1].trim() : '(none)'}`);
      }
    }
    assert.deepEqual(offenders, [], 'rules filling with --color-tint without --color-text-on-tint');
  });
});

describe('light-theme text accents are readable on paper', () => {
  // These are the colours that carried meaning in the comparison tables and
  // still carry it in any status text: they are used as text on the page and
  // card surfaces, so they are held to the text threshold.
  const TEXT_ACCENTS = ['--color-tint', '--green', '--amber'];
  const SURFACES = ['--surface-0', '--surface-1', '--surface-2'];

  for (const theme of Object.keys(PALETTES)) {
    for (const token of TEXT_ACCENTS) {
      for (const surface of SURFACES) {
        it(`${theme}: ${token} on ${surface} clears AA`, () => {
          const ratio = ratioOf(theme, token, surface);
          assert.ok(
            ratio >= AA,
            `${token} on ${surface} is ${ratio}:1 in the ${theme} theme, needs ${AA}:1`,
          );
        });
      }
    }
  }
});

describe('body text is readable on every surface it is painted on', () => {
  // The gap this closes: the suite checked the accent colours and the
  // on-accent foreground, but never the three text tokens themselves — and
  // the dark theme's --text-muted was under AA on all four surfaces while
  // every test passed. It is the colour of the footer, the blog dates and
  // reading times, the package version lines and the "Source: private"
  // notes, so it is body text by every use it has.
  //
  // --surface-4 is excluded because nothing outside tokens.css paints it;
  // add it here the day something does.
  const TEXT = ['--text-primary', '--text-secondary', '--text-muted'];
  const SURFACES = ['--surface-0', '--surface-1', '--surface-2', '--surface-3'];

  for (const theme of Object.keys(PALETTES)) {
    for (const token of TEXT) {
      for (const surface of SURFACES) {
        it(`${theme}: ${token} on ${surface} clears AA`, () => {
          const ratio = ratioOf(theme, token, surface);
          assert.ok(
            ratio >= AA,
            `${token} on ${surface} is ${ratio}:1 in the ${theme} theme, needs ${AA}:1`,
          );
        });
      }
    }
  }
});

describe('contrast helper', () => {
  it('matches the WCAG reference values', () => {
    assert.equal(contrastRatio('#ffffff', '#000000'), 21);
    assert.equal(contrastRatio('#ffffff', '#ffffff'), 1);
  });
});
