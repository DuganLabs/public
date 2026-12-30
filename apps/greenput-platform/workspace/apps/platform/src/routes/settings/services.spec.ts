import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ServiceDefinition, UserRole } from '@greenput/shared/models';
import type { ServiceListing, ServiceRevision } from '../../api/services.js';
import {
  buildTestDeps,
  createFakeFetch,
  jsonResponse,
  tick,
} from '../../test/helpers.js';
import { renderSettingsRoute } from './settings.js';

const service: ServiceDefinition = {
  slug: 'ev-charger-install',
  name: 'Charger fitting',
  description: 'Fit a charger at an existing connection.',
  hourlyRateCents: 1999,
  durationMinutes: 90,
  spreadPercent: 10,
  qualification: [
    {
      question: 'Is a site visit needed?',
      why: 'A visit requires review.',
      qualifiesWhen: 'no',
    },
  ],
};
const published = {
  id: '10000000-0000-4000-8000-000000000001',
  slug: service.slug,
  name: 'Basic installation',
  revision: 1,
};
const draft: ServiceRevision = {
  id: '10000000-0000-4000-8000-000000000002',
  slug: service.slug,
  revision: 2,
  definition: service,
  publishedAt: null,
  withdrawnAt: null,
  publishedRevisionId: published.id,
  publishedRevision: 1,
  publishedName: published.name,
};
const both: ServiceListing = { latest: [draft], eligible: [published] };
const preview = { data: { low: 27, high: 33 } };

const originalUrl = window.location.href;
let dispose: (() => void) | undefined;
afterEach(() => {
  dispose?.();
  dispose = undefined;
  document.body.replaceChildren();
  window.history.replaceState({}, '', originalUrl);
});

async function mount(
  role: UserRole | null,
  listing: ServiceListing = { latest: [], eligible: [] },
  capabilities: unknown = { serviceRevisions: true },
  workspaceId = 'w1',
) {
  const fake = createFakeFetch();
  const replies: Response[] = [];
  const catalog = { current: listing };
  fake.respond('/api/workspace', () =>
    jsonResponse({
      data: {
        id: workspaceId,
        name: 'Workshop',
        address: {},
        trade: 'Electrical',
        serviceTypes: ['Electrical', 'Panel inspection'],
      },
      ...(capabilities === null ? {} : { capabilities }),
    }),
  );
  fake.respond('/api/availability', () =>
    jsonResponse({ data: { bookable: true, timezone: 'America/Chicago' } }),
  );
  fake.respond('/api/services', () => {
    if (fake.calls[fake.calls.length - 1]?.method === 'GET')
      return jsonResponse({ data: catalog.current });
    return (
      replies.shift() ??
      jsonResponse(
        { error: { code: 'unexpected', message: 'Unexpected action' } },
        { status: 400 },
      )
    );
  });
  window.history.replaceState({}, '', '/settings?tab=services');
  const deps = buildTestDeps({ fetch: fake.fetch });
  deps.auth.setUser(
    role
      ? {
          id: 'u1',
          workspaceId: 'w1',
          email: 'member@example.com',
          firstName: 'Test',
          lastName: 'Member',
          role,
        }
      : null,
  );
  const view = renderSettingsRoute(deps);
  dispose = view.dispose;
  document.body.append(view.element);
  await tick();
  const requests = () => fake.calls.filter((c) => c.url === '/api/services');
  const posts = () =>
    requests()
      .filter((c) => c.method === 'POST')
      .map((c) => c.body);
  return { catalog, replies, requests, posts, deps, fake };
}

function button(id: string): HTMLButtonElement {
  const el = document.querySelector<HTMLButtonElement>(
    '[data-testid="' + id + '"]',
  );
  if (!(el instanceof HTMLButtonElement))
    throw new Error('Missing button ' + id);
  return el;
}
function field(id: string) {
  const el = document.querySelector<
    HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement
  >('#service-' + id);
  if (!el) throw new Error('Missing service field ' + id);
  return el;
}
function set(id: string, value: string) {
  const control = field(id);
  control.value = value;
  control.dispatchEvent(new Event('input', { bubbles: true }));
  control.dispatchEvent(new Event('change', { bubbles: true }));
}
function complete() {
  set('kind', service.slug);
  set('revision-name', service.name);
  set('description', service.description);
  set('rate', '19.99');
  set('minutes', '90');
  set('spread', '10');
  const q = service.qualification[0];
  if (!q) throw new Error('Missing example question');
  set('question-0', q.question);
  set('why-0', q.why);
  set('answer-0', q.qualifiesWhen);
}

describe('Services in Settings', () => {
  it.each(['tech', 'office', null] as const)(
    'keeps service data off a direct link for %s',
    async (role) => {
      const { requests } = await mount(role);
      expect(
        document.querySelector('[data-testid="service-revisions"]'),
      ).toBeNull();
      expect(document.querySelector('[data-testid="service-form"]')).toBeNull();
      expect(requests()).toEqual([]);
    },
  );

  it.each([
    null,
    {},
    { serviceRevisions: false },
    { serviceRevisions: 'true' },
  ])(
    'keeps the service profile without probing revisions on disabled workspace responses (%j)',
    async (capabilities) => {
      const { requests, fake } = await mount('owner', both, capabilities);
      expect(field('row-0').value).toBe('Panel inspection');
      expect(
        document.querySelector('[data-testid="service-revisions"]'),
      ).toBeNull();
      expect(fake.calls.filter((c) => c.url === '/api/workspace')).toHaveLength(
        1,
      );
      expect(requests()).toEqual([]);
    },
  );

  it('ignores a capability belonging to a different workspace', async () => {
    const { requests } = await mount(
      'admin',
      both,
      { serviceRevisions: true },
      'other',
    );
    expect(requests()).toEqual([]);
    expect(document.body.textContent).not.toContain(published.name);
  });

  it('discards the current revision on a session change even if the old button is retained', async () => {
    const { deps, posts } = await mount('admin', both);
    button('service-withdraw').click();
    const stale = button('service-confirm-withdraw');
    deps.auth.setUser(null);
    stale.click();
    await tick();
    expect(posts()).toEqual([]);
    expect(
      document.querySelector('[data-testid="service-revisions"]'),
    ).toBeNull();
  });

  it('closes pricing when a later workspace read withdraws the capability without blocking a profile save', async () => {
    const permission = { serviceRevisions: true };
    const { posts, fake } = await mount('admin', both, permission);
    button('service-withdraw').click();
    const stale = button('service-confirm-withdraw');
    permission.serviceRevisions = false;
    document
      .querySelector<HTMLButtonElement>(
        '[data-testid="service-form"] [type=submit]',
      )
      ?.click();
    await tick();
    expect(
      fake.calls.filter((c) => c.method === 'PATCH').map((c) => c.url),
    ).toEqual(['/api/workspace']);
    expect(document.body.textContent).toContain('Services saved.');
    expect(
      document.querySelector('[data-testid="service-revisions"]'),
    ).toBeNull();
    stale.click();
    expect(posts()).toEqual([]);
  });

  it('does not acknowledge a superseded workspace action or read a second catalog after logout', async () => {
    const { requests, replies, deps } = await mount('owner', both);
    button('service-withdraw').click();
    replies.push(
      jsonResponse({
        data: { id: published.id, revision: 1, status: 'withdrawn' },
      }),
    );
    button('service-confirm-withdraw').click();
    deps.auth.setUser(null);
    await tick();
    expect(requests().map((c) => c.method)).toEqual(['GET', 'POST']);
    expect(document.body.textContent).not.toContain('Withdrawn · Revision');
    expect(document.body.textContent).not.toContain(published.name);
  });

  it('switches between compact navigation and tabs without reloading or losing edits or keyboard focus', async () => {
    const narrow = window.matchMedia('(max-width: 720px)');
    const media = vi.spyOn(window, 'matchMedia').mockReturnValue(narrow);
    const resize = (matches: boolean) => {
      Object.defineProperty(narrow, 'matches', {
        value: matches,
        configurable: true,
      });
      narrow.dispatchEvent(new Event('change'));
    };
    try {
      resize(true);
      const { requests } = await mount('owner');
      const picker = document.querySelector<HTMLSelectElement>(
        'select[aria-label="Settings section"]',
      );
      if (!picker) throw Error('Missing settings picker');
      expect(picker.value).toBe('services');
      expect(document.querySelector('[role="tab"]')).toBeNull();
      expect(
        document.querySelector('[role="region"][aria-label="Services"]'),
      ).toBeTruthy();
      button('service-new').click();
      set('revision-name', 'A careful draft');
      picker.focus();
      resize(false);
      expect(document.activeElement).toBe(button('settings-tab-services'));
      expect(picker.isConnected).toBe(false);
      resize(true);
      expect(document.activeElement).toBe(picker);
      expect(field('revision-name').value).toBe('A careful draft');
      expect(requests()).toHaveLength(1);
      picker.value = 'availability';
      picker.dispatchEvent(new Event('change'));
      await tick();
      expect(
        document.querySelector('[role="region"][aria-label="Availability"]'),
      ).toBeTruthy();
      expect(
        document.querySelector('[data-testid="service-revisions"]'),
      ).toBeNull();
    } finally {
      media.mockRestore();
    }
  });

  it('opens Availability from Services and focuses the selected tab', async () => {
    await mount('owner', both);
    const availability = document.querySelector<HTMLAnchorElement>(
      'a[href="/settings?tab=availability"]',
    );
    if (!availability) throw Error('Missing availability shortcut');
    availability.click();
    await tick();
    const tab = button('settings-tab-availability');
    expect(tab.getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement).toBe(tab);
    expect(
      document.querySelector('[data-testid="service-revisions"]'),
    ).toBeNull();
  });

  it('moves review focus to a safe control without adding a tab stop to the heading', async () => {
    const { replies } = await mount('owner', both);
    const jump = document.querySelector<HTMLButtonElement>(
      '[aria-label="Go to estimate pricing"]',
    );
    if (!jump) throw Error('Missing pricing shortcut');
    jump.click();
    expect(document.activeElement).toBe(button('service-new'));
    button('service-withdraw').click();
    expect(document.activeElement).toBe(button('service-back'));
    button('service-back').click();
    replies.push(jsonResponse(preview));
    button('service-review').click();
    await tick();
    expect(document.activeElement).toBe(button('service-back'));
    expect(
      document.querySelector('#service-pricing')?.hasAttribute('tabindex'),
    ).toBe(false);
  });

  it('keeps profile edits independent of draft pricing', async () => {
    const { requests } = await mount('owner');
    set('name', 'New panel service');
    button('service-new').click();
    complete();
    expect(field('name').value).toBe('New panel service');
    expect(field('revision-name').value).toBe(service.name);
    const ids = Array.from(document.querySelectorAll('[id]'), (n) => n.id);
    expect(new Set(ids).size).toBe(ids.length);
    button('service-cancel').click();
    expect(field('name').value).toBe('New panel service');
    expect(requests().map((c) => c.method)).toEqual(['GET']);
  });

  it.each(['owner', 'admin'] as const)(
    'lets %s navigate adjacent tabs without discarding an unsaved offer',
    async (role) => {
      const { requests } = await mount(role);
      const tab = button('settings-tab-services');
      const panel = document.querySelector('[role="tabpanel"]');
      expect(tab.getAttribute('role')).toBe('tab');
      expect(tab.getAttribute('aria-controls')).toBe(panel?.id);
      expect(panel?.getAttribute('aria-labelledby')).toBe(tab.id);
      button('service-new').click();
      set('revision-name', 'Unsaved changes');
      tab.focus();
      tab.dispatchEvent(
        new KeyboardEvent('keydown', { bubbles: true, key: 'ArrowLeft' }),
      );
      expect(document.activeElement).toBe(button('settings-tab-workspace'));
      expect(tab.getAttribute('aria-selected')).toBe('true');
      document.activeElement?.dispatchEvent(
        new KeyboardEvent('keydown', { bubbles: true, key: 'ArrowRight' }),
      );
      expect(document.activeElement).toBe(tab);
      expect(tab.type).toBe('button');
      expect(
        tab.dispatchEvent(
          new KeyboardEvent('keydown', {
            key: 'Enter',
            bubbles: true,
            cancelable: true,
          }),
        ),
      ).toBe(true);
      tab.click();
      expect(field('revision-name').value).toBe('Unsaved changes');
      expect(requests().map((c) => c.method)).toEqual(['GET']);
    },
  );

  it.each(['preview', 'review'] as const)(
    'distinguishes priced work from the appointment on %s',
    async (action) => {
      const definition = { ...service, durationMinutes: 75 };
      const { replies, posts } = await mount(
        'owner',
        action === 'review'
          ? {
              ...both,
              latest: [
                {
                  ...draft,
                  definition,
                  publishedHourlyRateCents: 10000,
                  publishedDurationMinutes: 60,
                },
              ],
            }
          : undefined,
      );
      if (action === 'preview') {
        button('service-new').click();
        complete();
        set('minutes', '75');
      } else {
        expect(document.body.textContent).toContain(
          '$100.00/hour · 60 min of work',
        );
        expect(document.body.textContent).toContain(
          '$19.99/hour · 75 min of work',
        );
      }
      replies.push(
        jsonResponse({
          data: { low: 23.74, high: 26.24, appointmentMinutes: 90 },
        }),
      );
      button(
        action === 'preview' ? 'service-revision-preview' : 'service-review',
      ).click();
      await tick();
      expect(document.body.textContent).toContain('Priced work · 75 minutes');
      expect(document.body.textContent).toContain(
        'Appointment length · 90 minutes',
      );
      expect(document.body.textContent).toContain('$23.74 – $26.24');
      expect(posts()).toEqual([{ action: 'preview', definition }]);
    },
  );

  it.each([undefined, null, 0, 60, 75, 91.5, 105, 1470, '90'])(
    'does not infer an appointment from incomplete preview data (%s)',
    async (appointmentMinutes) => {
      const { replies, posts } = await mount('owner', both);
      replies.push(
        jsonResponse({ data: { ...preview.data, appointmentMinutes } }),
      );
      button('service-review').click();
      await tick();
      expect(document.body.textContent).toContain('Priced work · 90 minutes');
      expect(document.body.textContent).toContain(
        'Appointment length unavailable',
      );
      expect(document.body.textContent).not.toContain('Appointment length ·');
      expect(posts()).toEqual([{ action: 'preview', definition: service }]);
    },
  );

  it('stages exactly the reviewed cents and qualification once, without publishing', async () => {
    const { replies, catalog, posts } = await mount('owner');
    button('service-new').click();
    complete();
    const oldRate = field('rate');
    expect(posts()).toEqual([]);
    replies.push(jsonResponse(preview));
    button('service-revision-preview').click();
    await tick();
    expect(posts()).toEqual([{ action: 'preview', definition: service }]);
    oldRate.value = '500';
    oldRate.dispatchEvent(new Event('input', { bubbles: true }));
    const id = published.id;
    replies.push(
      jsonResponse(
        { data: { id, revision: 1, status: 'staged' } },
        { status: 201 },
      ),
    );
    catalog.current = {
      latest: [
        {
          ...draft,
          id,
          revision: 1,
          publishedRevisionId: null,
          publishedRevision: null,
          publishedName: null,
        },
      ],
      eligible: [],
    };
    const stage = button('service-stage');
    stage.click();
    stage.click();
    await tick();
    expect(posts()).toEqual([
      { action: 'preview', definition: service },
      { action: 'stage', definition: service, expectedRevision: 0 },
    ]);
    expect(button('service-review')).toBeTruthy();
    expect(
      document.querySelector('[data-testid="service-withdraw"]'),
    ).toBeNull();
  });

  it('can only withdraw the published revision while a different draft is under review', async () => {
    const { replies, catalog, posts } = await mount('admin', both);
    expect(document.body.textContent).toContain(published.name);
    expect(document.body.textContent).toContain(service.name);
    button('service-withdraw').click();
    expect(posts()).toEqual([]);
    expect(document.body.textContent).toContain(published.name);
    catalog.current = {
      latest: [
        {
          ...draft,
          publishedRevisionId: null,
          publishedRevision: null,
          publishedName: null,
        },
      ],
      eligible: [],
    };
    replies.push(
      jsonResponse({
        data: { id: published.id, revision: 1, status: 'withdrawn' },
      }),
    );
    button('service-confirm-withdraw').click();
    await tick();
    expect(posts()).toEqual([{ action: 'withdraw', revisionId: published.id }]);
    expect(button('service-review')).toBeTruthy();
    expect(
      document.querySelector('[data-testid="service-withdraw"]'),
    ).toBeNull();
  });

  it.each([409, 502])(
    'recovers from a %i decision by reading current state, never replaying the mutation',
    async (status) => {
      const { replies, requests, posts } = await mount('owner', both);
      button('service-withdraw').click();
      replies.push(
        jsonResponse(
          { error: { code: 'unavailable', message: 'Check current status.' } },
          { status },
        ),
      );
      const confirm = button('service-confirm-withdraw');
      confirm.click();
      await tick();
      expect(posts()).toEqual([
        { action: 'withdraw', revisionId: published.id },
      ]);
      expect(
        document.querySelector('[data-testid="service-confirm-withdraw"]'),
      ).toBeNull();
      const count = requests().length;
      button('service-reload').click();
      await tick();
      expect(
        requests()
          .slice(count)
          .map((c) => c.method),
      ).toEqual(['GET']);
      expect(posts()).toHaveLength(1);
    },
  );

  it('requires a fresh review to publish the draft ID and reads back its replacement of the previous release', async () => {
    const { replies, catalog, requests, posts } = await mount('owner', both);
    replies.push(jsonResponse(preview));
    button('service-review').click();
    await tick();
    expect(posts()).toEqual([{ action: 'preview', definition: service }]);
    expect(document.body.textContent).toContain('Continue on No');
    expect(document.querySelector('[data-testid="service-stage"]')).toBeNull();
    const old = button('service-publish');
    button('service-back').click();
    old.click();
    expect(posts()).toHaveLength(1);
    replies.push(jsonResponse(preview));
    button('service-review').click();
    await tick();
    const release = {
      id: draft.id,
      slug: draft.slug,
      revision: 2,
      name: service.name,
    };
    catalog.current = {
      latest: [
        {
          ...draft,
          publishedAt: '2026-01-01T00:00:00Z',
          publishedRevisionId: draft.id,
          publishedRevision: 2,
          publishedName: service.name,
        },
      ],
      eligible: [release],
    };
    replies.push(
      jsonResponse({
        data: { id: draft.id, revision: 2, status: 'published' },
      }),
    );
    const publish = button('service-publish');
    publish.click();
    publish.click();
    await tick();
    expect(posts()).toEqual([
      { action: 'preview', definition: service },
      { action: 'preview', definition: service },
      { action: 'publish', revisionId: draft.id },
    ]);
    expect(requests().map((c) => c.method)).toEqual([
      'GET',
      'POST',
      'POST',
      'POST',
      'GET',
    ]);
    expect(document.querySelector('[data-testid="service-review"]')).toBeNull();
    expect(button('service-withdraw')).toBeTruthy();
    expect(document.body.textContent).not.toContain(published.name);
  });

  it.each([
    ['wrong decision ID', draft.id, 1, 'withdrawn', 1],
    ['wrong revision', published.id, 9, 'withdrawn', 1],
    ['unknown decision', published.id, 1, 'pending', 1],
    ['contradictory read-back', published.id, 1, 'withdrawn', 2],
  ] as const)(
    'requires a fresh read instead of claiming success for %s',
    async (_, id, revision, status, reads) => {
      const { replies, posts, requests } = await mount('admin', both);
      button('service-withdraw').click();
      replies.push(jsonResponse({ data: { id, revision, status } }));
      button('service-confirm-withdraw').click();
      await tick();
      expect(document.body.textContent).not.toContain('Withdrawn · Revision');
      expect(button('service-reload')).toBeTruthy();
      expect(requests().filter((c) => c.method === 'GET')).toHaveLength(reads);
      expect(posts()).toEqual([
        { action: 'withdraw', revisionId: published.id },
      ]);
    },
  );

  it('names each action for its own service, live or draft revision and question number', async () => {
    const second = {
      ...draft,
      slug: 'plumbing',
      definition: { ...service, slug: 'plumbing' },
    };
    await mount('admin', { ...both, latest: [draft, second] });
    const names = (id: string) =>
      Array.from(
        document.querySelectorAll('[data-testid="service-' + id + '"]'),
        (el) => el.getAttribute('aria-label'),
      );
    expect(names('edit')).toEqual([
      'Edit draft for Charger fitting (EV charger install, revision 2)',
      'Edit draft for Charger fitting (Plumbing, revision 2)',
    ]);
    expect(names('withdraw')).toEqual([
      'Withdraw Basic installation (EV charger install, revision 1)',
      'Withdraw Basic installation (Plumbing, revision 1)',
    ]);
    expect(names('review')[1]).toBe(
      'Review draft for Charger fitting (Plumbing, revision 2)',
    );
    button('service-edit').click();
    button('service-add-question').click();
    button('service-add-question').click();
    expect(names('remove-question')).toEqual([
      'Remove question 1',
      'Remove question 2',
      'Remove question 3',
    ]);
    button('service-remove-question').click();
    expect(names('remove-question')).toEqual([
      'Remove question 1',
      'Remove question 2',
    ]);
  });

  it('keeps input focus and answers with the retained question when the first is removed', async () => {
    const { posts, replies, catalog } = await mount('admin', both);
    button('service-edit').click();
    expect(field('kind').disabled).toBe(true);
    expect(field('rate').value).toBe('19.99');
    button('service-add-question').click();
    expect(document.activeElement).toBe(field('question-1'));
    const question: ServiceDefinition['qualification'][number] = {
      question: 'Is the site accessible?',
      why: 'The installer needs access.',
      qualifiesWhen: 'yes',
    };
    set('question-1', question.question);
    set('why-1', question.why);
    set('answer-1', question.qualifiesWhen);
    button('service-remove-question').click();
    expect(document.activeElement).toBe(field('question-0'));
    expect(field('question-0').value).toBe(question.question);
    expect(document.getElementById('service-question-1')).toBeNull();
    expect(
      document.querySelector('[data-testid="service-remove-question"]'),
    ).toBeNull();
    expect(posts()).toEqual([]);
    const definition = { ...service, qualification: [question] };
    replies.push(jsonResponse(preview));
    button('service-revision-preview').click();
    await tick();
    const stale = button('service-stage');
    button('service-back').click();
    stale.click();
    expect(posts()).toEqual([{ action: 'preview', definition }]);
    expect(field('answer-0').value).toBe('yes');
    set('rate', '0.29');
    replies.push(jsonResponse({ data: { low: 0.41, high: 0.46 } }));
    button('service-revision-preview').click();
    await tick();
    replies.push(
      jsonResponse(
        { error: { code: 'REVISION_CONFLICT', message: 'Revision changed.' } },
        { status: 409 },
      ),
    );
    button('service-stage').click();
    await tick();
    const corrected = { ...definition, hourlyRateCents: 29 };
    expect(posts()).toEqual([
      { action: 'preview', definition },
      { action: 'preview', definition: corrected },
      { action: 'stage', definition: corrected, expectedRevision: 2 },
    ]);
    const current = {
      ...draft,
      revision: 3,
      id: 'latest',
      publishedAt: '2026-08-04T03:00:00Z',
      publishedRevisionId: 'latest',
      publishedRevision: 3,
      publishedName: 'Other operator pricing',
      definition: {
        ...service,
        name: 'Other operator pricing',
        hourlyRateCents: 3500,
      },
    };
    catalog.current = { latest: [current], eligible: [] };
    button('service-reload').click();
    await tick();
    expect(posts()).toHaveLength(3);
    expect(document.body.textContent).toContain('Other operator pricing');
    expect(document.body.textContent).toContain(question.question);
    expect(document.querySelector('[data-testid="service-stage"]')).toBeNull();
    button('service-recover').click();
    expect(field('rate').value).toBe('0.29');
    expect(field('answer-0').value).toBe('yes');
    expect(field('question-0').value).toBe(question.question);
    expect(posts()).toHaveLength(3);
    replies.push(jsonResponse({ data: { low: 0.41, high: 0.46 } }));
    button('service-revision-preview').click();
    await tick();
    expect(posts().at(-1)).toEqual({
      action: 'preview',
      definition: corrected,
    });
    replies.push(
      jsonResponse({ data: { id: 'next', revision: 4, status: 'staged' } }),
    );
    catalog.current = {
      latest: [
        {
          ...current,
          revision: 4,
          id: 'next',
          publishedAt: null,
          definition: corrected,
        },
      ],
      eligible: [],
    };
    button('service-stage').click();
    await tick();
    expect(posts().slice(3)).toEqual([
      { action: 'preview', definition: corrected },
      { action: 'stage', definition: corrected, expectedRevision: 3 },
    ]);
    expect(document.body.textContent).toContain('Other operator pricing');
    expect(document.body.textContent).toContain('Draft saved');
  });

  it.each([true, false])(
    'checks a lost stage against the latest definition without replay, match %s',
    async (matches) => {
      const { replies, posts, catalog, deps } = await mount('owner');
      button('service-new').click();
      complete();
      replies.push(jsonResponse(preview));
      button('service-revision-preview').click();
      await tick();
      replies.push(
        jsonResponse(
          { error: { code: 'UNKNOWN', message: 'Unknown' } },
          { status: 502 },
        ),
      );
      button('service-stage').click();
      await tick();
      const saved = {
        ...draft,
        revision: 1,
        publishedRevisionId: null,
        publishedRevision: null,
        publishedName: null,
        definition: {
          ...service,
          qualification: service.qualification.map((q) => ({
            why: q.why,
            question: q.question,
            qualifiesWhen: q.qualifiesWhen,
          })),
        },
      };
      if (!matches)
        saved.definition.qualification = service.qualification.map((q) => ({
          ...q,
          qualifiesWhen: 'yes',
        }));
      catalog.current = { latest: [saved], eligible: [] };
      button('service-reload').click();
      await tick();
      expect(posts()).toHaveLength(2);
      if (matches) {
        expect(button('service-review')).toBeTruthy();
        expect(
          document.querySelector('[data-testid="service-recover"]'),
        ).toBeNull();
      } else {
        const recover = button('service-recover');
        deps.auth.setUser(null);
        await tick();
        recover.click();
        expect(document.body.textContent).not.toContain(service.name);
        expect(document.querySelector('#service-revision-name')).toBeNull();
        expect(posts()).toHaveLength(2);
      }
    },
  );

  it('rejects invalid rates locally and withholds publication after an inconsistent estimate', async () => {
    const { replies, posts } = await mount('owner');
    button('service-new').click();
    complete();
    for (const rate of ['0', '19.999', '1000000.01', '-2']) {
      set('rate', rate);
      button('service-revision-preview').click();
      expect(field('rate').checkValidity()).toBe(false);
      expect(posts()).toEqual([]);
    }
    set('rate', '19.99');
    replies.push(jsonResponse({ data: { low: 15, high: 10 } }));
    button('service-revision-preview').click();
    await tick();
    expect(posts()).toEqual([{ action: 'preview', definition: service }]);
    expect(field('revision-name').value).toBe(service.name);
    expect(document.querySelector('[data-testid="service-stage"]')).toBeNull();
    expect(
      document.querySelector('[data-testid="service-publish"]'),
    ).toBeNull();
    expect(
      document.querySelector<HTMLElement>(
        '[data-testid="service-revisions"] [role="alert"]',
      )?.hidden,
    ).toBe(false);
  });
});
