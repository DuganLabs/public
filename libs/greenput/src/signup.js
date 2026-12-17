// GreenPut onboarding vertical #1: the apex email signup for basic micro sites (Dec 14, 2026).
// Every tenant apex runs it: form#lead -> POST /api/lead with Turnstile and consent, through the
// LEADS service binding into dl-leads. A tenant turns it on with one contract entry,
//   "signup": { "enabled": true, "turnstileSitekey": "<public sitekey of a widget that lists the domain>" }
// and the validator fails any tenant whose apex would not take signups. No site carries form code;
// the form is rendered by @duganlabs/basenative/render and the intake is submitLead (./site.js).
// Optional double opt-in (T21): "signup": { ..., "doubleOptIn": { "enabled": true } } makes the form send a 6-digit verification
// code email (link as fallback) and counts a signup as a lead only after /verify or the link (./doi.js). Consent is the checkbox (./consent.js). Off unless a tenant enables it, and it needs a
// mailer passed to createTenant({ mailer }) (none exists until notify.greenput.com, T22: the default mailer fails closed).
// Onboarding a new micro site: docs/greenput/onboarding-micro-site.md.
import { validateDoubleOptIn, resolveDoubleOptIn } from './doi.js';

/**
 * Public Turnstile sitekeys -> hostnames each widget allows (Cloudflare challenges/widgets,
 * infra/cloudflare/turnstile.tf; a widget domain also covers its subdomains). Sitekeys are public;
 * secrets never live here. tools/synthetic/signup-check.mjs --config fails if this drifts from the
 * live widgets. Adding a micro site = add its domain to a widget (max 10 hostnames each) and here.
 */
export const TURNSTILE_WIDGETS = Object.freeze({
  "0x4AAAAAAGUwXUM0-4nsXFna": [
    "boxsized.com",
    "hipowerinc.com",
    "theduganhouse.com",
    "visitnorthwood.com",
    "warrenmd.com"
  ],
  "0x4AAAAAAGUwXnIJpHMI3vwL": [
    "basenative.com",
    "duganlabs.com",
    "greenput.com",
    "pendingbusiness.com",
    "t4bs.com",
    "warrendugan.com"
  ]
});

const SITEKEY = /^0x[0-9A-Za-z_-]{10,64}$/;

/** True when the Turnstile widget behind sitekey allows host. */
export function sitekeyAllows(sitekey, host, widgets = TURNSTILE_WIDGETS) {
  return (widgets[sitekey] ?? []).some((d) => host === d || host.endsWith(`.${d}`));
}

/** Contract errors for the signup vertical (empty when the apex takes signups). */
export function validateSignup(t, { widgets = TURNSTILE_WIDGETS } = {}) {
  const s = t?.signup;
  if (!s || typeof s !== 'object' || s.enabled !== true) return ['signup.enabled: must be true (every GreenPut tenant apex runs the email signup vertical)'];
  const errors = [];
  if (t.form === false) errors.push('form: false turns the apex signup off; remove it (the pilot form belongs in privateForm)');
  if (typeof s.turnstileSitekey !== 'string' || !SITEKEY.test(s.turnstileSitekey)) errors.push('signup.turnstileSitekey: the public Turnstile sitekey (0x...) the apex form uses');
  else if (typeof t.domain === 'string' && !sitekeyAllows(s.turnstileSitekey, t.domain, widgets)) errors.push(`signup.turnstileSitekey: widget ${s.turnstileSitekey} does not allow ${t.domain} (add the hostname to the widget, then to TURNSTILE_WIDGETS)`);
  if (s.cta !== undefined && !(typeof s.cta === 'string' && s.cta.trim().length > 0 && s.cta.length <= 28)) errors.push('signup.cta: non-empty string <= 28 chars (the apex signup button label)');
  if (s.signin !== undefined) {
    const si = s.signin;
    if (!si || typeof si !== 'object' || Array.isArray(si)) errors.push('signup.signin: { label, href }');
    else {
      if (typeof si.label !== 'string' || !si.label.trim() || si.label.length > 28) errors.push('signup.signin.label: non-empty string <= 28 chars');
      if (typeof si.href !== 'string' || !/^https:\/\/[^\s]+$/.test(si.href)) errors.push('signup.signin.href: https URL');
    }
  }
  errors.push(...validateDoubleOptIn(s));
  return errors;
}

/** The signup part of the tenant descriptor. */
export const describeSignup = (t) => Object.freeze({
  enabled: t.signup?.enabled === true,
  turnstileSitekey: t.signup?.turnstileSitekey ?? null,
  path: '/api/lead',
  formId: 'lead',
  ...(resolveDoubleOptIn(t.signup).enabled ? { doubleOptIn: resolveDoubleOptIn(t.signup) } : {}),
});
