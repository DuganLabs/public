// Tests for tools/audit/visual-qa.mjs (basenative/T11, brief F7).
// Synthetic pages are served over 127.0.0.1 and rendered by the real CLI in
// headless Chromium, so every check is exercised end to end. Each defect test
// injects exactly one defect into an otherwise clean page and asserts that
// check (and only that check) fails; the clean page asserts zero defects.
//   node --test tools/audit/visual-qa.test.mjs
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { execFile } from 'node:child_process';
import { mkdtempSync, readFileSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { defaultTargets, parseArgs, selectTargets, isMonoFaviconSvg, evaluateFacts } from './visual-qa.mjs';

const run = promisify(execFile);
const here = dirname(fileURLToPath(import.meta.url));
const cli = join(here, 'visual-qa.mjs');

const MONO_SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><style>.g{color:#000000}@media(prefers-color-scheme:dark){.g{color:#ffffff}}</style><circle class="g" cx="32" cy="32" r="20" fill="currentColor"/></svg>';
const COLOR_SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><circle cx="32" cy="32" r="20" fill="#f5c518"/></svg>';
const ICO = Buffer.from([0, 0, 1, 0, 1, 0, 16, 16, 0, 0, 1, 0, 32, 0]);

const head = ({ lang = ' lang="en"', theme = 'both', favicon = 'mono' } = {}) => [
  '<!doctype html>',
  '<html' + lang + '>',
  '<head>',
  '<meta charset="utf-8">',
  '<meta name="viewport" content="width=device-width, initial-scale=1">',
  '<title>fixture</title>',
  theme === 'both' || theme === 'light-only' || theme === 'empty-dark' ? '<meta name="theme-color" media="(prefers-color-scheme: light)" content="#ffffff">' : '',
  theme === 'both' || theme === 'dark-only' ? '<meta name="theme-color" media="(prefers-color-scheme: dark)" content="#111111">' : '',
  theme === 'empty-dark' ? '<meta name="theme-color" media="(prefers-color-scheme: dark)" content="">' : '',
  favicon === 'none' ? '' : '<link rel="icon" href="/favicon.svg" type="image/svg+xml"><link rel="alternate icon" href="/favicon.ico" sizes="any">',
  '<style>body{margin:0;font:16px sans-serif}label{display:block}</style>',
  '</head>',
].join('\n');

const cleanBody = [
  '<body>',
  '<main>',
  '<h1>Clean page</h1>',
  '<form>',
  '<label for="email">Email</label>',
  '<input id="email" name="email" type="email">',
  '<label>Name <input name="name"></label>',
  '<label for="topic">Topic</label>',
  '<select id="topic"><option>One</option></select>',
  '<label for="msg">Message</label>',
  '<textarea id="msg"></textarea>',
  '<button type="button" aria-label="Close"></button>',
  '<span role="button" tabindex="0">Open menu</span>',
  '<button type="submit">Join</button>',
  '<input type="submit" value="Send">',
  '<input type="hidden" name="csrf">',
  '<button type="button" hidden></button>',
  '</form>',
  '</main>',
  '</body></html>',
].join('\n');

const swap = (page, from, to) => {
  if (!page.includes(from)) throw new Error('fixture anchor missing: ' + from);
  return page.replace(from, to);
};
const clean = head() + cleanBody;

const pages = {
  '/clean': head() + cleanBody,
  '/overflow': swap(clean, '<h1>', '<div style="width:2400px;height:10px"></div><h1>'),
  '/nolang': head({ lang: '' }) + cleanBody,
  '/blanklang': head({ lang: ' lang=" "' }) + cleanBody,
  '/theme-light-only': head({ theme: 'light-only' }) + cleanBody,
  '/theme-dark-only': head({ theme: 'dark-only' }) + cleanBody,
  '/theme-empty-dark': head({ theme: 'empty-dark' }) + cleanBody,
  '/nofavicon': head({ favicon: 'none' }) + cleanBody,
  '/favicon-404': swap(clean, 'href="/favicon.svg"', 'href="/missing.svg"'),
  '/favicon-color': swap(clean, 'href="/favicon.svg"', 'href="/color.svg"'),
  '/favicon-empty': swap(clean, 'href="/favicon.svg"', 'href="/empty.svg"'),
  '/unlabelled-button': swap(clean, '<button type="button" aria-label="Close"></button>', '<button type="button"></button>'),
  '/unlabelled-input': swap(clean, '<label for="email">Email</label>', ''),
  '/placeholder-only': swap(clean, '<label for="email">Email</label>', '').replace('id="email" name="email"', 'id="email" name="email" placeholder="Email"'),
  '/unlabelled-role-button': swap(clean, '<span role="button" tabindex="0">Open menu</span>', '<span role="button" tabindex="0" style="display:inline-block;width:20px;height:20px"></span>'),
};

let server;
let base;
const outDirs = [];
before(async () => {
  server = createServer((req, res) => {
    const path = new URL(req.url, 'http://x').pathname;
    if (path === '/favicon.svg') { res.writeHead(200, { 'content-type': 'image/svg+xml' }); return res.end(MONO_SVG); }
    if (path === '/color.svg') { res.writeHead(200, { 'content-type': 'image/svg+xml' }); return res.end(COLOR_SVG); }
    if (path === '/empty.svg') { res.writeHead(200, { 'content-type': 'image/svg+xml' }); return res.end(''); }
    if (path === '/favicon.ico') { res.writeHead(200, { 'content-type': 'image/x-icon' }); return res.end(ICO); }
    const html = pages[path];
    if (!html) { res.writeHead(404, { 'content-type': 'text/plain' }); return res.end('not found'); }
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end(html);
  });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  base = 'http://127.0.0.1:' + server.address().port;
});
after(() => {
  server.close();
  for (const d of outDirs) rmSync(d, { recursive: true, force: true });
});

async function qa(args) {
  const out = mkdtempSync(join(tmpdir(), 'visual-qa-'));
  outDirs.push(out);
  let code = 0;
  let stdout = '';
  let stderr = '';
  try {
    ({ stdout, stderr } = await run(process.execPath, [cli, '--out', out, ...args], { cwd: join(here, '..', '..'), timeout: 180000 }));
  } catch (e) {
    code = e.code;
    stdout = e.stdout ?? '';
    stderr = e.stderr ?? '';
  }
  const summaryPath = join(out, 'summary.json');
  const summary = existsSync(summaryPath) ? JSON.parse(readFileSync(summaryPath, 'utf8')) : null;
  return { code, stdout, stderr, out, summary };
}

const checksOf = (summary) => [...new Set(summary.items.flatMap((r) => r.defects.map((d) => d.check)))].sort();
const repoRoot = join(here, '..', '..');

test('default targets are the 11 live domains', () => {
  const t = defaultTargets(repoRoot);
  assert.equal(t.length, 11);
  assert.ok(t.some((x) => x.url === 'https://duganlabs.com/'));
  assert.ok(t.some((x) => x.url === 'https://basenative.com/'));
});

test('CLI parsing: filters, --url, report-only, and rejects unknown flags', () => {
  const all = defaultTargets(repoRoot);
  assert.deepEqual(selectTargets(parseArgs(['--domains', 'duganlabs.com,basenative']), all).map((t) => t.label), ['duganlabs.com', 'basenative.com']);
  assert.deepEqual(selectTargets(parseArgs(['--url', 'http://127.0.0.1:1/x']), all).map((t) => t.url), ['http://127.0.0.1:1/x']);
  assert.equal(selectTargets(parseArgs([]), all).length, 11);
  assert.equal(parseArgs(['--report-only']).reportOnly, true);
  assert.equal(parseArgs([]).reportOnly, false);
  assert.throws(() => parseArgs(['--bogus']), /unknown argument/);
  assert.throws(() => selectTargets(parseArgs(['--domains', 'nope.example']), all), /unknown domain/);
});

test('mono favicon detection accepts the mono mark and rejects a colored one', () => {
  assert.equal(isMonoFaviconSvg(MONO_SVG), true);
  assert.equal(isMonoFaviconSvg(COLOR_SVG), false);
  assert.equal(isMonoFaviconSvg(''), false);
});

test('evaluateFacts: clean facts give no defects; a 1px overflow is tolerated, 2px is not', () => {
  const clean = {
    scrollWidth: 375, innerWidth: 375, widest: null, lang: 'en',
    themeColors: [{ media: '(prefers-color-scheme: light)', content: '#fff' }, { media: '(prefers-color-scheme: dark)', content: '#000' }],
    icons: [{ href: '/favicon.svg', type: 'image/svg+xml', status: 200, bytes: MONO_SVG.length, body: MONO_SVG }],
    controls: [{ selector: 'button', name: 'Join' }],
  };
  assert.deepEqual(evaluateFacts(clean), []);
  assert.deepEqual(evaluateFacts({ ...clean, scrollWidth: 376 }), []);
  assert.deepEqual(evaluateFacts({ ...clean, scrollWidth: 377 }).map((d) => d.check), ['horizontal-overflow']);
});

test('clean page passes at 375/768/1280 in light and dark, writes 6 PNGs and both reports', async () => {
  const r = await qa(['--url', base + '/clean']);
  assert.equal(r.code, 0, r.stdout + r.stderr);
  assert.equal(r.summary.renders, 6);
  assert.equal(r.summary.failed, 0);
  assert.equal(r.summary.result, 'PASS');
  assert.deepEqual([...new Set(r.summary.items.map((i) => i.width))].sort((a, b) => a - b), [375, 768, 1280]);
  assert.deepEqual([...new Set(r.summary.items.map((i) => i.scheme))].sort(), ['dark', 'light']);
  for (const w of [375, 768, 1280]) for (const s of ['light', 'dark']) {
    const png = join(r.out, new URL(base).host.replace(':', '-') + '-' + w + '-' + s + '.png');
    assert.ok(existsSync(png), 'missing ' + png);
    assert.ok(readFileSync(png).length > 100);
  }
  assert.match(readFileSync(join(r.out, 'summary.md'), 'utf8'), /Visual QA \(strict\): PASS/);
});

const defectCases = [
  ['horizontal overflow', '/overflow', 'horizontal-overflow'],
  ['missing lang', '/nolang', 'missing-lang'],
  ['blank lang', '/blanklang', 'missing-lang'],
  ['theme-color light only', '/theme-light-only', 'missing-theme-color'],
  ['theme-color dark only', '/theme-dark-only', 'missing-theme-color'],
  ['theme-color dark empty', '/theme-empty-dark', 'missing-theme-color'],
  ['no favicon links', '/nofavicon', 'absent-mono-favicon'],
  ['favicon 404', '/favicon-404', 'absent-mono-favicon'],
  ['favicon empty body', '/favicon-empty', 'absent-mono-favicon'],
  ['colored (non-mono) favicon', '/favicon-color', 'absent-mono-favicon'],
  ['unlabelled button', '/unlabelled-button', 'unlabelled-control'],
  ['unlabelled input', '/unlabelled-input', 'unlabelled-control'],
  ['placeholder is not a label', '/placeholder-only', 'unlabelled-control'],
  ['unlabelled role=button', '/unlabelled-role-button', 'unlabelled-control'],
];

for (const [name, path, check] of defectCases) {
  test('strict mode fails on ' + name + ' (' + check + ')', async () => {
    const r = await qa(['--url', base + path, '--widths', '375', '--schemes', 'light']);
    assert.equal(r.code, 1, 'expected exit 1\n' + r.stdout + r.stderr);
    assert.equal(r.summary.failed, 1);
    assert.deepEqual(checksOf(r.summary), [check], JSON.stringify(r.summary.items[0].defects));
  });
}

test('--report-only records failures but exits 0 and still writes PNGs and reports', async () => {
  const r = await qa(['--url', base + '/nolang', '--url', base + '/clean', '--report-only', '--widths', '375', '--schemes', 'dark']);
  assert.equal(r.code, 0, r.stdout + r.stderr);
  assert.equal(r.summary.mode, 'report-only');
  assert.equal(r.summary.renders, 2);
  assert.equal(r.summary.failed, 1);
  assert.equal(r.summary.result, 'FAIL');
  assert.match(r.stdout, /missing-lang/);
  assert.ok(existsSync(join(r.out, 'summary.md')));
  assert.equal(r.summary.items.filter((i) => i.screenshot && existsSync(join(r.out, i.screenshot))).length, 2);
});

test('strict mode exits non-zero when the same page fails', async () => {
  const r = await qa(['--url', base + '/nolang', '--widths', '375', '--schemes', 'dark']);
  assert.equal(r.code, 1);
  assert.equal(r.summary.mode, 'strict');
});

test('an unreachable page is a failure in strict mode, not a crash', async () => {
  const r = await qa(['--url', 'http://127.0.0.1:9/', '--widths', '375', '--schemes', 'light']);
  assert.equal(r.code, 1);
  assert.deepEqual(checksOf(r.summary), ['page-load']);
});

test('unknown argument exits 2', async () => {
  const r = await qa(['--bogus']);
  assert.equal(r.code, 2);
});
