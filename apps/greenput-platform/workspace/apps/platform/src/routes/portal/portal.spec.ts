import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderPortalLoginRoute } from './portal-login.js';
import { portalChatSocketUrl } from './portal-home.js';
import { buildTestDeps, createFakeFetch, tick } from '../../test/helpers.js';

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
    expect(root.querySelector('img[src="/images/doorstep.webp"]')).toBeTruthy();
    expect(
      root.querySelector<HTMLElement>('#portal-signin-panel')?.hidden,
    ).toBe(false);
    expect(
      root.querySelector<HTMLElement>('#portal-signup-panel')?.hidden,
    ).toBe(true);
    expect(
      root.querySelector('#portal-signin-panel input, a[href*="oauth"]'),
    ).toBeNull();
    expect(button.textContent).toBe('Sign in with passkey');
    expect(
      root.querySelector('[data-testid="portal-login-notice"]')?.textContent,
    ).toContain('Email sign-in links');
    expect(root.textContent).not.toContain('outdated');
    expect(window.location.search).toBe('');
    expect(root.querySelector('a[href="/portal"]')).toBeTruthy();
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

  it('keeps provider selection optional and signup explicit via keyboard tabs', async () => {
    const fetch = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        reply([
          {
            id: 'ws-1',
            name: 'GreenPut Electric',
            slug: 'greenput-electric',
            trade: 'Electrical',
            city: 'Austin',
            state: 'TX',
          },
        ]),
      )
      .mockResolvedValueOnce(
        reply({ consumer: { id: 'customer' }, roomId: 'room-1' }, 201),
      )
      .mockResolvedValueOnce(reply({ challenge: 'local' }))
      .mockResolvedValueOnce(reply({ verified: false }))
      .mockResolvedValueOnce(reply({ challenge: 'retry' }))
      .mockResolvedValueOnce(reply({ verified: true }));
    const { root, navigate } = mount();
    const signup = root.querySelector<HTMLButtonElement>('#portal-tab-signup');
    const signin = root.querySelector<HTMLButtonElement>('#portal-tab-signin');
    if (!signup || !signin) throw new Error('Missing customer entry tabs');
    expect(signin.tabIndex).toBe(0);
    expect(signup.tabIndex).toBe(-1);
    signin.focus();
    signin.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }),
    );
    await tick();
    await tick();
    expect(document.activeElement).toBe(signup);
    expect(signup.tabIndex).toBe(0);
    expect(signup.getAttribute('aria-selected')).toBe('true');
    expect(
      root.querySelector<HTMLElement>('#portal-signin-panel')?.hidden,
    ).toBe(true);
    expect(root.querySelector('#portal-signup-panel')?.textContent).toContain(
      'Next, save a passkey',
    );
    const select = root.querySelector(
      '[data-testid="portal-provider-select"]',
    ) as HTMLSelectElement;
    expect(select.options.length).toBe(2);
    expect(select.options[0]?.value).toBe('');
    expect(select.options[0]?.textContent).toContain('Connect later');
    expect(select.options[1]?.textContent).toContain('GreenPut Electric');

    const label = select.parentElement?.querySelector(
      'span[aria-hidden="true"]',
    );
    select.value = 'ws-1';
    select.dispatchEvent(new Event('change'));
    expect(label?.textContent).toContain('GreenPut Electric');
    expect(
      new FormData(select.form as HTMLFormElement).get('workspaceId'),
    ).toBe('ws-1');

    signup.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Home', bubbles: true }),
    );
    await tick();
    expect(document.activeElement).toBe(signin);
    expect(signin.tabIndex).toBe(0);
    expect(
      root.querySelector<HTMLElement>('#portal-signup-panel')?.hidden,
    ).toBe(true);
    signup.click();
    await tick();
    const form = select.form as HTMLFormElement;
    for (const [name, value] of Object.entries({
      firstName: 'Test',
      lastName: 'Customer',
      email: 'customer@example.invalid',
    })) {
      (form.elements.namedItem(name) as HTMLInputElement).value = value;
    }
    form.dispatchEvent(new Event('submit', { cancelable: true }));
    form.dispatchEvent(new Event('submit', { cancelable: true }));
    const save = root.querySelector<HTMLButtonElement>(
      '[data-testid=customer-save-passkey]',
    );
    if (!save) throw new Error('Missing customer enrollment step');
    await vi.waitFor(() => expect(document.activeElement).toBe(save));
    expect(form.hidden).toBe(true);
    expect(navigate).not.toHaveBeenCalled();
    save.click();
    save.click();
    await vi.waitFor(() =>
      expect(root.textContent).toContain('setup was not confirmed'),
    );
    expect(navigate).not.toHaveBeenCalled();
    expect(browser.register).toHaveBeenCalledTimes(1);
    save.click();
    await vi.waitFor(() =>
      expect(navigate).toHaveBeenCalledWith('/portal/chat/room-1', {
        replace: true,
      }),
    );
    expect(fetch).toHaveBeenCalledTimes(6);
    expect(fetch.mock.calls[2]?.[0]).toMatch(
      /\/portal\/webauthn\/register\/options$/,
    );
    expect(fetch.mock.calls[5]?.[0]).toMatch(
      /\/portal\/webauthn\/register\/verify$/,
    );
    expect(fetch.mock.calls[1]?.[0]).toMatch(/\/api\/portal\/signup$/);
    expect(JSON.parse(String(fetch.mock.calls[1]?.[1]?.body))).toMatchObject({
      workspaceId: 'ws-1',
      email: 'customer@example.invalid',
    });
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
