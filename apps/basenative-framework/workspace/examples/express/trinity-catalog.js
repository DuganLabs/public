/**
 * The Holy Trinity catalog as the site presents it: categories and copy
 * for every component registered in @basenative/components, plus the
 * live specimens each component page renders. The facts
 * (names, roots, variants, the three files) come from the registry via
 * trinity.js — this file carries only what the registry does not: the
 * words, the grouping, and the demos.
 *
 * A demo is a function of the render helpers, so specimens compose the
 * way an app composes them — a field around an input, cards inside a
 * choice group, buttons inside a hero.
 */

export const trinityCategories = [
  {
    id: 'inputs',
    title: 'Form Controls',
    summary:
      'Choice and entry primitives over native form elements — one behavior whether the substrate is a button, a radio, or a card.',
  },
  {
    id: 'feedback',
    title: 'Feedback',
    summary: 'Status surfaces: alerts, progress, badges, toasts, and the empty state.',
  },
  {
    id: 'content',
    title: 'Content',
    summary: 'Cards, tables, trees, calendars, and boards — data presented in semantic structures.',
  },
  {
    id: 'navigation',
    title: 'Navigation',
    summary: 'Wayfinding: breadcrumbs, pagination, grouped lists, toolbars, and the theme toggle.',
  },
  {
    id: 'overlays',
    title: 'Overlays',
    summary:
      'Dialogs, drawers, menus, the command palette, and tooltips — floating surfaces with native semantics.',
  },
  {
    id: 'chrome',
    title: 'Site Chrome',
    summary:
      'The frame of a whole site or app: hero, sidebar, app bar, app shell, and site footer.',
  },
];

const C = (title, category, summary, usage) => ({ title, category, summary, usage });

export const trinityCopy = {
  button: C(
    'Button',
    'inputs',
    'The one action primitive — a native button, or a link carrying the variant when it navigates.',
    "create({ label: 'Save', variant: 'primary' })",
  ),
  input: C(
    'Input',
    'inputs',
    'A native input whose bindings write the DOM property — value, checked, and friends are state, not attributes.',
    "create({ id: 'email', type: 'email', value: '' })",
  ),
  field: C(
    'Field',
    'inputs',
    'A label, a control, and its hint — the hint swaps for the error, and only the field reports it.',
    "create({ label: 'Email', controlId: 'email', controlHtml, hint: '…' })",
  ),
  textarea: C(
    'Textarea',
    'inputs',
    'A native textarea that sizes to its content.',
    "create({ id: 'notes', value: '' })",
  ),
  select: C(
    'Select',
    'inputs',
    'A select that renders as a positioned popover by default; the native control is the variant, not the other way around.',
    "create({ id: 'county', options })",
  ),
  checkbox: C(
    'Checkbox',
    'inputs',
    'A native checkbox. Its onToggle callback receives the new checked state as a boolean.',
    "create({ label: 'Surge protection', checked: false })",
  ),
  radio: C(
    'Radio',
    'inputs',
    'Choice behavior over native radios in a fieldset, with a real legend.',
    "create({ legend: 'Plan', name: 'plan', options })",
  ),
  toggle: C(
    'Toggle',
    'inputs',
    'A switch with role="switch" over the same choice behavior.',
    "create({ label: 'Email notifications', checked: true })",
  ),
  combobox: C(
    'Combobox',
    'inputs',
    'Typing filters the list. Choosing an option stores its value separately and calls onSelect with its value and label.',
    "create({ id: 'county', label: 'County', inputHtml, options })",
  ),
  multiselect: C(
    'Multiselect',
    'inputs',
    'The combobox popup with a set of selections, carried as dismissible chips.',
    "create({ id: 'trades', label: 'Trades', inputHtml, options })",
  ),
  'search-field': C(
    'Search Field',
    'inputs',
    'A labelled search input with its submit, composed for toolbars and list heads.',
    "create({ label: 'Search leads', controlId: 'q', name: 'q', submitHtml })",
  ),
  form: C(
    'Form',
    'inputs',
    'Supply rendered fields and an optional error summary. The form passes an object with its name to onSubmit.',
    "create({ name: 'quote', heading: 'Request a quote', fieldsHtml, actionsHtml })",
  ),
  'choice-group': C(
    'Choice Group',
    'inputs',
    'Choose-one (or several) over any substrate — cards, rows, buttons — with one telemetry event shape.',
    "create({ legend: 'Pick a plan', name: 'plan', options })",
  ),
  'segmented-control': C(
    'Segmented Control',
    'inputs',
    'A radio group presented as segments — the iOS view switcher, with radio semantics intact.',
    "create({ legend: 'View', name: 'view', options })",
  ),
  stepper: C(
    'Stepper',
    'inputs',
    'A progress rail for a linear sequence — each step complete, current, or upcoming, the current step carrying aria-current. The view model moves the position and reports one event per move.',
    "create({ name: 'job-flow', current: 'confirm', steps })",
  ),
  rating: C(
    'Rating',
    'inputs',
    'A star rating over radios — the lit range is pure CSS off the checked step.',
    "create({ legend: 'Rate this job', name: 'rating', starHtml, value: 4 })",
  ),
  alert: C(
    'Alert',
    'feedback',
    'An inline status box whose ARIA role follows its variant — status for information, alert for danger.',
    "create({ title: 'Check the form', body: '…', variant: 'danger' })",
  ),
  spinner: C(
    'Spinner',
    'feedback',
    'A busy indicator: an empty output live region whose ring is drawn by CSS, so the markup stays one semantic element.',
    "create({ label: 'Loading leads', size: 'sm' })",
  ),
  skeleton: C(
    'Skeleton',
    'feedback',
    'A loading placeholder: an empty, decorative figure that pulses while the real content is on its way.',
    "create({ variant: 'skeleton-text', size: 'lg' })",
  ),
  divider: C(
    'Divider',
    'content',
    'A native hr, horizontal or vertical, toned by variant — the one rule that separates groups.',
    "create({ variant: 'strong' })",
  ),
  progress: C(
    'Progress',
    'feedback',
    'A native progress element, determinate or indeterminate.',
    'create({ value: 60 })',
  ),
  badge: C(
    'Badge',
    'feedback',
    'A compact status pill — a small element carrying its tone as a variant.',
    "create({ label: 'Paid', variant: 'success' })",
  ),
  toast: C(
    'Toast',
    'feedback',
    'A stack of status messages, toned by an SVG glyph and color — meaning never rides color alone.',
    "create({ items: [{ message: 'Lead delivered', tone: 'success', dismissHtml }] })",
  ),
  'empty-state': C(
    'Empty State',
    'feedback',
    'The nothing-here-yet surface: media, a title, a body, and one way forward.',
    "create({ title: 'No leads yet', body: '…', actionHtml })",
  ),
  'code-block': C(
    'Code Block',
    'content',
    'A figure for code: the caption is the header bar — a file name or language, plus any caller-rendered actions — and the body is the code itself in a pre, interpolated and escaped like any other text. Highlighting belongs to the reader’s pipeline, never to the component.',
    "create({ code: '…', caption: 'counter.js' })",
  ),
  card: C(
    'Card',
    'content',
    'An article with header, body, and footer — and the substrate choice groups select over.',
    "create({ title: 'Panel upgrade', body: '…', footerHtml })",
  ),
  avatar: C(
    'Avatar',
    'content',
    'A figure that shows an image, or the initials where the image would be.',
    "create({ initials: 'WD', variant: 'tone-0' })",
  ),
  accordion: C(
    'Accordion',
    'content',
    'Native details and summary — disclosure the platform already knows how to run.',
    "create({ summary: 'What does a lead cost?', bodyHtml: '<p>…</p>', open: true })",
  ),
  tabs: C(
    'Tabs',
    'content',
    'A tablist with real tab semantics; the panels are the page’s own sections.',
    "create({ id: 'job', label: 'Job', tabs })",
  ),
  table: C(
    'Table',
    'content',
    'A table with a caption and semantic headers. Small containers can group the same values by item or by metric.',
    "create({ caption: 'Delivered leads', columns, rows })",
  ),
  datagrid: C(
    'Data Grid',
    'content',
    'A responsive grid with sorting and selection, composed from the catalog’s checkbox and button.',
    'create({ columns, rows, selectable: true })',
  ),
  tree: C(
    'Tree',
    'content',
    'A hierarchical list with disclosure toggles — services, settings, file systems.',
    "create({ items: [{ label: 'Services', childrenHtml }] })",
  ),
  virtualizer: C(
    'Virtualizer',
    'content',
    'A windowed list: ten thousand rows, a viewport’s worth of DOM.',
    "create({ id: 'leads', total: 100, rowHeight: 44, labelFor })",
  ),
  calendar: C(
    'Calendar',
    'content',
    'A month grid or a schedule, over a real table — today and selection are cell states, not decorations.',
    "create({ year: 2026, month: 10, today: '2026-10-24', bodyHtml })",
  ),
  pipeline: C(
    'Pipeline',
    'content',
    'A board of columns and cards — quoted, scheduled, paid — as nested lists.',
    "create({ columns: [{ title: 'Quoted', cardsHtml }] })",
  ),
  breadcrumb: C(
    'Breadcrumb',
    'navigation',
    'An ordered trail in a nav; the last item is the current page and says so.',
    "create({ items: [{ label: 'Home', href: '/' }, { label: 'Catalog' }] })",
  ),
  pagination: C(
    'Pagination',
    'navigation',
    'Previous, pages, and next — with the current page marked, not just styled.',
    'create({ page: 3, pages: 8 })',
  ),
  'list-group': C(
    'List Group',
    'navigation',
    'A list of rows, each a label or composed content with an optional trailing element.',
    "create({ items: [{ label: 'Plan', trailingHtml }] })",
  ),
  toolbar: C(
    'Toolbar',
    'navigation',
    'A labelled bar of actions with the overflow pattern: what does not fit rides behind More, in a menu.',
    "create({ label: 'Lead actions', actionsHtml, overflowHtml })",
  ),
  'theme-toggle': C(
    'Theme Toggle',
    'navigation',
    'System, light, and dark as a segmented choice over one document attribute.',
    'create({})',
  ),
  dialog: C(
    'Dialog',
    'overlays',
    'A native dialog — the platform owns its focus, its backdrop, and its dismissal.',
    "create({ title: 'Archive this job?', body: '…', footerHtml })",
  ),
  drawer: C(
    'Drawer',
    'overlays',
    'The dialog skeleton at the edge of the screen — a detail panel that slides over the list.',
    "create({ title: 'Panel upgrade', body: '…', footerHtml })",
  ),
  'dropdown-menu': C(
    'Dropdown Menu',
    'overlays',
    'A menu of actions, links and separators. Your app supplies the trigger and focuses the first item when the menu opens.',
    "create({ label: 'Lead actions', items })",
  ),
  'command-palette': C(
    'Command Palette',
    'overlays',
    'A dialog with a search field and grouped options — the keyboard-first index of everything.',
    "create({ id: 'palette', label: 'Command palette', searchHtml, groups })",
  ),
  popover: C(
    'Popover',
    'overlays',
    'A trigger and the floating surface it opens, on the native popover API — the browser owns placement, light dismiss, and top-layer stacking.',
    "create({ triggerHtml, contentHtml, label: 'Lead details' })",
  ),
  tag: C(
    'Tag',
    'feedback',
    'A dismissible chip of metadata: a data element with a value, an optional tone, and a remove button.',
    "create({ label: 'Panel upgrade', value: 'panel', variant: 'info', removable: true })",
  ),
  tooltip: C(
    'Tooltip',
    'overlays',
    'A hint tied to its invoker — supplementary text, never the only place meaning lives.',
    "create({ text: 'Delivered into the schedule', invokerHtml })",
  ),
  hero: C(
    'Hero',
    'chrome',
    'A figure: the media is the content, the eyebrow, title, lede, and actions are its figcaption. Stacked, split, or riding the media on glass.',
    "create({ eyebrow: 'Compare', title: '…', lede: '…', actionsHtml })",
  ),
  sidebar: C(
    'Sidebar',
    'chrome',
    'The desktop form of a destination set: grouped sections in an aside, the current destination marked with aria-current.',
    "create({ label: 'Sections', sections })",
  ),
  'app-bar': C(
    'App Bar',
    'chrome',
    'The phone form of the same destinations: a glass bar on the bottom edge, the overflow behind a More popover.',
    'create({ items, barLimit: 4 })',
  ),
  'app-shell': C(
    'App Shell',
    'chrome',
    'The page frame, composed: a sidebar, the one main, and an app bar — it owns the layout between them, nothing else.',
    "create({ sidebarHtml, appBarHtml, contentHtml, mainId: 'main-content' })",
  ),
  'site-footer': C(
    'Site Footer',
    'chrome',
    'The page’s one contentinfo: grouped link columns, each a labelled nav, and an optional closing note.',
    'create({ groups, noteHtml })',
  ),
};

const D = (title, html, note) => ({ title, html, ...(note ? { note } : {}) });
const labelled = (title, controlId, html) => ({ title, controlId, html });

function sharedPickerDemo(r) {
  const fields = [
    {
      label: 'Service date', type: 'date', name: 'service_date',
      value: '2027-01-14', min: '2027-01-11', max: '2027-01-29',
    },
    {
      label: 'Arrival time', type: 'time', name: 'arrival_time',
      value: '09:00', min: '08:00', max: '17:00', step: 900,
    },
    {
      label: 'Follow-up date and time', type: 'datetime-local', name: 'follow_up',
      value: '2027-01-14T09:30', min: '2027-01-11T08:00', max: '2027-01-29T17:00', step: 900,
    },
  ];
  const form = r('form', {
    fieldsHtml: fields.map(({ label, ...control }) => {
      const id = 'shared-picker-' + control.name;
      return r('field', {
        label,
        controlId: id,
        controlHtml: r('input', { ...control, id, required: true }),
      });
    }).join('') + '<output aria-live="polite" hidden></output>',
    actionsHtml: r('button', { type: 'submit', variant: 'primary', label: 'Show form values', disabled: true }),
  });
  return {
    ...D(
      'Shared date and time pickers',
      form,
      'Apply a selection, then show the three values this form would submit. The date and time fields keep their native ranges and increments.',
    ),
    sharedPicker: true,
  };
}

const leadColumns = [
  ['lead', 'Lead'],
  ['service', 'Service'],
  ['stage', 'Stage'],
  ['visits', 'Visits'],
  ['fee', 'Fee'],
];
const leadRows = [
  ['Garcia', 'Panel upgrade', 'Scheduled', '2', '$85'],
  ['Lee', 'Lighting repair', 'Quoted', '1', '$55'],
  ['Nguyen', 'EV charger install', 'New', '1', '$65'],
  ['Patel', 'Service call', 'Delivered', '3', '$45'],
];

function responsiveLeadDemo(r, live, name, props) {
  const width = `demo-${name}-width`;
  const controls = [
    r('segmented-control', {
      legend: 'Maximum width in pixels',
      name: width,
      value: '1000',
      options: ['320', '640', '1000'].map((value) => ({ value, label: value })),
    }),
    r('segmented-control', {
      legend: 'Reading order',
      name: `demo-${name}-orientation`,
      value: 'item',
      options: [
        { value: 'item', label: 'By item' },
        { value: 'metric', label: 'By metric' },
      ],
    }),
  ];
  live?.({ name, props, responsive: true, selector: '[data-bn-responsive-preview] table' });
  return [
    D(
      'Delivered leads',
      `<section data-bn-table-example>
        <header data-bn-responsive-controls hidden>${controls.join('')}<small role="status"></small></header>
        <section data-bn-responsive-preview aria-label="Table preview">${r(name, props)}</section>
      </section>`,
      'Choose a maximum width. The preview fits the space available. Group by lead or compare one field across leads.',
    ),
  ];
}

function withTrigger(id, label, html) {
  const closed = html.replace(/\sopen(?=[\s>])/g, '');
  return `<p><button type="button" data-bn-dialog-trigger="${id}">${label}</button></p>${closed}`;
}

/**
 * Demo factories take (renderTrinity, renderTrinityVm, live). A demo
 * with behaviour calls live(spec) with the very props it renders
 * from, and the page ships those specs to public/specimens.js as
 * JSON; the boot mounts each one — it builds the component's view
 * model from the spec's props and hydrates the component's own
 * template in place of the server render. One source: the props a
 * specimen renders with are the props its behaviour runs on. A spec
 * is { name, props, selector?, open?, responsive? }: selector overrides the boot's
 * default root match when a page stages two of a kind, and open
 * stages a dialog-family specimen open in flow, as its render does.
 */
export const trinityDemos = {
  button: (r) => [
    D(
      'Variants',
      [
        r('button', { label: 'Save draft' }),
        r('button', { label: 'Publish', variant: 'primary' }),
        r('button', { label: 'Cancel', variant: 'ghost' }),
        r('button', { label: 'Delete', variant: 'destructive' }),
        r('button', { label: 'Working', variant: 'primary', disabled: true }),
      ].join('\n'),
    ),
    D(
      'The link form',
      r('button', { label: 'Read the docs', variant: 'primary', href: '#' }),
      'With an href, the same component renders a link carrying the variant — navigation is not a second component.',
    ),
  ],
  input: (r) => [
    sharedPickerDemo(r),
    labelled('Email', 'demo-email', r('input', { id: 'demo-email', type: 'email', value: '' })),
    labelled(
      'Search',
      'demo-search',
      r('input', { id: 'demo-search', type: 'search', value: 'panel' }),
    ),

    D(
      'Sizes',
      [
        r('input', {
          id: 'demo-input-sm',
          variant: 'sm',
          value: '',
          placeholder: 'Small · 16px type',
        }),
        r('input', { id: 'demo-input-md', value: '', placeholder: 'Default · 17px type' }),
        r('input', { id: 'demo-input-lg', variant: 'lg', value: '', placeholder: 'Large · 52px' }),
      ].join('\n'),
      'Every size keeps a 44px target and at least 16px type, so iOS never zooms on focus.',
    ),
    D(
      'Disabled and read-only',
      [
        r('input', { id: 'demo-input-disabled', value: 'Locked by admin', disabled: true }),
        r('input', { id: 'demo-input-readonly', value: 'JOB-20431', readonly: true }),
      ].join('\n'),
      'Read-only stays focusable and selectable; disabled leaves the tab order.',
    ),
    D(
      'Native types',
      [
        r('field', {
          label: 'Phone',
          controlId: 'demo-input-tel',
          hint: 'For international numbers, include the country code.',
          controlHtml: r('input', {
            id: 'demo-input-tel',
            type: 'tel',
            name: 'phone',
            phoneCountry: 'US',
            autocomplete: 'tel',
            placeholder: '(202) 555-0110',
          }),
        }),
        r('field', {
          label: 'Website',
          controlId: 'demo-input-url',
          controlHtml: r('input', {
            id: 'demo-input-url',
            type: 'url',
            placeholder: 'https://example.com',
          }),
        }),
        r('field', {
          label: 'Appointment date',
          controlId: 'demo-input-date',
          controlHtml: r('input', {
            id: 'demo-input-date', type: 'date', name: 'date', value: '2026-11-02',
            min: '2026-11-02', max: '2026-11-30', step: 2,
          }),
        }),
        r('field', {
          label: 'Start time',
          controlId: 'demo-input-time',
          controlHtml: r('input', {
            id: 'demo-input-time', type: 'time', name: 'time', value: '09:30',
            min: '09:00', max: '17:00', step: 900,
          }),
        }),
      ].join('\n'),
      'Phone uses the telephone keyboard and formats US numbers as you edit. Date and time keep their native pickers, bounds and increments.',
    ),
  ],
  field: (r) => [
    D(
      'With a hint',
      r('field', {
        label: 'Email',
        controlId: 'demo-field-email',
        controlHtml: r('input', {
          id: 'demo-field-email',
          type: 'email',
          value: '',
          required: true,
          autocomplete: 'email',
          placeholder: 'name@example.com',
        }),
        hint: 'We only email about your jobs.',
      }),
      'Type an address and leave the field: an invalid one reports, and the report clears as you fix it.',
    ),
    D(
      'Pattern and range',
      [
        r('field', {
          label: 'ZIP code',
          controlId: 'demo-field-zip',
          controlHtml: r('input', {
            id: 'demo-field-zip',
            value: '',
            inputmode: 'numeric',
            pattern: '[0-9]{5}',
            minlength: 5,
            maxlength: 5,
            required: true,
            title: 'Enter a five-digit ZIP code.',
          }),
          hint: 'Five digits.',
        }),
        r('field', {
          label: 'Crew size',
          controlId: 'demo-field-crew',
          controlHtml: r('input', {
            id: 'demo-field-crew',
            type: 'number',
            value: '2',
            min: 1,
            max: 12,
            step: 1,
          }),
          hint: 'Use a whole number from 1 to 12.',
        }),
      ].join('\n'),
      'The browser’s constraint validation is the source: required, type, pattern, min and max.',
    ),
    D(
      'With an error',
      r('field', {
        label: 'Email',
        controlId: 'demo-field-email2',
        controlHtml: r('input', {
          id: 'demo-field-email2',
          type: 'email',
          value: 'not-an-email',
          invalid: true,
        }),
        hint: 'We only email about your jobs.',
        error: 'Enter a valid email address.',
      }),
      'The hint swaps for the error; the field, not a banner, reports it.',
    ),

    D(
      'Required and optional',
      [
        r('field', {
          label: 'Full name',
          required: true,
          controlId: 'demo-field-name',
          controlHtml: r('input', {
            id: 'demo-field-name',
            value: '',
            required: true,
            autocomplete: 'name',
          }),
        }),
        r('field', {
          label: 'Company',
          optional: true,
          controlId: 'demo-field-company',
          controlHtml: r('input', {
            id: 'demo-field-company',
            value: '',
            autocomplete: 'organization',
          }),
        }),
      ].join('\n'),
      'The mark is visual; the control’s own required is what a screen reader announces.',
    ),
    D(
      'Password with Show',
      r('field', {
        label: 'Password',
        controlId: 'demo-field-password',
        reveal: true,
        controlHtml: r('input', {
          id: 'demo-field-password',
          type: 'password',
          value: '',
          autocomplete: 'new-password',
          minlength: 8,
        }),
        hint: 'At least 8 characters.',
      }),
      'Show is a toggle button (aria-pressed) that swaps the type; the value never leaves the input.',
    ),
    D(
      'Search with Clear',
      r('field', {
        label: 'Search jobs',
        controlId: 'demo-field-search',
        clearable: true,
        value: 'panel upgrade',
        controlHtml: r('input', {
          id: 'demo-field-search',
          type: 'search',
          value: 'panel upgrade',
        }),
      }),
      'Clear appears only while there is text, empties the input and returns focus to it.',
    ),
    D(
      'Number stepper',
      r('field', {
        label: 'Crew',
        controlId: 'demo-field-stepper',
        stepper: true,
        suffix: 'people',
        controlHtml: r('input', {
          id: 'demo-field-stepper',
          type: 'number',
          value: '2',
          min: 1,
          max: 12,
        }),
        hint: 'From 1 to 12.',
      }),
      'The − and + buttons step the native input and disable at its min and max.',
    ),
    D(
      'Prefix and suffix',
      [
        r('field', {
          label: 'Quote',
          controlId: 'demo-field-price',
          prefix: '$',
          suffix: 'USD',
          controlHtml: r('input', {
            id: 'demo-field-price',
            type: 'number',
            value: '1250',
            min: 0,
            step: 0.01,
            inputmode: 'decimal',
          }),
        }),
        r('field', {
          label: 'Website',
          controlId: 'demo-field-site',
          prefix: 'https://',
          controlHtml: r('input', {
            id: 'demo-field-site',
            value: '',
            placeholder: 'example.com',
            autocomplete: 'url',
          }),
        }),
      ].join('\n'),
      'Affixes sit inside the box and join the control’s description.',
    ),
    D(
      'Trailing button',
      r('field', {
        label: 'Promo code',
        controlId: 'demo-field-promo',
        trailingHtml: r('button', { label: 'Apply', variant: 'primary' }),
        controlHtml: r('input', { id: 'demo-field-promo', value: '', autocomplete: 'off' }),
      }),
      'A caller’s button keeps its variant and joins the box edge.',
    ),
    D(
      'Success',
      r('field', {
        label: 'Username',
        controlId: 'demo-field-user',
        controlHtml: r('input', {
          id: 'demo-field-user',
          value: 'warren',
          autocomplete: 'username',
        }),
        success: 'That name is available.',
      }),
      'A confirmation in an output; an error replaces it.',
    ),
    D(
      'Auto-grow with a count',
      r('field', {
        label: 'Notes for the crew',
        controlId: 'demo-field-notes',
        maxlength: 140,
        value: 'Gate code 4211.',
        controlHtml: r('textarea', {
          id: 'demo-field-notes',
          rows: 2,
          maxlength: 140,
          value: 'Gate code 4211.',
        }),
        hint: 'Shown on the work order.',
      }),
      'The textarea grows with its text (CSS field-sizing, with a script fallback) and the count updates live.',
    ),
    D(
      'Inline label',
      r('field', {
        variant: 'inline',
        label: 'Job number',
        controlId: 'demo-field-inline',
        controlHtml: r('input', { id: 'demo-field-inline', value: '', placeholder: 'JOB-00000' }),
        hint: 'Stacks under 576px.',
      }),
      'The label sits beside the control where there is room.',
    ),
    D(
      'One-time code',
      r('field', {
        variant: 'code',
        label: 'Verification code',
        controlId: 'demo-field-code',
        name: 'code',
        length: 6,
        hint: 'Sent to your phone. Paste or type it.',
      }),
      'Paste, type or iOS autofill spreads across the boxes; Backspace and the arrows move between them.',
    ),
    D(
      'File drop zone',
      r('field', {
        variant: 'drop',
        label: 'Drop photos here or browse',
        controlId: 'demo-field-files',
        controlHtml: r('input', {
          id: 'demo-field-files',
          type: 'file',
          value: '',
          multiple: true,
          accept: 'image/*,.pdf',
        }),
        hint: 'Images or PDF.',
      }),
      'The native file input lies over the zone, so click, keyboard and drop all work without script.',
    ),
    D(
      'Group',
      r('form', {
        name: 'demo-address',
        fieldsHtml: [
          '<fieldset><legend>Site address</legend>',
          r('field', {
            label: 'Street',
            controlId: 'demo-group-street',
            controlHtml: r('input', {
              id: 'demo-group-street',
              value: '',
              autocomplete: 'street-address',
            }),
          }),
          r('field', {
            label: 'City',
            controlId: 'demo-group-city',
            controlHtml: r('input', {
              id: 'demo-group-city',
              value: '',
              autocomplete: 'address-level2',
            }),
          }),
          '</fieldset>',
        ].join('\n'),
      }),
      'A fieldset with a legend groups related fields; screen readers announce the legend.',
    ),
  ],
  textarea: (r) => [
    D('Notes', r('textarea', { id: 'demo-notes', rows: 3, value: 'Gate code 4211. Dog on site.' })),
  ],
  select: (r, _vm, live) => {
    const options = [
      { value: 'electrical', label: 'Electrical' },
      { value: 'plumbing', label: 'Plumbing' },
      { value: 'hvac', label: 'HVAC' },
    ];
    const props = { id: 'demo-trade', name: 'trade', value: 'hvac', label: 'Trade', options };
    live?.({ name: 'select', props });
    const example = (control) =>
      '<form method="get" data-variant="default" action="/components/select/" aria-label="' +
      control.label +
      ' example">' +
      r('field', {
        label: control.label,
        controlId: control.id,
        controlHtml: r('select', control),
      }) +
      '<footer>' +
      r('button', { label: 'Try form submission', type: 'submit', variant: 'primary' }) +
      '</footer></form>';
    return [
      D(
        'Trade, popover',
        example(props),
        'Focus Trade and press an arrow key to open. Move to a choice and press Enter or Space. Escape keeps the previous value. Submit to see the chosen trade value in the URL.',
      ),
      D(
        'The native variant',
        example({ ...props, id: 'demo-trade-native', label: 'Trade (native)', variant: 'native' }),
        'The browser manages the native select and submits its value without hydration.',
      ),
    ];
  },
  checkbox: (r) => [
    D(
      'Add-ons',
      [
        // Each checkbox tracks its own checked state. Apps can use
        // onToggle to associate a change with the corresponding add-on.
        r('checkbox', {
          label: 'Permit handling',
          checked: true,
        }),
        r('checkbox', { label: 'Surge protection', checked: false }),
      ].join('\n'),
    ),
  ],
  radio: (r) => [
    D(
      'Plan',
      r('radio', {
        legend: 'Plan',
        name: 'demo-plan',
        value: 'schedule',
        options: [
          { value: 'leads', label: 'Pay per delivered lead' },
          { value: 'schedule', label: 'Leads + schedule management' },
        ],
      }),
    ),
  ],
  toggle: (r) => [
    D(
      'Notifications',
      [
        r('toggle', { label: 'Email notifications', checked: true }),
        r('toggle', { label: 'Text notifications', checked: false }),
      ].join('\n'),
    ),
  ],
  combobox: (r, _vm, live) => {
    const options = [
      { value: 'orange', label: 'Orange County' },
      { value: 'la', label: 'Los Angeles' },
      { value: 'riverside', label: 'Riverside' },
    ];
    // Composes closed — the popup's rest state. The mount opens it
    // on focus from these same props and the model filters purely
    // by the field text; the field's starting text names the active
    // option, as it did when the boot wired the popup by hand.
    const props = {
      id: 'demo-combo',
      label: 'County',
      inputHtml: r('input', {
        id: 'demo-combo',
        type: 'search',
        value: 'Orange County',
      }),
      options,
      activeValue: 'orange',
    };
    live?.({ name: 'combobox', props });
    return [labelled(props.label, props.id, r('combobox', props))];
  },
  multiselect: (r, _vm, live) => {
    // Every option carries its own chip dismiss control, named for the
    // chip it removes ("Remove EV charging"), so a chip the visitor adds
    // at runtime dismisses exactly like the staged one and a screen
    // reader never hears a row of identical "Remove" buttons.
    const dismiss = (label) => r('button', { label: `Remove ${label}`, variant: 'ghost' });
    const options = [
      { value: 'ev', label: 'EV charging' },
      { value: 'panel', label: 'Panel upgrade' },
      { value: 'lighting', label: 'Lighting' },
    ].map((option) => ({ ...option, dismissHtml: dismiss(option.label) }));
    // Composes closed, one chip already chosen. The mount drives the
    // popup and the chip set from these same props.
    const props = {
      id: 'demo-trades',
      label: 'Trades',
      inputHtml: r('input', { id: 'demo-trades', type: 'search', value: '' }),
      selected: [options[0]],
      options,
    };
    live?.({ name: 'multiselect', props });
    return [labelled(props.label, props.id, r('multiselect', props))];
  },
  'search-field': (r, _vm, live) => {
    const props = {
      label: 'Search leads',
      controlId: 'demo-lead-q',
      name: 'lead-search',
      value: 'panel',
      submitHtml: r('button', { label: 'Search', variant: 'primary' }),
    };
    live?.({ name: 'search-field', props });
    return [D('Search leads', r('search-field', props))];
  },
  form: (r, _vm, live) => {
    const props = {
      name: 'demo-quote',
      heading: 'Request a quote',
      fieldsHtml:
        r('field', {
          label: 'Name',
          controlId: 'demo-q-name',
          controlHtml: r('input', {
            id: 'demo-q-name',
            value: '',
            required: true,
            autocomplete: 'name',
          }),
          hint: 'Whoever the crew should ask for on site.',
        }) +
        r('field', {
          label: 'Email',
          controlId: 'demo-q-email',
          controlHtml: r('input', {
            id: 'demo-q-email',
            type: 'email',
            value: '',
            required: true,
            autocomplete: 'email',
          }),
          hint: 'We send the exact quote here.',
        }),
      actionsHtml:
        r('button', { label: 'Cancel', variant: 'ghost' }) +
        r('button', { label: 'Request quote', variant: 'primary', type: 'submit' }),
      statusMessage: 'Quote requested — we’ll email you shortly.',
    };
    live?.({ name: 'form', props });
    return [D('Request a quote', r('form', props))];
  },
  'choice-group': (r) => [
    D(
      'Pick a plan',
      r('choice-group', {
        legend: 'Pick a plan',
        name: 'demo-cg-plan',
        value: 'schedule',
        options: [
          {
            value: 'leads',
            contentHtml: r('card', {
              title: 'Pay per delivered lead',
              body: 'One flat price per lead delivered into your schedule. No subscription, no tiers.',
            }),
          },
          {
            value: 'schedule',
            contentHtml: r('card', {
              title: 'Leads + schedule management',
              body: 'Auto-booking inside your availability windows, with instant notification and undo.',
            }),
          },
          {
            value: 'platform',
            contentHtml: r('card', {
              title: 'Full platform',
              body: 'Every job from first click to payment.',
            }),
          },
        ],
      }),
      'Cards as the substrate — the choice behavior is identical over rows, buttons, or cards.',
    ),
  ],
  'segmented-control': (r) => [
    D(
      'Calendar view',
      r('segmented-control', {
        legend: 'Calendar view',
        name: 'demo-cal-view',
        value: 'month',
        options: [
          { value: 'month', label: 'Month' },
          { value: 'schedule', label: 'Schedule' },
        ],
      }),
    ),
  ],
  stepper: (r) => [
    D(
      'The job flow',
      r('stepper', {
        name: 'demo-job-flow',
        current: 'confirm',
        steps: [
          { value: 'quote', label: 'Quote', detail: 'Exact price up front' },
          { value: 'confirm', label: 'Confirm', detail: 'Both ends confirm' },
          { value: 'schedule', label: 'Schedule', detail: 'In your windows' },
          { value: 'pay', label: 'Pay', detail: 'When the job is done' },
        ],
      }),
    ),
  ],
  rating: (r) => [
    D(
      'Rate this job',
      r('rating', {
        legend: 'Rate this job',
        name: 'demo-rating',
        value: 4,
        starHtml:
          '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2l2.9 6.6 7.1.6-5.4 4.7 1.6 7-6.2-3.7-6.2 3.7 1.6-7L2 9.2l7.1-.6z"/></svg>',
      }),
    ),
  ],
  alert: (r, _vm, live) => {
    const dismissHtml = r('button', { label: 'Dismiss', variant: 'ghost' });
    const info = {
      title: 'Schedule updated',
      body: 'Two crews are out today; afternoon windows shifted by an hour.',
      dismissHtml,
    };
    const danger = {
      title: 'Payment failed',
      body: 'The card on file was declined. Ask the customer for another method.',
      variant: 'danger',
      dismissHtml,
    };
    live?.({ name: 'alert', props: info });
    live?.({ name: 'alert', props: danger, selector: 'aside[data-variant="danger"]' });
    return [D('Tones', [r('alert', info), r('alert', danger)].join('\n'))];
  },
  progress: (r) => [
    D('Upload, 60%', r('progress', { value: 60 })),
    D('Indeterminate', r('progress', {})),
  ],
  spinner: (r) => [
    D(
      'Inline and blocked sizes',
      [
        r('spinner', { label: 'Loading leads' }),
        r('spinner', { label: 'Importing', size: 'sm' }),
        r('spinner', { label: 'Running report', size: 'lg' }),
      ].join('\n'),
    ),
  ],
  skeleton: (r) => [
    D(
      'Text and shapes',
      [
        r('skeleton', { variant: 'skeleton-text' }),
        r('skeleton', { variant: 'skeleton-text', size: 'lg' }),
        r('skeleton', { variant: 'skeleton-circle', size: 'sm' }),
        r('skeleton', { variant: 'skeleton-rect' }),
      ].join('\n'),
    ),
  ],
  divider: (r) => [
    D('Default and strong', [r('divider', {}), r('divider', { variant: 'strong' })].join('\n')),
  ],
  tag: (r) => [
    D(
      'Tones and removal',
      [
        r('tag', { label: 'Panel upgrade', value: 'panel' }),
        r('tag', { label: 'Scheduled', value: 'scheduled', variant: 'info' }),
        r('tag', { label: 'Paid', value: 'paid', variant: 'success' }),
        r('tag', { label: 'Overdue', value: 'overdue', variant: 'warning' }),
        r('tag', { label: 'Declined', value: 'declined', variant: 'danger' }),
        r('tag', { label: 'Archived', value: 'archived', removable: true }),
      ].join('\n'),
    ),
  ],
  badge: (r) => [
    D(
      'Tones',
      [
        r('badge', { label: 'Paid', variant: 'success' }),
        r('badge', { label: 'Beta', variant: 'info' }),
        r('badge', { label: 'Overdue', variant: 'danger' }),
        r('badge', { label: '12 delivered', variant: 'success' }),
      ].join('\n'),
    ),
  ],
  toast: (r, _vm, live) => {
    const dismissHtml = r('button', { label: 'Dismiss', variant: 'ghost' });
    const props = {
      items: [
        { message: 'Lead delivered — Garcia, panel upgrade', tone: 'success', dismissHtml },
        { message: 'Payment failed — retry scheduled', tone: 'danger', dismissHtml },
      ],
    };
    live?.({ name: 'toast', props });
    return [D('Stack', r('toast', props))];
  },
  'empty-state': (r) => [
    D(
      'No leads yet',
      r('empty-state', {
        title: 'No leads yet',
        body: 'Delivered leads land here — priced flat per service, tracked from quote to payment.',
        mediaHtml: r('avatar', { initials: 'GP' }),
        actionHtml: r('button', { label: 'Open the quote form', variant: 'primary' }),
      }),
    ),
  ],
  card: (r) => [
    D(
      'Job card',
      r('card', {
        title: 'Panel upgrade — 200A service',
        body: 'Permit pulled. Materials on site. Progress is tracked against the quote.',
        footerHtml: r('button', { label: 'Open job', variant: 'primary' }),
      }),
    ),
  ],
  avatar: (r) => [
    D(
      'Initials and tones',
      [
        r('avatar', { initials: 'WD', variant: 'tone-0' }),
        r('avatar', { initials: 'OS', variant: 'tone-1' }),
        r('avatar', { initials: 'KC', variant: 'tone-3' }),
        r('avatar', { initials: 'GP', variant: 'default' }),
      ].join('\n'),
    ),
  ],
  accordion: (r) => [
    D(
      'Questions',
      [
        r('accordion', {
          summary: 'What does a delivered lead cost?',
          bodyHtml:
            '<p>One flat price per service, the same whatever source the lead came from.</p>',
          open: true,
        }),
        r('accordion', {
          summary: 'When is the fee charged?',
          bodyHtml:
            '<p>When the lead is delivered into your schedule — never for a search or a click.</p>',
        }),
      ].join('\n'),
    ),
  ],
  tabs: (r, _vm, live) => {
    const props = {
      id: 'demo-job',
      label: 'Job views',
      name: 'demo-job-tabs',
      tabs: [
        {
          value: 'details',
          label: 'Details',
          panelHtml:
            '<p>Panel upgrade — 200A service. Permit pulled, materials on site, quoted at $2,400 exactly.</p>',
        },
        {
          value: 'activity',
          label: 'Activity',
          panelHtml:
            '<p>Quote sent Monday. The customer confirmed in-platform Tuesday; the crew is booked for the 26th.</p>',
        },
        {
          value: 'billing',
          label: 'Billing',
          panelHtml:
            '<p>Flat lead fee charged on delivery. The job invoice is issued when the work is done.</p>',
        },
      ],
    };
    live?.({ name: 'tabs', props });
    return [D('Job views', r('tabs', props))];
  },
  table: (r, _vm, live) =>
    responsiveLeadDemo(r, live, 'table', {
      variant: 'striped',
      orientation: 'item',
      caption: 'Delivered leads this week',
      columns: leadColumns.map(([, label]) => label),
      rows: leadRows.map(([lead, service, stage, visits, fee]) => [
        { text: lead, header: true }, service, { text: stage, card: 'status' },
        { text: visits, card: 'summary' }, { text: fee, card: 'summary' },
      ]),
      numeric: [3, 4],
    }),
  datagrid: (r, _vm, live) =>
    responsiveLeadDemo(r, live, 'datagrid', {
      caption: 'Delivered leads this week',
      selectable: true,
      selectAllHtml: r('checkbox', { label: 'Select all' }),
      columns: leadColumns.map(([key, label]) =>
        key === 'lead'
          ? { key, label, sort: 'ascending', sortHtml: r('button', { label, variant: 'ghost' }) }
          : { key, label, card: key === 'stage' ? 'status' : ['visits', 'fee'].includes(key) ? 'summary' : undefined },
      ),
      rows: leadRows.map((cells) => ({
        id: cells[0].toLowerCase(),
        cells,
        selectHtml: r('checkbox', { label: `Select ${cells[0]}` }),
      })),
    }),
  tree: (r, _vm, live) => {
    const props = {
      items: [
        {
          label: 'Services',
          expanded: true,
          toggleHtml: r('button', { label: 'Services', variant: 'ghost' }),
          childrenHtml: r('tree', {
            nested: true,
            items: [{ label: 'Panel upgrade' }, { label: 'EV charger' }, { label: 'Lighting' }],
          }),
        },
        { label: 'Settings' },
      ],
    };
    live?.({ name: 'tree', props });
    return [D('Services', r('tree', props))];
  },
  virtualizer: (r, _vm, live) => {
    // The label is a template so the mount can rebuild any row the
    // window scrolls to — one source for the server render and the
    // mounted list.
    const labelTemplate = 'Lead {n} — Orange County';
    const props = {
      id: 'demo-leads',
      total: 100,
      scrollTop: 0,
      rowHeight: 44,
      viewportRows: 8,
      overscan: 2,
    };
    live?.({ name: 'virtualizer', props, labelTemplate });
    return [
      D(
        'One hundred leads, eight in the DOM',
        r('virtualizer', {
          ...props,
          labelFor: (i) => labelTemplate.replace('{n}', String(i + 1)),
        }),
      ),
    ];
  },
  calendar: (r, _vm, live) => {
    const props = { year: 2026, month: 10, today: '2026-10-24', selected: '2026-10-26' };
    live?.({ name: 'calendar', props, selector: 'section[data-variant="month"]' });
    return [
      D(
        'October 2026',
        r('calendar', props),
        'Previous and Next page the month; the title announces it.',
      ),
      D(
        'Schedule',
        r('calendar', {
          year: 2026,
          month: 10,
          today: '2026-10-24',
          variant: 'schedule',
          events: [
            {
              date: '2026-10-26',
              title: 'Garcia — panel upgrade',
              at: '2026-10-26T09:00',
              timeLabel: '9:00 AM',
            },
            {
              date: '2026-10-26',
              title: 'Nguyen — site survey',
              at: '2026-10-26T13:00',
              timeLabel: '1:00 PM',
            },
            {
              date: '2026-10-27',
              title: 'Patel — EV charger',
              at: '2026-10-27T10:30',
              timeLabel: '10:30 AM',
            },
          ],
        }),
      ),
    ];
  },
  pipeline: (r) => [
    D(
      'The board',
      r('pipeline', {
        columns: [
          {
            title: 'Quoted',
            cardsHtml: [r('card', { title: 'Garcia', body: 'Panel upgrade — $2,400' })],
          },
          {
            title: 'Scheduled',
            cardsHtml: [r('card', { title: 'Nguyen', body: 'EV charger — Mon 9 AM' })],
          },
          {
            title: 'Paid',
            cardsHtml: [r('card', { title: 'Patel', body: 'Service call — $180' })],
          },
        ],
      }),
    ),
  ],
  breadcrumb: (r) => [
    D(
      'Trail',
      r('breadcrumb', {
        items: [
          { label: 'Home', href: '#' },
          { label: 'Components', href: '#' },
          { label: 'Catalog' },
        ],
      }),
    ),
  ],
  pagination: (r) => [D('Page 3 of 8', r('pagination', { page: 3, pages: 8 }))],
  'list-group': (r) => [
    D(
      'Settings',
      r('list-group', {
        items: [
          {
            label: 'Email notifications',
            trailingHtml: r('badge', { label: 'On', variant: 'success' }),
          },
          { label: 'Plan', trailingHtml: r('badge', { label: 'Beta', variant: 'info' }) },
          {
            label: 'Jobs this month',
            trailingHtml: r('badge', { label: '12 delivered', variant: 'success' }),
          },
        ],
      }),
    ),
  ],
  toolbar: (r, _vm, live) => {
    // The overflow composes as the component renders it — no string
    // surgery on the output. The toolbar's own model owns the More
    // toggle; the mount hydrates it.
    const props = {
      label: 'Lead actions',
      actionsHtml:
        r('button', { label: 'New lead', variant: 'primary' }) +
        r('button', { label: 'Import', variant: 'ghost' }),
      overflowHtml: r('dropdown-menu', {
        label: 'More lead actions',
        items: [{ label: 'Export leads' }, { label: 'Archive delivered' }],
      }),
      overflowOpen: true,
    };
    live?.({ name: 'toolbar', props });
    return [D('Lead actions, with overflow', r('toolbar', props))];
  },
  'theme-toggle': (r, _vm, live) => {
    live?.({ name: 'theme-toggle', props: {} });
    return [
      D(
        'Appearance',
        r('theme-toggle', {}),
        'Live — it stamps this document and the token sheet answers.',
      ),
    ];
  },
  dialog: (r, _vm, live) => {
    const closeHtml = r('button', { label: 'Close', variant: 'ghost' });
    // Only Cancel submits to the dialog. The example actions stay inert.
    const cancelHtml = `<form method="dialog">${r('button', {
      label: 'Cancel',
      variant: 'ghost',
      type: 'submit',
    })}</form>`;
    const archive = {
      id: 'demo-archive-dialog',
      title: 'Archive this job?',
      body: 'Archived jobs leave the board but keep their history.',
      closeHtml,
      footerHtml: cancelHtml + r('button', { label: 'Archive', variant: 'primary' }),
    };
    const destructive = {
      id: 'demo-delete-dialog',
      title: 'Delete this lead?',
      variant: 'destructive',
      body: 'The destructive variant re-points the dialog tokens by scope — the footer button below is a plain default button.',
      closeHtml,
      footerHtml: cancelHtml + r('button', { label: 'Delete lead' }),
    };
    live?.({ name: 'dialog', props: archive });
    live?.({
      name: 'dialog',
      props: destructive,
      selector: 'dialog[data-variant="destructive"]',
    });
    return [
      D('Archive', withTrigger('demo-archive-dialog', 'Archive this job', r('dialog', archive))),
      D(
        'Delete, destructive',
        withTrigger('demo-delete-dialog', 'Delete this lead', r('dialog', destructive)),
      ),
    ];
  },
  drawer: (r, _vm, live) => {
    const props = {
      id: 'demo-drawer',
      title: 'Garcia — panel upgrade',
      body: 'Quoted $2,400. Site survey done, permit pulled, awaiting the bilateral confirmation.',
      closeHtml: r('button', { label: 'Close', variant: 'ghost' }),
      footerHtml: r('button', { label: 'Open job', variant: 'primary' }),
    };
    live?.({ name: 'drawer', props });
    return [D('Lead detail', withTrigger('demo-drawer', 'Open lead detail', r('drawer', props)))];
  },
  'dropdown-menu': (r, _vm, live) => {
    const props = {
      label: 'Lead actions',
      items: [
        { label: 'Open lead', href: '#' },
        { label: 'Call customer' },
        { separator: true },
        { label: 'Archive' },
      ],
    };
    live?.({ name: 'dropdown-menu', props });
    return [D('Lead actions', r('dropdown-menu', props))];
  },
  'command-palette': (r, _vm, live) => {
    const props = {
      id: 'demo-palette',
      label: 'Command palette',
      activeValue: 'new-lead',
      searchHtml: r('field', {
        label: 'Search commands',
        controlId: 'demo-palette-search',
        controlHtml: r('input', {
          id: 'demo-palette-search',
          type: 'search',
          value: '',
        }),
      }),
      groups: [
        {
          heading: 'Leads',
          options: [
            { value: 'new-lead', label: 'New lead' },
            { value: 'import', label: 'Import leads' },
          ],
        },
        { heading: 'Jobs', options: [{ value: 'schedule', label: "Today's schedule" }] },
      ],
    };
    live?.({ name: 'command-palette', props });
    return [
      D(
        'Open',
        withTrigger('demo-palette-dialog', 'Open command palette', r('command-palette', props)),
      ),
    ];
  },
  tooltip: (r) => [
    D(
      'On a ghost button',
      r('tooltip', {
        text: 'Delivered into the schedule',
        invokerHtml: r('button', { label: 'What counts as delivered?', variant: 'ghost' }),
      }),
    ),
  ],
  popover: (r) => [
    D(
      'Waiting on the permit',
      r('popover', {
        id: 'demo-lead-popover',
        label: 'Lead details',
        triggerHtml: r('button', { label: 'Lead details', variant: 'ghost' }),
        contentHtml:
          '<p>Garcia — panel upgrade. Quoted $2,400. Permit submitted, awaiting inspection.</p>',
      }),
    ),
  ],
  hero: (r) => [
    D(
      'Stacked',
      r('hero', {
        headingLevel: 'h2',
        eyebrow: 'GreenPut',
        title: 'The operating system for trade contractors',
        lede: 'Lead to job to payment in one pipeline — priced flat per delivered lead.',
        actionsHtml:
          r('button', { label: 'Start a quote', variant: 'primary', href: '#' }) +
          r('button', { label: 'See how it works', variant: 'ghost', href: '#' }),
      }),
    ),
    D(
      'Overlay',
      r('hero', {
        variant: 'overlay',
        headingLevel: 'h2',
        title: 'Every job, one pipeline',
        lede: 'The caption rides the media on glass — eyebrow, title, lede and actions are the figcaption.',
        mediaHtml:
          '<svg viewBox="0 0 800 450" role="img" aria-label="Rooftops at sunset"><defs><linearGradient id="demo-hero-sky2" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f7b733"/><stop offset="1" stop-color="#e8920a"/></linearGradient></defs><rect width="800" height="450" fill="url(#demo-hero-sky2)"/><circle cx="620" cy="120" r="52" fill="#fff3d6"/><path d="M0 450 L300 250 L520 450 Z" fill="#3a2c14"/><path d="M380 450 L610 290 L800 450 Z" fill="#2a200e"/></svg>',
        actionsHtml: r('button', { label: 'Start a quote', variant: 'primary' }),
      }),
    ),
    D(
      'Split',
      r('hero', {
        variant: 'split',
        headingLevel: 'h2',
        eyebrow: 'Field notes',
        title: 'Quoted right, the first time',
        lede: 'Qualification so complete the quote is effectively the invoice.',
        mediaHtml:
          '<svg viewBox="0 0 800 450" role="img" aria-label="Rooftops at sunset"><defs><linearGradient id="demo-hero-sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f7b733"/><stop offset="1" stop-color="#e8920a"/></linearGradient></defs><rect width="800" height="450" fill="url(#demo-hero-sky)"/><circle cx="620" cy="120" r="52" fill="#fff3d6"/><path d="M0 450 L300 250 L520 450 Z" fill="#3a2c14"/><path d="M380 450 L610 290 L800 450 Z" fill="#2a200e"/></svg>',
      }),
    ),
  ],
  sidebar: (r) => [
    D(
      'Grouped destinations',
      r('sidebar', {
        label: 'Demo sections',
        sections: [
          {
            label: 'Start',
            items: [
              { label: 'Home', href: '#', current: true },
              { label: 'Compare', href: '#' },
              { label: 'Docs', href: '#' },
            ],
          },
          {
            label: 'Build',
            items: [
              { label: 'Playground', href: '#' },
              { label: 'Tasks', href: '#' },
            ],
          },
        ],
      }),
    ),
  ],
  'app-bar': (r) => [
    D(
      'The destinations, phone form',
      r('app-bar', {
        id: 'demo-tabs',
        label: 'Demo tabs',
        barLimit: 4,
        items: [
          { label: 'Home', href: '#' },
          { label: 'Compare', href: '#' },
          { label: 'Components', href: '#', current: true },
          { label: 'Docs', href: '#' },
          { label: 'Tasks', href: '#' },
        ],
      }),
      'Staged here in flow — on a narrow screen, this page’s own bottom bar is this component, live.',
    ),
  ],
  'app-shell': (r) => [
    D(
      'The pieces it composes',
      r('sidebar', {
        label: 'Demo sections',
        sections: [
          {
            label: 'Start',
            items: [
              { label: 'Home', href: '#', current: true },
              { label: 'Docs', href: '#' },
            ],
          },
        ],
      }),
      'You are looking at the composition: this page’s own frame is the app shell — the sidebar on the left (or the app bar below, on a phone), the one main in the middle. Its template is the three lines in the source below.',
    ),
  ],
  'code-block': (r) => [
    D(
      'Caption and code',
      r('code-block', {
        caption: 'counter.js',
        code: "import { signal } from '@basenative/runtime';\n\nconst count = signal(0);",
      }),
      'The code is data: it renders escaped, and the site’s highlighting pass colours it the same way it colours every block on the page.',
    ),
  ],
  'site-footer': (r) => [
    D(
      'Columns and a note',
      r('site-footer', {
        groups: [
          {
            label: 'Product',
            links: [
              { label: 'Components', href: '#' },
              { label: 'Docs', href: '#' },
            ],
          },
          {
            label: 'Project',
            links: [
              { label: 'Roadmap', href: '#' },
              { label: 'Tasks', href: '#' },
            ],
          },
        ],
        noteHtml: '<p>Built with BaseNative.</p>',
      }),
    ),
  ],
};

/** The catalog as the pages consume it: registry facts joined with copy. */
export function trinityCatalog(info) {
  return info.map((entry) => {
    const copy = trinityCopy[entry.name];
    if (!copy) throw new Error(`trinity-catalog: no copy for ${entry.name}`);
    return {
      slug: entry.name,
      name: entry.name,
      title: copy.title,
      tag: entry.root,
      variants: entry.variants,
      variantLabel: entry.variants.join(', '),
      summary: copy.summary,
      usage: copy.usage,
      categoryId: copy.category,
      categoryTitle: trinityCategories.find((c) => c.id === copy.category)?.title ?? copy.category,
      template: entry.template,
      styles: entry.styles,
      source: entry.source,
    };
  });
}

export function trinityCategoriesWith(entries) {
  return trinityCategories
    .map((cat) => ({ ...cat, components: entries.filter((e) => e.categoryId === cat.id) }))
    .filter((cat) => cat.components.length > 0);
}
