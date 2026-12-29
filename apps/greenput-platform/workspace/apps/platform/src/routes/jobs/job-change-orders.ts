/**
 * The job page's Change orders section. Once a job exists its price moves
 * only through a change order — `PATCH /api/jobs/:id` answers 409
 * `CHANGE_ORDER_REQUIRED` for `lineItems` / `total` — so this is where a
 * price changes: anyone on the team proposes one (title, reason, signed
 * lines in dollars), and office and up record the homeowner's yes or no,
 * once, with a note ("approved by phone"). Approving appends the lines to
 * the job and moves its total by exactly the change, so the page re-reads
 * the job afterwards.
 *
 * Invoiced, paid and cancelled jobs take none: the API refuses with 409, and
 * this section stops offering.
 */

import type { ChangeOrder, Job, JobStatus } from '@greenput/shared/models';
import type { PlatformDeps } from '../../deps.js';
import type { ChangeOrderLineInput } from '../../api/change-orders.js';
import { clear, el, on, type Cleanup } from '../../lib/dom.js';
import { formatCents, parseDollars } from '../../lib/format.js';
import { statusBadge } from '../shared/badge.js';
import { field as formField } from '../shared/field.js';

const CLOSED: ReadonlySet<JobStatus> = new Set([
  'invoiced',
  'paid',
  'cancelled',
]);
const DECIDERS: ReadonlySet<string> = new Set(['owner', 'admin', 'office']);

const STATUS_LABEL: Readonly<Record<ChangeOrder['status'], string>> = {
  proposed: 'Waiting on homeowner',
  approved: 'Approved',
  rejected: 'Rejected',
};

/** "+$795.00", "−$150.00", "$0.00" — the sign is the point. */
export function signedCents(cents: number): string {
  if (!Number.isSafeInteger(cents)) return 'Unknown';
  const amount = formatCents(Math.abs(cents));
  if (cents > 0) return `+${amount}`;
  if (cents < 0) return `\u2212${amount}`;
  return amount;
}

export { parseDollars } from '../../lib/format.js';

interface LineDraft {
  type: 'labor' | 'material';
  description: string;
  quantity: string;
  credit: boolean;
  unitPrice: string;
}

const blankLine = (): LineDraft => ({
  type: 'labor',
  description: '',
  quantity: '1',
  credit: false,
  unitPrice: '',
});

export interface JobChangeOrders {
  readonly element: HTMLElement;
  /** The job as last read: decides whether new ones are offered. */
  setJob(job: Job): void;
  dispose(): void;
}

export function mountJobChangeOrders(options: {
  readonly deps: PlatformDeps;
  readonly jobId: string;
  /** After an approval: the job's lines and total have moved. */
  readonly onApplied: () => Promise<unknown> | void;
}): JobChangeOrders {
  const { deps, jobId } = options;
  const cleanups: Cleanup[] = [];
  let rowCleanups: Cleanup[] = [];
  let orders: ChangeOrder[] = [];
  let job: Job | undefined;
  let loadError = '';
  let formOpen = false;
  let busy = false;
  let loading = true;
  let lines: LineDraft[] = [blankLine()];
  const draft = { title: '', reason: '' };

  const list = el('div', {
    'data-testid': 'job-change-orders-list',
    'data-bn-review-list': '',
    'data-bn': 'record-entries',
  });
  const closedNote = el(
    'p',
    { 'data-testid': 'job-change-orders-closed', hidden: true },
    'This job is closed to change orders.',
  );
  const propose = el(
    'button',
    {
      type: 'button',
      'data-bn-button': '',
      'data-bn-variant': 'secondary',
      'data-testid': 'job-change-orders-propose',
    },
    'Propose a change',
  );
  const proposeHost = el('div', {});
  const formHost = el('div', {});
  const error = el('p', {
    role: 'alert',
    tabindex: '-1',
    'data-bn-error': '',
    'data-testid': 'job-change-orders-error',
    hidden: true,
  });
  const result = el('p', { role: 'status', 'data-bn-sr-only': '' });
  const element = el(
    'section',
    {
      'data-bn-detail-section': '',
      'data-testid': 'job-change-orders',
      'aria-labelledby': 'job-change-orders-heading',
    },
    el('h2', { id: 'job-change-orders-heading' }, 'Change orders'),
    result,
    closedNote,
    list,
    proposeHost,
    formHost,
    error,
  );

  const showError = (message: string): void => {
    error.textContent = message;
    if (message) error.removeAttribute('hidden');
    else error.setAttribute('hidden', '');
  };
  const messageOf = (err: unknown, fallback: string): string =>
    err instanceof Error && err.message ? err.message : fallback;

  const closed = (): boolean => (job ? CLOSED.has(job.status) : false);
  const canDecide = (): boolean => DECIDERS.has(deps.auth.user()?.role ?? '');

  // The originating controls are replaced on refresh. Announce the actual
  // reread, and resume at a usable control only for keyboard activation.
  // Never turn a static card into a focus target or advance to a decision.
  function returnToOrder(id: string, keyboard: boolean): void {
    const order = orders.find((entry) => entry.id === id);
    if (!order || loadError || !element.isConnected) return;
    const row = Array.from(list.querySelectorAll('article')).find(
      (item) => item.getAttribute('data-bn-change-order') === id,
    );
    const label = row?.querySelector('[data-bn-status]')?.textContent;
    if (label) result.textContent = `${order.number}. ${label}.`;
    if (document.activeElement !== document.body) return;
    const next = row?.querySelector('input') ?? propose;
    if (keyboard && next.isConnected) next.focus();
    else row?.scrollIntoView({ block: 'nearest' });
  }

  function markBusy(value: boolean) {
    busy = value;
    if (value) element.setAttribute('aria-busy', 'true');
    else element.removeAttribute('aria-busy');
    for (const b of element.querySelectorAll('button')) {
      if (value) b.setAttribute('aria-disabled', 'true');
      else b.removeAttribute('aria-disabled');
    }
  }

  async function load(): Promise<void> {
    try {
      orders = (await deps.changeOrders.list({ jobId })).data;
      loadError = '';
    } catch {
      orders = [];
      loadError =
        'Could not load change orders. Refresh before proposing a change.';
    } finally {
      loading = false;
    }
    render();
  }

  function priceReview(current: number, delta: number) {
    return el(
      'dl',
      { 'data-bn-billing-summary': '' },
      el('dt', {}, 'Current job'),
      el('dd', {}, formatCents(current)),
      el('dt', {}, 'Change'),
      el('dd', {}, signedCents(delta)),
      el('dt', {}, 'If approved'),
      el('dd', {}, el('strong', {}, formatCents(current + delta))),
    );
  }

  const validPrice = (current: number, delta: number) =>
    Number.isSafeInteger(current) &&
    current >= 0 &&
    Number.isSafeInteger(delta) &&
    Number.isSafeInteger(current + delta) &&
    current + delta >= 0;

  async function decide(
    order: ChangeOrder,
    verb: 'approve' | 'reject',
    note: string,
    reviewed: number,
    keyboard: boolean,
  ): Promise<void> {
    if (busy || closed() || !canDecide() || !job || reviewed !== job.total)
      return;
    if (verb === 'approve' && !note.trim()) {
      showError(
        'Record how and when the homeowner affirmatively approved this exact price.',
      );
      return;
    }
    markBusy(true);
    showError('');
    let message = '';
    try {
      if (verb === 'approve')
        await deps.changeOrders.approve(
          order.id,
          note,
          reviewed,
          reviewed + order.priceDelta,
        );
      else await deps.changeOrders.reject(order.id, note);
    } catch (err) {
      message =
        (err as { code?: string } | null)?.code === 'PARENT_CHANGED'
          ? 'The job total changed. Review the updated amounts with the customer before approving.'
          : 'Could not confirm the decision. Check the refreshed job and change order before trying again.';
    }
    // A lost reply may follow a successful write. Recheck the job even
    // on a conflict or rejection, then check for a recorded decision.
    try {
      await options.onApplied();
      await load();
    } finally {
      markBusy(false);
    }
    showError(message);
    if (!message) returnToOrder(order.id, keyboard);
    else if (document.activeElement === document.body) error.focus();
  }

  function orderRow(order: ChangeOrder): HTMLElement {
    const id = `job-change-order-${order.id}`;
    // Closing the job ends the opportunity to apply a proposal. It does
    // not record a homeowner decision or change the order's stored status.
    const notApplied = order.status === 'proposed' && closed();
    const row = el(
      'article',
      {
        'data-testid': id,
        'data-bn-change-order': order.id,
        'data-bn-card': '',
        'data-bn': 'record-entry',
      },
      el('h3', {}, el('span', {}, order.number), ' · ', order.title),
      el(
        'div',
        { 'data-bn': 'record-summary' },
        notApplied
          ? statusBadge(order.status, 'Not applied', 'default')
          : statusBadge(order.status, STATUS_LABEL[order.status]),
        el(
          'strong',
          { 'data-testid': `${id}-delta`, 'data-bn-money': '' },
          signedCents(order.priceDelta),
        ),
      ),
      notApplied
        ? el(
            'p',
            {},
            'The job closed without a recorded decision on this change.',
          )
        : null,
      order.reason ? el('p', {}, order.reason) : null,
      ...order.lineItems.map((li) =>
        el(
          'div',
          { 'data-bn': 'record-line' },
          el('strong', {}, li.description),
          el('p', {}, `${li.quantity} × ${signedCents(li.unitPrice)}`),
          el('p', {}, 'Line total ', el('strong', {}, signedCents(li.total))),
        ),
      ),
      !notApplied && order.decidedAt
        ? el(
            'p',
            {},
            `${STATUS_LABEL[order.status]} ${new Date(order.decidedAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}${order.decisionNote ? ` — ${order.decisionNote}` : ''}`,
          )
        : null,
    );
    if (order.status !== 'proposed' || !job || closed()) return row;
    const reviewed = job.total;
    const canApply = validPrice(reviewed, order.priceDelta);
    if (canApply) {
      if (order.totalBefore !== reviewed)
        row.append(
          el(
            'p',
            {},
            'The job total changed since this proposal. Review the new price with the customer.',
          ),
        );
      const prices = priceReview(reviewed, order.priceDelta);
      prices.setAttribute('data-testid', `${id}-prices`);
      row.append(prices);
    } else
      row.append(
        el(
          'p',
          {},
          'Check the job price and change amount. Approval is unavailable.',
        ),
      );
    if (canDecide()) {
      row.append(
        el(
          'p',
          {},
          'Record the customer’s answer here. This does not send a request or collect payment.',
        ),
      );
      const note = el('input', {
        type: 'text',
        'data-bn-input': '',
        'data-testid': `${id}-note`,
        placeholder: 'How and when the customer approved',
        maxlength: '2000',
        autocomplete: 'off',
      }) as HTMLInputElement;
      const approve = el(
        'button',
        {
          type: 'button',
          'data-bn-button': '',
          'data-bn-variant': 'primary',
          'data-testid': `${id}-approve`,
        },
        'Record homeowner approval',
      );
      const reject = el(
        'button',
        {
          type: 'button',
          'data-bn-button': '',
          'data-bn-variant': 'secondary',
          'data-testid': `${id}-reject`,
        },
        'Reject',
      );
      rowCleanups.push(
        on(
          approve,
          'click',
          (event) =>
            void decide(
              order,
              'approve',
              note.value,
              reviewed,
              event.detail === 0,
            ),
        ),
        on(
          reject,
          'click',
          (event) =>
            void decide(
              order,
              'reject',
              note.value,
              reviewed,
              event.detail === 0,
            ),
        ),
      );
      row.append(
        formField('Consent record (required for approval)', note),
        el(
          'div',
          { 'data-bn-detail-actions': '' },
          reject,
          canApply ? approve : null,
        ),
      );
    }
    return row;
  }

  const preview = el('div', {
    'data-testid': 'job-change-orders-preview',
    'aria-live': 'polite',
    'aria-atomic': 'true',
  });

  function previewPrice(): void {
    clear(preview);
    if (!job) return;
    try {
      const { delta } = readPrices();
      preview.append(priceReview(job.total, delta));
    } catch {
      preview.textContent =
        'Enter a valid quantity and price for each line to preview the total.';
    }
  }

  function lineFields(line: LineDraft, index: number): HTMLElement {
    const base = `job-change-orders-form-line-${index}`;
    const direction = el(
      'select',
      { 'data-bn-input': '', 'data-testid': `${base}-direction` },
      el('option', { value: 'charge' }, 'Charge'),
      el('option', { value: 'credit' }, 'Credit'),
    );
    direction.value = line.credit ? 'credit' : 'charge';
    const input = (
      label: string,
      key: 'description' | 'quantity' | 'unitPrice',
      attrs: Record<string, string> = {},
    ): HTMLElement => {
      const node = el('input', {
        type: 'text',
        'data-bn-input': '',
        'data-testid': `${base}-${key}`,
        autocomplete: 'off',
        ...attrs,
      }) as HTMLInputElement;
      node.value = line[key];
      rowCleanups.push(
        on(node, 'input', () => {
          line[key] = node.value;
          if (key === 'unitPrice' && node.value.trimStart().startsWith('-')) {
            line.credit = true;
            direction.value = 'credit';
          }
          if (key !== 'description') previewPrice();
        }),
      );
      return formField(label, node);
    };
    const type = el('select', {
      'data-bn-input': '',
      'data-testid': `${base}-type`,
    }) as HTMLSelectElement;
    type.append(
      el('option', { value: 'labor' }, 'Labor'),
      el('option', { value: 'material' }, 'Material'),
    );
    type.value = line.type;
    rowCleanups.push(
      on(type, 'change', () => {
        line.type = type.value as LineDraft['type'];
      }),
    );
    const unitPrice = input('Unit price (USD)', 'unitPrice', {
      inputmode: 'decimal',
    });
    rowCleanups.push(
      on(direction, 'change', () => {
        line.credit = direction.value === 'credit';
        if (!line.credit && line.unitPrice.trimStart().startsWith('-')) {
          line.unitPrice = line.unitPrice.trimStart().slice(1);
          const priceField = unitPrice.querySelector('input');
          if (priceField) priceField.value = line.unitPrice;
        }
        previewPrice();
      }),
    );
    const remove = el(
      'button',
      {
        type: 'button',
        'data-bn-button': '',
        'data-bn-variant': 'ghost',
        'data-testid': `${base}-remove`,
      },
      `Remove line ${index + 1}`,
    );
    rowCleanups.push(
      on(remove, 'click', () => {
        if (busy || lines.length < 2) return;
        lines.splice(index, 1);
        showError('');
        render();
        const next = Math.min(index, lines.length - 1);
        formHost
          .querySelector<HTMLElement>(
            `[data-testid="job-change-orders-form-line-${next}-description"]`,
          )
          ?.focus();
      }),
    );
    return el(
      'div',
      {
        'data-bn-field-grid': '',
        role: 'group',
        'aria-label': `Line ${index + 1}`,
      },
      input('Description', 'description', { maxlength: '500' }),
      formField('Type', type),
      input('Qty', 'quantity', { inputmode: 'decimal' }),
      formField('Adjustment', direction),
      unitPrice,
      lines.length > 1 ? remove : null,
    );
  }

  // Match the API's signed, per-line rounding. Rounding the magnitude of
  // a credit first would take an extra cent at a negative half-cent.
  function readPrices() {
    let delta = 0;
    const items = lines.map((line, i) => {
      const quantity = Number(line.quantity);
      if (
        !/^\d+(?:\.\d+)?$/.test(line.quantity.trim()) ||
        !Number.isFinite(quantity) ||
        quantity <= 0
      )
        throw new Error(`Line ${i + 1} needs a quantity above zero.`);
      const parsed = parseDollars(line.unitPrice);
      if (parsed === null)
        throw new Error(`Line ${i + 1} needs a price in dollars, like 420.50.`);
      const unitPrice = line.credit ? -Math.abs(parsed) : parsed;
      const amount = Math.round(quantity * unitPrice);
      if (
        !Number.isSafeInteger(amount) ||
        !Number.isSafeInteger(delta + amount)
      )
        throw new Error('Check the line amounts before continuing.');
      delta += amount;
      return {
        type: line.type,
        description: line.description.trim(),
        quantity,
        unitPrice,
      };
    });
    if (!job || !validPrice(job.total, delta))
      throw new Error(
        'Check the price. A credit cannot take the job below zero.',
      );
    return { items, delta };
  }

  function readForm(): ChangeOrderLineInput[] {
    if (!draft.title.trim()) throw new Error('Give the change a title.');
    const empty = lines.findIndex((line) => !line.description.trim());
    if (empty !== -1) throw new Error(`Line ${empty + 1} needs a description.`);
    return readPrices().items;
  }

  async function submit(keyboard: boolean): Promise<void> {
    if (busy || closed() || loadError || !formOpen) return;
    let lineItems: ChangeOrderLineInput[];
    try {
      lineItems = readForm();
    } catch (err) {
      showError(messageOf(err, 'Check the form.'));
      return;
    }
    markBusy(true);
    showError('');
    try {
      const created = await deps.changeOrders.propose({
        jobId,
        title: draft.title.trim(),
        reason: draft.reason.trim(),
        lineItems,
      });
      formOpen = false;
      lines = [blankLine()];
      draft.title = '';
      draft.reason = '';
      await load();
      returnToOrder(created.data.id, keyboard);
    } catch (err) {
      const status = (err as { status?: number } | null)?.status;
      if (status === 400 || status === 422) {
        showError(
          status === 422
            ? 'Check the amounts. The job total cannot fall below zero.'
            : 'Check the title, reason and line details before proposing.',
        );
      } else {
        // The server might already have saved it. Remove the pending
        // submit control and fetch the decision list before a new attempt.
        formOpen = false;
        await options.onApplied();
        await load();
        showError(
          'Could not confirm the proposal. Check the refreshed list before starting another.',
        );
        error.focus();
      }
    } finally {
      markBusy(false);
    }
  }

  function form(): HTMLElement {
    const text = (label: string, key: 'title' | 'reason'): HTMLElement => {
      const node = el('input', {
        type: 'text',
        'data-bn-input': '',
        'data-testid': `job-change-orders-form-${key}`,
        maxlength: key === 'title' ? '255' : '2000',
        autocomplete: 'off',
      }) as HTMLInputElement;
      node.value = draft[key];
      rowCleanups.push(
        on(node, 'input', () => {
          draft[key] = node.value;
        }),
      );
      return formField(label, node);
    };
    const addLine = el(
      'button',
      {
        type: 'button',
        'data-bn-button': '',
        'data-bn-variant': 'ghost',
        'data-testid': 'job-change-orders-form-add-line',
      },
      'Add a line',
    );
    const save = el(
      'button',
      {
        type: 'button',
        'data-bn-button': '',
        'data-bn-variant': 'primary',
        'data-testid': 'job-change-orders-form-submit',
      },
      'Propose',
    );
    const cancel = el(
      'button',
      {
        type: 'button',
        'data-bn-button': '',
        'data-bn-variant': 'secondary',
        'data-testid': 'job-change-orders-form-cancel',
      },
      'Cancel',
    );
    rowCleanups.push(
      on(addLine, 'click', () => {
        if (busy) return;
        if (lines.length >= 100) {
          showError('A change order can have at most 100 lines.');
          return;
        }
        lines.push(blankLine());
        render();
        formHost
          .querySelector<HTMLElement>(
            `[data-testid="job-change-orders-form-line-${lines.length - 1}-description"]`,
          )
          ?.focus();
      }),
      on(save, 'click', (event) => void submit(event.detail === 0)),
      on(cancel, 'click', () => {
        if (busy) return;
        formOpen = false;
        showError('');
        render();
        propose.focus();
      }),
    );
    previewPrice();
    return el(
      'div',
      { 'data-testid': 'job-change-orders-form', 'data-bn-card': '' },
      text('Title', 'title'),
      text('Reason (optional)', 'reason'),
      ...lines.map(lineFields),
      preview,
      el('div', { 'data-bn-detail-actions': '' }, addLine, cancel, save),
    );
  }

  function render(): void {
    for (const fn of rowCleanups) fn();
    rowCleanups = [];
    clear(list);
    if (loading)
      list.append(el('p', { role: 'status' }, 'Loading change orders…'));
    else if (loadError) list.append(el('p', { role: 'alert' }, loadError));
    else if (orders.length === 0)
      list.append(el('p', {}, 'No change orders yet.'));
    else list.append(...orders.map(orderRow));

    if (closed()) closedNote.removeAttribute('hidden');
    else closedNote.setAttribute('hidden', '');
    // Absent, not hidden, when there is nothing to propose against.
    clear(proposeHost);
    if (!loading && !loadError && !closed() && !formOpen)
      proposeHost.append(propose);

    clear(formHost);
    if (formOpen && !closed() && !loadError) formHost.append(form());
    if (busy) markBusy(true);
  }

  cleanups.push(
    on(propose, 'click', () => {
      if (busy) return;
      formOpen = true;
      showError('');
      render();
      formHost.querySelector('input')?.focus();
    }),
  );

  void load();

  return {
    element,
    setJob(next) {
      job = next;
      render();
    },
    dispose() {
      for (const fn of rowCleanups) fn();
      for (const fn of cleanups) fn();
    },
  };
}
