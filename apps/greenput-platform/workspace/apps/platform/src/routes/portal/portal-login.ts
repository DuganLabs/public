/** Existing customers use a passkey. New access requires an invitation. */

import { effect, signal } from '@basenative/runtime';
import { resolveGreenPutApiBase } from '@basenative/fetch';
import {
  customerPasskeyError,
  customerPasskeyGuidance,
} from './customer-passkey.js';
import {
  browserSupportsWebAuthn,
  startAuthentication,
  WebAuthnAbortService,
} from '@simplewebauthn/browser';
import type { PublicKeyCredentialRequestOptionsJSON } from '@simplewebauthn/types';
import type { PlatformDeps } from '../../deps.js';
import { adoptSheet } from '../../styles/sheet.js';
import { el, on, type Cleanup } from '../../lib/dom.js';
import { AUTH_CARD_SHEET, buildAuthCard } from '../shared/auth-card.js';
import customerPreview from '../shared/customer-preview.webp';
import type { RouteView } from '../types.js';

export function renderPortalLoginRoute(deps: PlatformDeps): RouteView {
  adoptSheet(AUTH_CARD_SHEET);

  const apiBase = resolveGreenPutApiBase();
  const busy = signal(false);
  const errorMsg = signal<string | null>(null);
  const noticeMsg = signal<string | null>(null);
  const lifetime = new AbortController();
  const cleanups: Cleanup[] = [];

  const { root, card } = buildAuthCard({
    heading: 'Customer portal',
    illustration: {
      src: customerPreview,
      caption: 'Your visit at a glance.',
    },
    lede: 'Sign in with your customer passkey to see jobs, estimates and invoices.',
    testId: 'portal-login',
  });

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
      'data-bn-auth-step': '',
      'data-testid': 'portal-signin-panel',
    },
    passkeyForm,
    el(
      'p',
      { 'data-bn-secondary': '' },
      'Access is by invitation only. On a device where you’re signed in, choose Enroll Passkey in the customer portal.',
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

  card.append(errorBanner, noticeBox, signinPanel, footer);

  cleanups.push(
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
      const loading = busy();
      passkeyForm.setAttribute('aria-busy', String(loading));
      passkeyBtn.disabled = loading;
    }).dispose,
    on(passkeyForm, 'submit', (event) => {
      event.preventDefault();
      void handlePasskeyLogin();
    }),
  );

  async function reportPasskeyFailure(response: Response, fallback: string) {
    const failure = await customerPasskeyError(response);
    if (lifetime.signal.aborted) return;
    errorMsg.set(customerPasskeyGuidance(failure, fallback));
  }

  async function handlePasskeyLogin(): Promise<void> {
    if (lifetime.signal.aborted || busy.peek()) return;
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
        await reportPasskeyFailure(
          optRes,
          'Could not start passkey sign-in. Please try again.',
        );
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
        await reportPasskeyFailure(
          verifyRes,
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
