import type { PlatformDeps } from '../../deps.js';
import { el } from '../../lib/dom.js';
import { field } from '../shared/field.js';

type Receipt = {
  state: 'ready' | 'accepted' | 'closed' | 'verified' | 'unavailable';
  receipt: string;
  email: string;
  expiresAt?: string;
};

export async function ownerVerification(
  deps: PlatformDeps,
  current: () => boolean,
  reload: () => Promise<void>,
) {
  const post = (input: Record<string, string>) =>
    deps.api.post<{ data: Receipt }>(
      '/api/auth/email/owner-verification',
      input,
    );
  const result = await post({ action: 'status' }).catch(() => null);
  if (!current() || !result || result.data.state === 'unavailable') return null;
  const { email, receipt } = result.data;
  const status = el('p', { role: 'status' });
  const button = el(
    'button',
    { type: 'submit', 'data-bn-button': '' },
    'Send verification code',
  );
  const input = el('input', {
    'data-bn-input': '',
    required: true,
    autocomplete: 'one-time-code',
    autocapitalize: 'none',
    spellcheck: 'false',
    maxlength: '12',
    pattern: '[a-fA-F0-9]{12}',
  });
  const form = el('form', {
    'aria-label': 'Verify owner email',
    method: 'post',
  });
  const section = el(
    'section',
    { 'data-bn-card': '' },
    el('h3', {}, 'Verify owner email'),
    el('p', {}, 'Account email · ' + email),
    status,
    form,
  );
  let state: Receipt['state'] = result.data.state;
  function show(data: Receipt) {
    state = data.state;
    form.replaceChildren();
    if (state === 'ready') {
      status.textContent =
        'Request one code for this address. Verification does not grant access to a site.';
      form.append(button);
    } else if (state === 'accepted' && data.expiresAt) {
      status.textContent =
        'Email accepted for delivery. Check your inbox. The code expires at ' +
        new Date(data.expiresAt).toLocaleTimeString() +
        '.';
      button.textContent = 'Verify email';
      form.append(field('12-character code (required)', input), button);
    } else {
      status.textContent =
        'This request is closed. Check again or ask the platform operator to review delivery.';
    }
  }
  show(result.data);
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!current() || button.disabled || !form.contains(button)) return;
    button.disabled = true;
    const confirm = state === 'accepted';
    status.textContent = confirm ? 'Checking code…' : 'Requesting code…';
    try {
      const { data } = await post(
        confirm
          ? { action: 'confirm', receipt, code: input.value.toLowerCase() }
          : { action: 'request', receipt },
      );
      if (!current()) return;
      if (data.state === 'verified') {
        input.value = '';
        await reload();
        return;
      }
      show(data);
      if (data.state === 'accepted') input.focus();
    } catch {
      if (current())
        status.textContent = confirm
          ? 'Code not accepted. Check the code and expiry. After five attempts, request a new review.'
          : 'Delivery could not be confirmed. Check the request status before continuing.';
    } finally {
      button.disabled = false;
    }
  });
  return section;
}
