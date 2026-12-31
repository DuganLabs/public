import { afterEach, expect, it, vi } from 'vitest';
import {
  buildTestDeps,
  createFakeFetch,
  jsonResponse,
  tick,
} from '../../test/helpers.js';
import { renderPlatformReview } from './platform-review.js';

let dispose: (() => void) | undefined;
afterEach(() => {
  dispose?.();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});
async function mount(response: Response) {
  const fake = createFakeFetch();
  fake.respond('/api/auth/me', () =>
    jsonResponse({
      data: {
        user: {
          id: 'one',
          workspaceId: 'w',
          role: 'owner',
          email: 'owner@example.com',
          firstName: 'Test',
          lastName: 'Owner',
        },
      },
    }),
  );
  const deps = buildTestDeps({ fetch: fake.fetch });
  await deps.auth.checkSession();
  const read = vi.fn().mockResolvedValue(response);
  vi.stubGlobal('fetch', read);
  const view = renderPlatformReview(deps);
  dispose = view.dispose;
  document.body.append(view.node);
  await tick();
  return { read, node: view.node, deps };
}
it('keeps workspace sign-in separate on an admin refusal', async () => {
  const { read, node, deps } = await mount(new Response(null, { status: 401 }));
  expect(deps.auth.user()?.id).toBe('one');
  expect(node.textContent).toContain('separate administrator passkey');
  expect(node.querySelector('a')?.href).toBe(
    'https://private.greenput.com/admin?view=portal',
  );
  expect(read).toHaveBeenCalledTimes(1);
  expect(node.textContent).not.toContain('Business workspaces');
});
it('keeps demo, unknown fees and recorded job value distinct and clears the view on exit', async () => {
  const { node } = await mount(
    jsonResponse({
      data: {
        administrator: 'operator@example.com',
        expiresAt: Date.now() + 60000,
        total: 1,
        page: 1,
        perPage: 25,
        metrics: {
          workspaces: 0,
          users: 0,
          leads: 0,
          jobs: 0,
          records: {
            jobValue: { count: 0, cents: 0 },
            customerPayments: null,
            pendingFees: null,
            paidFees: null,
          },
        },
        workspaces: [
          {
            name: 'Rivertown Electric',
            category: 'demo',
            users: 1,
            owners: 1,
            leads: 14,
            jobs: 1,
          },
        ],
      },
    }),
  );
  expect(node.textContent).toContain('Demo · excluded');
  expect(node.textContent).toContain('Job value · $0.00');
  expect(node.textContent).toContain('Paid booking fees · Unknown');
  window.dispatchEvent(new Event('pagehide'));
  expect(node.textContent).not.toMatch(/Rivertown|operator@example/);
});
