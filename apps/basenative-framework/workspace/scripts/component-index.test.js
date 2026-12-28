import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import * as api from '../packages/components/src/index.js';
import { buildComponentIndex, MARKDOWN_TOKEN_BUDGET } from './component-index.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const dirPath = join(root, 'packages/components');
const pkg = JSON.parse(readFileSync(join(dirPath, 'package.json'), 'utf8'));
const allExports = [
  { name: 'renderComponent', file: 'packages/components/src/loader.js' },
  { name: 'renderLayoutGrid', file: 'packages/components/src/layout-grid.js' },
  { name: 'renderSkeleton', file: 'packages/components/src/skeleton.js' },
];
const { json, markdown } = buildComponentIndex({
  root,
  packages: [{ dirPath, pkg, allExports }],
  generatedOn: '2026-01-01',
});

test('every registry contract resolves to its public aggregate, subpath and source files', () => {
  const registry = api.loadRegistry();
  assert.equal(json.counts.registeredComponents, registry.listComponents().length);
  assert.deepEqual(json.registeredComponents.map((c) => c.name), registry.listComponents());
  for (const c of json.registeredComponents) {
    const def = registry.getComponent(c.name);
    assert.equal(c.kind, 'registry-component');
    assert.equal(c.package, pkg.name);
    assert.equal(c.subpath, pkg.name + '/' + c.name);
    assert.equal(api[c.aggregate].create, def.create);
    assert.equal(join(root, c.file), join(dirPath, pkg.exports['./' + c.name].default));
    assert.equal(join(root, c.types), join(dirPath, pkg.exports['./' + c.name].types));
    for (const path of [c.file, c.template, c.stylesheet, c.types]) assert.ok(existsSync(join(root, path)), path);
    assert.equal(c.emits.rootTag, def.root);
    assert.equal(c.emits.primaryContract, null);
    assert.deepEqual(c.emits.contracts, []);
    assert.ok(c.emits.dataAttributes.includes('variant'));
    assert.deepEqual(c.variants.variant.values, registry.listVariants(c.name));
    assert.ok(markdown.includes('`' + c.subpath + '`'));
    assert.ok(markdown.includes('`' + c.signature + '`'));
  }
});

test('registered variants cover computed names and non-default roots without inventing selectors', () => {
  const byName = new Map(json.registeredComponents.map((c) => [c.name, c]));
  assert.equal(byName.get('app-shell').aggregate, 'appShell');
  assert.equal(byName.get('button').emits.rootTag, 'button');
  assert.deepEqual(byName.get('button').emits.dataAttributes, ['size', 'state', 'variant']);
  assert.ok(byName.get('avatar').variants.variant.values.includes('tone-7'));
  assert.deepEqual(byName.get('datagrid').variants.variant.values, ['datagrid']);
});

test('retained renderers and custom elements stay separately addressable within the Markdown budget', () => {
  const ids = new Set(json.components.map((c) => c.id));
  assert.equal(json.counts.components, json.counts.renderFunctions + json.counts.customElements);
  assert.equal(json.counts.components, ids.size);
  assert.ok(json.counts.customElements > 0);
  for (const exp of allExports) assert.ok(ids.has(pkg.name + '#' + exp.name));
  for (const id of Object.values(json.contractIndex).flat()) assert.ok(ids.has(id));
  for (const c of json.registeredComponents) assert.ok(!ids.has(c.id));
  assert.ok(markdown.includes('## Registered components'));
  assert.ok(markdown.includes('## Retained exports'));
  assert.ok(Math.ceil(markdown.length / 4) <= MARKDOWN_TOKEN_BUDGET);
});
