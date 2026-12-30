/**
 * `/login` — passkey-only sign-in.
 *
 *   - On mount: kick off conditional mediation so saved passkeys appear
 *     in the browser autofill dropdown.
 *   - "Sign in with passkey" button: explicit modal credential picker.
 *   - Errors from the auth store render inline — and say what actually
 *     happened.
 *
 * That last part used to be one sentence for every failure: "We couldn't
 * start passkey sign-in. Check your connection and try again." It was wrong
 * more often than it was right. The most damaging case was the rate limit:
 * this route fires login/options on every mount, `authRateLimit` allows five
 * requests a minute per IP across all of /api/auth/*, and a contractor who
 * cannot get in reloads — which is the one action guaranteed to keep them
 * locked out, and is exactly what that copy told them to do.
 *
 * `deps.auth.errorKind()` carries the classification now; this route owns the
 * sentence for each kind and nothing else.
 */

import { effect } from '@basenative/runtime';

import type { AuthErrorKind } from '@basenative/auth-webauthn';
import type { PlatformDeps } from '../../deps.js';
import { adoptSheet } from '../../styles/sheet.js';
import { el, on, type Cleanup } from '../../lib/dom.js';
import { AUTH_CARD_SHEET, buildAuthCard } from '../shared/auth-card.js';
import businessPreview from '../shared/business-preview.webp';
import type { RouteView } from '../types.js';

/**
 * One true sentence per failure, each ending in the action that actually
 * helps. Exported so the mapping can be tested as data rather than by
 * scraping the rendered banner.
 */
export const LOGIN_MESSAGES: Record<AuthErrorKind, string> = {
  // NOT "reloading this page counts as another attempt". It did when
  // login/options shared the 5-a-minute credential bucket; #122 moved it onto
  // the general 60-a-minute one, because fetching the options is not a
  // submission and /login fires it on every mount. Verified: the auth bucket
  // fully spent, login/options still 200. Telling a locked-out contractor not
  // to reload is telling them not to do the one harmless thing.
  'rate-limited':
    'Too many sign-in attempts from this network. Wait a minute, then try again — or use the recovery link below if you cannot wait.',
  offline: "We couldn't reach Greenput. Check your connection and try again.",
  'wrong-origin':
    'Passkey sign-in is unavailable here. Use your original business portal address to sign in.',
  'no-credential':
    'This passkey did not match a business account. Choose your business passkey or switch to the customer or owner sign-in below.',
  cancelled:
    'Sign-in was cancelled or no business passkey was available. Try again with the device where you saved it.',
  'no-prompt':
    'The passkey request timed out. Try again or use the device where you saved your business passkey.',
  unsupported:
    'This browser cannot use passkeys. Try a recent Chrome, Safari, Edge or Firefox — or recover your account below.',
  server: 'Something went wrong on our side. Try again in a moment.',
  unknown: "Sign-in didn't work. Try again, or recover your account below.",
};

export function renderLoginRoute(deps: PlatformDeps): RouteView {
  adoptSheet(AUTH_CARD_SHEET);

  const { root, card } = buildAuthCard({
    heading: 'Business portal',
    illustration: {
      src: businessPreview,
      caption: 'Your day at a glance.',
    },
    lede: 'Sign in with your passkey. On a Mac, choose your saved GreenPut passkey in Passwords.',
    testId: 'login',
  });

  const usernameHint = el(
    'p',
    { id: 'login-passkey-hint', 'data-bn-secondary': '' },
    'Optional. Use autofill to find your business passkey.',
  );

  const usernameInput = el('input', {
    id: 'username',
    name: 'username',
    type: 'email',
    autocomplete: 'username webauthn',

    'aria-describedby': 'login-passkey-hint',
    placeholder: 'you@company.com',
    'data-bn-input': '',
    'data-testid': 'login-username',
  }) as HTMLInputElement;

  const usernameField = el(
    'label',
    { for: 'username', 'data-bn-field': '' },
    'Business email',
    usernameInput,
  );

  const button = el(
    'button',
    {
      type: 'button',
      'data-bn-button': '',
      'data-bn-variant': 'primary',
      'data-testid': 'login-passkey-button',
    },
    'Sign in with passkey',
  );

  const passkeyForm = el(
    'form',
    { 'data-bn-auth-actions': '', 'data-testid': 'login-passkey-form' },
    usernameField,
    usernameHint,
    button,
  );

  const deviceHelp = el(
    'details',
    { 'data-testid': 'login-device-help' },
    el('summary', { 'data-bn-notice': '' }, 'Using a new device?'),
    el(
      'div',
      { 'data-bn-auth-step': '' },
      el(
        'p',
        {},
        'Missing a saved passkey? Check that your password manager is syncing. For Apple Passwords, check that Passwords & Keychain sync is on for the same Apple Account on both devices.',
      ),
      el(
        'p',
        {},
        'Passkey only on your phone? Turn on Bluetooth on both devices. In the passkey prompt, choose another device. Scan the computer’s QR code with your phone and approve.',
      ),
      el(
        'p',
        {},
        'To save a passkey on this computer, sign in and go to Settings → Security → Add a passkey.',
      ),
    ),
  );

  const errorBanner = el('output', {
    'data-bn-error': '',
    role: 'alert',
    'data-testid': 'login-error',
    hidden: true,
  });

  // Waiting for a passkey prompt is the one slow moment on this screen, and
  // the button's own label change is not announced. This is.
  const liveStatus = el('p', {
    'data-bn-sr-only': '',
    role: 'status',
    'aria-live': 'polite',
  });

  const footer = el(
    'footer',
    { 'data-bn-auth-footer': '' },
    el(
      'a',
      { href: '/recover', 'data-testid': 'login-recover-link' },
      "Can't use your passkey?",
    ),
    el(
      'p',
      {},
      'Access is by invitation only. New team members can use their invitation link.',
    ),
    el(
      'nav',
      { 'aria-label': 'Other portals', 'data-bn-portal-links': '' },
      el(
        'a',
        { href: '/portal/login', 'data-testid': 'login-consumer-link' },
        'Customer portal',
      ),
      el('a', { href: 'https://private.greenput.com/' }, 'Owner sign in'),
    ),
  );

  card.append(errorBanner, liveStatus, passkeyForm, deviceHelp, footer);

  const cleanups: Cleanup[] = [];

  cleanups.push(
    effect(() => {
      const message = deps.auth.error();
      const kind = deps.auth.errorKind();
      if (message) {
        // Transport messages can contain identifiers. Show just the classification.
        const when = deps.auth.verificationFailure();
        errorBanner.textContent =
          when && kind === 'server'
            ? 'GreenPut couldn’t verify your passkey. Try again. If this continues, tell support it happened at ' +
              when +
              '.'
            : LOGIN_MESSAGES[kind ?? 'unknown'];
        errorBanner.removeAttribute('hidden');
      } else {
        errorBanner.textContent = '';
        errorBanner.setAttribute('hidden', '');
      }
    }).dispose,
  );

  cleanups.push(
    effect(() => {
      const busy = deps.auth.loading();
      if (busy) {
        button.setAttribute('data-bn-busy', '');
        button.setAttribute('disabled', '');
        button.setAttribute('aria-busy', 'true');
        button.textContent = 'Signing in…';
        liveStatus.textContent = 'Waiting for your passkey…';
      } else {
        button.removeAttribute('data-bn-busy');
        button.removeAttribute('disabled');
        button.removeAttribute('aria-busy');
        button.textContent = 'Sign in with passkey';
        liveStatus.textContent = '';
      }
    }).dispose,
  );

  cleanups.push(
    on(button, 'click', () => {
      void deps.auth.loginWithPasskey();
    }),
    on(passkeyForm, 'submit', (event) => {
      event.preventDefault();
      void deps.auth.loginWithPasskey();
    }),
  );

  void deps.auth.startConditionalPasskey();

  return {
    element: root,
    dispose: () => {
      deps.auth.abortConditionalPasskey();
      deps.auth.clearError();
      for (const fn of cleanups) fn();
    },
  };
}
