// Project only the JSDoc factory inputs into the public root declaration.
// Inferred JS return types include internal helpers. Keep those opaque.
// A public namespace lets a downstream package re-export a factory without
// its inferred declaration referring to an unexported file in this package.
import { readFileSync, writeFileSync } from 'node:fs';
import { normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { COMPONENTS, identifier } from './build-catalog.mjs';

const index = new URL('../types/index.d.ts', import.meta.url);
const start = '// BEGIN generated factory inputs (scripts/build-factory-types.mjs)';
const end = '// END generated factory inputs';
const source = name => fileURLToPath(new URL('../src/' + name + '/index.js', import.meta.url));

function declarations(names) {
  const loader = fileURLToPath(new URL('../src/loader.js', import.meta.url));
  const program = ts.createProgram([...names.map(source), loader], {
    allowJs: true,
    checkJs: true,
    declaration: true,
    emitDeclarationOnly: true,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    target: ts.ScriptTarget.ES2022,
    strict: true,
    types: [],
    newLine: ts.NewLineKind.LineFeed,
    removeComments: true,
  });
  const diagnostics = ts.getPreEmitDiagnostics(program);
  if (diagnostics.length) {
    const host = ts.createCompilerHost(program.getCompilerOptions());
    throw new Error(ts.formatDiagnostics(diagnostics, host));
  }
  const files = new Map();
  const result = program.emit(undefined, (file, text, _bom, _error, sources) => {
    if (sources?.length === 1) files.set(normalize(sources[0].fileName), text);
  });
  if (result.emitSkipped || result.diagnostics.length) {
    throw new Error('Declaration emit failed: ' + result.diagnostics.map(d =>
      ts.flattenDiagnosticMessageText(d.messageText, '\n')).join('\n'));
  }
  return files;
}

function factoryInputs() {
  const names = [...COMPONENTS].sort();
  const files = declarations(names);
  const aliases = new Map();
  const signatures = [];
  for (const name of names) {
    const text = files.get(source(name));
    if (!text) throw new Error('Missing declaration for ' + name);
    const file = ts.createSourceFile(name + '.d.ts', text, ts.ScriptTarget.Latest);
    const types = file.statements.filter(ts.isTypeAliasDeclaration);
    const create = file.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === 'create');
    const props = create?.parameters[0];
    if (create?.parameters.length !== 1 || !props.type || !ts.isTypeReferenceNode(props.type) ||
        !types.some(type => type.name.text === props.type.getText(file))) {
      throw new Error('Expected one locally declared factory input for ' + name);
    }
    for (const type of types) {
      if (aliases.has(type.name.text)) throw new Error('Duplicate factory type ' + type.name.text);
      aliases.set(type.name.text, type.getText(file).replace(/^/gm, '  '));
    }
    signatures.push('    ' + identifier(name) + ': (' + props.getText(file) + ') => unknown;');
  }
  return [
    'export declare namespace FactoryInputs {',
    ...aliases.values(),
    '  export interface Factories {',
    ...signatures,
    '  }',
    '}',
  ].join('\n');
}

export function factoryTypes() {
  const current = readFileSync(index, 'utf8').replaceAll('\r\n', '\n');
  const before = current.split(start);
  const after = current.split(end);
  if (before.length !== 2 || after.length !== 2 || current.indexOf(start) >= current.indexOf(end)) {
    throw new Error('Expected one factory input block in types/index.d.ts');
  }
  const expected = [before[0] + start, factoryInputs(), end + after[1]].join('\n');
  return { current, expected };
}

if (import.meta.main) {
  const { current, expected } = factoryTypes();
  if (process.argv.includes('--check')) {
    if (current !== expected) throw new Error('Run node packages/components/scripts/build-factory-types.mjs');
  } else {
    writeFileSync(index, expected);
  }
}
