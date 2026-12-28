import { afterEach, describe, expect, it } from 'vitest';
import type { Customer } from '@greenput/shared/models';
import { renderCustomersRoute } from './customers.js';
import {
  buildTestDeps,
  createFakeFetch,
  jsonResponse,
  tick,
} from '../../test/helpers.js';

function customer(partial: Partial<Customer>): Customer {
  return {
    id: 'c1',
    firstName: 'Alex',
    lastName: 'Reed',
    contact: {
      email: 'alex@reed.com',
      phone: '5551234567',
      preferredContact: 'phone',
    },
    address: { street: '1 Main', city: 'Town', state: 'CA', zip: '94000' },
    notes: '',
    totalJobValue: 250000,
    jobCount: 3,
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-04-01T00:00:00Z',
    createdBy: 'u1',
    ...partial,
  };
}

function deferredResponse() {
  let resolve!: (response: Response) => void;
  const promise = new Promise<Response>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

describe('renderCustomersRoute', () => {
  let dispose: (() => void) | null = null;
  afterEach(() => {
    dispose?.();
    dispose = null;
  });

  it('shows the exact value and count of jobs marked paid', async () => {
    const fake = createFakeFetch();
    fake.respond('/api/customers', () =>
      jsonResponse({
        data: [customer({ totalJobValue: 250001 })],
        meta: { total: 1, page: 1, perPage: 25 },
      }),
    );
    const deps = buildTestDeps({ fetch: fake.fetch });
    const view = renderCustomersRoute(deps);
    dispose = view.dispose;
    document.body.append(view.element);
    await tick();
    await tick();

    const rows = view.element.querySelectorAll('tbody tr');
    expect(rows).toHaveLength(1);
    expect(rows[0]?.textContent).toMatch(/Alex Reed/);
    expect(rows[0]?.textContent).toContain('$2,500.01 · 3 jobs');
    expect(view.element.querySelector('thead')?.textContent).toContain(
      'Jobs marked paid',
    );
    expect(view.element.textContent).toContain(
      'Verify customer payments separately.',
    );
  });

  it('keeps both contact lines in the same value column on narrow screens', async () => {
    const records = [
      ['lake@example.invalid', '2025550111'],
      ['', '2025550112'],
      ['river@example.invalid', ''],
      ['', ''],
    ] as const;
    const data = records.map(([email, phone], index) =>
      customer({
        id: `c${index}`,
        contact: { email, phone, preferredContact: 'phone' },
      }),
    );
    const deps = buildTestDeps({ fetch: async () => jsonResponse({ data }) });
    const view = renderCustomersRoute(deps);
    dispose = view.dispose;
    await tick();
    const cells = view.element.querySelectorAll('td[data-bn-label="Contact"]');
    expect(cells).toHaveLength(4);
    // The narrow record grid puts ::before (the label) in column one.
    // A second direct child would wrap back under that label.
    for (const cell of cells) expect(cell.childNodes).toHaveLength(1);
    expect(cells[0]?.querySelector('strong')?.textContent).toBe(
      'lake@example.invalid',
    );
    expect(cells[0]?.querySelector('[data-bn-secondary]')?.textContent).toBe(
      '(202) 555-0111',
    );
    expect(cells[1]?.textContent).toBe('(202) 555-0112');
    expect(cells[2]?.textContent).toBe('river@example.invalid');
    expect(cells[3]?.textContent).toBe('—');
  });

  it('toggles the create panel on "New customer" click', async () => {
    const fake = createFakeFetch();
    fake.respond('/api/customers', () =>
      jsonResponse({
        data: [],
        meta: { total: 0, page: 1, perPage: 25 },
      }),
    );
    const deps = buildTestDeps({ fetch: fake.fetch });
    const view = renderCustomersRoute(deps);
    dispose = view.dispose;
    await tick();
    await tick();

    const toolbar = view.element.querySelector('[data-bn-toolbar]');
    expect(
      Array.from(toolbar?.querySelectorAll('input, button') ?? [], (control) =>
        control.getAttribute('data-testid'),
      ),
    ).toEqual(['customers-search', 'customers-new']);
    expect(view.element.querySelector('[data-bn-panel]')).toBeNull();
    (
      view.element.querySelector(
        '[data-testid="customers-new"]',
      ) as HTMLButtonElement
    ).click();
    await tick();
    expect(view.element.querySelector('[data-bn-panel]')).not.toBeNull();
  });

  it('reloads list when search changes', async () => {
    let lastQuery: string | undefined;
    const fake = createFakeFetch();
    fake.respond(/\/api\/customers/, () =>
      jsonResponse({
        data: [],
        meta: { total: 0, page: 1, perPage: 25 },
      }),
    );
    // Override fetch impl to capture query string
    const innerFetch = fake.fetch;
    const captureFetch = ((input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      const match = url.match(/[?&]q=([^&]*)/);
      lastQuery = match ? decodeURIComponent(match[1] ?? '') : undefined;
      return innerFetch(input, init);
    }) as typeof fetch;
    const deps = buildTestDeps({ fetch: captureFetch });
    const view = renderCustomersRoute(deps);
    dispose = view.dispose;
    await tick();
    await tick();

    const search = view.element.querySelector(
      '[data-testid="customers-search"]',
    ) as HTMLInputElement;
    search.value = 'reed';
    search.dispatchEvent(new Event('input', { bubbles: true }));
    await tick();
    await tick();

    expect(lastQuery).toBe('reed');
    expect(fake.calls).toHaveLength(2);
  });

  it('never offers the previous customer while searching or after an outage, and retries only the current search', async () => {
    const pending = deferredResponse();
    let recovered = false;
    const reads: string[] = [];
    const deps = buildTestDeps({
      fetch: async (input) => {
        const url = new URL(String(input), 'https://local.invalid');
        reads.push(url.search);
        if (!url.searchParams.has('q'))
          return jsonResponse({
            data: [customer({ id: 'older', totalJobValue: 30000 })],
            meta: { total: 26, page: 1, perPage: 25 },
          });
        if (!recovered) return pending.promise;
        return jsonResponse({
          data: [
            customer({
              id: 'newer',
              lastName: 'Lake',
              totalJobValue: 28001,
              jobCount: 1,
            }),
          ],
          meta: { total: 1, page: 1, perPage: 25 },
        });
      },
    });
    const view = renderCustomersRoute(deps);
    const root = view.element;
    document.body.append(root);
    dispose = () => {
      view.dispose();
      root.remove();
    };
    await tick();
    const link = () =>
      root.querySelector<HTMLAnchorElement>('a[data-bn-row-link]');
    expect(link()?.getAttribute('href')).toBe('/customers/older');
    const search = root.querySelector<HTMLInputElement>(
      'input[type="search"]',
    )!;
    search.focus();
    search.value = 'Lake';
    search.dispatchEvent(new Event('input'));
    await tick();
    expect(link()).toBeNull();
    expect(root.textContent).not.toContain('$300.00');
    expect(root.querySelector('[data-bn-pagination]:not([hidden])')).toBeNull();
    expect(
      root.querySelector('[data-bn-loading]:not([hidden])'),
    ).not.toBeNull();
    expect(document.activeElement).toBe(search);
    pending.resolve(
      jsonResponse(
        { error: { code: 'OFFLINE', message: 'Unavailable' } },
        { status: 503 },
      ),
    );
    await tick();
    expect(link()).toBeNull();
    expect(root.querySelector('[data-bn-empty]:not([hidden])')).toBeNull();
    expect(
      root.querySelector('[role="alert"]:not([hidden])')?.textContent,
    ).toContain('Could not load customers');
    const retry = root.querySelector<HTMLButtonElement>(
      '[data-testid="customers-retry"]',
    )!;
    recovered = true;
    retry.focus();
    retry.click();
    await tick();
    expect(search.value).toBe('Lake');
    expect(reads).toHaveLength(3);
    expect(reads[1]).toContain('q=Lake');
    expect(reads[2]).toBe(reads[1]);
    expect(link()?.getAttribute('href')).toBe('/customers/newer');
    expect(document.activeElement).toBe(link());
    expect(root.textContent).toContain('$280.01 · 1 job');
    expect(retry.hidden).toBe(true);
  });

  it('distinguishes an empty search from a new directory and discards older replies', async () => {
    const late = deferredResponse();
    const deps = buildTestDeps({
      fetch: async (input) =>
        String(input).includes('q=Old')
          ? late.promise
          : jsonResponse({
              data: [],
              meta: { total: 0, page: 1, perPage: 25 },
            }),
    });
    const view = renderCustomersRoute(deps);
    dispose = view.dispose;
    const search = view.element.querySelector<HTMLInputElement>(
      'input[type="search"]',
    )!;
    const empty = () =>
      view.element.querySelector('[data-bn-empty]:not([hidden])')?.textContent;
    await tick();
    expect(empty()).toContain('No customers yet');
    search.value = 'Old';
    search.dispatchEvent(new Event('input'));
    search.value = 'New';
    search.dispatchEvent(new Event('input'));
    await tick();
    late.resolve(jsonResponse({ data: [customer({})] }));
    await tick();
    expect(empty()).toContain('No customers match');
    expect(view.element.querySelector('[data-bn-row-link]')).toBeNull();
    expect(view.element.textContent).not.toContain('Create one');
  });

  it('rejects the wrong page and recovers when the last page has disappeared', async () => {
    const reads: number[] = [];
    const deps = buildTestDeps({
      fetch: async (input) => {
        const query = new URL(String(input), 'https://local.invalid')
          .searchParams;
        const page = Number(query.get('page'));
        reads.push(page);
        const missing = reads.length > 2;
        return jsonResponse({
          data: missing && page === 2 ? [] : [customer({})],
          meta: {
            total: missing ? 25 : 26,
            page: missing ? page : 1,
            perPage: 25,
          },
        });
      },
    });
    const view = renderCustomersRoute(deps);
    dispose = view.dispose;
    const root = view.element;
    await tick();
    root
      .querySelector<HTMLButtonElement>('[data-testid="customers-next"]')!
      .click();
    await tick();
    expect(root.querySelector('[data-bn-row-link]')).toBeNull();
    const retry = root.querySelector<HTMLButtonElement>(
      '[data-testid="customers-retry"]',
    )!;
    expect(retry.hidden).toBe(false);
    expect(retry.textContent).toBe('Retry');
    retry.click();
    await tick();
    expect(root.textContent).toContain('There are no customers on this page.');
    expect(retry.textContent).toBe('Show first page');
    retry.click();
    await tick();
    expect(reads).toEqual([1, 2, 2, 1]);
    expect(root.querySelector('[data-bn-row-link]')?.textContent).toBe(
      'Alex Reed',
    );
  });

  /* GP-006. Every list stopped at 25 rows with no pager, so the 26th row a
     contractor entered was unreachable from that day on. */
  it('reports meta.total, opens page 2 and resets to page 1 in one read for a new search', async () => {
    const fake = createFakeFetch();
    fake.respond('/api/customers', () => {
      const page = fake.calls.at(-1)?.url.includes('page=2') ? 2 : 1;
      return jsonResponse({
        data: [customer({ id: page === 1 ? 'c1' : 'c26' })],
        meta: { total: 60, page, perPage: 25 },
      });
    });
    const deps = buildTestDeps({ fetch: fake.fetch });
    const view = renderCustomersRoute(deps);
    document.body.append(view.element);
    dispose = () => {
      view.dispose();
      view.element.remove();
    };
    await tick();
    const pager = view.element.querySelector('[data-bn-pagination]');
    expect(pager).not.toBeNull();
    expect(pager?.hasAttribute('hidden')).toBe(false);
    expect(
      pager?.querySelector('[data-bn-pagination-summary]')?.textContent,
    ).toContain('60');

    (
      view.element.querySelector(
        '[data-testid="customers-next"]',
      ) as HTMLButtonElement
    ).click();
    await tick();
    expect(
      fake.calls.some(
        (call) =>
          call.url.includes('/api/customers') &&
          /[?&]page=2(&|$)/.test(call.url),
      ),
    ).toBe(true);
    expect(document.activeElement?.getAttribute('href')).toBe('/customers/c26');
    const search = view.element.querySelector<HTMLInputElement>(
      'input[type="search"]',
    )!;
    search.focus();
    search.value = 'Reed';
    search.dispatchEvent(new Event('input'));
    await tick();
    expect(fake.calls).toHaveLength(3);
    expect(fake.calls[2]?.url).toContain('page=1');
    expect(fake.calls[2]?.url).toContain('q=Reed');
    expect(document.activeElement).toBe(search);
    expect(
      view.element.querySelector('[data-bn-row-link]')?.getAttribute('href'),
    ).toBe('/customers/c1');
  });
});
