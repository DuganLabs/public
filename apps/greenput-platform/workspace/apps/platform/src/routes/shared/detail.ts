/**
 * Detail frame — the standard page for one record (`/leads/:id`,
 * `/customers/:id`, GP-003).
 *
 * The frame is the part every entity shares: the way back to the list, a
 * heading, a definition list of the record's fields, an Edit button that
 * swaps the list for inputs, a Delete button behind an `alertdialog`, and
 * the loading / error / notice states. The entity route owns everything
 * that differs — which fields, what the inputs are, what the patch looks
 * like, what else the page shows (a customer's job history) — and reads
 * the row itself with `createResource`, handing the frame its signals.
 *
 * Edit reuses `buildPanel()` (panel.ts) so an edit has the same
 * submitting / error / footer behaviour as a create (CLAUDE.md §10.3).
 * The inputs are built fresh from the row each time Edit is pressed, so a
 * reload while the list is showing never overwrites something half-typed.
 *
 * Delete is owner/admin only and confirms first. `onDelete` is run inside
 * the dialog, which keeps itself open and announces the error's message
 * when the call throws — so a customer with jobs is told why the API said
 * no, in the API's words, rather than watching nothing happen.
 */

import { GP_ICON_BACK } from '@greenput/shared/design';
import { fromHtml } from '../../lib/html.js';
import { effect, signal, type Signal } from '@basenative/runtime';
import { adoptSheet } from '../../styles/sheet.js';
import { LIST_ROUTE_SHEET } from '../../styles/list-route.js';
import { clear, el, on, type Cleanup } from '../../lib/dom.js';
import { buildPanel, type PanelMount } from './panel.js';
import { mountConfirmDialog, type ConfirmDialogMount } from './dialog.js';

export interface DetailField<T> {
  /** Static key — the value's `data-testid` is `{id}-field-{key}`. */
  readonly key: string;
  readonly label: string;
  /** Start a named section of a grouped record, up to the next section. */
  readonly section?: string;
  /** Two summary values can share a row. Longer text gets the full line. */
  readonly summary?: 'status' | 'value' | 'link';
  /** Return null to omit an optional fact. Report unknown states explicitly. */
  readonly value: (row: T) => string | null;
  /** Optional DOM decoration that replaces the value's text (a badge, a `<time>`). */
  readonly cell?: (row: T, dd: HTMLElement) => void;
  /** Take the full width of the sheet — notes, an address. */
  readonly span?: boolean;
}

/** The inputs an entity builds for Edit, and how the draft is read back. */
export interface DetailEditForm<D> {
  readonly element: HTMLElement;
  read(): D;
  dispose(): void;
}

export interface MountDetailOptions<T, D> {
  /** Static identifier; `data-bn-route`, dialog ids and test ids derive from it. */
  readonly id: string;
  /** Lower-case, for copy: "lead", "customer". */
  readonly noun: string;
  /** The list this record came from. */
  readonly back: { readonly href: string; readonly label: string };
  readonly row: Signal<T | undefined>;
  readonly loading: Signal<boolean>;
  readonly error: Signal<Error | null>;
  readonly heading: (row: T) => string;
  readonly subheading?: (row: T) => string;
  /** For an identifier displayed once beside the heading. */
  readonly subheadingKey?: string;
  readonly fields: readonly DetailField<T>[];
  /** Built fresh each time Edit is pressed, from the row as it is then. */
  readonly buildEditForm: (row: T) => DetailEditForm<D>;
  /**
   * Persist the draft. Throw to keep the form open with the message in its
   * error banner — validation and the API's refusal both land there. Return
   * a warning to retire a stale draft without announcing a successful save.
   */
  readonly onSave: (
    row: T,
    draft: D,
  ) => Promise<void | { readonly warning: string }>;
  /** Read reactively; the Delete button follows it. */
  readonly canDelete: () => boolean;
  /** The question the confirmation asks — say what is lost. */
  readonly deleteDescription: (row: T) => string;
  /** Throw to keep the dialog open with the error's message — the API's words. */
  readonly onDelete: (row: T) => Promise<void>;
  /** Extra header controls for the row (a lead's lifecycle action). */
  readonly actions?: (row: T) => readonly Node[];
  /** Anything under the fields (a customer's job history). */
  readonly sections?: (row: T) => readonly Node[];
}

export interface DetailMount {
  readonly element: HTMLElement;
  /** Announce an outcome in the page's `role="status"` line. */
  notify(message: string): void;
  dispose(): void;
}

export function mountDetail<T, D>(
  options: MountDetailOptions<T, D>,
): DetailMount {
  adoptSheet(LIST_ROUTE_SHEET);

  const { id, noun } = options;
  const cleanups: Cleanup[] = [];
  const editing = signal(false);
  const submitting = signal(false);
  const submitError = signal<string | null>(null);
  const saveWarning = signal<string | null>(null);

  // ── header ─────────────────────────────────────────────────────────────
  const crumb = el(
    'nav',
    { 'data-bn-breadcrumb': '', 'aria-label': 'Breadcrumb' },
    el(
      'a',
      { href: options.back.href, 'data-testid': `${id}-back` },
      fromHtml(GP_ICON_BACK),
      el('span', { 'data-bn-back-label': '' }, options.back.label),
    ),
  );
  const heading = el('h1', { 'data-testid': `${id}-heading` });
  const subheading = el('p', {
    hidden: true,
    'data-testid': options.subheadingKey
      ? `${id}-field-${options.subheadingKey}`
      : undefined,
  });
  const editButton = el(
    'button',
    {
      type: 'button',
      'data-bn-button': '',
      'data-bn-variant': 'secondary',
      'data-testid': `${id}-edit`,
    },
    'Edit',
  );
  const deleteButton = el(
    'button',
    {
      type: 'button',
      'data-bn-button': '',
      'data-bn-variant': 'danger',
      'data-testid': `${id}-delete`,
      hidden: true,
    },
    'Delete',
  );
  const customActions = el('span', {
    'data-bn-detail-custom-actions': '',
    'data-bn-detail-actions': '',
  });
  const actions = el(
    'div',
    { 'data-bn-detail-actions': '', hidden: true },
    customActions,
    editButton,
    deleteButton,
  );
  // Let the action group wrap below the record title on narrow screens.
  const grouped = !!options.fields[0]?.section;
  const header = el(
    'header',
    { 'data-bn-record-heading': '' },
    el(
      'div',
      { 'data-bn-section-header': '', 'data-bn-toolbar': '' },
      el('div', {}, heading, subheading),
      actions,
    ),
  );

  // ── states ─────────────────────────────────────────────────────────────
  const loadingNode = el(
    'p',
    { 'data-bn-loading': '', role: 'status', hidden: true },
    `Loading ${noun}…`,
  );
  const errorNode = el('p', {
    'data-bn-error': '',
    role: 'alert',
    'data-testid': `${id}-error`,
    hidden: true,
  });
  const notice = el('p', {
    'data-bn-notice': '',
    role: 'status',
    'data-testid': `${id}-notice`,
    hidden: true,
  });
  const notify = (message: string): void => {
    notice.textContent = message;
    notice.removeAttribute('hidden');
  };

  // ── fields ─────────────────────────────────────────────────────────────
  const fields = grouped
    ? el('div', { 'data-bn': 'record-detail', hidden: true })
    : el('dl', { 'data-bn-detail-fields': '', hidden: true });
  const editHost = el('div', { 'data-bn-detail-edit': '', hidden: true });
  const sections = el('div', { 'data-bn-detail-sections': '' });

  cleanups.push(
    effect(() => {
      const warning = saveWarning();
      const err = options.error();
      toggle(
        errorNode,
        !!warning || (err !== null && options.row() === undefined),
      );
      if (warning) errorNode.textContent = warning;
      else if (err)
        errorNode.textContent = `Could not load this ${noun}: ${err.message}`;
    }).dispose,
    effect(() => {
      const row = options.row();
      const isLoading = options.loading();
      toggle(loadingNode, isLoading && row === undefined);

      clear(fields);
      clear(customActions);
      clear(sections);
      if (row === undefined) {
        heading.textContent = '';
        toggle(subheading, false);
        toggle(actions, false);
        return;
      }
      heading.textContent = options.heading(row);
      const sub = options.subheading?.(row) ?? '';
      subheading.textContent = sub;
      toggle(subheading, sub !== '');
      toggle(actions, !editing.peek());
      toggle(fields, !editing.peek());
      customActions.append(...(options.actions?.(row) ?? []));
      let list = fields;
      for (const field of options.fields) {
        if (grouped && field.section) {
          list = el('dl', {});
          fields.append(el('section', {}, el('h2', {}, field.section), list));
        }
        const value = field.value(row);
        if (value === null) continue;
        const dd = el(
          'dd',
          { 'data-testid': `${id}-field-${field.key}` },
          value,
        );
        if (field.cell) field.cell(row, dd);
        list.append(
          el(
            'div',
            {
              'data-bn-detail-field': field.key,
              'data-bn-span': field.span,
              'data-bn-summary': field.summary,
            },
            el('dt', {}, field.label),
            dd,
          ),
        );
      }
      sections.append(...(options.sections?.(row) ?? []));
    }).dispose,
  );

  // ── edit ───────────────────────────────────────────────────────────────
  let form: DetailEditForm<D> | null = null;
  let panel: PanelMount | null = null;
  const teardownEdit = (): void => {
    panel?.dispose();
    panel = null;
    form?.dispose();
    form = null;
    clear(editHost);
  };

  const submit = async (): Promise<void> => {
    const row = options.row.peek();
    if (!row || !form || submitting.peek()) return;
    submitting.set(true);
    submitError.set(null);
    try {
      const outcome = await options.onSave(row, form.read());
      editing.set(false);
      if (outcome) {
        saveWarning.set(outcome.warning);
      } else notify('Changes saved.');
    } catch (err) {
      submitError.set(
        err instanceof Error ? err.message : `Could not save this ${noun}.`,
      );
    } finally {
      submitting.set(false);
    }
  };

  // Tracks `editing` only: a reload of the row while the form is open (the
  // one `onSave` itself triggers) must not rebuild the inputs under the
  // user's hands.
  cleanups.push(
    effect(() => {
      const open = editing();
      const hasRow = options.row.peek() !== undefined;
      const closing = panel !== null && !open;
      teardownEdit();
      // Reveal the panel before moving focus. A hidden ancestor blocks focus
      // in browsers even when a DOM shim accepts it.
      toggle(editHost, open);
      toggle(actions, hasRow && !open);
      if (open) {
        const row = options.row.peek();
        if (row !== undefined) {
          form = options.buildEditForm(row);
          submitError.set(null);
          panel = buildPanel({
            title: `Edit ${noun}`,
            body: [form.element],
            onSubmit: submit,
            onCancel: () => editing.set(false),
            submitting,
            submitError,
            submitLabel: 'Save changes',
          });
          editHost.append(panel.element);
          const controls = panel.element.querySelectorAll<HTMLElement>(
            'input:not([type="hidden"]), select, textarea',
          );
          Array.from(controls)
            .find(
              (control) =>
                !control.matches(':disabled, [disabled]') &&
                !control.closest('[hidden]'),
            )
            ?.focus();
        }
      }
      toggle(fields, hasRow && !open);
      toggle(sections, !open);
      toggle(editButton, !open);
      // The panel's own Cancel / Save are the only controls while editing.
      toggle(customActions, !open);
      if (closing) {
        if (hasRow) editButton.focus();
        else crumb.querySelector('a')?.focus();
      }
    }).dispose,
  );

  cleanups.push(
    on(editButton, 'click', () => {
      if (options.row.peek() === undefined || submitting.peek()) return;
      saveWarning.set(null);
      toggle(notice, false);
      notice.textContent = '';
      editing.set(true);
    }),
  );

  // ── delete ─────────────────────────────────────────────────────────────
  cleanups.push(
    effect(() => {
      toggle(deleteButton, options.canDelete() && !editing());
    }).dispose,
  );

  let confirm: ConfirmDialogMount | null = null;
  const teardownConfirm = (): void => {
    confirm?.dispose();
    confirm = null;
  };
  cleanups.push(
    on(deleteButton, 'click', () => {
      const row = options.row.peek();
      if (row === undefined) return;
      teardownConfirm();
      const dialog = mountConfirmDialog({
        id: `${id}-delete`,
        title: `Delete this ${noun}?`,
        description: options.deleteDescription(row),
        confirmLabel: `Delete ${noun}`,
        confirmVariant: 'danger',
        onConfirm: () => options.onDelete(row),
        onClose: teardownConfirm,
      });
      confirm = dialog;
      dialog.open();
    }),
  );

  const root = el(
    'section',
    {
      'data-bn-list-route': '',
      'data-bn-detail-route': '',
      'data-bn-route': id,
    },
    crumb,
    header,
    loadingNode,
    errorNode,
    notice,
    fields,
    editHost,
    sections,
  );

  return {
    element: root,
    notify,
    dispose: () => {
      teardownConfirm();
      teardownEdit();
      for (const fn of cleanups) fn();
    },
  };
}

/** Delete is for the owner and admins only (GP-003 step 6). */
export function canDeleteRecords(role: string | undefined): boolean {
  return role === 'owner' || role === 'admin';
}

function toggle(node: HTMLElement, visible: boolean): void {
  if (visible) node.removeAttribute('hidden');
  else node.setAttribute('hidden', '');
}
