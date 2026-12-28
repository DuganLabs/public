import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import * as components from './src/index.js';
import { render } from '../server/src/render.js';
import { reference, factoryCatalog, factoryCatalogPath, hasPublicDocsKit } from './scripts/build-reference.mjs';
import { identifier } from './scripts/build-catalog.mjs';

const { loadRegistry, renderComponent } = components;
const read = file => readFileSync(new URL(file, import.meta.url), 'utf8').replaceAll('\r\n', '\n');
const blocks = text => [...text.matchAll(/```js\n([\s\S]*?)\n```/g)].map(match => match[1]);

test('each documented factory matches the registered component and typed export', async () => {
  const { current, expected } = reference();
  assert.ok(current === expected, 'Run node packages/components/scripts/build-reference.mjs');
  const publicCatalog = factoryCatalog();
  assert.equal(publicCatalog.length, 52);
  if (hasPublicDocsKit) assert.deepEqual(JSON.parse(readFileSync(factoryCatalogPath, 'utf8')), publicCatalog,
    'Regenerate public factory metadata with the same reference generator');
  const manifest = JSON.parse(read('package.json'));
  const registry = loadRegistry();
  for (const name of registry.listComponents()) {
    const entry = manifest.exports['./' + name];
    const module = await import(entry.default);
    assert.ok(read(entry.types).includes('create'), name);
    assert.equal(components[identifier(name)].create, module.create);
    assert.equal(registry.getComponent(name).create, module.create);
    assert.ok(current.includes('`@basenative/components/' + name + '` · `' + identifier(name) + '.create(props)`'));
  }
});

// Compare both examples with the code we execute. Never evaluate Markdown.
function examples() {
  const registry = loadRegistry();
  const { html, viewModel } = renderComponent(registry, render, 'button', {
    label: 'Save draft',
    type: 'submit',
    variant: 'primary',
  });
  const input = renderComponent(registry, render, 'input', {
    id: 'contact-email', name: 'email', type: 'email', required: true,
  });
  const field = renderComponent(registry, render, 'field', {
    controlId: 'contact-email', label: 'Email', controlHtml: input.html, required: true,
  });
  return { html, viewModel, field };
}

test('the package README and the API show the tested button and field examples', () => {
  const [button, field] = blocks(read('../../docs/api/components.md'));
  assert.equal(blocks(read('README.md'))[0], button);
  const start = read('../../docs/getting-started.md').split('## Components\n')[1].split('## Browser Support')[0];
  assert.deepEqual(blocks(start), [button, field, "import '@basenative/components/css';"]);
  const css = JSON.parse(read('package.json')).exports['./css'];
  assert.ok(read(css).trim());
  const imports = "import { loadRegistry, renderComponent } from '@basenative/components';\n" +
    "import { render } from '@basenative/server';\n\n";
  const code = examples.toString().replaceAll('\r\n', '\n').split('\n').slice(1, -2)
    .map(line => line.slice(2)).join('\n');
  assert.equal(button + '\n' + field, imports + code);
  const result = examples();
  assert.match(result.html, /<button [^>]*type="submit"[^>]*>Save draft<\/button>/);
  assert.equal(result.viewModel.variant(), 'primary');
  assert.match(result.field.html, /<label [^>]*for="contact-email"/);
  assert.match(result.field.html, /<input [^>]*id="contact-email"/);
  assert.match(result.field.html, /<input [^>]*required/);
});

function performanceExamples() {
  const registry = loadRegistry();
  const list = renderComponent(registry, render, 'virtualizer', {
    id: 'results', total: 100_000, rowHeight: 44, viewportRows: 8, overscan: 2,
    labelFor: index => 'Result ' + (index + 1),
  });
  const grid = renderComponent(registry, render, 'datagrid', {
    caption: 'Results 1 to 2',
    columns: [{ key: 'name', label: 'Name' }],
    rows: [{ cells: ['First result'] }, { cells: ['Second result'] }],
  });
  return { list, grid };
}

test('the performance guide shows a bounded list and a separate grid page', () => {
  const section = read('../../docs/guides/performance.md').split('## Virtual Scrolling\n')[1].split('## SSR Streaming')[0];
  const imports = "import { loadRegistry, renderComponent } from '@basenative/components';\n" +
    "import { render } from '@basenative/server';\n\n";
  const code = performanceExamples.toString().replaceAll('\r\n', '\n').split('\n').slice(1, -2)
    .map(line => line.slice(2)).join('\n');
  assert.equal(blocks(section).join('\n'), imports + code);
  const { list, grid } = performanceExamples();
  assert.equal(list.html.match(/<li\b/g)?.length, 14);
  assert.equal(list.html.match(/Result \d+/g)?.length, 12);
  list.viewModel.setScrollTop(440);
  assert.equal(list.viewModel.startIndex(), 8);
  assert.equal(list.viewModel.endIndex(), 20);
  assert.equal(list.viewModel.spacerEndCount(), 99980);
  assert.match(grid.html, /<caption>Results 1 to 2<\/caption>/);
  assert.equal(grid.html.match(/<td\b/g)?.length, 2);
});
