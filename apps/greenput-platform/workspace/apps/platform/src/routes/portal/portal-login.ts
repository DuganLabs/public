/** Customer passkeys sign into the portal. Account creation is a separate, explicit action. */

import { effect, signal } from '@basenative/runtime';
import { resolveGreenPutApiBase } from '@basenative/fetch';
import {
  browserSupportsWebAuthn,
  startAuthentication,
  WebAuthnAbortService,
} from '@simplewebauthn/browser';
import type { PublicKeyCredentialRequestOptionsJSON } from '@simplewebauthn/types';
import { multilinePicker } from '@greenput/shared/design';
import type { PlatformDeps } from '../../deps.js';
import { adoptSheet } from '../../styles/sheet.js';
import { clear, el, on, type Cleanup } from '../../lib/dom.js';
import { AUTH_CARD_SHEET, buildAuthCard } from '../shared/auth-card.js';
import { enrollCustomerPasskey } from './customer-passkey.js';
import type { RouteView } from '../types.js';

interface ProviderSummary {
  readonly id: string;
  readonly name: string;
  readonly slug: string | null;
  readonly trade: string;
  readonly city: string;
  readonly state: string;
}

export function renderPortalLoginRoute(deps: PlatformDeps): RouteView {
  adoptSheet(AUTH_CARD_SHEET);

  const apiBase = resolveGreenPutApiBase();
  const mode = signal<'signup' | 'signin'>('signin');
  const busy = signal(false);
  const errorMsg = signal<string | null>(null);
  const noticeMsg = signal<string | null>(null);
  const lifetime = new AbortController();
  const providers = signal<ProviderSummary[]>([]);
  let loadingProviders = false;
  const cleanups: Cleanup[] = [];

  const { root, card } = buildAuthCard({
    heading: 'Customer portal',
    illustration: {
      src: '/images/doorstep.webp',
      caption: 'Service at your door.',
    },
    lede: 'Message your provider and track jobs, estimates and invoices.',
    testId: 'portal-login',
  });

  const signupTabBtn = el(
    'button',
    {
      type: 'button',
      role: 'tab',
      'aria-selected': 'false',
      id: 'portal-tab-signup',
      'aria-controls': 'portal-signup-panel',
      'data-testid': 'portal-tab-signup',
    },
    'Create account',
  ) as HTMLButtonElement;

  const signinTabBtn = el(
    'button',
    {
      type: 'button',
      role: 'tab',
      'aria-selected': 'true',
      id: 'portal-tab-signin',
      'aria-controls': 'portal-signin-panel',
      'data-testid': 'portal-tab-signin',
    },
    'Sign in',
  ) as HTMLButtonElement;

  const tabList = el(
    'div',
    {
      role: 'tablist',
      'aria-label': 'Customer account options',
      'data-bn-entry-tabs': '',
    },
    signinTabBtn,
    signupTabBtn,
  );

  const errorBanner = el('output', {
    'data-bn-error': '',
    role: 'alert',
    'data-testid': 'portal-login-error',
    hidden: true,
  });

  const noticeBox = el('output', {
    'data-bn-notice': '',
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
  const providerChoice = multilinePicker(providerSelect);
  cleanups.push(providerChoice.dispose);

  const signupSubmit = el(
    'button',
    {
      type: 'submit',
      'data-bn-button': '',
      'data-bn-variant': 'primary',
      'data-testid': 'portal-signup-submit',
    },
    'Create customer account',
  ) as HTMLButtonElement;

  const signupForm = el(
    'form',
    { 'data-bn-auth-actions': '', 'data-testid': 'portal-signup-form' },
    el(
      'div',
      { 'data-bn-entry-row': '' },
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
      'Service provider (optional)',
      providerChoice.element,
    ),
    el('p', {}, 'Next, save a passkey to sign in on your next visit.'),
    signupSubmit,
  );

  const passkeyBtn = el(
    'button',
    {
      type: 'submit',
      'data-bn-button': '',
      'data-bn-variant': 'primary',
      'data-testid': 'portal-passkey-button',
    },
    'Sign in with passkey',
  ) as HTMLButtonElement;

  const passkeyForm = el(
    'form',
    { 'data-bn-auth-actions': '', 'data-testid': 'portal-passkey-form' },
    passkeyBtn,
  );

  const signinPanel = el(
    'div',
    {
      id: 'portal-signin-panel',
      role: 'tabpanel',
      'aria-labelledby': 'portal-tab-signin',
      'data-testid': 'portal-signin-panel',
    },
    passkeyForm,
    el(
      'p',
      { 'data-bn-secondary': '' },
      'No passkey yet? On a device where you’re still signed in, open the ',
      el('a', { href: '/portal' }, 'customer portal'),
      ' and choose Enroll Passkey.',
    ),
  );

  const footer = el(
    'footer',
    { 'data-bn-auth-footer': '' },
    el(
      'nav',
      { 'aria-label': 'Other portals', 'data-bn-portal-links': '' },
      el(
        'a',
        { href: '/login', 'data-testid': 'portal-provider-login-link' },
        'Service provider sign-in',
      ),
      el(
        'a',
        {
          href: 'https://private.greenput.com/',
          'data-testid': 'portal-owner-login-link',
        },
        'GreenPut owner sign-in',
      ),
    ),
  );

  const signupPanel = el(
    'div',
    {
      id: 'portal-signup-panel',
      role: 'tabpanel',
      'aria-labelledby': 'portal-tab-signup',
    },
    signupForm,
  );
  let destination: string | undefined;
  const savePasskey = el(
    'button',
    {
      type: 'button',
      'data-bn-button': '',
      'data-bn-variant': 'primary',
      'data-testid': 'customer-save-passkey',
    },
    'Save customer passkey',
  ) as HTMLButtonElement;
  const setup = el(
    'section',
    { hidden: true, 'data-bn-auth-actions': '', 'aria-label': 'Account setup' },
    el('h2', {}, 'Finish setting up your account'),
    el(
      'p',
      {},
      'Your account is ready. Save a passkey now so you can return after signing out.',
    ),
    savePasskey,
  );
  card.append(
    tabList,
    errorBanner,
    noticeBox,
    signupPanel,
    signinPanel,
    setup,
    footer,
  );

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
      signupTabBtn.tabIndex = m === 'signup' ? 0 : -1;
      signinTabBtn.tabIndex = m === 'signin' ? 0 : -1;
      signupPanel.hidden = m !== 'signup';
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
      noticeBox.textContent = msg ?? '';
      noticeBox.hidden = !msg;
    }).dispose,
    effect(() => {
      const list = providers();
      clear(providerSelect);
      providerSelect.append(el('option', { value: '' }, 'Connect later'));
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
      savePasskey.disabled = loading;
      signinTabBtn.disabled = loading;
      signupTabBtn.disabled = loading;
      passkeyForm.setAttribute(
        'aria-busy',
        String(loading && mode() === 'signin'),
      );
      passkeyBtn.disabled = loading;
    }).dispose,
  );

  // ── Handlers ───────────────────────────────────────────────────
  cleanups.push(
    on(tabList, 'keydown', (event) => {
      if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key))
        return;
      event.preventDefault();
      const next =
        event.key === 'Home'
          ? signinTabBtn
          : event.key === 'End'
            ? signupTabBtn
            : mode() === 'signup'
              ? signinTabBtn
              : signupTabBtn;
      next.focus();
      if (next.getAttribute('aria-selected') !== 'true') next.click();
    }),
    on(signupTabBtn, 'click', () => {
      errorMsg.set(null);
      noticeMsg.set(null);
      mode.set('signup');
      if (!providers.peek().length && !loadingProviders) void loadProviders();
    }),
    on(signinTabBtn, 'click', () => {
      errorMsg.set(null);
      noticeMsg.set(null);
      mode.set('signin');
    }),
    on(savePasskey, 'click', async () => {
      if (!destination || busy.peek() || lifetime.signal.aborted) return;
      busy.set(true);
      errorMsg.set(null);
      noticeMsg.set('Waiting for your device…');
      try {
        await enrollCustomerPasskey(apiBase, lifetime.signal);
        if (!lifetime.signal.aborted)
          await deps.router.navigate(destination, { replace: true });
      } catch {
        if (!lifetime.signal.aborted) {
          errorMsg.set(
            'Passkey setup was not confirmed. Keep this page open and try again. You do not need to create another account.',
          );
        }
      } finally {
        if (!lifetime.signal.aborted) {
          busy.set(false);
          noticeMsg.set(null);
        }
      }
    }),
    on(signupForm, 'submit', (event) => {
      event.preventDefault();
      void handleSignup();
    }),
    on(passkeyForm, 'submit', (event) => {
      event.preventDefault();
      void handlePasskeyLogin();
    }),
  );

  async function loadProviders(): Promise<void> {
    loadingProviders = true;
    try {
      const res = await fetch(`${apiBase}/api/portal/providers`, {
        credentials: 'include',
        signal: lifetime.signal,
      });
      if (!res.ok) return;
      const body = (await res.json()) as { data?: ProviderSummary[] };
      if (!lifetime.signal.aborted && Array.isArray(body.data)) {
        providers.set(body.data);
      }
    } catch {
      // Non-fatal; user can still create standalone consumer account
    } finally {
      loadingProviders = false;
    }
  }

  async function handleSignup(): Promise<void> {
    if (
      lifetime.signal.aborted ||
      busy.peek() ||
      destination ||
      mode.peek() !== 'signup'
    )
      return;
    if (!browserSupportsWebAuthn()) {
      errorMsg.set(
        'Use a browser that supports passkeys before creating your account.',
      );
      return;
    }
    busy.set(true);
    errorMsg.set(null);
    noticeMsg.set(null);
    try {
      const res = await fetch(`${apiBase}/api/portal/signup`, {
        method: 'POST',
        credentials: 'include',
        signal: lifetime.signal,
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
        data?: { roomId?: string; consumer?: { id?: string } };
        error?: { code?: string; message?: string };
      };
      if (lifetime.signal.aborted) return;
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
      if (!body.data?.consumer?.id) {
        errorMsg.set(
          'Could not confirm your new account. Check your verification email before trying again.',
        );
        return;
      }
      destination = body.data.roomId
        ? `/portal/chat/${encodeURIComponent(body.data.roomId)}`
        : '/portal';
      tabList.hidden = true;
      signupPanel.hidden = true;
      signupForm.hidden = true;
      setup.hidden = false;
      busy.set(false);
      queueMicrotask(() => {
        if (!lifetime.signal.aborted) savePasskey.focus();
      });
    } catch {
      if (lifetime.signal.aborted) return;
      errorMsg.set(
        'Network error. Please check your connection and try again.',
      );
    } finally {
      if (!lifetime.signal.aborted) busy.set(false);
    }
  }

  async function handlePasskeyLogin(): Promise<void> {
    if (lifetime.signal.aborted || busy.peek() || mode.peek() !== 'signin')
      return;
    noticeMsg.set(null);
    if (!browserSupportsWebAuthn()) {
      errorMsg.set(
        'This browser cannot use passkeys. Open the customer portal in a supported browser on your phone or computer.',
      );
      return;
    }
    busy.set(true);
    errorMsg.set(null);
    noticeMsg.set('Waiting for your customer passkey…');
    const { signal } = lifetime;
    try {
      const optRes = await fetch(
        `${apiBase}/api/portal/webauthn/login/options`,
        {
          method: 'POST',
          credentials: 'include',
          signal,
          headers: { 'Content-Type': 'application/json' },
          body: '{}',
        },
      );
      if (!optRes.ok) {
        errorMsg.set('Could not start passkey sign-in. Please try again.');
        return;
      }
      const optBody = (await optRes.json()) as {
        data: PublicKeyCredentialRequestOptionsJSON;
      };
      signal.throwIfAborted();
      const cancel = () => WebAuthnAbortService.cancelCeremony();
      signal.addEventListener('abort', cancel, { once: true });
      const assertion = await startAuthentication({
        optionsJSON: optBody.data,
      }).finally(() => signal.removeEventListener('abort', cancel));
      signal.throwIfAborted();
      const verifyRes = await fetch(
        `${apiBase}/api/portal/webauthn/login/verify`,
        {
          method: 'POST',
          credentials: 'include',
          signal,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(assertion),
        },
      );
      if (!verifyRes.ok) {
        errorMsg.set(
          verifyRes.status === 404
            ? 'Choose a customer passkey. For a business or owner account, use the matching sign-in below.'
            : 'That passkey could not be verified. Try signing in again.',
        );
        return;
      }
      const result = (await verifyRes.json()) as {
        data?: { consumer?: { id?: string } };
      };
      if (!result.data?.consumer?.id) {
        errorMsg.set(
          'Could not confirm your customer account. Try signing in again.',
        );
        return;
      }
      if (!signal.aborted)
        await deps.router.navigate('/portal', { replace: true });
    } catch (err) {
      if (signal.aborted) return;
      errorMsg.set(
        err instanceof Error && err.name === 'NotAllowedError'
          ? 'No customer passkey was selected. Try the device where you saved it.'
          : 'Could not complete passkey sign-in. Please try again.',
      );
    } finally {
      if (!signal.aborted) {
        busy.set(false);
        noticeMsg.set(null);
      }
    }
  }

  if (
    typeof window !== 'undefined' &&
    new URLSearchParams(window.location.search).has('token')
  ) {
    const current = new URL(window.location.href);
    current.searchParams.delete('token');
    window.history.replaceState(window.history.state, '', current);
    noticeMsg.set(
      'Email sign-in links are no longer used here. Use your customer passkey.',
    );
  }

  return {
    element: root,
    dispose: () => {
      lifetime.abort();
      for (const fn of cleanups) fn();
    },
  };
}
