#!/usr/bin/env node
// duganlabs/T904318 (ADR 0011): Ratcheting zero-custom-UI / brand-compliance CI guard.
// Counts raw colour literals, retired --bn-* declarations, inline styles / <style> tags,
// and :root / [data-theme] brand overrides across apps/, failing whenever any file exceeds
// its recorded baseline in tools/ci/brand-ui-baseline.json.
// Usage:
//   node tools/ci/brand-ui-guard.mjs [--root <dir>]
//   node tools/ci/brand-ui-guard.mjs --update-baseline [--root <dir>]
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const METRICS = Object.freeze(['hex', 'bnPrefix', 'inlineStyle', 'rootBrandOverride']);
export const BASELINE_REL_PATH = 'tools/ci/brand-ui-baseline.json';
const SCANNED_EXTS = new Set(['.css', '.html', '.js', '.mjs', '.ts', '.tsx']);
const INLINE_STYLE_EXTS = new Set(['.html', '.js', '.mjs', '.ts', '.tsx']);

const HEX_RE = /#[0-9a-fA-F]{3,8}\b|\b(?:rgba?|hsla?|oklch)\s*\(/g;
const BN_PREFIX_RE = /(?:--bn-[a-z0-9-]+\s*:|var\(\s*--bn-[a-z0-9-]+)/gi;
const INLINE_STYLE_ATTR_RE = /\bstyle\s*=\s*["'`]/gi;
const STYLE_TAG_RE = /<style\b/gi;
const IMPERATIVE_STYLE_RE = /\.style\.cssText\s*=|\bsetAttribute\s*\(\s*["'`]style["'`]/g;
const ROOT_BLOCK_RE = /(?::root|\[data-theme[^\]]*\])\s*\{[^}]*\}/gi;
const ROOT_BRAND_DECL_RE = /--(?:color-tint(?:-[a-z-]+)?|brand(?:-[a-z-]+)?|accent(?:-[a-z-]+)?)\s*:/gi;
const JS_EXTS = new Set(['.js', '.mjs', '.ts', '.tsx']);
const REGEX_PRECEDING_KEYWORDS = new Set(['return', 'throw', 'case', 'in', 'of', 'typeof', 'void', 'delete', 'new', 'else', 'do', 'yield', 'await']);

const EXCLUDED_DIRS = new Set(['node_modules', 'dist', '.wrangler', 'build', 'tests', '__tests__', 'pm']);
const EXCLUDED_PREFIXES = ['apps/basenative-framework/', 'apps/pendingbusiness-app/'];
const BRAND_GENERATED_RE = /(?:^|\/)brand\/(?:brand\.[^/]+\.(?:css|json)|assets\.generated\.js)$/;

function countMatches(re, text) {
  re.lastIndex = 0;
  let count = 0;
  while (re.exec(text) !== null) count += 1;
  return count;
}

function stripJsComments(text) {
  let out = '';
  let i = 0;
  const len = text.length;
  let canStartRegex = true;
  let word = '';
  const flushWord = () => {
    if (!word) return;
    canStartRegex = REGEX_PRECEDING_KEYWORDS.has(word);
    word = '';
  };

  while (i < len) {
    const ch = text[i];
    const next = text[i + 1];

    // String / template literals
    if (ch === "'" || ch === '"' || ch === '`') {
      flushWord();
      const quote = ch;
      out += ch;
      i += 1;
      while (i < len) {
        const c = text[i];
        out += c;
        if (c === '\\' && i + 1 < len) {
          out += text[i + 1];
          i += 2;
          continue;
        }
        if (c === quote) {
          i += 1;
          break;
        }
        i += 1;
      }
      canStartRegex = false;
      continue;
    }

    // Line comment
    if (ch === '/' && next === '/') {
      flushWord();
      i += 2;
      while (i < len && text[i] !== '\n') i += 1;
      continue;
    }

    // Block comment
    if (ch === '/' && next === '*') {
      flushWord();
      i += 2;
      while (i < len && !(text[i] === '*' && text[i + 1] === '/')) {
        if (text[i] === '\n') out += '\n';
        i += 1;
      }
      i += 2;
      continue;
    }

    // Regex literal
    if (ch === '/' && canStartRegex) {
      flushWord();
      out += ch;
      i += 1;
      let inClass = false;
      while (i < len) {
        const c = text[i];
        out += c;
        if (c === '\\' && i + 1 < len) {
          out += text[i + 1];
          i += 2;
          continue;
        }
        if (c === '[') inClass = true;
        else if (c === ']') inClass = false;
        else if (c === '/' && !inClass) {
          i += 1;
          break;
        } else if (c === '\n') {
          i += 1;
          break;
        }
        i += 1;
      }
      canStartRegex = false;
      continue;
    }

    out += ch;
    if (/[A-Za-z0-9_$]/.test(ch)) {
      word += ch;
    } else {
      if (word) flushWord();
      if (!/\s/.test(ch)) {
        canStartRegex = '([{:;,=!&|?+-*%^~<>'.includes(ch);
      }
    }
    i += 1;
  }
  return out;
}

function stripComments(ext, text) {
  if (ext === '.css') return text.replace(/\/\*[\s\S]*?\*\//g, '');
  if (ext === '.html') {
    return text
      .replace(/<!--[\s\S]*?-->/g, '')
      .replace(/(<style\b[^>]*>)([\s\S]*?)(<\/style>)/gi, (_, open, body, close) =>
        open + body.replace(/\/\*[\s\S]*?\*\//g, '') + close,
      );
  }
  if (JS_EXTS.has(ext)) return stripJsComments(text);
  return text;
}

export function isExcluded(relPath) {
  const p = String(relPath).replace(/\\/g, '/').replace(/^\.\//, '');
  for (const prefix of EXCLUDED_PREFIXES) {
    if (p.startsWith(prefix) || p === prefix.slice(0, -1)) return true;
  }
  const parts = p.split('/');
  for (let i = 0; i < parts.length - 1; i += 1) {
    if (EXCLUDED_DIRS.has(parts[i])) return true;
  }
  if (/\.test\.[^/]+$/.test(p)) return true;
  if (/\.spec\.[^/]+$/.test(p)) return true;
  if (BRAND_GENERATED_RE.test(p)) return true;
  return false;
}

export function scanText(filePath, content) {
  const ext = extname(filePath).toLowerCase();
  const cleaned = stripComments(ext, String(content));
  const hex = countMatches(HEX_RE, cleaned);
  const bnPrefix = countMatches(BN_PREFIX_RE, cleaned);
  const inlineStyle = INLINE_STYLE_EXTS.has(ext)
    ? countMatches(INLINE_STYLE_ATTR_RE, cleaned)
      + countMatches(STYLE_TAG_RE, cleaned)
      + countMatches(IMPERATIVE_STYLE_RE, cleaned)
    : 0;

  let rootBrandOverride = 0;
  ROOT_BLOCK_RE.lastIndex = 0;
  let m;
  while ((m = ROOT_BLOCK_RE.exec(cleaned)) !== null) {
    rootBrandOverride += countMatches(ROOT_BRAND_DECL_RE, m[0]);
  }

  return { hex, bnPrefix, inlineStyle, rootBrandOverride };
}

function hasAnyViolationCount(counts) {
  return METRICS.some((m) => (counts[m] ?? 0) > 0);
}

function walkApps(absDir, relPrefix, out) {
  let entries;
  try {
    entries = readdirSync(absDir, { withFileTypes: true });
  } catch {
    return;
  }
  entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  for (const entry of entries) {
    const rel = relPrefix ? `${relPrefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      if (EXCLUDED_DIRS.has(entry.name)) continue;
      if (EXCLUDED_PREFIXES.includes(`${rel}/`)) continue;
      walkApps(join(absDir, entry.name), rel, out);
    } else if (entry.isFile()) {
      const ext = extname(entry.name).toLowerCase();
      if (!SCANNED_EXTS.has(ext)) continue;
      if (isExcluded(rel)) continue;
      out.push(rel);
    }
  }
}

export function scanRepo(root) {
  const files = [];
  const appsDir = join(root, 'apps');
  if (existsSync(appsDir)) {
    walkApps(appsDir, 'apps', files);
  }
  files.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));

  const results = {};
  for (const rel of files) {
    let content;
    try {
      content = readFileSync(join(root, rel), 'utf8');
    } catch {
      continue;
    }
    const counts = scanText(rel, content);
    if (hasAnyViolationCount(counts)) {
      results[rel] = counts;
    }
  }
  return { filesScanned: files.length, results };
}

export function checkAgainstBaseline(results, baseline) {
  const violations = [];
  const files = Object.keys(results).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  for (const file of files) {
    const actualCounts = results[file];
    const baseCounts = baseline?.[file] ?? {};
    for (const metric of METRICS) {
      const actual = actualCounts[metric] ?? 0;
      const base = baseCounts[metric] ?? 0;
      if (actual > base) {
        violations.push(
          `FAIL [brand-ui-guard] ${file}: ${metric} count ${actual} exceeds baseline ${base} (+${actual - base}). Use canonical BaseNative tokens (--color-*) from brand.<domain>.css. See docs/adr/0011-basenative-unification-zero-custom-ui.md.`,
        );
      }
    }
  }
  return violations;
}

function serializeBaseline(results) {
  const sorted = {};
  for (const file of Object.keys(results).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))) {
    const c = results[file];
    sorted[file] = {
      hex: c.hex ?? 0,
      bnPrefix: c.bnPrefix ?? 0,
      inlineStyle: c.inlineStyle ?? 0,
      rootBrandOverride: c.rootBrandOverride ?? 0,
    };
  }
  return `${JSON.stringify(sorted, null, 2)}\n`;
}

export function sumTotals(map) {
  const totals = { hex: 0, bnPrefix: 0, inlineStyle: 0, rootBrandOverride: 0 };
  for (const counts of Object.values(map ?? {})) {
    for (const metric of METRICS) totals[metric] += counts?.[metric] ?? 0;
  }
  return totals;
}

export function findStaleBaseline(results, baseline) {
  const stale = [];
  const files = Object.keys(baseline ?? {}).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  for (const file of files) {
    const baseCounts = baseline[file] ?? {};
    const actualCounts = results?.[file] ?? {};
    for (const metric of METRICS) {
      const base = baseCounts[metric] ?? 0;
      const actual = actualCounts[metric] ?? 0;
      if (actual < base) {
        stale.push(`${file}: ${metric} baseline ${base} can drop to ${actual} (-${base - actual})`);
      }
    }
  }
  return stale;
}

function main() {
  const args = process.argv.slice(2);
  let root = process.cwd();
  const ri = args.indexOf('--root');
  if (ri >= 0 && args[ri + 1]) root = resolve(args[ri + 1]);
  const updateBaseline = args.includes('--update-baseline');
  const checkStale = args.includes('--check-stale');
  const baselinePath = join(root, BASELINE_REL_PATH);

  const { filesScanned, results } = scanRepo(root);
  const baselineFiles = Object.keys(results).length;

  if (updateBaseline) {
    writeFileSync(baselinePath, serializeBaseline(results), 'utf8');
    const t = sumTotals(results);
    console.log(
      `brand-ui-guard: updated baseline (${filesScanned} files scanned, ${baselineFiles} baseline files; hex=${t.hex} bnPrefix=${t.bnPrefix} inlineStyle=${t.inlineStyle} rootBrandOverride=${t.rootBrandOverride})`,
    );
    return;
  }

  let baseline = {};
  if (existsSync(baselinePath)) {
    baseline = JSON.parse(readFileSync(baselinePath, 'utf8'));
  }
  const baselineCount = Object.keys(baseline).length;
  const violations = checkAgainstBaseline(results, baseline);
  if (violations.length > 0) {
    for (const v of violations) console.error(v);
    process.exit(1);
  }
  const stale = findStaleBaseline(results, baseline);
  if (checkStale && stale.length > 0) {
    for (const s of stale) console.error(`STALE [brand-ui-guard] ${s}`);
    process.exit(1);
  }
  const t = sumTotals(results);
  console.log(
    `brand-ui-guard: ok (${filesScanned} files scanned, ${baselineCount} baseline files; hex=${t.hex} bnPrefix=${t.bnPrefix} inlineStyle=${t.inlineStyle} rootBrandOverride=${t.rootBrandOverride})`,
  );
}

function isMainModule() {
  if (!process.argv[1]) return false;
  const selfPath = resolve(fileURLToPath(import.meta.url));
  const argPath = resolve(process.argv[1]);
  if (process.platform === 'win32') {
    return selfPath.toLowerCase() === argPath.toLowerCase();
  }
  return selfPath === argPath || import.meta.url === pathToFileURL(argPath).href;
}

if (import.meta.main || isMainModule()) main();
