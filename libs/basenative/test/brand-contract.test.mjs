// node --test libs/basenative/test/brand-contract.test.mjs
// basenative/T419204 (F13, E16, ADR 0011): Single domain brand config driving www and all subdomains.
// Verifies canonical unprefixed BaseNative CSS/JSON brand emitters (zero --bn-* tokens),
// byte-exact match against committed brand.<app>.css/.json files across all domains,
// basenative.com contrast/unification requirements, and apex vs private.* theme parity.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import {
  CARD_LIGHT,
  SURFACE_LIGHT,
  contrast,
  emitBrandCss,
  emitBrandTokens,
  validateBrand,
} from '../src/brand.js';
import { emitBrandCss as idxEmitCss, emitBrandTokens as idxEmitTokens } from '../src/index.js';
import { appDir, siteNames } from '../../../tools/deploy/app-dir.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');

const parseCssVars = (block) =>
  Object.fromEntries(
    [...block.matchAll(/(--[a-z0-9-]+)\s*:\s*([^;}]+)/g)].map((m) => [m[1], m[2].trim()]),
  );

function extractThemeVars(html) {
  const light = html.match(/:root\{(--accent:[^}]*)\}/)?.[1];
  const dark = html.match(/prefers-color-scheme:dark\)\{:root\{(--accent:[^}]*)\}/)?.[1];
  assert.ok(light && dark, 'expected :root light and dark theme variable blocks in rendered HTML');
  return { light: parseCssVars(light), dark: parseCssVars(dark) };
}

test('index.js re-exports emitBrandCss and emitBrandTokens', () => {
  assert.equal(idxEmitCss, emitBrandCss);
  assert.equal(idxEmitTokens, emitBrandTokens);
});

test('all domains: valid brand, zero --bn-* tokens, committed brand.<app>.css and .json match emitters', () => {
  const apps = siteNames();
  assert.ok(apps.length >= 11, `expected at least 11 domains, got ${apps.length}`);
  let checked = 0;
  for (const app of apps) {
    const dir = appDir(app);
    const raw = JSON.parse(readFileSync(path.join(ROOT, dir, 'content.json'), 'utf8'));
    if (!raw.brand) continue;

    assert.deepEqual(validateBrand(raw.brand, app), [], `${app}: validateBrand`);

    const css = emitBrandCss(raw.brand, app);
    const tokens = emitBrandTokens(raw.brand, app);
    const json = JSON.stringify(tokens, null, 2) + '\n';

    assert.doesNotMatch(css, /--bn-/, `${app}: brand CSS must not contain retired --bn-* tokens`);
    assert.doesNotMatch(json, /--bn-/, `${app}: brand JSON must not contain retired --bn-* tokens`);
    assert.ok(!css.includes('\r\n'), `${app}: brand CSS must use LF line endings`);
    assert.ok(!json.includes('\r\n'), `${app}: brand JSON must use LF line endings`);

    const committedCss = readFileSync(path.join(ROOT, dir, 'brand', `brand.${app}.css`), 'utf8');
    const committedJson = readFileSync(path.join(ROOT, dir, 'brand', `brand.${app}.json`), 'utf8');
    assert.equal(committedCss, css, `${app}: committed brand.${app}.css matches emitBrandCss`);
    assert.equal(committedJson, json, `${app}: committed brand.${app}.json matches emitBrandTokens`);
    checked++;
  }
  assert.equal(checked, 11, 'all 11 domains carry a brand config');
});

test('basenative.com: canonical yellow #f5c518 theme, rings, contrast, and zero legacy #e8920a', () => {
  const dir = appDir('basenative');
  const contentRaw = readFileSync(path.join(ROOT, dir, 'content.json'), 'utf8');
  const css = readFileSync(path.join(ROOT, dir, 'brand', 'brand.basenative.css'), 'utf8');
  const json = readFileSync(path.join(ROOT, dir, 'brand', 'brand.basenative.json'), 'utf8');

  for (const [label, text] of [
    ['content.json', contentRaw],
    ['brand.basenative.css', css],
    ['brand.basenative.json', json],
  ]) {
    assert.doesNotMatch(text, /#e8920a/i, `${label} must not reference legacy amber #e8920a`);
  }

  const lightBlock = css.match(/:root\s*\{([^}]*)\}/)?.[1];
  const darkBlock = css.match(/@media\s*\(prefers-color-scheme:\s*dark\)\s*\{\s*:root\s*\{([^}]*)\}\s*\}/)?.[1];
  assert.ok(lightBlock && darkBlock, 'light and dark CSS blocks present');

  const light = parseCssVars(lightBlock);
  const dark = parseCssVars(darkBlock);

  assert.equal(light['--color-tint'], '#f5c518');
  assert.equal(light['--color-tint-ring'], '#b28d00');
  assert.equal(light['--color-text-on-tint'], '#0c0c0e');
  assert.equal(light['--color-tint-strong'], '#836700');
  assert.equal(light['--color-focus-ring'], '#836700');
  assert.equal(light['--btn-disabled-opacity'], '1');
  assert.equal(light['--btn-disabled-mute'], '60%');

  assert.ok(contrast(light['--color-tint-ring'], SURFACE_LIGHT) >= 3.0, 'light ring >= 3.0:1 on page');
  assert.ok(contrast(light['--color-tint-ring'], CARD_LIGHT) >= 3.0, 'light ring >= 3.0:1 on card');
  assert.ok(contrast(light['--color-text-on-tint'], light['--color-tint']) >= 11.9, 'ink on #f5c518 >= 11.9:1');
  assert.ok(contrast(light['--color-tint-strong'], SURFACE_LIGHT) >= 4.5, 'tint-strong >= 4.5:1 on page');
  assert.ok(contrast(light['--color-tint-strong'], CARD_LIGHT) >= 4.5, 'tint-strong >= 4.5:1 on card');

  assert.equal(dark['--color-tint'], '#f5c518');
  assert.equal(dark['--color-tint-ring'], 'transparent');
});

test('basenative.com Worker resolves identical brand theme CSS variables for apex and private.*', async () => {
  const { createSite } = await import('../src/site.js');
  const { createPrivateGate, originUpstream } = await import('../src/auth/gate.js');
  const content = JSON.parse(readFileSync(path.join(ROOT, 'apps/basenative/www/content.json'), 'utf8'));
  const brandAssets = (await import('../../../apps/basenative/www/brand/assets.generated.js')).default;

  const site = createSite(content, brandAssets);
  const worker = createPrivateGate(site, {
    domain: content.domain,
    upstream: originUpstream('https://basenative-docs.pages.dev'),
    sitePaths: ['/login'],
  });

  const env = { PASSKEY_RP_ID: 'private.basenative.com', ['OWNER_SESSION_' + 'SECRET']: 'dummy-test-value-not-real' };
  const apexRes = await worker.fetch(new Request('https://basenative.com/'), env);
  const privateRes = await worker.fetch(new Request('https://private.basenative.com/login'), env);

  assert.equal(apexRes.status, 200, 'apex responds 200');
  assert.equal(privateRes.status, 200, 'private /login responds 200');

  const apexVars = extractThemeVars(await apexRes.text());
  const privateVars = extractThemeVars(await privateRes.text());

  assert.deepEqual(privateVars.light, apexVars.light, 'light theme CSS vars identical across apex and private.*');
  assert.deepEqual(privateVars.dark, apexVars.dark, 'dark theme CSS vars identical across apex and private.*');
});

test('node tools/brand/build.mjs --check exits 0', () => {
  const out = execFileSync(process.execPath, ['tools/brand/build.mjs', '--check'], {
    cwd: ROOT,
    encoding: 'utf8',
  });
  assert.match(out, /brand:build --check ok \(11 domains\)/);
});
