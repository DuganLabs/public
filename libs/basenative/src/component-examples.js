// Public, inert example source. The registered usage is the same call as
// the framework catalog. Only its local inputs and rendering steps live here.
const counties = `const options = [
  { value: 'north', label: 'North' },
  { value: 'south', label: 'South' },
]`;
const plans = `const options = [
  { value: 'basic', label: 'Basic' },
  { value: 'plus', label: 'Plus' },
]`;
const destinations = `const items = [
  { label: 'Home', href: '/', current: true },
  { label: 'Guide', href: '/guide' },
]`;
const close = "const footerHtml = part('button', { label: 'Close' })";
const setup = {
  field: "const controlHtml = part('input', { id: 'email', type: 'email' })",
  select: counties,
  radio: plans,
  combobox: `${counties}
const inputHtml = part('field', {
  label: 'County', controlId: 'county',
  controlHtml: part('input', { id: 'county' }),
})`,
  multiselect: `const options = [
  { value: 'paint', label: 'Painting' },
  { value: 'tile', label: 'Tiling' },
]
const inputHtml = part('field', {
  label: 'Trades', controlId: 'trades',
  controlHtml: part('input', { id: 'trades' }),
})`,
  'search-field': "const submitHtml = part('button', { type: 'submit', label: 'Search' })",
  form: `const fieldsHtml = part('field', {
  label: 'Project', controlId: 'project',
  controlHtml: part('input', { id: 'project', name: 'project' }),
})
const actionsHtml = part('button', { type: 'submit', label: 'Request' })`,
  'choice-group': `const options = [
  { value: 'basic', contentHtml: '<strong>Basic</strong>' },
  { value: 'plus', contentHtml: '<strong>Plus</strong>' },
]`,
  'segmented-control': `const options = [
  { value: 'day', label: 'Day' },
  { value: 'week', label: 'Week' },
]`,
  stepper: `const steps = [
  { value: 'details', label: 'Details' },
  { value: 'confirm', label: 'Confirm' },
]`,
  rating: `const starHtml = '<span aria-hidden="true">★</span>'`,
  toast: "const dismissHtml = part('button', { label: 'Dismiss' })",
  'empty-state': "const actionHtml = part('button', { label: 'Add lead' })",
  card: "const footerHtml = part('badge', { label: 'Scheduled' })",
  tabs: `const tabs = [
  { value: 'details', label: 'Details', panelHtml: '<p>Panel upgrade</p>' },
  { value: 'status', label: 'Status', panelHtml: '<p>Scheduled</p>' },
]`,
  table: `const columns = ['Service', 'Status']
const rows = [['Painting', 'Scheduled'], ['Tiling', 'Quoted']]`,
  datagrid: `const columns = [{ key: 'service', label: 'Service' }]
const rows = [{
  id: 'paint', cells: ['Painting'],
  selectHtml: part('checkbox', { label: 'Select painting' }),
}]`,
  tree: `const childrenHtml = part('tree', {
  nested: true, items: [{ label: 'Painting' }],
})`,
  virtualizer: "const labelFor = index => 'Lead ' + (index + 1)",
  calendar: "const bodyHtml = '' // Use the built-in month grid.",
  pipeline: `const cardsHtml = [
  part('card', { title: 'Painting', body: 'Kitchen walls' }),
]`,
  'list-group': "const trailingHtml = part('badge', { label: 'Basic' })",
  toolbar: `const actionsHtml = part('button', { label: 'Edit' })
const overflowHtml = part('button', { label: 'Archive' })`,
  dialog: close,
  drawer: close,
  'dropdown-menu': `const items = [
  { label: 'Edit', action: 'edit' },
  { label: 'Archive', action: 'archive' },
]`,
  'command-palette': `const searchHtml = part('search-field', {
  label: 'Find command', controlId: 'search',
})
const groups = [{
  heading: 'Jobs',
  options: [{ value: 'schedule', label: 'Schedule' }],
}]`,
  popover: `const triggerHtml = part('button', { label: 'Details' })
const contentHtml = '<p>Panel upgrade</p>'`,
  tooltip: "const invokerHtml = part('button', { label: 'Status' })",
  hero: "const actionsHtml = part('button', { label: 'Compare plans' })",
  sidebar: `${destinations}
const sections = [{ label: 'Guide', items }]`,
  'app-bar': destinations,
  'app-shell': `${destinations}
const sidebarHtml = part('sidebar', { sections: [{ items }] })
const appBarHtml = part('app-bar', { items })
const contentHtml = '<h1>Home</h1>'`,
  'site-footer': `const groups = [{
  label: 'Help', links: [{ label: 'Guide', href: '/guide' }],
}]
const noteHtml = '<small>Example site</small>'`,
};

// These controls need an external label. Compose the field around the
// rendered factory result, just as the form example does for its input.
const fields = {
  input: "label: 'Email', controlId: 'email'",
  textarea: "label: 'Notes', controlId: 'notes'",
  select: "label: 'County', controlId: 'county'",
};

export function componentExample({ slug, usage }) {
  const declarations = setup[slug];
  const field = fields[slug];
  const composed = field || declarations?.includes('part(');
  return [
    `import { create } from '@basenative/components/${slug}'`,
    `import { loadRegistry${composed ? ', renderComponent' : ''} } from '@basenative/components'`,
    "import { render } from '@basenative/server'",
    '',
    'const registry = loadRegistry()',
    ...(composed ? [
      'const part = (name, props) =>',
      '  renderComponent(registry, render, name, props).html',
    ] : []),
    ...(declarations ? [declarations] : []),
    `const model = ${usage}`,
    'const { template } = registry.getComponent(',
    `  '${slug}'`,
    ')',
    ...(field ? [
      "console.log(part('field', {",
      '  ' + field + ',',
      '  controlHtml: render(template, model),',
      '}).trim())',
    ] : ['console.log(render(template, model).trim())']),
  ].join('\n');
}
