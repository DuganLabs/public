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
  CARD_DARK,
  SURFACE_LIGHT,
  SURFACE_DARK,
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

    const committedCss = readFileSync(path.join(ROOT, dir, 'brand', `brand.${app}.css`), 'utf8').replaceAll('\r\n', '\n');
    const committedJson = readFileSync(path.join(ROOT, dir, 'brand', `brand.${app}.json`), 'utf8').replaceAll('\r\n', '\n');
    assert.equal(committedCss, css, `${app}: committed brand.${app}.css matches emitBrandCss`);
    assert.equal(committedJson, json, `${app}: committed brand.${app}.json matches emitBrandTokens`);
    checked++;
  }
  assert.equal(checked, 11, 'all 11 domains carry a brand config');
});

test('basenative.com uses the monochrome Liquid Glass palette and accessible focus and fill accents', () => {
  const dir = appDir('basenative');
  const contentRaw = readFileSync(path.join(ROOT, dir, 'content.json'), 'utf8');
  const css = readFileSync(path.join(ROOT, dir, 'brand', 'brand.basenative.css'), 'utf8');
  const json = readFileSync(path.join(ROOT, dir, 'brand', 'brand.basenative.json'), 'utf8');

  const { brand } = JSON.parse(contentRaw);
  assert.equal(brand.primary, '#1c1c1c');
  assert.equal(brand.secondary, '#fafafa');
  for (const [label, text] of [
    ['brand source', JSON.stringify(brand)],
    ['brand.basenative.css', css],
    ['brand.basenative.json', json],
  ]) {
    assert.doesNotMatch(text, /#(?:e8920a|f5c518)/i, `${label} must use the new palette`);
  }

  const lightBlock = css.match(/:root\s*\{([^}]*)\}/)?.[1];
  // The system-dark branch is now guarded by :not([data-theme="light"]) so an
  // explicit light choice survives a dark OS; the explicit data-theme="dark"
  // branch is a standalone rule. Match each independently.
  const darkBlock =
    css.match(/@media\s*\(prefers-color-scheme:\s*dark\)\s*\{\s*:root:not\(\[data-theme="light"\]\)\s*\{([^}]*)\}\s*\}/)?.[1] ??
    css.match(/@media\s*\(prefers-color-scheme:\s*dark\)\s*\{\s*:root\s*\{([^}]*)\}\s*\}/)?.[1];
  assert.ok(lightBlock && darkBlock, 'light and dark CSS blocks present');

  const light = parseCssVars(lightBlock);
  const dark = parseCssVars(darkBlock);

  for (const [tokens, accent, ink, surfaces] of [
    [light, '#1c1c1c', '#ffffff', [SURFACE_LIGHT, CARD_LIGHT]],
    [dark, '#fafafa', '#0c0c0e', [SURFACE_DARK, CARD_DARK]],
  ]) {
    assert.equal(tokens['--color-tint'], accent);
    assert.equal(tokens['--color-tint-ring'], 'transparent');
    assert.equal(tokens['--color-text-on-tint'], ink);
    assert.equal(tokens['--color-tint-strong'], accent);
    assert.equal(tokens['--color-focus-ring'], accent);
    assert.equal(tokens['--btn-disabled-opacity'], '0.6');
    assert.equal(tokens['--btn-disabled-mute'], '100%');
    assert.ok(contrast(ink, accent) >= 4.5);
    for (const surface of surfaces) {
      assert.ok(contrast(tokens['--color-tint-strong'], surface) >= 4.5);
      assert.ok(contrast(tokens['--color-focus-ring'], surface) >= 3);
    }
  }
});

test('data-theme="light"|"dark" toggles switch every brand palette (E18): system-dark is guarded and explicit dark is standalone', () => {
  const apps = siteNames();
  const brandApps = apps.filter((app) =>
    JSON.parse(readFileSync(path.join(ROOT, appDir(app), 'content.json'), 'utf8')).brand,
  );
  assert.ok(brandApps.length >= 11, `expected at least 11 brand domains, got ${brandApps.length}`);

  for (const app of brandApps) {
    const raw = JSON.parse(readFileSync(path.join(ROOT, appDir(app), 'content.json'), 'utf8'));
    const css = emitBrandCss(raw.brand, app);

    // 1. Light tokens are the unqualified :root default.
    const lightBlock = css.match(/:root\s*\{([^}]*)\}/)?.[1];
    assert.ok(lightBlock, `${app}: :root light block present`);

    // 2. System dark must NOT clobber an explicit light choice.
    assert.match(
      css,
      /@media\s*\(prefers-color-scheme:\s*dark\)\s*\{\s*:root:not\(\[data-theme="light"\]\)\s*\{/,
      `${app}: system dark guarded by :root:not([data-theme="light"])`,
    );
    const sysDarkBlock = css.match(
      /@media\s*\(prefers-color-scheme:\s*dark\)\s*\{\s*:root:not\(\[data-theme="light"\]\)\s*\{([^}]*)\}\s*\}/,
    )?.[1];
    assert.ok(sysDarkBlock, `${app}: system-dark block body present`);

    // 3. A standalone :root[data-theme="dark"] rule forces dark on any OS.
    const explicitDarkBlock = css.match(/:root\[data-theme="dark"\]\s*\{([^}]*)\}/)?.[1];
    assert.ok(explicitDarkBlock, `${app}: standalone :root[data-theme="dark"] block present`);

    // 4. Both dark sources carry identical tokens (single source of truth).
    assert.deepEqual(
      parseCssVars(sysDarkBlock),
      parseCssVars(explicitDarkBlock),
      `${app}: system-dark and explicit-dark token sets match`,
    );

    // 5. Toggling data-theme must actually switch the palette: dark differs from
    //    light for the background-bearing tokens the site keys off.
    const light = parseCssVars(lightBlock);
    const dark = parseCssVars(explicitDarkBlock);
    for (const token of ['--color-background', '--color-background-grouped-2', '--color-text-label']) {
      assert.ok(light[token] !== undefined, `${app}: light ${token} defined`);
      assert.ok(dark[token] !== undefined, `${app}: dark ${token} defined`);
      assert.notEqual(light[token], dark[token], `${app}: ${token} switches between light and dark`);
    }
  }
});

test('basenative.com Worker resolves identical brand theme CSS variables for apex and private.*', async () => {
  const { createSite } = await import('../src/site.js');
  const { createPrivateGate, originUpstream } = await import('../src/auth/gate.js');
  const content = JSON.parse(readFileSync(path.join(ROOT, 'services/tenant-site/tenants/basenative/content.json'), 'utf8'));
  const brandAssets = (await import('../../../services/tenant-site/tenants/basenative/brand/assets.generated.js')).default;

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

  const apex = await apexRes.text();
  const login = await privateRes.text();
  const apexVars = extractThemeVars(apex);
  const privateVars = extractThemeVars(login);

  const diamondOutline = 'M32 13.6 17.5 24 32 34.4 46.5 24Z';
  const diamondLayer = 'L32 45 49.3 32.7';
  assert.ok(apex.includes(diamondOutline) && apex.includes(diamondLayer), 'apex renders the Docs diamond');
  assert.ok(login.includes(diamondOutline) && login.includes(diamondLayer), 'owner login renders the same Docs diamond');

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
