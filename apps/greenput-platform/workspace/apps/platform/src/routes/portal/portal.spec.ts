import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderPortalLoginRoute } from './portal-login.js';
import { portalChatSocketUrl } from './portal-home.js';
import { buildTestDeps, createFakeFetch, tick } from '../../test/helpers.js';

describe('consumer portal routes', () => {
  let dispose: (() => void) | null = null;

  afterEach(() => {
    dispose?.();
    dispose = null;
    document.body.innerHTML = '';
    vi.restoreAllMocks();
  });

  it('renders standalone signup (optional Connect later provider) and Passkey + OAuth sign-in on /portal/login', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          data: [
            {
              id: 'ws-1',
              name: 'GreenPut Electric',
              slug: 'greenput-electric',
              trade: 'Electrical',
              city: 'Austin',
              state: 'TX',
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    const fake = createFakeFetch();
    const deps = buildTestDeps({ fetch: fake.fetch });
    const view = renderPortalLoginRoute(deps);
    dispose = view.dispose;
    document.body.append(view.element);
    await tick();
    await tick();

    expect(view.element.querySelector('h1')?.textContent).toBe(
      'Greenput Customer Portal',
    );
    const select = view.element.querySelector(
      '[data-testid="portal-provider-select"]',
    ) as HTMLSelectElement;
    expect(select.options.length).toBe(2);
    expect(select.options[0]?.value).toBe('');
    expect(select.options[0]?.textContent).toContain('Connect later');
    expect(select.options[1]?.textContent).toContain('GreenPut Electric');

    // Switch to Sign in tab and verify Passkey + Google/Apple OAuth + magic link
    (
      view.element.querySelector(
        '[data-testid="portal-tab-signin"]',
      ) as HTMLButtonElement
    ).click();
    await tick();
    expect(
      view.element
        .querySelector('[data-testid="portal-signin-panel"]')
        ?.hasAttribute('hidden'),
    ).toBe(false);
    expect(
      view.element
        .querySelector('[data-testid="portal-signup-form"]')
        ?.hasAttribute('hidden'),
    ).toBe(true);
    expect(
      view.element.querySelector('[data-testid="portal-passkey-button"]')
        ?.textContent,
    ).toBe('Sign in with passkey');
    expect(
      view.element
        .querySelector('[data-testid="portal-google-button"]')
        ?.getAttribute('href'),
    ).toContain('/api/auth/oauth/google/start?accountType=consumer');
    expect(
      view.element
        .querySelector('[data-testid="portal-apple-button"]')
        ?.getAttribute('href'),
    ).toContain('/api/auth/oauth/apple/start?accountType=consumer');
  });

  it('builds portal WebSocket URLs matching the API origin or localhost host', () => {
    expect(
      portalChatSocketUrl('room-1', { apiBase: 'https://api.greenput.com' }),
    ).toBe('wss://api.greenput.com/api/portal/rooms/room-1/ws');
    expect(
      portalChatSocketUrl('room-1', {
        apiBase: '',
        location: { protocol: 'http:', host: 'localhost:4200' },
      }),
    ).toBe('ws://localhost:4200/api/portal/rooms/room-1/ws');
  });
});
