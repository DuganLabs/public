/**
 * Pre-renders all Express routes to static HTML for Cloudflare Pages deployment.
 * Run after `nx bundle basenative-example-express` so basenative.js exists.
 */
import { existsSync, mkdirSync, writeFileSync, cpSync, readFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  OG_CARDS,
  getAssetVersion,
  SITE_URL,
  pickerDemoAssets,
  renderComponentPage,
  renderNotFoundPage,
  renderPlaygroundPreview,
  renderRoute,
  siteRoutes,
  siteSecurityHeaders,
} from '../examples/express/page.js';
import {
  minifyStylesheet,
  siteBundleCss,
  trinityComponentInfo,
  trinitySiteCss,
} from '../examples/express/trinity.js';
import { REPO_URL, staticTasks } from '../examples/express/site-data.js';
import { checkComparePage } from './check-compare-page.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = join(__dirname, '..');
const express = join(root, 'examples', 'express');
const dist = join(root, 'dist');

// The dev-only client is injected by `hmrMiddleware()` at request time, which
// this build never runs — so the static output carries no dev script to strip.
// Guarded anyway: a dev tag reaching Pages would 404 on every page load.
function assertNoDevScripts(html, route) {
  if (html.includes('data-bn-hmr')) {
    throw new Error(`dev-only HMR client leaked into the static build for ${route || '/'}`);
  }
  return html;
}

// Markup handed to the template through {{ }} is HTML-escaped by default, which
// is correct for text and silently wrong for markup: the value renders as a wall
// of visible tags where a component should be. That is how every
// /components/:slug page shipped its "Live render" pane and its breadcrumb as
// source text. The fix is raw() at the context boundary; this is the guard that
// the next one gets caught before it reaches Pages, since nothing about an
// escaped page is broken enough to fail a build or a test on its own.
const ESCAPED_MARKUP = /&lt;(?:\/?)[a-z][a-z0-9-]*(?=[\s&])[^<]*?data-bn/i;

// A <pre> block is the one place escaped markup is right: the Source panes on
// /components/* show the data-bn markup a client script builds, as text.
const CODE_BLOCK = /<pre\b[\s\S]*?<\/pre>/gi;

function assertNoEscapedMarkup(html, route) {
  const hit = ESCAPED_MARKUP.exec(html.replace(CODE_BLOCK, ''));
  if (hit) {
    throw new Error(
      `escaped component markup reached the page for ${route || '/'} — ` +
        `a {{ }} value holds markup and needs raw() at the context boundary:\n  ` +
        `${hit[0].slice(0, 120)}`,
    );
  }
  return html;
}

// Every page path this build writes, in order — the sitemap is derived from
// it rather than from a second list that could disagree with what shipped.
const published = [];

function writePage(path, html) {
  const route = path.replace(/^\/+/, '');
  const dir = route ? join(dist, route) : dist;
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    join(dir, 'index.html'),
    assertNoEscapedMarkup(assertNoDevScripts(html, route), route),
  );
  published.push(`/${route ? `${route}/` : ''}`);
  console.log(`  /${route ? `${route}/` : ''}`);
}

// -- Build --
console.log('Building static site...');

// /compare states measured facts about this repository. Refuse to publish a
// build where those numbers and the source disagree.
const comparePageProblems = checkComparePage();
if (comparePageProblems.length) {
  console.error('/compare disagrees with the source — refusing to build:\n');
  for (const problem of comparePageProblems) console.error(`  • ${problem}`);
  console.error('\nRun `node scripts/compare-stats.js` to see what the source actually says.');
  process.exit(1);
}

// The /components/* pages show each component's real three files, read
// from the package at render time — there are no hand-authored snippet
// strings left to validate here; the components package's own suite
// covers the files themselves.

mkdirSync(dist, { recursive: true });

// Top-level routes: the same table server.js serves, with the fixed task snapshot.
// Internal routes (the signal-verification harness) stay on the dev server.
for (const route of siteRoutes) {
  if (route.internal) continue;
  writePage(route.path, renderRoute(route, { tasks: staticTasks, hasApi: false }));
}

// One page per catalog entry — the catalog links to every registered
// component, so anything missing here is a soft 404 on Cloudflare Pages.
for (const component of trinityComponentInfo()) {
  writePage(`components/${component.name}`, renderComponentPage(component.name));
}

// Cloudflare Pages serves dist/404.html with a 404 status for any unknown path
// (and stops falling back to index.html once the file exists).
writeFileSync(
  join(dist, '404.html'),
  assertNoEscapedMarkup(assertNoDevScripts(renderNotFoundPage(), '404.html'), '404.html'),
);
console.log('  404.html');

// Copy & minify static assets
writeFileSync(join(dist, 'site.css'), siteBundleCss());
for (const [file, bytes] of Object.entries(pickerDemoAssets)) writeFileSync(join(dist, file), bytes);
writeFileSync(
  join(dist, 'styles.css'),
  minifyStylesheet(readFileSync(join(express, 'public', 'styles.css'), 'utf8')),
);
cpSync(join(express, 'public', 'boot.js'), join(dist, 'boot.js'));
for (const module of ['reference-nav.js', 'docs-demo.js']) {
  cpSync(join(express, 'public', module), join(dist, module));
}
cpSync(join(express, 'public', 'scrollspy.js'), join(dist, 'scrollspy.js'));
cpSync(join(express, 'public', 'page-filter.js'), join(dist, 'page-filter.js'));
cpSync(join(express, 'public', 'more-menu.js'), join(dist, 'more-menu.js'));
cpSync(join(express, 'public', 'specimens.js'), join(dist, 'specimens.js'));
cpSync(join(express, 'public', 'hero-demo.js'), join(dist, 'hero-demo.js'));
cpSync(join(express, 'public', 'copy-code.js'), join(dist, 'copy-code.js'));
for (const module of ['components-tasks.js', 'task-state.js']) {
  cpSync(join(express, 'public', module), join(dist, module));
}
cpSync(join(express, 'public', 'basenative.js'), join(dist, 'basenative.js'));
cpSync(join(express, 'public', 'builder.js'), join(dist, 'builder.js'));
cpSync(join(express, 'public', 'compare.js'), join(dist, 'compare.js'));
writeFileSync(
  join(dist, 'playground.css'),
  minifyStylesheet(readFileSync(join(express, 'public', 'playground.css'), 'utf8')),
);
cpSync(join(express, 'public', 'playground.js'), join(dist, 'playground.js'));
cpSync(join(express, 'public', 'playground-preview.js'), join(dist, 'playground-preview.js'));
// playground.js statically imports the shared highlight engine by
// absolute path ('/highlight-engine.js'); without this copy the module
// 404s in the export and the whole playground script never runs.
cpSync(join(express, 'public', 'highlight-engine.js'), join(dist, 'highlight-engine.js'));
// The playground's preview document (the dev server's /playground/preview
// route): a static page of its own in the export, loading the same
// /basenative.js bundle and preview script by absolute path, versioned
// like every page so a cached runtime never outlives a deploy.
mkdirSync(join(dist, 'playground', 'preview'), { recursive: true });
writeFileSync(join(dist, 'playground', 'preview', 'index.html'), renderPlaygroundPreview());
// Brand assets — favicon bundle (bn-favicon, preset `basenative`) + OG card
for (const file of [
  'favicon.svg',
  'logo-basenative.svg',
  'favicon.ico',
  'apple-touch-icon.png',
  'icon-192.png',
  'icon-512.png',
  'maskable.png',
  'og-default.png',
]) {
  cpSync(join(express, 'public', file), join(dist, file));
}
// A refreshed manifest must also invalidate each installed icon's URL.
const manifest = JSON.parse(readFileSync(join(express, 'public', 'manifest.json'), 'utf8'));
for (const icon of manifest.icons) icon.src += '?v=' + getAssetVersion();
writeFileSync(join(dist, 'manifest.json'), JSON.stringify(manifest));
cpSync(join(express, 'public', 'avatar-eve.svg'), join(dist, 'avatar-eve.svg'));
// Social cards, one per route (scripts/og-cards.mjs). A route whose card
// is missing would advertise a 404 image on every share.
for (const card of OG_CARDS) {
  if (!existsSync(join(express, 'public', 'og', `${card.slug}.png`))) {
    throw new Error(`missing social card public/og/${card.slug}.png — run scripts/og-cards.mjs`);
  }
}
cpSync(join(express, 'public', 'og'), join(dist, 'og'), { recursive: true });

// Copy component CSS (served as /bn-css/ in Express, must exist in dist)
const bnCssDir = join(dist, 'bn-css');
mkdirSync(bnCssDir, { recursive: true });
writeFileSync(join(bnCssDir, 'trinity.css'), trinitySiteCss());
const componentSrc = join(root, 'packages', 'components', 'src');
const componentCssFiles = [
  'index.css',
  'layers.css',
  'reset.css',
  'tokens.css',
  'layout.css',
  'states.css',
];
for (const file of componentCssFiles) {
  cpSync(join(componentSrc, file), join(bnCssDir, file));
}

// Copy every component's template beside its sheet: the specimen
// mount (public/specimens.js) fetches /bn-css/<name>/index.html to
// hydrate the catalog specimens, the same path the dev server's
// static /bn-css mount already serves.
for (const component of trinityComponentInfo()) {
  const dir = join(bnCssDir, component.name);
  mkdirSync(dir, { recursive: true });
  cpSync(join(componentSrc, component.name, 'index.html'), join(dir, 'index.html'));
}

// A copied sheet that @imports a file this list did not copy ships a
// 404 to production and silently unstyless everything downstream of
// it (the tokens-legacy rename did exactly that). Fail the build
// instead: every relative @import in a copied sheet must name a file
// the list copied. The copied set is the reference, not the dist
// directory, so a stale file from an earlier build cannot satisfy it.
const copiedCss = new Set(componentCssFiles);
for (const file of componentCssFiles) {
  const css = readFileSync(join(bnCssDir, file), 'utf8');
  for (const match of css.matchAll(/@import\s+['"]\.\/([^'"]+)['"]/g)) {
    if (!copiedCss.has(match[1])) {
      throw new Error(
        `build-pages: ${file} imports ./${match[1]}, which was not copied into dist/bn-css`,
      );
    }
  }
}

// Copy builder CSS (served as /bn-builder-css/ in Express, must exist in dist)
const bnBuilderCssDir = join(dist, 'bn-builder-css');
mkdirSync(bnBuilderCssDir, { recursive: true });
writeFileSync(
  join(bnBuilderCssDir, 'builder.css'),
  minifyStylesheet(readFileSync(join(root, 'packages', 'builder', 'src', 'builder.css'), 'utf8')),
);

// The site faces in public/styles.css use the same /fonts/src/ URLs as Express.
const fontsPackage = join(root, 'packages', 'fonts');
const fontsDist = join(dist, 'fonts');
mkdirSync(join(fontsDist, 'src'), { recursive: true });
for (const file of [
  'alata-latin.woff2',
  'instrument-sans-latin-variable.woff2',
  'red-hat-mono-latin-variable.woff2',
]) {
  cpSync(join(fontsPackage, 'src', file), join(fontsDist, 'src', file));
}
cpSync(join(fontsPackage, 'OFL.txt'), join(fontsDist, 'OFL.txt'));

// Copy icons
cpSync(join(root, 'packages', 'icons', 'src'), join(dist, 'icons'), { recursive: true });

// Write Cloudflare Pages _headers file for security headers. Derived from the
// same siteSecurityHeaders() helper Express sends (examples/express/page.js),
// so the e2e suite and production enforce identical policies.
const formatHeadersBlock = (route, hdrs, detach = []) =>
  `${route}\n${detach.map((k) => `  ! ${k}`).join('\n')}${detach.length ? '\n' : ''}${Object.entries(hdrs)
    .map(([k, v]) => `  ${k}: ${v}`)
    .join('\n')}\n`;
const siteHeaders = siteSecurityHeaders({ preview: false });
const previewHeaders = siteSecurityHeaders({ preview: true });
const headers =
  formatHeadersBlock('/*', siteHeaders) +
  formatHeadersBlock(
    '/playground/preview',
    {
      'X-Frame-Options': previewHeaders['X-Frame-Options'],
      'Content-Security-Policy': previewHeaders['Content-Security-Policy'],
    },
    ['X-Frame-Options', 'Content-Security-Policy'],
  ) +
  formatHeadersBlock(
    '/playground/preview/*',
    {
      'X-Frame-Options': previewHeaders['X-Frame-Options'],
      'Content-Security-Policy': previewHeaders['Content-Security-Policy'],
    },
    ['X-Frame-Options', 'Content-Security-Policy'],
  );
writeFileSync(join(dist, '_headers'), headers);
console.log('  _headers (security)');

// Retired routes. Cloudflare Pages evaluates _redirects before serving, so
// a removed page answers with a real 301 instead of the 404 page: /showcase
// duplicated the /components detail pages demo-for-demo, /roadmap was a
// finished plan whose substance lives in docs/roadmap.md, and the design
// system's token reference moved into /docs as its Design tokens section.
// The tasks app has no route of its own: the live demo is a section of
// /components, so both of its historical paths land on that section.
// Both spellings (with and without the trailing slash) are listed because
// Pages matches the path as requested.
const redirects = [
  ['/showcase', '/components/'],
  ['/showcase/', '/components/'],
  ['/roadmap', '/compare/'],
  ['/roadmap/', '/compare/'],
  ['/design-system', '/docs/'],
  ['/design-system/', '/docs/'],
  ['/tasks', '/components/#tasks'],
  ['/tasks/', '/components/#tasks'],
  ['/components/tasks', '/components/#tasks'],
  ['/components/tasks/', '/components/#tasks'],
]
  .map(([from, to]) => `${from} ${to} 301`)
  .join('\n');
writeFileSync(join(dist, '_redirects'), `${redirects}\n`);
console.log('  _redirects (retired routes)');

// Discovery files. The sitemap lists exactly what writePage() wrote, so a route
// added without a nav entry still gets indexed and a route skipped above never
// appears. llms.txt / llms-full.txt are generated by scripts/llms-txt.js and CI
// fails on drift, so the committed copies are copied, not regenerated here.
// docs/llm/START.md is the cheat sheet; the deployed name is /llms-start.txt.
const sitemap =
  `<?xml version="1.0" encoding="UTF-8"?>\n` +
  `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` +
  published.map((path) => `  <url><loc>${SITE_URL}${path}</loc></url>`).join('\n') +
  `\n</urlset>\n`;
writeFileSync(join(dist, 'sitemap.xml'), sitemap);
console.log(`  sitemap.xml (${published.length} urls)`);

writeFileSync(
  join(dist, 'robots.txt'),
  `User-agent: *\nAllow: /\n\nSitemap: ${SITE_URL}/sitemap.xml\n`,
);
console.log('  robots.txt');

// Ship API markdown docs alongside /docs/ so deployed /llms.txt links resolve
// with HTTP 200 on Pages instead of 404ing on repo-relative paths.
const docsApiSrc = join(root, 'docs', 'api');
const docsApiDist = join(dist, 'docs', 'api');
mkdirSync(docsApiDist, { recursive: true });
for (const entry of readdirSync(docsApiSrc)) {
  if (entry.endsWith('.md')) {
    cpSync(join(docsApiSrc, entry), join(docsApiDist, entry));
  }
}

const deployedLlmsTxt = readFileSync(join(root, 'llms.txt'), 'utf8')
  .replaceAll('[llms-full.txt](./llms-full.txt)', `[llms-full.txt](${SITE_URL}/llms-full.txt)`)
  .replaceAll('(./docs/llm/START.md)', `(${SITE_URL}/llms-start.txt)`)
  .replace(/→ docs\/api\/([a-z0-9-]+\.md)/g, `→ ${SITE_URL}/docs/api/$1`)
  .replace(/→ packages\/([a-z0-9-]+\/src)/g, `→ ${REPO_URL}/packages/$1`);
writeFileSync(join(dist, 'llms.txt'), deployedLlmsTxt);
console.log('  llms.txt (deployed URLs)');
cpSync(join(root, 'llms-full.txt'), join(dist, 'llms-full.txt'));
console.log('  llms-full.txt');
cpSync(join(root, 'docs', 'llm', 'START.md'), join(dist, 'llms-start.txt'));
console.log('  llms-start.txt');

// The build refuses to finish without its discovery files, and with a page it
// was told not to publish.
for (const file of [
  'sitemap.xml',
  'robots.txt',
  'llms.txt',
  'llms-full.txt',
  'llms-start.txt',
  '_headers',
  '_redirects',
  '404.html',
]) {
  if (!existsSync(join(dist, file))) throw new Error(`dist/${file} was not written`);
}
for (const route of siteRoutes) {
  if (!route.internal) continue;
  const dir = join(dist, route.path.replace(/^\/+/, ''));
  if (existsSync(dir)) {
    throw new Error(
      `${route.path} is internal but dist/${route.path.replace(/^\/+/, '')} exists — ` +
        `delete dist/ before building, or the route was written anyway`,
    );
  }
}

console.log('Done → dist/');
