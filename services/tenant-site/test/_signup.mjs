// Exercise both real Workers and the production migrations. There is no network
// access or sender here. Only Turnstile, the D1 boundary and delivery are local.
import '../../leads/test/_ts.mjs';
import assert from 'node:assert/strict';
import { d1 } from '../../leads/test/_d1.mjs';
import leads from '../../leads/src/index.js';
import { createTenantSiteWorker } from '../src/index.js';
import { memoryMailer, memoryTenantConfigStore, TURNSTILE_WIDGETS } from '@duganlabs/greenput';
import { loadAllDomainConfigs } from '../../../tools/greenput/seed-all-domains.mjs';

export const email = 'visitor@example.com';
export function fixture(t) {
  const { db, DB } = d1();
  t.after(() => db.close());
  const entries = loadAllDomainConfigs().map((cfg, i) => ({ ...cfg, tenantId: i + 1 }));
  const store = memoryTenantConfigStore(entries);
  const mailer = memoryMailer();
  const site = createTenantSiteWorker({ store, mailer });
  const keys = Object.keys(TURNSTILE_WIDGETS);
  const env = {
    DB, BOOKING_LINK_SECRET: crypto.randomUUID(),
    TURNSTILE_SECRETS: JSON.stringify(Object.fromEntries(keys.map((key, i) => [key, 'widget-' + i]))),
  };
  t.mock.method(globalThis, 'fetch', async (url, { body }) => {
    assert.equal(String(url), 'https://challenges.cloudflare.com/turnstile/v0/siteverify');
    return Response.json({ success: body.get('secret') === body.get('response') });
  });
  const LEADS = { fetch: (url, init) => leads.fetch(new Request(url, init), env, { waitUntil() {} }) };
  const siteEnv = { LEADS, TURNSTILE_SITE_KEY: keys[0] };
  const dispatch = (req) => site.fetch(req, siteEnv);
  const request = (source, path = '/', fields) => dispatch(
    new Request('https://' + source + '.com' + path, fields ? {
      method: 'POST', body: new URLSearchParams(fields),
    } : {}),
  );
  const signup = (source, extra = {}) => request(source, '/api/lead', {
    // Use the widget selected for this tenant even though env always has the first widget.
    'cf-turnstile-response': 'widget-' + keys.findIndex((key) => TURNSTILE_WIDGETS[key].includes(source + '.com')),
    source: 'spoofed', consent_version: 'spoofed', consent: 'yes', email, ...extra,
  });
  const lookup = (source) => db.prepare('SELECT * FROM leads WHERE source = ?').get(source);
  return { db, env, siteEnv, LEADS, mailer, request, signup, lookup, entries, dispatch, store };
}
