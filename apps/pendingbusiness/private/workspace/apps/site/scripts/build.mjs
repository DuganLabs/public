import { build } from 'esbuild';
import { mkdir, copyFile, readdir, readFile, writeFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { bnAppearanceSource } from '../../../../../../../libs/basenative/src/appearance.js';
import {
  STANDALONE_APPEARANCE_CSS,
  STANDALONE_CONTROL_CSS,
} from '../../../../../../../libs/basenative/src/standalone-appearance.js';
import { renderPartials } from './partials.mjs';

const here = fileURLToPath(new URL('.', import.meta.url));
const root = resolve(here, '../../..');
const srcDir = resolve(here, '../src');
const outDir = resolve(root, 'dist/site');
const brandDir = resolve(
  here,
  '../../../../../../../services/tenant-site/tenants/pendingbusiness/brand',
);
const brandCssSrc = resolve(brandDir, 'brand.pendingbusiness.css');
const brandJsonSrc = resolve(brandDir, 'brand.pendingbusiness.json');
const brand = JSON.parse(await readFile(brandJsonSrc, 'utf8'));

await mkdir(outDir, { recursive: true });
await copyFile(brandCssSrc, resolve(outDir, 'brand.pendingbusiness.css'));
// The shared pre-paint controller stays same-origin under the site's existing policy.
await writeFile(resolve(outDir, 'bn-appearance.js'), bnAppearanceSource(), 'utf8');
await writeFile(
  resolve(outDir, 'bn-appearance.css'),
  STANDALONE_APPEARANCE_CSS + STANDALONE_CONTROL_CSS,
  'utf8',
);

await build({
  entryPoints: [
    resolve(srcDir, 'main.ts'),
    resolve(srcDir, 'settings.ts'),
    resolve(srcDir, 'account.ts'),
    resolve(srcDir, 'welcome.ts'),
  ],
  outdir: outDir,
  bundle: true,
  format: 'esm',
  target: 'es2022',
  platform: 'browser',
  minify: true,
  sourcemap: true,
  logLevel: 'info',
});

// Separate CSS build: styles.css now `@import`s '@basenative/components/css'
// (see the comment at the top of that file), so it needs esbuild's bundler
// to resolve/inline the node_modules import — a plain copyFile can't. Kept
// as its own `build()` call (rather than added to the entryPoints above) so
// a CSS-specific failure is unambiguous and unrelated to the JS bundle.
await build({
  entryPoints: [resolve(srcDir, 'styles.css')],
  outdir: outDir,
  bundle: true,
  minify: true,
  sourcemap: true,
  logLevel: 'info',
});

async function copyTree(from, to) {
  await mkdir(to, { recursive: true });
  const entries = await readdir(from, { withFileTypes: true });
  for (const entry of entries) {
    const src = join(from, entry.name);
    const dst = join(to, entry.name);
    if (entry.isDirectory()) await copyTree(src, dst);
    else await copyFile(src, dst);
  }
}

// Pages are rendered, not copied: each `<!--bn:name-->` marker is replaced
// with the matching fragment from scripts/partials.mjs, which builds it with
// @basenative/components' renderInput / renderSelect / renderButton. A page
// with no marker comes through byte-identical, so this stays a substitution
// step rather than a template engine.
const themeColorMeta = [
  `<meta name="theme-color" content="${brand.themeColors.light}" media="(prefers-color-scheme: light)" />`,
  `    <meta name="theme-color" content="${brand.themeColors.dark}" media="(prefers-color-scheme: dark)" />`,
].join('\n');
const maskIconLink = `<link rel="mask-icon" href="/favicon.svg" color="${brand.light.textLabel}" />`;

for (const page of ['index.html', 'app.html', 'settings.html', 'account.html', 'welcome.html']) {
  const html = (await readFile(resolve(srcDir, page), 'utf8'))
    .replace('<!--brand:theme-color-->', themeColorMeta)
    .replace('<!--brand:mask-icon-->', maskIconLink);
  await writeFile(resolve(outDir, page), renderPartials(html, page), 'utf8');
}
// styles.css is emitted by the esbuild CSS build above, not copied — it now
// has an `@import` that only esbuild's bundler can resolve.

// Brand marks are not generated here any more. The mono favicon (black in
// light, white in dark, transparent), its two 32px PNG fallbacks, favicon.ico,
// the 180x180 apple-touch icon and the 1200x630 OG card are copies of
// apps/pendingbusiness/www/brand/ (tools/brand/build.mjs is the source), committed
// under src/public and copied below. tools/pm/verify-t6-pb-brand-shell.mjs fails
// if a copy drifts from the brand sheet, so there is one mark, not two.

// Manifest. PNG/SVG icons that actually ship; a manifest cannot carry a
// light/dark theme_color pair, so it reads the dark member and ground splash
// from apps/pendingbusiness/www/brand/brand.pendingbusiness.json.
const manifest = {
  name: 'PendingBusiness',
  short_name: 'PendingBiz',
  description: 'Treasury operating system for one — float, debt, tax.',
  start_url: '/',
  scope: '/',
  display: 'standalone',
  theme_color: brand.themeColors.dark,
  background_color: brand.dark.background,
  icons: [
    { src: '/favicon.svg', type: 'image/svg+xml', sizes: 'any', purpose: 'any' },
    { src: '/apple-touch-icon.png', type: 'image/png', sizes: '180x180', purpose: 'any' },
  ],
};
await writeFile(resolve(outDir, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n', 'utf8');

try {
  await copyTree(resolve(srcDir, 'public'), outDir);
} catch (e) {
  if (e.code !== 'ENOENT') throw e;
}

console.log(`built -> ${outDir}`);
