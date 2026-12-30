import { afterEach, describe, expect, it, vi } from 'vitest';
import { CommsSyncEngine, type OutboxItem } from '@greenput/shared/comms';
import { renderPortalLoginRoute } from './portal-login.js';
import { portalChatSocketUrl, renderPortalHomeRoute } from './portal-home.js';
import { buildTestDeps, createFakeFetch, tick } from '../../test/helpers.js';
import customerPreview from '../shared/customer-preview.webp';

const browser = vi.hoisted(() => ({
  supported: vi.fn(() => true),
  authenticate: vi.fn(async () => ({ id: 'fixture' })),
  register: vi.fn(async () => ({ id: 'new-customer' })),
  cancel: vi.fn(),
}));
vi.mock('@simplewebauthn/browser', () => ({
  browserSupportsWebAuthn: browser.supported,
  startAuthentication: browser.authenticate,
  WebAuthnAbortService: { cancelCeremony: browser.cancel },
  startRegistration: browser.register,
}));

const reply = (data: unknown, status = 200) =>
  new Response(JSON.stringify({ data }), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

describe('consumer portal routes', () => {
  let dispose: (() => void) | null = null;

  afterEach(() => {
    dispose?.();
    dispose = null;
    document.body.innerHTML = '';
    window.history.replaceState(null, '', '/');
    vi.restoreAllMocks();
    vi.clearAllMocks();
  });

  function mount() {
    const deps = buildTestDeps({ fetch: createFakeFetch().fetch });
    const navigate = vi.fn(async () => true);
    const view = renderPortalLoginRoute({
      ...deps,
      router: { ...deps.router, navigate },
    });
    dispose = view.dispose;
    document.body.append(view.element);
    const button = view.element.querySelector<HTMLButtonElement>(
      '[data-testid="portal-passkey-button"]',
    );
    if (!button) throw new Error('Missing customer passkey button');
    return { root: view.element, navigate, button };
  }

  it('defaults to returning customer sign-in without redeeming old links or creating accounts', async () => {
    window.history.replaceState(null, '', '/portal/login?token=outdated');
    const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValue(reply(null));
    const { root, button } = mount();
    await tick();
    expect(root.querySelector('h1')?.textContent).toBe('Customer portal');
    expect(root.querySelector('img')?.getAttribute('src')).toBe(
      customerPreview,
    );
    expect(
      root.querySelector<HTMLElement>('#portal-signin-panel')?.hidden,
    ).toBe(false);
    expect(
      root.querySelector(
        '#portal-signup-panel, [role="tab"], input, a[href*="oauth"]',
      ),
    ).toBeNull();
    expect(root.textContent).toContain('Access is by invitation only');
    expect(button.textContent).toBe('Sign in with passkey');
    expect(
      root.querySelector('[data-testid="portal-login-notice"]')?.textContent,
    ).toContain('Email sign-in links');
    expect(root.textContent).not.toContain('outdated');
    expect(window.location.search).toBe('');
    expect(root.querySelector('a[href="/portal"]')).toBeNull();
    expect(root.querySelector('a[href="/login"]')?.textContent).toContain(
      'provider',
    );
    expect(
      root.querySelector('a[href="https://private.greenput.com/"]')
        ?.textContent,
    ).toContain('owner');
    expect(fetch).not.toHaveBeenCalled();
    expect(browser.authenticate).not.toHaveBeenCalled();
  });

  async function mountComposer() {
    vi.spyOn(CommsSyncEngine.prototype, 'start').mockResolvedValue();
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const path = new URL(String(input), window.location.origin).pathname;
      if (path.endsWith('/me'))
        return reply({
          consumer: { id: 'test', firstName: 'Test', lastName: 'Customer' },
        });
      return reply(
        path.endsWith('/rooms')
          ? [
              { id: 'one', name: 'First' },
              { id: 'two', name: 'Second' },
            ]
          : [],
      );
    });
    const view = renderPortalHomeRoute(
      buildTestDeps({ fetch: createFakeFetch().fetch }),
    );
    dispose = view.dispose;
    const root = view.element;
    document.body.append(root);
    await tick();
    const input = root.querySelector<HTMLInputElement>(
      '[data-testid="portal-chat-input"]',
    );
    const send = root.querySelector<HTMLButtonElement>(
      '[data-testid="portal-chat-send"]',
    );
    if (!input || !send) throw new Error('Missing portal composer');
    input.value = 'first draft';
    input.dispatchEvent(new Event('input'));
    send.click();
    return { root, input, send };
  }

  it('keeps optimistic sends local to the portal conversation until the queue settles', async () => {
    let finish!: (item: OutboxItem) => void;
    const enqueue = vi
      .spyOn(CommsSyncEngine.prototype, 'enqueueMessage')
      .mockImplementation(
        () =>
          new Promise<OutboxItem>((resolve) => {
            finish = resolve;
          }),
      );
    const { root, input, send } = await mountComposer();
    expect(send.disabled).toBe(true);
    expect(send.textContent).toBe('Queuing…');
    expect(send.getAttribute('aria-busy')).toBe('true');
    expect(input.value).toBe('');
    expect(
      root.querySelector('[data-testid="portal-chat-msg"]')?.textContent,
    ).toContain('first draft');
    input.value = 'next draft';
    input.dispatchEvent(new Event('input'));
    send.form?.dispatchEvent(new Event('submit', { cancelable: true }));
    expect(enqueue).toHaveBeenCalledTimes(1);
    finish({
      roomId: 'one',
      clientId: 'queued',
      eventType: 'message',
      payload: 'first draft',
      attempts: 0,
      createdAt: new Date().toISOString(),
    });
    await tick();
    expect(input.value).toBe('next draft');
    expect(send.disabled).toBe(false);
    expect(send.textContent).toBe('Send');
    expect(send.hasAttribute('aria-busy')).toBe(false);
    expect(
      root.querySelector('[data-testid="portal-chat-msg"]')?.textContent,
    ).not.toMatch(/delivered|sent/i);
  });

  it('restores a failed draft only in the original provider room', async () => {
    let reject!: (error: Error) => void;
    vi.spyOn(CommsSyncEngine.prototype, 'enqueueMessage').mockImplementation(
      () =>
        new Promise<OutboxItem>((_, fail) => {
          reject = fail;
        }),
    );
    const { root, input, send } = await mountComposer();
    root
      .querySelector<HTMLButtonElement>('[data-testid="portal-room-two"]')
      ?.click();
    expect(send.disabled).toBe(false);
    input.value = 'other provider';
    input.dispatchEvent(new Event('input'));
    reject(new Error('internal detail'));
    await tick();
    expect(input.value).toBe('other provider');
    const alert = root.querySelector<HTMLElement>(
      '[data-testid="portal-error"]',
    );
    expect(alert?.hidden).toBe(true);
    root
      .querySelector<HTMLButtonElement>('[data-testid="portal-room-one"]')
      ?.click();
    await tick();
    expect(input.value).toBe('first draft');
    expect(send.disabled).toBe(false);
    expect(alert?.textContent).toContain('queued');
    expect(alert?.textContent).not.toContain('internal detail');
    expect(root.querySelector('[data-testid="portal-chat-msg"]')).toBeNull();
  });

  async function enrollCustomer(status: number) {
    const requested: string[] = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const path = new URL(String(input), window.location.origin).pathname;
      requested.push(path);
      if (path.endsWith('/register/options'))
        return reply({ challenge: 'fixture' });
      if (path.endsWith('/register/verify')) {
        if (status === 200) return reply({ verified: true });
        return new Response(
          JSON.stringify({
            error: {
              code: 'RP_ORIGIN_UNSUPPORTED',
              message: 'Service detail',
            },
          }),
          { status },
        );
      }
      return path === '/api/portal/me'
        ? reply({
            consumer: {
              id: 'account',
              firstName: 'Test',
              lastName: 'Customer',
            },
          })
        : reply([]);
    });
    const view = renderPortalHomeRoute(
      buildTestDeps({ fetch: createFakeFetch().fetch }),
    );
    dispose = view.dispose;
    document.body.append(view.element);
    await tick();
    expect(requested.sort()).toEqual([
      '/api/portal/estimates',
      '/api/portal/invoices',
      '/api/portal/jobs',
      '/api/portal/me',
      '/api/portal/rooms',
    ]);
    expect(
      view.element.querySelector('[data-testid="portal-connect-panel"]'),
    ).toBeNull();
    expect(view.element.textContent).toContain('No conversations yet.');
    view.element
      .querySelector<HTMLButtonElement>('[data-testid="portal-enroll-passkey"]')
      ?.click();
    await tick();
    expect(browser.register).toHaveBeenCalledOnce();
    return view.element.textContent;
  }

  it('loads the customer workspace without provider discovery or self-link controls', async () => {
    expect(await enrollCustomer(200)).toContain(
      'Passkey saved to your account.',
    );
  });

  it.each([
    [400, 'Reopen your original customer portal'],
    [429, 'Wait a few minutes'],
  ] as const)(
    'explains customer enrollment failure %i without leaking details',
    async (status, message) => {
      const text = await enrollCustomer(status);
      expect(text).toContain(message);
      expect(text).not.toMatch(/Passkey saved|Service detail|RP_ORIGIN/);
    },
  );

  it('distinguishes an unavailable list from a genuinely empty one while preserving valid invoices', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const path = new URL(String(input), window.location.origin).pathname;
      if (path.endsWith('/me'))
        return reply({
          consumer: {
            id: 'fixture',
            firstName: 'Example',
            lastName: 'Customer',
          },
        });
      if (path.endsWith('/estimates')) return reply(null, 503);
      if (path.endsWith('/invoices'))
        return reply([
          {
            id: 'invoice',
            title: 'Sample invoice',
            status: 'paid',
            total: 12345.67,
            paid_at: '2026-04-02T09:00:00Z',
          },
        ]);
      return reply([]);
    });
    const view = renderPortalHomeRoute(
      buildTestDeps({ fetch: createFakeFetch().fetch }),
    );
    dispose = view.dispose;
    document.body.append(view.element);
    await tick();
    expect(
      view.element.querySelector('[data-testid="portal-jobs-list"]')
        ?.textContent,
    ).toContain('No scheduled jobs yet.');
    expect(
      view.element.querySelector('[data-testid="portal-estimates-list"]')
        ?.textContent,
    ).toContain('Unable to load estimates');
    const invoices = view.element.querySelector(
      '[data-testid="portal-invoices-list"]',
    );
    expect(invoices?.textContent).toContain('$12,345.67');
    expect(invoices?.textContent).toContain('Paid:');
    expect(invoices?.querySelector('time')?.getAttribute('datetime')).toBe(
      '2026-04-02T09:00:00Z',
    );
  });
  it('runs one customer ceremony and navigates only after customer verification', async () => {
    const fetch = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(reply({ challenge: 'fixture' }))
      .mockResolvedValueOnce(reply({ consumer: { id: 'customer' } }));
    const { button, navigate } = mount();
    button.click();
    button.form?.dispatchEvent(new Event('submit', { cancelable: true }));
    await vi.waitFor(() =>
      expect(navigate).toHaveBeenCalledWith('/portal', { replace: true }),
    );
    expect(browser.authenticate).toHaveBeenCalledTimes(1);
    expect(navigate).toHaveBeenCalledTimes(1);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(fetch).toHaveBeenNthCalledWith(
      1,
      expect.stringMatching(/\/api\/portal\/webauthn\/login\/options$/),
      expect.objectContaining({
        credentials: 'include',
        method: 'POST',
        body: '{}',
      }),
    );
    expect(fetch).toHaveBeenNthCalledWith(
      2,
      expect.stringMatching(/\/api\/portal\/webauthn\/login\/verify$/),
      expect.objectContaining({
        credentials: 'include',
        method: 'POST',
        body: JSON.stringify({ id: 'fixture' }),
      }),
    );
  });

  it('offers supported-device guidance without starting a request in unsupported browsers', async () => {
    browser.supported.mockReturnValueOnce(false);
    const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValue(reply(null));
    const { button, root } = mount();
    button.click();
    await tick();
    expect(root.querySelector('[role="alert"]')?.textContent).toContain(
      'supported browser',
    );
    expect(fetch).not.toHaveBeenCalled();
  });

  it.each([
    [404, 'Choose a customer passkey'],
    [200, 'confirm your customer account'],
  ] as const)(
    'keeps a non-customer response on the right role screen (%s)',
    async (status, message) => {
      const fetch = vi
        .spyOn(globalThis, 'fetch')
        .mockResolvedValueOnce(reply({ challenge: 'fixture' }))
        .mockResolvedValueOnce(reply({ user: { id: 'other' } }, status));
      const { button, navigate, root } = mount();
      button.click();
      await vi.waitFor(() =>
        expect(root.querySelector('[role="alert"]')?.textContent).toContain(
          message,
        ),
      );
      expect(button.disabled).toBe(false);
      expect(navigate).not.toHaveBeenCalled();
      expect(fetch).toHaveBeenCalledTimes(2);
    },
  );

  it.each([
    [
      'options',
      400,
      'RP_ORIGIN_UNSUPPORTED',
      'Reopen your original customer portal',
    ],
    [
      'verify',
      400,
      'RP_ORIGIN_UNSUPPORTED',
      'Reopen your original customer portal',
    ],
    ['options', 429, 'RATE_LIMITED', 'Wait a few minutes'],
    ['verify', 429, '', 'Wait a few minutes'],
    ['options', 400, 'INVALID_REQUEST', 'Could not start passkey sign-in'],
    [
      'verify',
      500,
      'RP_ORIGIN_UNSUPPORTED',
      'That passkey could not be verified',
    ],
  ] as const)(
    'explains %s failure (%s, %s) without exposing service details',
    async (step, status, code, guidance) => {
      const fetch = vi.spyOn(globalThis, 'fetch');
      if (step === 'verify')
        fetch.mockResolvedValueOnce(reply({ challenge: 'fixture' }));
      const body = code
        ? JSON.stringify({
            error: { code, message: 'Internal detail https://service.invalid' },
          })
        : 'Unavailable';
      fetch.mockResolvedValue(new Response(body, { status }));
      const { root, button, navigate } = mount();
      button.click();
      const alert = root.querySelector('[role="alert"]');
      await vi.waitFor(() => expect(alert?.textContent).toContain(guidance));
      expect(alert?.textContent).not.toMatch(
        /Internal detail|https:|RP_ORIGIN|RATE_LIMITED/,
      );
      expect(button.disabled).toBe(false);
      expect(browser.authenticate).toHaveBeenCalledTimes(
        step === 'verify' ? 1 : 0,
      );
      expect(fetch).toHaveBeenCalledTimes(step === 'verify' ? 2 : 1);
      expect(navigate).not.toHaveBeenCalled();
    },
  );

  it('cancels the customer prompt when leaving and ignores a late assertion', async () => {
    let finish!: (result: { id: string }) => void;
    browser.authenticate.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    const fetch = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(reply({ challenge: 'fixture' }));
    const { button, navigate } = mount();
    button.click();
    await vi.waitFor(() => expect(browser.authenticate).toHaveBeenCalledOnce());
    dispose?.();
    dispose = null;
    expect(browser.cancel).toHaveBeenCalledOnce();
    finish({ id: 'late' });
    await tick();
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(navigate).not.toHaveBeenCalled();
  });

  it('ignores verification that finishes after leaving the route', async () => {
    let finish!: (response: Response) => void;
    const fetch = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(reply({ challenge: 'fixture' }))
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            finish = resolve;
          }),
      );
    const { button, navigate } = mount();
    button.click();
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(2));
    dispose?.();
    dispose = null;
    expect(fetch.mock.calls[1]?.[1]?.signal?.aborted).toBe(true);
    finish(reply({ consumer: { id: 'customer' } }));
    await tick();
    expect(navigate).not.toHaveBeenCalled();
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
