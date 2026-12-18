#!/usr/bin/env node
/**
 * Visual QA gate (basenative/T11, brief F7).
 *
 * Renders each live or staging domain at 375, 768 and 1280 CSS px in light and
 * dark with Playwright's Chromium, saves a PNG per render, and checks for the
 * defects the brand SVG hash test cannot see:
 *   1. horizontal-overflow   document scrollWidth > viewport width (+1px tolerance)
 *   2. missing-lang          <html> has no non-empty lang attribute
 *   3. missing-theme-color   no light AND dark <meta name="theme-color" media=...> pair with content
 *   4. absent-mono-favicon   no SVG/ICO <link rel~=icon>, a declared icon that is not
 *                            HTTP 200 with a non-empty body, or an SVG favicon that is not
 *                            the mono mark (black in light, white in dark via prefers-color-scheme)
 *   5. unlabelled-control    a visible input/select/textarea/button/[role=button] with no accessible name
 *
 * Writes <out>/<domain>-<width>-<scheme>.png, <out>/summary.json and <out>/summary.md.
 * Strict (default): exit 1 on any defect or unreachable page. --report-only: always exit 0
 * (usage errors excepted) while still printing findings and writing the report.
 *
 *   pnpm qa:visual                                   # all 11 domains, strict
 *   pnpm qa:visual --domains duganlabs.com,basenative  # filter by host or app name
 *   pnpm qa:visual --url http://127.0.0.1:8787/       # arbitrary URL (repeatable)
 *   pnpm qa:visual --report-only --out dist/audit/visual-qa
 */
import { mkdirSync, writeFileSync, appendFileSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { appDir, siteNames } from '../deploy/app-dir.mjs';

export const WIDTHS = [375, 768, 1280];
export const SCHEMES = ['light', 'dark'];
export const DEFAULT_OUT = 'artifacts/visual-qa';
export const OVERFLOW_TOLERANCE_PX = 1;
export const CHECKS = ['horizontal-overflow', 'missing-lang', 'missing-theme-color', 'absent-mono-favicon', 'unlabelled-control'];

const HEIGHTS = { 375: 812, 768: 1024, 1280: 800 };

export function defaultTargets(root = process.cwd()) {
  return siteNames(root).map((app) => {
    const content = JSON.parse(readFileSync(join(root, appDir(app, root), 'content.json'), 'utf8'));
    const host = content.domain || app + '.com';
    return { label: host, url: 'https://' + host + '/' };
  });
}

export function parseArgs(argv) {
  const opts = { domains: [], urls: [], out: DEFAULT_OUT, reportOnly: false, widths: WIDTHS, schemes: SCHEMES, help: false };
  const list = (v) => String(v ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const eq = a.indexOf('=');
    const [flag, inline] = a.startsWith('--') && eq > 0 ? [a.slice(0, eq), a.slice(eq + 1)] : [a, undefined];
    const val = () => (inline !== undefined ? inline : argv[++i]);
    if (flag === '--domains' || flag === '--domain') opts.domains.push(...list(val()));
    else if (flag === '--url') opts.urls.push(...list(val()));
    else if (flag === '--out') opts.out = val();
    else if (flag === '--report-only') opts.reportOnly = true;
    else if (flag === '--widths') opts.widths = list(val()).map(Number);
    else if (flag === '--schemes') opts.schemes = list(val());
    else if (flag === '--help' || flag === '-h') opts.help = true;
    else throw new Error('unknown argument: ' + a);
  }
  if (!opts.widths.length || opts.widths.some((w) => !Number.isInteger(w) || w < 200)) throw new Error('--widths must be integers >= 200');
  if (!opts.schemes.length || opts.schemes.some((s) => !SCHEMES.includes(s))) throw new Error('--schemes must be light and/or dark');
  if (!opts.out) throw new Error('--out needs a directory');
  return opts;
}

export function selectTargets(opts, all = defaultTargets()) {
  const targets = [];
  if (opts.domains.length) {
    for (const d of opts.domains) {
      const key = d.replace(/^https?:\/\//, '').replace(/\/.*$/, '').toLowerCase();
      const hit = all.find((t) => t.label === key || t.label === key + '.com' || t.label.split('.')[0] === key);
      if (!hit) throw new Error('unknown domain "' + d + '" (known: ' + all.map((t) => t.label).join(', ') + ')');
      if (!targets.includes(hit)) targets.push(hit);
    }
  } else if (!opts.urls.length) {
    targets.push(...all);
  }
  for (const u of opts.urls) {
    const url = new URL(u);
    targets.push({ label: url.host, url: url.href });
  }
  return targets;
}

export const safeLabel = (label) => label.replace(/[^a-zA-Z0-9._-]+/g, '-');

/** Runs inside the page. Collects everything the evaluators need; pure data out. */
export function collectPageFacts() {
  const root = document.documentElement;
  const visible = (el) => {
    if (el.closest('[hidden], [aria-hidden="true"], [inert]')) return false;
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden' || cs.visibility === 'collapse') return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  };
  const text = (el) => (el ? (el.textContent || '').replace(/\s+/g, ' ').trim() : '');
  const accessibleName = (el) => {
    const by = (el.getAttribute('aria-labelledby') || '').split(/\s+/).filter(Boolean)
      .map((id) => text(document.getElementById(id))).join(' ').trim();
    if (by) return { name: by, via: 'aria-labelledby' };
    const al = (el.getAttribute('aria-label') || '').trim();
    if (al) return { name: al, via: 'aria-label' };
    if (el.id) {
      const lab = [...document.querySelectorAll('label[for]')].find((l) => l.htmlFor === el.id);
      if (lab && text(lab)) return { name: text(lab), via: 'label[for]' };
    }
    const wrap = el.closest('label');
    if (wrap && text(wrap)) return { name: text(wrap), via: 'wrapping label' };
    const tag = el.tagName;
    const type = (el.getAttribute('type') || '').toLowerCase();
    if (tag === 'BUTTON' || (tag === 'INPUT' && ['submit', 'reset', 'button'].includes(type))) {
      const t = text(el);
      if (t) return { name: t, via: 'text' };
      if (tag === 'INPUT' && (el.value || '').trim()) return { name: el.value.trim(), via: 'value' };
      if (tag === 'INPUT' && type === 'submit' && !el.hasAttribute('value')) return { name: 'Submit', via: 'default value' };
      if (tag === 'INPUT' && type === 'reset' && !el.hasAttribute('value')) return { name: 'Reset', via: 'default value' };
    }
    if (el.getAttribute('role') === 'button' && tag !== 'INPUT' && text(el)) return { name: text(el), via: 'text' };
    if (tag === 'INPUT' && type === 'image' && (el.getAttribute('alt') || '').trim()) return { name: el.getAttribute('alt').trim(), via: 'alt' };
    const title = (el.getAttribute('title') || '').trim();
    if (title) return { name: title, via: 'title' };
    return { name: '', via: null };
  };
  const describe = (el) => {
    const id = el.id ? '#' + el.id : '';
    const cls = el.classList.length ? '.' + [...el.classList].slice(0, 2).join('.') : '';
    const type = el.getAttribute('type') ? '[type=' + el.getAttribute('type') + ']' : '';
    const nm = el.getAttribute('name') ? '[name=' + el.getAttribute('name') + ']' : '';
    return el.tagName.toLowerCase() + type + id + nm + cls;
  };
  const controls = [...document.querySelectorAll('input, select, textarea, button, [role="button"]')]
    .filter((el) => !(el.tagName === 'INPUT' && (el.getAttribute('type') || '').toLowerCase() === 'hidden'))
    .filter(visible)
    .map((el) => ({ selector: describe(el), ...accessibleName(el) }));

  const themeColors = [...document.querySelectorAll('meta[name="theme-color" i]')].map((m) => ({
    media: m.getAttribute('media') || '',
    content: (m.getAttribute('content') || '').trim(),
  }));

  const icons = [...document.querySelectorAll('link[rel]')].filter((l) => {
    const rel = (l.getAttribute('rel') || '').toLowerCase().split(/\s+/).filter(Boolean);
    return rel.includes('icon') && !rel.includes('apple-touch-icon');
  }).map((l) => ({
    rel: l.getAttribute('rel'),
    href: l.getAttribute('href') || '',
    url: l.href,
    type: (l.getAttribute('type') || '').toLowerCase(),
  }));

  // Widest element past the right edge, to make overflow findings actionable.
  let widest = null;
  if (root.scrollWidth > window.innerWidth + 1) {
    for (const el of document.body ? document.body.querySelectorAll('*') : []) {
      const r = el.getBoundingClientRect();
      if (r.right > window.innerWidth + 1 && (!widest || r.right > widest.right)) widest = { selector: describe(el), right: Math.round(r.right) };
    }
  }

  return {
    scrollWidth: root.scrollWidth,
    innerWidth: window.innerWidth,
    widest,
    lang: root.getAttribute('lang'),
    themeColors,
    icons,
    controls,
  };
}

const schemeMedia = (media, scheme) => new RegExp('prefers-color-scheme\\s*:\\s*' + scheme + '\\b', 'i').test(media);

export function isSvgIcon(icon) {
  return icon.type === 'image/svg+xml' || /\.svg(\?|#|$)/i.test(icon.href);
}
export function isIcoIcon(icon) {
  return ['image/x-icon', 'image/vnd.microsoft.icon'].includes(icon.type) || /\.ico(\?|#|$)/i.test(icon.href);
}

/** The mono favicon: black mark in light, white mark in dark, switched by prefers-color-scheme. */
export function isMonoFaviconSvg(svg) {
  const s = String(svg);
  if (!/<svg[\s>]/i.test(s)) return false;
  const dark = /@media[^{]*prefers-color-scheme\s*:\s*dark[^{]*\{([^}]*)\}/i.exec(s);
  if (!dark) return false;
  const before = s.slice(0, dark.index);
  const black = /#0{3}(?:0{3})?\b|\bblack\b|rgb\(\s*0\s*,\s*0\s*,\s*0\s*\)/i;
  const white = /#f{3}(?:f{3})?\b|\bwhite\b|rgb\(\s*255\s*,\s*255\s*,\s*255\s*\)/i;
  return black.test(before) && white.test(dark[1]);
}

/**
 * Evaluate the five checks. facts.icons entries carry the fetched result:
 * { rel, href, url, type, status, bytes, body }.
 */
export function evaluateFacts(facts, { tolerance = OVERFLOW_TOLERANCE_PX } = {}) {
  const defects = [];
  const add = (check, detail) => defects.push({ check, detail });

  if (facts.scrollWidth > facts.innerWidth + tolerance) {
    const w = facts.widest ? '; widest offender ' + facts.widest.selector + ' ends at ' + facts.widest.right + 'px' : '';
    add('horizontal-overflow', 'scrollWidth ' + facts.scrollWidth + ' > innerWidth ' + facts.innerWidth + w);
  }

  if (!(facts.lang || '').trim()) add('missing-lang', '<html> has no lang attribute');

  const has = (scheme) => facts.themeColors.some((m) => schemeMedia(m.media, scheme) && m.content);
  const missing = SCHEMES.filter((s) => !has(s));
  if (missing.length) add('missing-theme-color', 'no <meta name="theme-color"> with content for prefers-color-scheme: ' + missing.join(' and '));

  const candidates = facts.icons.filter((i) => isSvgIcon(i) || isIcoIcon(i));
  if (!candidates.length) {
    add('absent-mono-favicon', 'no SVG or ICO <link rel="icon"> declared');
  } else {
    for (const i of candidates) {
      if (i.status !== 200) add('absent-mono-favicon', i.href + ' returned HTTP ' + (i.status ?? (i.error || 'error')));
      else if (!i.bytes) add('absent-mono-favicon', i.href + ' has an empty body');
    }
    const svgs = candidates.filter((i) => isSvgIcon(i) && i.status === 200 && i.bytes);
    if (!svgs.length) add('absent-mono-favicon', 'no SVG favicon resolved; cannot confirm the mono (light/dark) favicon');
    else if (!svgs.some((i) => isMonoFaviconSvg(i.body))) add('absent-mono-favicon', svgs.map((i) => i.href).join(', ') + ' is not the mono favicon (black in light, white in dark via prefers-color-scheme)');
  }

  for (const c of facts.controls) {
    if (!c.name) add('unlabelled-control', c.selector + ' has no accessible name');
  }
  return defects;
}

/**
 * Launch Playwright's Chromium. PR jobs (verify) do not install the Playwright
 * browser; they do have Google Chrome or Edge preinstalled on the runner, so
 * fall back to those channels. Set VISUAL_QA_BROWSER_CHANNEL to force one.
 */
export async function launchBrowser(chromium) {
  const forced = (process.env.VISUAL_QA_BROWSER_CHANNEL || '').trim();
  if (forced) return chromium.launch({ headless: true, channel: forced });
  try {
    return await chromium.launch({ headless: true });
  } catch (e) {
    if (!/Executable doesn't exist|browserType\.launch/.test(String(e?.message || e))) throw e;
    let last = e;
    for (const channel of ['chrome', 'msedge', 'chromium']) {
      try {
        return await chromium.launch({ headless: true, channel });
      } catch (err) {
        last = err;
      }
    }
    throw last;
  }
}

async function fetchIcon(url) {
  try {
    const res = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(20000) });
    const buf = Buffer.from(await res.arrayBuffer());
    return { status: res.status, bytes: buf.length, body: buf.toString('utf8') };
  } catch (e) {
    return { status: null, bytes: 0, body: '', error: e?.cause?.code || e?.name || 'fetch failed' };
  }
}

export async function runVisualQa({ targets, widths = WIDTHS, schemes = SCHEMES, out }) {
  const { chromium } = await import('playwright');
  mkdirSync(out, { recursive: true });
  const browser = await launchBrowser(chromium);
  const renders = [];
  try {
    for (const t of targets) {
      const iconCache = new Map();
      for (const scheme of schemes) {
        for (const width of widths) {
          const file = safeLabel(t.label) + '-' + width + '-' + scheme + '.png';
          const rec = { target: t.label, url: t.url, width, scheme, screenshot: file, defects: [] };
          const context = await browser.newContext({
            viewport: { width, height: HEIGHTS[width] ?? 800 },
            colorScheme: scheme,
            deviceScaleFactor: 1,
          });
          const page = await context.newPage();
          try {
            const resp = await page.goto(t.url, { waitUntil: 'load', timeout: 20000 });
            await page.evaluate(() => document.fonts?.ready).catch(() => {});
            if (resp && resp.status() >= 400) rec.defects.push({ check: 'page-load', detail: 'HTTP ' + resp.status() });
            await page.screenshot({ path: join(out, file), fullPage: true });
            const facts = await page.evaluate(collectPageFacts);
            for (const icon of facts.icons) {
              if (!iconCache.has(icon.url)) iconCache.set(icon.url, await fetchIcon(icon.url));
              Object.assign(icon, iconCache.get(icon.url));
            }
            rec.defects.push(...evaluateFacts(facts));
            rec.facts = { scrollWidth: facts.scrollWidth, lang: facts.lang, controls: facts.controls.length, icons: facts.icons.map((i) => i.href + ' ' + (i.status ?? '-')) };
          } catch (e) {
            rec.defects.push({ check: 'page-load', detail: String(e?.message || e).split('\n')[0] });
            rec.screenshot = null;
          }
          await context.close();
          rec.ok = rec.defects.length === 0;
          renders.push(rec);
        }
      }
    }
  } finally {
    await browser.close();
  }
  return renders;
}

export function summarize(renders, { reportOnly, targets, widths, schemes }) {
  const failed = renders.filter((r) => !r.ok);
  const byCheck = {};
  for (const r of renders) for (const d of r.defects) byCheck[d.check] = (byCheck[d.check] || 0) + 1;
  return {
    generatedAt: new Date().toISOString(),
    mode: reportOnly ? 'report-only' : 'strict',
    targets: targets.map((t) => t.url),
    widths,
    schemes,
    renders: renders.length,
    passed: renders.length - failed.length,
    failed: failed.length,
    defectsByCheck: byCheck,
    result: failed.length ? 'FAIL' : 'PASS',
    items: renders,
  };
}

export function toMarkdown(summary) {
  const lines = [
    '### Visual QA (' + summary.mode + '): ' + summary.result,
    '',
    summary.passed + '/' + summary.renders + ' renders passed across ' + summary.targets.length + ' target(s) at ' + summary.widths.join('/') + ' px, ' + summary.schemes.join(' + ') + '.',
    '',
    '| Target | Width | Scheme | Result | Findings |',
    '|---|---|---|---|---|',
  ];
  for (const r of summary.items) {
    const f = r.defects.map((d) => d.check + ': ' + d.detail).join('<br>').replace(/\|/g, '\\|') || '—';
    lines.push('| ' + r.target + ' | ' + r.width + ' | ' + r.scheme + ' | ' + (r.ok ? 'pass' : 'FAIL') + ' | ' + f + ' |');
  }
  return lines.join('\n') + '\n';
}

const USAGE = 'Usage: node tools/audit/visual-qa.mjs [--domains a.com,b] [--url URL]... [--out DIR] [--report-only] [--widths 375,768,1280] [--schemes light,dark]';

export async function main(argv = process.argv.slice(2)) {
  let opts;
  let targets;
  try {
    opts = parseArgs(argv);
    if (opts.help) { console.log(USAGE); return 0; }
    targets = selectTargets(opts);
  } catch (e) {
    console.error('visual-qa: ' + e.message + '\n' + USAGE);
    return 2;
  }
  const out = resolve(opts.out);
  const renders = await runVisualQa({ targets, widths: opts.widths, schemes: opts.schemes, out });
  const summary = summarize(renders, { ...opts, targets });
  writeFileSync(join(out, 'summary.json'), JSON.stringify(summary, null, 2) + '\n');
  const md = toMarkdown(summary);
  writeFileSync(join(out, 'summary.md'), md);
  for (const r of renders) {
    console.log((r.ok ? 'pass' : 'FAIL') + '  ' + r.target + ' ' + r.width + ' ' + r.scheme + r.defects.map((d) => '\n        - ' + d.check + ': ' + d.detail).join(''));
  }
  console.log('\nvisual-qa (' + summary.mode + '): ' + summary.result + ' — ' + summary.passed + '/' + summary.renders + ' renders passed; report ' + join(opts.out, 'summary.md'));
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, '\n' + md);
  if (summary.failed && !opts.reportOnly) return 1;
  return 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().then((code) => process.exit(code), (e) => { console.error(e); process.exit(1); });
}
