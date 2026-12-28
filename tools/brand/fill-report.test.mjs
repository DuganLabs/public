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

// basenative T278216: a brand.ring override is shown (ring, ring-on-page, ring dE2000) and flagged "(override)" in the table,
// JSON and sheet. With no override, rows carry no ringOverride key, so the report output is unchanged.
test('T278216 override: table, JSON and sheet show the override ring with its contrast and dE2000 and flag it; omitted output has no flag', async () => {
  const { mkdtempSync, mkdirSync, writeFileSync, rmSync, symlinkSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { pathToFileURL } = await import('node:url');
  assert.ok(r.every((x) => !('ringOverride' in x)), 'no existing brand sets brand.ring');
  assert.doesNotMatch(markdown(r), /override/);
  assert.doesNotMatch(sheetSvg(r), /override/);
  assert.doesNotMatch(JSON.stringify(r), /ringOverride/);

  const dir = mkdtempSync(join(tmpdir(), 'fill-report-ring-'));
  const { realpathSync } = await import('node:fs');
  const real = realpathSync(dir); // macOS tmpdir is a symlink; the CLI main check compares real paths
  try {
    mkdirSync(join(dir, 'tools/brand'), { recursive: true });
    mkdirSync(join(dir, 'tools/deploy'), { recursive: true });
    mkdirSync(join(dir, 'libs/basenative/src'), { recursive: true });
    symlinkSync(join(root, 'libs/basenative/node_modules'), join(dir, 'libs/basenative/node_modules'), process.platform === 'win32' ? 'junction' : 'dir');
    mkdirSync(join(dir, 'services/tenant-site/tenants/basenative'), { recursive: true });
    for (const f of [
      'tools/brand/fill-report.mjs', 'tools/brand/color-metrics.mjs', 'tools/deploy/app-dir.mjs',
      'libs/basenative/src/brand.js', 'libs/basenative/src/identity.js',
      'libs/basenative/src/appearance.js', 'libs/basenative/src/icon-reference.js', 'libs/basenative/src/escape.js',
    ]) {
      writeFileSync(join(dir, f), readFileSync(join(root, f)));
    }
    const content = JSON.parse(readFileSync(join(root, 'services/tenant-site/tenants/basenative/content.json'), 'utf8'));
    content.brand.ring = '#AD8900';
    writeFileSync(join(dir, 'services/tenant-site/tenants/basenative/content.json'), JSON.stringify(content, null, 2));
    const url = pathToFileURL(join(dir, 'tools/brand/fill-report.mjs')).href;
    const mod = await import(url);
    // rows() resolves apps from the cwd, so evaluate it inside the fixture copy.
    const o = JSON.parse(execFileSync(process.execPath, ['--input-type=module', '-e', 'const m = await import(' + JSON.stringify(url) + '); console.log(JSON.stringify(m.rows()))'], { cwd: real, encoding: 'utf8' }));
    const light = o.find((x) => x.scheme === 'light');
    const dark = o.find((x) => x.scheme === 'dark');
    assert.equal(light.ring, '#ad8900');
    assert.equal(light.ringOverride, true);
    assert.ok(light.ringMin >= 3);
    assert.ok(light.ringDE > 0);
    assert.equal(dark.ring, null);
    assert.equal('ringOverride' in dark, false);
    const md = mod.markdown(o);
    assert.match(md, /\| basenative \| light \|.*\| #ad8900 \(override\) \| 3\.\d\d \|/);
    assert.match(md, new RegExp('\\| ' + light.ringDE.toFixed(1) + ' \\|$', 'm'));
    const json = JSON.parse(execFileSync(process.execPath, [join(real, 'tools/brand/fill-report.mjs'), '--json'], { cwd: real, encoding: 'utf8' }));
    assert.equal(json.find((x) => x.scheme === 'light').ringOverride, true);
    assert.equal(json.find((x) => x.scheme === 'light').ring, '#ad8900');
    const svg = mod.sheetSvg(o);
    assert.ok(svg.includes('stroke="#ad8900"'));
    assert.ok(svg.includes('>ring #ad8900 (override) ' + light.ringMin.toFixed(2) + ':1, ring dE2000 ' + light.ringDE.toFixed(1) + '</text>'));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
