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
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(normalized)
    });
    return { ok: response.ok, status: response.status };
  } catch (err) {
    return { ok: false, error: 'unreachable' };
  }
}
