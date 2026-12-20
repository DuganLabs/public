#!/usr/bin/env node
// pnpm brand:build [app...]  Regenerates apps/<d>/brand/* (logos, favicon, OG, apple-touch, brand.<app>.css/.json) from content.json.
// node tools/brand/build.mjs --check [app...]  Pure-Node check verifying brand.<app>.css and brand.<app>.json match content.json.
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { appDir, siteNames } from '../deploy/app-dir.mjs';
import { emitBrandCss, emitBrandTokens, validateBrand } from '../../libs/basenative/src/brand.js';

const PRIVATE_CSS_MIRRORS = Object.freeze({
  duganlabs: ['apps/duganlabs/private/pages/brand/brand.duganlabs.css'],
  t4bs: ['apps/t4bs/private/public/brand/brand.t4bs.css'],
  warrendugan: ['apps/warrendugan/private/pages/brand/brand.warrendugan.css'],
});

const args = process.argv.slice(2);
const check = args.includes('--check');
const only = args.filter((a) => a !== '--check');
const apps = siteNames().filter((a) => (!only.length || only.includes(a)));

if (check) {
  let checked = 0;
  const errors = [];
  for (const app of apps) {
    const raw = JSON.parse(readFileSync(`${appDir(app)}/content.json`, 'utf8'));
    if (!raw.brand) continue;
    const brandErrors = validateBrand(raw.brand, app);
    if (brandErrors.length) {
      errors.push(`${app}: invalid brand: ${brandErrors.join('; ')}`);
      continue;
    }
    const dir = `${appDir(app)}/brand`;
    const cssPath = `${dir}/brand.${app}.css`;
    const jsonPath = `${dir}/brand.${app}.json`;
    const expectedCss = emitBrandCss(raw.brand, app);
    const expectedJson = JSON.stringify(emitBrandTokens(raw.brand, app), null, 2) + '\n';
    if (!existsSync(cssPath)) {
      errors.push(`${app}: missing ${cssPath}`);
    } else if (readFileSync(cssPath, 'utf8') !== expectedCss) {
      errors.push(`${app}: ${cssPath} is out of date`);
    }
    if (!existsSync(jsonPath)) {
      errors.push(`${app}: missing ${jsonPath}`);
    } else if (readFileSync(jsonPath, 'utf8') !== expectedJson) {
      errors.push(`${app}: ${jsonPath} is out of date`);
    }
    for (const mirrorPath of PRIVATE_CSS_MIRRORS[app] ?? []) {
      if (!existsSync(mirrorPath)) {
        errors.push(`${app}: missing private mirror ${mirrorPath}`);
      } else if (readFileSync(mirrorPath, 'utf8') !== expectedCss) {
        errors.push(`${app}: ${mirrorPath} is out of date`);
      }
    }
    checked++;
  }
  if (errors.length) {
    for (const e of errors) console.error(e);
    process.exit(1);
  }
  console.log(`brand:build --check ok (${checked} domains)`);
  process.exit(0);
}

const { buildSite, generatedModule } = await import('./lib.mjs');
for (const app of apps) {
  const raw = JSON.parse(readFileSync(`${appDir(app)}/content.json`, 'utf8'));
  if (!raw.brand) continue;
  const { files, hashes } = buildSite(raw);
  const dir = `${appDir(app)}/brand`;
  mkdirSync(dir, { recursive: true });
  for (const [name, data] of Object.entries(files)) writeFileSync(`${dir}/${name}`, data);
  writeFileSync(`${dir}/assets.generated.js`, generatedModule(files, hashes));
  const expectedCss = emitBrandCss(raw.brand, app);
  writeFileSync(`${dir}/brand.${app}.css`, expectedCss);
  for (const mirrorPath of PRIVATE_CSS_MIRRORS[app] ?? []) {
    writeFileSync(mirrorPath, expectedCss);
  }
  writeFileSync(`${dir}/brand.${app}.json`, JSON.stringify(emitBrandTokens(raw.brand, app), null, 2) + '\n');
  const kb = (n) => (files[n].length / 1024).toFixed(0);
  console.log(`${app}: og-home ${kb('og-home.png')} KB, og-privacy ${kb('og-privacy.png')} KB, touch ${kb('apple-touch-icon.png')} KB, css+json`);
}
