/* Verifies that every @basenative/components module can be imported in an
 * esbuild-bundled Cloudflare Worker / Pages Function where `import.meta.url`
 * is `undefined`. Without a guard on top-level `new URL(..., import.meta.url)`,
 * module evaluation throws `TypeError: Invalid URL` at Worker startup. */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
import { build } from 'esbuild';

const srcDir = fileURLToPath(new URL('.', import.meta.url));
const componentDirs = readdirSync(srcDir, { withFileTypes: true })
  .filter((entry) => entry.isDirectory() && entry.name !== 'generated' && entry.name !== 'internal')
  .map((entry) => entry.name)
  .sort();

describe('workerd / esbuild bundle safety (import.meta.url === undefined)', () => {
  it('evaluates the root barrel and all 52 components without throwing when import.meta.url is undefined', async () => {
    assert.equal(componentDirs.length, 52, 'expected 52 component directories');

    const imports = componentDirs
      .map((dir, i) => `import * as c${i} from './${dir}/index.js';`)
      .join('\n');
    const exports = componentDirs
      .map((dir, i) => `  ${JSON.stringify(dir)}: c${i},`)
      .join('\n');

    const entrySource = [
      `import * as barrel from './index.js';`,
      imports,
      `export { barrel };`,
      `export const components = {`,
      exports,
      `};`,
    ].join('\n');

    const result = await build({
      stdin: {
        contents: entrySource,
        resolveDir: srcDir,
        sourcefile: 'workerd-entry.js',
        loader: 'js',
      },
      bundle: true,
      format: 'esm',
      platform: 'neutral',
      mainFields: ['module', 'main'],
      write: false,
      define: {
        'import.meta.url': 'undefined',
      },
    });

    const tempDir = mkdtempSync(path.join(tmpdir(), 'bn-workerd-bundle-'));
    try {
      const bundlePath = path.join(tempDir, 'bundle.mjs');
      writeFileSync(bundlePath, result.outputFiles[0].text, 'utf8');
      const mod = await import(pathToFileURL(bundlePath).href);

      assert.ok(mod.barrel.button, 'root barrel exports button');
      for (const dir of componentDirs) {
        const comp = mod.components[dir];
        assert.equal(
          comp.template,
          null,
          `${dir}.template should be null when import.meta.url is undefined`,
        );
        assert.equal(
          comp.styles,
          null,
          `${dir}.styles should be null when import.meta.url is undefined`,
        );
      }

      const vm = mod.components.button.create({ label: 'Play' });
      assert.equal(vm.label(), 'Play');
    } finally {
      rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it('still resolves template and styles to URL instances in standard ESM where import.meta.url is defined', async () => {
    const buttonMod = await import(pathToFileURL(path.join(srcDir, 'button/index.js')).href);
    assert.ok(buttonMod.template instanceof URL);
    assert.ok(buttonMod.styles instanceof URL);
    assert.ok(buttonMod.template.href.endsWith('/button/index.html'));
    assert.ok(buttonMod.styles.href.endsWith('/button/styles.css'));
  });
});
