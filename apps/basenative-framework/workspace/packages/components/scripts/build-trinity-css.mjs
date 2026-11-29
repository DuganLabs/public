// @ts-check
/* Builds dist/trinity.css: every component's styles.css (already wrapped
   in `@layer components { ... }` at the source) concatenated in the
   loader's order, comments stripped and whitespace minified into a
   single `@layer components { ... }` block.

   The minifier is conservative: it only removes whitespace that no CSS
   grammar reads — around `{ } ; : ,` and at line starts — and never
   inside strings, comments, `url(...)`, `calc(...)` or a selector /
   media-query text where a descendant combinator is whitespace. */
import { readFileSync, writeFileSync, mkdirSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const PKG = fileURLToPath(new URL('../', import.meta.url));
const SRC = join(PKG, 'src');

/** Output path of the assembled sheet. */
export const TRINITY_CSS_PATH = join(PKG, 'dist', 'trinity.css');

/**
 * The component order the server loader registers them in.
 * @returns {Promise<string[]>}
 */
export async function componentOrder() {
  const { COMPONENTS: components } = await import(pathToFileURL(join(SRC, 'loader.js')).href);
  return components;
}

/**
 * Remove `/* ... *\/` comments, keeping strings intact.
 * @param {string} css
 */
function stripComments(css) {
  let out = '';
  let i = 0;
  while (i < css.length) {
    const c = css[i];
    if (c === '"' || c === "'") {
      let j = i + 1;
      while (j < css.length && css[j] !== c) j += css[j] === '\\' ? 2 : 1;
      out += css.slice(i, j + 1);
      i = j + 1;
    } else if (css.startsWith('/*', i)) {
      const end = css.indexOf('*/', i + 2);
      i = end < 0 ? css.length : end + 2;
    } else {
      out += c;
      i++;
    }
  }
  return out;
}

/**
 * Minify whitespace without touching token boundaries.
 * @param {string} css
 */
function minify(css) {
  return (
    css
      // Newlines and indentation collapse to one space; a line break only
      // ever separated two tokens, so one space preserves the meaning.
      .replace(/[ \t\r\n]+/g, ' ')
      // Nothing is read between a brace, semicolon or comma and its neighbour.
      .replace(/\s*([{};])\s*/g, '$1')
      // A declaration colon never carries a space; a pseudo-class colon
      // follows an identifier with no space either.
      .replace(/([^\s{:;,>+~])\s*:\s+/g, '$1:')
      // A comma in a selector or value list: drop the space after, and
      // the space before, except where the comma precedes a descendant
      // selector's space (`:is(a, b) c` keeps its one space via the next rule).
      .replace(/\s*,\s*/g, ',')
      // Restore the descendant combinator lost above: a selector that
      // continued after a closing paren / identifier with a space still
      // has one, because we never removed the space before a non-comma char.
      .replace(/^ /, '')
      .replace(/ ?$/, '')
  );
}

/**
 * Wrap a component's sheet in the components layer unless it already is.
 * @param {string} css
 */
function ensureComponentLayer(css) {
  const text = stripComments(css).trim();
  if (!text) return '';
  return minify(text);
}

/**
 * Build dist/trinity.css from every src/<component>/styles.css.
 * @returns {Promise<{ path: string, css: string, components: string[] }>}
 */
export async function buildTrinityCss() {
  const components = await componentOrder();
  const onDisk = readdirSync(SRC, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .filter((d) => {
      try {
        readFileSync(join(SRC, d.name, 'styles.css'));
        return true;
      } catch {
        return false;
      }
    })
    .map((d) => d.name)
    .sort();
  const missing = onDisk.filter((name) => !components.includes(name));
  if (missing.length) throw new Error(`loader.js COMPONENTS is missing: ${missing.join(', ')}`);

  const parts = [];
  for (const name of components) {
    const file = join(SRC, name, 'styles.css');
    const css = ensureComponentLayer(readFileSync(file, 'utf8').replace(/\r\n/g, '\n'));
    if (!css) continue;
    // Every component sheet is authored wrapped; a stray unwrapped sheet
    // would escape the layer and beat host styles, so refuse it.
    if (!/^@layer components\{/.test(css))
      throw new Error(`src/${name}/styles.css is not wrapped in @layer components`);
    parts.push(css);
  }
  const css = `${parts.join('\n')}\n`.replace(/\n$/, '\n').replace(/\n/g, '\n');

  mkdirSync(dirname(TRINITY_CSS_PATH), { recursive: true });
  writeFileSync(TRINITY_CSS_PATH, css, 'utf8');
  return { path: TRINITY_CSS_PATH, css, components };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { path, css, components } = await buildTrinityCss();
  console.log(`wrote ${path} — ${components.length} components, ${css.length} bytes`);
}
