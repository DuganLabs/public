import { createSite } from '@duganlabs/basenative/site';
import { allowedOwners } from '@duganlabs/basenative/auth/access';
import { footerCredit, footerBadge, CREDIT_TEXT, CREDIT_LINKS } from './footer.js';
import { assertContent } from './content.js';
import { CONSENT_VERSION, consentTexts } from './consent.js';
import { leadsPasskeyStore } from './leads-store.js';
import { leadRoutes, ownerRoutes, hubStats } from './site.js';
import { validateSignup, describeSignup } from './signup.js';
import { resolveDoubleOptIn, assertMailer } from './doi.js';
import { envMailer } from './mailer.js';
import { resolveCmpConfig, cmpRoutes } from './cmp.js';
import { injectLoaderIntoResponse, resolveLoaderConfig } from './loader.js';
import { preferencesRoute } from './preferences.js';

// GreenPut tenant contract (ADR 0008). Validates the hosting keys of
// apps/<domain>/content.json; page copy and brand stay validated by the kit.
export const BILLING = Object.freeze(['duganlabs', 'greenput']);
export const LEAD_FIELDS = Object.freeze(['name', 'phone', 'service', 'zip']);
export const PRIVATE_FORM_PATH = '/lead-form';

const DOMAIN = /^(?!-)[a-z0-9-]{1,63}(?:\.[a-z0-9-]{1,63})*\.[a-z]{2,}$/;
const SOURCE = /^[a-z0-9][a-z0-9-]{1,40}$/;

/** Contract errors (empty = valid). options.widgets overrides the Turnstile widget map (tests only). */
export function validateTenant(t, options = {}) {
  const errors = [];
  const need = (ok, msg) => { if (!ok) errors.push(msg); };
  if (!t || typeof t !== 'object' || Array.isArray(t)) return ['tenant must be an object'];
  need(typeof t.domain === 'string' && DOMAIN.test(t.domain) && !t.domain.startsWith('private.'), 'domain: bare apex hostname (private.<domain> is derived)');
  need(SOURCE.test(t.source ?? ''), 'source: lowercase slug (the lead source tag)');
  need(t.billing === undefined || BILLING.includes(t.billing), `billing: ${BILLING.join(' | ')}`);
  need(t.form === undefined || typeof t.form === 'boolean', 'form: boolean');
  // Onboarding vertical #1: every tenant apex takes email signups (./signup.js).
  errors.push(...validateSignup(t, options));
  need(t.brand?.attribution === undefined, 'brand.attribution: tenants carry the GreenPut footer credit; a client brand drops the DuganLabs line with parentLabel: ""');
  need(t.privateForm === undefined || (t.privateForm === true && t.leadForm !== undefined),
    'privateForm: true only with a leadForm (the pilot form is served at private.<domain>/lead-form, never on the apex; the apex keeps the email signup)');
  if (t.leadForm !== undefined) {
    const lf = t.leadForm;
    need(lf && typeof lf === 'object' && (t.form !== false || t.privateForm === true), 'leadForm: object, on a live form (public or privateForm)');
    const fields = Array.isArray(lf?.fields) ? lf.fields : null;
    need(fields && fields.length > 0 && fields.every((x) => LEAD_FIELDS.includes(x)) && new Set(fields).size === fields.length, `leadForm.fields: 1+ unique of ${LEAD_FIELDS.join(', ')}`);
    if (fields?.includes('service')) need(Array.isArray(lf.services) && lf.services.length >= 1 && lf.services.length <= 12 && lf.services.every((x) => typeof x === 'string' && x.length > 0 && x.length <= 60), 'leadForm.services: 1-12 strings (<= 60 chars)');
    if (fields?.includes('phone')) {
      const sc = lf.smsConsent;
      need(sc && typeof sc === 'object', 'leadForm.smsConsent: required when the form collects a phone number');
      need(typeof sc?.version === 'string' && /^[a-z0-9-]{1,20}$/.test(sc.version), 'leadForm.smsConsent.version: 1-20 chars [a-z0-9-]');
      need(typeof sc?.text === 'string' && /STOP/.test(sc.text) && /rates/i.test(sc.text) && sc.text.length <= 500, 'leadForm.smsConsent.text: <= 500 chars, must mention message/data rates and STOP');
    } else {
      need(lf?.smsConsent === undefined, 'leadForm.smsConsent needs the phone field');
    }
  }
  return errors;
}

export function assertTenant(t, options = {}) {
  const errors = validateTenant(t, options);
  if (errors.length) throw new Error(`tenant ${t?.domain ?? '?'} is invalid:\n- ${errors.join('\n- ')}`);
  return t;
}

/**
 * Normalized, frozen tenant descriptor: the contract the P3 tenant Worker is
 * built from. The apex is public coming-soon; private.<domain> is the owner
 * area; a privateForm tenant serves its lead form only at /lead-form there.
 */
export function describeTenant(config) {
  assertTenant(config);
  const privateForm = config.privateForm === true;
  return Object.freeze({
    domain: config.domain,
    source: config.source,
    billing: config.billing ?? 'duganlabs',
    apex: config.domain,
    privateHost: `private.${config.domain}`,
    publicForm: config.form !== false && config.signup?.enabled !== false,
    signup: describeSignup(config),
    leadFormPath: privateForm ? PRIVATE_FORM_PATH : null,
    leadFields: Object.freeze([...(config.leadForm?.fields ?? [])]),
    smsConsentVersion: config.leadForm?.smsConsent?.version ?? null,
    credit: footerCredit().toString(),
    badge: footerBadge(config.domain),
  });
}

// Owner passkeys and challenges live behind the BaseNative PasskeyStore contract
// (@duganlabs/basenative/auth-store); on GreenPut tenants dl-leads backs it.
const passkeyStore = (env) => (env.LEADS?.fetch ? leadsPasskeyStore(env.LEADS) : null);

/**
 * The GreenPut tenant Worker: BaseNative's createSite plus lead intake, consent
 * versioning, booking, billing webhook, email subscribe, leads view and the
 * dl-leads passkey storage. An app's whole Worker is:
 *   import content from '../content.json'; export default createTenant(content);
 * Bindings (wrangler.toml): LEADS (service binding to the leads Worker),
 * vars TURNSTILE_SITE_KEY, ACCESS_TEAM_DOMAIN, ACCESS_AUD; secret OWNER_EMAILS
 * (Doppler -> wrangler secret bulk; never committed: this repo is public).
 */
export function createTenant(rawContent, brandAssets, options = {}) {
  const content = assertContent(rawContent);
  if (content.privateForm && (options.ownerMount || options.apexOwner)) throw new Error('privateForm needs the default owner layout (private.<domain>/), not ownerMount or apexOwner');
  // The signup vertical is on unless the tenant switches it off (which validateTenant rejects).
  const form = content.signup?.enabled === false ? false : content.form;
  // Double opt-in (off by default): the mailer is injected (tests) or comes from the env (T22 send_email binding, inert until configured).
  const { mailer: injected, cmp: cmpOption, ...siteOptions } = options;
  // greenput T15 / F13: the GreenPut tenant-site template adopts the shared CMP (duganlabs T19 / F17) and
  // Consent Mode v2 (duganlabs T20 / F18) by default, so greenput.com and every tenant site render it with no
  // per-site banner code. A site opts out with content.cmp = false or { enabled: false }; copy and categories
  // stay config-swappable (default copy is marked lawyer_review_pending). GTM stays off unless cmp.gtm.enabled.
  const cmpInput = cmpOption ?? content.cmp;
  const cmpConfig = resolveCmpConfig(cmpInput === undefined || cmpInput === null ? { enabled: true } : cmpInput);
  // No injected mailer: each request gets envMailer(env), the send_email binding mailer when ready (T22), else the fail-closed noop.
  const mailer = injected ? assertMailer(injected) : null;
  const doi = resolveDoubleOptIn(content.signup).enabled;
  const badge = footerBadge(content.domain);
  const joinedNote = doi ? { title: 'Check your inbox.', text: 'We emailed you a 6-digit code. Enter it below to finish signing up.', code: true } : undefined;
  const site = createSite({ ...content, form, ...(joinedNote ? { joinedNote } : {}), consentVersion: CONSENT_VERSION, consentText: consentTexts(content), credit: { text: CREDIT_TEXT, links: CREDIT_LINKS }, ...(badge ? { badge } : {}) }, brandAssets, {
    ...siteOptions,
    routes: async (ctx) => (cmpConfig.enabled ? await cmpRoutes(ctx, cmpConfig) : undefined) ?? leadRoutes({ ...ctx, mailer: mailer ?? envMailer(ctx.env, content.name) }),
    ownerRoutes,
    ownerLinks: ({ env, url, who, prefix }) => env.DB?.prepare && env.TENANT_PUBLICATION_SITE === content.source
      && url.origin === 'https://private.' + content.domain && who.role === 'owner'
      && who.email.toLowerCase() === allowedOwners(env)[0]
      ? [{ href: (prefix || '') + '/publish', title: 'Site publishing', text: 'Edit, preview and restore revisions' }] : [],
    hubStats,
    passkeyStore,
    passkeyStoreLabel: 'LEADS (service binding)',
  });
  // duganlabs T23 / F21: every tenant renders consent defaults, the CMP and (only when opted in) GTM
  // through the shared loader. With GTM off the loader returns exactly the CMP injection output.
  const loaderContent = { loader: cmpOption?.loader ?? content.loader };
  const gtmOptIn = resolveLoaderConfig(loaderContent, cmpOption ?? content.cmp).gtm.enabled;
  if (!cmpConfig.enabled && !gtmOptIn) return site;
  return {
    async fetch(request, env, execCtx) {
      // F14 preferences center (verified channel preferences) on the public tenant host. The footer's no-JS
      // "Do Not Sell or Share My Personal Information" link goes to /cookie-settings#dl-cmp-sale-share.
      // Owner APIs inside preferencesRoute stay private-host only.
      const u = new URL(request.url);
      if (!u.hostname.startsWith('private.') && (u.pathname === '/preferences' || u.pathname.startsWith('/preferences/') || (u.pathname.startsWith('/api/preferences/') && !u.pathname.startsWith('/api/preferences/owner/')))) {
        const pref = await preferencesRoute(request, env, { content });
        if (pref) return pref;
      }
      const res = await site.fetch(request, env, execCtx);
      return request.method === 'HEAD' ? res : injectLoaderIntoResponse(res, request, { cmp: cmpConfig, content: loaderContent, env });
    },
  };
}
