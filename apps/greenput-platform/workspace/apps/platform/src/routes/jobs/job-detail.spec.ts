import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Job, WorkspaceUser } from '@greenput/shared/models';
import { jobPatch, renderJobDetailRoute, scheduleLabel } from './job-detail.js';
import { toDateTimeLocal } from '../../lib/datetime.js';
import {
  buildTestDeps,
  createFakeFetch,
  jsonResponse,
  tick,
  type FakeFetcher,
} from '../../test/helpers.js';
import { createDeps, type PlatformDeps } from '../../deps.js';

const START = new Date(2026, 3, 7, 9, 30).toISOString();
const END = new Date(2026, 3, 7, 11, 30).toISOString();

const TEAM: WorkspaceUser[] = [
  {
    id: 'u-dana',
    firstName: 'Dana',
    lastName: 'Ortiz',
    email: 'dana@example.com',
    role: 'owner',
    avatarInitials: 'DO',
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
  },
  {
    id: 'u-sam',
    firstName: 'Sam',
    lastName: 'Lee',
    email: 'sam@example.com',
    role: 'tech',
    avatarInitials: 'SL',
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
  },
  {
    id: 'u-office',
    firstName: 'Pat',
    lastName: 'Desk',
    email: 'pat@example.com',
    role: 'office',
    avatarInitials: 'PD',
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
  },
];

function job(partial: Partial<Job> = {}): Job {
  return {
    id: 'j1',
    opportunityId: 'o1',
    customerId: 'c1',
    jobNumber: '#1001',
    title: 'Panel upgrade',
    status: 'scheduled',
    address: {
      street: '2 Elm St',
      city: 'Rivertown',
      state: 'TX',
      zip: '78702',
    },
    scheduledStart: START,
    scheduledEnd: END,
    lineItems: [
      {
        id: 'li-1',
        description: '200A panel replacement',
        quantity: 1,
        unitPrice: 220000,
        total: 220000,
      },
    ],
    total: 265213,
    notes: 'Gate code 1234.',
    assignedTo: 'u-sam',
    createdAt: '2026-04-01T00:00:00Z',
    updatedAt: '2026-04-01T00:00:00Z',
    createdBy: 'u-dana',
    ...partial,
  };
}

/**
 * One handler for `/api/jobs/j1`: the GET answers with the current row, a
 * PATCH merges its body in (the way the real route reads back what it
 * wrote), a DELETE answers as told. The team and the workspace are the
 * other two reads the page makes.
 */
function serve(
  fake: FakeFetcher,
  initial: Job,
  options: {
    onDelete?: () => Response;
    onPatch?: () => Response | null;
  } = {},
): { current: () => Job } {
  let current = initial;
  fake.respond('/api/workspace/users', () => jsonResponse({ data: TEAM }));
  fake.respond(/\/api\/workspace$/, () =>
    jsonResponse({
      data: { id: 'w1', name: 'Rivertown Electric', slug: 'rivertown' },
    }),
  );
  fake.respond(/\/api\/jobs\/j1$/, () => {
    const last = fake.calls[fake.calls.length - 1];
    if (last?.method === 'PATCH') {
      const refused = options.onPatch?.();
      if (refused) return refused;
      const body = last.body as Partial<Job> & { assignedTo?: string | null };
      const { assignedTo, address, ...rest } = body;
      current = {
        ...current,
        ...rest,
        address: { ...current.address, ...(address ?? {}) },
      };
      if (assignedTo === null) delete current.assignedTo;
      else if (assignedTo) current.assignedTo = assignedTo;
    }
    if (last?.method === 'DELETE') {
      return options.onDelete?.() ?? jsonResponse({ data: { deleted: true } });
    }
    return jsonResponse({ data: current });
  });
  return { current: () => current };
}

function q<T extends Element = HTMLElement>(testid: string): T {
  const node = document.querySelector<T>(`[data-testid="${testid}"]`);
  if (!node) throw new Error(`no ${testid}`);
  return node;
}

function type(testid: string, value: string): void {
  const input = q<HTMLInputElement>(testid);
  input.value = value;
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

function choose(testid: string, value: string): void {
  const select = q<HTMLSelectElement>(testid);
  select.value = value;
  select.dispatchEvent(new Event('change', { bubbles: true }));
}

function signIn(deps: PlatformDeps, role: string): void {
  deps.auth.setUser({
    id: 'u-dana',
    email: 'dana@example.com',
    firstName: 'Dana',
    lastName: 'Ortiz',
    role,
    workspaceId: 'w1',
  });
}

describe('renderJobDetailRoute', () => {
  beforeEach(() => {
    const host = vi
      .spyOn(window.location, 'hostname', 'get')
      .mockReturnValue('app.greenput.com');
    return () => host.mockRestore();
  });
  let dispose: (() => void) | null = null;
  afterEach(() => {
    dispose?.();
    dispose = null;
    document.body.innerHTML = '';
  });

  async function mount(
    fake: FakeFetcher,
    role = 'owner',
    baseUrl?: string,
    search = '',
  ): Promise<HTMLElement> {
    history.replaceState(null, '', '/jobs/j1' + search);
    const deps = baseUrl
      ? createDeps({ fetch: fake.fetch, baseUrl, skipGuards: true })
      : buildTestDeps({ fetch: fake.fetch });
    signIn(deps, role);
    const view = renderJobDetailRoute(deps, { id: 'j1' });
    dispose = view.dispose;
    document.body.append(view.element);
    await tick();
    await tick();
    return view.element;
  }

  it.each([
    ['?page=2&next=https://example.invalid/', '/jobs?page=2#job-j1', 'Jobs'],
    ['?from=today&next=https://example.invalid/', '/dashboard#job-j1', 'Today'],
    ['?page=-1&from=invalid', '/jobs', 'Jobs'],
    ['?from=customer&customerId=other', '/customers/c1#job-j1', 'Customer'],
  ])(
    'returns only to the local list or verified customer for %s',
    async (search, target, label) => {
      const fake = createFakeFetch();
      serve(fake, job());
      await mount(fake, 'owner', undefined, search);
      expect(q('job-detail-back').getAttribute('href')).toBe(target);
      expect(q('job-detail-back').textContent).toBe(label);
      expect(
        q('job-detail-back')
          .querySelector('svg[aria-hidden="true"] use')
          ?.getAttribute('href'),
      ).toBe('#bn-icon-back');
      expect(fake.calls.every((call) => call.method === 'GET')).toBe(true);
    },
  );

  it('reads GET /api/jobs/:id and renders the fields, the technician by name and the line items', async () => {
    const fake = createFakeFetch();
    serve(fake, job());
    const root = await mount(fake);

    expect(fake.calls[0]).toMatchObject({ method: 'GET', url: '/api/jobs/j1' });
    expect(q('job-detail-heading').textContent).toBe('Panel upgrade');
    expect(q('job-detail-back').getAttribute('href')).toBe('/jobs#job-j1');
    expect(q('job-detail-field-jobNumber').textContent).toBe('#1001');
    expect(q('job-detail-field-technician').textContent).toBe('Sam Lee');
    expect(
      q('job-detail-field-scheduled')
        .querySelector('time')
        ?.getAttribute('datetime'),
    ).toBe(START);
    expect(q('job-detail-field-scheduled').textContent).toBe(
      scheduleLabel({ scheduledStart: START, scheduledEnd: END }),
    );
    expect(q('job-detail-field-address').textContent).toBe(
      '2 Elm St\nRivertown, TX 78702',
    );
    expect(q('job-detail-field-total').textContent).toBe('$2,652.13');
    expect(
      q('job-detail-field-customer').querySelector('a')?.getAttribute('href'),
    ).toBe('/customers/c1');
    expect(
      q('job-detail-field-status')
        .querySelector('[data-bn="badge"]')
        ?.getAttribute('data-bn-status'),
    ).toBe('scheduled');
    const items = q('job-detail-line-items');
    expect(items.querySelectorAll('tbody tr')).toHaveLength(1);
    expect(items.textContent).toContain('200A panel replacement');
    expect(items.textContent).toContain('$2,200.00');
    expect(root.getAttribute('data-bn-route')).toBe('job-detail');
    // No invoice yet, no link to copy.
    expect(
      document.querySelector('[data-testid="job-detail-invoice-link"]'),
    ).toBeNull();
  });

  it('groups billing, visit and related records under navigable headings with a single identifier', async () => {
    const fake = createFakeFetch();
    serve(fake, job({ status: 'invoiced' }));
    const root = await mount(fake);
    expect(root.textContent?.match(/#1001/g)).toHaveLength(1);
    expect(q('job-detail-field-jobNumber').closest('header')).not.toBeNull();
    const groups = root.querySelectorAll('[data-bn="record-detail"] > section');
    expect(
      Array.from(groups, (group) => [
        group.querySelector('h2')?.textContent,
        ...Array.from(group.querySelectorAll('dl dt'), (dt) => dt.textContent),
      ]),
    ).toEqual([
      ['Billing', 'Status', 'Job value', 'Invoicing'],
      ['Visit', 'Appointment time', 'Recorded work', 'Technician'],
      [
        'Job details',
        'Service address',
        'Customer',
        'Opportunity',
        'Job notes',
      ],
    ]);
    expect(groups[0]?.contains(q('job-detail-private-invoice'))).toBe(true);
    expect(groups[2]?.querySelectorAll('dd a[href]')).toHaveLength(2);
    q('job-detail-edit').click();
    await tick();
    expect(q('job-detail-private-invoice').closest('[hidden]')).not.toBeNull();
  });

  it('Message opens the room that already exists for this job — nothing is created', async () => {
    const fake = createFakeFetch();
    serve(fake, job());
    fake.respond('/api/chat/rooms', () =>
      jsonResponse({
        data: [
          {
            id: 'room-7',
            name: '#1001 Panel upgrade',
            entityType: 'job',
            entityId: 'j1',
            createdBy: 'u-dana',
            createdAt: '2026-09-14T00:00:00.000Z',
          },
        ],
        meta: { total: 1, page: 1, perPage: 50 },
      }),
    );
    await mount(fake);
    q('job-detail-message').click();
    await tick();
    await tick();
    const lookup = fake.calls.find((c) => c.url.startsWith('/api/chat/rooms'));
    expect(lookup?.method).toBe('GET');
    expect(lookup?.url).toContain('entityType=job');
    expect(lookup?.url).toContain('entityId=j1');
    expect(fake.calls.some((c) => c.method === 'POST')).toBe(false);
    expect(window.location.pathname).toBe('/chat/room-7');
  });

  it('Message creates the room, named "#1001 Panel upgrade", when there is none yet', async () => {
    const fake = createFakeFetch();
    serve(fake, job());
    fake.respond('/api/chat/rooms', () => {
      const last = fake.calls[fake.calls.length - 1];
      if (last?.method === 'POST') {
        return jsonResponse(
          {
            data: {
              id: 'room-new',
              ...(last.body as Record<string, unknown>),
              createdBy: 'u-dana',
              createdAt: '2026-09-14T00:00:00.000Z',
            },
          },
          { status: 201 },
        );
      }
      return jsonResponse({
        data: [],
        meta: { total: 0, page: 1, perPage: 50 },
      });
    });
    await mount(fake);
    q('job-detail-message').click();
    await tick();
    await tick();
    const post = fake.calls.find((c) => c.method === 'POST');
    expect(post?.body).toEqual({
      name: '#1001 Panel upgrade',
      entityType: 'job',
      entityId: 'j1',
    });
    expect(window.location.pathname).toBe('/chat/room-new');
  });

  it('an unassigned job says so', async () => {
    const fake = createFakeFetch();
    const unassigned = job();
    delete unassigned.assignedTo;
    serve(fake, unassigned);
    await mount(fake);
    expect(q('job-detail-field-technician').textContent).toBe('Unassigned');
  });

  it.each([
    ['scheduled', ['scheduled', 'in_progress', 'completed', 'cancelled']],
    ['completed', ['in_progress', 'completed']],
    ['invoiced', ['invoiced']],
    ['paid', ['paid']],
    ['cancelled', ['scheduled', 'cancelled']],
  ] as const)(
    'Edit: a %s job offers only the statuses the API accepts by PATCH',
    async (status, expected) => {
      const fake = createFakeFetch();
      serve(fake, job({ status }));
      await mount(fake);
      q('job-detail-edit').click();
      await tick();
      await tick();
      const select = q<HTMLSelectElement>('job-detail-form-status');
      expect([...select.options].map((o) => o.value)).toEqual(expected);
      expect(select.value).toBe(status);
    },
  );

  it('explains job notes and keeps them editable after invoicing', async () => {
    const fake = createFakeFetch();
    const server = serve(
      fake,
      job({ status: 'invoiced', notes: 'Team note A' }),
    );
    await mount(fake);
    q('job-detail-edit').click();
    await tick();
    await tick();
    const notes = q<HTMLTextAreaElement>('job-detail-form-notes');
    expect(
      document.querySelector(`label[for="${notes.id}"]`)?.textContent,
    ).toBe('Job notes');
    const hint = document.getElementById(
      notes.getAttribute('aria-describedby') ?? '',
    );
    expect(hint?.textContent).toBe(
      'For your team. Invoice copies omit these notes.',
    );
    expect(notes.value).toBe('Team note A');
    type('job-detail-form-notes', 'Team note B');
    q('panel-submit').click();
    await tick();
    await tick();
    await tick();
    expect(server.current()).toMatchObject({
      status: 'invoiced',
      notes: 'Team note B',
    });
    expect(q('job-detail-field-notes').textContent).toContain('Team note B');
    expect(fake.calls.find((call) => call.method === 'PATCH')?.body).toEqual({
      notes: 'Team note B',
    });
  });

  it.each(['completed', 'invoiced', 'paid'] as const)(
    'keeps recorded work separate from the appointment on a %s job',
    async (status) => {
      const fake = createFakeFetch();
      const visit = job({
        status,
        scheduledStart: '2026-04-07T14:00:00Z',
        scheduledEnd: '2026-04-07T15:30:00Z',
        actualStart: '2026-04-07T09:05:00-05:00',
        actualEnd: '2026-04-07T15:28:00.000Z',
      });
      serve(fake, visit);
      await mount(fake);
      const work = q('job-detail-field-work');
      expect(work.textContent).toContain('83 minutes');
      expect(work.textContent).toMatch(/2:05 PM UTC.*3:28 PM UTC/s);
      expect(
        Array.from(work.querySelectorAll('time'), (el) => el.dateTime),
      ).toEqual(['2026-04-07T14:05:00.000Z', '2026-04-07T15:28:00.000Z']);
      expect(q('job-detail-field-scheduled').textContent).toBe(
        scheduleLabel(visit),
      );
      if (new Date('2026-04-07T14:05:00Z').getTimezoneOffset()) {
        expect(work.textContent).toContain(
          scheduleLabel({
            scheduledStart: '2026-04-07T14:05:00.000Z',
            scheduledEnd: '2026-04-07T15:28:00.000Z',
          }),
        );
      }
      expect(fake.calls.every((call) => call.method === 'GET')).toBe(true);
    },
  );

  it('measures across a repeated hour and keeps sub-minute precision', async () => {
    const fake = createFakeFetch();
    serve(
      fake,
      job({
        status: 'completed',
        createdAt: '2025-10-01T12:00:00Z',
        actualStart: '2025-11-02T01:45:00.250-04:00',
        actualEnd: '2025-11-02T01:45:01.500-05:00',
      }),
    );
    await mount(fake);
    const work = q('job-detail-field-work').textContent;
    expect(work).toContain('60 minutes');
    expect(work).toContain('1.25 seconds');
    expect(work).toMatch(/5:45:00\.250 AM UTC.*6:45:01\.500 AM UTC/s);
  });

  it.each([
    ['2026-04-07T10:00:00Z', undefined],
    ['2026-03-07T10:00:00Z', '2026-03-07T11:00:00Z'],
    ['2026-04-07T10:00:00', '2026-04-07T11:00:00Z'],
    ['2026-04-07T12:00:00Z', '2026-04-07T11:00:00Z'],
    ['2026-04-07T10:00:00Z', '2026-04-07T10:00:00Z'],
    ['2026-04-07T10:00:00Z', '2026-04-31T11:00:00Z'],
    ['2026-04-07T10:00:00Z', '2099-04-07T11:00:00Z'],
    ['2026-04-07T10:00:00Z', '2026-04-07T11:00:00.0005Z'],
  ])(
    'withholds unreliable work times %s – %s',
    async (actualStart, actualEnd) => {
      const fake = createFakeFetch();
      serve(fake, job({ status: 'completed', actualStart, actualEnd }));
      await mount(fake);
      expect(q('job-detail-field-work').textContent).toBe(
        'Work time unavailable.',
      );
      expect(q('job-detail-field-work').querySelector('time')).toBeNull();
    },
  );

  it('reopens a directly finished job without inventing a start or replacing its finish', async () => {
    const fake = createFakeFetch();
    const server = serve(fake, job());
    await mount(fake);

    for (const status of ['completed', 'in_progress', 'completed']) {
      q('job-detail-edit').click();
      await tick();
      await tick();
      choose('job-detail-form-status', status);
      q('panel-submit').click();
      await tick();
      await tick();
      await tick();
      expect(server.current().status).toBe(status);
      const work = q('job-detail-field-work');
      if (status === 'in_progress') {
        expect(work.textContent).toBe('Work is still open.');
        expect(work.querySelector('time')).toBeNull();
      } else {
        expect(work.querySelector('time')?.dateTime).toBe(
          server.current().actualEnd,
        );
        expect(work.textContent).toContain(
          'No start recorded. Duration unavailable.',
        );
      }
    }

    const finish = server.current().actualEnd;
    expect(finish).toEqual(expect.any(String));
    expect(server.current().actualStart).toBeUndefined();
    expect(
      fake.calls.filter((c) => c.method === 'PATCH').map((c) => c.body),
    ).toEqual([
      { status: 'completed', actualEnd: finish },
      { status: 'in_progress' },
      { status: 'completed' },
    ]);
  });

  it('Edit: reschedule, reassign and start the job — one PATCH with ISO times, the technician and the stamped actualStart', async () => {
    const fake = createFakeFetch();
    const server = serve(fake, job());
    const root = await mount(fake);

    q('job-detail-edit').click();
    await tick();
    await tick();
    expect(root.querySelector('[data-bn-panel] h2')?.textContent).toBe(
      'Edit job',
    );
    const startInput = q<HTMLInputElement>('job-detail-form-scheduledStart');
    expect(startInput.type).toBe('datetime-local');
    expect(startInput.value).toBe(toDateTimeLocal(new Date(START)));
    // The technician select lists the assignable roles only, current one chosen.
    const tech = q<HTMLSelectElement>('job-detail-form-assignedTo');
    expect([...tech.options].map((o) => o.value)).toEqual([
      '',
      'u-dana',
      'u-sam',
    ]);
    expect(tech.value).toBe('u-sam');

    const newStart = new Date(2026, 3, 8, 13, 0);
    const newEnd = new Date(2026, 3, 8, 15, 0);
    type('job-detail-form-scheduledStart', toDateTimeLocal(newStart));
    type('job-detail-form-scheduledEnd', toDateTimeLocal(newEnd));
    choose('job-detail-form-assignedTo', 'u-dana');
    choose('job-detail-form-status', 'in_progress');
    q('panel-submit').click();
    await tick();
    await tick();
    await tick();

    const patch = fake.calls.find((c) => c.method === 'PATCH');
    expect(patch?.url).toBe('/api/jobs/j1');
    const body = patch?.body as Record<string, unknown>;
    expect(body).toMatchObject({
      scheduledStart: newStart.toISOString(),
      scheduledEnd: newEnd.toISOString(),
      assignedTo: 'u-dana',
      status: 'in_progress',
    });
    expect(typeof body['actualStart']).toBe('string');
    expect(Object.keys(body).sort()).toEqual([
      'actualStart',
      'assignedTo',
      'scheduledEnd',
      'scheduledStart',
      'status',
    ]);
    expect(server.current().scheduledStart).toBe(newStart.toISOString());
    // Re-read: the new schedule and technician render.
    expect(root.querySelector('[data-bn-panel]')).toBeNull();
    expect(
      q('job-detail-field-scheduled')
        .querySelector('time')
        ?.getAttribute('datetime'),
    ).toBe(newStart.toISOString());
    expect(q('job-detail-field-technician').textContent).toBe('Dana Ortiz');
    expect(q('job-detail-notice').textContent).toBe('Changes saved.');
  });

  it('unassigning sends assignedTo: null; the address goes nested', async () => {
    const fake = createFakeFetch();
    serve(fake, job());
    await mount(fake);
    q('job-detail-edit').click();
    await tick();
    await tick();
    choose('job-detail-form-assignedTo', '');
    type('job-detail-form-zip', '78703');
    q('panel-submit').click();
    await tick();
    await tick();
    const patch = fake.calls.find((c) => c.method === 'PATCH');
    expect(patch?.body).toEqual({
      assignedTo: null,
      address: { zip: '78703' },
    });
  });

  it('saving with nothing changed makes no PATCH at all', async () => {
    const fake = createFakeFetch();
    serve(fake, job());
    await mount(fake);
    q('job-detail-edit').click();
    await tick();
    q('panel-submit').click();
    await tick();
    await tick();
    expect(fake.calls.some((c) => c.method === 'PATCH')).toBe(false);
    expect(document.querySelector('[data-bn-panel]')).toBeNull();
  });

  it('refuses an end at or before the start before any request is made', async () => {
    const fake = createFakeFetch();
    serve(fake, job());
    const root = await mount(fake);
    q('job-detail-edit').click();
    await tick();
    type('job-detail-form-scheduledEnd', toDateTimeLocal(new Date(START)));
    q('panel-submit').click();
    await tick();
    await tick();
    expect(fake.calls.some((c) => c.method === 'PATCH')).toBe(false);
    expect(
      root.querySelector('[data-bn-panel-form] [data-bn-error]')?.textContent,
    ).toBe('Scheduled end must be after the start.');
    expect(q('job-detail-form-scheduledEnd').getAttribute('aria-invalid')).toBe(
      'true',
    );
  });

  it.each([
    [502, 'cancelled', 'Cancelled'],
    [502, 'scheduled', 'Scheduled'],
    [200, 'scheduled', 'Scheduled'],
  ] as const)(
    'rechecks a %i cancellation reply once and shows the actual %s job',
    async (reply, status, label) => {
      const fake = createFakeFetch();
      let patched = false;
      fake.respond(/\/api\/jobs\/j1$/, () => {
        if (fake.calls.at(-1)?.method === 'PATCH') {
          patched = true;
          return reply === 502
            ? new Response(null, { status: 502 })
            : jsonResponse({ data: job({ status: 'cancelled' }) });
        }
        return jsonResponse({ data: patched ? job({ status }) : job() });
      });
      serve(fake, job());
      const root = await mount(fake);
      q('job-detail-edit').click();
      await tick();
      choose('job-detail-form-status', 'cancelled');
      q('panel-submit').click();
      await tick();
      await tick();
      expect(
        fake.calls
          .filter((c) => c.url.endsWith('/api/jobs/j1'))
          .map((c) => c.method),
      ).toEqual(['GET', 'PATCH', 'GET']);
      expect(root.querySelector('[data-bn-panel]')).toBeNull();
      expect(q('job-detail-notice').textContent).not.toContain(
        'Changes saved.',
      );
      expect(q('job-detail-field-status').textContent).toBe(label);
      expect(q('job-detail-field-scheduled').textContent).toBe(
        (status === 'cancelled' ? 'Cancelled · ' : '') + scheduleLabel(job()),
      );
      expect(q('job-detail-error').getAttribute('role')).toBe('alert');
      expect(q('job-detail-error').hidden).toBe(false);
      expect(q('job-detail-error').textContent).toContain(
        `Current status is ${label}.`,
      );
      q('job-detail-edit').click();
      await tick();
      expect(q('job-detail-error').hidden).toBe(true);
      expect(q<HTMLSelectElement>('job-detail-form-status').value).toBe(status);
    },
  );

  it.each(['missing', 'other job'])(
    'retires the previous schedule and suppresses success on an invalid recheck (%s)',
    async (result) => {
      const fake = createFakeFetch();
      let patched = false;
      fake.respond(/\/api\/jobs\/j1$/, () => {
        if (fake.calls.at(-1)?.method === 'PATCH') {
          patched = true;
          return jsonResponse({ data: job({ status: 'cancelled' }) });
        }
        if (!patched) return jsonResponse({ data: job() });
        return result === 'missing'
          ? new Response(null, { status: 503 })
          : jsonResponse({ data: job({ id: 'j2', status: 'cancelled' }) });
      });
      serve(fake, job());
      const root = await mount(fake);
      q('job-detail-edit').click();
      await tick();
      choose('job-detail-form-status', 'cancelled');
      q('panel-submit').click();
      await tick();
      await tick();
      expect(q('job-detail-notice').textContent).not.toContain(
        'Changes saved.',
      );
      expect(q('job-detail-error').textContent).toContain('Reload');
      expect(root.querySelector('[data-bn-panel]')).toBeNull();
      expect(
        root.querySelector('[data-testid="job-detail-field-status"]'),
      ).toBeNull();
      expect(q('job-detail-edit').closest('[hidden]')).not.toBeNull();
      expect(document.activeElement).toBe(q('job-detail-back'));
      expect(fake.calls.filter((c) => c.method === 'PATCH')).toHaveLength(1);
    },
  );

  it("a 409 SLOT_TAKEN keeps the form open with the API's message", async () => {
    const fake = createFakeFetch();
    serve(fake, job(), {
      onPatch: () =>
        jsonResponse(
          {
            error: {
              code: 'SLOT_TAKEN',
              message: 'That time just went — pick another',
            },
          },
          { status: 409 },
        ),
    });
    const root = await mount(fake);
    q('job-detail-edit').click();
    await tick();
    type(
      'job-detail-form-scheduledStart',
      toDateTimeLocal(new Date(2026, 3, 8, 8, 0)),
    );
    type(
      'job-detail-form-scheduledEnd',
      toDateTimeLocal(new Date(2026, 3, 8, 10, 0)),
    );
    q('panel-submit').click();
    await tick();
    await tick();
    expect(root.querySelector('[data-bn-panel]')).not.toBeNull();
    expect(
      root.querySelector('[data-bn-panel-form] [data-bn-error]')?.textContent,
    ).toBe('That time just went — pick another');
  });

  it('keeps the invoice and paid mark separate on a credited job', async () => {
    const fake = createFakeFetch();
    serve(
      fake,
      job({
        status: 'paid',
        invoicedAt: new Date(2026, 3, 8, 10).toISOString(),
        paidAt: new Date(2026, 3, 9, 12).toISOString(),
        total: 28001,
      }),
    );
    await mount(fake);
    expect(q('job-detail-field-total').textContent).toBe('$280.01');
    expect(q('job-detail-field-status').textContent).toBe('Marked paid');
    const field = q('job-detail-field-invoicing');
    expect(field.querySelectorAll('[data-bn="record-fact"]')).toHaveLength(2);
    expect(field.querySelector('[data-bn="record-caption"]')?.textContent).toBe(
      'This status does not confirm a customer payment.',
    );
    const records = field.textContent;
    expect(records).toContain('Invoiced Apr 8, 2026');
    expect(records).toContain('Marked paid Apr 9, 2026');
    expect(records).toContain('does not confirm a customer payment');
    expect(fake.calls.every((call) => call.method === 'GET')).toBe(true);
  });

  it.each(['office', 'owner'])(
    'keeps an invoiced job unmarked for %s despite a stray paid timestamp',
    async (role) => {
      const fake = createFakeFetch();
      serve(
        fake,
        job({
          status: 'invoiced',
          invoicedAt: new Date(2026, 3, 8, 10).toISOString(),
          paidAt: new Date(2026, 3, 9, 12).toISOString(),
        }),
      );
      await mount(fake, role);
      expect(q('job-detail-field-status').textContent).toBe('Invoiced');
      const records = q('job-detail-field-invoicing').textContent;
      expect(records).toContain('Invoiced Apr 8, 2026');
      expect(records).toContain('Paid timestamp unverified');
      expect(records).not.toMatch(/Marked paid|Apr 9/);
      expect(fake.calls.every((call) => call.method === 'GET')).toBe(true);
    },
  );

  it('does not infer an invoice or paid status from timestamps on a completed job', async () => {
    const fake = createFakeFetch();
    serve(
      fake,
      job({
        status: 'completed',
        invoicedAt: '2026-04-08T10:00:00Z',
        paidAt: '2026-04-08T10:05:00Z',
      }),
    );
    await mount(fake, 'office');
    const records = q('job-detail-field-invoicing').textContent;
    expect(records).toContain('Invoice timestamp unverified');
    expect(records).toContain('Paid timestamp unverified');
    expect(records).not.toMatch(/Marked paid|Invoiced|Apr 8/);
  });

  it.each([
    ['a missing mark date', undefined],
    ['a mark before issue despite its offset', '2026-04-08T11:59:59+02:00'],
    ['a nonexistent calendar day', '2026-04-31T12:00:00Z'],
    ['a future date', '9999-04-08T10:00:00Z'],
  ] as const)(
    'retains the paid status but withholds the date for %s',
    async (_, paidAt) => {
      const fake = createFakeFetch();
      serve(
        fake,
        job({ status: 'paid', invoicedAt: '2026-04-08 10:00:00', paidAt }),
      );
      await mount(fake, 'office');
      const records = q('job-detail-field-invoicing').textContent;
      expect(records).toMatch(/^Invoiced /);
      expect(records).toContain('Marked paid Date unknown');
      expect(records).toContain('does not confirm a customer payment');
    },
  );

  it('accepts a matching D1 UTC issue time and offset paid mark', async () => {
    const fake = createFakeFetch();
    serve(
      fake,
      job({
        status: 'paid',
        invoicedAt: '2026-04-08 10:00:00',
        paidAt: '2026-04-08T06:00:00-04:00',
      }),
    );
    await mount(fake, 'office');
    const records = q('job-detail-field-invoicing').textContent;
    expect(records).toMatch(/^Invoiced (.+)\nMarked paid \1\n/);
    expect(records).not.toContain('unknown');
  });

  it('withholds missing or invalid evidence on an older paid job', async () => {
    const fake = createFakeFetch();
    serve(fake, job({ status: 'paid', total: 28000.5, paidAt: 'invalid' }));
    await mount(fake);
    expect(q('job-detail-field-total').textContent).toBe('Unknown');
    const records = q('job-detail-field-invoicing').textContent;
    expect(records).toContain('Invoice date unknown');
    expect(records).toContain('Marked paid Date unknown');
    expect(records).not.toMatch(/Invalid Date|Not yet invoiced/);
  });

  it.each(['invoiced', 'paid'] as const)(
    'links the owner to the private document for a legacy %s job without a share token',
    async (status) => {
      const fake = createFakeFetch();
      serve(fake, job({ status }));
      const root = await mount(fake, 'owner', 'https://api.example.invalid');
      const link = q<HTMLAnchorElement>('job-detail-private-invoice');
      expect(link.tagName).toBe('A');
      expect(link.textContent).toBe('Open private invoice');
      expect(link.getAttribute('href')).toBe(
        'https://api.example.invalid/api/jobs/j1/invoice',
      );
      expect(link.getAttribute('referrerpolicy')).toBe('no-referrer');
      expect(
        root.querySelector('[data-testid="job-detail-invoice-link"]'),
      ).toBeNull();
      expect(
        fake.calls.every(
          (c) => c.method === 'GET' && !c.url.endsWith('/invoice'),
        ),
      ).toBe(true);
    },
  );

  it.each([
    ['owner', 'scheduled'],
    ['owner', 'completed'],
    ['owner', 'cancelled'],
    ['admin', 'invoiced'],
    ['tech', 'paid'],
    ['office', 'invoiced'],
  ] as const)(
    'hides the owner invoice action for %s on a %s job',
    async (role, status) => {
      const fake = createFakeFetch();
      serve(fake, job({ status, invoiceToken: 'share-only' }));
      const root = await mount(fake, role);
      expect(
        root.querySelector('[data-testid="job-detail-private-invoice"]'),
      ).toBeNull();
      if (status === 'invoiced' || status === 'paid') {
        expect(q('job-detail-invoice-link').textContent).toBe(
          'Show invoice link',
        );
      }
    },
  );

  it('keeps the private invoice without a public copy action on staging', async () => {
    vi.spyOn(window.location, 'hostname', 'get').mockReturnValue(
      'greenput-app-staging.pages.dev',
    );
    const fake = createFakeFetch();
    serve(
      fake,
      job({
        status: 'invoiced',
        invoicedAt: '2026-04-09T00:00:00Z',
        invoiceToken: 'tok-123',
      }),
    );
    await mount(fake);
    expect(q('job-detail-private-invoice').getAttribute('href')).toContain(
      '/api/jobs/j1/invoice',
    );
    expect(
      document.querySelector('[data-testid="job-detail-invoice-link"]'),
    ).toBeNull();
    expect(q<HTMLInputElement>('job-detail-share-url').value).toBe('');
  });

  it('shows the job number and focuses the invoice link on an invoiced job', async () => {
    const fake = createFakeFetch();
    serve(
      fake,
      job({
        status: 'invoiced',
        invoicedAt: '2026-04-09T00:00:00Z',
        invoiceToken: 'tok-123',
      }),
    );
    await mount(fake);
    expect(q('job-detail-field-invoicing').textContent).toMatch(/^Invoiced /);
    expect(q('job-detail-private-invoice').getAttribute('href')).toBe(
      window.location.origin + '/api/jobs/j1/invoice',
    );
    q('job-detail-invoice-link').click();
    await tick();
    const card = q('job-detail-share');
    expect(card.hasAttribute('hidden')).toBe(false);
    expect(q('job-detail-invoice-link').textContent).toBe('Show invoice link');
    expect(card.textContent).toContain('#1001');
    expect(document.activeElement).toBe(q('job-detail-share-url'));
    expect(q<HTMLInputElement>('job-detail-share-url').value).toMatch(
      /^https:\/\/rivertown\.greenput\.com\/invoice\/tok-123$/,
    );
    expect(q('job-detail-share-heading').textContent).toBe(
      'Invoice link ready to share',
    );
  });

  it.each(['button', 'Escape'])(
    'clears the shared invoice via %s and returns to Show invoice link',
    async (method) => {
      const fake = createFakeFetch();
      serve(fake, job({ status: 'paid', invoiceToken: 'example' }));
      await mount(fake);
      const trigger = q('job-detail-invoice-link');
      trigger.click();
      const url = q<HTMLInputElement>('job-detail-share-url');
      expect(url.value).toContain('/invoice/example');
      if (method === 'button') q('job-detail-share-close').click();
      else
        url.dispatchEvent(
          new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
        );
      expect(q('job-detail-share').hidden).toBe(true);
      expect(url.value).toBe('');
      expect(q<HTMLTextAreaElement>('job-detail-share-message').value).toBe('');
      expect(document.activeElement).toBe(trigger);
      expect(fake.calls.every((call) => call.method === 'GET')).toBe(true);
    },
  );

  it('retires the old share message after renaming an invoiced job', async () => {
    const fake = createFakeFetch();
    serve(fake, job({ status: 'invoiced', invoiceToken: 'example' }));
    await mount(fake);
    q('job-detail-invoice-link').click();
    const message = q<HTMLTextAreaElement>('job-detail-share-message');
    expect(message.value).toContain('Panel upgrade');
    q('job-detail-edit').click();
    await tick();
    type('job-detail-form-title', 'Panel inspection');
    q('panel-submit').click();
    await tick();
    await tick();
    await tick();
    expect(q('job-detail-heading').textContent).toBe('Panel inspection');
    expect(message.value).toBe('');
    expect(q('job-detail-share').hidden).toBe(true);
    q('job-detail-invoice-link').click();
    expect(message.value).toContain('Panel inspection');
    expect(message.value).not.toContain('Panel upgrade');
    expect(fake.calls.filter((call) => call.method !== 'GET')).toMatchObject([
      { method: 'PATCH', body: { title: 'Panel inspection' } },
    ]);
  });

  it('Delete is for the owner and admins, confirms, then DELETEs and goes back to /jobs', async () => {
    const fake = createFakeFetch();
    serve(fake, job());
    await mount(fake, 'admin');
    q('job-detail-delete').click();
    await tick();
    expect(
      document.querySelector(
        'dialog[role="alertdialog"][open] #job-detail-delete-title',
      )?.textContent,
    ).toBe('Delete this job?');
    expect(fake.calls.some((c) => c.method === 'DELETE')).toBe(false);
    q('job-detail-delete-confirm').click();
    await tick();
    await tick();
    expect(
      fake.calls.some((c) => c.method === 'DELETE' && c.url === '/api/jobs/j1'),
    ).toBe(true);
    expect(window.location.pathname).toBe('/jobs');
  });

  it('a tech sees no Delete button', async () => {
    const fake = createFakeFetch();
    serve(fake, job());
    await mount(fake, 'tech');
    expect(q('job-detail-delete').hasAttribute('hidden')).toBe(true);
    expect(q('job-detail-edit').hasAttribute('hidden')).toBe(false);
  });

  it("shows the API's reason when a delete is refused", async () => {
    const fake = createFakeFetch();
    serve(fake, job(), {
      onDelete: () =>
        jsonResponse(
          {
            error: { code: 'ERROR', message: 'FOREIGN KEY constraint failed' },
          },
          { status: 500 },
        ),
    });
    await mount(fake);
    q('job-detail-delete').click();
    await tick();
    q('job-detail-delete-confirm').click();
    await tick();
    await tick();
    expect(
      (
        document.querySelector(
          'dialog[role="alertdialog"]',
        ) as HTMLDialogElement
      ).open,
    ).toBe(true);
    expect(q('job-detail-delete-error').textContent).toBe(
      'FOREIGN KEY constraint failed',
    );
    expect(window.location.pathname).toBe('/jobs/j1');
  });

  it('says when the job cannot be loaded', async () => {
    const fake = createFakeFetch();
    fake.respond(/\/api\/jobs\/j1$/, () =>
      jsonResponse(
        { error: { code: 'NOT_FOUND', message: 'Job not found' } },
        { status: 404 },
      ),
    );
    await mount(fake);
    expect(q('job-detail-error').textContent).toBe(
      'Could not load this job: Job not found',
    );
  });
});

describe('jobPatch', () => {
  const now = new Date('2026-04-08T15:00:00.000Z');
  const draft = () => ({
    title: 'Panel upgrade',
    status: 'scheduled' as const,
    street: '2 Elm St',
    city: 'Rivertown',
    state: 'TX',
    zip: '78702',
    scheduledStart: toDateTimeLocal(new Date(START)),
    scheduledEnd: toDateTimeLocal(new Date(END)),
    assignedTo: 'u-sam',
    notes: 'Gate code 1234.',
  });

  it('is empty when nothing changed', () => {
    expect(jobPatch(job(), draft(), now)).toEqual({});
  });

  it('sends the schedule as ISO, the address nested, and null to unassign', () => {
    const newStart = new Date(2026, 3, 8, 13, 0);
    expect(
      jobPatch(
        job(),
        {
          ...draft(),
          scheduledStart: toDateTimeLocal(newStart),
          street: '3 Oak Ave',
          assignedTo: '',
        },
        now,
      ),
    ).toEqual({
      scheduledStart: newStart.toISOString(),
      address: { street: '3 Oak Ave' },
      assignedTo: null,
    });
  });

  it('stamps actualEnd with a move to completed, and leaves one already there alone', () => {
    expect(jobPatch(job(), { ...draft(), status: 'completed' }, now)).toEqual({
      status: 'completed',
      actualEnd: now.toISOString(),
    });
    expect(
      jobPatch(
        job({ actualEnd: '2026-04-07T18:00:00.000Z' }),
        { ...draft(), status: 'completed' },
        now,
      ),
    ).toEqual({ status: 'completed' });
    expect(jobPatch(job(), { ...draft(), status: 'cancelled' }, now)).toEqual({
      status: 'cancelled',
    });
  });
});
