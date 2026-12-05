/**
 * Passkey login flow. Calls into @basenative/auth-webauthn/client.
 *
 * On success, redirects to the page the user was trying to reach (per the
 * `?next=` query param set by lib/auth-fetch.ts when a 401 redirected
 * them here), falling back to /app (the authenticated dashboard).
 *
 * BaseNative-flavored: the status line is driven by a signal + bindText.
 */
import { loginPasskey, isPasskeySupported } from '@basenative/auth-webauthn/client';
import { signal } from '@basenative/runtime';
import { bindText, bindAttr } from './lib/bind.js';
import { resolveNextPath } from './lib/auth-fetch.js';
import { withSubmitting } from './lib/forms.js';
import { describeAuthError } from './lib/auth-errors.js';

const status = signal<string>('');
const statusState = signal<'ok' | 'error' | null>(null);

bindText('login-status', status);
bindAttr('login-status', 'data-state', () => statusState() ?? null);

function setStatus(text: string, state: 'ok' | 'error' | null = null): void {
  status.set(text);
  statusState.set(state);
}

const form = document.getElementById('login-form');

if (!isPasskeySupported()) {
  setStatus('Passkeys are not supported in this browser.');
}

if (form instanceof HTMLFormElement) {
  const submit = form.querySelector<HTMLButtonElement>('#login-submit, button[type="submit"]');
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (!isPasskeySupported()) {
      setStatus('Passkeys are not supported in this browser.', 'error');
      return;
    }
    await withSubmitting(form, async () => {
      const data = new FormData(form);
      const handle = String(data.get('handle') ?? '')
        .trim()
        .toLowerCase();
      if (submit) {
        submit.setAttribute('aria-busy', 'true');
        submit.dataset.label = submit.dataset.label || submit.textContent || '';
        submit.textContent = 'Waiting for passkey…';
      }
      setStatus('Waiting for your passkey…');
      try {
        await loginPasskey(handle);
        if (submit) {
          submit.classList.add('is-ok');
          submit.textContent = 'Signed in';
        }
        setStatus('Signed in. Taking you through…', 'ok');
        const go = () => {
          window.location.href = resolveNextPath();
        };
        if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) go();
        else window.setTimeout(go, 400);
      } catch (err) {
        const raw = describeAuthError(err, 'Sign-in didn’t complete. Try again.');
        const human = /not found|not recognised|not recognized|unknown credential/i.test(raw)
          ? "That passkey isn't registered for this site."
          : /not allowed|abort|dismiss/i.test(raw)
            ? 'Passkey prompt was dismissed.'
            : raw;
        setStatus(human, 'error');
        if (submit) {
          submit.removeAttribute('aria-busy');
          submit.textContent = submit.dataset.label || 'Sign in with passkey';
        }
      }
    });
  });
}
