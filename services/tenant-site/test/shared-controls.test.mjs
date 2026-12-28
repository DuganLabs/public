import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { join, relative } from 'node:path';

const root = fileURLToPath(new URL('../../../', import.meta.url));
function* walk(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const child = join(dir, entry.name);
    if (entry.isDirectory()) yield* walk(child);
    else if (/\.(js|mjs|ts)$/.test(entry.name)) yield child;
  }
}

test('tenant server product routes use shared BaseNative select and disclosure rendering', () => {
  const offenders = [];
  // The BaseNative library owns literal native tags. Route and product modules
  // consume those renderers; a new local renderer is not an exception.
  for (const folder of ['services/tenant-site/src', 'libs/greenput/src']) {
    for (const file of walk(join(root, folder))) {
      const source = readFileSync(file, 'utf8');
      if (/<(?:select|details)(?:\s|>|\$)/i.test(source)) offenders.push(relative(root, file));
    }
  }
  assert.deepEqual(offenders, [], 'Use the BaseNative field or accordion renderer rather than raw product markup');
});
