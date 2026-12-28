/**
 * `/jobs/:id` — one job: its schedule, technician, status, address and
 * line items, an edit form, delete, the invoice link once one exists
 * (GP-003, GP-008), and Message, which opens the conversation about this
 * job (GP-055).
 *
 * The frame is `routes/shared/detail.ts`; this file is what a job is. The
 * row is read with `createResource`, edits go through
 * `deps.jobs.update(id, patch)` with only the fields that changed —
 * `address` nested, the two schedule fields as UTC ISO built from the
 * `datetime-local` inputs, `assignedTo: null` to unassign (GP-034), and
 * `actualStart` / `actualEnd` recorded on first Start / Finish. Reopening
 * preserves the recorded interval, including a direct finish with no start.
 *
 * A new schedule rebooks the job's `job_slots` server-side in one batch
 * (GP-104); when every lane is taken the API answers 409 `SLOT_TAKEN` and
 * the form stays open showing its message. Line items are read-only here:
 * once a job exists its price moves only through a change order — the
 * section under the line items (`./job-change-orders.ts`) proposes one,
 * and office and up record the homeowner's answer.
 */

import { computed, effect } from '@basenative/runtime';
import { createResource, isApiError } from '@basenative/fetch';
import {
  JOB_STATUSES,
  canPatchJobStatus,
  type Address,
  type Job,
  type JobLineItem,
  type JobStatus,
  type Workspace,
  type WorkspaceUser,
} from '@greenput/shared/models';
import {
  invoiceShareLink,
  publicSiteOrigin,
  tenantDomainForHostname,
} from '@greenput/shared/utils';
import type { PlatformDeps } from '../../deps.js';
import type { JobPatch } from '../../api/jobs.js';
import { adoptSheet } from '../../styles/sheet.js';
import { el, on, type Cleanup } from '../../lib/dom.js';
import { formatCents } from '../../lib/format.js';
import { dateTimeLocalToIso, toDateTimeLocal } from '../../lib/datetime.js';
import { statusBadge } from '../shared/badge.js';
import {
  canDeleteRecords,
  mountDetail,
  type DetailEditForm,
  type DetailField,
} from '../shared/detail.js';
import { field as formField } from '../shared/field.js';
import { mountEntitySelect } from '../shared/entity-select.js';
import { messageAction } from '../shared/conversation.js';
import { SHARE_LINK_SHEET, mountShareLink } from '../shared/share-link.js';
import { mountTable, timeCell, type TableColumn } from '../shared/table.js';
import { jobTransition } from './job-transition.js';
import { mountJobChangeOrders } from './job-change-orders.js';
import type { RouteView } from '../types.js';
import {
  SHARE_HEADING,
  STATUS_LABELS,
  isAssignable,
  jobsPage,
  jobsPageSearch,
  jobValue,
  userLabel,
} from './jobs.js';

export interface JobDraft {
  title: string;
  status: JobStatus;
  street: string;
  city: string;
  state: string;
  zip: string;
  /** `datetime-local` values; ISO on the wire. */
  scheduledStart: string;
  scheduledEnd: string;
  /** The technician's user id, or '' for unassigned (GP-034). */
  assignedTo: string;
  notes: string;
}

type TextKey = Exclude<keyof JobDraft, 'status' | 'assignedTo'>;

export function renderJobDetailRoute(
  deps: PlatformDeps,
  params: { id: string },
): RouteView {
  const { id } = params;
  const search = jobsPageSearch(jobsPage(window.location.search));
  const jobsPath = '/jobs' + search;
  const origin = new URLSearchParams(window.location.search).get('from');
  const fromCustomer = origin === 'customer';
  const fragment = '#job-' + encodeURIComponent(id);
  adoptSheet(SHARE_LINK_SHEET);
  const cleanups: Cleanup[] = [];

  const resource = createResource<{ data: Job }>(
    async () => {
      const result = await deps.jobs.get(id);
      if (result?.data?.id !== id)
        throw new Error('Could not verify the requested job.');
      return result;
    },
    {
      auto: false,
    },
  );
  void resource.reload();
  // A failed recheck must retire the old amount and its decision actions.
  const row = computed<Job | undefined>(() =>
    resource.error() ? undefined : resource.data()?.data,
  );

  // The team, so the Technician field can print a name: a Job carries only
  // `assignedTo` (GP-034). Unfiltered — a teammate whose role changed since
  // they were assigned still has a name.
  const usersResource = createResource<{ data: WorkspaceUser[] }>(
    () => deps.workspace.listUsers(),
    { auto: true },
  );
  const userNames = computed<ReadonlyMap<string, string>>(
    () =>
      new Map(
        (usersResource.data()?.data ?? []).map((u) => [u.id, userLabel(u)]),
      ),
  );
  // The workspace, for its public site address: "Show invoice link" builds
  // the same URL the API answered when the job was invoiced, from the slug
  // the workspace record carries — never reconstructed (GP-008).
  const workspaceResource = createResource<{ data: Workspace }>(
    () => deps.workspace.get(),
    { auto: true },
  );

  const changeOrders = mountJobChangeOrders({
    deps,
    jobId: id,
    onApplied: () => resource.reload(),
  });
  cleanups.push(changeOrders.dispose);

  const share = mountShareLink({
    testId: 'job-detail-share',
    close: {
      label: 'Close invoice link',
      returnFocus() {
        // The detail frame can replace its actions while the card is open.
        const target =
          detail.element.querySelector<HTMLButtonElement>(
            'button[data-action="show-invoice-link"]',
          ) ?? detail.element.querySelector<HTMLAnchorElement>('nav a');
        target?.focus();
        target?.scrollIntoView({ block: 'center' });
      },
    },
  });
  cleanups.push(share.hide, share.dispose);

  const showInvoiceLink = (job: Job): void => {
    const ws = workspaceResource.data()?.data;
    const origin = ws
      ? publicSiteOrigin(ws, tenantDomainForHostname(window.location.hostname))
      : null;
    if (!job.invoiceToken || !ws || !origin) {
      detail.notify(
        'This workspace has no site address yet, so there is no public invoice link.',
      );
      return;
    }
    share.show(
      invoiceShareLink(origin, job.invoiceToken, {
        businessName: ws.name,
        jobTitle: job.title,
      }),
      SHARE_HEADING,
      `Job ${job.jobNumber}`,
    );
    share.focusLink();
  };

  const fields: readonly DetailField<Job>[] = [
    {
      key: 'status',
      label: 'Status',
      section: 'Billing',
      summary: 'status',
      value: (job) => STATUS_LABELS[job.status],
      cell: (job, dd) => {
        dd.textContent = '';
        dd.append(statusBadge(job.status, STATUS_LABELS[job.status]));
      },
    },
    {
      key: 'total',
      label: 'Job value',
      summary: 'value',
      value: jobValue,
    },
    {
      key: 'invoicing',
      label: 'Invoicing',
      value: () => 'Not yet invoiced',
      cell: (job, dd) => {
        const facts = billingFacts(job);
        if (facts.length) dd.replaceChildren(...facts);

        if (
          deps.auth.user()?.role !== 'owner' ||
          (job.status !== 'invoiced' && job.status !== 'paid')
        )
          return;
        // A full document GET uses the existing API session even if this job
        // predates public share links. An absolute URL also avoids SPA routing
        // when the dev server proxies /api on the app origin.
        const path = deps.api.resolveUrl(
          `/api/jobs/${encodeURIComponent(job.id)}/invoice`,
        );
        dd.append(
          el(
            'a',
            {
              href: new URL(path, window.location.origin).href,
              referrerpolicy: 'no-referrer',
              'data-bn-button': '',
              'data-bn-variant': 'secondary',
              'data-testid': 'job-detail-private-invoice',
            },
            'Open private invoice',
          ),
        );
      },
    },
    {
      key: 'scheduled',
      label: 'Appointment time',
      section: 'Visit',
      value: scheduleLabel,
      cell: (job, dd) => {
        dd.textContent = '';
        if (job.status === 'cancelled') dd.append('Cancelled · ');
        dd.append(timeCell(job.scheduledStart, scheduleLabel(job)));
      },
    },
    {
      key: 'work',
      label: 'Recorded work',
      value: (job) => {
        if (job.status === 'in_progress') return 'Work is still open.';
        if (job.status === 'scheduled' || job.status === 'cancelled')
          return '—';
        return 'Work time unavailable.';
      },
      cell: recordedWork,
    },
    {
      key: 'technician',
      label: 'Technician',
      value: (job) =>
        (job.assignedTo ? userNames().get(job.assignedTo) : undefined) ??
        'Unassigned',
    },
    {
      key: 'address',
      label: 'Service address',
      section: 'Job details',
      value: (job) => addressLine(job.address),
    },
    {
      key: 'customer',
      label: 'Customer',
      summary: 'link',
      value: () => 'Open customer',
      cell: (job, dd) => {
        dd.textContent = '';
        dd.append(
          el('a', { href: `/customers/${job.customerId}` }, 'Open customer'),
        );
      },
    },
    {
      key: 'opportunity',
      label: 'Opportunity',
      summary: 'link',
      value: () => 'Open opportunity',
      cell: (job, dd) => {
        dd.textContent = '';
        dd.append(
          el(
            'a',
            { href: `/opportunities/${job.opportunityId}` },
            'Open opportunity',
          ),
        );
      },
    },
    {
      key: 'notes',
      label: 'Job notes',
      value: (job) => job.notes || '—',
      span: true,
    },
  ];

  const detail = mountDetail<Job, JobDraft>({
    id: 'job-detail',
    noun: 'job',
    back:
      origin === 'today'
        ? { href: '/dashboard' + fragment, label: 'Today' }
        : {
            href:
              search || !window.location.search
                ? jobsPath + fragment
                : jobsPath,
            label: 'Jobs',
          },
    row,
    loading: resource.loading,
    error: resource.error,
    heading: (job) => job.title,
    subheading: (job) => job.jobNumber,
    subheadingKey: 'jobNumber',
    fields,
    buildEditForm: (job) => {
      // The copyable message includes the current title. Retire it before
      // editing so saving cannot restore the previous job's description.
      share.hide();
      return buildJobForm(job, async () => {
        const { data } = await deps.workspace.listUsers();
        return { data: data.filter(isAssignable) };
      });
    },
    onSave: async (job, draft) => {
      const patch = jobPatch(job, draft);
      let uncertain = false;
      try {
        if (Object.keys(patch).length > 0) await deps.jobs.update(id, patch);
      } catch (err) {
        // A refused slot leaves the draft editable. A timeout or lost reply
        // may already have changed the job, so only read it back, never retry.
        if (
          isApiError(err) &&
          err.status >= 400 &&
          err.status < 500 &&
          err.status !== 408
        )
          throw err;
        uncertain = true;
      }
      const latest = (await resource.reload())?.data;
      if (!latest)
        return {
          warning:
            'Could not verify the save. Reload the job before trying again.',
        };
      if (
        uncertain ||
        (patch.status && latest.status !== patch.status) ||
        (patch.scheduledStart &&
          iso(latest.scheduledStart) !== patch.scheduledStart) ||
        (patch.scheduledEnd && iso(latest.scheduledEnd) !== patch.scheduledEnd)
      ) {
        return {
          warning: `Could not confirm the save. Current status is ${STATUS_LABELS[latest.status]}. Review the job before editing again.`,
        };
      }
      return undefined;
    },
    canDelete: () => canDeleteRecords(deps.auth.user()?.role),
    deleteDescription: (job) =>
      `${job.jobNumber} ${job.title} and its line items are removed and its calendar time is freed. This cannot be undone.`,
    onDelete: async () => {
      await deps.jobs.delete(id);
      void deps.router.navigate(jobsPath);
    },
    actions: (job) => {
      // Message: the room about this job, opened or started (GP-055).
      const message = messageAction({
        deps,
        subject: {
          entityType: 'job',
          entityId: id,
          name: `${job.jobNumber} ${job.title}`,
        },
        testId: 'job-detail-message',
        onError: (text) => detail.notify(text),
      });
      cleanups.push(message.dispose);
      // Only a job with a token has a public page; one invoiced before the
      // token existed has none, and offers no link rather than a broken one.
      if (
        !(job.status === 'invoiced' || job.status === 'paid') ||
        !job.invoiceToken ||
        !tenantDomainForHostname(window.location.hostname)
      ) {
        return [message.element];
      }
      const button = el(
        'button',
        {
          type: 'button',
          'data-bn-button': '',
          'data-bn-variant': 'secondary',
          'data-action': 'show-invoice-link',
          'data-testid': 'job-detail-invoice-link',
        },
        'Show invoice link',
      );
      cleanups.push(on(button, 'click', () => showInvoiceLink(job)));
      return [message.element, button];
    },
    sections: (job) => {
      changeOrders.setJob(job);
      return [share.element, lineItems(job.lineItems), changeOrders.element];
    },
  });

  if (fromCustomer) {
    // Derive the destination from the verified job, never a caller-supplied ID.
    const back = detail.element.querySelector<HTMLAnchorElement>('nav a');
    if (back)
      cleanups.push(
        effect(() => {
          const job = row();
          back.href = job?.customerId
            ? `/customers/${encodeURIComponent(job.customerId)}#job-${id}`
            : jobsPath;
          const label = back.querySelector('[data-bn-back-label]');
          if (label) label.textContent = job?.customerId ? 'Customer' : 'Jobs';
        }).dispose,
      );
  }

  return {
    element: detail.element,
    dispose: () => {
      detail.dispose();
      resource.dispose();
      usersResource.dispose();
      workspaceResource.dispose();
      for (const fn of cleanups) fn();
    },
  };
}

function addressLine(address: Address): string {
  const line1 = address.street.trim();
  const line2 = [address.city, address.state].filter(Boolean).join(', ');
  const line3 = [line2, address.zip].filter(Boolean).join(' ');
  return [line1, line3].filter(Boolean).join('\n') || '—';
}

// Job actions stamp instants, never unzoned wall times. Check the original
// calendar day as Date.parse can roll an impossible day into the next month.
function jobInstant(raw?: string): number | null {
  if (typeof raw !== 'string') return null;
  const match = raw.match(
    /^(\d{4}-\d\d-\d\d)T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,3})?)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/,
  );
  if (!match?.[1]) return null;
  const instant = Date.parse(raw);
  if (
    !Number.isFinite(instant) ||
    instant > Date.now() ||
    new Date(match[1]).toISOString().slice(0, 10) !== match[1]
  )
    return null;
  return instant;
}

function recordedWork(job: Job, dd: HTMLElement): void {
  // Reopening retains the previous stamps. Only a closed visit can show
  // that interval. Appointment times never stand in for a missing endpoint.
  if (!['completed', 'invoiced', 'paid'].includes(job.status)) return;
  const end = jobInstant(job.actualEnd);
  const start = jobInstant(job.actualStart);
  const created = jobInstant(job.createdAt);
  if (
    end === null ||
    (job.actualStart !== undefined && start === null) ||
    created === null ||
    (start ?? end) < created ||
    (start !== null && start >= end)
  )
    return;
  const stamp = (ms: number) => {
    const date = new Date(ms);
    const label = date.toLocaleString('en-US', {
      timeZone: 'UTC',
      timeZoneName: 'short',
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
      ...(ms % 60000 ? { second: '2-digit' } : {}),
      ...(ms % 1000 ? { fractionalSecondDigits: 3 } : {}),
    });
    return timeCell(date.toISOString(), label);
  };
  if (start === null) {
    dd.replaceChildren(
      'Finish ',
      stamp(end),
      '\nNo start recorded. Duration unavailable.',
    );
    return;
  }
  // Elapsed milliseconds between zoned instants, including a repeated
  // clock hour. Preserve the same precision as the HiPower work receipt.
  const elapsed = end - start;
  const minutes = Math.floor(elapsed / 60000);
  const seconds = (elapsed % 60000) / 1000;
  const unit = (value: number, name: string) =>
    new Intl.NumberFormat('en-US', {
      style: 'unit',
      unit: name,
      unitDisplay: 'long',
    }).format(value);
  const duration = [
    minutes && unit(minutes, 'minute'),
    seconds && unit(seconds, 'second'),
  ]
    .filter(Boolean)
    .join(' ');
  // Lead with the same device-local clock as the appointment. Keep the
  // exact UTC stamps for comparison with the customer and office receipts.
  const from = new Date(start);
  const to = new Date(end);
  const local =
    from.getTimezoneOffset() || to.getTimezoneOffset()
      ? localInterval(from, to) + '\n'
      : '';
  dd.replaceChildren(
    local,
    el('strong', {}, duration),
    el(
      'span',
      { 'data-bn': 'record-caption' },
      '\nStart ',
      stamp(start),
      '\nFinish ',
      stamp(end),
    ),
  );
}

// Legacy D1 datetime('now') billing values use UTC without an offset.
function billingInstant(raw?: string): number | null {
  return jobInstant(
    typeof raw === 'string' && /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(raw)
      ? raw.replace(' ', 'T') + 'Z'
      : raw,
  );
}

function dateLabel(ms: number): string {
  return new Date(ms).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

// Marking a job paid records a status change, without a payment receipt.
function billingFacts(job: Job): HTMLElement[] {
  const records: HTMLElement[] = [];
  const fact = (label: string, value?: string) => {
    const row = el('div', { 'data-bn': 'record-fact' }, el('span', {}, label));
    if (value) row.append(' ', el('span', {}, value));
    // Keep a separator for text-only copies of adjacent facts.
    row.append('\n');
    records.push(row);
  };
  const issued = billingInstant(job.invoicedAt);
  if (job.status === 'invoiced' || job.status === 'paid') {
    if (issued === null) fact('Invoice date unknown');
    else fact('Invoiced', dateLabel(issued));
  } else if (job.invoicedAt) {
    fact('Invoice timestamp unverified');
  }
  if (job.status === 'paid') {
    const marked = billingInstant(job.paidAt);
    if (marked !== null && (issued === null || marked >= issued)) {
      fact(STATUS_LABELS.paid, dateLabel(marked));
    } else {
      fact(STATUS_LABELS.paid, 'Date unknown');
    }
    records.push(
      el(
        'div',
        { 'data-bn': 'record-caption' },
        'This status does not confirm a customer payment.',
      ),
    );
  } else if (job.paidAt) {
    fact('Paid timestamp unverified');
  }
  return records;
}

/** Use the same device clock for the appointment and recorded interval. */
export function scheduleLabel(
  job: Pick<Job, 'scheduledStart' | 'scheduledEnd'>,
): string {
  return localInterval(
    new Date(job.scheduledStart),
    new Date(job.scheduledEnd),
  );
}

function localInterval(start: Date, end: Date): string {
  if (Number.isNaN(start.getTime())) return '—';
  const day: Intl.DateTimeFormatOptions = {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  };
  const time: Intl.DateTimeFormatOptions = {
    hour: 'numeric',
    minute: '2-digit',
    ...(start.getSeconds() ||
    end.getSeconds() ||
    start.getMilliseconds() ||
    end.getMilliseconds()
      ? { second: '2-digit' }
      : {}),
    ...(start.getMilliseconds() || end.getMilliseconds()
      ? { fractionalSecondDigits: 3 }
      : {}),
  };
  const zoned: Intl.DateTimeFormatOptions = {
    ...time,
    timeZoneName: 'shortOffset',
  };
  // An offset shared by both endpoints only needs printing once. A clock
  // change can repeat a wall time, so retain both offsets when they differ.
  const sameOffset = start.getTimezoneOffset() === end.getTimezoneOffset();
  const from = start.toLocaleString('en-US', {
    ...day,
    ...(sameOffset ? time : zoned),
  });
  if (Number.isNaN(end.getTime())) return from;
  const sameDay = start.toDateString() === end.toDateString();
  const to = end.toLocaleString(
    'en-US',
    sameDay ? zoned : { ...day, ...zoned },
  );
  return `${from} – ${to}`;
}

const LINE_ITEM_COLUMNS: readonly TableColumn<JobLineItem>[] = [
  { key: 'description', label: 'Description', value: (li) => li.description },
  {
    key: 'quantity',
    label: 'Qty',
    value: (li) => String(li.quantity),
    align: 'end',
  },
  {
    key: 'unitPrice',
    label: 'Unit price',
    value: (li) => formatCents(li.unitPrice),
    align: 'end',
  },
  {
    key: 'total',
    label: 'Total',
    value: (li) => formatCents(li.total),
    align: 'end',
  },
];

/** The job's line items, read-only: the invoice prints exactly these. */
function lineItems(items: readonly JobLineItem[]): HTMLElement {
  const host = el('div', {
    'data-bn-table-wrap': '',
    'data-testid': 'job-detail-line-items',
  });
  mountTable(host, {
    columns: LINE_ITEM_COLUMNS,
    rows: items,
    caption: 'Line items',
    emptyMessage: 'No line items.',
  });
  return el(
    'section',
    {
      'data-bn-detail-section': '',
      'aria-labelledby': 'job-detail-line-items-heading',
    },
    el('h2', { id: 'job-detail-line-items-heading' }, 'Line items'),
    host,
  );
}

const iso = (value: string): string => new Date(value).toISOString();

/**
 * Only what changed, nested the way `Job` is. Use the same recorded
 * interval as the Jobs list and dashboard for Start and Finish.
 */
export function jobPatch(
  job: Job,
  draft: JobDraft,
  now: Date = new Date(),
): JobPatch {
  const patch: Record<string, unknown> = {};
  if (draft.title !== job.title) patch['title'] = draft.title;
  if (draft.notes !== job.notes) patch['notes'] = draft.notes;
  if (draft.status !== job.status) {
    if (draft.status === 'in_progress' || draft.status === 'completed') {
      const action = draft.status === 'in_progress' ? 'start' : 'finish';
      Object.assign(patch, jobTransition(action, job, now));
    } else {
      patch['status'] = draft.status;
    }
  }

  const start = dateTimeLocalToIso(draft.scheduledStart);
  if (start && start !== iso(job.scheduledStart)) {
    patch['scheduledStart'] = start;
  }
  const end = dateTimeLocalToIso(draft.scheduledEnd);
  if (end && end !== iso(job.scheduledEnd)) patch['scheduledEnd'] = end;

  if (draft.assignedTo !== (job.assignedTo ?? '')) {
    patch['assignedTo'] = draft.assignedTo || null;
  }

  const address: Partial<Address> = {};
  for (const key of ['street', 'city', 'state', 'zip'] as const) {
    if (draft[key] !== job.address[key]) address[key] = draft[key];
  }
  if (Object.keys(address).length > 0) patch['address'] = address;

  return patch as JobPatch;
}

function buildJobForm(
  job: Job,
  technicians: () => Promise<{ data: WorkspaceUser[] }>,
): DetailEditForm<JobDraft> {
  const cleanups: Cleanup[] = [];
  const draft: JobDraft = {
    title: job.title,
    status: job.status,
    street: job.address.street,
    city: job.address.city,
    state: job.address.state,
    zip: job.address.zip,
    scheduledStart: toDateTimeLocal(new Date(job.scheduledStart)),
    scheduledEnd: toDateTimeLocal(new Date(job.scheduledEnd)),
    assignedTo: job.assignedTo ?? '',
    notes: job.notes,
  };
  const inputs = new Map<
    keyof JobDraft,
    HTMLInputElement | HTMLSelectElement
  >();

  const text = (label: string, key: TextKey, type = 'text'): HTMLElement => {
    const input = el('input', {
      type,
      'data-bn-input': '',
      'data-testid': `job-detail-form-${key}`,
      autocomplete: 'off',
    }) as HTMLInputElement;
    input.value = draft[key];
    inputs.set(key, input);
    cleanups.push(
      on(input, 'input', () => {
        draft[key] = input.value;
        input.removeAttribute('aria-invalid');
      }),
    );
    return formField(label, input);
  };

  const status = el('select', {
    'data-bn-input': '',
    'data-testid': 'job-detail-form-status',
  }) as HTMLSelectElement;
  // Only the moves the API's transition table accepts by PATCH, in the
  // canonical order; invoiced / paid come from their own actions.
  for (const value of JOB_STATUSES) {
    if (!canPatchJobStatus(job.status, value)) continue;
    status.append(el('option', { value }, STATUS_LABELS[value]));
  }
  status.value = draft.status;
  inputs.set('status', status);
  cleanups.push(
    on(status, 'change', () => {
      draft.status = status.value as JobStatus;
    }),
  );

  const technician = mountEntitySelect<WorkspaceUser>({
    label: 'Technician',
    testId: 'job-detail-form-assignedTo',
    placeholder: 'Unassigned',
    noun: 'technicians',
    optionLabel: userLabel,
    source: technicians,
    optional: true,
    emptyMessage: 'No technicians yet — invite your crew under Settings.',
    onChange: (assignedTo) => {
      draft.assignedTo = assignedTo;
    },
  });
  technician.set(draft.assignedTo);
  void technician.load();
  cleanups.push(technician.dispose);

  const notes = el('textarea', {
    'data-bn-input': '',
    'data-testid': 'job-detail-form-notes',
  }) as HTMLTextAreaElement;
  const notesField = formField('Job notes', notes);
  const hint = el(
    'small',
    { id: `${notes.id}-hint` },
    'For your team. Invoice copies omit these notes.',
  );
  notes.setAttribute('aria-describedby', hint.id);
  notes.before(hint);
  notes.value = draft.notes;
  cleanups.push(
    on(notes, 'input', () => {
      draft.notes = notes.value;
    }),
  );

  const grid = el(
    'div',
    { 'data-bn-field-grid': '' },
    text('Title', 'title'),
    formField('Status', status),
    technician.element,
    text('Scheduled start', 'scheduledStart', 'datetime-local'),
    text('Scheduled end', 'scheduledEnd', 'datetime-local'),
    text('Street', 'street'),
    text('City', 'city'),
    text('State', 'state'),
    text('ZIP', 'zip'),
  );

  const reject = (key: keyof JobDraft, message: string): never => {
    const input = inputs.get(key);
    input?.setAttribute('aria-invalid', 'true');
    input?.focus();
    throw new Error(message);
  };

  return {
    element: el('div', {}, grid, notesField),
    read: () => {
      if (!draft.title.trim()) reject('title', 'Title is required.');
      const start = dateTimeLocalToIso(draft.scheduledStart);
      const end = dateTimeLocalToIso(draft.scheduledEnd);
      if (!start) reject('scheduledStart', 'Scheduled start is required.');
      if (!end) reject('scheduledEnd', 'Scheduled end is required.');
      if (start && end && Date.parse(end) <= Date.parse(start)) {
        reject('scheduledEnd', 'Scheduled end must be after the start.');
      }
      return { ...draft };
    },
    dispose: () => {
      for (const fn of cleanups) fn();
    },
  };
}
