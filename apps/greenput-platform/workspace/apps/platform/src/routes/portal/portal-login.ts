/**
 * `/portal/login` — Consumer / Homeowner sign-in and account creation.
 *
 * Gives homeowners and service consumers a direct, accessible front door to
 * GreenPut without needing a contractor workspace:
 *   - Create a customer account connected to a service provider (`POST /api/portal/signup`)
 *   - Request a sign-in link for an existing customer account (`POST /api/portal/magic-link`)
 *   - Auto-verify magic-link tokens (`?token=...` -> `GET /api/portal/verify`)
 */

import { effect, signal } from '@basenative/runtime';
import { resolveGreenPutApiBase } from '@basenative/fetch';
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
    lede: 'Message your service provider, view estimates, and track your jobs.',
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
    'Returning customer',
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

  // ── Create customer account form ───────────────────────────────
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
    'Continue to Customer Portal',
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
      'Service provider',
      providerSelect,
    ),
    signupSubmit,
  );

  // ── Returning customer sign-in form ────────────────────────────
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
      'data-bn-variant': 'primary',
      'data-testid': 'portal-signin-submit',
    },
    'Send sign-in link',
  ) as HTMLButtonElement;

  const signinForm = el(
    'form',
    {
      'data-gp-portal-form': '',
      'data-testid': 'portal-signin-form',
      hidden: true,
    },
    el(
      'label',
      { for: 'portal-signin-email', 'data-bn-field': '' },
      'Email address',
      signinEmailInput,
    ),
    signinSubmit,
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

  card.append(tabList, errorBanner, noticeBox, signupForm, signinForm, footer);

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
        signinForm.setAttribute('hidden', '');
      } else {
        signupForm.setAttribute('hidden', '');
        signinForm.removeAttribute('hidden');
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
      if (list.length === 0) {
        providerSelect.append(
          el('option', { value: '' }, 'Default service provider'),
        );
        return;
      }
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
      // Non-fatal; fallback option remains selectable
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
        error?: { message?: string };
      };
      if (!res.ok) {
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
