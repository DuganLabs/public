/**
 * `/portal/login` — Consumer / Homeowner sign-in and standalone account creation.
 *
 * Consumers are first-class GreenPut users decoupled from provider workspaces:
 *   - Sign in with Passkey (Conditional UI or explicit prompt via `@simplewebauthn/browser`),
 *     Google OAuth (`?accountType=consumer`), Apple OAuth (`?accountType=consumer`),
 *     or returning-customer email magic link (`POST /api/portal/magic-link`)
 *   - Create a standalone consumer account (`POST /api/portal/signup`) — selecting an
 *     initial service provider is optional ("Connect later") and 409 prevents
 *     unverified reuse of existing emails
 */

import { effect, signal } from '@basenative/runtime';
import { resolveGreenPutApiBase } from '@basenative/fetch';
import { startAuthentication } from '@simplewebauthn/browser';
import type { PublicKeyCredentialRequestOptionsJSON } from '@simplewebauthn/types';
import type { PlatformDeps } from '../../deps.js';
import { adoptSheet, defineSheet } from '../../styles/sheet.js';
import { clear, el, on, type Cleanup } from '../../lib/dom.js';
import { AUTH_CARD_SHEET, buildAuthCard } from '../shared/auth-card.js';
import type { RouteView } from '../types.js';

interface ProviderSummary {
  readonly id: string;
  readonly name: string;
  readonly slug: string | null;
  readonly trade: string;
  readonly city: string;
  readonly state: string;
}

const PORTAL_LOGIN_SHEET = defineSheet(`
[data-gp-portal-tabs] {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: var(--gp-space-2);
  padding: var(--gp-space-1);
  border-radius: var(--gp-radius-md);
  background: var(--gp-surface-sunk);
  margin-block-end: var(--gp-space-4);
}
[data-gp-portal-tabs] button {
  min-block-size: var(--gp-tap-min);
  border: 1px solid transparent;
  border-radius: var(--gp-radius-sm);
  background: transparent;
  color: var(--gp-text-muted);
  font-size: var(--gp-text-sm);
  font-weight: var(--gp-weight-semibold);
  cursor: pointer;
}
[data-gp-portal-tabs] button[aria-selected='true'] {
  background: var(--gp-surface);
  border-color: var(--gp-rule);
  color: var(--gp-text-strong);
  box-shadow: var(--gp-shadow-sm);
}
[data-gp-portal-form] {
  display: grid;
  gap: var(--gp-space-3);
}
[data-gp-portal-divider] {
  display: flex;
  align-items: center;
  gap: var(--gp-space-2);
  margin-block: var(--gp-space-3);
  color: var(--gp-text-subtle);
  font-size: var(--gp-text-xs);
  text-transform: uppercase;
  letter-spacing: var(--gp-tracking-label);
}
[data-gp-portal-divider]::before,
[data-gp-portal-divider]::after {
  content: '';
  flex: 1;
  height: 1px;
  background: var(--gp-rule);
}
[data-gp-portal-row] {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: var(--gp-space-3);
}
[data-gp-portal-notice] {
  display: grid;
  gap: var(--gp-space-2);
  padding: var(--gp-space-3);
  border-radius: var(--gp-radius-md);
  border: 1px solid var(--gp-success);
  background: var(--gp-surface-sunk);
  font-size: var(--gp-text-sm);
  color: var(--gp-text);
}
[data-gp-portal-notice][hidden] { display: none; }
@media (max-width: 32rem) {
  [data-gp-portal-row] { grid-template-columns: 1fr; }
}
`);

export function renderPortalLoginRoute(deps: PlatformDeps): RouteView {
  adoptSheet(AUTH_CARD_SHEET);
  adoptSheet(PORTAL_LOGIN_SHEET);

  const apiBase = resolveGreenPutApiBase();
  const mode = signal<'signup' | 'signin'>('signup');
  const busy = signal(false);
  const errorMsg = signal<string | null>(null);
  const noticeMsg = signal<string | null>(null);
  const devVerifyUrl = signal<string | null>(null);
  const providers = signal<ProviderSummary[]>([]);
  const cleanups: Cleanup[] = [];

  const { root, card } = buildAuthCard({
    heading: 'Greenput Customer Portal',
    lede: 'Connect with service providers, message live, and track jobs or estimates.',
    testId: 'portal-login',
  });

  const signupTabBtn = el(
    'button',
    {
      type: 'button',
      role: 'tab',
      'aria-selected': 'true',
      'data-testid': 'portal-tab-signup',
    },
    'Create account',
  ) as HTMLButtonElement;

  const signinTabBtn = el(
    'button',
    {
      type: 'button',
      role: 'tab',
      'aria-selected': 'false',
      'data-testid': 'portal-tab-signin',
    },
    'Sign in',
  ) as HTMLButtonElement;

  const tabList = el(
    'div',
    {
      role: 'tablist',
      'aria-label': 'Customer account options',
      'data-gp-portal-tabs': '',
    },
    signupTabBtn,
    signinTabBtn,
  );

  const errorBanner = el('output', {
    'data-bn-error': '',
    role: 'alert',
    'data-testid': 'portal-login-error',
    hidden: true,
  });

  const noticeBox = el('output', {
    'data-gp-portal-notice': '',
    role: 'status',
    'aria-live': 'polite',
    'data-testid': 'portal-login-notice',
    hidden: true,
  });

  // ── Create standalone consumer account form ────────────────────
  const firstNameInput = el('input', {
    id: 'portal-first-name',
    name: 'firstName',
    type: 'text',
    required: true,
    autocomplete: 'given-name',
    placeholder: 'Jordan',
    'data-bn-input': '',
    'data-testid': 'portal-first-name',
  }) as HTMLInputElement;

  const lastNameInput = el('input', {
    id: 'portal-last-name',
    name: 'lastName',
    type: 'text',
    required: true,
    autocomplete: 'family-name',
    placeholder: 'Taylor',
    'data-bn-input': '',
    'data-testid': 'portal-last-name',
  }) as HTMLInputElement;

  const signupEmailInput = el('input', {
    id: 'portal-signup-email',
    name: 'email',
    type: 'email',
    required: true,
    autocomplete: 'email',
    placeholder: 'you@example.com',
    'data-bn-input': '',
    'data-testid': 'portal-signup-email',
  }) as HTMLInputElement;

  const phoneInput = el('input', {
    id: 'portal-phone',
    name: 'phone',
    type: 'tel',
    autocomplete: 'tel',
    placeholder: '(555) 234-5678',
    'data-bn-input': '',
    'data-testid': 'portal-phone',
  }) as HTMLInputElement;

  const providerSelect = el('select', {
    id: 'portal-provider',
    name: 'workspaceId',
    'data-bn-input': '',
    'data-testid': 'portal-provider-select',
  }) as HTMLSelectElement;

  const signupSubmit = el(
    'button',
    {
      type: 'submit',
      'data-bn-button': '',
      'data-bn-variant': 'primary',
      'data-testid': 'portal-signup-submit',
    },
    'Create Customer Account',
  ) as HTMLButtonElement;

  const signupForm = el(
    'form',
    { 'data-gp-portal-form': '', 'data-testid': 'portal-signup-form' },
    el(
      'div',
      { 'data-gp-portal-row': '' },
      el(
        'label',
        { for: 'portal-first-name', 'data-bn-field': '' },
        'First name',
        firstNameInput,
      ),
      el(
        'label',
        { for: 'portal-last-name', 'data-bn-field': '' },
        'Last name',
        lastNameInput,
      ),
    ),
    el(
      'label',
      { for: 'portal-signup-email', 'data-bn-field': '' },
      'Email',
      signupEmailInput,
    ),
    el(
      'label',
      { for: 'portal-phone', 'data-bn-field': '' },
      'Mobile phone (optional)',
      phoneInput,
    ),
    el(
      'label',
      { for: 'portal-provider', 'data-bn-field': '' },
      'Connect with a service provider (optional)',
      providerSelect,
    ),
    signupSubmit,
  );

  // ── Returning consumer sign-in (Passkey + OAuth + Magic Link) ──
  const passkeyEmailInput = el('input', {
    id: 'portal-passkey-email',
    name: 'username',
    type: 'email',
    autocomplete: 'username webauthn',
    placeholder: 'you@example.com',
    'data-bn-input': '',
    'data-testid': 'portal-passkey-username',
  }) as HTMLInputElement;

  const passkeyBtn = el(
    'button',
    {
      type: 'button',
      'data-bn-button': '',
      'data-bn-variant': 'primary',
      'data-testid': 'portal-passkey-button',
    },
    'Sign in with passkey',
  ) as HTMLButtonElement;

  const passkeyForm = el(
    'form',
    { 'data-gp-portal-form': '', 'data-testid': 'portal-passkey-form' },
    el(
      'label',
      { for: 'portal-passkey-email', 'data-bn-field': '' },
      'Email (autofills saved passkey)',
      passkeyEmailInput,
    ),
    passkeyBtn,
  );

  const oauthNav = el(
    'nav',
    {
      'aria-label': 'Consumer federated sign-in',
      'data-bn-auth-actions': '',
      'data-testid': 'portal-oauth-actions',
    },
    el(
      'a',
      {
        href: `${apiBase}/api/auth/oauth/google/start?accountType=consumer`,
        'data-bn-button': '',
        'data-bn-variant': 'secondary',
        'data-testid': 'portal-google-button',
      },
      'Sign in with Google',
    ),
    el(
      'a',
      {
        href: `${apiBase}/api/auth/oauth/apple/start?accountType=consumer`,
        'data-bn-button': '',
        'data-bn-variant': 'secondary',
        'data-testid': 'portal-apple-button',
      },
      'Sign in with Apple',
    ),
  );

  const signinEmailInput = el('input', {
    id: 'portal-signin-email',
    name: 'email',
    type: 'email',
    required: true,
    autocomplete: 'email',
    placeholder: 'you@example.com',
    'data-bn-input': '',
    'data-testid': 'portal-signin-email',
  }) as HTMLInputElement;

  const signinSubmit = el(
    'button',
    {
      type: 'submit',
      'data-bn-button': '',
      'data-bn-variant': 'secondary',
      'data-testid': 'portal-signin-submit',
    },
    'Email me a sign-in link',
  ) as HTMLButtonElement;

  const signinForm = el(
    'form',
    { 'data-gp-portal-form': '', 'data-testid': 'portal-signin-form' },
    el(
      'label',
      { for: 'portal-signin-email', 'data-bn-field': '' },
      'Or sign in via email link',
      signinEmailInput,
    ),
    signinSubmit,
  );

  const signinPanel = el(
    'div',
    { 'data-testid': 'portal-signin-panel', hidden: true },
    passkeyForm,
    el('div', { 'data-gp-portal-divider': '' }, 'or continue with'),
    oauthNav,
    el('div', { 'data-gp-portal-divider': '' }, 'magic link'),
    signinForm,
  );

  const footer = el(
    'footer',
    { 'data-bn-auth-footer': '' },
    el(
      'p',
      {},
      'Are you a service provider? ',
      el(
        'a',
        { href: '/login', 'data-testid': 'portal-provider-login-link' },
        'Sign in to your provider workspace',
      ),
    ),
  );

  card.append(tabList, errorBanner, noticeBox, signupForm, signinPanel, footer);

  // ── Reactive bindings ──────────────────────────────────────────
  cleanups.push(
    effect(() => {
      const m = mode();
      signupTabBtn.setAttribute(
        'aria-selected',
        m === 'signup' ? 'true' : 'false',
      );
      signinTabBtn.setAttribute(
        'aria-selected',
        m === 'signin' ? 'true' : 'false',
      );
      if (m === 'signup') {
        signupForm.removeAttribute('hidden');
        signinPanel.setAttribute('hidden', '');
      } else {
        signupForm.setAttribute('hidden', '');
        signinPanel.removeAttribute('hidden');
      }
    }).dispose,
    effect(() => {
      const msg = errorMsg();
      if (msg) {
        errorBanner.textContent = msg;
        errorBanner.removeAttribute('hidden');
      } else {
        errorBanner.textContent = '';
        errorBanner.setAttribute('hidden', '');
      }
    }).dispose,
    effect(() => {
      const msg = noticeMsg();
      const devUrl = devVerifyUrl();
      clear(noticeBox);
      if (!msg) {
        noticeBox.setAttribute('hidden', '');
        return;
      }
      noticeBox.append(el('span', {}, msg));
      if (devUrl) {
        noticeBox.append(
          el(
            'a',
            {
              href: devUrl,
              'data-bn-button': '',
              'data-bn-variant': 'secondary',
              'data-testid': 'portal-dev-verify-link',
            },
            'Open sign-in link (local dev)',
          ),
        );
      }
      noticeBox.removeAttribute('hidden');
    }).dispose,
    effect(() => {
      const list = providers();
      clear(providerSelect);
      providerSelect.append(
        el(
          'option',
          { value: '' },
          'Connect later (browse providers inside portal)',
        ),
      );
      for (const p of list) {
        const location = [p.city, p.state].filter(Boolean).join(', ');
        const label = [p.name, p.trade ? `(${p.trade})` : '', location]
          .filter(Boolean)
          .join(' — ');
        providerSelect.append(el('option', { value: p.id }, label));
      }
    }).dispose,
    effect(() => {
      const loading = busy();
      signupSubmit.disabled = loading;
      signinSubmit.disabled = loading;
      passkeyBtn.disabled = loading;
    }).dispose,
  );

  // ── Handlers ───────────────────────────────────────────────────
  cleanups.push(
    on(signupTabBtn, 'click', () => {
      errorMsg.set(null);
      noticeMsg.set(null);
      mode.set('signup');
    }),
    on(signinTabBtn, 'click', () => {
      errorMsg.set(null);
      noticeMsg.set(null);
      mode.set('signin');
    }),
    on(signupForm, 'submit', (event) => {
      event.preventDefault();
      void handleSignup();
    }),
    on(passkeyBtn, 'click', () => {
      void handlePasskeyLogin();
    }),
    on(passkeyForm, 'submit', (event) => {
      event.preventDefault();
      void handlePasskeyLogin();
    }),
    on(signinForm, 'submit', (event) => {
      event.preventDefault();
      void handleMagicLink();
    }),
  );

  async function loadProviders(): Promise<void> {
    try {
      const res = await fetch(`${apiBase}/api/portal/providers`, {
        credentials: 'include',
      });
      if (!res.ok) return;
      const body = (await res.json()) as { data?: ProviderSummary[] };
      if (Array.isArray(body.data)) {
        providers.set(body.data);
      }
    } catch {
      // Non-fatal; user can still create standalone consumer account
    }
  }

  async function verifyMagicToken(token: string): Promise<void> {
    busy.set(true);
    errorMsg.set(null);
    noticeMsg.set('Signing you in…');
    try {
      const res = await fetch(
        `${apiBase}/api/portal/verify?token=${encodeURIComponent(token)}`,
        { credentials: 'include' },
      );
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as {
          error?: { message?: string };
        };
        errorMsg.set(
          body.error?.message ?? 'That sign-in link is invalid or expired.',
        );
        noticeMsg.set(null);
        return;
      }
      await deps.router.navigate('/portal', { replace: true });
    } catch {
      errorMsg.set('Could not verify your sign-in link. Please try again.');
      noticeMsg.set(null);
    } finally {
      busy.set(false);
    }
  }

  async function handleSignup(): Promise<void> {
    busy.set(true);
    errorMsg.set(null);
    noticeMsg.set(null);
    try {
      const res = await fetch(`${apiBase}/api/portal/signup`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          firstName: firstNameInput.value.trim(),
          lastName: lastNameInput.value.trim(),
          email: signupEmailInput.value.trim(),
          phone: phoneInput.value.trim() || undefined,
          workspaceId: providerSelect.value || undefined,
        }),
      });
      const body = (await res.json().catch(() => ({}))) as {
        data?: { roomId?: string };
        error?: { code?: string; message?: string };
      };
      if (!res.ok) {
        if (res.status === 409 && body.error?.code === 'DUPLICATE') {
          errorMsg.set(
            'An account with this email already exists. Switch to Sign in instead.',
          );
          return;
        }
        errorMsg.set(
          body.error?.message ?? 'Could not create your customer account.',
        );
        return;
      }
      const nextRoute = body.data?.roomId
        ? `/portal/chat/${encodeURIComponent(body.data.roomId)}`
        : '/portal';
      await deps.router.navigate(nextRoute, { replace: true });
    } catch {
      errorMsg.set(
        'Network error. Please check your connection and try again.',
      );
    } finally {
      busy.set(false);
    }
  }

  async function handlePasskeyLogin(): Promise<void> {
    busy.set(true);
    errorMsg.set(null);
    noticeMsg.set(null);
    try {
      const optRes = await fetch(
        `${apiBase}/api/portal/webauthn/login/options`,
        {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: '{}',
        },
      );
      if (!optRes.ok) {
        errorMsg.set('Could not start passkey sign-in.');
        return;
      }
      const optBody = (await optRes.json()) as {
        data: PublicKeyCredentialRequestOptionsJSON;
      };
      const assertion = await startAuthentication({
        optionsJSON: optBody.data,
      });
      const verifyRes = await fetch(
        `${apiBase}/api/portal/webauthn/login/verify`,
        {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(assertion),
        },
      );
      if (!verifyRes.ok) {
        const errBody = (await verifyRes.json().catch(() => ({}))) as {
          error?: { message?: string };
        };
        errorMsg.set(
          errBody.error?.message ?? 'That passkey could not be verified.',
        );
        return;
      }
      await deps.router.navigate('/portal', { replace: true });
    } catch (err) {
      if (err instanceof Error && err.name === 'NotAllowedError') {
        errorMsg.set(
          'Passkey prompt was dismissed, or no saved consumer passkey was found.',
        );
      } else {
        errorMsg.set('Passkey sign-in failed. Try again or use an email link.');
      }
    } finally {
      busy.set(false);
    }
  }

  async function handleMagicLink(): Promise<void> {
    busy.set(true);
    errorMsg.set(null);
    noticeMsg.set(null);
    devVerifyUrl.set(null);
    try {
      const res = await fetch(`${apiBase}/api/portal/magic-link`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: signinEmailInput.value.trim() }),
      });
      const body = (await res.json().catch(() => ({}))) as {
        data?: { sent?: boolean; devVerifyUrl?: string };
        error?: { message?: string };
      };
      if (!res.ok) {
        errorMsg.set(body.error?.message ?? 'Could not send sign-in link.');
        return;
      }
      noticeMsg.set(
        'If an account matches that email, a sign-in link is on the way.',
      );
      if (body.data?.devVerifyUrl) {
        devVerifyUrl.set(body.data.devVerifyUrl);
      }
    } catch {
      errorMsg.set('Network error. Please try again.');
    } finally {
      busy.set(false);
    }
  }

  void loadProviders();

  if (typeof window !== 'undefined') {
    const token = new URLSearchParams(window.location.search).get('token');
    if (token) {
      mode.set('signin');
      void verifyMagicToken(token);
    }
  }

  return {
    element: root,
    dispose: () => {
      for (const fn of cleanups) fn();
    },
  };
}
