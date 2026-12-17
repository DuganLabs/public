export const UNSUB_TTL_DAYS_DEFAULT = 90;

export function listUnsubscribeHeaders(url) {
  if (typeof url !== 'string' || !url.startsWith('https://')) {
    throw new Error('unsubscribe url must be https');
  }
  if (/[\s<>\u0000-\u001f\u007f]/.test(url)) throw new Error('unsubscribe url must be https');
  return {
    'List-Unsubscribe': '<' + url + '>',
    'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click'
  };
}

export function isOneClickBody(text) {
  if (typeof text !== 'string' || text.length === 0) return false;
  try {
    const params = new URLSearchParams(text);
    return params.get('List-Unsubscribe') === 'One-Click';
  } catch {
    return false;
  }
}

export function guardMailer(mailer, isSuppressed) {
  if (!mailer || typeof mailer.send !== 'function') {
    throw new TypeError('mailer must have a send method');
  }
  if (typeof isSuppressed !== 'function') {
    throw new TypeError('isSuppressed must be a function');
  }

  return {
    async send(message) {
      let suppressed;
      try { suppressed = await isSuppressed(message.to); } catch { return { success: false, error: 'suppression-check-failed' }; }
      if (suppressed !== false) return { success: false, error: 'suppressed' }; // only an explicit false lets mail through
      return mailer.send(message);
    }
  };
}

export const MAIL_EVENT_TYPES = Object.freeze(['hard_bounce', 'soft_bounce', 'complaint']);

export function normalizeMailEvent(raw) {
  if (!raw || typeof raw !== 'object') return null;

  const emailRegex = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;
  const email = typeof raw.email === 'string' ? raw.email.trim().toLowerCase() : '';

  if (!emailRegex.test(email) || email.length > 254) {
    return null;
  }

  let type = null;
  if (raw.type === 'hard_bounce' || raw.type === 'soft_bounce' || raw.type === 'complaint') {
    type = raw.type;
  } else if (raw.type === 'spam_complaint') {
    type = 'complaint';
  } else if (raw.type === 'bounce') {
    const bt = raw.bounceType;
    if (bt === 'hard' || bt === 'permanent') {
      type = 'hard_bounce';
    } else if (bt === 'soft' || bt === 'transient') {
      type = 'soft_bounce';
    } else {
      return null;
    }
  }

  if (!type) return null;

  let at;
  try {
    at = raw.at ? new Date(raw.at).toISOString() : new Date().toISOString();
  } catch {
    at = new Date().toISOString();
  }

  return { type, email, at };
}

/**
 * Map one Cloudflare Email Sending event (Queues event subscription, T35 / greenput F30) to the
 * { type, email, at } shape reportMailEvent posts. Anything that is not a bounce or complaint returns null.
 * - message.complained -> complaint
 * - message.bounced with bounce.type hard -> hard_bounce; with bounce.type soft (retries exhausted) -> soft_bounce
 * - message.deferred is not counted: delivery is still being retried, and the terminal message.bounced follows.
 * Events already in the normalized shape pass through normalizeMailEvent.
 */
export function fromProviderMailEvent(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const type = typeof raw.type === 'string' ? raw.type : '';
  if (!type.startsWith('cf.email.sending.')) return normalizeMailEvent(raw);
  const p = raw.payload && typeof raw.payload === 'object' ? raw.payload : {};
  const at = raw.metadata?.eventTimestamp;
  const email = p.recipient;
  if (type === 'cf.email.sending.message.complained') return normalizeMailEvent({ type: 'complaint', email, at });
  if (type === 'cf.email.sending.message.bounced') {
    const bt = p.bounce?.type;
    if (bt === 'hard') return normalizeMailEvent({ type: 'hard_bounce', email, at });
    if (bt === 'soft') return normalizeMailEvent({ type: 'soft_bounce', email, at });
  }
  return null;
}

export async function reportMailEvent(env, raw) {
  const normalized = normalizeMailEvent(raw);
  if (!normalized) {
    return { ok: false, error: 'invalid-event' };
  }

  if (!env.LEADS || typeof env.LEADS.fetch !== 'function') {
    return { ok: false, error: 'no-leads-binding' };
  }

  try {
    const response = await env.LEADS.fetch('https://leads.internal/mail-event', {
      method: 'POST',
      headers: env.MAIL_EVENTS_SECRET
        ? { 'content-type': 'application/json', authorization: 'Bearer ' + env.MAIL_EVENTS_SECRET }
        : { 'content-type': 'application/json' },
      body: JSON.stringify(normalized)
    });
    return { ok: response.ok, status: response.status };
  } catch (err) {
    return { ok: false, error: 'unreachable' };
  }
}
