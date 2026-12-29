import { afterEach, describe, expect, it } from 'vitest';
import type { ChangeOrder, Job } from '@greenput/shared/models';
import { renderJobDetailRoute } from './job-detail.js';
import {
  buildTestDeps,
  createFakeFetch,
  jsonResponse,
  tick,
  type FakeFetcher,
} from '../../test/helpers.js';

// The job page's Change orders section: once a job exists its price moves
// only through one of these (PATCH lineItems/total answers 409
// CHANGE_ORDER_REQUIRED). Anyone proposes; office and up record the
// homeowner's yes or no, once; approving re-reads the job so the new lines
// and total show.

const JOB: Job = {
  id: 'j1',
  opportunityId: 'o1',
  customerId: 'c1',
  jobNumber: '#1001',
  title: 'Panel upgrade',
  status: 'in_progress',
  address: { street: '2 Elm St', city: 'Rivertown', state: 'TX', zip: '78702' },
  scheduledStart: '2026-04-07T14:30:00.000Z',
  scheduledEnd: '2026-04-07T16:30:00.000Z',
  lineItems: [
    {
      id: 'li-1',
      description: '200A panel replacement',
      quantity: 1,
      unitPrice: 220000,
      total: 220000,
    },
  ],
  total: 220000,
  notes: '',
  createdAt: '2026-04-01T00:00:00Z',
  updatedAt: '2026-04-01T00:00:00Z',
  createdBy: 'u-dana',
};

function co(partial: Partial<ChangeOrder> = {}): ChangeOrder {
  return {
    id: 'co1',
    workspaceId: 'w1',
    jobId: 'j1',
    number: 'CO-1001',
    title: 'Add a surge protector',
    reason: 'Found on site',
    status: 'proposed',
    lineItems: [
      {
        id: 'l1',
        type: 'material',
        description: 'Whole-home surge protector',
        quantity: 1,
        unitPrice: 79500,
        total: 79500,
      },
    ],
    priceDelta: 79500,
    totalBefore: 220000,
    decisionNote: '',
    createdAt: '2026-04-07T15:00:00Z',
    updatedAt: '2026-04-07T15:00:00Z',
    createdBy: 'u-sam',
    ...partial,
  } as ChangeOrder;
}

function serve(
  fake: FakeFetcher,
  options: { job?: Job; orders?: ChangeOrder[] } = {},
): { posts: () => { url: string; body: unknown }[] } {
  const job = options.job ?? JOB;
  let orders = options.orders ?? [co()];
  fake.respond('/api/workspace/users', () => jsonResponse({ data: [] }));
  fake.respond(/\/api\/workspace$/, () =>
    jsonResponse({ data: { id: 'w1', name: 'Rivertown Electric', slug: 'r' } }),
  );
  fake.respond(/\/api\/jobs\/j1$/, () => jsonResponse({ data: job }));
  fake.respond(/\/api\/change-orders\/co1\/(approve\/consent|reject)$/, () => {
    const last = fake.calls.at(-1);
    if (!last) throw Error('Missing request');
    const status = last.url.endsWith('approve/consent')
      ? 'approved'
      : 'rejected';
    orders = orders.map((o) =>
      o.id === 'co1'
        ? co({ status, decidedAt: '2026-04-07T16:00:00Z', decidedBy: 'u-dana' })
        : o,
    );
    return jsonResponse({ data: orders[0] });
  });
  fake.respond(/\/api\/change-orders(\?.*)?$/, () => {
    const last = fake.calls.at(-1);
    if (!last) throw Error('Missing request');
    if (last.method === 'POST') {
      const body = last.body as { title: string };
      if (body.title === 'too much credit') {
        return jsonResponse(
          {
            error: {
              code: 'NEGATIVE_TOTAL',
              message: 'That credit would take the price below zero.',
            },
          },
          { status: 422 },
        );
      }
      const created = co({ id: 'co2', number: 'CO-1002', title: body.title });
      orders = [created, ...orders];
      return jsonResponse({ data: created }, { status: 201 });
    }
    return jsonResponse({ data: orders });
  });
  return {
    posts: () =>
      fake.calls
        .filter((c) => c.method === 'POST')
        .map(({ url, body }) => ({ url, body })),
  };
}

function q<T extends Element = HTMLElement>(testid: string): T {
  const node = document.querySelector<T>(`[data-testid="${testid}"]`);
  if (!node) throw new Error(`no ${testid}`);
  return node;
}
const has = (testid: string): boolean =>
  document.querySelector(`[data-testid="${testid}"]`) !== null;

function type(testid: string, value: string): void {
  const input = q<HTMLInputElement>(testid);
  input.value = value;
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

async function settle(): Promise<void> {
  for (let i = 0; i < 4; i++) await tick();
}

describe('job detail — change orders', () => {
  let dispose: (() => void) | null = null;
  afterEach(() => {
    dispose?.();
    dispose = null;
    document.body.innerHTML = '';
  });

  async function mount(fake: FakeFetcher, role = 'owner'): Promise<void> {
    history.replaceState(null, '', '/jobs/j1');
    const deps = buildTestDeps({ fetch: fake.fetch });
    deps.auth.setUser({
      id: 'u-dana',
      email: 'dana@example.com',
      firstName: 'Dana',
      lastName: 'Ortiz',
      role,
      workspaceId: 'w1',
    });
    const view = renderJobDetailRoute(deps, { id: 'j1' });
    dispose = view.dispose;
    document.body.append(view.element);
    await settle();
  }

  it('lists the job’s change orders with number, title, signed change and status', async () => {
    const fake = createFakeFetch();
    serve(fake, {
      orders: [
        co(),
        co({
          id: 'co0',
          number: 'CO-1000',
          title: 'Skip the trench',
          priceDelta: -15000,
          status: 'rejected',
        }),
      ],
    });
    await mount(fake);

    expect(
      fake.calls.some(
        (c) => c.method === 'GET' && c.url === '/api/change-orders?jobId=j1',
      ),
    ).toBe(true);
    const row = q('job-change-order-co1');
    expect(row.querySelector('h3')?.textContent).toBe(
      'CO-1001 · Add a surge protector',
    );
    const summary = row.querySelector('[data-bn="record-summary"]');
    expect(summary?.querySelector('[data-bn-status]')?.textContent).toBe(
      'Waiting on homeowner',
    );
    expect(summary?.contains(q('job-change-order-co1-delta'))).toBe(true);
    expect(row.textContent).toContain('CO-1001');
    expect(row.textContent).toContain('Add a surge protector');
    expect(row.textContent).toContain('Waiting on homeowner');
    expect(row.textContent).not.toContain('Not applied');
    expect(q('job-change-order-co1-delta').textContent).toBe('+$795.00');
    expect(q('job-change-order-co0-delta').textContent).toBe('−$150.00');
    expect(
      q('job-change-order-co1')
        .querySelector('[data-bn-status]')
        ?.getAttribute('data-bn-status'),
    ).toBe('proposed');
    // A decided one offers no buttons.
    expect(has('job-change-order-co0-approve')).toBe(false);
  });

  it('says so when there are none', async () => {
    const fake = createFakeFetch();
    serve(fake, { orders: [] });
    await mount(fake);
    expect(q('job-change-orders').textContent).toContain(
      'No change orders yet.',
    );
  });

  it('office and up approve with a note; the job is re-read so the new total shows', async () => {
    const fake = createFakeFetch();
    const api = serve(fake);
    await mount(fake, 'office');
    q('job-change-order-co1-approve').click();
    expect(api.posts()).toEqual([]);
    expect(q('job-change-orders-error').textContent).toContain('affirmatively');
    const jobReads = () =>
      fake.calls.filter((c) => c.method === 'GET' && c.url === '/api/jobs/j1')
        .length;
    const before = jobReads();

    type('job-change-order-co1-note', 'Homeowner said yes by phone');
    q('job-change-order-co1-approve').focus();
    type('job-change-order-co1-note', 'Homeowner approved by phone');
    q('job-change-order-co1-approve').click();
    await settle();

    expect(api.posts()).toEqual([
      {
        url: '/api/change-orders/co1/approve/consent',
        body: {
          note: 'Homeowner approved by phone',
          expectedJobTotal: 220000,
          approval: {
            proposalId: 'co1',
            expectedTotalAfter: 299500,
            affirmative: true,
          },
        },
      },
    ]);
    expect(jobReads()).toBeGreaterThan(before);
    expect(
      q('job-change-order-co1')
        .querySelector('[data-bn-status]')
        ?.getAttribute('data-bn-status'),
    ).toBe('approved');
    expect(has('job-change-order-co1-approve')).toBe(false);
    expect(q('job-change-order-co1').hasAttribute('tabindex')).toBe(false);
    expect(document.activeElement).toBe(q('job-change-orders-propose'));
    expect(
      q('job-change-orders').querySelector('[role="status"]')?.textContent,
    ).toBe('CO-1001. Approved.');
  });

  it('rejects missing review totals in the client before creating a request', async () => {
    const fake = createFakeFetch();
    const deps = buildTestDeps({ fetch: fake.fetch });
    await expect(
      deps.changeOrders.approve('co1', '', Number.NaN, 0),
    ).rejects.toThrow(/job total/);
    expect(fake.calls).toHaveLength(0);
  });

  it.each([404, 405])(
    'never falls back to an unreviewed approval on %s',
    async (status) => {
      const fake = createFakeFetch();
      fake.respond('/api/change-orders/co1/approve/consent', () =>
        jsonResponse({}, { status }),
      );
      const api = serve(fake, { job: { ...JOB, total: 0 } });
      await mount(fake);
      type('job-change-order-co1-note', 'Homeowner approved by phone');
      const original = q('job-change-order-co1-approve');
      original.click();
      await settle();
      original.click();
      expect(api.posts()).toEqual([
        {
          url: '/api/change-orders/co1/approve/consent',
          body: {
            note: 'Homeowner approved by phone',
            expectedJobTotal: 0,
            approval: {
              proposalId: 'co1',
              expectedTotalAfter: 79500,
              affirmative: true,
            },
          },
        },
      ]);
      expect(q('job-change-orders-error').textContent).toContain(
        'Could not confirm',
      );
      expect(q('job-change-order-co1').textContent).toContain(
        'Waiting on homeowner',
      );
      expect(
        fake.calls.filter(
          (c) => c.method === 'GET' && c.url.endsWith('/jobs/j1'),
        ),
      ).toHaveLength(2);
    },
  );

  it.each([-1, 0.5, Number.MAX_SAFE_INTEGER + 1])(
    'withholds approval when the reviewed job cents are invalid (%s)',
    async (total) => {
      const fake = createFakeFetch();
      const api = serve(fake, { job: { ...JOB, total } });
      await mount(fake);
      expect(has('job-change-order-co1-approve')).toBe(false);
      expect(q('job-change-order-co1').textContent).toContain(
        'Approval is unavailable',
      );
      expect(api.posts()).toEqual([]);
    },
  );

  it('withholds stale approval after a conflict and requires fresh review before retry', async () => {
    const fake = createFakeFetch();
    let total = 220000;
    fake.respond(/\/api\/jobs\/j1$/, () =>
      jsonResponse({ data: { ...JOB, total } }),
    );
    fake.respond('/api/change-orders/co1/approve/consent', () => {
      total = 200000;
      return jsonResponse(
        { error: { code: 'PARENT_CHANGED', message: 'private detail' } },
        { status: 409 },
      );
    });
    const api = serve(fake);
    await mount(fake);
    const caption = () => q('job-change-order-co1-prices').textContent;
    expect(caption()).toContain('$2,995.00');
    type('job-change-order-co1-note', 'Homeowner approved by phone');
    const button = q('job-change-order-co1-approve');
    button.focus();
    button.click();
    button.click();
    await settle();
    expect(api.posts()).toHaveLength(1);
    expect(caption()).toContain('$2,000.00');
    expect(caption()).toContain('$2,795.00');
    expect(caption()).not.toContain('$2,995.00');
    expect(document.activeElement).toBe(q('job-change-orders-error'));
    expect(q('job-change-orders-error').textContent).toMatch(/review/i);
    expect(document.body.textContent).not.toContain('private detail');
    type('job-change-order-co1-note', 'Homeowner approved by phone');
    q('job-change-order-co1-approve').click();
    await settle();
    expect(api.posts()[1]?.body).toEqual({
      note: 'Homeowner approved by phone',
      expectedJobTotal: 200000,
      approval: {
        proposalId: 'co1',
        expectedTotalAfter: 279500,
        affirmative: true,
      },
    });
  });

  it('removes stale controls when a job recheck fails after a lost decision reply', async () => {
    const fake = createFakeFetch();
    let failed = false;
    fake.respond(/\/api\/jobs\/j1$/, () =>
      failed
        ? jsonResponse(
            { error: { code: 'UNAVAILABLE', message: 'Unavailable' } },
            { status: 503 },
          )
        : jsonResponse({ data: JOB }),
    );
    fake.respond('/api/change-orders/co1/approve/consent', () => {
      failed = true;
      return jsonResponse({}, { status: 502 });
    });
    const api = serve(fake);
    await mount(fake);
    type('job-change-order-co1-note', 'Homeowner approved by phone');
    q('job-change-order-co1-approve').click();
    await settle();
    expect(api.posts()).toHaveLength(1);
    expect(has('job-change-order-co1-approve')).toBe(false);
    expect(has('job-detail-field-total')).toBe(false);
    expect(document.body.textContent).toContain('Could not load this job');
  });

  it('supports a credit without a minus key and previews the same per-line rounding as the API', async () => {
    const fake = createFakeFetch();
    const api = serve(fake, { job: { ...JOB, total: 30000 }, orders: [] });
    await mount(fake);
    q('job-change-orders-propose').click();
    expect(document.activeElement).toBe(q('job-change-orders-form-title'));
    type('job-change-orders-form-title', 'Material credit');
    type('job-change-orders-form-line-0-description', 'Unused conduit');
    type('job-change-orders-form-line-0-quantity', '1.5');
    const direction = q<HTMLSelectElement>(
      'job-change-orders-form-line-0-direction',
    );
    direction.value = 'credit';
    direction.dispatchEvent(new Event('change', { bubbles: true }));
    type('job-change-orders-form-line-0-unitPrice', '13.33');
    q('job-change-orders-form-add-line').click();
    expect(document.activeElement).toBe(
      q('job-change-orders-form-line-1-description'),
    );
    q('job-change-orders-form-line-1-remove').click();
    expect(document.activeElement).toBe(
      q('job-change-orders-form-line-0-description'),
    );
    expect(
      q<HTMLSelectElement>('job-change-orders-form-line-0-direction').value,
    ).toBe('credit');
    const preview = q('job-change-orders-preview');
    expect(preview.textContent).toContain('−$19.99');
    expect(preview.textContent).toContain('$280.01');
    for (const invalid of ['13.337', '1,33', '1 3', '12345678912345678900']) {
      type('job-change-orders-form-line-0-unitPrice', invalid);
      expect(preview.textContent).not.toContain('$280.01');
      q('job-change-orders-form-submit').click();
      expect(api.posts()).toHaveLength(0);
    }
    type('job-change-orders-form-line-0-unitPrice', '13.33');
    q('job-change-orders-form-submit').focus();
    q('job-change-orders-form-submit').click();
    q('job-change-orders-form-submit').click();
    await settle();
    expect(api.posts()).toHaveLength(1);
    expect(api.posts()[0]?.body).toMatchObject({
      lineItems: [{ unitPrice: -1333, quantity: 1.5 }],
    });
    expect(document.activeElement).toBe(q('job-change-order-co2-note'));
    expect(q('job-change-order-co2').hasAttribute('tabindex')).toBe(false);
  });

  it('rechecks the list without a second proposal when the create reply is lost', async () => {
    const fake = createFakeFetch();
    let saved = false;
    fake.respond(/\/api\/change-orders(\?.*)?$/, () => {
      if (fake.calls.at(-1)?.method === 'POST') {
        saved = true;
        return jsonResponse({}, { status: 502 });
      }
      return jsonResponse({ data: saved ? [co()] : [] });
    });
    const api = serve(fake);
    await mount(fake);
    q('job-change-orders-propose').click();
    type('job-change-orders-form-title', 'Add a surge protector');
    type(
      'job-change-orders-form-line-0-description',
      'Whole-home surge protector',
    );
    type('job-change-orders-form-line-0-unitPrice', '795');
    const send = q('job-change-orders-form-submit');
    send.click();
    send.click();
    await settle();
    expect(api.posts()).toHaveLength(1);
    expect(has('job-change-orders-form-submit')).toBe(false);
    expect(has('job-change-order-co1')).toBe(true);
    expect(document.activeElement).toBe(q('job-change-orders-error'));
  });

  it('reject records the no', async () => {
    const fake = createFakeFetch();
    const api = serve(fake);
    await mount(fake);
    q('job-change-order-co1-reject').click();
    await settle();
    expect(api.posts()).toEqual([
      { url: '/api/change-orders/co1/reject', body: { note: '' } },
    ]);
  });

  it('a technician can propose but not decide', async () => {
    const fake = createFakeFetch();
    serve(fake);
    await mount(fake, 'tech');
    expect(has('job-change-order-co1-approve')).toBe(false);
    expect(has('job-change-order-co1-reject')).toBe(false);
    expect(has('job-change-orders-propose')).toBe(true);
  });

  it('proposes a change: dollars typed, signed cents sent, the list re-read', async () => {
    const fake = createFakeFetch();
    const api = serve(fake);
    await mount(fake, 'tech');

    q('job-change-orders-propose').click();
    type('job-change-orders-form-title', 'Move the meter');
    type('job-change-orders-form-reason', 'Utility asked');
    type('job-change-orders-form-line-0-description', 'Relocate meter base');
    type('job-change-orders-form-line-0-quantity', '2');
    type('job-change-orders-form-line-0-unitPrice', '420.50');
    q('job-change-orders-form-add-line').click();
    type(
      'job-change-orders-form-line-1-description',
      'Credit: old base reused',
    );
    type('job-change-orders-form-line-1-unitPrice', '-100');
    q('job-change-orders-form-submit').click();
    await settle();

    expect(api.posts()).toEqual([
      {
        url: '/api/change-orders',
        body: {
          jobId: 'j1',
          title: 'Move the meter',
          reason: 'Utility asked',
          lineItems: [
            {
              type: 'labor',
              description: 'Relocate meter base',
              quantity: 2,
              unitPrice: 42050,
            },
            {
              type: 'labor',
              description: 'Credit: old base reused',
              quantity: 1,
              unitPrice: -10000,
            },
          ],
        },
      },
    ]);
    expect(has('job-change-order-co2')).toBe(true);
    expect(has('job-change-orders-form-title')).toBe(false);
  });

  it('keeps the form open and shows the API’s message when it refuses', async () => {
    const fake = createFakeFetch();
    serve(fake);
    await mount(fake);
    q('job-change-orders-propose').click();
    type('job-change-orders-form-title', 'too much credit');
    type('job-change-orders-form-line-0-description', 'Credit');
    type('job-change-orders-form-line-0-unitPrice', '-99999');
    q('job-change-orders-form-submit').click();
    await settle();
    expect(q('job-change-orders-error').textContent).toContain('below zero');
    expect(has('job-change-orders-form-title')).toBe(true);
  });

  it('checks the form before sending: a title and a described, priced line', async () => {
    const fake = createFakeFetch();
    const api = serve(fake);
    await mount(fake);
    q('job-change-orders-propose').click();
    q('job-change-orders-form-submit').click();
    await settle();
    expect(q('job-change-orders-error').textContent).toContain('title');
    type('job-change-orders-form-title', 'X');
    type('job-change-orders-form-line-0-description', 'Thing');
    type('job-change-orders-form-line-0-unitPrice', 'abc');
    q('job-change-orders-form-submit').click();
    await settle();
    expect(q('job-change-orders-error').textContent).toContain('price');
    expect(api.posts()).toEqual([]);
  });

  it.each(['invoiced', 'paid', 'cancelled'] as const)(
    'keeps undecided changes distinct from recorded decisions when the job is %s',
    async (status) => {
      const fake = createFakeFetch();
      const decidedAt = '2026-04-07T16:00:00Z';
      serve(fake, {
        job: { ...JOB, status },
        orders: [
          co(),
          co({
            id: 'co2',
            number: 'CO-1002',
            status: 'approved',
            decidedAt,
            decisionNote: 'Agreed by phone',
          }),
          co({
            id: 'co3',
            number: 'CO-1003',
            status: 'rejected',
            decidedAt,
            decisionNote: 'Declined by phone',
          }),
        ],
      });
      await mount(fake);
      const section = q('job-change-orders');
      expect(section.textContent).toContain('closed to change orders');
      expect(section.querySelector('button, input')).toBeNull();
      expect(has('job-change-orders-propose')).toBe(false);
      const pending = q('job-change-order-co1');
      const badge = pending.querySelector('[data-bn-status="proposed"]');
      expect(badge?.textContent).toBe('Not applied');
      expect(badge?.getAttribute('data-variant')).not.toBe('warning');
      expect(pending.textContent).toContain(
        'The job closed without a recorded decision on this change.',
      );
      expect(pending.textContent).not.toMatch(
        /Waiting on homeowner|Approved|Rejected|If approved/,
      );
      expect(q('job-change-order-co2').textContent).toMatch(
        /Approved.*Agreed by phone/,
      );
      expect(q('job-change-order-co3').textContent).toMatch(
        /Rejected.*Declined by phone/,
      );
      expect(fake.calls.every((c) => c.method === 'GET')).toBe(true);
    },
  );
});
