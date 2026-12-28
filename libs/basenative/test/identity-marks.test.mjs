import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { Resvg } from '@resvg/resvg-js';
import { contrast } from '../src/brand.js';
import { marks, MARK_KEYS } from '../src/marks/index.js';
import { faviconSvg, glyphSvg, hasSmallMark, inlineMark, tileSvg, SMALL_GRID } from '../src/logo.js';

const site = mark => ({ name: mark, brand: { mark } });

test('each identity has distinct closed, single-ink artwork on both grids', () => {
  assert.equal(MARK_KEYS.length, 11);
  const seen = new Set();
  for (const key of MARK_KEYS) {
    const mark = marks[key];
    assert.equal(mark.name, key);
    for (const [art, size] of [[mark.body, 64], [mark.small, SMALL_GRID]]) {
      const label = key + ' at ' + size;
      // Absolute commands keep every endpoint and Bézier control point
      // inside the canvas. The small paths inherit ink from the composer.
      const paths = [...art.matchAll(/<path(?: fill="currentColor" stroke="none")?(?: fill-rule="evenodd")? d="([MLHVCQZ0-9 .]+)"\/>/g)];
      assert.ok(paths.length && paths.length <= 2, label);
      assert.equal(paths.map(([tag]) => tag).join(''), art, label);
      for (const [tag, data] of paths) {
        if (size === 64) assert.match(tag, /fill="currentColor" stroke="none"/, label);
        assert.match(data, /^(?:M[0-9][LHVCQ0-9 .]*Z *)+$/, label);
        for (const n of data.match(/\d+(?:\.\d+)?/g)) {
          assert.ok(Number(n) <= size, label);
          if (size === SMALL_GRID) assert.ok(Number.isInteger(Number(n)), label);
        }
      }
      const drawing = paths.map(([, data]) => data).join('').replaceAll(' ', '');
      assert.ok(!seen.has(drawing), label);
      seen.add(drawing);
    }
  }
});

test('favicons and tab glyphs use the small design while brand tiles and lockups keep the full design', () => {
  for (const key of MARK_KEYS) {
    const c = site(key);
    const { body, small } = marks[key];
    for (const svg of [faviconSvg(c), glyphSvg(c, { size: 16, small: true })]) {
      assert.ok(svg.includes(small) && !svg.includes(body), key);
      assert.match(svg, /fill="currentColor"/, key);
    }
    for (const svg of [tileSvg(c, { fill: '#fff', ink: '#000' }), glyphSvg(c, { size: 64 })]) {
      assert.ok(svg.includes(body) && !svg.includes(small), key);
    }
  }
});

test('standalone logos carry the site name and decorative marks defer to the adjacent wordmark', () => {
  for (const key of MARK_KEYS) {
    const c = site(key);
    const logo = glyphSvg(c);
    assert.match(logo, /role="img"/, key);
    assert.ok(logo.includes('aria-label="' + c.name + ' logo"'), key);
    assert.match(inlineMark(c), /aria-hidden="true"/, key);
  }
});

test('a full-size-only identity still renders a favicon without scaling it as a tab glyph', () => {
  const key = 'fullOnlyFixture';
  const c = site(key);
  marks[key] = { name: key, body: '<path d="M4 4H60V60H4Z"/>' };
  try {
    assert.equal(hasSmallMark(c), false);
    assert.equal(glyphSvg(c, { small: true }), glyphSvg(c));
    assert.ok(faviconSvg(c).includes(marks[key].body));
    assert.doesNotMatch(faviconSvg(c), /scale\(4\)/);
  } finally {
    delete marks[key];
  }
});

test('every tab glyph remains distinguishable and visible at 16, 24 and 32 pixels in both themes', () => {
  const hex = (n) => n.toString(16).padStart(2, '0').repeat(3);
  const signatures = new Map();
  for (const size of [16, 24, 32]) for (const [ink, tab] of [[0, 255], [255, 31]]) {
    const seen = new Set();
    for (const key of MARK_KEYS) {
      const rendered = new Resvg(glyphSvg(site(key), { color: '#' + hex(ink), size, small: true }), {
        font: { loadSystemFonts: false },
      }).render();
      assert.equal(rendered.width, size);
      assert.equal(rendered.height, size);
      const alpha = [];
      let visible = 0;
      for (let offset = 0; offset < rendered.pixels.length; offset += 4) {
        const opacity = rendered.pixels[offset + 3] / 255;
        alpha.push(rendered.pixels[offset + 3]);
        const composed = Math.round(ink * opacity + tab * (1 - opacity));
        if (contrast('#' + hex(composed), '#' + hex(tab)) >= 3) visible++;
      }
      assert.ok(visible >= size * size * 0.08, key + ' must remain visible at ' + size);
      assert.ok(visible < size * size * 0.85, key + ' must not collapse into a filled square');
      const signature = createHash('sha256').update(Buffer.from(alpha)).digest('hex');
      assert.ok(!seen.has(signature), key + ' must have distinct raster geometry at ' + size);
      seen.add(signature);
      const id = key + ':' + size;
      if (signatures.has(id)) assert.equal(signature, signatures.get(id), key + ' geometry stable across themes');
      else signatures.set(id, signature);
    }
  }
});
