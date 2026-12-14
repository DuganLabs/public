// GreenPut tenant routes on top of the BaseNative site (ADR 0008, P3): lead
// intake (/api/lead, also the email subscribe on plain coming-soon sites), the
// owner-only private lead form, pilot booking links, the Stripe billing webhook
// proxy, hub stats and the leads view. Every one talks to dl-leads only through
// the LEADS service binding, with the exact requests the kit sent before P3.
import { bookingPage, leadFormPage, leadsView, message, ERRORS } from '@duganlabs/basenative/render';
import { baseSecurityHeaders, json } from '@duganlabs/basenative/headers';
import { requireOwner } from '@duganlabs/basenative/auth/access';
import { PRIVATE_FORM_PATH } from '@duganlabs/basenative/auth/gate';

const EMAIL = /^[^\s@<>()[\]\\,;:"]{1,64}@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+$/;

/** options.routes for createSite: public and private-host intake, booking, billing. */
export async function leadRoutes({ c, request, env, url, method, isRead, path, prefix, ownerHost, paths, nonce, home, page }) {
  // The owner host never takes public intake. A privateForm site takes it here only from the signed-in owner (checked below).
  if (ownerHost && !prefix && path === '/api/lead' && !(c.privateForm && method === 'POST')) return json({ ok: false, error: 'not-found' }, 404);
  if (c.privateForm && ownerHost && isRead && path === PRIVATE_FORM_PATH) {
    const who = await requireOwner(request, env);
    if (who.deny) {
      if (who.deny !== 'not-configured') return new Response(null, { status: 302, headers: { location: paths.login, 'cache-control': 'no-store', ...baseSecurityHeaders() } });
      return page(message(c, { nonce, title: 'Access denied', text: 'The private area is not configured on this deployment yet.', status: 'Forbidden', path, home }), 403, { cache: 'no-store' });
    }
    const state = { joined: url.searchParams.has('joined'), error: url.searchParams.get('error') };
    return page(leadFormPage(c, env, { nonce, state, email: who.email, paths }), 200, { allowTurnstile: true, cache: 'no-store' });
  }
  if (method === 'POST' && path === '/api/lead') {
    if (c.privateForm && ownerHost) {
      const who = await requireOwner(request, env);
      if (who.deny) return json({ ok: false, error: 'unauthorized', message: 'Sign in again to send a lead.' }, 401);
      return submitLead(c, request, env, PRIVATE_FORM_PATH);
    }
    if (c.form === false) return json({ ok: false, error: 'not-found' }, 404);
    // A privateForm site's apex takes the plain email signup; its pilot fields are owner-only.
    return submitLead(c, request, env, '/', c.privateForm ? null : c.leadForm);
  }
  if (c.leadForm && env.LEADS) {
    // Pilot booking links (signed in dl-leads) and the Stripe invoice webhook. GET only describes; POST acts,
    // so a mail scanner that prefetches the link cannot confirm, cancel or flag anything.
    const m = path.match(/^\/b\/([A-Za-z0-9_.-]{10,400})$/);
    if (m && (isRead || method === 'POST')) {
      const act = method === 'POST';
      const r = await env.LEADS.fetch('https://leads.internal/booking', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ token: m[1], act }) }).catch(() => null);
      const d = r ? await r.json().catch(() => null) : null;
      if (!d) return page(message(c, { nonce, title: 'Try again later', text: 'We could not reach the booking service.', status: 'Error', path, home }), 502, { cache: 'no-store' });
      return page(bookingPage(c, { nonce, path, home, token: m[1], act, d }), d.ok || act ? 200 : 404, { cache: 'no-store' });
    }
    if (method === 'POST' && path === '/api/stripe/webhook') {
      const r = await env.LEADS.fetch('https://leads.internal/stripe/webhook', { method: 'POST', headers: { 'stripe-signature': request.headers.get('stripe-signature') ?? '' }, body: await request.text() }).catch(() => null);
      return new Response(r ? await r.text() : '{"error":"unavailable"}', { status: r ? r.status : 502, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
    }
  }
  return undefined;
}

/** options.hubStats: lead counts for the owner hub. */
export async function hubStats({ c, env }) {
  const r = await env.LEADS.fetch(`https://leads.internal/leads?${new URLSearchParams({ source: c.leadsScope === 'all' ? '' : c.source, format: 'json' })}`);
  return r.ok ? (await r.json()).stats : { total: 0, last7: 0, last1: 0 };
}

/** options.ownerRoutes: the leads view and CSV export, behind the owner login. */
export async function ownerRoutes({ c, env, url, path, nonce, home, page, paths, who }) {
  if (path === '/app/leads' || path === '/app/leads.csv') {
    const scopeAll = c.leadsScope === 'all';
    const source = scopeAll ? url.searchParams.get('source') || '' : c.source;
    const q = url.searchParams.get('q') || '';
    const csv = path.endsWith('.csv');
  const r = await env.LEADS.fetch(`https://leads.internal/leads?${new URLSearchParams({ source, q, format: csv ? 'csv' : 'json' })}`);
    if (!r.ok) return page(message(c, { nonce, title: 'Leads unavailable', text: 'The leads service did not respond. Try again shortly.', status: 'Error', path, home }), 502, { cache: 'no-store' });
    if (csv) {
      const safeSource = (source || 'all').replace(/[^a-z0-9-]/gi, '').slice(0, 40) || 'all';
      return new Response(r.body, {
        headers: {
          'content-type': 'text/csv; charset=utf-8',
          'content-disposition': `attachment; filename="leads-${safeSource}.csv"`,
          'cache-control': 'no-store',
          ...baseSecurityHeaders(),
        },
      });
    }
    const data = await r.json();
    return page(leadsView(c, { nonce, data, email: who.email, source: scopeAll ? source : '', q, sources: data.sourceList ?? [], paths }), 200, { cache: 'no-store' });
  }
  return undefined;
}

export async function submitLead(c, request, env, back = '/', lf = c.leadForm) {
  const wantsJson = (request.headers.get('accept') ?? '').includes('application/json');
  const done = (ok, code) => {
    if (wantsJson) return json(ok ? { ok: true } : { ok: false, error: code, message: ERRORS[code] }, ok ? 200 : code === 'rate' ? 429 : 400);
    return Response.redirect(new URL(ok ? `${back}?joined=1` : `${back}?error=${code}#lead`, request.url).toString(), 303);
  };
  let form;
  try { form = await request.formData(); } catch { return done(false, 'email'); }
  const email = String(form.get('email') ?? '').trim().toLowerCase();
  if (!EMAIL.test(email) || email.length > 254) return done(false, 'email');
  if (form.get('consent') !== 'yes') return done(false, 'consent');
  const extra = {};
  if (lf) {
    // Required fields come from the site's own content.json; the browser cannot loosen them.
    const name = String(form.get('name') ?? '').trim().slice(0, 120);
    if (lf.fields.includes('name') && !name) return done(false, 'name');
    if (lf.fields.includes('phone')) {
      const d = String(form.get('phone') ?? '').replace(/\D/g, '');
      const ten = d.length === 11 && d[0] === '1' ? d.slice(1) : d;
      if (!/^[2-9]\d{9}$/.test(ten)) return done(false, 'phone');
      extra.phone = `+1${ten}`;
      // The consent version is the one this site's content.json shows; the posted value is only the checkbox.
      if (lf.smsConsent && form.get('sms_consent') === 'yes') { extra.smsConsent = true; extra.smsConsentVersion = lf.smsConsent.version; }
    }
    if (lf.fields.includes('service')) {
      const service = String(form.get('service') ?? '');
      if (!lf.services.includes(service)) return done(false, 'service');
      extra.service = service;
    }
    if (lf.fields.includes('zip')) {
      const zip = String(form.get('zip') ?? '').trim();
      if (!/^\d{5}$/.test(zip)) return done(false, 'zip');
      extra.zip = zip;
    }
  }
  const body = {
    ...extra,
    email,
    name: String(form.get('name') ?? '').trim().slice(0, 120) || null,
    interest: String(form.get('interest') ?? '').trim().slice(0, 280) || null,
    consentVersion: String(form.get('consent_version') ?? '').slice(0, 20),
    token: String(form.get('cf-turnstile-response') ?? ''),
    // Server-side facts. The browser cannot choose the source tag.
    source: c.source,
    siteKey: env.TURNSTILE_SITE_KEY ?? '',
    host: new URL(request.url).hostname,
    ip: request.headers.get('cf-connecting-ip') ?? '',
    ua: (request.headers.get('user-agent') ?? '').slice(0, 300),
  };
  let r;
  try {
    r = await env.LEADS.fetch('https://leads.internal/lead', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  } catch { return done(false, 'server'); }
  if (r.ok) return done(true);
  const { error } = await r.json().catch(() => ({ error: 'server' }));
  return done(false, ['verify', 'rate', 'email', 'consent', 'phone', 'zip'].includes(error) ? error : 'server');
}
