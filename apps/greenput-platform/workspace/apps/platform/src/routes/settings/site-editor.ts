import { isApiError } from '@basenative/fetch';
import type { PlatformDeps } from '../../deps.js';
import { el } from '../../lib/dom.js';
import { field } from '../shared/field.js';

type Values = Record<string, string>;
interface Revision {
  generation: number;
  draft: number | null;
  published: number | null;
  visibility: string;
  approved: boolean;
  launch: boolean;
  intake: boolean;
  blog: boolean;
  name: string;
  primary: string;
  headline: string;
  summary: string;
  pages: {
    path: string;
    title: string;
    info?: Values;
    post?: Values;
    linked: boolean;
  }[];
  history: { version: number; published_at: string }[];
  receipts: {
    review: string;
    generation: number;
    visibility: string;
    marketing: number | null;
    draft: number | null;
    approved: number;
    recordedAt: string;
  }[];
  review: {
    reference: string;
    reviewedAt: number;
    dns: boolean;
    tls: boolean;
    routing: boolean;
    consent: boolean;
  };
}

const panel = (title: string, ...children: Node[]) =>
  el(
    'details',
    { 'data-bn-editor-group': '' },
    el('summary', {}, title),
    el('section', {}, ...children),
  );
const note = (text: string) => el('p', { 'data-bn-secondary': '' }, text);
const button = (text: string, run: () => void) => {
  const b = el(
    'button',
    { type: 'button', 'data-bn-button': '', 'data-bn-variant': 'secondary' },
    text,
  );
  b.addEventListener('click', run);
  return b;
};
function input(
  name: string,
  label: string,
  value = '',
  max = 120,
  multiline = false,
) {
  const attrs = {
    name,
    required: true,
    'data-bn-input': '',
    maxlength: String(max),
  };
  return field(
    label + ' (required)',
    multiline
      ? el('textarea', { ...attrs, rows: '5' }, value)
      : el('input', { ...attrs, value }),
  );
}
function form(
  label: string,
  fields: Node[],
  save: (data: Values) => Promise<void>,
) {
  const submit = el(
    'button',
    { type: 'submit', 'data-bn-button': '', 'data-bn-variant': 'primary' },
    label,
  );
  const result = el('p', { role: 'status' });
  const node = el(
    'form',
    { method: 'post', 'aria-label': label },
    ...fields,
    submit,
    result,
  );
  node.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (submit.disabled) return;
    submit.disabled = true;
    result.textContent = 'Saving…';
    try {
      await save(
        Object.fromEntries(
          Array.from(new FormData(node), ([key, v]) => [key, String(v)]),
        ),
      );
      result.textContent = 'Saved.';
    } catch (err) {
      result.textContent = isApiError(err)
        ? err.message
        : err instanceof SyntaxError
          ? 'Check the JSON format.'
          : 'Could not save. Refresh and try again.';
    } finally {
      submit.disabled = false;
    }
  });
  return node;
}

export function websiteSetup(deps: PlatformDeps, active: () => boolean) {
  const path = '/api/sites/prepare';
  const result = el('div', { role: 'status' });
  const purposes = {
    marketing: 'Marketing',
    blog: 'Blog',
    intake: 'Coming soon with email signup',
    booking: 'Bookable services',
    private: 'Private application',
  };
  const purpose = el(
    'select',
    { name: 'purpose', 'data-bn-input': '' },
    ...Object.entries(purposes).map(([value, label]) =>
      el('option', { value }, label),
    ),
  );
  const plan = el('div', { 'data-bn-editor': '', 'aria-live': 'polite' });
  const describe = () => {
    const guidance: Record<string, string> = {
      intake:
        'Website only. Collect email addresses with consent, confirmation and an unsubscribe link. No trade, schedule or payment method is needed for this proposal.',
      booking:
        'Choose a shared service, review your rates and set availability in Settings. Saving a site proposal does not enable bookings.',
      blog: 'Start with a homepage. After review, add a post with its own address and preview it before publication.',
      private:
        'Keep public requests closed. Application permissions and private routes need their own review.',
      marketing:
        'Prepare your homepage, then add information pages and choose which ones appear in navigation.',
    };
    plan.replaceChildren(
      note(guidance[purpose.value] ?? 'Choose a site purpose.'),
    );
    if (purpose.value === 'booking')
      plan.append(
        el(
          'a',
          { href: '/settings?tab=services' },
          'Review services and pricing',
        ),
      );
  };
  purpose.addEventListener('change', describe);
  describe();
  const pending = async () => {
    const { data } = await deps.api.get<{
      data: { pending: { domain: string; revision: number }[] };
    }>(path);
    if (active())
      result.replaceChildren(
        ...data.pending.map((p) =>
          note(
            p.domain +
              ' · Proposal ' +
              p.revision +
              ' · Awaiting domain and owner review',
          ),
        ),
      );
  };
  const setup = form(
    'Save site proposal',
    [
      field('Purpose', purpose),
      plan,
      input('name', 'Business name', '', 80),
      input('domain', 'Domain without www', '', 245),
      input(
        'slug',
        'Site key, 2–24 lowercase letters, numbers or hyphens',
        '',
        24,
      ),
      input('primary', 'Brand color in #rrggbb format', '', 7),
      input('headline', 'Headline'),
      input('summary', 'Description, 20–160 characters', '', 160, true),
      note(
        'A proposal stays private. Ownership, DNS, TLS and service permissions need review before connection.',
      ),
    ],
    async (values) => {
      if (!active()) return;
      await deps.api.post(path, values);
      if (active()) {
        setup.reset();
        describe();
        await pending();
      }
    },
  );
  void pending().catch(() => {
    if (active()) result.textContent = 'Site proposals are unavailable.';
  });
  return panel(
    'Create a website',
    note(
      'Start with your workspace and brand. Choose services and pricing only if you offer them.',
    ),
    result,
    setup,
  );
}

export function siteEditor(
  deps: PlatformDeps,
  id: string,
  apex: string,
  current: () => boolean,
  onLoaded: () => void,
) {
  const root = el('section', { 'data-bn-card': '' });
  const status = el('p', { role: 'status', tabindex: '-1' });
  const body = el('div', { 'data-bn-editor': '' });
  root.append(el('h3', {}, 'Website'), status, body);
  const path = '/api/sites/' + encodeURIComponent(id) + '/editor';
  async function call<T>(action: string, values: Record<string, unknown> = {}) {
    if (!current()) throw new Error();
    const { data } =
      action === 'read'
        ? await deps.api.get<{ data: T }>(path)
        : await deps.api.post<{ data: T }>(path, {
            ...values,
            action,
          });
    if (!current()) throw new Error();
    return data;
  }
  function render(r: Revision, receipt = '') {
    onLoaded();
    status.textContent =
      receipt +
      ' ' +
      apex +
      ' · ' +
      r.visibility +
      ' · ' +
      (r.draft
        ? 'Draft ' + r.draft + (r.approved ? ' approved' : '')
        : 'No draft') +
      ' · ' +
      (r.published ? 'Publication ' + r.published : 'Unpublished');
    body.replaceChildren();
    const save = async (action: string, values: Record<string, unknown>) => {
      const next = await call<Revision>(action, {
        ...values,
        generation: r.generation,
      });
      render(next, 'Saved change ' + next.generation + '.');
      status.focus();
    };
    const edit = (
      title: string,
      action: string,
      fields: Node[],
      extra: Record<string, unknown> = {},
    ) =>
      panel(
        title,
        form('Save draft', [...fields], (values) =>
          save(action, { ...values, ...extra }),
        ),
      );
    body.append(
      edit('Home page', 'save', [
        input('headline', 'Headline', r.headline),
        input('summary', 'Description', r.summary, 360, true),
      ]),
      edit('Brand', 'brand', [
        input('displayName', 'Display name', r.name, 80),
        input('primary', 'Brand color', r.primary, 7),
      ]),
    );
    for (const kind of ['info', 'post'] as const) {
      if (kind === 'post' && !r.blog) continue;
      const action = kind === 'info' ? 'page' : 'post';
      const editor = (values?: Values, linked = true) => {
        const title =
          (values ? 'Edit ' : 'New ') +
          (kind === 'post' ? 'blog post' : 'page');
        const nav = el('input', {
          type: 'checkbox',
          name: 'nav',
          checked: linked,
        });
        const fields = [
          input('slug', 'URL ending', values?.slug, 64),
          input('title', 'Title', values?.title),
          input(
            'summary',
            'Summary',
            values?.summary,
            kind === 'info' ? 360 : 260,
            true,
          ),
        ];
        if (values)
          fields[0]?.querySelector('input')?.setAttribute('readonly', '');
        if (kind === 'post')
          fields.push(input('body', 'Post text', values?.body, 6000, true));
        fields.push(field('Show in navigation', nav));
        return panel(
          title + (values ? ' · ' + values.title : ''),
          form('Save draft', fields, (data) =>
            save(action, {
              ...values,
              ...data,
              editing: values?.slug,
              inNavigation: nav.checked,
            }),
          ),
        );
      };
      body.append(editor());
      for (const item of r.pages)
        if (item[kind]) body.append(editor(item[kind], item.linked));
    }
    const schema = el('pre', { 'data-bn-secondary': '' });
    const doc = input('document', 'Site JSON', '', 60000, true);
    const file = el('input', {
      type: 'file',
      accept: 'application/json,.json',
      'data-bn-input': '',
    });
    file.addEventListener('change', async () => {
      const selected = file.files?.[0];
      if (!selected) return;
      if (selected.size > 60000) {
        status.textContent = 'Choose a JSON file under 60 KB.';
        return;
      }
      const text = await selected.text();
      const area = doc.querySelector('textarea');
      if (current() && area) area.value = text;
    });
    body.append(
      panel(
        'Import a template',
        note(
          'Use a version 1 LandingPage. Keep the existing signup settings. Import replaces only the draft home page and site language.',
        ),
        button('View JSON schema', async () => {
          try {
            schema.textContent = JSON.stringify(await call('schema'), null, 2);
          } catch {
            status.textContent = 'Schema unavailable.';
          }
        }),
        schema,
        form(
          'Import draft',
          [field('Choose a JSON file or paste below', file), doc],
          (v) => save('import', { document: JSON.parse(v.document ?? '') }),
        ),
      ),
    );
    const checks = r.review;
    const readiness = panel(
      'Readiness and publication',
      note(
        'Domain review ' +
          checks.reference +
          ' · ' +
          new Date(checks.reviewedAt).toLocaleDateString(),
      ),
      note(
        'DNS, TLS, routing and consent · ' +
          ([checks.dns, checks.tls, checks.routing, checks.consent].every(
            Boolean,
          )
            ? 'Reviewed'
            : 'Review needed'),
      ),
      note('These are reviewed settings. Live serving evidence is separate.'),
    );
    body.append(readiness);
    const preview = el('div', { 'data-bn-editor': '' });
    const actions = el('div', { 'data-bn-editor-actions': '' });
    if (r.draft) {
      const picker = el(
        'select',
        { 'data-bn-input': '' },
        ...r.pages.map((p) =>
          el('option', { value: p.path }, p.title + ' · ' + p.path),
        ),
      );
      readiness.append(field('Preview draft', picker), actions, preview);
      for (const width of ['390', '100%'])
        actions.append(
          button(
            width === '390' ? 'Phone preview' : 'Full width preview',
            async () => {
              try {
                const data = await call<{ html: string }>('preview', {
                  generation: r.generation,
                  version: r.draft,
                  path: picker.value,
                });
                const frame = el('iframe', {
                  title: 'Private draft preview',
                  sandbox: '',
                  width,
                  height: '620',
                  referrerpolicy: 'no-referrer',
                });
                frame.srcdoc = data.html;
                preview.replaceChildren(frame);
              } catch {
                status.textContent = 'Refresh the draft to preview it.';
              }
            },
          ),
        );
    }
    if (!r.launch) {
      readiness.append(
        note('Release approval is unavailable for this domain.'),
      );
      return;
    }
    const confirm = (
      label: string,
      action: string,
      version: number | null,
      visibility?: string,
    ) => {
      const control = input('confirm', 'Type ' + apex + ' to confirm', '', 253);
      readiness.append(
        panel(
          label,
          form(
            label,
            [
              note(
                'This affects ' +
                  apex +
                  ' only. ' +
                  (action === 'visibility'
                    ? 'Target visibility is ' + visibility + '.'
                    : action === 'approve'
                      ? 'Approval leaves the serving revision unchanged.'
                      : 'The entire marketing site changes. Visibility stays ' +
                        r.visibility +
                        '.'),
              ),
              control,
            ],
            (values) => save(action, { ...values, version, visibility }),
          ),
        ),
      );
    };
    if (r.draft && r.draft !== r.published)
      confirm(
        (r.approved ? 'Publish' : 'Approve') + ' draft ' + r.draft,
        r.approved ? 'publish' : 'approve',
        r.draft,
      );
    if (r.published && r.visibility !== 'public')
      confirm(
        'Go live with revision ' + r.published,
        'visibility',
        r.published,
        'public',
      );
    if (r.visibility !== 'private')
      confirm('Make private', 'visibility', r.published, 'private');
    if (r.visibility !== 'coming-soon')
      confirm('Show coming soon', 'visibility', r.published, 'coming-soon');
    for (const saved of r.history)
      confirm(
        'Restore revision ' + saved.version + ' · ' + saved.published_at,
        'rollback',
        saved.version,
      );
    body.append(
      panel(
        'Change history',
        ...r.receipts.map((row) =>
          note(
            'Change ' +
              row.generation +
              ' · ' +
              row.recordedAt +
              ' · ' +
              row.review +
              ' · ' +
              row.visibility +
              ' · Draft ' +
              (row.draft ?? 'none') +
              (row.approved ? ' approved' : '') +
              ' · Publication ' +
              (row.marketing ?? 'none'),
          ),
        ),
      ),
    );
  }
  void call<Revision>('read')
    .then((data) => render(data))
    .catch((err) => {
      if (current())
        status.textContent = isApiError(err)
          ? err.message
          : 'Editing is unavailable for this domain.';
    });
  return root;
}
