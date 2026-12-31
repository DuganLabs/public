/**
 * Site page renderer shared by the Express dev server (server.js) and the
 * static export (scripts/build-pages.js). Both hosts must emit the same HTML
 * for a route, so the layout substitution, the route table, the per-component
 * page context and the not-found page live here rather than in either caller.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { render } from '@basenative/server';
import { escapeText, raw } from '@basenative/runtime/shared/escape';
import { bnPickerSource, PICKER_CSS } from '../../../../../libs/basenative/src/picker.js';
import { iconSprite, pickerIcons } from '../../../../../libs/basenative/src/icons.js';
import {
  renderTrinity,
  renderTrinityVm,
  trinityComponentInfo,
} from './trinity.js';
import { icon, renderReferenceHeader, renderReferenceRail, renderReferenceSymbols } from './reference-nav.js';
import { renderSiteChrome, renderSiteFooter } from './shell.js';
import { highlightCodeBlocks } from './highlight.js';
import {
  pkgVersion,
  getComparePageContext,
  getComponentsPageContext,
  getDocsPageContext,
  getHomePageContext,
  getTasksPageContext,
} from './site-data.js';
import { getAiPageContext } from './ai-scorecard.js';
import { trinityCatalog, trinityDemos } from './trinity-catalog.js';
import { getDesignSystemContext } from './design-system-data.js';
import { getPlaygroundPageContext } from './playground-data.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
export const pickerDemoAssets = Object.freeze({
  'shared-picker.js': bnPickerSource(),
  'shared-picker.css': PICKER_CSS,
});

/**
 * The catalog the whole site presents: the registry's facts (names,
 * roots, variants, the three files) joined with the copy and demos in
 * trinity-catalog.js. Built once — the registry loads synchronously.
 */
const catalogEntries = trinityCatalog(trinityComponentInfo());
const catalogBySlug = new Map(catalogEntries.map((entry) => [entry.slug, entry]));
const read = (file) => readFileSync(join(__dirname, file), 'utf-8');

/**
 * A content version for the site's own code assets, stamped onto every
 * stylesheet/script URL the layout emits (`/basenative.js?v=…`,
 * `/styles.css?v=…`, the /bn-css chain, …).
 *
 * Why: Cloudflare serves those assets with a multi-hour cache lifetime
 * on unversioned URLs, while the HTML revalidates immediately — the
 * same asymmetry the shell-critical CSS above exists to defeat, one
 * layer down. It bit the app nav's keyboard sync (PR #278): the fix
 * shipped, the HTML was fresh, but a phone holding the pre-fix module
 * in a restored tab (module maps do not revalidate on restore) kept
 * running the old initAppNav and the bar stayed sliced under the
 * keyboard. A URL that changes when the bytes change cannot be served
 * stale: any deploy that touches the bundle, the site's sheets or the
 * package CSS mints a new version, and every page points at it. The
 * hash covers the bundle, the site's public sheets and every
 * packages/components/src stylesheet (the /bn-css chain's sources).
 */
let assetVersion = null;

/* Every stylesheet the /bn-css chain is assembled from: the top-level
 * sheets and each component's own styles.css. Hashing only the top
 * level left a component restyle under the old version, so a visitor's
 * cached trinity.css kept the old component CSS for hours. */
export function componentStylesheets() {
  const root = join(__dirname, '../../packages/components/src');
  const out = [];
  const walk = (dir) => {
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      return; /* an absent source tree mints no weaker version */
    }
    for (const e of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      const p = join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.name.endsWith('.css')) out.push(p);
    }
  };
  walk(root);
  return out;
}

/* Every component template the specimens fetch from /bn-css. */
export function componentTemplates() {
  const root = join(__dirname, '../../packages/components/src');
  const out = [];
  let entries;
  try {
    entries = readdirSync(root, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const e of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    if (!e.isDirectory()) continue;
    const file = join(root, e.name, 'index.html');
    try {
      readFileSync(file);
      out.push(file);
    } catch {
      /* a directory without a template contributes nothing */
    }
  }
  return out;
}

/* Every file whose bytes the asset version covers: everything the site
 * serves under a ?v= stamp. A fixed list here once left compare.js,
 * hero-demo.js, copy-code.js, builder.js, the builder sheet and the
 * font faces outside the hash, so a deploy that changed only them kept
 * serving the old bytes for the whole max-age (Warren, 2026-11-01). So
 * the list is walked, not written: the site's public scripts, sheets and
 * pages, every component sheet and template, the builder's sources and
 * the font-face sheet. */
export function assetSources() {
  const walk = (dir, exts) => {
    const out = [];
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      return out; /* an absent tree mints no weaker version */
    }
    for (const e of entries.sort((x, y) => x.name.localeCompare(y.name))) {
      const p = join(dir, e.name);
      if (e.isDirectory()) out.push(...walk(p, exts));
      else if (exts.some((x) => e.name.endsWith(x))) out.push(p);
    }
    return out;
  };
  const web = ['.css', '.js', '.mjs', '.html', '.json'];
  return [
    ...walk(join(__dirname, 'public'), web),
    ...['favicon.svg', 'logo-basenative.svg', 'icon-192.png', 'icon-512.png', 'apple-touch-icon.png', 'maskable.png', 'favicon.ico'].map(name => join(__dirname, 'public', name)),
    ...walk(join(__dirname, 'tokens'), web),
    ...componentStylesheets(),
    ...componentTemplates(),
    ...walk(join(__dirname, '../../packages/builder/src'), web),
    join(__dirname, '../../packages/fonts/fonts.css'),
  ];
}

export function getAssetVersion() {
  if (assetVersion) return assetVersion;
  const hash = createHash('sha256');
  for (const file of assetSources()) {
    try {
      hash.update(readFileSync(file));
    } catch {
      /* an asset that is absent in some host mints no weaker version */
    }
  }
  for (const [name, bytes] of Object.entries(pickerDemoAssets)) hash.update(name).update(bytes);
  assetVersion = hash.digest('hex').slice(0, 10);
  return assetVersion;
}

export const SITE_URL = (process.env.SITE_URL || 'https://basenative.com').replace(/\/+$/, '');
export const DEFAULT_DESCRIPTION =
  'BaseNative is an open-source design system kit, fully in code: accessible components on real HTML elements, in light and dark, built on web standards. AI-safe and ready for agents.';

export function escapeAttr(s) {
  return String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
}

/**
 * Render a view through views/layout.html.
 *
 * @param {string} viewFile  File name under views/
 * @param {object} ctx       Template context for the view
 * @param {object} opts
 * @param {string} opts.title
 * @param {string} [opts.description]
 * @param {string} [opts.ogTitle]
 * @param {string} [opts.path]        Site-relative path for canonical/og:url
 * @param {string} [opts.scripts]     Extra markup injected before </body>
 * @param {string} [opts.activePage]  navPages entry to mark aria-current
 */
/**
 * The social card for each published route (scripts/og-cards.mjs draws
 * them on the site's own sheets). Component pages share the catalog's
 * card; any other path takes the home card.
 */
export const OG_CARDS = [
  {
    slug: 'home',
    path: '/',
    eyebrow: '',
    title: 'Apple-grade design, all in code.',
    lede: 'An open-source design system kit in plain HTML and CSS. Built on web standards, AI-safe and agent-ready.',
  },
  {
    slug: 'compare',
    path: '/compare',
    eyebrow: 'Compare',
    title: 'How BaseNative compares',
    lede: 'The same counter in BaseNative, React, Angular and Svelte — bytes, steps and tooling side by side.',
  },
  {
    slug: 'components',
    path: '/components',
    eyebrow: 'Components',
    title: 'Components on native HTML',
    lede: 'Semantic, server-rendered, token-driven. Every one accessible by construction.',
  },
  {
    slug: 'docs',
    path: '/docs',
    eyebrow: 'Docs',
    title: 'API reference',
    lede: 'signal, computed, effect, hydrate and render — the whole runtime on one page.',
  },
  {
    slug: 'ai',
    path: '/ai',
    eyebrow: 'AI',
    title: 'Built for agentic UI',
    lede: 'One HTML file a model can write and a browser can run. Validated, never evaluated.',
  },
  {
    slug: 'playground',
    path: '/playground',
    eyebrow: 'Playground',
    title: 'Edit it live',
    lede: 'HTML, CSS and JS in the browser, running on the real runtime as you type.',
  },
  {
    slug: 'builder',
    path: '/builder',
    eyebrow: 'Builder',
    title: 'Drag, edit, export',
    lede: 'Compose components on a canvas and export clean BaseNative source.',
  },
];

export function ogImageFor(path) {
  const clean = path.replace(/\/+$/, '') || '/';
  const card =
    OG_CARDS.find((c) => c.path === clean) ||
    (clean.startsWith('/components/') ? OG_CARDS.find((c) => c.slug === 'components') : null) ||
    OG_CARDS[0];
  return `${SITE_URL}/og/${card.slug}.png`;
}

export function renderPage(viewFile, ctx, opts) {
  const {
    title,
    description = DEFAULT_DESCRIPTION,
    ogTitle = `${title} — BaseNative`,
    path = '/',
    scripts = '',
    activePage = '',
    noindex = false,
  } = opts;

  const layout = read('views/layout.html');
  const view = read(`views/${viewFile}`);
  // One highlighting pass for every code block on every page (see
  // highlight.js). Both hosts — dev server and static export — render
  // through here, so no page can ship monochrome code again.
  const isCatalog = activePage === 'components';
  const viewContext = isCatalog ? { ...ctx, catalogArrow: raw(icon('arrow-right')) } : ctx;
  const content = highlightCodeBlocks(render(view, viewContext));
  const version = getAssetVersion();
  const pageUrl = SITE_URL + path;
  return (
    layout
      .replace(/<!--TITLE-->/g, escapeAttr(title))
      .replace(/<!--DESCRIPTION-->/g, escapeAttr(description))
      .replace('<!--ROBOTS-->', noindex ? '<meta name="robots" content="noindex, nofollow" />' : '')
      .replace(/<!--OG_TITLE-->/g, escapeAttr(ogTitle))
      .replace(/<!--OG_URL-->/g, escapeAttr(pageUrl))
      .replace(/<!--OG_IMAGE-->/g, escapeAttr(ogImageFor(path)))
      .replace(
        '<!--CANONICAL-->',
        noindex ? '' : `<link rel="canonical" href="${escapeAttr(pageUrl)}" />`,
      )
      .replace('<!--APP_SHELL-->', () => {
        const { headerHtml, sidebarHtml, appBarHtml } = renderSiteChrome(activePage);
        const isDocs = activePage === 'docs';
        const sprite = renderReferenceSymbols() + (path === '/components/input' ? iconSprite(pickerIcons)
          : path === '/components' ? iconSprite(['close']) : '');
        const reference = renderReferenceHeader(pkgVersion('runtime'), activePage) + (isDocs ? renderReferenceRail() : '');
        return sprite + reference + renderTrinity('app-shell', {
          headerHtml,
          sidebarHtml,
          appBarHtml,
          mainId: 'main-content',
          contentHtml:
            '<output role="status" aria-live="polite" data-bn-visually-hidden></output>' + content,
        });
      })
      .replace('<!--FOOTER-->', () => renderSiteFooter())
      .replaceAll('__ACTIVE__', escapeAttr(activePage))
      .replace(
        '<!--EXTRA_CSS-->',
        path === '/builder' ? '<link rel="stylesheet" href="/bn-builder-css/builder.css" />'
          : path === '/components/input' ? '<link rel="stylesheet" href="/shared-picker.css" />' : '',
      )
      .replace('<!--SCRIPTS-->', '<script type="module" src="/reference-nav.js"></script>' + scripts)
      .replace(/((?:href|src)=")(\/[^"]+\.(?:css|js|svg|ico|png|json))"/g, `$1$2?v=${version}"`)
      .replaceAll(`'/basenative.js'`, `'/basenative.js?v=${version}'`)
      .replaceAll(`"/basenative.js"`, `"/basenative.js?v=${version}"`)
      // Last, so the stamping above cannot rewrite the map's own key.
      .replace('<!--IMPORT_MAP-->', () => importMap(version))
  );
}

/**
 * The page's import map: every module that imports the bare
 * '/basenative.js' — specimens.js, hero-demo.js, playground code, any
 * external script — resolves it to this deploy's versioned bundle.
 *
 * Why: the version stamp above reaches URLs in the HTML, not the import
 * statements inside the site's external modules. Those kept importing
 * the unversioned bundle, which Cloudflare caches for hours, so after a
 * deploy a returning visitor ran the new specimens.js against the old
 * bundle: the combobox mount called a view-model method the stale
 * bundle lacked and the specimen never opened. An import map remaps the
 * specifier for every module on the page, so one deploy is one version.
 */
export function importMapJson(version = getAssetVersion()) {
  const imports = Object.fromEntries(['/basenative.js', '/task-state.js'].map(path => [path, path + '?v=' + version]));
  return JSON.stringify({ imports });
}

export function importMap(version = getAssetVersion()) {
  return `<script type="importmap">${importMapJson(version)}</script>`;
}

/**
 * Exact SHA-256 CSP hash for this deploy's deterministic <script type="importmap">.
 * In CSP3, <script type="importmap"> is governed by script-src; hashing the
 * static JSON payload lets every page run under strict script-src without
 * 'unsafe-inline'.
 */
export function importMapCspHash(version = getAssetVersion()) {
  const digest = createHash('sha256').update(importMapJson(version)).digest('base64');
  return `'sha256-${digest}'`;
}

/** Strict production CSP for every site route (no 'unsafe-inline', no framing). */
export function siteCsp(version = getAssetVersion()) {
  return [
    "default-src 'self'",
    `script-src 'self' ${importMapCspHash(version)}`,
    "style-src 'self'",
    "font-src 'self'",
    "img-src 'self' data:",
    "connect-src 'self'",
    "base-uri 'self'",
    "object-src 'none'",
    "frame-ancestors 'none'",
  ].join('; ');
}

/**
 * Scoped CSP for /playground/preview: the sandboxed preview iframe runs
 * visitor-authored HTML, CSS and JS and is framed by /playground on the same
 * origin.
 */
export function playgroundPreviewCsp() {
  return [
    "default-src 'self'",
    "script-src 'self' 'unsafe-inline'",
    "style-src 'self' 'unsafe-inline'",
    "font-src 'self'",
    "img-src data:",
    "connect-src 'self'",
    "base-uri 'self'",
    "object-src 'none'",
    "frame-ancestors 'self'",
  ].join('; ');
}

/** Shared security headers used by both Express (server.js) and Pages (_headers). */
export function siteSecurityHeaders({ preview = false, version = getAssetVersion() } = {}) {
  return {
    'X-Frame-Options': preview ? 'SAMEORIGIN' : 'DENY',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy': 'geolocation=(), microphone=(), camera=()',
    'Content-Security-Policy': preview ? playgroundPreviewCsp() : siteCsp(version),
    'Strict-Transport-Security': 'max-age=31536000; includeSubDomains; preload',
    'Cross-Origin-Opener-Policy': 'same-origin',
  };
}

/**
 * The playground's preview document (/playground/preview), stamped like
 * every other page: its preview script is versioned and its import map
 * points the preview's bare '/basenative.js' import at this deploy's
 * bundle, so a cached runtime never runs a newer preview script.
 */
export function renderPlaygroundPreview() {
  const version = getAssetVersion();
  // Reuse the canonical artwork, with no image request from the preview.
  const icon = readFileSync(join(__dirname, 'public', 'favicon.svg')).toString('base64');
  return readFileSync(join(__dirname, 'public', 'playground-preview.html'), 'utf-8')
    .replace(/((?:href|src)=")(\/[^"]+\.(?:css|js))"/g, `$1$2?v=${version}"`)
    .replace('</head>', () => `  <link rel="icon" type="image/svg+xml" href="data:image/svg+xml;base64,${icon}" />\n  ${importMap(version)}\n  </head>`);
}

const TEST_SIGNAL_ITEMS = [
  { id: 1, name: 'Server-rendered item A', status: 'done' },
  { id: 2, name: 'Server-rendered item B', status: 'active' },
  { id: 3, name: 'Server-rendered item C', status: 'pending' },
];

/**
 * Top-level routes. `ctx(site)` receives host-specific state — today only the
 * task list, which is an in-memory store on the dev server and a fixed
 * snapshot in the static export. A route marked `internal` is served by the
 * dev server only and never published.
 */
export const siteRoutes = [
  {
    path: '/',
    pageSearch: { label: 'Search this page', placeholder: 'Search this page', items: '[data-bn-gallery] > li, main [data-bn-nav] > :not(h2, header, [data-bn-gallery])' },
    view: 'home.html',
    title: 'Apple-grade design system in plain HTML & CSS',
    description: DEFAULT_DESCRIPTION,
    ogTitle: 'BaseNative — Apple-grade design system in plain HTML & CSS',
    activePage: 'home',
    ctx: () => getHomePageContext(),
    hero: (site, ctx) => ({
      eyebrow: `Open-source design system · v${ctx.runtimeVersion}`,
      title: 'Apple-grade design, all in code.',
      ledeHtml: `<p>BaseNative is a design system kit that ships as code, not as a drawing file: ${catalogEntries.length} accessible components on real HTML elements, in light and dark, from phone to desktop. Open source, built on web standards, AI-safe and ready for agents.</p>${ctx.installBlock}`,
      actions: [
        { label: 'Get started', href: '/docs' },
        { label: 'Browse components', href: '/components' },
      ],
      after: ctx.heroDemo,
    }),
    scripts:
      '<script type="module" src="/hero-demo.js"></script><script type="module" src="/copy-code.js"></script>',
  },
  {
    path: '/compare',
    pageSearch: { label: 'Search the comparison', placeholder: 'Search the comparison', items: 'main [data-bn-nav] > :not(h2, header)' },
    view: 'compare.html',
    title: 'Compare',
    description:
      'How BaseNative compares to React, Angular and Svelte — bundle size, build requirements, API surface, hydration, and the tradeoffs that come with them.',
    ogTitle: 'BaseNative vs React, Angular, Svelte',
    activePage: 'compare',
    scripts: '<script type="module" src="/compare.js"></script>',
    ctx: () => getComparePageContext(),
    hero: {
      eyebrow: 'Compare',
      title: 'How BaseNative compares',
      lede: "BaseNative is a small runtime for the web platform itself: valid HTML templates that stay data instead of becoming code, no build step, no dependencies, nothing to eval — so a page can be generated, stored in a CMS or database, and served under a strict CSP. An honest look alongside React, Angular, and Svelte: where it wins, where it doesn't, and why that matters.",
    },
  },
  {
    path: '/components',
    pageSearch: { label: 'Search components', placeholder: 'Search components', items: '[data-bn-component-card-host]', noun: ['component', 'components'] },
    view: 'components.html',
    title: 'Components',
    description: `${catalogEntries.length} semantic, server-rendered components built on native HTML primitives. No virtual DOM.`,
    ogTitle: 'BaseNative Components — Semantic by Construction',
    activePage: 'components',
    ctx: () => ({
      ...getComponentsPageContext(),
      ...getTasksPageContext(),
    }),
    hero: (site, ctx) => ({
      eyebrow: 'Component library',
      title: 'Components',
      ledeHtml: `<p>${ctx.totalCount} components across ${ctx.categoryCount} categories. Every one is built on a real HTML element — <code>&lt;button&gt;</code>, <code>&lt;dialog&gt;</code>, <code>&lt;details&gt;</code>, <code>&lt;table&gt;</code> — addressed by element and <code>variant</code> attribute, with zero CSS classes. Each component is three files: a template, a token sheet, and its logic.</p>`,
      actions: [{ label: 'Read the API docs', href: '/docs' }],
      label: 'Quick links',
    }),
  },
  {
    path: '/docs',
    pageSearch: { label: 'Search the docs', placeholder: 'Search docs', items: 'main [data-bn-nav] > :not(h2, header)' },
    view: 'docs.html',
    title: 'API Docs',
    description:
      'Try form controls, then explore reactive HTML with @basenative/runtime and server rendering with @basenative/server. Includes examples and design tokens.',
    activePage: 'docs',
    // The design system's token reference renders as this page's Design
    // tokens section — same parser (design-system-data.js), same tables.
    ctx: () => ({ ...getDocsPageContext(), ...getDesignSystemContext() }),
    scripts:
      '<script type="module" src="/docs-demo.js"></script>',
    hero: (site, ctx) => ({
      eyebrow: 'Get started',
      title: 'Introduction',
      lede: 'Liquid Glass for BaseNative. Copy a template, hydrate a node.',
      after:
        // Align the download link, copy action and live status as one row.
        '<div data-intro-actions>' +
        '<button type="button" data-copy-tokens>' + icon('copy') + 'Copy tokens</button>' +
        '<a href="' + escapeAttr(ctx.sourceUrl) + '/DESIGN.md">' + icon('file') + 'DESIGN.md</a>' +
        '<a href="#installation" aria-label="Next section: Installation">' + icon('arrow-right') + '</a>' +
        '<output aria-live="polite"></output></div>' +
        '<textarea readonly hidden aria-label="Design tokens"></textarea>',
    }),
  },
  {
    path: '/ai',
    pageSearch: { label: 'Search this page', placeholder: 'Search this page', items: 'main [data-bn-nav] > :not(h2, header)' },
    view: 'ai.html',
    title: 'AI',
    description:
      'BaseNative for agentic UI: templates are data the runtime never evals, @basenative/validate returns errors a model can repair, and the CLI and MCP server put the design system in an agent’s loop.',
    ogTitle: 'BaseNative for AI — safe, agent-ready UI',
    activePage: 'ai',
    ctx: () => getAiPageContext(),
    hero: {
      eyebrow: 'AI',
      title: 'Built for agentic UI',
      lede: 'Models write BaseNative the way they write HTML. Templates are data the runtime never evals, so generated UI runs under a strict CSP. @basenative/validate returns errors a model can repair, and the CLI and MCP server put the design system in an agent’s loop.',
      actions: [
        { label: 'Cheat sheet', href: '/llms-start.txt' },
        { label: 'Compare', href: '/compare' },
        { label: 'API docs', href: '/docs' },
      ],
      label: 'Model entry points',
    },
  },
  {
    path: '/playground',
    view: 'playground.html',
    title: 'Playground',
    description:
      'Interactive sandbox for signals, computed values, effects, and template directives.',
    activePage: 'playground',
    ctx: () => getPlaygroundPageContext(),
    hero: {
      eyebrow: 'Playground',
      title: 'Playground',
      lede: 'A CodePen for BaseNative: edit the template, the CSS and the view model, and watch the real runtime hydrate it — no build step, nothing saved, reload resets.',
    },
  },
  {
    path: '/builder',
    view: 'builder.html',
    title: 'Builder',
    description:
      'Drag-and-drop visual builder powered by @basenative/builder — compose a layout and export BaseNative code.',
    activePage: 'builder',
    ctx: () => ({}),
    hero: {
      eyebrow: 'Builder',
      title: 'Builder',
      lede: 'A macOS window: organism palette, canvas, layers, and inspector. Pick an organism, drop it on the canvas, edit it, and export BaseNative.',
    },
  },
  {
    // A verification harness for the dev server. `internal` keeps it out of
    // the static export, the sitemap and the reachability test — nothing in
    // the nav links to it, and the 404 page promises every published page is
    // reachable from there.
    path: '/test-signals',
    view: 'test-signals.html',
    title: 'Signal Verification',
    activePage: '',
    internal: true,
    ctx: () => ({ items: TEST_SIGNAL_ITEMS, itemsJson: JSON.stringify(TEST_SIGNAL_ITEMS) }),
    hero: {
      eyebrow: 'Signals',
      title: 'Signals verification',
      lede: 'End-to-end verification: server-rendered data hydrated with reactive signals. No manual change detection.',
    },
  },
];

export function renderRoute(route, site = {}) {
  const ctx = route.ctx(site);
  // Every page hero is rendered by the catalog component from the
  // route's hero spec (data, or a function of the site state and the
  // route's own context) — no view hand-writes a <header> any more.
  const hero = typeof route.hero === 'function' ? route.hero(site, ctx) : route.hero;
  // A context carrying live specimens (the showcase) gets the specimen
  // boot and its JSON specs appended to the route's scripts.
  const effectiveRoute = ctx.liveSpecimens?.length
    ? { ...route, scripts: (route.scripts ?? '') + liveSpecimenScripts(ctx.liveSpecimens) }
    : route;
  const html = renderPage(
    route.view,
    hero ? { ...ctx, hero: raw(renderHero(hero) + PAGE_NAV_MARK) } : ctx,
    effectiveRoute,
  );
  const page = route.activePage === 'docs'
    ? html.replace('<figure data-variant="stacked"', '<figure id="introduction" data-bn-nav="Introduction" data-variant="stacked"')
    : html;
  return page.replace(PAGE_NAV_MARK, () => renderPageNav(route, page));
}

/* Where the page nav lands: right under the hero, in every view. */
const PAGE_NAV_MARK = '<!--bn-page-nav-->';

/**
 * The page nav: ONE pattern on every page (Warren, 2026-11-01 — only
 * Components had a sticky bar and a search, the Docs "On this page" did
 * not stick, nothing stuck on a phone). It is the catalog sidebar's
 * subnav variant — sticky at every width, a rail on wide docs screens
 * and one row that scrolls sideways elsewhere
 * — with the catalog search field in its header on the pages that have
 * something to filter. Its links are not written per page: they are read
 * from the rendered view, one per element that carries
 * `data-bn-nav="<label>"` and an id, in document order, so a section
 * cannot exist without its link or a link without its section.
 * `route.pageSearch` turns the filter on: `items` is the selector of
 * what it hides and shows (public/page-filter.js).
 */
export function pageNavItems(html) {
  const items = [];
  for (const m of html.matchAll(/<[a-z][\w-]*\b([^>]*\sdata-bn-nav="([^"]+)"[^>]*)>/g)) {
    const id = /\sid="([^"]+)"/.exec(m[1])?.[1];
    if (!id) throw new Error(`page nav: "${m[2]}" carries data-bn-nav but no id`);
    items.push({ label: m[2], href: `#${id}` });
  }
  return items;
}

function renderPageNav(route, html) {
  const items = pageNavItems(html);
  if (!items.length && !route.pageSearch) return '';
  const search = route.pageSearch;
  const headerHtml = search
    ? '<header>' +
      renderTrinity('search-field', {
        label: search.label,
        controlId: 'bn-page-q',
        name: 'q',
        placeholder: search.placeholder,
        clearLabel: 'Clear search',
      }) +
      '<p role="status" aria-live="polite" hidden>' +
      '<output data-bn-page-filter-count></output> ' +
      renderTrinity('button', { label: 'Reset', variant: 'ghost' }).replace(
        '<button',
        '<button data-bn-page-filter-reset',
      ) +
      '</p>' +
      `<script type="application/json" data-bn-page-filter>${JSON.stringify({
        items: search.items,
        noun: search.noun ?? ['result', 'results'],
      }).replaceAll('<', '\\u003c')}</script>` +
      '</header>'
    : '';
  const reference = route.activePage === 'docs';
  const sidebar = renderTrinity('sidebar', {
    variant: 'subnav',
    label: 'On this page',
    headerHtml,
    sections: reference
      ? [{ label: 'On this page', items }]
      : [{ items }],
  });
  if (!reference) return sidebar;
  return sidebar.replace('</section>',
    '<a data-reference-back href="#main-content">' + icon('arrow-up') + 'Back to top</a>' +
    '<a data-reference-package href="/components/"><strong>Packages</strong>' +
    icon('arrow-right') + '<code>@basenative/components</code></a></section>');

}

/**
 * The specimen mount for a page: the specs a page's demos recorded
 * (see trinity-catalog.js) as one JSON script, then the mount itself.
 * public/specimens.js mounts every catalog specimen on the page —
 * it builds each component's view model from these props and
 * hydrates the component's own template; the behaviours live in
 * the components.
 */
export function liveSpecimenScripts(specs) {
  const json = JSON.stringify(specs).replaceAll('<', '\\u003c');
  return (
    `<script type="application/json" data-bn-live-specimens>${json}</script>` +
    '<script type="module" src="/specimens.js"></script>'
  );
}

/**
 * Render a route's hero spec through the catalog's hero. The specs keep
 * the shape they have always had (data, or a function of site state);
 * the translation lives here: platform action variants map onto the
 * catalog button's (prominent -> primary, bordered -> default), actions
 * render as catalog buttons (links, since they carry hrefs), and the
 * spec's `after` rides the hero's closing slot.
 */
function renderHero(spec) {
  const { actions, label, heading, after, attrs: _attrs, force: _force, ...rest } = spec;
  const actionsHtml = (actions ?? [])
    .map((action, index) =>
      renderTrinity('button', {
        label: action.label,
        href: action.href,
        variant:
          action.variant === 'prominent'
            ? 'primary'
            : action.variant === 'bordered'
              ? 'default'
              : (action.variant ?? (index === 0 ? 'primary' : 'default')),
      }),
    )
    .join('');
  return renderTrinity('hero', {
    ...rest,
    headingLevel: heading === 'h2' ? 'h2' : 'h1',
    actionsHtml,
    actionsLabel: label ?? 'Page actions',
    afterHtml: after ?? '',
  });
}

/** Render /components/<slug>; returns null for a slug the catalog does not list. */
export function renderComponentPage(slug) {
  const component = catalogBySlug.get(slug);
  if (!component) return null;

  const idx = catalogEntries.findIndex((c) => c.slug === slug);
  const prev = idx > 0 ? catalogEntries[idx - 1] : null;
  const next = idx < catalogEntries.length - 1 ? catalogEntries[idx + 1] : null;
  const related = catalogEntries
    .filter((c) => c.categoryId === component.categoryId && c.slug !== slug)
    .slice(0, 6);

  const titleWords = String(component.title || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  const titleAccent = titleWords.length ? titleWords[titleWords.length - 1] : component.title;
  const titleLead = titleWords.length > 1 ? `${titleWords.slice(0, -1).join(' ')} ` : '';
  // The hero's meta list groups each term/description pair in a <div> —
  // the grouping element the HTML spec defines inside <dl> — built by
  // this one helper so the pattern lives in exactly one place.
  const metaPair = (term, value) => `<div><dt>${term}</dt><dd><code>${value}</code></dd></div>`;
  const demos = (() => {
    const liveSpecimens = [];
    const list = (trinityDemos[slug] ?? (() => []))(renderTrinity, renderTrinityVm, (spec) =>
      liveSpecimens.push(spec),
    );
    return { list, liveSpecimens };
  })();
  const ctx = {
    component,
    titleLead,
    titleAccent,
    hero: raw(
      renderHero({
        eyebrow: component.categoryTitle,
        title: component.title,
        lede: component.summary,
        after:
          `<dl>` +
          metaPair('Element', `&lt;${escapeText(component.tag)}&gt;`) +
          metaPair('Module', '@basenative/components') +
          metaPair('Variants', escapeText(component.variants.join(', '))) +
          `</dl>`,
      }),
    ),
    quickstart: component.usage,
    // Every demo's html is a real catalog render over hand-authored
    // props (trinity-catalog.js) — no user input reaches it — so this
    // raw() is the same trust assertion the other assembled contexts make.
    examples: demos.list.map((demo) => ({
      title: demo.title,
      controlId: demo.controlId ?? '',
      pickerMode: slug === 'input' ? (demo.sharedPicker ? 'shared' : 'native') : null,
      description: demo.note ?? '',
      html: raw(demo.html),
    })),
    // The component is its three files; the pages show all three.
    files: [
      { name: 'index.html — the template', code: component.template },
      { name: 'styles.css — the token sheet', code: component.styles },
      { name: 'index.js — the logic', code: component.source },
    ],
    facts: [
      { term: 'Element', value: `<${component.tag}>` },
      { term: 'Variants', value: component.variants.join(', ') },
      { term: 'Files', value: 'index.html · styles.css · index.js' },
      { term: 'Registry name', value: component.slug },
    ],
    prev,
    next,
    related,
    breadcrumb: raw(
      renderTrinity('breadcrumb', {
        items: [
          { label: 'Home', href: '/' },
          { label: 'Components', href: '/components' },
          { label: component.title },
        ],
      }),
    ),
  };

  return renderPage('component.html', ctx, {
    title: component.title,
    description: component.summary,
    ogTitle: `${component.title} — BaseNative`,
    path: `/components/${component.slug}`,
    activePage: 'components',
    // The specimen mount runs on every component page: from the
    // recorded specs it hydrates each specimen with its component's
    // own view model and template, so the behaviours on the page are
    // the components' own.
    scripts: (demos.liveSpecimens.length
      ? liveSpecimenScripts(demos.liveSpecimens)
      : '<script type="module" src="/specimens.js"></script>') +
      (slug === 'input' ? '<script defer src="/shared-picker.js"></script>' : ''),
  });
}

/** The 404 page: served by the dev server for unknown paths and written to dist/404.html for Cloudflare Pages. */
export function renderNotFoundPage() {
  return renderPage(
    'not-found.html',
    {
      hero: raw(
        renderHero({
          eyebrow: '404',
          title: 'Page not found',
          lede: 'There is nothing at this address. The link may be out of date, or the URL may have a typo — every page on the site is reachable from the navigation.',
          actions: [
            { label: 'Back to home', href: '/' },
            { label: 'Browse components', href: '/components' },
            { label: 'Read the API docs', href: '/docs' },
          ],
          label: 'Where to go next',
        }),
      ),
    },
    {
      title: 'Page not found',
      description: `There is nothing at this address on ${new URL(SITE_URL).hostname}.`,
      path: '/404.html',
      noindex: true,
    },
  );
}
