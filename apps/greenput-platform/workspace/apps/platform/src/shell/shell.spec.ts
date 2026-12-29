import { afterEach, describe, expect, it } from 'vitest';
import { renderShell } from './shell.js';
import { createDeps } from '../deps.js';
import {
  buildTestDeps,
  createFakeFetch,
  jsonResponse,
  tick,
} from '../test/helpers.js';

describe('renderShell', () => {
  let dispose: (() => void) | null = null;

  afterEach(() => {
    dispose?.();
    dispose = null;
    history.replaceState(null, '', '/');
  });

  it('shows the bare layout for /login', async () => {
    history.replaceState(null, '', '/login');
    const fake = createFakeFetch();
    const deps = buildTestDeps({ fetch: fake.fetch });
    const shell = renderShell(deps);
    dispose = shell.dispose;
    document.body.append(shell.element);
    await tick();

    expect(shell.element.querySelector('[data-bn-shell-header]')).toBeNull();
    expect(shell.element.querySelector('[data-bn-bare]')).not.toBeNull();
  });

  it('moves one theme control from sign-in to Settings for a technician, even when workspace access fails', async () => {
    history.replaceState(null, '', '/login');
    const fake = createFakeFetch();
    fake.respond('/api/workspace', () => new Response(null, { status: 403 }));
    fake.respond('/api/audit', () =>
      jsonResponse({ data: [], meta: { total: 0, page: 1, perPage: 25 } }),
    );
    const deps = buildTestDeps({ fetch: fake.fetch });
    const footer = document.createElement('footer');
    const theme = document.createElement('fieldset');
    theme.dataset.bn = 'appearance';
    footer.append(theme);
    const shell = renderShell(deps, footer);
    dispose = shell.dispose;
    document.body.append(shell.element);
    expect(shell.element.contains(footer)).toBe(true);
    expect(footer.contains(theme)).toBe(true);

    deps.auth.setUser({
      id: 'tech',
      email: 'tech@example.com',
      firstName: 'Test',
      lastName: 'Member',
      role: 'tech',
      workspaceId: 'w1',
    });
    await deps.router.navigate('/activity');
    expect(shell.element.contains(footer)).toBe(false);
    expect(shell.element.contains(theme)).toBe(false);
    const link = shell.element.querySelector<HTMLAnchorElement>(
      '[data-testid="shell-mobile-nav-settings"]',
    );
    expect(link?.getAttribute('href')).toBe('/settings');
    link?.click();
    await tick();
    expect(theme.closest('[data-bn-route="settings"]')).not.toBeNull();
    expect(shell.element.contains(footer)).toBe(false);

    await deps.router.navigate('/activity');
    expect(shell.element.contains(theme)).toBe(false);
    await deps.router.navigate('/login');
    expect(shell.element.contains(footer)).toBe(true);
    expect(footer.contains(theme)).toBe(true);
  });

  it('resolves a customer signup bookmark before rendering a missing page', async () => {
    history.replaceState(null, '', '/portal/signup');
    const deps = createDeps({ fetch: createFakeFetch().fetch, baseUrl: '' });
    const shell = renderShell(deps);
    dispose = shell.dispose;
    document.body.append(shell.element);
    expect(shell.element.textContent).not.toContain('Page not found');
    await tick();
    expect(deps.router.currentRoute().name).toBe('portal-login');
    expect(shell.element.textContent).toContain('Customer portal');
    expect(
      shell.element.querySelector('[data-testid="portal-passkey-button"]'),
    ).toBeTruthy();
  });

  it('never renders the creation wizard while checking an old onboarding bookmark', async () => {
    history.replaceState(null, '', '/onboarding');
    const fake = createFakeFetch();
    fake.respond('/api/auth/me', () => new Response(null, { status: 401 }));
    const deps = buildTestDeps({ fetch: fake.fetch });
    const shell = renderShell(deps);
    dispose = shell.dispose;
    expect(shell.element.querySelector('[data-bn-onboarding]')).toBeNull();
    await deps.auth.checkSession();
    await tick();
    expect(
      shell.element.querySelector('[data-testid="login-passkey-button"]'),
    ).toBeTruthy();
    expect(fake.calls.some((c) => c.url.endsWith('/api/auth/register'))).toBe(
      false,
    );
  });

  it('allows a signed-in provider to finish pending credential setup', async () => {
    history.replaceState(null, '', '/onboarding');
    const fake = createFakeFetch();
    const deps = buildTestDeps({ fetch: fake.fetch });
    fake.respond('/api/auth/me', () =>
      jsonResponse({
        data: {
          user: {
            id: 'member',
            workspaceId: 'ws',
            role: 'owner',
            email: 'member@example.com',
            firstName: 'Test',
            lastName: 'Member',
          },
        },
      }),
    );
    localStorage.setItem('gp_onboarding_needs_credential', '1');
    try {
      const shell = renderShell(deps);
      dispose = shell.dispose;
      await deps.auth.checkSession();
      await tick();
      expect(shell.element.querySelector('[data-bn-onboarding]')).toBeTruthy();
      expect(shell.element.textContent).not.toContain('Create workspace');
      expect(fake.calls.some((c) => c.url.endsWith('/api/auth/register'))).toBe(
        false,
      );
    } finally {
      localStorage.removeItem('gp_onboarding_needs_credential');
    }
  });

  it('shows the full chrome for /dashboard with the user avatar populated', async () => {
    history.replaceState(null, '', '/dashboard');
    const fake = createFakeFetch();
    fake.respond('/api/dashboard/stats', () =>
      jsonResponse({
        data: {
          leads: { thisMonth: 0, growth: null },
          jobs: { active: 0, dueThisWeek: 0 },
          revenue: { thisMonth: 0, growth: null },
          conversion: { rate: 0 },
          activity: [],
        },
      }),
    );
    const deps = buildTestDeps({ fetch: fake.fetch });
    deps.auth.setUser({
      id: 'u1',
      email: 'jane@example.com',
      firstName: 'Jane',
      lastName: 'Doe',
      role: 'owner',
      workspaceId: 'w1',
    });
    const shell = renderShell(deps);
    dispose = shell.dispose;
    document.body.append(shell.element);
    await tick();
    await tick();

    expect(
      shell.element.querySelector('[data-bn-shell-header]'),
    ).not.toBeNull();
    expect(shell.element.querySelector('[data-bn-avatar]')?.textContent).toBe(
      'JD',
    );
    expect(
      shell.element.querySelector('[data-bn-user-name]')?.textContent,
    ).toBe('Jane Doe');
  });

  it('marks the active nav item based on the URL', async () => {
    history.replaceState(null, '', '/activity');
    const fake = createFakeFetch();
    fake.respond('/api/audit', () =>
      jsonResponse({ data: [], meta: { total: 0, page: 1, perPage: 25 } }),
    );
    const deps = buildTestDeps({ fetch: fake.fetch });
    deps.auth.setUser({
      id: 'u1',
      email: 'jane@example.com',
      firstName: 'Jane',
      lastName: 'Doe',
      role: 'owner',
      workspaceId: 'w1',
    });
    const shell = renderShell(deps);
    dispose = shell.dispose;
    document.body.append(shell.element);
    await tick();
    await tick();

    // The same route now renders as an anchor in both the desktop nav and
    // the mobile drawer (only one is visible per breakpoint via CSS, but
    // both exist in the DOM) — every one of them should be marked active.
    const activeLinks = shell.element.querySelectorAll('a[data-bn-active]');
    expect(activeLinks.length).toBeGreaterThan(0);
    for (const link of activeLinks) {
      expect(link.getAttribute('href')).toBe('/activity');
    }
  });

  it('reaches Messages from the nav and renders the list at /chat (GP-055)', async () => {
    history.replaceState(null, '', '/chat');
    const fake = createFakeFetch();
    fake.respond('/api/chat/unread', () => jsonResponse({ data: [] }));
    fake.respond('/api/chat/rooms', () =>
      jsonResponse({ data: [], meta: { total: 0, page: 1, perPage: 50 } }),
    );
    const deps = buildTestDeps({ fetch: fake.fetch });
    deps.auth.setUser({
      id: 'u1',
      email: 'jane@example.com',
      firstName: 'Jane',
      lastName: 'Doe',
      role: 'owner',
      workspaceId: 'w1',
    });
    const shell = renderShell(deps);
    dispose = shell.dispose;
    document.body.append(shell.element);
    await tick();
    await tick();

    const link = shell.element.querySelector('[data-testid="shell-nav-chat"]');
    expect(link?.getAttribute('href')).toBe('/chat');
    expect(link?.textContent).toContain('Messages');
    expect(link?.hasAttribute('data-bn-active')).toBe(true);
    expect(
      shell.element.querySelector('[data-bn-route="chat-list"]'),
    ).not.toBeNull();
    expect(
      shell.element.querySelector('[data-testid="not-found-route"]'),
    ).toBeNull();
    expect(document.title).toBe('Messages · GreenPut');
  });

  it('renders a not-found view with a link home for an unknown route', async () => {
    history.replaceState(null, '', '/does-not-exist');
    const fake = createFakeFetch();
    const deps = buildTestDeps({ fetch: fake.fetch });
    deps.auth.setUser({
      id: 'u1',
      email: 'jane@example.com',
      firstName: 'Jane',
      lastName: 'Doe',
      role: 'owner',
      workspaceId: 'w1',
    });
    const shell = renderShell(deps);
    dispose = shell.dispose;
    document.body.append(shell.element);
    await tick();

    const notFoundView = shell.element.querySelector(
      '[data-testid="not-found-route"]',
    );
    expect(notFoundView).not.toBeNull();
    expect(
      notFoundView?.querySelector('a[href="/dashboard"]')?.textContent,
    ).toMatch(/dashboard/i);
    expect(document.title).toBe('Page not found · GreenPut');
  });
});
