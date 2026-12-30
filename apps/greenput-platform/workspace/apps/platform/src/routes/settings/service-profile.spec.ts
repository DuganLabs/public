import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  buildTestDeps,
  createFakeFetch,
  jsonResponse,
  tick,
} from '../../test/helpers.js';
import { renderServiceProfile } from './service-profile.js';
import type { Workspace } from '@greenput/shared/models';

const service: Workspace = {
  id: 'workspace',
  name: 'North Studio',
  phone: '',
  email: 'owner@example.test',
  address: { street: '', city: '', state: '', zip: '' },
  trade: 'Design',
  serviceTypes: ['Design', 'Logo design', 'Identity'],
  serviceArea: 'Central',
  serviceRadiusMiles: 15,
  createdAt: '2026-01-01T00:00:00Z',
};
let dispose: () => void;
afterEach(() => {
  dispose?.();
  document.body.replaceChildren();
});
async function mount(role = 'owner', id = 'workspace') {
  const fake = createFakeFetch();
  fake.respond('/api/auth/me', () =>
    jsonResponse({
      data: {
        user: {
          id: 'owner',
          role,
          workspaceId: 'workspace',
          firstName: 'Test',
          lastName: 'Owner',
          email: 'owner@example.test',
        },
      },
    }),
  );
  fake.respond('/api/availability', () =>
    jsonResponse({ data: { bookable: true, timezone: 'America/Denver' } }),
  );
  const deps = buildTestDeps({ fetch: fake.fetch });
  await deps.auth.checkSession();
  let data = { ...service, id };
  const get = vi
    .spyOn(deps.workspace, 'get')
    .mockImplementation(async () => ({ data }));
  const update = vi
    .spyOn(deps.workspace, 'update')
    .mockImplementation(async (patch) => {
      data = {
        ...data,
        ...patch,
        serviceArea: patch.serviceArea ?? undefined,
        serviceRadiusMiles: patch.serviceRadiusMiles ?? undefined,
      };
      return { data };
    });
  const view = renderServiceProfile(deps);
  dispose = view.dispose;
  document.body.append(view.node);
  await tick();
  await tick();
  const field = (id: string) => {
    const input = document.querySelector<HTMLInputElement>('#' + id);
    if (!input) throw Error(id);
    return input;
  };
  const input = (id: string, value: string) => {
    const el = field(id);
    el.value = value;
    el.dispatchEvent(new Event('input'));
  };
  const button = (name: string) => {
    const b = Array.from(document.querySelectorAll('button')).find(
      (b) => (b.getAttribute('aria-label') ?? b.textContent) === name,
    );
    if (!b) throw Error(name);
    return b;
  };
  const save = () => button('Save services').click();
  return {
    root: view.node,
    get,
    update,
    input,
    field,
    button,
    save,
    change: (s: string) => {
      data = { ...data, serviceArea: s };
    },
  };
}
describe('provider setup', () => {
  it('saves ordered names and coverage for the signed-in workspace with explicit trade', async () => {
    const { root, update, input, button, save } = await mount('admin');
    input('service-name', 'Editorial');
    button('Add service').click();
    button('Move service 3 up').click();
    input('service-row-0', 'Logo');
    input('service-area', 'River district');
    input('service-radius', '21');
    expect(root.querySelector('aside')?.textContent).toContain('Editorial');
    expect(root.textContent).toContain('America/Denver');
    expect(
      root.querySelector('a[href="/settings?tab=availability"]')?.textContent,
    ).toBe('Review availability');
    expect(root.querySelector('a[href="/estimates?new=1"]')).toBeTruthy();
    save();
    save();
    await tick();
    await tick();
    expect(update).toHaveBeenCalledTimes(1);
    expect(update).toHaveBeenCalledWith({
      trade: 'Design',
      serviceTypes: ['Design', 'Logo', 'Editorial', 'Identity'],
      serviceArea: 'River district',
      serviceRadiusMiles: 21,
    });
    expect(root.textContent).toContain('Services saved.');
  });
  it('keeps removals local, rejects duplicates and can discard the draft', async () => {
    const { input, field, button, save, update, root } = await mount();
    button('Remove service 1').click();
    input('service-name', '  IDENTITY  ');
    save();
    expect(root.textContent).toContain('distinct');
    button('Discard edits').click();
    expect(field('service-row-0').value).toBe('Logo design');
    expect(update).not.toHaveBeenCalled();

    const estimate = root.querySelector<HTMLAnchorElement>(
      'a[href="/estimates?new=1"]',
    );
    if (!estimate) throw Error('Missing estimate shortcut');
    button('Remove service 1').click();
    button('Remove service 1').click();
    input('service-trade', 'Illustration');
    expect(estimate.hidden).toBe(false);
    save();
    await tick();
    await tick();
    expect(estimate.hidden).toBe(true);
    expect(update).toHaveBeenCalledWith(
      expect.objectContaining({
        trade: 'Illustration',
        serviceTypes: ['Illustration'],
      }),
    );

    input('service-name', 'Editorial');
    button('Add service').click();
    expect(estimate.hidden).toBe(true);
    save();
    await tick();
    await tick();
    expect(estimate.hidden).toBe(false);
  });
  it('retains edits on a stale read and makes no write', async () => {
    const { change, field, input, save, update, root } = await mount();
    input('service-row-1', 'Strategy');
    change('West');
    save();
    await tick();
    await tick();
    expect(root.textContent).toContain('workspace changed');
    expect(field('service-row-1').value).toBe('Strategy');
    expect(update).not.toHaveBeenCalled();
  });
  it('never claims success for a response from a different workspace', async () => {
    const { save, update, root } = await mount();
    update.mockResolvedValueOnce({ data: { ...service, id: 'another' } });
    save();
    await tick();
    await tick();
    expect(root.textContent).toContain('Could not confirm');
    expect(root.textContent).not.toContain('Services saved.');
  });
  it.each(['office', 'tech'])('does not offer editing to %s', async (role) => {
    const { root, get } = await mount(role);
    expect(root.querySelector('form')).toBeNull();
    expect(get).not.toHaveBeenCalled();
  });
  it('rejects an initial read from a different workspace', async () => {
    const { root } = await mount('owner', 'elsewhere');
    expect(root.textContent).not.toContain('North Studio');
    expect(root.querySelector('form')).toBeNull();
  });
});
