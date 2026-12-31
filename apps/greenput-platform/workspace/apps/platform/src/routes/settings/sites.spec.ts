import { afterEach, expect, it } from 'vitest';
import {
  buildTestDeps,
  createFakeFetch,
  jsonResponse,
  tick,
} from '../../test/helpers.js';
import { renderSites } from './sites.js';

let dispose: (() => void) | undefined;
afterEach(() => {
  dispose?.();
  document.body.replaceChildren();
});

async function mount(reply: () => Response, role = 'owner') {
  const fake = createFakeFetch();
  fake.respond('/api/auth/me', () =>
    jsonResponse({
      data: {
        user: {
          id: 'test',
          workspaceId: 'one',
          role,
          firstName: 'Test',
          lastName: 'Owner',
          email: 'owner@example.com',
        },
      },
    }),
  );
  fake.respond('/api/sites/two/hostname-plan', () =>
    jsonResponse({ data: { hostname: 'store.two.example.com', revision: 1 } }),
  );
  fake.respond('/api/sites', reply);
  const deps = buildTestDeps({ fetch: fake.fetch });
  await deps.auth.checkSession();
  const view = renderSites(deps);
  dispose = view.dispose;
  document.body.append(view.node);
  await tick();
  return { node: view.node, fake };
}

it('switches the owner path and redirect target together without posting on selection', async () => {
  const sites = ['one', 'two'].map((id, i) => ({
    siteId: id,
    apex: id + '.example.com',
    hosts: [],
    canPlanDns: true,
    editor:
      'https://private.' +
      id +
      '.example.com' +
      (i ? '/owner' : '') +
      '/publish',
    revisions: { visible: 1, comingSoon: true, draft: null, marketing: null },
  }));
  const { node, fake } = await mount(() =>
    jsonResponse({ data: { sites, canWrite: true } }),
  );
  const select = node.querySelector<HTMLSelectElement>('select[name=site]');
  if (!select) throw new Error('Expected a site selector');
  expect(select.labels?.[0]?.textContent).toBe('Site');
  expect(node.querySelector('a')?.href).toBe(
    'https://private.one.example.com/login?next=%2Fpublish',
  );
  select.value = 'two';
  select.dispatchEvent(new Event('change'));
  expect(node.querySelector('a')?.href).toBe(
    'https://private.two.example.com/owner/login?next=%2Fowner%2Fpublish',
  );
  expect(fake.calls.filter((c) => c.method !== 'GET')).toHaveLength(0);
  const input = node.querySelector<HTMLInputElement>('input[name=label]');
  const form = input?.form;
  if (!form || !input) throw new Error('Expected a hostname plan form');
  input.value = 'store';
  form.dispatchEvent(new Event('submit', { cancelable: true }));
  await tick();
  expect(fake.calls.at(-1)).toMatchObject({
    method: 'PUT',
    url: '/api/sites/two/hostname-plan',
    body: { label: 'store', revision: 0 },
  });
  expect(node.textContent).toContain('store.two.example.com');
  expect(node.textContent).toContain('No DNS records changed');
});

it('distinguishes no grants, a missing connection and a non-owner', async () => {
  const empty = await mount(() =>
    jsonResponse({ data: { sites: [], canWrite: true } }),
  );
  expect(empty.node.textContent).toContain('No sites are linked');
  dispose?.();
  const disconnected = await mount(() =>
    jsonResponse({ error: { message: 'Unavailable' } }, { status: 503 }),
  );
  expect(disconnected.node.textContent).toContain(
    'Site management is unavailable',
  );
  expect(disconnected.node.querySelector('a,form')).toBeNull();
  expect(disconnected.node.textContent).toContain('preview privately');
  dispose?.();
  const admin = await mount(() => jsonResponse({}), 'admin');
  expect(admin.fake.calls.some((c) => c.url === '/api/sites')).toBe(false);
  expect(admin.node.querySelector('a,form')).toBeNull();
});
