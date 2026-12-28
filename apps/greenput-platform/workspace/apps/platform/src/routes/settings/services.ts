import { isApiError } from '@basenative/fetch';
import { SERVICE_TO_VERTICAL } from '@greenput/shared/models';
import type { ServiceDefinition } from '@greenput/shared/models';
import { createServicesApi } from '../../api/services.js';
import type {
  ServiceChange,
  ServiceListing,
  ServiceRevision,
} from '../../api/services.js';
import type { PlatformDeps } from '../../deps.js';
import { el } from '../../lib/dom.js';
import { formatCents, formatCurrency, parseDollars } from '../../lib/format.js';
import { statusBadge } from '../shared/badge.js';
import { field } from '../shared/field.js';

// Only keys in the existing service map can reach the pricing compiler.
// Never derive an offer, a rate or a qualifying answer from workspace copy.
const kinds = Object.keys(SERVICE_TO_VERTICAL).filter((key) =>
  /^[a-z][a-z0-9-]{0,63}$/.test(key),
);
const kindLabel = (slug: string) =>
  slug
    .replaceAll('-', ' ')
    .replace(/^ev /, 'EV ')
    .replace(/^hvac$/, 'HVAC')
    .replace(/^./, (first) => first.toUpperCase());
const money = (value: number) => formatCurrency(value, { cents: true });
const card = (...children: Node[]) =>
  el('section', { 'data-bn-card': '' }, ...children);
const actions = (...children: (HTMLElement | false)[]) =>
  el('div', { 'data-bn-editor-actions': '' }, ...children);
const text = (message: string) => el('p', {}, message);
const group = (label: string, ...children: Node[]) => {
  const id = 'service-fields-' + label.toLowerCase().replaceAll(' ', '-');
  return el(
    'section',
    { 'data-bn-card': '', 'aria-labelledby': id },
    el('h3', { id }, label),
    ...children,
  );
};

type PendingDraft = Extract<ServiceChange, { action: 'stage' }>;
// Wire keys can arrive in a different order. Question order and answers,
// including answers which stop an estimate, are part of the reviewed price.
function sameDefinition(a: ServiceDefinition, b: ServiceDefinition) {
  return (
    a.slug === b.slug &&
    a.name === b.name &&
    a.description === b.description &&
    a.hourlyRateCents === b.hourlyRateCents &&
    a.durationMinutes === b.durationMinutes &&
    a.spreadPercent === b.spreadPercent &&
    a.qualification.length === b.qualification.length &&
    a.qualification.every((q, i) => {
      const other = b.qualification[i];
      return (
        other?.question === q.question &&
        other.why === q.why &&
        other.qualifiesWhen === q.qualifiesWhen
      );
    })
  );
}

export function renderServiceRevisions(
  deps: PlatformDeps,
  allowed: () => boolean,
) {
  const api = createServicesApi(deps.api);
  const title = el('h2', { id: 'service-pricing' }, 'Estimate pricing');
  const notice = el('p', {});
  const problem = el('p', {
    'data-bn-error': '',
    role: 'alert',
    hidden: true,
  });
  const content = el('div', { 'data-bn-review-list': '' });
  const node = el(
    'section',
    { 'data-testid': 'service-revisions', 'aria-labelledby': title.id },
    el('header', { role: 'status', 'aria-atomic': 'true' }, title, notice),
    problem,
    content,
  );
  let busy = false;
  let disposed = false;
  let listing: ServiceListing;

  function button(
    key: string,
    label: string,
    act: () => void,
    variant = 'secondary',
    target?: string,
  ) {
    const control = el(
      'button',
      {
        type: 'button',
        'data-bn-button': '',
        'data-bn-variant': variant,
        'data-testid': 'service-' + key,
        'aria-label': target ? label + ' ' + target : undefined,
      },
      label,
    );
    control.addEventListener('click', () => {
      if (!disposed && !busy && allowed() && content.contains(control)) act();
    });
    return control;
  }

  function enabledControls() {
    return Array.from(
      content.querySelectorAll<
        HTMLInputElement | HTMLSelectElement | HTMLButtonElement
      >('input, select, button'),
    ).filter((control) => !control.disabled);
  }
  // Keep Cancel or Edit first on every review so activating the next
  // control can never confirm a publication or withdrawal by accident.
  function focus() {
    enabledControls()[0]?.focus();
  }

  function show(
    heading: string,
    description: string,
    ...children: HTMLElement[]
  ) {
    const transition = content.childElementCount > 0;
    title.textContent = heading;
    notice.textContent = description;
    problem.hidden = true;
    content.replaceChildren(...children);
    if (node.isConnected && transition) focus();
  }

  function issue(message: string) {
    problem.textContent = message;
    problem.hidden = false;
  }

  // Every mutation leaves the confirmation screen. After response loss a
  // read is the only next action. Never retry a publication on the user's behalf.
  async function run<T>(
    operation: () => Promise<T>,
    success: (data: T) => void,
    kind: 'load' | 'preview' | 'write',
    pending?: PendingDraft,
  ) {
    if (busy || disposed) return;
    if (!allowed()) {
      show(
        'Estimate pricing',
        'Only a workspace owner or admin can manage services.',
      );
      return;
    }
    busy = true;
    problem.hidden = true;
    content.setAttribute('aria-busy', 'true');
    const controls = enabledControls();
    for (const control of controls) control.disabled = true;
    try {
      const result = await operation();
      if (!disposed) {
        if (!allowed())
          show(
            'Estimate pricing',
            'Only a workspace owner or admin can manage services.',
          );
        else success(result);
      }
    } catch (e) {
      if (disposed) return;
      const code = isApiError(e) ? e.code : '';
      if (
        !allowed() ||
        (isApiError(e) && (e.status === 403 || e.status === 401))
      ) {
        show(
          'Estimate pricing',
          'Check your sign-in and workspace permissions before continuing.',
        );
      } else if (kind === 'preview') {
        issue(
          code === 'INVALID_SERVICE'
            ? 'Check the service, questions and price. Each answer must lead to a valid estimate or a review.'
            : 'Could not check this price. Your entries are still here. Try preview again.',
        );
      } else {
        const message =
          kind === 'load'
            ? 'Could not load services. Check again before making changes.'
            : code === 'REVISION_CONFLICT'
              ? 'This revision changed. Check the latest saved service before trying again.'
              : code === 'SERVICE_NOT_READY'
                ? 'Check billing, the approved lead fee and availability before publishing.'
                : code === 'INVALID_SERVICE'
                  ? 'The saved service needs a new review. Check its questions and price.'
                  : 'Could not confirm the change. Check the latest saved service before taking another action.';
        show(
          'Estimate pricing',
          pending
            ? message + ' Your edits are kept only in this open panel.'
            : message,
          actions(
            button(
              'reload',
              'Check latest',
              () => void load(pending),
              'primary',
            ),
          ),
        );
      }
    } finally {
      busy = false;
      content.removeAttribute('aria-busy');
      for (const control of controls) control.disabled = false;
      if (!disposed && !problem.hidden) focus();
    }
  }

  async function readCatalog() {
    if (disposed || !allowed()) throw Error('Workspace changed');
    const { data } = await api.list();
    if (!Array.isArray(data.latest) || !Array.isArray(data.eligible))
      throw Error('Missing service listing');
    return data;
  }

  function load(pending?: PendingDraft) {
    return run(
      readCatalog,
      (data) => {
        listing = data;
        if (!pending) return catalog();
        const latest = data.latest.find(
          (item) => item.slug === pending.definition.slug,
        );
        if ((latest?.revision ?? 0) < pending.expectedRevision)
          throw Error('The saved revision is unavailable');
        if (latest && sameDefinition(latest.definition, pending.definition))
          return catalog(
            'The latest saved version matches your edits. Check its status before continuing.',
          );
        compareDraft(pending.definition, latest);
      },
      'load',
      pending,
    );
  }

  // Recovery lives only in this mounted view. It can reopen the editor, but
  // cannot submit anything or reuse a previous revision's confirmation.
  function compareDraft(def: ServiceDefinition, latest?: ServiceRevision) {
    function summary(label: string, item: ServiceDefinition) {
      return card(
        el('h3', {}, label),
        el('strong', {}, item.name),
        text(item.description),
        text(
          `${formatCents(item.hourlyRateCents)}/hour · ${item.durationMinutes} min of work · ${item.spreadPercent}% total spread`,
        ),
        ...item.qualification.map((q, i) =>
          text(
            `${i + 1}. ${q.question} ${q.why} Continue on ${q.qualifiesWhen === 'yes' ? 'Yes' : 'No'}.`,
          ),
        ),
      );
    }
    show(
      'Review unsaved edits',
      kindLabel(def.slug) +
        ' · Compare the versions before starting a new draft. The published service stays unchanged.',
      latest
        ? summary(
            'Latest saved · Revision ' + latest.revision,
            latest.definition,
          )
        : text('No revision saved for this service type.'),
      summary('Your edits', def),
      actions(
        button(
          'recover',
          'Reopen my edits',
          () => edit(latest, def),
          'primary',
        ),
        button('discard', 'Discard my edits', () => catalog()),
      ),
    );
  }

  function change(command: ServiceChange) {
    void run(
      async () => {
        const source =
          command.action === 'stage'
            ? null
            : listing.latest.find(
                (row) =>
                  (command.action === 'withdraw'
                    ? row.publishedRevisionId
                    : row.id) === command.revisionId,
              );
        const slug =
          command.action === 'stage' ? command.definition.slug : source?.slug;
        const expected =
          command.action === 'stage'
            ? command.expectedRevision + 1
            : command.action === 'publish'
              ? source?.revision
              : source?.publishedRevision;
        if (!slug || !expected) throw Error('Missing reviewed revision');
        const { data } = await api.change(command);
        const status =
          command.action === 'publish'
            ? 'published'
            : command.action === 'withdraw'
              ? 'withdrawn'
              : 'staged';
        if (
          !data?.id ||
          data.revision !== expected ||
          data.status !== status ||
          (command.action !== 'stage' && data.id !== command.revisionId)
        )
          throw Error('Unconfirmed revision');

        // A successful POST can be followed by a stale read or another operator's
        // change. Acknowledge only the particular publication we can still see.
        const fresh = await readCatalog();
        const row = fresh.latest.find((item) => item.slug === slug);
        const confirmed =
          row &&
          (command.action === 'stage'
            ? row.id === data.id &&
              row.revision === expected &&
              sameDefinition(row.definition, command.definition) &&
              !row.publishedAt &&
              !row.withdrawnAt
            : command.action === 'publish'
              ? row.publishedRevisionId === data.id &&
                row.publishedRevision === expected
              : row.publishedRevisionId === null &&
                !fresh.eligible.some((item) => item.slug === slug) &&
                (row.id === data.id
                  ? !!row.withdrawnAt
                  : row.revision > expected));
        if (!confirmed) throw Error('Check the current publication');
        return { fresh, data };
      },
      ({ fresh, data }) => {
        listing = fresh;
        const result =
          data.status === 'staged'
            ? 'Draft saved'
            : data.status === 'published'
              ? 'Published in GreenPut'
              : 'Withdrawn';
        catalog(result + ' · Revision ' + data.revision + '.');
      },
      'write',
      command.action === 'stage' ? command : undefined,
    );
  }

  function publishedPrice(row: ServiceRevision) {
    const rate = row.publishedHourlyRateCents;
    const minutes = row.publishedDurationMinutes;
    return rate &&
      minutes &&
      Number.isSafeInteger(rate) &&
      Number.isSafeInteger(minutes) &&
      rate > 0 &&
      minutes > 0
      ? formatCents(rate) + '/hour · ' + minutes + ' min of work'
      : 'Published pricing unavailable';
  }

  function catalog(message?: string) {
    const cards = listing.latest.map((row) => {
      const def = row.definition;
      const draft = !row.publishedAt && !row.withdrawnAt;
      const current = row.publishedRevisionId;
      const eligible = listing.eligible.some(
        (item) => item.id === current && item.slug === row.slug,
      );
      const canWithdraw =
        !!current && !!row.publishedRevision && !!row.publishedName;
      const details: HTMLElement[] = [];
      if (current)
        details.push(
          el(
            'div',
            { 'data-testid': 'service-current' },
            statusBadge(
              'published',
              'Published',
              eligible ? 'success' : 'default',
            ),
            text(
              (row.publishedName ?? 'Service') +
                ' · ' +
                (row.publishedRevision
                  ? 'Revision ' + row.publishedRevision
                  : 'Revision unknown') +
                (eligible
                  ? ' · Eligible for estimates'
                  : ' · Eligibility unavailable'),
            ),
            el('strong', {}, publishedPrice(row)),
          ),
        );
      if (draft || row.withdrawnAt)
        details.push(
          el(
            'div',
            { 'data-testid': 'service-latest' },
            statusBadge(
              draft ? 'draft' : 'withdrawn',
              (draft ? 'Draft' : 'Withdrawn') + ' · Revision ' + row.revision,
            ),
            text(def.name),
            el(
              'strong',
              {},
              formatCents(def.hourlyRateCents) +
                '/hour · ' +
                def.durationMinutes +
                ' min of work',
            ),
          ),
        );
      if (!current) details.push(text('No published version'));
      if (current && !canWithdraw)
        details.push(
          text(
            'Check the current release in the updated service catalog before making changes.',
          ),
        );
      const kind = kindLabel(row.slug);
      const target = `for ${def.name} (${kind}, revision ${row.revision})`;
      return card(
        el('h3', {}, kindLabel(row.slug)),
        ...details,
        actions(
          button(
            'edit',
            draft ? 'Edit draft' : 'Edit',
            () => edit(row),
            'secondary',
            target,
          ),
          canWithdraw &&
            button(
              'withdraw',
              'Withdraw',
              () => withdraw(row),
              'ghost',
              `${row.publishedName} (${kind}, revision ${row.publishedRevision})`,
            ),
          draft &&
            (!current || canWithdraw) &&
            button(
              'review',
              'Review draft',
              () => preview(row.definition, row, 'publish'),
              'primary',
              target,
            ),
        ),
      );
    });
    if (!cards.length)
      cards.push(
        card(
          el('h3', {}, 'No prices set yet'),
          text(
            'Choose a service type, set your hourly rate and add a question to check whether the work fits.',
          ),
        ),
      );
    show(
      'Estimate pricing',
      message ??
        'Set prices and qualifying questions for estimates. Saving your service profile above leaves these prices unchanged.',
      ...(kinds.some((key) => !listing.latest.some((item) => item.slug === key))
        ? [actions(button('new', 'Set a price', () => edit(), 'primary'))]
        : []),
      ...cards,
      text(
        'Publishing makes a service available to GreenPut. A separate site review controls what appears on your website.',
      ),
    );
  }

  function withdraw(row: ServiceRevision) {
    const id = row.publishedRevisionId;
    if (!id) return;
    show(
      'Withdraw service?',
      kindLabel(row.slug),
      actions(button('back', 'Cancel', () => catalog())),
      card(
        el('h3', {}, row.publishedName ?? 'Published service'),
        text('Published revision ' + (row.publishedRevision ?? 'unknown')),
        text(publishedPrice(row)),
        text(
          'Stop new estimates and bookings for this release. Existing jobs stay on the schedule. A saved draft stays private.',
        ),
        actions(
          button(
            'confirm-withdraw',
            'Withdraw service',
            () => change({ action: 'withdraw', revisionId: id }),
            'danger',
          ),
        ),
      ),
    );
  }
  function preview(
    def: ServiceDefinition,
    row?: ServiceRevision,
    mode: 'stage' | 'publish' = 'stage',
  ) {
    const publish = mode === 'publish' && row;
    void run(
      async () => {
        const { data } = await api.preview(def);
        if (!(
          Number.isFinite(data?.low) &&
          Number.isFinite(data.high) &&
          data.low > 0 &&
          data.high >= data.low
        ))
          throw Error('Incomplete estimate');
        return data;
      },
      (range) => {
        const revision = (row?.revision ?? 0) + (publish ? 0 : 1);
        const amount =
          money(range.low) +
          (range.low === range.high ? '' : ' – ' + money(range.high));
        // The API advertises whole half-hour slots. Validate its response
        // here without importing the Worker or computing a fallback.
        const minutes = range.appointmentMinutes;
        const appointment =
          typeof minutes === 'number' &&
          Number.isSafeInteger(minutes) &&
          minutes >= def.durationMinutes &&
          minutes <= 1440 &&
          minutes % 30 === 0
            ? 'Appointment length · ' + minutes + ' minutes'
            : 'Appointment length unavailable';
        const warning = publish
          ? (row?.publishedRevisionId
              ? 'Publishing replaces the current GreenPut release.'
              : 'Publishing enables this release in GreenPut.') +
            ' Customers with older estimates may need to start again. Check the website release separately.'
          : 'Saving a draft keeps the current offer unchanged.';
        show(
          publish ? 'Review publication' : 'Preview estimate',
          def.name + ' · Revision ' + revision,
          actions(
            button('back', publish ? 'Cancel' : 'Edit', () =>
              publish ? catalog() : edit(row, def),
            ),
          ),
          card(
            el('h3', {}, amount),
            ...(row?.publishedRevisionId
              ? [text('Current · ' + publishedPrice(row))]
              : []),
            text(def.description),
            text(
              'Proposed · ' +
                kindLabel(def.slug) +
                ' · ' +
                formatCents(def.hourlyRateCents) +
                '/hour · ' +
                def.spreadPercent +
                '% total spread',
            ),
            el(
              'div',
              {},
              text('Priced work · ' + def.durationMinutes + ' minutes'),
              text(appointment),
            ),
          ),
          card(
            el('h3', {}, 'Qualification'),
            ...def.qualification.map((q, i) =>
              el(
                'div',
                {},
                el('strong', {}, i + 1 + '. ' + q.question),
                text(q.why),
                text(
                  'Continue on ' + (q.qualifiesWhen === 'yes' ? 'Yes' : 'No'),
                ),
              ),
            ),
            text('Other answers stop the estimate for review.'),
          ),
          text(warning),
          actions(
            publish
              ? button(
                  'publish',
                  'Publish service',
                  () => change({ action: 'publish', revisionId: publish.id }),
                  'primary',
                )
              : button(
                  'stage',
                  'Save draft',
                  () =>
                    change({
                      action: 'stage',
                      definition: def,
                      expectedRevision: row?.revision ?? 0,
                    }),
                  'primary',
                ),
          ),
        );
      },
      'preview',
    );
  }

  function edit(row?: ServiceRevision, def = row?.definition) {
    const input = (
      key: string,
      value = '',
      options: Record<string, string> = {},
    ) =>
      el('input', {
        id: 'service-' + key,
        type: 'text',
        'data-bn-input': '',
        required: true,
        maxlength: '160',
        value,
        ...options,
      });
    const select = (
      key: string,
      options: [string, string][],
      value?: string,
    ) => {
      const control = el(
        'select',
        { id: 'service-' + key, 'data-bn-input': '', required: true },
        el('option', { value: '' }, 'Choose…'),
        ...options.map(([v, name]) => el('option', { value: v }, name)),
      );
      control.value = value ?? '';
      return control;
    };
    const kind = select(
      'kind',
      kinds
        .filter((key) =>
          row
            ? key === row.slug
            : !listing.latest.some((item) => item.slug === key),
        )
        .map((key) => [key, kindLabel(key)]),
      def?.slug,
    );
    kind.disabled = !!row;
    const name = input('revision-name', def?.name);
    const description = input('description', def?.description);
    const rate = input(
      'rate',
      def ? (def.hourlyRateCents / 100).toFixed(2) : '',
      { inputmode: 'decimal' },
    );
    const minutes = input('minutes', String(def?.durationMinutes ?? ''), {
      type: 'number',
      min: '15',
      max: '1440',
      step: '15',
      inputmode: 'numeric',
    });
    const spread = input('spread', String(def?.spreadPercent ?? ''), {
      type: 'number',
      min: '0',
      max: '100',
      step: '1',
      inputmode: 'numeric',
    });
    const questions = el('div', { 'data-bn-review-list': '' });
    const rows: {
      ask: HTMLInputElement;
      why: HTMLInputElement;
      answer: HTMLSelectElement;
    }[] = [];
    function append(item?: ServiceDefinition['qualification'][number]) {
      const index = rows.length;
      rows.push({
        ask: input('question-' + index, item?.question),
        why: input('why-' + index, item?.why),
        answer: select(
          'answer-' + index,
          [
            ['yes', 'Yes'],
            ['no', 'No'],
          ],
          item?.qualifiesWhen,
        ),
      });
    }
    for (const item of def?.qualification ?? [undefined]) append(item);
    const add = button('add-question', 'Add question', () => {
      if (rows.length >= 12) return;
      append();
      draw();
      rows[rows.length - 1]?.ask.focus();
    });
    function draw() {
      add.disabled = rows.length >= 12;
      questions.replaceChildren(
        ...rows.map(({ ask, why, answer }, i) => {
          ask.id = 'service-question-' + i;
          why.id = 'service-why-' + i;
          answer.id = 'service-answer-' + i;
          const remove = button(
            'remove-question',
            'Remove question',
            () => {
              rows.splice(i, 1);
              draw();
              rows[Math.min(i, rows.length - 1)]?.ask.focus();
            },
            'ghost',
            String(i + 1),
          );
          return group(
            'Question ' + (i + 1),
            field('Ask the customer', ask),
            field('Why it matters', why),
            field('Answer that qualifies', answer),
            ...(rows.length > 1 ? [actions(remove)] : []),
          );
        }),
      );
    }
    draw();
    const form = el(
      'form',
      { 'data-bn-review-list': '', autocomplete: 'off' },
      group(
        'Service details',
        field('Service type', kind),
        field('Name on estimates', name),
        field('Description', description),
      ),
      group(
        'Pricing',
        el(
          'div',
          { 'data-bn-editor-row': '' },
          field('Hourly rate (USD)', rate),
          field('Minutes of work', minutes),
          field('Total spread (%)', spread),
        ),
        text(
          'Price work in 15-minute increments. The appointment may be longer. A 10% spread places the low and high estimates 5% below and above the base price.',
        ),
      ),
      questions,
      actions(add),
      actions(
        button('cancel', 'Cancel', () => catalog()),
        el(
          'button',
          {
            type: 'submit',
            'data-bn-button': '',
            'data-bn-variant': 'primary',
            'data-testid': 'service-revision-preview',
          },
          'Preview estimate',
        ),
      ),
    );
    form.addEventListener('input', (event) => {
      if (event.target instanceof HTMLInputElement)
        event.target.setCustomValidity('');
    });
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      if (busy || disposed || !allowed() || !content.contains(form)) return;
      const cents = parseDollars(rate.value);
      if (cents === null || cents <= 0 || cents > 100_000_000) {
        rate.setCustomValidity(
          'Enter $0.01 to $1,000,000.00 with at most two decimal places.',
        );
        rate.reportValidity();
        return;
      }
      for (const control of [
        name,
        description,
        ...rows.flatMap(({ ask, why }) => [ask, why]),
      ]) {
        if (!control.value.trim() || /[<>]/.test(control.value)) {
          control.setCustomValidity('Enter plain text without angle brackets.');
          control.reportValidity();
          return;
        }
      }
      if (!form.reportValidity()) return;
      preview(
        {
          slug: kind.value,
          name: name.value.trim(),
          description: description.value.trim(),
          hourlyRateCents: cents,
          durationMinutes: minutes.valueAsNumber,
          spreadPercent: spread.valueAsNumber,
          qualification: rows.map(({ ask, why, answer }) => ({
            question: ask.value.trim(),
            why: why.value.trim(),
            qualifiesWhen: answer.value === 'yes' ? 'yes' : 'no',
          })),
        },
        row,
      );
    });
    show(
      row ? 'Edit pricing' : 'Set service pricing',
      'Preview the customer estimate before saving a draft.',
      form,
    );
  }
  notice.textContent = 'Loading services…';
  void load();
  return {
    node,
    focus,
    dispose: () => {
      disposed = true;
      content.replaceChildren();
    },
  };
}
