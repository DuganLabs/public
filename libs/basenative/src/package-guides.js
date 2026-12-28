// Framework examples are documentation data. Only the offline test harness
// runs these modules. The site Worker has no framework runtime dependency.
import { html, raw } from './escape.js';
import { bnAccordion } from './accordion.js';
import { bnBadge, bnButton, bnGroupedList } from './components.js';
import { icon } from './icons.js';
import { bnWorkspace, bnWorkspaceSection as section } from './catalog-workspace.js';
import { catalogCode } from './catalog-code.js';

const base = 'https://docs.basenative.com/packages';
const workspace = 'apps/basenative-framework/workspace';
const consumer = 'examples/enterprise';
const setup = 'Use Node.js 26.14.0 or later. These examples use the BaseNative framework workspace in the DuganLabs repository.';
const install = 'pnpm --dir ' + workspace + ' install --frozen-lockfile';
const prepare = 'From the repository root, install the framework dependencies once with pnpm 12.26.0.';
const command = 'node guide.mjs';
export const guideEnvironment = { setup, prepare, install, workspace, consumer, command };
export const guidePreparation = html`<p>${setup}</p><p>${prepare}</p><pre><code>${install}</code></pre>`;
const location = guide => '/packages/' + guide.slug;
const folder = guide => workspace + '/packages/' + guide.slug;
const packageName = guide => '@basenative/' + guide.slug;

// Use the same order for navigation and the plain-text reference.
export const packageGuides = [
  {
    slug: 'runtime', title: 'Count completed tasks',
    description: 'Derive a live total with a signal and a computed value.',
    steps: [
      'Store the completed task count in a signal.',
      'Read it inside a computed value to format the total.',
      'Change the count and read the total again.',
    ],
    code: `import { signal, computed } from '@basenative/runtime'

const done = signal(1)
const total = computed(() => done() + ' of 4')

console.log(total())
done.set(2)
console.log(total())`,
    expected: "1 of 4\n2 of 4",
    experiment: 'Set the count to 4 and run again. The second line should read 4 of 4.',
  },
  {
    slug: 'server', title: 'Render a page heading',
    description: 'Turn a template and plain data into escaped HTML on the server.',
    steps: [
      'Keep the HTML template in your application.',
      'Pass a title as data in the render context.',
      'Inspect the serialized heading to see how the ampersand is escaped.',
    ],
    code: `import { render } from '@basenative/server'

const template = '<h1>{{ title }}</h1>'
const context = { title: 'Maps & trails' }
console.log(render(template, context))`,
    expected: "<h1>Maps &amp; trails</h1>",
    experiment: 'Try the title <em>Maps</em>. Its angle brackets should appear as text in the rendered page.',
  },
  {
    slug: 'validate', title: 'Check a template before rendering',
    description: 'Find an unbound name while developing a server template.',
    steps: [
      'Provide a context with the names your template can read.',
      'Validate a template that uses one of those names.',
      'Check a second template that uses a missing name.',
    ],
    code: `import { validateTemplate } from '@basenative/validate'

const options = { context: { title: 'Maps' } }
const check = source => validateTemplate(source, options)
const valid = check('<h1>{{ title }}</h1>')
const typo = check('<h1>{{ missing }}</h1>')

console.log(valid.diagnostics.length)
for (const item of typo.diagnostics) {
  console.log(item.severity, item.code)
}`,
    expected: "0\nwarning BN_E_UNBOUND_REF",
    experiment: 'An unbound name is a warning here. Add missing to the context, run again and confirm the warning disappears.',
  },
  {
    slug: 'forms', title: 'Validate a required field',
    description: 'Show an error after interaction and clear it when the field is valid.',
    steps: [
      'Create a field with a required validator.',
      'Mark the field as touched to represent the end of the first interaction.',
      'Set a value and check the updated validity.',
    ],
    code: `import { createField, required } from '@basenative/forms'

const title = createField('', {
  validators: [required('Enter a title')]
})
title.touch()
if (title.touched() && title.invalid()) {
  console.log(title.firstError().message)
}
title.setValue('Trail notes')
console.log(title.valid())`,
    expected: "Enter a title\ntrue",
    experiment: 'Set the title back to an empty string. The field becomes invalid again. Validate submitted values on the server too.',
  },
  {
    slug: 'components', title: 'Guard a busy button',
    description: 'Use the button view model to prevent a second activation while work is pending.',
    steps: [
      'Create the button model with a label and activation callback.',
      'Mark it busy and attempt an activation.',
      'Clear the busy state and activate again. Only the second call reaches the callback.',
    ],
    code: `import { create } from '@basenative/components/button'

let calls = 0
const button = create({
  label: 'Save',
  onActivate: () => { calls += 1 }
})
button.isBusy.set(true)
button.activate()
console.log(calls)
button.isBusy.set(false)
button.activate()
console.log(calls)`,
    expected: "0\n1",
    experiment: 'Set button.disabled to true with button.disabled.set(true) before the second activation. The callback count should stay at zero.',
  },
  {
    slug: 'markdown', title: 'Convert a Markdown heading',
    description: 'Render trusted Markdown into HTML without a browser.',
    steps: [
      'Write a heading using Markdown syntax.',
      'Parse the content and trim outer whitespace.',
      'Inspect the result before integrating it into a page.',
    ],
    code: `import { parse } from '@basenative/markdown'

const heading = '# Trail notes'
console.log(parse(heading).trim())`,
    expected: "<h1 id=\"trail-notes\">Trail notes</h1>",
    experiment: 'Replace the single hash with two hashes and check the heading level. Keep this exercise limited to trusted content.',
  },
];

export function packageReference() {
  return [
    '', '## Package guides', '[Browse package tutorials](' + base + ')', setup,
    prepare, '```sh', install, '```',
    'Save each example as guide.mjs in the listed folder and run ' + command + '.',
    ...packageGuides.flatMap(guide => [
      '', '### ' + packageName(guide) + ' — ' + guide.title,
      '[Open tutorial](' + base + '/' + guide.slug + ')', guide.description,
      'Workspace folder `' + folder(guide) + '`.',
      ...guide.steps.map((step, i) => (i + 1) + '. ' + step),
      '```js', guide.code, '```', 'Expected output', '```text', guide.expected, '```',
      guide.experiment,
    ]),
  ];
}

function directory() {
  return bnGroupedList({
    ariaLabel: 'Package tutorials', inset: false,
    items: packageGuides.map(guide => ({
      title: guide.title, detail: packageName(guide), href: location(guide),
    })),
  });
}

const glyph = name => raw(icon(name, 16));
const packageIcons = { runtime: 'bolt', server: 'layers', validate: 'check', forms: 'article', components: 'grid', markdown: 'document' };

function tutorialRail(current, factories) {
  return html`<nav class="catalog-rail" aria-label="Package tutorials">
    <strong>Packages</strong>
    ${packageGuides.map(guide => bnButton({
      variant: 'navlink', href: location(guide), ariaCurrent: guide === current ? 'page' : undefined,
      label: guide.slug === 'markdown' ? 'Markdown' : guide.slug[0].toUpperCase() + guide.slug.slice(1),
      icon: glyph(packageIcons[guide.slug]),
    }))}
    <strong>Reference</strong>
    ${factories.length ? bnButton({ variant: 'navlink', href: '/components',
      content: html`Component library <small>${factories.length}</small>` }) : ''}
    ${bnButton({ variant: 'navlink', href: '/#tutorial', label: 'Build a page' })}
    ${bnButton({ variant: 'navlink', href: '/llms.txt', label: 'For AI agents' })}
  </nav>`;
}

function contents(guide) {
  const anchors = [
    ...(guide.slug === 'components' ? [['stage', 'Button preview']] : []),
    ['steps', 'How it works'], ['example', 'Run the example'], ['output', 'Expected output'], ['change', 'Try a change'],
  ];
  return html`<nav class="catalog-links" aria-label="On this page">
    <strong>On this page</strong>
    ${anchors.map(([id, label]) => bnButton({ variant: 'navlink', href: '#' + id, label }))}
    ${bnButton({ variant: 'navlink', href: '#main', label: 'Back to top', icon: glyph('arrow-up') })}
    ${bnButton({ variant: 'navlink', href: '/packages', className: 'catalog-index',
      content: html`<b>Package guides</b>${glyph('arrow')}<small>${packageName(guide)}</small>` })}
  </nav>`;
}

// The two snapshots use the tested Node example's output. Changing the
// state controls a local link, without executing the snippet in the browser.
function buttonPreview(guide) {
  const [blocked, passed] = guide.expected.split('\n');
  const snapshot = (busy, calls) => html`<div data-busy="${String(busy)}">
    ${bnButton({
      variant: 'glass', ...(busy ? { disabled: true, ariaBusy: true } : { href: '#output' }),
      content: html`${glyph(busy ? 'clock' : 'arrow')} View output ${bnBadge({ variant: 'num', label: calls, ariaHidden: true })}`,
    })}
    <p><code>button.isBusy.set(${String(busy)})</code> · ${calls} ${calls === '1' ? 'call' : 'calls'}</p>
  </div>`;
  return html`<p>Switch the button state to compare the number of <code>onActivate</code> calls.
    While the button is busy, the link to the output is disabled.</p>
  <section class="catalog-stage" id="stage" tabindex="-1" aria-label="Button preview">
    <fieldset data-bn="segmented" class="catalog-choice" data-glass-lens aria-label="Button state">
      <label><input type="radio" name="button-state" value="ready" checked><span>Ready</span></label>
      <label><input type="radio" name="button-state" value="busy"><span>Busy</span></label>
    </fieldset>
    <div aria-live="polite" aria-atomic="true">${snapshot(false, passed)}${snapshot(true, blocked)}</div>
  </section>`;
}

export function packageCatalog({ manifest, nonce, packageGuide, factories = [] }) {
  const guide = packageGuides.find(item => item.slug === packageGuide);
  if (!guide && packageGuide !== '') return null;
  const links = [
    { label: 'Builder', ariaLabel: 'Site builder', href: '/' },
    ...(guide ? [{ label: 'Guides', ariaLabel: 'Package guides', href: '/packages', current: true }] : []),
    { label: 'Playground', href: '/playground' },
    { label: 'Text', ariaLabel: 'Text reference', href: '/llms.txt' },
  ];
  if (!guide) return bnWorkspace({
    manifest, nonce, siteIcons: true, documentation: true, links, context: 'Developer documentation', title: 'Package guides',
    publicDescription: 'Learn BaseNative signals, server rendering, validation, forms, components and Markdown with runnable Node.js examples.',
    content: section('Choose a tutorial', html`
      <p>Run a short example, compare the output and try one change. Start with signals or jump to the package you need.</p>
      ${directory()}`),
    sidebar: html`${section('Before you start', guidePreparation)}
    ${section('Site builder', html`<p>Building a page with the DuganLabs server kit? Use the manifest tutorial and section catalog.</p>
      ${bnButton({ href: '/#tutorial', label: 'Build a page', variant: 'ghost' })}`)}`,
  });
  return bnWorkspace({
    manifest, nonce, siteIcons: true, documentation: true, links, title: guide.title, context: packageName(guide),
    publicDescription: guide.description,
    catalog: html`${tutorialRail(guide, factories)}${contents(guide)}`,
    content: html`<p class="catalog-description">${guide.description}</p>
      <div class="workspace-actions">
        ${bnButton({ href: '#example', label: 'View code', icon: glyph('document'), variant: 'glass', size: 'small' })}
        ${bnButton({ href: '#change', label: 'Try a change', icon: glyph('bolt'), variant: 'glass', size: 'small' })}
      </div>
      ${guide.slug === 'components' ? buttonPreview(guide) : ''}
      ${section('How it works', html`<ol class="catalog-steps">${guide.steps.map(step => html`<li>${step}</li>`)}</ol>`, { target: 'steps' })}
      ${section('Run the example', html`
      ${bnAccordion({ summary: html`Prepare the workspace`, content: guidePreparation })}
      <p>Save this code as <code>guide.mjs</code> in this package folder.</p>
      <pre><code>${folder(guide)}</code></pre>
      ${catalogCode({ id: 'guide-js', help: 'guide-help', label: 'JavaScript for guide.mjs',
        language: 'JavaScript', value: guide.code, runTarget: 'run' })}
      <p id="run" tabindex="-1">Run the file from the same folder.</p><pre><code>${command}</code></pre>`, { target: 'example' })}
      ${section('Expected output', html`<pre><code>${guide.expected}</code></pre>`, { target: 'output' })}
      ${section('Try a change', html`<p>${guide.experiment}</p>
        ${guide.slug === 'components' && factories.some(item => item.slug === 'button')
          ? html`<p>To render the button as HTML, save the reference example as a separate <code>guide.mjs</code> in the example app. It includes both <code>@basenative/components</code> and <code>@basenative/server</code>.</p>
            <pre><code>${workspace}/<wbr>${consumer}</code></pre>
            ${bnButton({ href: '/components/button', label: 'Button reference', variant: 'ghost' })}` : ''}
        ${bnButton({ href: '/packages', label: 'Browse all tutorials', variant: 'ghost' })}`, { target: 'change' })}`,
  });
}
