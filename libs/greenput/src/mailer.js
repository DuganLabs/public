// T22 (greenput F20): the real mailer, a Cloudflare Email Sending send_email binding. INERT by default.
// It is live only when ALL of these exist on the Worker: the EMAIL binding ([[send_email]] name = "EMAIL"), a valid
// EMAIL_FROM var (an address on a domain onboarded to Email Sending, e.g. notify.greenput.com) and MAIL_SENDING = "on".
// Nothing in the repo declares them yet (that needs Workers Paid and a wrangler change), so every tenant keeps the
// fail-closed noopMailer. No API key is involved; no message body is ever logged.
import { noopMailer } from './doi.js';

const CTRL = /[\u0000-\u001f\u007f]/;
const ADDR = /^[^\s@<>"'(),;:\\]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i;
const FROM_NAME_MAX = 60;

const fail = (error) => ({ success: false, error });
const clean = (s) => String(s ?? '').replace(/[\u0000-\u001f\u007f"<>\\]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, FROM_NAME_MAX);

/** True when the Worker env has everything the sender needs and the switch is on. */
export function mailerReady(env) {
  return env?.MAIL_SENDING === 'on' && typeof env.EMAIL?.send === 'function' && typeof env.EMAIL_FROM === 'string' && ADDR.test(env.EMAIL_FROM);
}

/**
 * Wrap a send_email binding as a GreenPut mailer: send({ to, subject, text, html, headers? }) -> { success, error?, messageId? }.
 * Every message needs an HTML and a plain-text part (brief F20) and no control characters in to, subject or headers.
 */
export function bindingMailer(binding, { from, fromName }) {
  if (typeof binding?.send !== 'function') throw new TypeError('bindingMailer: binding.send required');
  if (typeof from !== 'string' || !ADDR.test(from)) throw new TypeError('bindingMailer: from must be an email address');
  const name = clean(fromName) || 'GreenPut';
  return Object.freeze({
    async send({ to, subject, text, html, headers } = {}) {
      if (typeof to !== 'string' || !ADDR.test(to)) return fail('mailer: invalid recipient');
      if (typeof subject !== 'string' || !subject || CTRL.test(subject)) return fail('mailer: invalid subject');
      if (typeof text !== 'string' || !text || typeof html !== 'string' || !html) return fail('mailer: needs both a text and an html part');
      const h = {};
      for (const [k, v] of Object.entries(headers ?? {})) {
        if (!/^[A-Za-z][A-Za-z0-9-]*$/.test(k) || typeof v !== 'string' || CTRL.test(v)) return fail('mailer: invalid header');
        h[k] = v;
      }
      try {
        const r = await binding.send({ to, from: { email: from, name }, subject, text, html, ...(Object.keys(h).length ? { headers: h } : {}) });
        return { success: true, messageId: r?.messageId };
      } catch (err) {
        const code = err && typeof err.code === 'string' && /^[A-Za-z0-9_.-]{1,64}$/.test(err.code) ? err.code : '';
        return fail(code ? 'mailer: ' + code : 'mailer: send failed');
      }
    },
  });
}

/** The mailer for one request: the binding mailer when ready, else the fail-closed noopMailer. siteName becomes the From name. */
export function envMailer(env, siteName) {
  return mailerReady(env) ? bindingMailer(env.EMAIL, { from: env.EMAIL_FROM, fromName: siteName }) : noopMailer;
}
