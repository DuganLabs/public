// GreenPut tenant routes on top of the BaseNative site (ADR 0008, P3): lead
// intake (/api/lead, also the email subscribe on plain coming-soon sites), the
// owner-only private lead form, pilot booking links, the Stripe billing webhook
// proxy, hub stats and the leads view. Every one talks to dl-leads only through
// the LEADS service binding, with the exact requests the kit sent before P3.
import { actionPage, bookingPage, codePage, leadFormPage, leadsView, message, ERRORS } from '@duganlabs/basenative/render';
import { baseSecurityHeaders, json } from '@duganlabs/basenative/headers';
import { requireOwner } from '@duganlabs/basenative/auth/access';
import { PRIVATE_FORM_PATH } from '@duganlabs/basenative/auth/gate';
import { normalizePhoneNumber } from '@duganlabs/basenative/phone-input';
import { resolveDoubleOptIn, verificationCodeEmail, noopMailer } from './doi.js';
import { CONSENT_VERSION, renderedConsent } from './consent.js';
import { CMP_COOKIE_NAME, CMP_BANNER_VERSION, parseConsentCookie } from './cmp.js';
import { detectGpc } from './consent-mode.js';

// greenput T15 / F13: sale/share opt-out facts for a lead submit, derived on the server from the request only:
// the Sec-GPC: 1 header and the first-party state-only dl_consent cookie written by the shared CMP. The browser
// cannot set these in the form body. dl-leads also checks the F14 sale/share preference for the address.
function saleShareFacts(request) {
  const gpc = detectGpc({ headers: request.headers });
  const choice = parseConsentCookie(request.headers.get('cookie') ?? '', { cookieName: CMP_COOKIE_NAME, version: CMP_BANNER_VERSION, gpc });
  const cookieOptOut = choice !== null && (choice.categories.advertising === false || choice.categories.personalization === false);
  return { gpc: Boolean(gpc), cmpDecided: choice !== null, saleShareOptOut: Boolean(gpc || cookieOptOut) };
}
import { guardMailer, isOneClickBody } from './unsubscribe.js';
import { greenPutWelcomeEmail, usablePostalAddress, verificationEmail } from './email-template.js';
import { logMailEvent, mailErrorCode } from './mail-log.js';

const EMAIL = /^[^\s@<>()[\]\\,;:"]{1,64}@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+$/;

/** options.routes for createSite: public and private-host intake, booking, billing. */
export async function leadRoutes({ c, request, env, url, method, isRead, path, prefix, ownerHost, paths, nonce, home, page, mailer = noopMailer }) {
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
    return submitLead(c, request, env, '/', c.privateForm ? null : c.leadForm, mailer);
  }
  // Double opt-in confirmation (T21). GET only describes; POST confirms or asks for a new link, so a mail scanner that
  // prefetches the link cannot confirm anyone. The token is signed and single-use in dl-leads.
  const doi = resolveDoubleOptIn(c.signup);
  const cm = doi.enabled && !ownerHost && env.LEADS ? path.match(/^\/confirm\/([A-Za-z0-9_.-]{10,400})(\/resend)?$/) : null;
  const um = doi.enabled && !ownerHost && env.LEADS ? path.match(/^\/unsubscribe\/([A-Za-z0-9_.-]{10,400})(\/resubscribe)?$/) : null;
  if (um?.[2] && c.signup?.unsubscribeOnly === true) return json({ error: 'not-found' }, 404);
  if (doi.enabled && !ownerHost && env.LEADS && path === '/verify' && (isRead || method === 'POST')) return verifyRoute({ c, request, env, doi, isRead, nonce, path, home, page, mailer });
  if (um && (isRead ? !um[2] : method === 'POST')) return unsubscribeRoute({ c, request, env, doi, token: um[1], resubscribe: !!um[2], act: !isRead, mailer, nonce, path, home, page });
  if (cm && (isRead ? !cm[2] : method === 'POST')) return confirmRoute({ c, request, env, doi, token: cm[1], resend: !!cm[2], act: !isRead, mailer, nonce, path, home, page });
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

const doiPayload = (doi) => ({ ttlDays: doi.ttlDays, resendMinSeconds: doi.resendMinSeconds, maxSendsPerAddress: doi.maxSendsPerAddress, unsubscribeTtlDays: doi.unsubscribeTtlDays });

// Consent to updates never creates an identity, grants access or opts into another tenant.
// Use the current policy on the verifying host, even if the sender's policy has changed.
function confirmationText(c) {
  // Confirming the address does not lift a previous withdrawal or guarantee delivery.
  const updates = `Your email address is confirmed for ${c.name}. Existing email preferences and delivery restrictions still apply. Unsubscribe anytime. `;
  const account = 'An optional GreenPut account is designed to help you manage your data, permissions and subscriptions. ';
  const policy = c.registration === 'open'
    ? `You can register separately for ${c.name}.`
    : c.registration === 'invite-only'
      ? `${c.name} accounts require an invitation.`
      : `Account registration for ${c.name} is not yet available.`;
  return updates + account + policy;
}

// Only successful verification may lead into the separately authenticated
// enrollment flow. No email, code, invite or session crosses in the URL.
function enrollmentLinks(c, env) {
  if (env?.GREENPUT_ENROLLMENT !== 'true') return [];
  if (c.domain === 'basenative.com' && c.source === 'basenative' && c.registration === 'invite-only')
    return [{ href: 'https://account.greenput.com/join/basenative', label: 'Use a BaseNative invitation' }];
  if (c.domain === 't4bs.com' && c.source === 't4bs' && c.registration === 'invite-only')
    return [{ href: 'https://account.greenput.com/join/t4bs', label: 'Use a T4BS invitation' }];
  return [];
}

const CONFIRM_PAGES = {
  confirmed: { title: "You're confirmed", text: confirmationText, status: 200 },
  expired: { title: 'This link has expired', text: () => 'Confirmation links work for a limited time. Ask for a new one below.', status: 410, resend: true },
  used: { title: 'This link was already used', text: () => 'It has been used, or a newer link replaced it. Ask for a new one below if you still need to confirm.', status: 409, resend: true },
  invalid: { title: 'Link not valid', text: () => 'This link is not valid. Sign up again from the home page.', status: 404 },
  rate: { title: 'Please wait a bit', text: () => 'We sent a link recently. Check your inbox, or try again in a few minutes.', status: 429 },
  sent: { title: 'Check your inbox', text: () => 'If this address still needs confirming, a new link is on its way.', status: 200 },
  ready: { title: 'Confirm your email', text: (c) => 'Press the button to confirm that ' + c.name + ' may email you.', status: 200, confirm: true },
};

/** The confirm page, the confirm action and the rate-limited "Send a new link" action. Same answer for every address. */
async function confirmRoute({ c, request, env, doi, token, resend, act, mailer, nonce, path, home, page }) {
  const send = async (b) => {
    const r = await env.LEADS.fetch('https://leads.internal/doi', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({
      token, act, resend, source: c.source, doi: doiPayload(doi),
      ...(act && acceptsGreenPutWelcome(c, request, env) ? { welcome: true } : {}),
      ip: request.headers.get('cf-connecting-ip') ?? '', ua: (request.headers.get('user-agent') ?? '').slice(0, 300), page: new URL(request.url).origin + '/', ...b,
    }) }).catch(() => null);
    return r ? r.json().catch(() => null) : null;
  };
  const d = await send({});
  if (!d) return page(message(c, { nonce, title: 'Try again later', text: 'We could not reach the signup service.', status: 'Error', path, home }), 502, { cache: 'no-store' });
  let key = d.ok ? (resend ? 'sent' : act ? 'confirmed' : 'ready') : (d.code ?? 'invalid');
  if (resend && d.ok && d.doi?.token) {
    const sent = await mailDoi({ c, request, env, doi, mailer, d });
    if (sent === 'failed') return page(message(c, { nonce, title: 'Try again later', text: 'We could not send the email. Please try again shortly.', status: 'Error', path, home }), 502, { cache: 'no-store' });
  }
  if (act && d.ok && d.state === 'confirmed') await mailWelcome({ c, request, env, mailer, welcome: d.welcome });
  const v = CONFIRM_PAGES[key] ?? CONFIRM_PAGES.invalid;
  const action = key === 'ready' ? { href: '/confirm/' + token, label: 'Confirm my email' } : v.resend ? { href: '/confirm/' + token + '/resend', label: 'Send a new link' } : null;
  return page(actionPage(c, { nonce, title: v.title, text: v.text(c), path, home, action,
    links: key === 'confirmed' ? enrollmentLinks(c, env) : [] }), v.status, { cache: 'no-store' });
}

/** Is this address on the global suppression list? Anything but an explicit "no" counts as yes (fail closed). */
async function suppressedAtLeads(env, email) {
  const r = await env.LEADS.fetch('https://leads.internal/suppression/check', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email }) });
  if (!r.ok) throw new Error('suppression check failed');
  return (await r.json()).suppressed !== false;
}

export function suppressionCheckedMailer(env, mailer) {
  return guardMailer(mailer, to => suppressedAtLeads(env, to));
}

/**
 * T32 (greenput F29): tell dl-leads the outcome of a real confirmation email attempt, for the per-domain send and flow
 * error counters. Only the domain and the result are sent, never the address. Best effort: never throws or delays the flow.
 */
async function reportSend(c, env, result) {
  try {
    await env.LEADS?.fetch('https://leads.internal/mail-sent', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ result, domain: c.domain, source: c.source }) });
  } catch { /* counters are best effort */ }
}

/**
 * Mail the verification code (and fallback link) dl-leads minted, with the one-click List-Unsubscribe headers. Every send goes through
 * the suppression guard. Returns 'sent', 'suppressed' (nothing sent, the visitor sees the same answer) or 'failed'.
 */
async function mailDoi({ c, request, env, doi, mailer, d }) {
  try {
    if (!d.doi.unsub) return 'failed'; // never mail without the unsubscribe link
    const origin = new URL(request.url).origin;
    const fields = { siteName: c.name, domain: c.domain, code: d.doi.code, ttlMinutes: d.doi.codeTtlMinutes, link: origin + '/confirm/' + d.doi.token, unsubscribeUrl: origin + '/unsubscribe/' + d.doi.unsub };
    // T22: the branded template with the CAN-SPAM footer when MAIL_POSTAL_ADDRESS is usable; otherwise the plain code email.
    const branded = verificationEmail({ content: c, ...fields, postalAddress: env?.MAIL_POSTAL_ADDRESS });
    const { branded: _b, fromName: _f, ...msg } = branded.branded ? branded : verificationCodeEmail(fields);
    const r = await suppressionCheckedMailer(env, mailer).send({ to: d.doi.email, ...msg });
    if (r?.error === 'suppressed') { logMailEvent({ event: 'mail-send', status: 'suppressed', count: 0 }); return 'suppressed'; }
    if (!r?.success) logMailEvent({ event: 'mail-send', status: 'failed', code: r?.error === 'no-sender-configured' ? 'no-sender-configured' : mailErrorCode(r?.error), count: 0 });
    const result = r?.success === true ? 'sent' : 'failed';
    if (result === 'sent') logMailEvent({ event: 'mail-send', status: 'sent', count: 1 });
    if (r?.error !== 'no-sender-configured') await reportSend(c, env, result); // an inert mailer attempted no send
    return result;
  } catch (e) {
    logMailEvent({ event: 'mail-send', status: 'failed', code: 'send-failed', count: 0 });
    await reportSend(c, env, 'failed');
    return 'failed';
  }
}

function acceptsGreenPutWelcome(c, request, env) {
  return env.GREENPUT_WELCOME_EMAIL === 'true' && Boolean(usablePostalAddress(env.MAIL_POSTAL_ADDRESS))
    && c.source === 'greenput' && c.domain === 'greenput.com'
    && new URL(request.url).origin === 'https://greenput.com';
}

async function mailWelcome({ c, request, env, mailer, welcome }) {
  if (!acceptsGreenPutWelcome(c, request, env) || !EMAIL.test(welcome?.email ?? '')
      || typeof welcome?.unsub !== 'string' || !/^[\w-]+\.[\w-]+$/.test(welcome.unsub)) return;
  try {
    const guarded = guardMailer(mailer, async email => {
      const check = await env.LEADS.fetch('https://leads.internal/doi/welcome-check', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email, token: welcome.unsub }),
      });
      return !check.ok || (await check.json()).allowed !== true;
    });
    const message = greenPutWelcomeEmail({
      postalAddress: env.MAIL_POSTAL_ADDRESS,
      unsubscribeUrl: 'https://greenput.com/unsubscribe/' + welcome.unsub,
    });
    const result = await guarded.send({ ...message, to: welcome.email });
    const status = result.success ? 'sent' : result.error === 'suppressed' ? 'suppressed' : 'failed';
    logMailEvent({ event: 'mail-send', status, template: 'waitlist-welcome', count: status === 'sent' ? 1 : 0 });
  } catch {
    // A welcome is best effort. Confirmation has committed and is never retried.
    logMailEvent({ event: 'mail-send', status: 'failed', template: 'waitlist-welcome', count: 0 });
  }
}

const CODE_ERRORS = {
  invalid: 'That code does not match. Check the latest email and try again.',
  expired: 'That code has expired or was tried too many times. Return to the signup form to request a new one.',
  rate: 'Too many attempts. Please try again in a few minutes.',
};

/** /verify: GET shows the code form; POST checks the 6-digit code in dl-leads. Same answer for unknown and wrong. */
async function verifyRoute({ c, request, env, doi, isRead, nonce, path, home, page, mailer }) {
  if (isRead) return page(codePage(c, { nonce, path, home, text: 'Enter the 6-digit code we emailed you.' }), 200, { cache: 'no-store' });
  let form;
  try { form = await request.formData(); } catch { form = new FormData(); }
  const address = String(form.get('email') ?? '').trim().toLowerCase();
  const email = address.slice(0, 254);
  const code = String(form.get('code') ?? '').replace(/\s+/g, '').slice(0, 12);
  const retry = (error, errorField, status = 400) =>
    page(codePage(c, { nonce, path, home, email, error, errorField }), status, { cache: 'no-store' });
  if (address.length > 254 || !EMAIL.test(email)) return retry(ERRORS.email, 'email');
  if (!/^[0-9]{6}$/.test(code)) return retry('Enter all 6 digits from the email.', 'code');
  const r = await env.LEADS.fetch('https://leads.internal/doi/code', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({
    email, code, source: c.source,
    ...(acceptsGreenPutWelcome(c, request, env) ? { welcome: true, doi: doiPayload(doi) } : {}),
    ip: request.headers.get('cf-connecting-ip') ?? '', ua: (request.headers.get('user-agent') ?? '').slice(0, 300), page: new URL(request.url).origin + '/verify',
  }) }).catch(() => null);
  const d = r ? await r.json().catch(() => null) : null;
  if (!d || r.status >= 500) return retry('We could not confirm your email. Try again in a few minutes.', null, 502);
  if (d.ok) {
    if (d.state === 'confirmed') await mailWelcome({ c, request, env, mailer, welcome: d.welcome });
    return page(actionPage(c, { nonce, title: CONFIRM_PAGES.confirmed.title, text: CONFIRM_PAGES.confirmed.text(c), path, home, links: enrollmentLinks(c, env) }), 200, { cache: 'no-store' });
  }
  const key = Object.hasOwn(CODE_ERRORS, d.code) ? d.code : 'invalid';
  if (key === 'expired') {
    return page(actionPage(c, {
      nonce, path, home, title: 'Request a new code', text: CODE_ERRORS.expired, homeAction: 'Start signup again',
    }), 400, { cache: 'no-store' });
  }
  return key === 'rate' ? retry(CODE_ERRORS.rate, null, 429) : retry(CODE_ERRORS[key], 'code');
}

const UNSUB_PAGES = {
  ready: { title: (c) => 'Unsubscribe from ' + c.name + '?', text: (c) => 'Press the button to stop emails from ' + c.name + ' to this address.', status: 200, label: 'Unsubscribe' },
  unsubscribed: { title: (c) => "You're unsubscribed from " + c.name, text: (c) => 'We will not email this address from ' + c.name + ' again. Changed your mind? Resubscribing asks you to confirm by email first; nothing is added until you click that link.', status: 200, label: 'Resubscribe' },
  sent: { title: () => 'Check your inbox', text: () => 'If this address can be resubscribed, a link to confirm is on its way. Nothing changes until you click it.', status: 200 },
  rate: { title: () => 'Please wait a bit', text: () => 'We sent a link recently. Check your inbox, or try again in a few minutes.', status: 429 },
  invalid: { title: () => 'Link not valid', text: () => 'This unsubscribe link is not valid. Use the link in the latest email.', status: 404 },
};

/**
 * One-click unsubscribe (RFC 8058) and its landing page. GET only describes (a link scanner cannot unsubscribe anyone);
 * a POST unsubscribes at once, with or without List-Unsubscribe=One-Click; "Resubscribe" runs the full double opt-in again.
 * No scripts, no tracking, no login.
 */
async function unsubscribeRoute({ c, request, env, doi, token, resubscribe, act, mailer, nonce, path, home, page }) {
  const oneClick = act && !resubscribe && isOneClickBody(await request.clone().text().catch(() => ''));
  const r = await env.LEADS.fetch('https://leads.internal/unsubscribe', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({
    token, act, resubscribe, source: c.source, doi: doiPayload(doi), ip: request.headers.get('cf-connecting-ip') ?? '', ua: (request.headers.get('user-agent') ?? '').slice(0, 300), page: new URL(request.url).origin + '/',
  }) }).catch(() => null);
  const d = r ? await r.json().catch(() => null) : null;
  if (!d) return page(message(c, { nonce, title: 'Try again later', text: 'We could not reach the signup service.', status: 'Error', path, home }), 502, { cache: 'no-store' });
  if (oneClick) return new Response(d.ok ? 'OK' : 'Not found', { status: d.ok ? 200 : 404, headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' } });
  const key = d.ok ? (resubscribe ? 'sent' : d.state) : (d.code ?? 'invalid');
  if (resubscribe && d.ok && d.doi?.token && (await mailDoi({ c, request, env, doi, mailer, d })) === 'failed') {
    return page(message(c, { nonce, title: 'Try again later', text: 'We could not send the email. Please try again shortly.', status: 'Error', path, home }), 502, { cache: 'no-store' });
  }
  const v = UNSUB_PAGES[key] ?? UNSUB_PAGES.invalid;
  const closed = c.signup?.unsubscribeOnly === true;
  const action = key === 'ready' ? { href: '/unsubscribe/' + token, label: v.label } : !closed && key === 'unsubscribed' ? { href: '/unsubscribe/' + token + '/resubscribe', label: v.label } : null;
  const text = closed && key === 'unsubscribed' ? 'We will no longer send updates to this address.' : v.text(c);
  const links = closed ? [] : [{ href: '/preferences', label: 'Manage preferences' }, { href: '/privacy', label: 'Privacy policy' }];
  return page(actionPage(c, { nonce, title: v.title(c), text, path, home, action, links }), v.status, { cache: 'no-store' });
}

// A failed read is unknown. Never manufacture zeros or an empty register.
function validCounts(stats) {
  return stats && [stats.total, stats.last7, stats.last1].every(Number.isSafeInteger)
    && stats.last1 >= 0 && stats.last1 <= stats.last7 && stats.last7 <= stats.total;
}

async function readSignups(env, params) {
  try {
    const response = await env.LEADS.fetch(`https://leads.internal/leads?${new URLSearchParams(params)}`);
    if (response.status !== 200) return null;
    if (params.format === 'csv') {
      const mime = response.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
      return mime === 'text/csv' && response.body ? response : null;
    }
    const result = await response.json();
    return result?.ok !== false && validCounts(result?.stats) ? result : null;
  } catch {
    return null;
  }
}

/** options.hubStats: lead counts for the owner hub. */
export async function hubStats({ c, env }) {
  const data = await readSignups(env, { source: c.leadsScope === 'all' ? '' : c.source, format: 'json' });
  return data?.stats ?? { unavailable: true };
}

/** options.ownerRoutes: the leads view and CSV export, behind the owner login. */
export async function ownerRoutes({ c, env, url, path, nonce, page, paths, who }) {
  if (path !== '/app/leads' && path !== '/app/leads.csv') return undefined;
  const scopeAll = c.leadsScope === 'all';
  const source = scopeAll ? url.searchParams.get('source') || '' : c.source;
  const q = url.searchParams.get('q') || '';
  const csv = path.endsWith('.csv');
  const data = await readSignups(env, { source, q, format: csv ? 'csv' : 'json' });
  const view = { nonce, email: who.email, source: scopeAll ? source : '', q, paths };
  const policy = { cache: 'no-store', allowScript: true, allowFonts: true };
  if (csv && data) {
    const safeSource = (source || 'all').replace(/[^a-z0-9-]/gi, '').slice(0, 40) || 'all';
    return new Response(data.body, {
      headers: {
        'content-type': 'text/csv; charset=utf-8',
        'content-disposition': `attachment; filename="leads-${safeSource}.csv"`,
        'cache-control': 'no-store',
        ...baseSecurityHeaders(),
      },
    });
  }
  if (!data || !Array.isArray(data.leads) || data.leads.some(row =>
    typeof row?.email !== 'string' || typeof row.source !== 'string' || (source && row.source !== source))
    || (scopeAll && (!Array.isArray(data.sourceList) || !data.sourceList.every(site => typeof site === 'string')
      || (!source && (!Number.isSafeInteger(data.stats.sources) || data.stats.sources < 0))))) {
    return page(leadsView(c, { ...view, unavailable: csv ? 'csv' : 'leads' }), 502, policy);
  }
  return page(leadsView(c, { ...view, data, sources: data.sourceList ?? [] }), 200, policy);
}

export async function submitLead(c, request, env, back = '/', lf = c.leadForm, mailer = noopMailer) {
  const wantsJson = (request.headers.get('accept') ?? '').includes('application/json');
  const done = (ok, code) => {
    if (wantsJson) return json(ok ? { ok: true } : { ok: false, error: code, message: ERRORS[code] }, ok ? 200 : code === 'rate' ? 429 : 400);
    return Response.redirect(new URL(ok ? `${back}?joined=1` : `${back}?error=${code}#lead`, request.url).toString(), 303);
  };
  let form;
  try { form = await request.formData(); } catch { return done(false, 'email'); }
  const email = String(form.get('email') ?? '').trim().toLowerCase();
  if (!EMAIL.test(email) || email.length > 254) return done(false, 'email');
  const requireChoice = lf?.smsConsent?.requireChoice === true;
  if (form.get('consent') !== 'yes' || (requireChoice && form.getAll('consent').length !== 1)) return done(false, 'consent');
  const extra = {};
  if (lf) {
    // Required fields come from the site's own content.json; the browser cannot loosen them.
    const name = String(form.get('name') ?? '').trim().slice(0, 120);
    if (lf.fields.includes('name') && !name) return done(false, 'name');
    if (lf.fields.includes('phone')) {
      const phone = normalizePhoneNumber(String(form.get('phone') ?? ''));
      if (!phone?.startsWith('+1')) return done(false, 'phone');
      extra.phone = phone;
      // The consent version is the one this site's content.json shows; the posted value is only the checkbox.
      const choices = form.getAll('sms_consent');
      if (requireChoice && (choices.length !== 1 || !['yes', 'no'].includes(choices[0]))) return done(false, 'sms_consent');
      if (lf.smsConsent && choices[0] === 'yes') { extra.smsConsent = true; extra.smsConsentVersion = lf.smsConsent.version; }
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
  // Double opt-in applies to the plain email signup only; a pilot form (lf) keeps its own flow and routing.
  const doi = lf ? { enabled: false } : resolveDoubleOptIn(c.signup);
  const body = {
    ...extra,
    email,
    name: doi.enabled ? null : String(form.get('name') ?? '').trim().slice(0, 120) || null,
    interest: doi.enabled ? null : String(form.get('interest') ?? '').trim().slice(0, 280) || null,
    // Consent facts come from the server-rendered form, never from the browser: the version and the exact statement
    // this site showed next to the checkbox (dl-leads hashes and keeps it, migration 0008).
    consentVersion: c.consentVersion ?? CONSENT_VERSION,
    consentText: renderedConsent(c, lf ? 'lead' : 'signup'),
    consentChecked: true,
    page: new URL(back, request.url).toString(),
    token: String(form.get('cf-turnstile-response') ?? ''),
    // Server-side facts. The browser cannot choose the source tag.
    source: c.source,
    siteKey: env.TURNSTILE_SITE_KEY ?? '',
    host: new URL(request.url).hostname,
    ip: request.headers.get('cf-connecting-ip') ?? '',
    ua: (request.headers.get('user-agent') ?? '').slice(0, 300),
    ...(doi.enabled ? { doi: doiPayload(doi) } : {}),
    // F13: GPC / CMP sale-share opt-out seen on this submit (server-derived).
    privacy: saleShareFacts(request),
  };
  let r;
  try {
    r = await env.LEADS.fetch('https://leads.internal/lead', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  } catch { return done(false, 'server'); }
  if (r.ok && doi.enabled) {
    // One confirmation email, only after Turnstile passed in dl-leads. A repeat, confirmed or suppressed address gets no
    // token and the same "check your inbox" answer. A mailer failure is an error, never a silent "check your inbox".
    const d = await r.json().catch(() => null);
    if (d?.doi?.token && (await mailDoi({ c, request, env, doi, mailer, d })) === 'failed') return done(false, 'server');
    return done(true);
  }
  if (r.ok) return done(true);
  const { error } = await r.json().catch(() => ({ error: 'server' }));
  return done(false, ['verify', 'rate', 'email', 'consent', 'phone', 'zip'].includes(error) ? error : 'server');
}
