/**
 * `/customers` — directory + create panel.
 *
 * Mirrors [CustomersComponent](apps/platform/src/app/features/customers/customers.component.ts).
 * Lists customers with search, opens a side panel for creation. The name
 * column links to `/customers/:id` (GP-003), where the record is edited.
 */

import { effect, signal, type Signal } from '@basenative/runtime';
import { createResource } from '@basenative/fetch';
import type {
  ApiResponse,
  Customer,
  PreferredContact,
} from '@greenput/shared/models';
import { formatPhone, optionalE164 } from '@greenput/shared/utils';
import type { PlatformDeps } from '../../deps.js';
import { adoptSheet } from '../../styles/sheet.js';
import { LIST_ROUTE_SHEET } from '../../styles/list-route.js';
import { clear, el, on, type Cleanup } from '../../lib/dom.js';
import { formatCents, formatRelativeTime } from '../../lib/format.js';
import { buildPanel } from '../shared/panel.js';
import { field as formField, INVALID_PHONE_HELP } from '../shared/field.js';
import { CONTACT_LABELS } from '../shared/contact.js';
import {
  fill,
  mountTable,
  timeCell,
  twoLines,
  type TableColumn,
} from '../shared/table.js';
import { mountPagination, DEFAULT_PER_PAGE } from '../shared/pagination.js';
import type { RouteView } from '../types.js';

type FormState = {
  firstName: string;
  lastName: string;
  company: string;
  email: string;
  phone: string;
  preferredContact: PreferredContact;
  street: string;
  city: string;
  state: string;
  zip: string;
  notes: string;
};

const EMPTY_FORM: FormState = {
  firstName: '',
  lastName: '',
  company: '',
  email: '',
  phone: '',
  preferredContact: 'phone',
  street: '',
  city: '',
  state: '',
  zip: '',
  notes: '',
};

export function renderCustomersRoute(deps: PlatformDeps): RouteView {
  adoptSheet(LIST_ROUTE_SHEET);

  let search = '';
  const showPanel = signal(false);
  const form = signal<FormState>(EMPTY_FORM);
  const submitting = signal(false);
  const submitError = signal<string | null>(null);

  const cleanups: Cleanup[] = [];

  const page = signal(1);
  // A new search changes the filter and resets the page together. Issue one
  // read for that pair, including when returning from a later page.
  const resource = createResource<ApiResponse<Customer[]>>(
    async () => {
      const requested = page.peek();
      const result = await deps.customers.list({
        page: requested,
        ...(search ? { q: search } : {}),
      });
      if (
        !Array.isArray(result.data) ||
        (result.meta && result.meta.page !== requested)
      )
        throw new Error('Customer page unavailable.');
      return result;
    },
    { auto: false },
  );
  void resource.reload();
  let focusFrom: Element | null = null;
  function loadPage(next: number): void {
    focusFrom = document.activeElement;
    page.set(next);
    void resource.reload();
  }
  const pager = mountPagination({
    page,
    total: () =>
      resource.loading() || resource.error()
        ? 0
        : (resource.data()?.meta?.total ?? 0),
    perPage: DEFAULT_PER_PAGE,
    onPage: loadPage,
    testId: 'customers',
    label: 'Customer pages',
    noun: 'customers',
    loading: resource.loading,
  });
  cleanups.push(pager.dispose);

  // ── header ─────────────────────────────────────────────────────────────
  const newButton = el(
    'button',
    {
      type: 'button',
      'data-bn-button': '',
      'data-bn-variant': 'primary',
      'data-testid': 'customers-new',
    },
    'New customer',
  );
  cleanups.push(
    on(newButton, 'click', () => {
      form.set(EMPTY_FORM);
      submitError.set(null);
      showPanel.set(true);
    }),
  );

  const header = el(
    'header',
    {},
    el(
      'div',
      {},
      el('h1', {}, 'Customers'),
      el(
        'p',
        {},
        'Totals include only jobs marked paid. Verify customer payments separately.',
      ),
    ),
  );

  // ── toolbar ────────────────────────────────────────────────────────────
  const searchInput = el('input', {
    type: 'search',
    'data-bn-input': '',
    placeholder: 'Search by name, email, or phone…',
    'data-testid': 'customers-search',
    'aria-label': 'Search customers',
  }) as HTMLInputElement;
  cleanups.push(
    on(searchInput, 'input', () => {
      focusFrom = null;
      search = searchInput.value;
      page.set(1);
      void resource.reload();
    }),
  );
  const toolbar = el(
    'div',
    { 'data-bn-toolbar': '' },
    el('div', { 'data-bn-search': '' }, searchInput),
    newButton,
  );

  // ── content slots ──────────────────────────────────────────────────────
  const tableWrap = el('div', { 'data-bn-table-wrap': '' });

  const empty = el('p', { 'data-bn-empty': '', role: 'status', hidden: true });
  const errorNode = el('p', {
    'data-bn-error': '',
    role: 'alert',
    hidden: true,
  });
  const retry = el('button', {
    type: 'button',
    'data-bn-button': '',
    'data-bn-variant': 'secondary',
    'data-testid': 'customers-retry',
    hidden: true,
  });
  cleanups.push(
    on(retry, 'click', () => {
      if (!resource.loading.peek())
        loadPage(resource.error.peek() ? page.peek() : 1);
    }),
  );
  const loadingNode = el(
    'p',
    { 'data-bn-loading': '', role: 'status', hidden: true },
    'Loading customers…',
  );

  // ── create panel ───────────────────────────────────────────────────────
  const panel = buildCreatePanel({
    form,
    submitting,
    submitError,
    onSubmit: async () => {
      const f = form();
      panel.clearInvalid('firstName');
      panel.clearInvalid('lastName');
      panel.clearInvalid('phone');
      if (!f.firstName.trim() || !f.lastName.trim()) {
        submitError.set('First and last name are required.');
        panel.focusInvalid(!f.firstName.trim() ? 'firstName' : 'lastName');
        return;
      }
      const phone = optionalE164(f.phone);
      if (phone === null) {
        submitError.set(INVALID_PHONE_HELP);
        panel.focusInvalid('phone');
        return;
      }
      submitting.set(true);
      submitError.set(null);
      try {
        await deps.customers.create({
          firstName: f.firstName,
          lastName: f.lastName,
          ...(f.company ? { company: f.company } : {}),
          contact: {
            email: f.email,
            phone,
            preferredContact: f.preferredContact,
          },
          address: {
            street: f.street,
            city: f.city,
            state: f.state,
            zip: f.zip,
          },
          notes: f.notes,
        });
        showPanel.set(false);
        await resource.reload();
      } catch (err) {
        submitError.set(
          err instanceof Error ? err.message : 'Could not create customer.',
        );
      } finally {
        submitting.set(false);
      }
    },
    onCancel: () => showPanel.set(false),
  });
  cleanups.push(panel.dispose);

  // ── root ───────────────────────────────────────────────────────────────
  const content = el('div', { 'data-bn-list-content': '' });
  const root = el(
    'section',
    { 'data-bn-list-route': '', 'data-bn-route': 'customers' },
    header,
    toolbar,
    content,
  );

  cleanups.push(
    effect(() => {
      const open = showPanel();
      clear(content);
      if (open) {
        content.append(panel.element);
      } else {
        content.append(
          loadingNode,
          errorNode,
          empty,
          retry,
          tableWrap,
          pager.element,
        );
      }
    }).dispose,
  );

  cleanups.push(
    effect(() => {
      const isLoading = resource.loading();
      const failed = !isLoading && resource.error() !== null;
      // createResource retains the last successful response. A stale row
      // would lead straight to the wrong customer's job and billing history.
      const list = isLoading || failed ? [] : (resource.data()?.data ?? []);
      const hasData = list.length > 0;
      const noResults = !isLoading && !failed && !hasData;
      const missingPage = noResults && page.peek() > 1;
      toggle(loadingNode, isLoading);
      toggle(errorNode, failed);
      errorNode.textContent = failed
        ? 'Could not load customers. Try again.'
        : '';
      toggle(empty, noResults);
      empty.textContent = !noResults
        ? ''
        : missingPage
          ? 'There are no customers on this page.'
          : search
            ? 'No customers match. Try a different search.'
            : 'No customers yet. Create one to get started.';
      toggle(retry, failed || missingPage);
      retry.textContent = missingPage ? 'Show first page' : 'Retry';
      toggle(tableWrap, hasData);
      if (hasData) mountTable(tableWrap, { columns: COLUMNS, rows: list });
      else clear(tableWrap);
      if (isLoading || !focusFrom) return;
      // Only move focus after a page or retry action. Never interrupt someone
      // who moved on to another control while the response was pending.
      const origin = focusFrom;
      focusFrom = null;
      if (
        document.activeElement !== origin &&
        document.activeElement !== document.body
      )
        return;
      const first = tableWrap.querySelector<HTMLAnchorElement>(
        'a[data-bn-row-link]',
      );
      (first ?? (retry.hidden ? searchInput : retry)).focus();
    }).dispose,
  );

  return {
    element: root,
    dispose: () => {
      resource.dispose();
      for (const fn of cleanups) fn();
    },
  };
}

// Only the mark-paid action increments these counters. Job history also
// includes open and cancelled work, and cannot stand in for these totals.
export function markedJobSummary({
  totalJobValue,
  jobCount,
}: Customer): string {
  if (
    !Number.isSafeInteger(totalJobValue) ||
    totalJobValue < 0 ||
    !Number.isSafeInteger(jobCount) ||
    jobCount < 0 ||
    (jobCount === 0 && totalJobValue !== 0)
  )
    return 'Unknown';
  return `${formatCents(totalJobValue)} · ${jobCount} job${jobCount === 1 ? '' : 's'}`;
}

const COLUMNS: readonly TableColumn<Customer>[] = [
  {
    key: 'customer',
    label: 'Customer',
    value: fullName,
    href: (c) => `/customers/${c.id}`,
    cell: (c, td) =>
      fill(
        td,
        el('strong', {}, fullName(c)),
        c.company
          ? el('span', { 'data-bn-secondary': '' }, ` · ${c.company}`)
          : null,
      ),
  },
  {
    key: 'contact',
    label: 'Contact',
    value: (c) => c.contact.email || formatPhone(c.contact.phone) || '—',
    cell: ({ contact }, td) => {
      const phone = formatPhone(contact.phone);
      // The narrow record grid pairs the Contact label with one value.
      fill(
        td,
        el(
          'div',
          {},
          ...twoLines(
            contact.email || phone || '—',
            contact.email ? phone : undefined,
          ),
        ),
      );
    },
  },
  {
    key: 'lifetime',
    label: 'Jobs marked paid',
    value: markedJobSummary,
    align: 'end',
  },
  {
    key: 'lastSeen',
    label: 'Last seen',
    value: (c) => formatRelativeTime(c.updatedAt),
    cell: (c, td) =>
      fill(td, timeCell(c.updatedAt, formatRelativeTime(c.updatedAt))),
  },
];

function fullName(c: Customer): string {
  return `${c.firstName} ${c.lastName}`;
}

function toggle(node: HTMLElement, visible: boolean): void {
  if (visible) {
    node.removeAttribute('hidden');
  } else {
    node.setAttribute('hidden', '');
  }
}

function buildCreatePanel(args: {
  form: Signal<FormState>;
  submitting: Signal<boolean>;
  submitError: Signal<string | null>;
  onSubmit: () => Promise<void>;
  onCancel: () => void;
}): {
  element: HTMLElement;
  dispose: Cleanup;
  focusInvalid: (key: keyof FormState) => void;
  clearInvalid: (key: keyof FormState) => void;
} {
  const fields = el('div', { 'data-bn-field-grid': '' });

  const make = (
    label: string,
    field: keyof FormState,
    type = 'text',
    placeholder?: string,
  ): HTMLElement => {
    const input = el('input', {
      type,
      'data-bn-input': '',
      'data-testid': `customers-form-${field}`,
      placeholder: placeholder ?? '',
      autocomplete: type === 'tel' ? 'tel' : 'off',
    }) as HTMLInputElement;
    on(input, 'input', () => {
      args.form.set({ ...args.form.peek(), [field]: input.value });
    });
    return formField(label, input);
  };

  const select = el('select', {
    'data-bn-input': '',
    'data-testid': 'customers-form-preferredContact',
  }) as HTMLSelectElement;
  for (const value of ['phone', 'email', 'text'] as const) {
    select.append(el('option', { value }, CONTACT_LABELS[value]));
  }
  on(select, 'change', () => {
    args.form.set({
      ...args.form.peek(),
      preferredContact: select.value as FormState['preferredContact'],
    });
  });

  fields.append(
    make('First name', 'firstName'),
    make('Last name', 'lastName'),
    make('Company', 'company'),
    make('Email', 'email', 'email'),
    make('Phone', 'phone', 'tel'),
    formField('Preferred contact', select),
    make('Street', 'street'),
    make('City', 'city'),
    make('State', 'state'),
    make('ZIP', 'zip'),
  );

  const notes = el('textarea', {
    'data-bn-input': '',
    'data-testid': 'customers-form-notes',
    placeholder: 'Notes (optional)',
  }) as HTMLTextAreaElement;
  on(notes, 'input', () => {
    args.form.set({ ...args.form.peek(), notes: notes.value });
  });

  const panel = buildPanel({
    title: 'New customer',
    onSubmit: args.onSubmit,
    onCancel: args.onCancel,
    submitting: args.submitting,
    submitError: args.submitError,
    body: [fields, formField('Notes', notes)],
    syncForm: () => {
      const f = args.form.peek();
      const inputs = fields.querySelectorAll('input');
      for (const input of inputs) {
        const dataAttr = input.getAttribute('data-testid') ?? '';
        const key = dataAttr.replace('customers-form-', '') as keyof FormState;
        const value = f[key];
        if (typeof value === 'string') {
          input.value = value;
        }
      }
      select.value = f.preferredContact;
      notes.value = f.notes;
    },
  });
  return {
    ...panel,
    focusInvalid: (key: keyof FormState) => {
      const input = fields.querySelector<HTMLInputElement>(
        `[data-testid="customers-form-${key}"]`,
      );
      input?.setAttribute('aria-invalid', 'true');
      input?.focus();
    },
    clearInvalid: (key: keyof FormState) => {
      fields
        .querySelector<HTMLInputElement>(
          `[data-testid="customers-form-${key}"]`,
        )
        ?.removeAttribute('aria-invalid');
    },
  };
}
