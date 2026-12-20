import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { BASELINE_REL_PATH, checkAgainstBaseline, isExcluded, scanRepo, scanText } from './brand-ui-guard.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(HERE, '..', '..');
const GUARD_SCRIPT = join(HERE, 'brand-ui-guard.mjs');

test('brand-ui-guard passes on current repo against committed baseline', () => {
  const out = execFileSync(process.execPath, [GUARD_SCRIPT], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
  });
  assert.match(out, /^brand-ui-guard: ok \(\d+ files scanned, \d+ baseline files; hex=\d+ bnPrefix=\d+ inlineStyle=\d+ rootBrandOverride=\d+\)/);
});

test('scanText counts raw hex, rgb/rgba/hsl/oklch colour literals and ignores CSS comments', () => {
  const css = `
    /* #ffffff rgb(1, 2, 3) oklch(0.5 0.1 200) */
    .a {
      color: #ff0000;
      background: #abc;
      border-color: rgb(0, 0, 0);
      outline-color: rgba(0, 0, 0, 0.5);
      box-shadow: 0 0 0 hsl(120, 100%, 50%);
      fill: oklch(0.6 0.2 150);
    }
  `;
  const counts = scanText('apps/demo/src/app.css', css);
  assert.equal(counts.hex, 6);
  assert.equal(counts.bnPrefix, 0);
  assert.equal(counts.inlineStyle, 0);
  assert.equal(counts.rootBrandOverride, 0);
});

test('scanText counts retired --bn-* declarations and var(--bn-*) references', () => {
  const css = `
    .card {
      --bn-color-tint: red;
      --bn-space-2: 8px;
      color: var(--bn-color-tint);
    }
  `;
  const counts = scanText('apps/demo/src/app.css', css);
  assert.equal(counts.bnPrefix, 3);
});

test('scanText ignores JS/TS comments while preserving strings and regex literals', () => {
  const js = `
    // PR #244 and Step 1 (#152) mention #10b981
    /* block comment with rgb(1, 2, 3) and style="color:red" */
    const url = "https://example.com/#abc123";
    const re = /#[0-9a-f]{3}|\\/\\/#def/i;
    export const ok = () => url + re.source;
  `;
  const counts = scanText('apps/demo/src/mod.ts', js);
  // Both "#abc123" inside the string and "#def" inside the regex literal are preserved,
  // while comments (#244, #152, #10b981, rgb(...), style="...") are stripped.
  assert.equal(counts.hex, 2);
  assert.equal(counts.inlineStyle, 0);
});

test('scanText flags imperative style.cssText and setAttribute("style", ...) assignments', () => {
  const js = `
    el.style.cssText = 'color: var(--color-tint)';
    bar.setAttribute('style', 'width: 50%');
  `;
  const counts = scanText('apps/demo/src/ui.js', js);
  assert.equal(counts.inlineStyle, 2);
});

test('scanText counts inline style attributes and <style> tags in html/js', () => {
  const html = `
    <!-- <style>.ignored{}</style> style="color:red" -->
    <style>
      /* #123456 */
      .x { color: #111; }
    </style>
    <div style="padding: 8px" data-ok="true"></div>
  `;
  const htmlCounts = scanText('apps/demo/public/index.html', html);
  assert.equal(htmlCounts.inlineStyle, 2);
  assert.equal(htmlCounts.hex, 1);

  const js = 'export const render = () => `<style>.a{}</style><p style=\'margin:0\'>hi</p><span style=`gap:4px`></span>`;';
  const jsCounts = scanText('apps/demo/src/view.js', js);
  assert.equal(jsCounts.inlineStyle, 3);
});

test('scanText counts :root and [data-theme] brand/tint/accent overrides', () => {
  const css = `
    :root {
      --color-tint: var(--x);
      --color-bg: var(--y);
    }
    [data-theme="light"] {
      --brand: #111;
      --accent-hover: #222;
    }
  `;
  const counts = scanText('apps/demo/src/theme.css', css);
  assert.equal(counts.rootBrandOverride, 3);
  assert.equal(counts.hex, 2);
});

test('baseline comparison fails on new violations or increases and passes at or below baseline', () => {
  const temp = mkdtempSync(join(tmpdir(), 'brand-ui-guard-'));
  try {
    mkdirSync(join(temp, 'apps/example/src'), { recursive: true });
    mkdirSync(join(temp, 'tools/ci'), { recursive: true });

    const cssPath = join(temp, 'apps/example/src/style.css');
    writeFileSync(cssPath, '.a { color: #111; }\n', 'utf8');

    const baselinePath = join(temp, BASELINE_REL_PATH);
    writeFileSync(
      baselinePath,
      `${JSON.stringify({ 'apps/example/src/style.css': { hex: 2, bnPrefix: 0, inlineStyle: 0, rootBrandOverride: 0 } }, null, 2)}\n`,
      'utf8',
    );

    // Below baseline -> passes
    const okRun = spawnSync(process.execPath, [GUARD_SCRIPT, '--root', temp], { encoding: 'utf8' });
    assert.equal(okRun.status, 0, okRun.stderr);

    // At baseline -> passes
    writeFileSync(cssPath, '.a { color: #111; background: #222; }\n', 'utf8');
    const eqRun = spawnSync(process.execPath, [GUARD_SCRIPT, '--root', temp], { encoding: 'utf8' });
    assert.equal(eqRun.status, 0, eqRun.stderr);

    // Exceeds baseline -> fails
    writeFileSync(cssPath, '.a { color: #111; background: #222; border-color: #333; }\n', 'utf8');
    const incRun = spawnSync(process.execPath, [GUARD_SCRIPT, '--root', temp], { encoding: 'utf8' });
    assert.equal(incRun.status, 1);
    assert.match(incRun.stderr, /FAIL \[brand-ui-guard\] apps\/example\/src\/style\.css: hex count 3 exceeds baseline 2 \(\+1\)/);

    // New file with violation -> fails
    writeFileSync(cssPath, '.a { color: #111; }\n', 'utf8');
    writeFileSync(join(temp, 'apps/example/src/new.html'), '<div style="color:red"></div>\n', 'utf8');
    const newRun = spawnSync(process.execPath, [GUARD_SCRIPT, '--root', temp], { encoding: 'utf8' });
    assert.equal(newRun.status, 1);
    assert.match(newRun.stderr, /FAIL \[brand-ui-guard\] apps\/example\/src\/new\.html: inlineStyle count 1 exceeds baseline 0 \(\+1\)/);

    // Pure helper consistency check
    const { results } = scanRepo(temp);
    assert.ok(checkAgainstBaseline(results, {}).length >= 2);
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
});

test('isExcluded excludes *.spec.* files', () => {
  assert.equal(isExcluded('apps/greenput-platform/workspace/apps/api/src/routes/branding.spec.ts'), true);
});
