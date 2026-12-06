#!/usr/bin/env node
// pnpm brand:build [app...]  Regenerates apps/<d>/brand/* (logos, favicon, OG, apple-touch) from content.json.
import { readFileSync, writeFileSync, mkdirSync, readdirSync, existsSync } from 'node:fs';
import { appDir, siteNames } from '../deploy/app-dir.mjs';
import { buildSite, generatedModule } from './lib.mjs';

const only = process.argv.slice(2);
const apps = siteNames().filter((a) => (!only.length || only.includes(a)));
for (const app of apps) {
  const raw = JSON.parse(readFileSync(`${appDir(app)}/content.json`, 'utf8'));
  if (!raw.brand) continue;
  const { files, hashes } = buildSite(raw);
  const dir = `${appDir(app)}/brand`;
  mkdirSync(dir, { recursive: true });
  for (const [name, data] of Object.entries(files)) writeFileSync(`${dir}/${name}`, data);
  writeFileSync(`${dir}/assets.generated.js`, generatedModule(files, hashes));
  const kb = (n) => (files[n].length / 1024).toFixed(0);
  console.log(`${app}: og-home ${kb('og-home.png')} KB, og-privacy ${kb('og-privacy.png')} KB, touch ${kb('apple-touch-icon.png')} KB`);
}
