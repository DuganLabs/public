import { bnAccordion } from './accordion.js';
// The reference comes from the same live registry as the compiler.
import { COMPOSITE_REGISTRY, PAGE_TEMPLATES } from './builder.js';
import { html } from './escape.js';
import { bnButton, bnField } from './components.js';
import { bnWorkspace, bnWorkspaceSection as section } from './catalog-workspace.js';
import { catalogExample, playground, sectionExample, usage } from './catalog-examples.js';
import { packageCatalog, packageReference } from './package-guides.js';
import { componentCatalog, componentReference } from './component-catalog.js';
import { catalogCode } from './catalog-code.js';

const registry = Object.values(COMPOSITE_REGISTRY);
const recipe = example => JSON.stringify(example, null, 2);
const exampleId = type => 'section-' + type;
const placement = 'Add each object with a type to a page’s sections array and give it a unique ID. Merge header and footer settings at the top level of the manifest.';
// Both the native disclosures and the plain-text guide use these concepts.
// Showing private form states is documentation only, never an action endpoint.
const workspaceStates = [
  ['Keyboard navigation', 'bnWorkspace', 'Press Tab and Enter on Skip to content to bypass the masthead.'],
  ['Choosing a workspace', 'bnWorkspaceDirectory', 'Supply only authorized links. The host checks access at each destination.'],
  ['Linking to sections', 'bnWorkspaceSection', 'Pass a unique fragment ID so the heading receives focus.'],
];
// Node resolves this workspace package from the file's directory. The
// framework tutorials use a different workspace and package namespace.
const prepare = 'Use Node.js 26.14.0 or later and pnpm 12.26.0. Install dependencies once at the DuganLabs repository root.';
const install = 'pnpm install --frozen-lockfile';
const save = 'Save the JavaScript at this path. The tenant site package provides @duganlabs/basenative.';
const file = 'services/tenant-site/first-page.mjs';
const run = 'Run from the repository root.';
const command = 'node ' + file;
const pathCode = text => html`<pre><code>${text.split('/').map((part, i) => i ? html`/<wbr>${part}` : part)}</code></pre>`;
const expected = 'Heading true\nFAQ true\nETag true';
const inspect = 'Add console.log(page.html) to inspect the rendered page.';
export const builderStarter = `import { validateSiteManifest, renderSitePage }
  from '@duganlabs/basenative'

function buildPage(brand) {
  const manifest = {
    schemaVersion: 1, siteId: 'example',
    siteName: 'Example', brand,
    pages: [{
      path: '/', template: 'LandingPage',
      meta: { title: 'Guide' },
      sections: [
        { id: 'intro', type: 'hero',
          props: { headline: 'Guide' } },
        { id: 'help', type: 'faq-accordion',
          props: { items: [{
            question: 'How do I start?',
            answer: 'Choose a page template.'
          }] } }
      ]
    }]
  }
  const check = validateSiteManifest(manifest)
  if (!check.valid) throw Error(check.errors.join(' '))
  return renderSitePage(manifest, '/')
}

const page = buildPage({
  mark: 'example',
  primary: '#003366',
  description: 'A guide to building a first page.'
})
console.log('Heading', page.html.includes('>Guide</h1>'))
console.log('FAQ', page.html.includes('How do I start?'))
console.log('ETag', Boolean(page.etag))`;

function playLink(type) {
  return '/playground?example=' + type;
}

export function builderReference(factories = []) {
  return [
    '# BaseNative site builder', '',
    '[Browse the section catalog](https://docs.basenative.com/#catalog)', '',
    '[Try the preset playground](https://docs.basenative.com/playground)', '',
    'These server-side helpers belong to @duganlabs/basenative in the DuganLabs workspace.',
    'Validate a schemaVersion 1 manifest with validateSiteManifest(manifest).',
    'renderSitePage(manifest, path, runtimeHooks) returns html, css, headers and etag.',
    'compileSiteManifest(manifest, runtimeHooks) renders the complete manifest.',
    'Use plain data for props. Do not embed scripts, styles or raw HTML.',
    'Trusted server code supplies runtime hooks. Authorization belongs to the host.',
    '', '## First page', '[Build a page](https://docs.basenative.com/#tutorial)',
    prepare, '```sh', install, '```', save, '`' + file + '`',
    '```js', builderStarter, '```', run, '```sh', command, '```',
    'Expected output', '```text', expected, '```', inspect,
    '', '## Templates', ...PAGE_TEMPLATES.map(name => '- ' + name),
    '', '## Registered sections', placement,
    ...registry.flatMap(c => [
      '', '### ' + c.id, '[Open the example](https://docs.basenative.com/#' + exampleId(c.id) + ')',
      c.description, usage[c.id],
      '```json', recipe(catalogExample(c.id)), '```',
      ...(playground[c.id] ? ['[Try the presets](https://docs.basenative.com' + playLink(c.id) + ')'] : []),
    ]),
    ...packageReference(),
    ...componentReference(factories),
    '', '## Application patterns',
    '- bnWorkspace({manifest, nonce, siteIcons: true, title, content, sidebar}) renders a noindex document by default.',
    '- bnWorkspaceSection(title, content, {target}) groups content under a semantic heading. The optional target is a unique fragment ID.',
    '- The host owns authorization, action processing, persistence and deployment. The catalog contains synthetic examples, not site data.',
    '', '## Workspace controls',
    ...workspaceStates.map(([title, helper, detail]) => '- ' + title + ' (' + helper + '). ' + detail),
  ].join('\n') + '\n';
}

const componentLink = factories => factories.length ? [{ label: 'Components', href: '/components' }] : [];

function selectableJson(json, type) {
  const id = type ? 'json-' + type : 'section-json';
  const help = type ? 'copy-help-' + type : 'copy-help';
  return catalogCode({ id, help, label: 'Read-only ' + (type ?? 'section') + ' JSON', language: 'JSON', value: json });
}

function catalogEntry({ id, description }) {
  const target = exampleId(id);
  // A fragment targeting the description can reveal its containing details
  // natively. The summary remains the ordinary, script-free way in.
  return html`${bnAccordion({ summary: html`<code>${id}</code>`, content: html`
    <p id="${target}" tabindex="-1">${description}</p><p>${usage[id]}</p>
    ${selectableJson(recipe(catalogExample(id)), id)}
    <div class="workspace-actions">
      ${bnButton({ href: '#' + target, label: 'Link to ' + id, variant: 'ghost' })}
      ${playground[id] ? bnButton({ href: playLink(id), label: 'Open ' + id, variant: 'ghost' }) : ''}
    </div>` })}`;
}

function interactiveExample(manifest, example, variant, nonce, factories) {
  const { type, props } = example;
  const presets = playground[type];
  const selected = variant ?? presets[0].key;
  const preview = COMPOSITE_REGISTRY[type].render(props);
  const json = recipe(example);
  return bnWorkspace({
    manifest, nonce, siteIcons: true, documentation: true, title: 'Section playground', context: 'Developer documentation',
    publicDescription: 'Explore section states and get matching JSON for the BaseNative site builder.',
    links: [{ label: 'Site builder', href: '/' }, { label: 'Package guides', href: '/packages' },
      ...componentLink(factories),
      { label: 'Text reference', href: '/llms.txt' }],
    content: html`${section(type, html`
      <p>${COMPOSITE_REGISTRY[type].description}</p>
      <form method="get" action="/playground#preview" aria-label="Preview options">
        ${bnField({ type: 'hidden', name: 'example', value: type })}
        <fieldset><legend>Example state</legend>
          ${presets.map(({ key, label }) => bnField({ type: 'radio', id: 'state-' + key, name: 'variant',
            label, value: key, checked: selected === key }))}
        </fieldset>
        ${bnButton({ type: 'submit', label: 'Update preview' })}
      </form>`, { target: 'options' })}
      ${section('Rendered example', html`<p>${usage[type]}</p>${preview}`, { target: 'preview' })}
      ${section('Section JSON', html`<p>Use this object in the page’s sections array. Give each section a unique ID.</p>
        ${selectableJson(json)}
        ${bnButton({ href: '#options', label: 'Back to preview options', variant: 'ghost' })}`)}`,
    sidebar: section('Try another section', html`<nav aria-label="Playground examples" class="workspace-stack">
      ${Object.keys(playground).filter(id => id !== type).map(id =>
        bnButton({ href: playLink(id), label: id, variant: 'ghost' }))}</nav>`),
  });
}

export function builderCatalog({ manifest, nonce, example, variant, interactive = false, packageGuide,
  factories = [], component }) {
  if (component !== undefined) return componentCatalog({ manifest, nonce, factories, component });
  if (packageGuide !== undefined) return packageCatalog({ manifest, nonce, packageGuide, factories });
  const type = example ?? 'status-indicator';
  if (!Object.hasOwn(playground, type) || (!interactive && variant != null)) return null;
  const sample = sectionExample(type, variant);
  if (!sample) return null;
  if (interactive) return interactiveExample(manifest, sample, variant, nonce, factories);
  const preview = COMPOSITE_REGISTRY[type].render(sample.props);
  return bnWorkspace({
    manifest, nonce, siteIcons: true, documentation: true, title: 'Site builder', context: 'Developer documentation',
    publicDescription: 'Explore the BaseNative site builder, try rendered examples and browse the registered sections.',
    links: [{ label: 'Playground', href: '/playground' }, { label: 'Section catalog', href: '#catalog' },
      { label: 'Workspace controls', href: '#workspace-controls' },
      { label: 'Package guides', href: '/packages' },
      ...componentLink(factories),
      { label: 'Text reference', href: '/llms.txt' }],
    content: html`${section('Try a section', html`
    <p>The DuganLabs server kit renders pages from plain data. Choose an example to see its JSON and rendered output.</p>
    <form method="get" action="/#example" aria-label="Section example">
      ${bnField({ type: 'select', name: 'example', id: 'section', label: 'Example', value: type, options: Object.keys(playground) })}
      ${bnButton({ type: 'submit', label: 'Render example' })}
    </form>`)}
    ${section('Rendered example', html`${preview}<pre><code>${recipe(sample)}</code></pre>
    ${bnButton({ href: playLink(type), label: 'Try other states', variant: 'ghost' })}`, { target: 'example' })}
    ${section('Build a page', html`<p>Validate a sample manifest and render a heading and FAQ locally.</p>
    ${bnAccordion({ summary: html`Prepare the workspace`, content: html`<p>${prepare}</p><pre><code>${install}</code></pre>` })}
    <p>${save}</p>${pathCode(file)}
    ${catalogCode({ id: 'starter-js', help: 'starter-help', label: 'JavaScript for first-page.mjs',
      language: 'JavaScript', value: builderStarter, runTarget: 'starter-run' })}
    <p id="starter-run" tabindex="-1">${run}</p>${pathCode(command)}
    <p>Expected output</p><pre><code>${expected}</code></pre><p>${inspect}</p>`, { target: 'tutorial' })}
    ${section('Workspace controls', html`
      <p>Use these server helpers in an authenticated workspace. The host checks access and processes submitted forms.</p>
      <div role="group" aria-labelledby="workspace-controls">${workspaceStates.map(([title, helper, detail]) => html`
        ${bnAccordion({ summary: title, content: html`<p><code>${helper}</code></p><p>${detail}</p>` })}`)}</div>`,
    { target: 'workspace-controls' })}`,
    sidebar: html`${section('Page templates', html`<ul>${PAGE_TEMPLATES.map(t => html`<li><code>${t}</code></li>`)}</ul>`)}
    ${section('Section catalog', html`<p>${placement}</p>
      <div role="group" aria-labelledby="catalog">${registry.map(catalogEntry)}</div>`,
    { target: 'catalog' })}`,
  });
}
