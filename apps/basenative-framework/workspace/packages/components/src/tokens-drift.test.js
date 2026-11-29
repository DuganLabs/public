// The generated tokens.css must be byte-identical to a fresh render of the
// DTCG token source in tokens/, stay wrapped in @layer tokens, and stay under
// the 15 KB minified budget. If this fails, run:
//   node scripts/build-tokens.mjs
// and commit the result — never edit src/tokens.css by hand.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { buildTokensCss, TOKENS_CSS_PATH } from '../scripts/build-tokens.mjs';

const minifyCss = (css) =>
  css
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\s+/g, ' ')
    .replace(/\s*([{}:;,])\s*/g, '$1')
    .replace(/;}/g, '}')
    .trim();

test('tokens.css is in sync with the DTCG token source', async () => {
  const [generated, onDisk] = await Promise.all([
    buildTokensCss(),
    readFile(TOKENS_CSS_PATH, 'utf8'),
  ]);
  assert.equal(
    onDisk.replace(/\r\n/g, '\n'),
    generated,
    'src/tokens.css is stale: run node scripts/build-tokens.mjs',
  );
});

test('tokens.css is wrapped in @layer tokens and stays under 15 KB minified', async () => {
  const css = (await readFile(TOKENS_CSS_PATH, 'utf8')).replace(/\r\n/g, '\n');
  assert.match(css, /^\/\*\*[\s\S]*?\*\/\n@layer tokens \{/, 'tokens.css must be wrapped in @layer tokens');
  assert.ok(css.trimEnd().endsWith('}'), 'tokens.css must close @layer tokens');
  const minifiedBytes = Buffer.byteLength(minifyCss(css), 'utf8');
  assert.ok(
    minifiedBytes < 15 * 1024,
    `tokens.css minified size ${minifiedBytes} bytes exceeds 15 KB (${15 * 1024} bytes) budget`,
  );
});
