// T22 (greenput F20): the real mailer, a Cloudflare Email Sending send_email binding. INERT by default.
// It is live only when ALL of these exist on the Worker: the EMAIL binding ([[send_email]] name = "EMAIL"), a valid
// EMAIL_FROM var (an address on a domain onboarded to Email Sending, e.g. notify.greenput.com) and MAIL_SENDING = "on".
// No API key is involved. Send logs (mail-log.js) carry status, counts and error codes only.
import { noopMailer } from './doi.js';
import { logMailEvent } from './mail-log.js';

const CTRL = /[\u0000-\u001f\u007f]/;
const ADDR = /^[^\s@<>"'(),;:\\]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i;
const FROM_NAME_MAX = 60;

const KINDS = Object.freeze(['transactional', 'commercial']);
const POSTAL_MAX = 200;
const esc = (v) => String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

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
export function bindingMailer(binding, { from, fromName, postalAddress, log } = {}) {
  if (typeof binding?.send !== 'function') throw new TypeError('bindingMailer: binding.send required');
  if (typeof from !== 'string' || !ADDR.test(from)) throw new TypeError('bindingMailer: from must be an email address');
  const name = clean(fromName) || 'GreenPut';
  // Postal address for CAN-SPAM footers (Doppler MAIL_POSTAL_ADDRESS). Empty means unset: commercial mail then fails closed.
  const postal = typeof postalAddress === 'string' ? postalAddress.replace(/\s+/g, ' ').trim() : '';
  // A value that starts with PLACEHOLDER (after trimming, case-sensitive) is a marked placeholder, not a real address: treated as missing.
  const postalOk = postal.length > 0 && postal.length <= POSTAL_MAX && !CTRL.test(postal) && !postal.startsWith('PLACEHOLDER');
  return Object.freeze({
    async send({ to, subject, text, html, headers, kind = 'transactional' } = {}) {
      // kind: 'transactional' (a verification code or similar, no marketing content) may send without a postal address.
      // 'commercial' (any marketing or promotional content) needs one and carries it in the footer; without it nothing is sent.
      if (!KINDS.includes(kind)) { logMailEvent({ event: 'mail-send', status: 'failed', code: 'invalid-kind', count: 0 }, log); return fail('mailer: invalid kind'); }
      if (kind === 'commercial' && !postalOk) { logMailEvent({ event: 'mail-send', status: 'failed', code: 'postal-address-missing', count: 0 }, log); return fail('mailer: postal-address-missing'); }
      if (typeof to !== 'string' || !ADDR.test(to)) return fail('mailer: invalid recipient');
      if (typeof subject !== 'string' || !subject || CTRL.test(subject)) return fail('mailer: invalid subject');
      if (typeof text !== 'string' || !text || typeof html !== 'string' || !html) return fail('mailer: needs both a text and an html part');
      const h = {};
      for (const [k, v] of Object.entries(headers ?? {})) {
        if (!/^[A-Za-z][A-Za-z0-9-]*$/.test(k) || typeof v !== 'string' || CTRL.test(v)) return fail('mailer: invalid header');
        h[k] = v;
      }
      try {
        const footText = kind === 'commercial' ? text + '\n\n--\n' + postal : text;
        const footHtml = kind === 'commercial' ? html + '<p style="font-size:12px;color:#555">' + esc(postal) + '</p>' : html;
        const r = await binding.send({ to, from: { email: from, name }, subject, text: footText, html: footHtml, ...(Object.keys(h).length ? { headers: h } : {}) });
        logMailEvent({ event: 'mail-send', status: 'sent', count: 1 }, log);
        return { success: true, messageId: r?.messageId };
      } catch (err) {
        const code = err && typeof err.code === 'string' && /^[A-Za-z0-9_.-]{1,64}$/.test(err.code) && !err.code.includes('@') ? err.code : '';
        logMailEvent({ event: 'mail-send', status: 'failed', code: code || 'send-failed', count: 0 }, log);
        return fail(code ? 'mailer: ' + code : 'mailer: send failed');
      }
    },
  });
}

/** The mailer for one request: the binding mailer when ready, else the fail-closed noopMailer. siteName becomes the From name. */
export function envMailer(env, siteName) {
  return mailerReady(env) ? bindingMailer(env.EMAIL, { from: env.EMAIL_FROM, fromName: siteName, postalAddress: env.MAIL_POSTAL_ADDRESS }) : noopMailer;
}
