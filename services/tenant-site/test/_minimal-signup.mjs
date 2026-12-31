import leads from '../../leads/src/index.js';
import tenant from '../src/index.js';

// Exercise the reviewed, data-only site's rendered form and both real Workers.
// Only the challenge endpoint and outbound delivery are local test adapters.
export async function minimalSignup(x, site) {
  const origin = 'https://' + site.domain;
  const email = 'reader@example.org';
  const inbox = [];
  const key = 'isolated-widget';
  const challenge = crypto.randomUUID();
  const leadEnv = {
    DB: x.catalog.DB,
    BOOKING_LINK_SECRET: crypto.randomUUID(),
    TURNSTILE_SECRETS: JSON.stringify({ [key]: challenge }),
  };
  const env = {
    ...x.owner,
    LEADS: { fetch: (url, init) => leads.fetch(new Request(url, init), leadEnv, { waitUntil() {} }) },
    TURNSTILE_SITE_KEY: key,
    MAIL_SENDING: 'on',
    EMAIL_FROM: 'fixture@example.org',
    EMAIL: { async send(message) { inbox.push(message); return { messageId: 'fixture-mail' }; } },
  };
  const read = (path, fields) => tenant.fetch(new Request(origin + path,
    fields ? { method: 'POST', body: new URLSearchParams(fields) } : {}), env);
  const rows = () => x.catalog.db.prepare('SELECT source,status FROM leads WHERE email=?').all(email);
  const requests = [];
  const verify = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';
  const original = globalThis.fetch;
  try {
    globalThis.fetch = async (url, { method, body } = {}) => {
      requests.push(String(url));
      if (String(url) !== verify) throw new Error('Unexpected external request');
      return Response.json({ success: method === 'POST' && body.get('secret') === challenge &&
        body.get('response') === 'fixture-response', hostname: site.domain });
    };
    const home = await (await read('/')).text();
    const form = home.match(/<form id="lead"[^]*?<\/form>/)?.[0];
    expect(form).toContain('action="/api/lead"');
    expect(form).toContain('data-sitekey="' + key + '"');
    expect(form).toContain('name="email"');
    expect(form).toContain('name="consent"');
    expect(form).not.toMatch(/ checked|name="(?:phone|service|zip)"/);
    const consent_version = form.match(/name="consent_version" value="([^"]+)"/)[1];
    const fields = { email, consent_version, 'cf-turnstile-response': 'fixture-response' };
    const unchecked = await read('/api/lead', fields);
    expect(unchecked.headers.get('location')).toContain('error=consent');
    expect(rows()).toEqual([]);
    expect(inbox).toHaveLength(0);
    const result = await read('/api/lead', { ...fields, consent: '1' });
    expect(result.status).toBe(303);
    expect(result.headers.get('location')).toBe(origin + '/verify');
    const pending = await read('/verify');
    expect(pending.status).toBe(200);
    expect(pending.headers.get('cache-control')).toContain('no-store');
    const screen = await pending.text();
    expect(screen).toContain('6-digit code');
    expect(screen).toContain('name="code"');
    expect(screen).not.toContain(email);
    expect(rows()).toEqual([{ source: site.slug, status: 'pending' }]);
    expect(inbox).toHaveLength(1);
    const [message] = inbox;
    expect(message.to).toBe(email);
    const link = new URL(message.text.match(/https:\/\/[^\s/]+\/confirm\/[\w.-]+/)[0]);
    expect(link.origin).toBe(origin);
    expect((await read(link.pathname)).status).toBe(200);
    expect(rows()[0].status).toBe('pending');
    const confirmation = await read(link.pathname, {});
    expect(confirmation.status).toBe(200);
    expect(await confirmation.text()).toContain('email address is confirmed');
    expect(rows()).toEqual([{ source: site.slug, status: 'confirmed' }]);
    const withdrawal = new URL(message.headers['List-Unsubscribe'].slice(1, -1));
    expect(withdrawal.origin).toBe(origin);
    expect(message.headers['List-Unsubscribe-Post']).toBe('List-Unsubscribe=One-Click');
    expect((await read(withdrawal.pathname)).status).toBe(200);
    expect(rows()[0].status).toBe('confirmed');
    expect((await read(withdrawal.pathname, { 'List-Unsubscribe': 'One-Click' })).status).toBe(200);
    expect(rows()).toEqual([{ source: site.slug, status: 'unsubscribed' }]);
    const ledger = x.catalog.db.prepare(`
      SELECT e.event,e.consent_version,e.checkbox,e.turnstile,c.text FROM consent_events e
      LEFT JOIN consent_texts c ON c.text_hash=e.text_hash
      WHERE e.source=? ORDER BY e.id
    `).all(site.slug);
    expect(ledger.map(row => row.event)).toEqual(['submit', 'request', 'confirm', 'unsubscribe']);
    expect(ledger[0]).toMatchObject({ consent_version, checkbox: 1, turnstile: 'pass' });
    const visible = form.replace(/<[^>]*>/g, '').replace(/\s+/g, ' ');
    expect(visible).toContain(ledger[0].text);
    expect(inbox).toHaveLength(1);
    expect(requests).toEqual([verify]);
  } finally {
    globalThis.fetch = original;
  }
}
