import { bnAccordion } from './accordion.js';
// The framework's package factories are separate from the server builder's
// manifest sections. Render the same public records as HTML and plain text.
import { html } from './escape.js';
import { bnBadge, bnGroupedList } from './components.js';
import { bnWorkspace, bnWorkspaceSection as section } from './catalog-workspace.js';
import { catalogCode } from './catalog-code.js';
import { componentExample } from './component-examples.js';
import { guideEnvironment, guidePreparation } from './package-guides.js';

const base = '/components';
const origin = 'https://docs.basenative.com';
const path = item => base + '/' + item.slug;
const categoryId = name => 'category-' + name.toLowerCase().replaceAll(' ', '-');
const { setup, prepare, install, workspace, consumer, command } = guideEnvironment;
const exampleNote = 'The factory creates a view model. The server renders its template and prints HTML. Use only trusted markup in HTML slots.';
const instructions = 'Save one example as guide.mjs in ' + workspace + '/' + consumer + ' and run ' + command + ' there.';
const version = 'The examples use the framework workspace. The same calls also run with @basenative/components and @basenative/server at 3.3.1.';
const shellNote = 'With mainId set, this workspace adds tabindex="-1" to main so it can receive focus. The installed 3.3.1 package omits that attribute.';
const tutorial = { title: 'Guard a busy button', detail: 'Run a complete factory example.', href: '/packages/components' };
const server = { title: 'Render on the server', detail: 'Try the server package tutorial.', href: '/packages/server' };
const tutorials = () => section('Try a tutorial', bnGroupedList({ inset: false, items: [tutorial, server] }));

function sample(item) {
  const value = componentExample(item);
  const boundary = value.indexOf('/' + item.slug + "'") + 1;
  // Allow a narrow screen to break at the slash without changing copied JS.
  return catalogCode({
    id: 'factory-js', help: 'factory-help', label: 'Read-only ' + item.title + ' JavaScript',
    language: 'JavaScript', value, display: html`${value.slice(0, boundary)}<wbr>${value.slice(boundary)}`, runTarget: 'run',
  });
}

const heroNote = 'Supply either title or trusted titleHtml. If both are set, titleHtml takes precedence.';
const asCode = value => '`' + value + '`';

function factoryDetails({ slug, title, variants, inputs }) {
  return html`${bnAccordion({ summary: html`Inputs and variants`, content: html`
    <div class="workspace-stack">
      <p>Registered variants · ${variants.map((name, i) => html`${i ? ', ' : ''}<code>${name}</code>`)}</p>
      <p>${slug === 'hero' ? heroNote : 'Inputs are optional unless marked required.'}</p>
      ${bnGroupedList({ inset: false, ariaLabel: title + ' inputs',
        items: inputs.map(input => ({
          title: input.name,
          // Let the badge wrap with the type. A separate trailing column
          // squeezes required names down to one letter per line at 200%.
          detail: html`<code>${input.type}</code>${input.optional ? '' : html` ${bnBadge({ label: 'Required' })}`}`,
        })) })}
    </div>
  ` })}`;
}

export function componentReference(factories) {
  if (!factories.length) return [];
  return [
    '', '## Framework components', '[Browse components](' + origin + base + ')',
    exampleNote, version, setup, prepare, '```sh', install, '```', instructions,
    'Optional inputs end in a question mark. Check the factory for conditions and defaults.',
    '[Run the button tutorial](' + origin + tutorial.href + ')',
    ...factories.flatMap(item => [
      '', '### [' + item.title + '](' + origin + path(item) + ')',
      item.group + ' · Registered root `<' + item.root + '>`.', item.summary,
      '```js', componentExample(item), '```',
      'Registered variants include ' + item.variants.map(asCode).join(', ') + '.',
      item.inputs.map(input => asCode(input.name + (input.optional ? '?' : '') + ': ' + input.type)).join(', '),
      ...(item.slug === 'hero' ? [heroNote] : []),
      ...(item.slug === 'app-shell' ? [shellNote] : []),
    ]),
  ];
}

function rows(items, category) {
  // A fragment inside the disclosure reopens it natively. The group accepts
  // focus on return without adding a stop before every category's first link.
  return bnGroupedList({ inset: false, ...(category && {
    id: categoryId(category), attrs: { role: 'group', 'aria-label': category, tabindex: -1 },
  }), items: items.map(item => ({
    title: item.title, detail: item.slug + ' · <' + item.root + '>', href: path(item),
  })) });
}

export function componentCatalog({ manifest, nonce, factories, component }) {
  if (!factories.length) return null;
  const current = factories.find(item => item.slug === component);
  if (!current && component !== '') return null;
  const links = [
    ...(current ? [{ label: 'Components', href: base + '#' + categoryId(current.group) }] : []),
    { label: 'Site builder', href: '/' },
    { label: 'Package guides', href: '/packages' },
    { label: 'Text reference', href: '/llms.txt' },
  ];
  const group = name => factories.filter(item => item.group === name)
    .sort((a, b) => a.title.localeCompare(b.title, 'en'));
  if (!current) {
    const categories = [...new Set(factories.map(item => item.group))].sort();
    return bnWorkspace({
      manifest, nonce, siteIcons: true, documentation: true, links, context: '@basenative/components', title: 'Component catalog',
      publicDescription: 'Browse BaseNative component factories by category and render each one locally with a complete JavaScript example.',
      content: section('Browse by category', html`
        <p>Explore ${factories.length} component factories. Choose one to copy a complete JavaScript example and render its HTML locally.</p>
        <div role="group" aria-labelledby="categories">${categories.map(name => {
          const items = group(name);
          return bnAccordion({ summary: html`${name} · ${items.length}`, content: html`${rows(items, name)}` });
        })}</div>`, { target: 'categories' }),
      sidebar: tutorials(),
    });
  }
  const related = group(current.group).filter(item => item !== current);
  return bnWorkspace({
    manifest, nonce, siteIcons: true, documentation: true, links, context: '@basenative/components · ' + current.group, title: current.title,
    publicDescription: current.summary,
    content: html`${section('Use the factory', html`
        <p>${current.summary}</p>
        <p>${exampleNote}</p>
        ${factoryDetails(current)}
        ${sample(current)}`)}
      ${section('Run the example', html`
        ${bnAccordion({ summary: html`File setup`, content: html`
          <div class="workspace-stack">${guidePreparation}
            <p>Save the JavaScript as <code>guide.mjs</code> in this folder and run it there.</p>
            <pre><code>${workspace}/<wbr>${consumer}</code></pre>
          </div>
        ` })}
        <pre><code>${command}</code></pre>
        <p>Look for <code>&lt;${current.root}&gt;</code> in the output. Add styles and hydrate the markup in your application for browser interactions.</p>`, { target: 'run' })}
      ${section('Package details', html`
        <p>Registered root element <code>&lt;${current.root}&gt;</code></p>
        <p>${version}</p>
        ${current.slug === 'app-shell' ? html`<p>${shellNote}</p>` : ''}
        <p>Check the factory for defaults and the declaration for nested types.</p>
        <pre><code>src/${current.slug}/index.js
types/${current.slug}.d.ts</code></pre>`)}`,
    sidebar: html`${tutorials()}${related.length ? section('More in ' + current.group, rows(related)) : ''}`,
  });
}
