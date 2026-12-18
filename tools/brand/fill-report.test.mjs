// node --test tools/brand/fill-report.test.mjs
// basenative T144378 (CDO review nit on PR #270): the fill swatch sheet draws a dark-mode row per brand and prints the
// ring DeltaE2000; the markdown table keeps its ring dE2000 column. Importing the module must not print the report.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { siteNames } from '../deploy/app-dir.mjs';
import { rows, markdown, note, sheetSvg } from './fill-report.mjs';

const script = fileURLToPath(new URL('./fill-report.mjs', import.meta.url));
const root = fileURLToPath(new URL('../..', import.meta.url));
const r = rows();
const brands = siteNames();

test('rows: one light and one dark row per brand', () => {
  assert.equal(r.length, brands.length * 2);
  for (const app of brands) {
    assert.deepEqual(r.filter((x) => x.app === app).map((x) => x.scheme), ['light', 'dark']);
  }
});

test('dark rows: dark paints accentDark with no ring, so dark is unchanged and carries no ring dE', () => {
  for (const x of r.filter((y) => y.scheme === 'dark')) {
    assert.equal(x.ring, null, x.app);
    assert.equal(x.fill, x.sheet, x.app);
    assert.equal(x.ringDE, null, x.app);
    assert.equal(note(x), 'dark unchanged', x.app);
  }
});

test('ring dE2000: printed for the ring fallback brands (basenative, hipowerinc) in light mode', () => {
  const ringed = r.filter((x) => x.ring);
  assert.deepEqual(ringed.map((x) => x.app + '/' + x.scheme).sort(), ['basenative/light', 'hipowerinc/light']);
  for (const x of ringed) {
    assert.ok(x.ringDE > 10, x.app + ' ring dE ' + x.ringDE);
    assert.equal(note(x), 'ring ' + x.ring + ' ' + x.ringMin.toFixed(2) + ':1, ring dE2000 ' + x.ringDE.toFixed(1));
  }
  assert.equal(ringed.find((x) => x.app === 'basenative').ringDE.toFixed(1), '16.6');
  assert.equal(ringed.find((x) => x.app === 'hipowerinc').ringDE.toFixed(1), '22.7');
});

test('markdown: keeps the ring dE2000 column and lists every light and dark row', () => {
  const md = markdown(r).split('\n');
  assert.match(md[0], /\| ring dE2000 \|$/);
  assert.equal(md.length, r.length + 2);
  assert.match(md.find((l) => l.startsWith('| basenative | light')), /\| 16\.6 \|$/);
  assert.match(md.find((l) => l.startsWith('| hipowerinc | light')), /\| 22\.7 \|$/);
  assert.equal(md.filter((l) => l.includes(' | dark | ')).length, brands.length);
});

test('swatch sheet: a light and a dark row per brand, dark rows on the dark page with "dark unchanged", ring dE2000 printed', () => {
  const svg = sheetSvg(r);
  assert.match(svg, /height="1540"/);
  assert.equal((svg.match(/\(light\)<\/text>/g) ?? []).length, brands.length);
  assert.equal((svg.match(/\(dark\)<\/text>/g) ?? []).length, brands.length);
  assert.equal((svg.match(/>dark unchanged<\/text>/g) ?? []).length, brands.length);
  assert.equal((svg.match(/fill="#0b0c0e"/g) ?? []).length, brands.length);
  for (const app of brands) {
    assert.ok(svg.includes('>' + app + ' (light)</text>'), app + ' light');
    assert.ok(svg.includes('>' + app + ' (dark)</text>'), app + ' dark');
  }
  assert.ok(svg.includes('>ring #b28d00 3.03:1, ring dE2000 16.6</text>'));
  assert.ok(svg.includes('>ring #a39300 3.01:1, ring dE2000 22.7</text>'));
});

test('CLI: prints the table, writes the light+dark PNG sheet, and importing the module prints nothing', () => {
  const dir = mkdtempSync(join(tmpdir(), 'fill-report-'));
  try {
    const out = join(dir, 'sheet.png');
    const stdout = execFileSync(process.execPath, [script, '--sheet', out], { cwd: root, encoding: 'utf8' });
    assert.match(stdout, /\| ring dE2000 \|/);
    assert.match(stdout, /\| basenative \| light \|.*\| 16\.6 \|/);
    assert.match(stdout, /wrote /);
    const png = readFileSync(out);
    assert.deepEqual([...png.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    assert.equal(png.readUInt32BE(16), 1360);
    assert.equal(png.readUInt32BE(20), 3080);
    const imported = execFileSync(process.execPath, ['--input-type=module', '-e', 'await import(' + JSON.stringify(new URL('./fill-report.mjs', import.meta.url).href) + ')'], { cwd: root, encoding: 'utf8' });
    assert.equal(imported, '');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
