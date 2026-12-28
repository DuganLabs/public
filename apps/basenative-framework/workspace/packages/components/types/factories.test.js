import assert from 'node:assert/strict';
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { test } from 'node:test';
import ts from 'typescript';
import { trinityCopy, trinityDemos } from '../../../examples/express/trinity-catalog.js';
import { render } from '../../server/src/render.js';
import { hero, loadRegistry, multiselect, renderComponent } from '@basenative/components';
import { COMPONENTS, identifier } from '../scripts/build-catalog.mjs';
import { factoryTypes } from '../scripts/build-factory-types.mjs';

test('the public factory input declarations match the JSDoc sources', () => {
  const { current, expected } = factoryTypes();
  assert.ok(current === expected, 'Run node packages/components/scripts/build-factory-types.mjs');
});

test('the standalone search inputs and composed controls each have one native label', async () => {
  const { renderComponentPage } = await import('../../../examples/express/page.js');
  for (const [slug, id, label] of [
    ['input', 'demo-email', 'Email'],
    ['input', 'demo-search', 'Search'],
    ['combobox', 'demo-combo', 'County'],
    ['multiselect', 'demo-trades', 'Trades'],
    ['command-palette', 'demo-palette-search', 'Search commands'],
  ]) {
    const page = renderComponentPage(slug);
    assert.equal(page.split(' id="' + id + '"').length, 2, id);
    assert.equal(page.split(' for="' + id + '"').length, 2, id);
    assert.ok(page.includes('<label for="' + id + '">' + label + '</label>'), id);
    assert.match(page, new RegExp('<input [^>]*id="' + id + '"'));
  }
});

test('hero headings and multiselect chips honor their alternative inputs at runtime', () => {
  const registry = loadRegistry();
  const titleHtml = '<em>Rendered</em>';
  for (const props of [{ titleHtml }, { titleHtml, title: 'Fallback' }]) {
    const { html } = renderComponent(registry, render, 'hero', props);
    assert.ok(html.includes(titleHtml));
    assert.ok(!html.includes('Fallback'));
  }
  assert.throws(() => hero.create({}), /title.*required/);
  const option = { value: 'a', label: 'First', dismissHtml: '<button>Remove first</button>' };
  const plain = { value: 'b', label: 'Second' };
  const picker = multiselect.create({ id: 'pick', label: 'Pick', inputHtml: '<input>', options: [option, plain] });
  picker.toggle(option);
  picker.toggle(plain);
  assert.deepEqual(picker.selected(), [option, { ...plain, dismissHtml: '' }]);
});

// Re-check real compositions as inline literals so excess-property checks
// reach nested options as well. A closure over the demo's template cannot
// be serialized. Verify its output and pass its typed equivalent instead.
function demoCalls() {
  const registry = loadRegistry();
  const calls = [];
  for (const slug of COMPONENTS) {
    trinityDemos[slug]((name, props) => {
      const { labelFor, ...fields } = props;
      let input = JSON.stringify(fields, (_key, value) => {
        assert.notEqual(typeof value, 'function', 'Check callback in ' + name);
        return value;
      });
      if (labelFor) {
        assert.equal(name, 'virtualizer');
        assert.equal(typeof labelFor(0), 'string');
        input = input.slice(0, -1) + ', labelFor: (index: number) => String(index)}';
      }
      calls.push('api.' + identifier(name) + '.create(' + input + ');');
      return renderComponent(registry, render, name, props).html;
    });
  }
  return calls;
}

// Compile each catalog call with typed application inputs. The rendered slots
// inside nested items are supplied separately by the application.
function calls(slug) {
  const name = identifier(slug);
  const usage = trinityCopy[slug].usage;
  const snippet = ts.createSourceFile('usage.ts', usage, ts.ScriptTarget.Latest);
  const props = snippet.statements[0].expression.arguments[0].properties;
  const inputs = props.filter(ts.isShorthandPropertyAssignment).map(p => p.name.text);
  return `
import D_${name}, { ${name} as A_${name}, create as C_${name} } from '@basenative/components/${slug}';
type F_${name} = api.FactoryInputs.Factories['${name}'];
type P_${name} = NonNullable<Parameters<F_${name}>[0]>;
type Checks_${name} = [
  Assert<Equal<typeof api.${name}.create, F_${name}>>,
  Assert<Equal<typeof C_${name}, F_${name}>>,
  Assert<Equal<typeof A_${name}.create, F_${name}>>,
  Assert<Equal<typeof D_${name}.create, F_${name}>>
];
const generic_${name}: api.ComponentDef = api.${name};
function sample_${name}({${inputs.join(', ')}}: Required<P_${name}>, props: P_${name}) {
  const create = C_${name};
  ${usage};
  api.${name}.create(props);
  A_${name}.create(props);
  D_${name}.create(props);
  // @ts-expect-error unknown fields must not be accepted
  create({ ...props, madeUpInput: true });
}`;
}

const consumer = `
import * as api from '@basenative/components';
import type { FactoryInputs } from '@basenative/components';
import { bindFieldValidation, reportField } from '@basenative/components/field';
import { applyTheme, THEME_MODES } from '@basenative/components/theme-toggle';
import { createToaster, type ToastItem } from '@basenative/components/toast';
import { bindSpacerCounts } from '@basenative/components/virtualizer';
type Assert<T extends true> = T;
type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends (<T>() => T extends B ? 1 : 2) ? true : false;
declare const trailingHtml: string, dismissHtml: string, childrenHtml: string, cardsHtml: string[];
${COMPONENTS.map(calls).join('\n')}

const save: FactoryInputs.ButtonProps = {label:'Save', type:'submit', onActivate: event => event.preventDefault()};
api.button.create(save);
api.field.create({label:'Email', controlId:'email', controlHtml:'<input>', variant:'inline'});
api.multiselect.create({id:'pick', label:'Pick', inputHtml:'<input>', variant:'multiselect'});
api.commandPalette.create({id:'go', label:'Commands', searchHtml:'<input>', emptyText:'No results'});
api.tabs.create({id:'job', label:'Job', tabs:[{value:'a', label:'Overview', panelHtml:'<p>Ready</p>'}]});
api.divider.create();
api.input.create();
api.progress.create();
api.skeleton.create();
api.spinner.create();
api.textarea.create();
api.themeToggle.create();
api.registry.registerComponent({name:api.button.name, root:api.button.root, create:api.button.create});
bindFieldValidation(document);
reportField(document.createElement('input'));
applyTheme(THEME_MODES[0]!, document.documentElement);
const toast: ToastItem = {message:'Saved', id:'last', duration:10};
createToaster().push(toast);
bindSpacerCounts(document.createElement('ol'), {
  id: () => 'rows', spacerStartCount: () => 3, spacerEndCount: () => 5,
})?.dispose();
api.hero.create({titleHtml:'<em>Ready</em>'});
api.hero.create({title:'Fallback', titleHtml:'<em>Ready</em>'});

// @ts-expect-error a hero needs a text or HTML heading
api.hero.create({eyebrow:'No heading'});
// @ts-expect-error spacer counts are numbers
bindSpacerCounts(document.body, {id: () => 'rows', spacerStartCount: () => '3', spacerEndCount: () => 5});
// @ts-expect-error rendered dismiss controls must be strings
api.multiselect.create({id:'pick', label:'Pick', inputHtml:'<input>', options:[{value:'a', label:'A', dismissHtml:5}]});
// @ts-expect-error required factory argument
api.button.create();
// @ts-expect-error required label
D_button.create({});
// @ts-expect-error unknown button size
A_button.create({label:'Save', size:'huge'});
// @ts-expect-error incorrect callback argument
C_button({label:'Save', onActivate:(event: string) => {}});
// @ts-expect-error missing panelHtml on the nested item
api.tabs.create({id:'job', label:'Job', tabs:[{value:'a', label:'Overview'}]});
// @ts-expect-error this HTML attribute is not a factory input
api.multiselect.create({id:'pick', label:'Pick', inputHtml:'<input>', 'data-variant':'multiselect'});
// @ts-expect-error runtime registry entries are not statically known
api.registry.getComponent('button').create({label:'Save'});
// @ts-expect-error keep inferred implementation details opaque
api.button.create({label:'Save'}).activate();
`;

// Exercise real package exports without access to the workspace JS or its
// dependencies. A subpath-only library must also be able to emit declarations.
test('strict NodeNext and Bundler consumers can call and re-export every public factory', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'bn-factories-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  for (const name of ['components', 'runtime']) {
    const dest = join(dir, 'node_modules', '@basenative', name);
    mkdirSync(dest, { recursive: true });
    const src = new URL('../../' + name + '/', import.meta.url);
    cpSync(new URL('package.json', src), join(dest, 'package.json'));
    cpSync(new URL('types/', src), join(dest, 'types'), {
      recursive: true, filter: path => !path.endsWith('.js'),
    });
  }
  writeFileSync(join(dir, 'package.json'), '{"type":"module","private":true}');
  const entry = join(dir, 'consumer.ts');
  const library = join(dir, 'library.ts');
  const examples = demoCalls();
  t.diagnostic(examples.length + ' component calls across ' + COMPONENTS.length + ' demos');
  const names = [];
  for (const slug of COMPONENTS) {
    const specifier = '@basenative/components/' + slug;
    const keys = Object.keys(await import(specifier)).map(key => JSON.stringify(key)).join(' | ');
    names.push(`type Exports_${identifier(slug)} = Assert<Equal<keyof typeof import('${specifier}'), ${keys}>>;`);
  }
  writeFileSync(entry, [consumer, ...examples, ...names].join('\n'));
  writeFileSync(library, COMPONENTS.map(slug => {
    const name = identifier(slug);
    return `import {create as ${name}} from '@basenative/components/${slug}'; export const make_${name} = ${name};`;
  }).join('\n'));
  for (const [module, moduleResolution] of [
    [ts.ModuleKind.NodeNext, ts.ModuleResolutionKind.NodeNext],
    [ts.ModuleKind.ESNext, ts.ModuleResolutionKind.Bundler],
  ]) {
    const program = ts.createProgram([entry, library], {
      module, moduleResolution, target: ts.ScriptTarget.ES2022,
      lib: ['lib.es2022.d.ts', 'lib.dom.d.ts', 'lib.dom.iterable.d.ts'],
      strict: true, noUncheckedIndexedAccess: true, exactOptionalPropertyTypes: true,
      types: [], skipLibCheck: false, allowJs: false, declaration: true, emitDeclarationOnly: true,
    });
    let declarations;
    const result = program.emit(undefined, (file, text) => {
      if (basename(file) === 'library.d.ts') declarations = text;
    });
    const diagnostics = [...ts.getPreEmitDiagnostics(program), ...result.diagnostics];
    assert.equal(diagnostics.length, 0, ts.formatDiagnostics(diagnostics, ts.createCompilerHost(program.getCompilerOptions())));
    assert.doesNotMatch(declarations, /node_modules|\.\.\//);
    assert.equal(declarations.match(/export declare const make_/g).length, COMPONENTS.length);
  }
});
