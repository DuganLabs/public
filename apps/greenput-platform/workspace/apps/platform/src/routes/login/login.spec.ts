import { afterEach, describe, expect, it } from 'vitest';
import type { AuthErrorKind } from '@basenative/auth-webauthn';
import { LOGIN_MESSAGES, renderLoginRoute } from './login.js';
import { ROUTE_TABLE } from '../table.js';
import type { PlatformDeps } from '../../deps.js';
import {
  buildTestDeps,
  createFakeFetch,
  jsonResponse,
  tick,
} from '../../test/helpers.js';

/** Drive the store's two error signals the way a real failure would. */
function setAuthError(
  deps: PlatformDeps,
  message: string,
  kind: AuthErrorKind,
): void {
  const mutable = deps.auth as unknown as {
    error: { set(v: string | null): void };
    errorKind: { set(v: AuthErrorKind | null): void };
  };
  mutable.errorKind.set(kind);
  mutable.error.set(message);
}

describe('renderLoginRoute', () => {
  let dispose: (() => void) | null = null;

  afterEach(() => {
    dispose?.();
    dispose = null;
  });

  it('renders the brand, sign-in copy, and primary action', () => {
    const fake = createFakeFetch();
    const deps = buildTestDeps({ fetch: fake.fetch });
    const view = renderLoginRoute(deps);
    dispose = view.dispose;

    document.body.append(view.element);

    expect(view.element.querySelector('h1')?.textContent).toBe(
      'Business portal',
    );
    expect(view.element.querySelector('a[href*="oauth"]')).toBeNull();
    expect(
      view.element.querySelector('a[href="https://private.greenput.com/"]'),
    ).not.toBeNull();
    expect(
      view.element.querySelector('a[href="/portal/login"]'),
    ).not.toBeNull();
    expect(view.element.querySelector('p')?.textContent).toMatch(
      /Sign in with your passkey/,
    );
    const button = view.element.querySelector(
      '[data-testid="login-passkey-button"]',
    );
    expect(button).not.toBeNull();
    expect(button?.textContent).toBe('Sign in with passkey');
    expect(view.element.textContent).toContain('Access is by invitation only');
    expect(view.element.querySelector('a[href="/onboarding"]')).toBeNull();
  });

  it('leads with synced passkeys and keeps phone handoff as optional help', () => {
    const fake = createFakeFetch();
    const view = renderLoginRoute(buildTestDeps({ fetch: fake.fetch }));
    dispose = view.dispose;
    const intro = view.element.querySelector('p');
    expect(intro?.textContent).toContain('saved GreenPut passkey in Passwords');
    const help = view.element.querySelector('details');
    expect(help?.open).toBe(false);
    expect(help?.textContent).toContain('password manager');
    expect(help?.querySelector('summary')?.textContent).toBe(
      'Using a new device?',
    );
    expect(help?.textContent).toMatch(
      /Passwords & Keychain.*same Apple Account.*Bluetooth.*another device.*QR code/,
    );
    expect(help?.textContent).toContain('Settings → Security → Add a passkey');
    expect(view.element.querySelector('details a[href="/recover"]')).toBeNull();
    expect(view.element.querySelector('input')?.required).toBe(false);
  });

  it('never shows the raw transport message in the inline alert', () => {
    const fake = createFakeFetch();
    const deps = buildTestDeps({ fetch: fake.fetch });
    const view = renderLoginRoute(deps);
    dispose = view.dispose;

    const errorBanner = view.element.querySelector('[data-bn-error]');
    expect(errorBanner?.hasAttribute('hidden')).toBe(true);

    deps.auth.setUser(null);
    // Simulate the auth store surfacing a raw transport error (e.g. the API
    // 404ing) — the banner must never show that text verbatim.
    setAuthError(deps, 'Not Found', 'unknown');

    expect(errorBanner?.hasAttribute('hidden')).toBe(false);
    expect(errorBanner?.textContent).not.toBe('Not Found');
    expect(errorBanner?.textContent?.length).toBeGreaterThan(20);
  });

  it('shows the failure time without disclosing raw provider details', () => {
    const fake = createFakeFetch();
    const deps = buildTestDeps({ fetch: fake.fetch });
    const view = renderLoginRoute(deps);
    dispose = view.dispose;
    deps.auth.verificationFailure.set('2026-01-01 10:30:14 UTC');
    setAuthError(deps, 'private server error', 'server');
    const banner = view.element.querySelector('[data-bn-error]');
    expect(banner?.textContent).toContain('2026-01-01 10:30:14 UTC');
    expect(banner?.textContent).not.toContain('private server error');
    deps.auth.clearError();
    expect(banner?.textContent).toBe('');
  });

  it('uses the sign-in response code to explain the address problem without retrying', async () => {
    const fake = createFakeFetch();
    const path = '/api/auth/webauthn/login/options';
    fake.respond(path, () =>
      jsonResponse(
        {
          error: {
            code: 'RP_ORIGIN_UNSUPPORTED',
            message: 'Internal address details',
          },
        },
        { status: 400 },
      ),
    );
    const deps = buildTestDeps({ fetch: fake.fetch });
    const view = renderLoginRoute(deps);
    dispose = view.dispose;
    const submit = view.element.querySelector<HTMLButtonElement>(
      '[data-testid="login-passkey-button"]',
    );
    if (!submit) throw new Error('Missing business passkey button');
    submit.click();
    await tick();

    expect(deps.auth.errorKind()).toBe('wrong-origin');
    const banner = view.element.querySelector('[data-bn-error]');
    expect(banner?.hasAttribute('hidden')).toBe(false);
    expect(banner?.textContent).toBe(LOGIN_MESSAGES['wrong-origin']);
    expect(banner?.textContent).toContain('original business portal address');
    expect(view.element.textContent).not.toMatch(
      /Internal address details|RP_ORIGIN_UNSUPPORTED/,
    );
    expect(fake.calls.map((call) => call.url)).toEqual([path]);
  });

  it('tells a rate limit apart from a network failure', () => {
    // The bug this replaces: one sentence — "Check your connection and try
    // again." — for every failure. It was a lie for a 429, and worse, the
    // advice it gave (retry, reload) is the one thing that keeps a
    // rate-limited user locked out.
    const fake = createFakeFetch();
    const deps = buildTestDeps({ fetch: fake.fetch });
    const view = renderLoginRoute(deps);
    dispose = view.dispose;
    const banner = view.element.querySelector('[data-bn-error]');

    setAuthError(deps, 'Too many requests', 'rate-limited');
    const rateLimited = banner?.textContent ?? '';

    setAuthError(deps, 'Failed to fetch', 'offline');
    const offline = banner?.textContent ?? '';

    expect(rateLimited).not.toBe(offline);
    expect(rateLimited).not.toMatch(/connection/i);
    expect(offline).toMatch(/connection/i);
  });

  it('gives every failure kind its own sentence', () => {
    // If two kinds collapsed onto one message, the classification would be
    // decorative. Distinctness is the property worth pinning — not the words.
    const messages = Object.values(LOGIN_MESSAGES);
    expect(new Set(messages).size).toBe(messages.length);
    for (const message of messages) {
      expect(message.trim().length).toBeGreaterThan(20);
    }
  });

  it('offers a route back in that does not need a passkey', () => {
    // Without this link the passkey screen is a closed door: a contractor
    // whose device is gone has no session, so every other entry point is
    // behind the guard that just sent them here.
    const fake = createFakeFetch();
    const deps = buildTestDeps({ fetch: fake.fetch });
    const view = renderLoginRoute(deps);
    dispose = view.dispose;

    const link = view.element.querySelector<HTMLAnchorElement>(
      '[data-testid="login-recover-link"]',
    );
    expect(link).not.toBeNull();
    expect(link?.getAttribute('href')).toBe('/recover');

    const recoverRoute = ROUTE_TABLE.find((r) => r.path === '/recover');
    expect(recoverRoute).toBeDefined();
    expect(recoverRoute?.meta?.requiresAuth).toBeFalsy();
  });

  it('disables the button while loading', () => {
    const fake = createFakeFetch();
    const deps = buildTestDeps({ fetch: fake.fetch });
    const view = renderLoginRoute(deps);
    dispose = view.dispose;

    const button = view.element.querySelector(
      '[data-testid="login-passkey-button"]',
    ) as HTMLButtonElement;
    expect(button.hasAttribute('disabled')).toBe(false);

    type Mutable = { loading: { set(v: boolean): void } };
    (deps.auth as unknown as Mutable).loading.set(true);

    expect(button.hasAttribute('disabled')).toBe(true);
    expect(button.getAttribute('aria-busy')).toBe('true');
    expect(button.textContent).toBe('Signing in…');
  });

  it('triggers loginWithPasskey on click', async () => {
    const fake = createFakeFetch();
    fake.respond('/api/auth/webauthn/login/options', () =>
      jsonResponse({ data: { challenge: 'abc' } }),
    );
    const deps = buildTestDeps({ fetch: fake.fetch });
    const view = renderLoginRoute(deps);
    dispose = view.dispose;

    const button = view.element.querySelector(
      '[data-testid="login-passkey-button"]',
    ) as HTMLButtonElement;
    button.click();
    await tick();

    expect(
      fake.calls.some((c) =>
        c.url.endsWith('/api/auth/webauthn/login/options'),
      ),
    ).toBe(true);
  });
});
