import { html, raw, esc } from './escape.js';
import { CSS, PAGE_CSS } from './styles.js';
import { icon, iconSprite, pickerIcons } from './icons.js';
import { bnPickerSource, PICKER_CSS } from './picker.js';
import { phoneInputSource } from './phone-input.js';
import { withIconSprite } from './document-icons.js';
import { iconReference } from './icon-reference.js';
import { bnAccordion } from './accordion.js';
import { bnAppearance, APPEARANCE_CSS, PAGE_APPEARANCE_CSS, bnAppearanceScript } from './appearance.js';
import { OWNER_NAVIGATION_CSS, OWNER_PORTAL_CSS } from './owner-portal.js';
import { GLASS_CSS, glassFontCss } from './liquid-glass.js';
import { themeColors, emitBrandCss } from './brand.js';
import { hasMark, inlineMark, GREENPUT_ICON_LINKS, COMING_SOON_FAVICON, BASENATIVE_FAVICON } from './logo.js';
import { PRIVATE_FORM_PATH } from './auth/gate.js';
import {
  bnNavbar,
  bnHero,
  bnCard,
  bnGroupedList,
  bnButton,
  bnBadge,
  bnField,
  bnAlert,
  bnFooter,
  bnSection,
  bnStatGrid,
} from './components.js';

const rgba = (hex, a) => {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
};

/** Per-app theme as CSS custom properties, light + dark. */
function themeVars(t) {
  const dark = t.accentDark ?? t.accent;
  const ink = t.accentInk ?? '#ffffff';
  const inkDark = t.accentInkDark ?? ink;
  const strong = t.accentStrong ?? t.accent;
  const strongDark = t.accentStrongDark ?? dark;
  return `:root{--accent:${t.accent};--accent-fill:${t.accentFill ?? t.accent};--accent-ring:${t.accentRing ?? 'transparent'};--accent-ink:${ink};--accent-strong:${strong};--accent-soft:${rgba(strong, 0.1)};--glow-a:${rgba(t.accent, 0.13)};--glow-b:${rgba(t.accent, 0.07)}${t.accentRing ? ';--btn-disabled-opacity:1;--btn-disabled-mute:60%' : ''}}
@media (prefers-color-scheme:dark){:root{--accent:${dark};--accent-fill:${dark};--accent-ring:transparent;--accent-ink:${inkDark};--accent-strong:${strongDark};--accent-soft:${rgba(strongDark, 0.16)};--glow-a:${rgba(dark, 0.18)};--glow-b:${rgba(dark, 0.08)}${t.accentRing ? ';--btn-disabled-opacity:.6;--btn-disabled-mute:100%' : ''}}}`;
}

export const monogram = (c) => (c.monogram ?? c.name.replace(/[^A-Za-z0-9]/g, '').slice(0, 1)).toUpperCase();

/** The brand tile: the site's logo mark when it has one, else the legacy letter tile. */
const markEl = (c) => (hasMark(c)
  ? raw(`<span class="mark mark-svg" aria-hidden="true">${inlineMark(c)}</span>`)
  : html`<span class="mark" aria-hidden="true">${monogram(c)}</span>`);

/**
 * og:image path per page (duganlabs/T13, F11): the home card, a privacy card, a terms card, and the
 * home card for everything else (login, owner and error pages, which stay noindex).
 */
// /terms is served only on sites with a legalName; elsewhere /terms is a 404 error page and keeps the home card.
export const ogPath = (path, c) => (path === '/privacy' ? '/og/privacy.png' : path === '/terms' && c?.legalName ? '/og/terms.png' : '/og.png');

/** Public operator byline, used in the footer. Empty when the site has no legalName. */
export function operatorByline(c) {
  if (!c.legalName) return '';
  return `${c.name} is operated by ${c.legalName}, a sole proprietorship`;
}

export function orgJsonLd(c) {
  if (!c.legalName) return '';
  const payload = JSON.stringify({
    '@context': 'https://schema.org',
    '@type': 'Organization',
    name: c.name,
    legalName: c.legalName,
    url: `https://${c.domain}`,
  }).replaceAll('<', '\\u003c');
  return `<script type="application/ld+json">${payload}</script>`;
}


/**
 * Cloudflare Web Analytics beacon, added explicitly because pages send `no-transform`
 * (so Cloudflare does not auto-inject it). The token is the public site token.
 */
export function beaconTag(token, nonce) {
  if (!/^[a-f0-9]{32}$/.test(token ?? '')) return '';
  return `<script defer nonce="${esc(nonce)}" src="https://static.cloudflareinsights.com/beacon.min.js" data-cf-beacon='{"token":"${token}"}'></script>`;
}

// Use only on hosts that serve the generated brand assets.
export const siteIconLinks = html`<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="icon" href="/favicon-light.png" type="image/png" media="(prefers-color-scheme: light)">
<link rel="icon" href="/favicon-dark.png" type="image/png" media="(prefers-color-scheme: dark)">
<link rel="alternate icon" href="/favicon.ico" sizes="any">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">`;

export function iconLinksFor(c, mode = c.siteIconMode) {
  const baseNative = c.brand?.mark === 'basenative';
  if (mode === 'lock') return html`<link rel="icon" href="${COMING_SOON_FAVICON.ico}" type="image/x-icon">
<link rel="icon" href="${COMING_SOON_FAVICON.png}" type="image/png" sizes="32x32">
<link rel="icon" href="${baseNative ? BASENATIVE_FAVICON.lock : COMING_SOON_FAVICON.svg}" type="image/svg+xml" sizes="any">
<link rel="apple-touch-icon" href="/apple-touch-brand-v2.png">`;
  if (mode === 'none') return '';
  if (mode === 'fallback') return html`<link rel="icon" href="/favicon.ico" type="image/x-icon">
<link rel="icon" href="/favicon.svg" type="image/svg+xml" sizes="any">`;
  if (mode === 'legacy') return siteIconLinks;
  if (c.brand?.mark === 'greenput') {
    return html`${raw(GREENPUT_ICON_LINKS)}
<link rel="apple-touch-icon" href="/apple-touch-icon.png">`;
  }
  const prefix = c.siteIconPrefix ?? '';
  return mode === 'brand' ? html`<link rel="icon" href="${prefix}/favicon-brand-v2.ico" type="image/x-icon">
<link rel="icon" href="${prefix}/favicon-brand-v2.png" type="image/png" sizes="32x32">
<link rel="icon" href="${prefix}${baseNative ? BASENATIVE_FAVICON.brand : '/favicon-brand-v2.svg'}" type="image/svg+xml" sizes="any">
<link rel="apple-touch-icon" href="${prefix}/apple-touch-brand-v2.png">` : siteIconLinks;
}

export function layout(c, { title, description, nonce, body, path = '/', noindex = false, bodyClass = '', scripts = '', canonicalHost = '', canonicalOnNoindex = false, minimal = false, mountedOwner = false, pageOnly = false, picker = false, pickerSymbolsIncluded = false, ownerNavigation = false }) {
  // canonicalHost (t4bs/T763800): the host the page's own URL is named on; default the apex (c.domain).
  const pageUrl = `https://${canonicalHost || c.domain}${path}`;
  const ogUrl = `https://${c.domain}${ogPath(path, c)}`;
  const tc = themeColors(c.theme);
  return withIconSprite('<!doctype html>' + html`<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${title}</title>
<meta name="description" content="${description}">
${noindex ? raw('<meta name="robots" content="noindex, nofollow">') : ''}
<meta name="theme-color" media="(prefers-color-scheme: light)" content="${tc.light}">
<meta name="theme-color" media="(prefers-color-scheme: dark)" content="${tc.dark}">
<meta name="color-scheme" content="light dark">${!pageOnly && bodyClass === 'owner-portal' ? bnAppearanceScript(nonce) : ''}
${minimal ? '' : html`${iconLinksFor(c)}
${noindex && !canonicalOnNoindex ? '' : html`<link rel="canonical" href="${pageUrl}">`}
<meta property="og:site_name" content="${c.name}">
<meta property="og:title" content="${title}">
<meta property="og:description" content="${description}">
<meta property="og:type" content="website">
<meta property="og:url" content="${pageUrl}">
<meta property="og:image" content="${ogUrl}">
<meta property="og:image:type" content="image/png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="${c.name}: ${title}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${title}">
<meta name="twitter:description" content="${description}">
<meta name="twitter:image" content="${ogUrl}">`}
<style nonce="${nonce}">${raw(pageOnly ? PAGE_CSS + PAGE_APPEARANCE_CSS + emitBrandCss(c.brand, c.domain, { pageAppearance: true }) : CSS + themeVars(c.theme))}${bodyClass === 'owner-portal' ? raw(APPEARANCE_CSS + glassFontCss(mountedOwner) + GLASS_CSS + OWNER_PORTAL_CSS + (ownerNavigation ? OWNER_NAVIGATION_CSS : '')) : ''}${picker ? raw(PICKER_CSS) : ''}</style>
${minimal || pageOnly ? '' : raw(orgJsonLd(c))}
</head>
<body${bodyClass ? html` class="${bodyClass}"` : ''}>
<a class="skip" href="#main">Skip to content</a>
${body}
${raw(scripts)}${picker ? html`<script nonce="${nonce}"${pickerSymbolsIncluded ? ' data-bn-picker-runtime' : ''}>${raw(bnPickerSource())}</script>${pickerSymbolsIncluded ? '' : raw(iconSprite(pickerIcons))}` : ''}
</body>
</html>`.s);
}

function nav(c, { login = true } = {}) {
  return bnNavbar({
    brandHref: '/',
    brandMark: markEl(c),
    brandName: c.name,
    variant: 'glass',
    links: login ? [{ href: '/login', label: 'Log in', variant: 'navlink' }] : [],
  });
}

function ownerBar(c, email, paths) {
  return bnNavbar({
    brandHref: paths.hub,
    brandMark: markEl(c),
    brandName: c.name,
    brandPill: 'Private',
    variant: 'bar',
    trailing: paths.logout ? html`<div class="who">${email ? html`<span>${email}</span>` : ''}<a href="${paths.logout}">Sign out</a></div>` : '',
  });
}

function linked(text, links) {
  const a = attribution({ text, links }).toString();
  const start = a.indexOf('>') + 1;
  return raw(a.slice(start, -'</small>'.length));
}

function attribution({ text, links = {} }) {
  return bnBadge({ text, links, variant: 'attrib' });
}

function badge({ text, links = {}, label, href, withLabel, withHref }) {
  const mark = html`<svg class="gp-mark" width="14" height="14" viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path fill="currentColor" d="M8 1c3.9 0 7 3.1 7 7s-3.1 7-7 7c-1 0-1.900-.200-2.700-.600C8.600 12.400 10 10.500 10 8.200 10 6 8.700 4.200 6.800 3.400 7.200 1.900 7.600 1 8 1zM1 8c0-1.300.4-2.600 1-3.600C4.200 4.900 5.800 6.300 5.800 8.200c0 1.500-.8 2.800-2 3.500A7 7 0 011 8z"/></svg>`;
  const link = (t, h) => html`<a href="${h}" rel="noopener">${t}</a>`;
  // With `text`, the badge shows that exact approved wording with its labels linked (ADR 0008 decision 3).
  const body = typeof text === 'string' && text ? linked(text, links) : html`Built on ${link(label, href)}${withLabel ? html` with ${link(withLabel, withHref)}` : ''}`;
  return bnBadge({ variant: 'platform', icon: mark, content: body });
}

function footer(c) {
  const year = new Date().getUTCFullYear();
  const parent = c.source === 'duganlabs' || c.parentLabel === ''
    ? ''
    : c.parentLabel ? html` · <a href="${c.parentUrl ?? 'https://duganlabs.com'}">${c.parentLabel}</a>` : html` · A <a href="https://duganlabs.com">DuganLabs</a> project`;
  // brand.attribution: small credit line for sites hosted for a client ("Built on X, hosted on Y").
  // c.credit: the host's platform credit (GreenPut tenants: "Built on BaseNative, Grown on GreenPut").
  // brand.attribution marks a client site, which drops the DuganLabs parent link.
  // c.badge ({ label, href, withLabel, withHref }): the platform badge (mono mark plus "Built on <label> with <withLabel>"),
  // supplied by the host as data (basenative never names GreenPut). It replaces the credit line.
  const credit = c.credit ?? c.brand?.attribution;
  const attrib = c.badge ? badge(c.badge) : credit ? attribution(credit) : '';
  const byline = operatorByline(c);
  const bylineBit = byline ? html`. ${byline}.` : '';
  const links = [{ href: '/privacy', label: 'Privacy' }];
  if (byline) links.push({ href: '/terms', label: 'Terms' });
  return bnFooter({
    variant: 'public',
    ownerLink: { href: '/login', label: 'Log in' },
    copyright: html`© ${year} ${c.name}${bylineBit}`,
    parent: c.brand?.attribution ? '' : parent,
    badge: attrib,
    links,
    ariaLabel: 'Footer',
  });
}

const STATUS_LABEL = { 'coming-soon': 'Coming soon', 'private-beta': 'Private beta' };
const eyebrow = (c) => c.eyebrow ?? STATUS_LABEL[c.status];

function signupForm(c, env, state, priv = false) {
  const cta = c.signup?.cta ?? c.cta ?? (c.status === 'private-beta' ? 'Request access' : 'Get early access');
  // A host (GreenPut) can pass its versioned consent statements as c.consentText = { signup, lead }.
  const consent = c.consentText?.signup ?? (c.todo
    ? `Email me when ${c.domain} launches. No spam; unsubscribe anytime.`
    : `Email me about ${c.name}. No spam; unsubscribe anytime.`);
  if (state.joined) return joined(c, priv);
  const err = state.error ? ERRORS[state.error] ?? ERRORS.server : '';
  const emailInvalid = state.error === 'email';
  const consentInvalid = state.error === 'consent';
  // A privateForm site shows its pilot fields only on private.<domain>/lead-form; its apex keeps the plain email signup.
  if (c.leadForm && (priv || !c.privateForm)) return leadForm(c, env, state, { cta, consent, err, emailInvalid, consentInvalid, priv });
  return html`<form id="lead" class="signup" method="post" action="/api/lead" data-sitekey="${env.TURNSTILE_SITE_KEY ?? ''}" novalidate>
  ${bnField({
    id: 'email',
    name: 'email',
    type: 'email',
    label: 'Email address',
    srOnlyLabel: true,
    inputmode: 'email',
    autocomplete: 'email',
    autocorrect: 'off',
    autocapitalize: 'none',
    spellcheck: 'false',
    enterkeyhint: 'done',
    placeholder: c.placeholder ?? 'you@example.com',
    required: true,
    maxlength: 254,
    ariaDescribedBy: 'status',
    ariaInvalid: emailInvalid,
    actionButton: bnButton({ type: 'submit', label: cta, variant: 'primary' }),
  })}
  ${bnField({ type: 'hidden', name: 'consent_version', value: c.consentVersion })}
  ${bnField({
    id: 'consent',
    name: 'consent',
    type: 'checkbox',
    value: 'yes',
    required: true,
    ariaDescribedBy: 'status',
    ariaInvalid: consentInvalid,
    labelContent: consentLabel(c, consent),
  })}
  <div id="ts"></div>
  <p id="status" class="status${err ? ' err' : ''}" role="${err ? 'alert' : 'status'}" aria-live="${err ? 'assertive' : 'polite'}">${err}</p>
</form>
<template id="joined-tpl">${joined(c, priv)}</template>`;
}

// A tenant may require an answer without making text messages a condition of service.
function smsChoice(sms, invalid, site) {
  const option = (value, label) => bnField({
    id: 'sms_consent_' + value, name: 'sms_consent', type: 'radio', value, label,
    required: true, ariaDescribedBy: 'sms-disclosure status', ariaInvalid: invalid,
  });
  return html`<fieldset class="lf">
    <legend>May we text you about this request? (Required)</legend>
    <p class="sub" id="sms-disclosure">${sms.text}</p>
    <p class="sub">${site.name} <a href="https://${site.domain}/terms" rel="noreferrer">SMS terms</a> · <a href="https://${site.domain}/privacy" rel="noreferrer">Privacy policy</a></p>
    ${option('yes', 'Yes, text me')}
    ${option('no', 'No, do not text me')}
  </fieldset>`;
}

/** Pilot lead form (name, phone, service, ZIP, optional SMS opt-in). Same Turnstile + /api/lead flow as the email form. */
const US_PHONE_PATTERN = String.raw`(?:\+?1[ .\-]?)?(?:[2-9][0-9]{2}|\([2-9][0-9]{2}\))[ .\-]?[0-9]{3}[ .\-]?[0-9]{4}`;
const hasLeadPhone = c => c.leadForm?.fields?.includes('phone') === true;

function leadForm(c, env, state, { cta, consent, err, emailInvalid, consentInvalid, priv = false }) {
  const lf = c.leadForm;
  const has = (f) => lf.fields.includes(f);
  const sms = lf.smsConsent;
  return html`<form id="lead" class="signup lf" method="post" action="/api/lead" data-sitekey="${env.TURNSTILE_SITE_KEY ?? ''}"${sms?.requireChoice ? raw(' data-sms-choice') : raw(' novalidate')}>
  ${has('name') ? bnField({ id: 'name', name: 'name', label: 'Name', type: 'text', autocomplete: 'name', enterkeyhint: 'next', required: true, maxlength: 120, ariaInvalid: state.error === 'name' }) : ''}
  ${has('phone') ? bnField({ id: 'phone', name: 'phone', label: 'Mobile phone', type: 'tel', phoneFormat: 'US', pattern: US_PHONE_PATTERN, enterkeyhint: 'next', required: true, ariaInvalid: state.error === 'phone' }) : ''}
  ${bnField({ id: 'email', name: 'email', label: 'Email', type: 'email', inputmode: 'email', autocomplete: 'email', autocorrect: 'off', autocapitalize: 'none', spellcheck: 'false', enterkeyhint: 'next', placeholder: c.placeholder ?? 'you@example.com', required: true, maxlength: 254, ariaDescribedBy: 'status', ariaInvalid: emailInvalid })}
  ${has('service') ? bnField({ id: 'service', name: 'service', label: 'Service needed', type: 'select', required: true, ariaInvalid: state.error === 'service', options: [{ value: '', label: 'Choose a service' }, ...lf.services.map((x) => ({ value: x, label: x }))] }) : ''}
  ${has('zip') ? bnField({ id: 'zip', name: 'zip', label: 'ZIP code', type: 'text', inputmode: 'numeric', pattern: '[0-9]{5}', autocomplete: 'postal-code', enterkeyhint: 'done', required: true, maxlength: 5, ariaInvalid: state.error === 'zip' }) : ''}
  ${bnField({ type: 'hidden', name: 'consent_version', value: c.consentVersion })}
  ${bnField({ id: 'consent', name: 'consent', type: 'checkbox', value: 'yes', required: true, ariaDescribedBy: 'status', ariaInvalid: consentInvalid, labelContent: consentLabel(c, c.consentText?.lead ?? consent.replace('Email me about', 'Contact me about my request with')) })}
  ${sms?.requireChoice ? smsChoice(sms, state.error === 'sms_consent', c)
    : sms ? bnField({ id: 'sms_consent', name: 'sms_consent', type: 'checkbox', value: 'yes', label: sms.text }) : ''}
  <div id="ts"></div>
  ${bnButton({ type: 'submit', label: cta, variant: 'primary' })}
  <p id="status" class="status${err ? ' err' : ''}" role="${err ? 'alert' : 'status'}" aria-live="${err ? 'assertive' : 'polite'}">${err}</p>
</form>
<template id="joined-tpl">${joined(c, priv)}</template>`;
}

// With host-supplied consent text the privacy sentence is "See our Privacy policy." (part of the hashed consent text).
const consentLabel = (c, text) => c.consentText
  ? html`<label for="consent">${text}</label> See our <a href="${c.privateForm && c.leadForm?.smsConsent?.requireChoice ? 'https://' + c.domain + '/privacy' : '/privacy'}">Privacy policy</a>.`
  : html`<label for="consent">${text}</label> <a href="/privacy">Privacy policy</a>.`;

/** The 6-digit verification code step (a host that confirms signups by emailed code). */
function codeForm({ email = '', error = '', errorField = 'code', inline = false } = {}) {
  const feedback = name => {
    const invalid = Boolean(error) && errorField === name;
    return {
      ariaInvalid: invalid,
      ariaDescribedBy: invalid || (error && !errorField) ? 'v-status' : inline && name === 'code' ? 'signup-note' : undefined,
      attrs: { autofocus: invalid },
    };
  };
  return html`<form id="verify" class="signup verify lf" method="post" action="/verify">
  ${error ? html`<p id="v-status" class="status err" role="alert">${error}</p>` : ''}
  ${bnField({
    id: 'v-email', name: 'email', label: 'Email', type: 'email', inputmode: 'email',
    autocomplete: 'email', autocorrect: 'off', autocapitalize: 'none', spellcheck: 'false',
    required: true, maxlength: 254, value: email, ...feedback('email'),
  })}
  ${bnField({
    id: 'v-code', name: 'code', label: '6-digit code', type: 'text', inputmode: 'numeric',
    pattern: ' *(?:[0-9] *){6}', autocomplete: 'one-time-code', enterkeyhint: 'done',
    required: true, minlength: 6, maxlength: 32, ...feedback('code'),
  })}
  ${bnButton({ type: 'submit', label: 'Confirm email', variant: 'primary' })}
  ${inline ? bnButton({ href: '/', label: 'Start signup again', variant: 'back' }) : ''}
</form>`;
}

/** /verify: enter the emailed code. */
export function codePage(c, { nonce, path = '/verify', home = '/', title = 'Enter your code', text = '', email = '', error = '', errorField }) {
  const body = html`<main id="main" tabindex="-1" class="center">${bnCard({
    variant: 'default',
    mark: markEl(c),
    title,
    subtitle: text || undefined,
    content: codeForm({ email, error, errorField }),
    back: bnButton({ href: home, icon: raw(iconReference('back')), label: 'Start signup again', variant: 'back' }),
  })}</main>`;
  return layout(c, { title: title + ' · ' + c.name, description: title, nonce, body, path, noindex: true });
}

// The builder and the original tenant template share one signup client and
// code entry form. The caller supplies only confirmation copy, never script.
export function signupEnhancement(joinedNote, { phone = false } = {}) {
  return html`<template id="joined-tpl">${joined({ joinedNote })}</template><script data-bn="signup">${raw(phone ? PHONE_CLIENT : CLIENT)}</script>`;
}

function joined(c, priv = false) {
  if (priv) {
    return bnAlert({
      tone: 'ok',
      role: 'status',
      tabindex: -1,
      icon: raw(icon('check', 22)),
      title: 'Request received.',
      message: 'Review the request under Leads in the hub.',
    });
  }
  // c.joinedNote ({ title, text }) lets a host replace the confirmation, e.g. a tenant that confirms signups by email first.
  if (c.joinedNote) {
    return html`${bnAlert({
      tone: 'ok',
      role: 'status',
      id: c.joinedNote.code ? 'signup-note' : undefined,
      tabindex: c.joinedNote.code ? undefined : -1,
      icon: raw(icon('check', 22)),
      title: c.joinedNote.title,
      message: c.joinedNote.text,
    })}${c.joinedNote.code ? codeForm({ inline: true }) : ''}`;
  }
  return bnAlert({
    tone: 'ok',
    role: 'status',
    tabindex: -1,
    icon: raw(icon('check', 22)),
    title: raw("You're on the list."),
    message: raw(`We'll email you when ${esc(c.name)} opens up.`),
  });
}

const SIGNUP_ERRORS = {
  email: 'Please enter a valid email address.',
  consent: 'Please tick the box so we can email you.',
  name: 'Please enter your name.',
  phone: 'Please enter a valid US phone number.',
  service: 'Please choose a service.',
  zip: 'Please enter a 5-digit ZIP code.',
  verify: 'We could not confirm you are human. If a “Verify you are human” box appears, tick it, then send again. JavaScript must be on.',
  // Shown while Turnstile needs a tap (interactive challenge, common in privacy browsers such as Brave).
  verifyPrompt: 'Complete the check above to continue.',
  edited: 'Your details changed during the check. Nothing was sent. Review the form and submit again.',
  interrupted: 'We could not confirm your request. It may have reached us.',
  checkInbox: 'Check your inbox before trying again.',
  rate: 'Too many attempts. Please try again in a few minutes.',
  server: 'Something went wrong on our side. Please try again.',
};

export const ERRORS = { ...SIGNUP_ERRORS, sms_consent: 'Choose Yes or No for text messages about this request.' };

function visual(c) {
  if (!c.visual?.rows?.length) return '';
  return bnSection({
    variant: 'visual',
    as: 'div',
    attrs: { 'aria-hidden': 'true' },
    content: bnCard({
      variant: 'panel',
      content: html`<div class="panel-head"><i></i><i></i><i></i><small>${c.name}</small></div>${bnGroupedList({
        inset: false,
        items: c.visual.rows.map((r) => ({
          icon: raw(icon(r.icon, 18)),
          title: r.title,
          subtitle: r.detail ?? '',
          trailing: html`<span class="tick">${raw(icon('check', 16))}</span>`,
        })),
      })}`,
    }),
  });
}

// signup.signin ({ label, href }): the apex is a centered hero of h1, subline (both from brand.description),
// the shared signup form, then a secondary sign-in text link. No eyebrow, visual, points or header login.
function signinHero(c) {
  const d = c.brand?.description ?? '';
  const i = d.indexOf('. ');
  if (i < 0) return { h1: d, sub: '' };
  // The subline is the second sentence; anything after it (t4bs: "Sign in and play.") stays in the description only.
  const rest = d.slice(i + 2);
  const j = rest.indexOf('. ');
  return { h1: d.slice(0, i + 1), sub: j < 0 ? rest : rest.slice(0, j + 1) };
}

export function landing(c, env, { nonce, state = {}, analytics = '' }) {
  const signin = c.signup?.signin;
  const signup = hasLeadPhone(c) && !c.privateForm ? PHONE_CLIENT : CLIENT;
  if (signin && !c.todo) {
    const { h1, sub } = signinHero(c);
    const hero = bnHero({
      id: 'h',
      title: h1,
      subtitle: sub || undefined,
      subtitleClass: 'lede subline',
      solo: true,
      className: 'signin-hero',
      content: html`${c.form !== false ? signupForm(c, env, state) : ''}<p class="signin"><a href="${signin.href}">${signin.label}</a></p>`,
    });
    const body = html`<div class="glow" aria-hidden="true"></div>
${nav(c, { login: false })}
<main id="main" tabindex="-1" class="wrap signin-main">${hero}</main>
${footer(c)}`;
    return layout(c, {
      title: c.brand?.description ?? c.name,
      description: c.brand?.description ?? c.name,
      nonce,
      body,
      path: '/',
      noindex: !!c.noindex,
      scripts: (c.form !== false ? `<script nonce="${esc(nonce)}">${signup}</script>` : '') + beaconTag(analytics, nonce),
    });
  }
  const todo = !!c.todo;
  const hasForm = c.form !== false;
  const title = todo ? `${c.domain} · Coming soon` : c.headline === c.name ? c.name : `${c.name} · ${c.headline}`;
  const description = c.brand?.description ?? (todo ? `${c.domain} is coming soon.` : c.idea);
  const hero = todo
    ? bnHero({
        id: 'h',
        eyebrow: eyebrow(c),
        title: c.domain,
        subtitle: "Something new is on the way. Leave your email and you'll hear first when it opens.",
        solo: true,
        content: html`${hasForm ? signupForm(c, env, state) : ''}<p class="todo">TODO(owner): product idea not provided yet. No copy is invented here.</p>`,
      })
    : bnHero({
        id: 'h',
        eyebrow: eyebrow(c),
        title: c.headline,
        subtitle: c.idea,
        solo: !c.visual,
        content: hasForm ? signupForm(c, env, state) : '',
        visual: visual(c) || undefined,
      });
  const points = todo || !c.points?.length
    ? ''
    : bnSection({
        variant: 'points',
        ariaLabel: `What ${c.name} does`,
        content: c.points.map((p, i) => bnCard({
          variant: 'point',
          badge: bnBadge({ label: p.icon ? raw(icon(p.icon, 16)) : String(i + 1), variant: 'num', ariaHidden: true }),
          title: p.title,
          titleLevel: 2,
          body: p.body,
        })),
      });
  const body = html`<div class="glow" aria-hidden="true"></div>
${nav(c)}
<main id="main" tabindex="-1" class="wrap">${hero}${points}</main>
${footer(c)}`;
  return layout(c, {
    title,
    description,
    nonce,
    body,
    path: '/',
    noindex: todo || !!c.noindex,
    scripts: (hasForm ? `<script nonce="${esc(nonce)}">${signup}</script>` : '') + beaconTag(analytics, nonce),
  });
}

export function signInLinkPage(c, { nonce, href }) {
  const body = html`<main id="main" tabindex="-1" class="center">${bnCard({
    variant: 'auth', mark: markEl(c), title: c.name,
    content: html`<div class="auth-form">${bnButton({ href, label: 'Sign in', rel: 'noreferrer' })}</div>`,
  })}</main>`;
  return layout(c, {
    title: 'Sign in · ' + c.name, description: 'Sign in to ' + c.name + '.',
    nonce, body, noindex: true, minimal: true,
  });
}

export function login(c, { nonce, host, enrolled = false, paths = OWNER_PATHS }) {
  const target = host && host.startsWith('private.') ? host : c.name;
  const submitBtn = bnButton({
    id: 'passkey-btn',
    type: 'submit',
    variant: 'primary',
    content: html`<span class="btn-ic" aria-hidden="true">${raw(icon('lock', 16))}</span><span class="btn-label">Sign in with passkey</span>`,
  });
  const body = html`<main id="main" tabindex="-1" class="center">${bnCard({
    variant: 'auth',
    mark: markEl(c),
    eyebrow: c.domain === 'greenput.com' ? 'GreenPut' : 'Welcome back',
    title: c.domain === 'greenput.com' ? 'Owner sign in' : 'Sign in',
    titleLevel: 1,
    subtitle: c.domain === 'greenput.com'
      ? 'Use your owner passkey to open the private hub.'
      : `Use the passkey already on this device to continue to ${target}.`,
    content: html`<form id="passkey-login" class="auth-form" method="post" action="${paths.auth}/login/verify" novalidate>
    <input id="passkey-user" class="webauthn-fill" type="text" name="username" autocomplete="username webauthn" tabindex="-1" aria-label="Username (passkey autofill)" value="">
    ${submitBtn}
    <p id="auth-status" class="status" role="status" aria-live="polite"></p>
  </form>
  <noscript><p class="noscript-note">Passkey sign-in needs JavaScript. Turn it on and reload this page.</p></noscript>
  ${enrolled ? '' : bnButton({ href: paths.setup, label: 'Set up a passkey', variant: 'quiet' })}`,
    meta: html`${raw(icon('shield', 14))}<span>Secured by BaseNative</span>`,
    back: bnButton({ href: `https://${c.domain}/`, icon: raw(iconReference('back')), label: `Back to ${c.name}`, variant: 'back' }),
  })}</main>`;
  return layout(c, {
    title: `Sign in · ${c.name}`,
    description: `Sign in to ${c.name} with your passkey.`,
    nonce,
    body,
    path: paths.login,
    noindex: true,
    // t4bs/T763800: on private.t4bs.com the login page names itself there (canonical + og:url),
    // like the game pages. Other sites keep the apex og:url and no canonical. og:image stays the apex brand card.
    ...(host === 'private.t4bs.com' && c.domain === 't4bs.com' ? { canonicalHost: host, canonicalOnNoindex: true } : {}),
    scripts: `<script nonce="${esc(nonce)}">${authClientScript(paths.auth)}</script>`,
  });
}

export function ownerSetup(c, { nonce, signedIn = false, email = '', paths = OWNER_PATHS }) {
  const submitBtn = bnButton({
    id: 'enroll-btn',
    type: 'submit',
    variant: 'primary',
    content: html`<span class="btn-ic" aria-hidden="true">${raw(icon('lock', 16))}</span><span class="btn-label">Create passkey</span>`,
  });
  const body = html`<main id="main" tabindex="-1" class="center">${bnCard({
    variant: 'auth',
    mark: markEl(c),
    eyebrow: 'Owner access',
    title: 'Set up a passkey',
    titleLevel: 1,
    subtitle: `This adds a passkey on this device for the owner of ${c.name}. ${signedIn ? 'You’re already signed in, so no setup token is needed.' : 'You’ll need the setup token.'}`,
    content: html`<form id="passkey-enroll" class="setup-form" method="post" action="${paths.auth}/register/verify" novalidate>
    ${bnField({ id: 'enroll-email', name: 'email', label: 'Owner email', type: 'email', autocomplete: 'username email', required: true, maxlength: 254, spellcheck: 'false', value: email || undefined, variant: 'control' })}
    ${signedIn ? '' : bnField({ id: 'setup-token', name: 'setupToken', label: 'Setup token', type: 'password', autocomplete: 'one-time-code', required: true, maxlength: 256, variant: 'control' })}
    ${submitBtn}
    <p id="auth-status" class="status" role="status" aria-live="polite"></p>
  </form>
  ${bnButton({ href: paths.login, label: 'Back to sign in', variant: 'quiet' })}`,
    meta: html`${raw(icon('shield', 14))}<span>Secured by BaseNative</span>`,
  })}</main>`;
  return layout(c, {
    title: `Set up a passkey · ${c.name}`,
    description: `Register an owner passkey for ${c.name}.`,
    nonce,
    body,
    path: paths.setup,
    noindex: true,
    scripts: `<script nonce="${esc(nonce)}">${authClientScript(paths.auth)}</script>`,
  });
}

// Use the existing signup notice for both legacy and declarative sites.
// Neither renderer publishes proposals from the compliance draft inventory.
function privacyNotice(c, analytics) {
  const content = c.form === false
    ? html`<p>${c.name} does not collect visitor email addresses or run a public signup form.</p>
  <p>Standard server logs may record technical request metadata to keep the service reliable and protected against abuse.</p>`
    : html`<p>When you join the ${c.name} list we store the email address you give us, the optional details you add, which site you signed up on, the time, and a one-way hash of your IP address used only to stop abuse.</p>
  <p>We use it only to tell you about ${c.name}. We do not sell or share it. Every email has an unsubscribe link, and you can ask us to delete your details at any time.</p>
  <p>To leave the list, use the unsubscribe link in any email we send, or reply to it and ask us to delete your details.</p>
  <p>Spam protection is provided by Cloudflare Turnstile.</p>`;
  const stats = analytics
    ? html`<p>We use Cloudflare Web Analytics to count visits. It does not use cookies or track you across sites. Cloudflare: “Cloudflare Web Analytics does not use any client-side state, such as cookies or localStorage, to collect usage metrics.” (<a href="https://www.cloudflare.com/web-analytics/">source</a>)</p>`
    : '';
  return html`${content}${stats}`;
}

function serviceTerms(c) {
  return html`<p>These terms govern your use of ${c.domain} and the ${c.name} service, which is operated as a sole proprietorship.</p>
  <p>By using the site you agree to these terms and our <a href="/privacy">Privacy policy</a>.</p>`;
}

export function publishedNotice(c, key, hasTerms = false) {
  if (key === 'privacy') return privacyNotice(c, false);
  if (key !== 'terms') return '';
  // Only sites with a legalName previously published the standard terms.
  if (c.legalName) return serviceTerms(c);
  if (hasTerms) return html`<p>These terms cover text confirmations for ${c.name} service requests. See our <a href="/privacy">Privacy policy</a> for how we use your information.</p>`;
  return html`<p>${c.name} has not published separate terms of service on this page.</p>
    <p>For information about signing up and managing your data, see the <a href="/privacy">Privacy policy</a>.</p>`;
}

export function privacy(c, { nonce, analytics = '' }) {
  const body = html`${nav(c)}<main id="main" tabindex="-1" class="wrap prose">
  <h1>Privacy</h1>
  ${privacyNotice(c, analytics)}
</main>${footer(c)}`;
  return layout(c, { title: `Privacy · ${c.name}`, description: `How ${c.name} handles your data.`, nonce, body, path: '/privacy', noindex: true, scripts: beaconTag(analytics, nonce) });
}

export function terms(c, { nonce, analytics = '' }) {
  const body = html`${nav(c)}<main id="main" tabindex="-1" class="wrap prose">
  <h1>Terms of Service</h1>
  ${serviceTerms(c)}
</main>${footer(c)}`;
  return layout(c, { title: `Terms · ${c.name}`, description: `Terms of service for ${c.name}.`, nonce, body, path: '/terms', noindex: true, scripts: beaconTag(analytics, nonce) });
}

export function message(c, { nonce, title, text, status = 'Not found', path = '/', home = '/' }) {
  const body = html`<main id="main" tabindex="-1" class="center">${bnCard({
    variant: 'default',
    mark: markEl(c),
    title,
    subtitle: text,
    back: bnButton({ href: home, icon: raw(iconReference('back')), label: `Back to ${c.name}`, variant: 'back' }),
  })}</main>`;
  return layout(c, { title: `${status} · ${c.name}`, description: text, nonce, body, path, noindex: true });
}

const ACTION_LABEL = { confirm_contractor: 'Accept this booking', confirm_homeowner: 'Confirm my booking', cancel_contractor: 'Cancel this booking', cancel_homeowner: 'Cancel this booking', spam: 'Flag as spam' };
/** Signed booking-link page. d is dl-leads' /booking answer: GET shows what the link does, POST shows the result. */
/** A notice page with at most one POST button (e.g. confirm your email, send a new link). Nothing happens on GET. */
export function actionPage(c, { nonce, title, text, path = '/', home = '/', homeAction, action = null, links = [] }) {
  const form = action ? html`<form method="post" action="${action.href}">${bnButton({ type: 'submit', label: action.label, variant: 'primary' })}</form>` : '';
  const body = html`<main id="main" tabindex="-1" class="center">${bnCard({
    variant: 'default',
    mark: markEl(c),
    title,
    subtitle: text,
    content: html`${form}${links.length ? html`<p class="muted">${links.map((l) => html`<a href="${l.href}">${l.label}</a> `)}</p>` : ''}`,
    back: homeAction
      ? bnButton({ href: home, label: homeAction, variant: 'primary' })
      : bnButton({ href: home, icon: raw(iconReference('back')), label: `Back to ${c.name}`, variant: 'back' }),
  })}</main>`;
  return layout(c, { title: title + ' · ' + c.name, description: text, nonce, body, path, noindex: true });
}

export function bookingPage(c, { nonce, path, home, token, act, d }) {
  let title; let text; let forms = '';
  const form = (t, action) => html`<form method="post" action="/b/${t}">${bnButton({ type: 'submit', label: ACTION_LABEL[action], variant: 'primary' })}</form>`;
  if (act) {
    title = d.title ?? 'No change'; text = d.text ?? 'This link is not valid.';
    if (d.ok && d.next?.token) forms = html`<p class="muted">Changed your mind?</p>${form(d.next.token, d.next.action)}`;
  } else if (d.ok) {
    title = c.name; text = `${d.tenant}: ${d.service || 'service request'}${d.zip ? ` in ${d.zip}` : ''}. ${d.status === 'open' ? 'Press the button to continue.' : d.status === 'committed' ? 'This booking is already confirmed.' : `This booking is ${d.status}.`}`;
    if (d.status === 'open' || (d.status === 'committed' && d.action.startsWith('cancel'))) forms = form(token, d.action);
  } else { title = 'Link not valid'; text = 'This link is invalid or has expired.'; }
  const body = html`<main id="main" tabindex="-1" class="center">${bnCard({
    variant: 'default',
    mark: markEl(c),
    title,
    subtitle: text,
    content: forms,
    back: bnButton({ href: home, icon: raw(iconReference('back')), label: `Back to ${c.name}`, variant: 'back' }),
  })}</main>`;
  return layout(c, { title: `${title} · ${c.name}`, description: text, nonce, body, path, noindex: true });
}

/** Owner-area URLs: private.<domain> serves the hub at the root; legacy apex-owner sites keep /app. */
export const OWNER_PATHS = { hub: '/', leads: '/leads', csv: '/leads.csv', login: '/login', setup: '/owner-setup', logout: '/logout', auth: '/api/auth' };
export const LEGACY_PATHS = { hub: '/app/', leads: '/app/leads', csv: '/app/leads.csv', login: '/login', setup: '/owner-setup', logout: '/logout', auth: '/api/auth' };

/** Owner-area URLs when the shared hub is mounted next to a separate app on private.<domain>. */
export const mountPaths = (prefix) => {
  const p = String(prefix || '/owner').replace(/\/+$/, '') || '/owner';
  return { hub: p, leads: `${p}/leads`, csv: `${p}/leads.csv`, login: `${p}/login`, setup: `${p}/owner-setup`, logout: `${p}/logout`, auth: `${p}/api/auth` };
};

const ownerIcons = ['inbox', 'lock', 'layers', 'spark', 'trend', 'shield', 'calendar', 'clock', 'card', 'check', 'outward', 'arrow', 'back', 'down', 'system', 'light', 'dark'];
const ownerIcon = (name, size) => iconReference(ownerIcons.includes(name) ? name : 'spark', size);

export function bnOwnerNavigation(items, path) {
  const active = items.filter(i=>path===i.href || (i.href!=='/' && path.startsWith(i.href+'/')))
    .sort((a,b)=>b.href.length-a.href.length)[0];
  return html`<nav data-bn="owner-navigation" aria-label="Owner navigation">${items.map(i=>
    html`<a href="${i.href}"${i===active ? html` aria-current="${i.href===path?'page':'location'}"` : ''}>${i.title}</a>`)}</nav>`;
}

export function ownerPage(c, { nonce, email, context, paths, title, path, content, pageOnly = false, picker = false, scripts, navigation = paths.navigation, mainClass, actionsUrl }) {
  const body = html`${raw(iconSprite(picker ? [...ownerIcons, ...pickerIcons] : ownerIcons))}
    ${ownerBar(c, null, paths)}
    <main id="main" tabindex="-1" class="wrap page${mainClass ? ' '+mainClass : ''}"${actionsUrl ? html` data-actions-url="${actionsUrl}"` : ''}>
      ${navigation?.length ? bnOwnerNavigation(navigation,path) : ''}${content}</main>
    ${bnFooter({ className: 'owner-footer', content: html`<span>${context ?? html`Signed in as <bdi>${email}</bdi>`}</span>${bnAppearance(pageOnly)}` })}`;
  return layout(c, { title: `${title} · ${c.name}`, description: 'Private area.', nonce, body, path,
    bodyClass: 'owner-portal', scripts, noindex: true, mountedOwner: paths.hub === '/owner', pageOnly, picker, pickerSymbolsIncluded: picker, ownerNavigation: !!navigation?.length });
}

export function hub(c, { nonce, email, total, stats, links = [], paths = LEGACY_PATHS }) {
  const st = stats ?? { total, last7: null, last1: null };
  const card = (href, ic, title, text, ext = false) => bnCard({
    variant: 'hub',
    href,
    rel: ext ? 'noopener' : undefined,
    icon: raw(ownerIcon(ic, 18)),
    title,
    subtitle: text,
    trailingIcon: raw(ownerIcon(ext ? 'outward' : 'arrow', 18)),
  });
  const content = html`<div class="owner-heading">
    <h1>Private hub</h1>
    ${bnButton({ href: `https://${c.domain}/`, label: 'View public page', variant: 'ghost', size: 'medium',
      rel: 'noopener', iconEnd: raw(ownerIcon('outward', 16)) })}
  </div>
  <p class="sub">${c.leadsScope === 'all' ? 'Confirmed signups across all sites' : `Confirmed signups on ${c.domain}`}</p>
  ${st.unavailable ? bnAlert({
    className: 'owner-retry', title: 'Signup counts unavailable',
    message: 'Try again to see the latest totals. Your shortcuts are still available.',
    actions: [{ href: paths.hub, label: 'Retry counts' }],
  }) : st.last7 === null ? '' : bnStatGrid({
    ariaLabel: 'Signups',
    stats: [
      { label: 'Total signups', value: st.total },
      { label: 'Last 7 days', value: st.last7 },
      { label: 'Last 24 hours', value: st.last1 },
    ],
  })}
  <h2>Shortcuts</h2>
  ${bnSection({
    variant: 'hub',
    content: html`${c.form === false && !c.privateForm && c.leadsScope !== 'all' ? '' : card(paths.leads, 'inbox', 'Leads', 'Review signups, search contacts and export CSV')}
    ${c.privateForm && paths.hub === OWNER_PATHS.hub ? card(PRIVATE_FORM_PATH, 'spark', 'Pilot lead form', 'Send a test lead through the live pipeline') : ''}
    ${links.map((l) => card(l.href, l.icon ?? 'layers', l.title, l.text))}
    ${c.privateUrl && paths === LEGACY_PATHS ? card(c.privateUrl, 'lock', `Open ${c.privateLabel ?? 'the current site'}`, new URL(c.privateUrl).host + ' · behind the same login', true) : ''}`,
  })}`;
  return ownerPage(c, { nonce, email, paths, title: 'Welcome back · Private hub', content, path: paths.hub });
}

/** Owner-only pilot lead form (content.privateForm): the public form, behind the owner login on private.<domain>. */
export function leadFormPage(c, env, { nonce, state = {}, email, paths = OWNER_PATHS }) {
  const body = html`<div class="app">
${ownerBar(c, email, paths)}
<main id="main" tabindex="-1" class="wrap page">
  <h1>Pilot lead form</h1>
  <p class="sub">Only you can see this form. Submitting creates a real lead. Use an address you control. <a href="${paths.hub}">Back to the hub</a></p>
  ${signupForm(c, env, state, true)}
</main></div>`;
  return layout(c, { title: `Pilot lead form · ${c.name}`, description: 'Private area.', nonce, body, path: PRIVATE_FORM_PATH, noindex: true, scripts: `<script nonce="${esc(nonce)}">${signupClient({ requireChoice: c.leadForm?.smsConsent?.requireChoice, request: true, phone: hasLeadPhone(c) })}</script>` });
}

const signupDate = new Intl.DateTimeFormat('en-US', {
  month: 'short', day: 'numeric', year: 'numeric', timeZone: 'America/Los_Angeles',
});
const signupTime = new Intl.DateTimeFormat('en-US', {
  hour: 'numeric', minute: '2-digit', timeZone: 'America/Los_Angeles',
});
function signedUp(iso) {
  if (!iso) return 'Unknown';
  const date = new Date(/(?:Z|[+-]\d{2}:\d{2})$/i.test(iso) ? iso : iso + 'Z');
  if (Number.isNaN(date.getTime())) return 'Unknown';
  return html`<time datetime="${date.toISOString()}">${signupDate.format(date)} <span>${signupTime.format(date)}</span></time>`;
}

const STATE_LABELS = { confirmed: 'Confirmed', pending: 'Pending confirmation', unsubscribed: 'Unsubscribed', suppressed: 'Suppressed' };
const REASON_LABELS = { hard_bounce: 'hard bounces', complaint: 'complaints', soft_bounce_limit: 'repeated soft bounces' };
const stateLine = (states, suppression) => {
  const entries = Object.entries(states ?? {}).filter(([, n]) => n > 0);
  const listed = suppression?.total > 0;
  if (!entries.some(([k]) => k !== 'confirmed') && !listed) return '';
  const reasons = Object.entries(REASON_LABELS).filter(([k]) => suppression?.[k] > 0)
    .map(([k, l]) => suppression[k] + ' ' + l);
  return html`${bnAccordion({ summary: html`Signup status${states?.pending ? ` · ${states.pending} pending confirmation` : ''}`, className: 'owner-states', id: 'by-state', content: html`
    <dl>${entries.map(([k, n]) => html`<div><dt>${STATE_LABELS[k] ?? k}</dt><dd>${n}</dd></div>`)}</dl>
    ${listed ? html`<p>Suppression list across all sites · ${suppression.total} hashed addresses${reasons.length ? ' (' + reasons.join(', ') + ')' : ''}.</p>` : ''}
  ` })}`;
};

// Keep one table and one set of column names. Skip optional columns when none
// of the returned records supplied them. Mobile rows also omit empty fields.
function leadRecords(leads, scopeAll) {
  const optional = [['phone', 'Phone'], ['zip', 'ZIP'], ['interest', 'Interested in']];
  const columns = optional.map(([key, label]) => ({ key, label, visible: leads.some(row => row[key]) }));
  const nil = raw('<span class="nil"><span aria-hidden="true">—</span><span class="sr-only">None</span></span>');
  const hide = raw(' hidden');
  return html`<div class="owner-records" role="region" aria-label="Leads table">
    <table class="table" role="table">
      <caption class="sr-only">Leads, newest first. Times are Pacific.</caption>
      <thead role="rowgroup"><tr role="row">
        <th scope="col" role="columnheader">Contact</th>
        ${columns.map(({ label, visible }) => html`<th scope="col" role="columnheader"${visible ? '' : hide}>${label}</th>`)}
        <th scope="col" role="columnheader"${scopeAll ? '' : hide}>Site</th>
        <th scope="col" role="columnheader">Signed up</th>
      </tr></thead>
      <tbody role="rowgroup">${leads.map(row => html`<tr role="row">
        <th scope="row" role="rowheader">
          <span data-label="Name">${row.name}</span>
          <bdi data-label="Email">${row.email}</bdi>
        </th>
        ${columns.map(({ key, label, visible }) => html`<td role="cell" data-label="${label}"${visible ? '' : hide}
            ${row[key] ? '' : raw('data-missing')}>${row[key] || nil}</td>`)}
        <td role="cell" data-label="Site"${scopeAll ? '' : hide}>${bnBadge({ label: row.source, variant: 'src' })}</td>
        <td role="cell" data-label="Signed up">${signedUp(row.created_at)}</td>
      </tr>`)}</tbody>
    </table>
  </div>`;
}

export function leadsView(c, { nonce, data, email, source, q, sources = [], paths = LEGACY_PATHS, unavailable }) {
  const scopeAll = c.leadsScope === 'all';
  const selected = scopeAll ? source : '';
  const query = q?.trim() || '';
  const qs = (site, term = query) => {
    const p = new URLSearchParams({ ...(site ? { source: site } : {}), ...(term ? { q: term } : {}) }).toString();
    return p ? `?${p}` : '';
  };
  const chip = (site) => {
    const active = site === (selected || '');
    return bnButton({ href: paths.leads + qs(site), label: site || 'All', variant: 'chip',
      ariaCurrent: active ? 'page' : undefined, icon: active ? raw(ownerIcon('check', 15)) : undefined });
  };
  const count = unavailable ? 0 : data.leads.length;
  const heading = html`<a class="back-link" href="${paths.hub}">${raw(ownerIcon('back'))}Private hub</a>
  <div class="owner-heading">
    <h1>Leads</h1>
    ${count ? bnButton({ href: paths.csv + qs(selected), label: 'Export CSV', variant: 'ghost', size: 'medium' }) : ''}
  </div>
  <p class="sub">${scopeAll && !selected ? 'Confirmed signups across all sites' : `Confirmed signups on ${selected || c.domain}`}</p>`;
  if (unavailable) {
    const csv = unavailable === 'csv';
    const title = csv ? 'CSV unavailable' : 'Leads unavailable';
    const actions = [{ href: (csv ? paths.csv : paths.leads) + qs(selected), label: csv ? 'Retry export' : 'Retry leads' }];
    if (csv) actions.push({ href: paths.leads + qs(selected), label: 'Back to leads', variant: 'ghost' });
    const content = html`${heading}${bnAlert({
      className: 'owner-retry', title,
      message: csv ? 'We could not prepare the download. Try again or return to the list.' : 'We could not load the signups. Try again in a moment.',
      actions,
    })}`;
    return ownerPage(c, { nonce, email, paths, title, content, path: csv ? paths.csv : paths.leads });
  }
  const filtered = selected || query;
  const content = html`${heading}
  ${bnStatGrid({
    ariaLabel: 'Lead metrics',
    stats: [
      { label: 'Total signups', value: data.stats.total },
      { label: 'Last 7 days', value: data.stats.last7 },
      { label: 'Last 24 hours', value: data.stats.last1 },
      ...(scopeAll && !selected ? [{ label: 'Sites with signups', value: data.stats.sources }] : []),
    ],
  })}
  ${stateLine(data.states, data.suppression)}
  ${scopeAll ? bnAccordion({ className: 'owner-states owner-filter', summary: html`Filter by site · ${selected || 'All sites'}`, content: html`<nav class="chips" aria-label="Filter by site">${chip('')}${sources.map(chip)}</nav>` }) : ''}
  <div class="owner-tools">
    <div><h2>${query ? 'Search results' : 'Recent signups'}</h2>
      <p class="sub">${count === 500 ? 'Newest 500 shown' : `${count} ${count === 1 ? 'record' : 'records'}`} · Pacific time</p>
    </div>
    <search>
      <form class="search" method="get" action="${paths.leads}">
        ${selected ? bnField({ type: 'hidden', name: 'source', value: selected }) : ''}
        <label class="sr-only" for="q">Search leads</label>
        <input id="q" name="q" type="search" value="${query}" placeholder="Search email or name" autocorrect="off" autocapitalize="none" spellcheck="false" enterkeyhint="search">
        ${bnButton({ type: 'submit', label: 'Search', variant: 'ghost' })}
        ${query ? bnButton({ href: paths.leads + qs(selected, ''), label: 'Clear search', variant: 'borderless', size: 'medium' }) : ''}
      </form>
    </search>
  </div>
  ${count ? leadRecords(data.leads, scopeAll) : html`<div class="owner-empty">
    ${raw(ownerIcon('inbox', 24))}
    <h2>${filtered ? 'No matching signups' : 'No signups yet.'}</h2>
    <p class="sub">${query ? 'Try another name or email address.' : selected ? 'Choose another site to see its signups.' : 'New signups appear here after email confirmation.'}</p>
  </div>`}`;
  return ownerPage(c, { nonce, email, paths, title: 'Leads', content, path: paths.leads });
}

// Progressive enhancement for the lead form. Turnstile's script is loaded
// only when someone starts filling the form, so the landing itself makes no
// third-party request. Without JS, validation and redirects work via 303;
// Turnstile verification requires JS when TURNSTILE_SITE_KEY is configured.
const authClientScript = (auth = '/api/auth') => `(()=>{const AUTH=${JSON.stringify(auth)};const lf=document.getElementById('passkey-login');const ef=document.getElementById('passkey-enroll');const st=document.getElementById('auth-status');if(!st)return;
const back=()=>{try{const n=new URLSearchParams(location.search).get('next')||'';if(n.startsWith('/')&&!n.startsWith('//')&&!n.includes('\\\\')&&!n.includes(':')&&!/%2f|%5c/i.test(n))return n}catch(e){}return ''};
const btnOf=(f)=>f&&f.querySelector('button[type="submit"]');
const labelOf=(b)=>b&&b.querySelector('.btn-label');
const UNSUP="Passkeys aren\u2019t supported in this browser. Use a current version of Safari, Chrome, Edge or Firefox, or open this page on a device with a passkey.";const say=(m,err)=>{st.className=err?'status err':(m?'status ok':'status');st.setAttribute('role',err?'alert':'status');st.textContent=m||''};
const human=(msg,fallback)=>{const t=String(msg||'');if(/not recognised|not recognized|not registered/i.test(t))return"That passkey isn't registered for this site.";if(/allowlisted owner/i.test(t))return"That email isn't authorized to set up a passkey on this site.";if(/setup token|owner session/i.test(t))return"That setup token isn't valid.";return t||fallback};
const dec=(s)=>{const p=s.replace(/-/g,'+').replace(/_/g,'/');const b=atob(p+'='.repeat((4-p.length%4)%4));return Uint8Array.from(b,c=>c.charCodeAt(0))};
const enc=(buf)=>{const u=new Uint8Array(buf);let b='';for(let i=0;i<u.length;i++)b+=String.fromCharCode(u[i]);return btoa(b).replace(/\\+/g,'-').replace(/\\//g,'_').replace(/=+$/,'')};
const setBusy=(btn,busy,label,ok)=>{if(!btn)return;if(btn.id==='passkey-btn'){btn.setAttribute('aria-disabled',busy||ok?'true':'false')}else{btn.disabled=!!busy||!!ok}btn.setAttribute('aria-busy',busy?'true':'false');btn.classList.toggle('ok',!!ok);let spin=btn.querySelector('.spin');if(busy&&!spin){spin=document.createElement('span');spin.className='spin';spin.setAttribute('aria-hidden','true');const ic=btn.querySelector('.btn-ic');if(ic){spin.ic=ic;ic.replaceWith(spin)}else btn.prepend(spin)}if(!busy&&spin){if(spin.ic&&spin.replaceWith)spin.replaceWith(spin.ic);else spin.remove()}if(label&&labelOf(btn))labelOf(btn).textContent=label};
let cond=null;let condOk=false;let modal=false;
async function runLogin(mediation,ac){const conditional=mediation==='conditional';const btn=btnOf(lf);let touched=false;if(!window.PublicKeyCredential){if(!conditional)say(UNSUP,false);return}
if(!conditional){modal=true;if(cond){const c=cond;cond=null;c.ac.abort();await Promise.race([c.done.catch(()=>{}),new Promise(res=>setTimeout(res,2000))])}setBusy(btn,true,'Waiting for passkey…');touched=true;say('Waiting for your passkey…',false)}
try{const optRes=await fetch(AUTH+'/login/options',{method:'POST',headers:{'content-type':'application/json'},body:'{}'});const opt=await optRes.json();if(!optRes.ok||!opt.ok){if(!conditional)say(human(opt.message,'Could not start passkey sign-in.'),true);return}
if(conditional&&(modal||!ac||ac.signal.aborted))return;
const cred=await navigator.credentials.get({mediation,signal:conditional?ac.signal:undefined,publicKey:{challenge:dec(opt.challenge),rpId:opt.rpId,userVerification:'preferred',allowCredentials:(opt.allowCredentials||[]).map(c=>({id:dec(c.id),type:'public-key'}))}});
if(!cred)return;const r=cred.response;if(conditional&&btn){setBusy(btn,true,'Waiting for passkey…');touched=true;say('Waiting for your passkey…',false)}
const vRes=await fetch(AUTH+'/login/verify',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({credentialId:cred.id,challenge:opt.challenge,clientDataJSON:enc(r.clientDataJSON),authenticatorData:enc(r.authenticatorData),signature:enc(r.signature)})});
const v=await vRes.json();if(vRes.ok&&v.ok){setBusy(btn,false,'Signed in',true);say('Signed in. Taking you through…',false);const go=()=>location.assign(back()||v.redirect||'/');if(window.matchMedia&&matchMedia('(prefers-reduced-motion:reduce)').matches)go();else setTimeout(go,400);return}say(human(v.message,"That passkey isn't registered for this site."),true)}catch(e){if(!conditional)say(e&&e.name==='NotAllowedError'?'Passkey prompt was dismissed.':'Sign-in didn’t complete. Try again.',true)}finally{const done=!!(btn&&btn.classList.contains('ok'));if(!conditional){modal=false;if(!done)setTimeout(startConditional,0)}if(touched&&btn&&!done){if(btn.id==='passkey-btn')btn.removeAttribute('aria-disabled');else btn.disabled=false;btn.setAttribute('aria-busy','false');const spin=btn.querySelector('.spin');if(spin){if(spin.ic&&spin.replaceWith)spin.replaceWith(spin.ic);else spin.remove()}if(labelOf(btn)&&labelOf(btn).textContent!=='Signed in')labelOf(btn).textContent='Sign in with passkey'}}}
// One WebAuthn request at a time: the browser refuses a second get() while one is pending
// ("A request is already pending"), so the passkey button first aborts the conditional
// (autofill) request and waits for it to settle, and autofill never starts during a click.
function startConditional(){if(!condOk||modal||cond)return;const ac=new AbortController();const c={ac,done:Promise.resolve()};cond=c;c.done=runLogin('conditional',ac).finally(()=>{if(cond===c)cond=null})}
if(lf){lf.addEventListener('submit',(e)=>{e.preventDefault();if(modal)return;void runLogin('optional')});const lb=btnOf(lf);if(!window.PublicKeyCredential){if(lb)lb.setAttribute('aria-disabled','true');say(UNSUP,false)}if(lb&&lb.focus){if(lb.classList.add){lb.classList.add('is-load-focus');lb.addEventListener('blur',()=>lb.classList.remove('is-load-focus'),{once:true})}try{lb.focus({preventScroll:true})}catch(e){lb.focus()}}
if(window.PublicKeyCredential&&PublicKeyCredential.isConditionalMediationAvailable){PublicKeyCredential.isConditionalMediationAvailable().then(ok=>{condOk=!!ok;startConditional()}).catch(()=>{})}}
if(ef){ef.addEventListener('submit',async(e)=>{e.preventDefault();const btn=btnOf(ef);if(!window.PublicKeyCredential){say('Passkeys are not supported in this browser.',true);return}
const email=ef.email.value.trim();const tf=ef.setupToken;const setupToken=tf?tf.value.trim():'';if(!email||!ef.email.checkValidity()){ef.email.setAttribute('aria-invalid','true');say('Enter the owner email for this site.',true);ef.email.focus();return}ef.email.removeAttribute('aria-invalid');
if(tf){if(!setupToken){tf.setAttribute('aria-invalid','true');say('Enter the setup token.',true);tf.focus();return}tf.removeAttribute('aria-invalid')}
setBusy(btn,true,'Creating passkey…');say('Waiting for your device…',false);
try{const optRes=await fetch(AUTH+'/register/options',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({email,setupToken})});const opt=await optRes.json();if(!optRes.ok||!opt.ok){say(human(opt.message,'Cannot register a passkey right now.'),true);return}
const cred=await navigator.credentials.create({publicKey:{challenge:dec(opt.challenge),rp:{id:opt.rpId,name:opt.rpName},user:{id:dec(opt.userId),name:email,displayName:email},pubKeyCredParams:[{type:'public-key',alg:-7}],authenticatorSelection:{residentKey:'preferred',userVerification:'preferred'},attestation:'none'}});
if(!cred||!cred.response.getPublicKey){say('This browser did not return a passkey public key.',true);return}
const spki=cred.response.getPublicKey();const alg=cred.response.getPublicKeyAlgorithm?cred.response.getPublicKeyAlgorithm():-7;
const vRes=await fetch(AUTH+'/register/verify',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({credentialId:cred.id,email,setupToken,challenge:opt.challenge,clientDataJSON:enc(cred.response.clientDataJSON),publicKeySpki:enc(spki),alg})});
const v=await vRes.json();if(vRes.ok&&v.ok){setBusy(btn,false,'Passkey ready',true);say('Passkey saved. Taking you through…',false);const go=()=>location.assign(back()||v.redirect||'/');if(window.matchMedia&&matchMedia('(prefers-reduced-motion:reduce)').matches)go();else setTimeout(go,400);return}say(human(v.message,'Passkey registration failed.'),true)}catch(err){say(err&&err.name==='NotAllowedError'?'Passkey creation was dismissed.':'Passkey registration didn’t complete. Try again.',true)}finally{if(btn&&!btn.classList.contains('ok')){btn.disabled=false;btn.setAttribute('aria-busy','false');const spin=btn.querySelector('.spin');if(spin)spin.remove();if(labelOf(btn))labelOf(btn).textContent='Create passkey'}}})}
})();`;

// Only the private form that requests a decision gets the extra validation.
const SMS_VALIDATION = `const sms=Array.from(f.elements.sms_consent);
for(const el of sms)el.addEventListener('change',()=>{
  for(const option of sms)option.removeAttribute('aria-invalid');
  if(s.textContent===MSG.sms_consent)say('',false)
});
function checkChoice(data){
  if(data.getAll('consent').length!==1||data.get('consent')!=='yes'){
    co.setAttribute('aria-invalid','true');say(MSG.consent,true);co.focus();return false
  }
  const values=data.getAll('sms_consent');
  if(values.length===1&&['yes','no'].includes(values[0]))return true;
  for(const el of sms)el.setAttribute('aria-invalid','true');
  say(MSG.sms_consent,true);sms[0]?.focus();return false
}
`;

// Refocusing an already active email field leaves a below-fold validation
// message out of sight. Move only enough to show both, without scrolling the
// focused control away when zoom or the keyboard leaves too little space.
const SIGNUP_VISIBILITY = `const reveal=()=>{
  const header=document.querySelector('.nav-chrome,.bar')?.getBoundingClientRect().height??0;
  if(f.getBoundingClientRect?.().height+header<=(window.visualViewport?.height??window.innerHeight))
    f.scrollIntoView?.({block:'nearest',inline:'nearest',behavior:'instant'})
};
`;

// Opt-in feedback for request forms. Keep the live region outside the busy
// button so its updates are announced even when that button is disabled.
const REQUEST_FEEDBACK = `
let slow;
let problem;
// The widget may disappear between polls. End this attempt rather than
// throwing from the interval forever with the submit button disabled.
const readToken=()=>{try{return turnstile.getResponse(wid)}catch{tsBad=true;return ''}};
const widgetFailed=()=>{ready=null;wid=undefined;inter=false;tsErr=false};
// The live region travels to the invalid control. Keep other descriptions
// (such as SMS terms) intact without reading a phone error for every input.
const describeProblem=()=>{
  for(const el of f.querySelectorAll('[aria-invalid=true],[aria-describedby~="status"]')){
    const ids=(el.getAttribute('aria-describedby')||'').split(/\\s+/).filter(id=>id&&id!=='status');
    if(el.getAttribute('aria-invalid')==='true')ids.push('status');
    if(ids.length)el.setAttribute('aria-describedby',ids.join(' '));
    else el.removeAttribute('aria-describedby')
  }
};
const positionFeedback=(msg,isErr)=>{
  if(!msg){
    for(const el of f.querySelectorAll?.('[aria-invalid=true]')||[])el.removeAttribute('aria-invalid');
    if(problem){describeProblem();btn.after(s)}
    problem=null;
    return
  }
  const field=isErr&&f.querySelector('[aria-invalid=true]');
  if(field){
    describeProblem();
    problem=field;
    const row=field.closest('fieldset')||field.closest('.lf-row,.consent');
    row?.after(s);
    field.scrollIntoView({block:'center',behavior:'instant'})
  }else if(!inter){
    s.scrollIntoView?.({block:'nearest',behavior:'instant'})
  }
};
const clearProblem=e=>{
  if(problem&&e.target.name===problem.name)say('',false)
};
f.addEventListener('input',clearProblem);
f.addEventListener('change',clearProblem);
const restoreFocus=()=>{
  if(!s.classList.contains('err'))return;
  const target=problem||btn;
  if(!document.activeElement||document.activeElement===document.body)target.focus({preventScroll:true})
};
const label=t=>{
  if(!btn||btn.textContent===t)return;
  btn.textContent=t;
  if(btn.disabled&&window.matchMedia?.('(prefers-reduced-motion: no-preference)').matches){
    const spinner=document.createElement('span');
    spinner.className='spin';
    spinner.setAttribute('aria-hidden','true');
    btn.prepend(spinner)
  }
};
const progress=(text,detail)=>{
  clearTimeout(slow);
  label(text);
  say(detail,false);
  slow=setTimeout(()=>{
    if(text===VERIFY&&inter)return;
    say(text===VERIFY?'Still verifying. Nothing has been sent yet.':'Still waiting for confirmation. Please keep this page open.',false)
  },7000)
};
const verifying=()=>progress(VERIFY,inter?MSG.verifyPrompt:'Verifying your request before sending.');
`;

const phoneClient = phoneInputSource + `for(const el of f.querySelectorAll('input[type="tel"][data-bn-phone="US"]'))bindPhoneInput(el);`;
const signupClient = ({ requireChoice = false, request = false, phone = false } = {}) => `(()=>{const f=document.getElementById('lead');const MSG=${JSON.stringify(requireChoice ? ERRORS : SIGNUP_ERRORS)};if(!f)return;${phone ? phoneClient : ''}f.noValidate=true;const s=document.getElementById('status');const em=f.email;const co=f.consent;const key=f.dataset.sitekey;let wid,ready,inter=false,tsErr=false,waiting=false,tsBad=false,abortWait=null,btn=null,btnLabel='';const BUSY='${request ? 'Sending request…' : 'Requesting…'}',VERIFY='Verifying…';${request ? REQUEST_FEEDBACK : 'const label=(t)=>{if(btn)btn.textContent=t};'}const reserve=()=>{if(!btn||!btn.style||btn.style.minWidth||typeof btn.cloneNode!=='function'||!f.parentNode||typeof getComputedStyle!=='function')return;const c=btn.cloneNode(true);const cs=getComputedStyle(btn);c.removeAttribute('id');c.style.cssText='position:absolute;visibility:hidden;pointer-events:none;min-width:0;width:auto';c.style.font=cs.font;c.style.letterSpacing=cs.letterSpacing;c.style.padding=cs.padding;c.style.border=cs.border;let w=0;for(const t of [btnLabel,VERIFY,BUSY]){c.textContent=t;f.parentNode.append(c);w=Math.max(w,c.getBoundingClientRect().width)}c.remove();if(w>0)btn.style.minWidth='min(100%,'+Math.ceil(w)+'px)'};const restore=()=>{if(!btn)return;btn.disabled=false;btn.setAttribute('aria-busy','false');label(btnLabel)};const promptCheck=()=>{if(waiting&&inter){label(VERIFY);say(${JSON.stringify(ERRORS.verifyPrompt)},false)}};const tsFail=()=>{if(!waiting)return;tsBad=true;if(abortWait)abortWait()};
const say=(msg,isErr)=>{${request ? 'if(msg&&s.textContent===msg)return;' : ''}s.className=isErr?'status err':'status';s.setAttribute('role',isErr?'alert':'status');s.setAttribute('aria-live',isErr?'assertive':'polite');s.textContent=msg${request ? ';positionFeedback(msg,isErr)' : ''}};
const load=()=>ready||(ready=new Promise((res,rej)=>{if(!key){res();return}window.__ts=()=>{${request ? 'try{' : ''}wid=turnstile.render('#ts',{sitekey:key,action:'lead',appearance:'interaction-only','before-interactive-callback':()=>{${request ? 'if(btn.disabled&&!waiting)return;' : ''}inter=true;if(waiting)label(VERIFY);say(${JSON.stringify(ERRORS.verifyPrompt)},false)},'after-interactive-callback':()=>{inter=false;if(waiting){${request ? 'verifying()' : 'label(BUSY);say(BUSY,false)'}}},'error-callback':()=>{tsErr=true;tsFail();return true},'expired-callback':()=>{tsFail()},'timeout-callback':()=>{tsFail()}});res()${request ? "}catch{widgetFailed();rej(new Error('verify'))}" : ''}};const sc=document.createElement('script');sc.src='https://challenges.cloudflare.com/turnstile/v0/api.js?onload=__ts&render=explicit';sc.async=true;sc.onerror=()=>{ready=null;rej(new Error('verify'))};document.head.append(sc)}));
const token=()=>new Promise((res,rej)=>{if(!key){res('');return}let n=0;let t;if(tsBad){rej(new Error('verify'));return}const stop=()=>{clearInterval(t);abortWait=null};abortWait=()=>{stop();rej(new Error('verify'))};t=setInterval(()=>{const v=${request ? 'readToken()' : 'turnstile.getResponse(wid)'};if(v){stop();res(v)}else if(tsErr||tsBad||++n>(inter?1200:150)){stop();rej(new Error('verify'))}else promptCheck()},100);promptCheck()});
${request ? '' : `em.addEventListener('input',()=>{em.removeAttribute('aria-invalid');if(s.classList.contains('err'))say('',false)});
co.addEventListener('change',()=>{co.removeAttribute('aria-invalid');if(s.classList.contains('err'))say('',false)});`}
f.addEventListener('focusin',()=>{load().catch(()=>{})},{once:true});btn=f.querySelector('button[type="submit"]');btnLabel=btn?btn.textContent:'';const arm=()=>{try{reserve()}catch{}};if(document.fonts&&document.fonts.ready)document.fonts.ready.then(arm);else arm();
${requireChoice ? SMS_VALIDATION : request ? '' : SIGNUP_VISIBILITY}f.addEventListener('submit',async(e)=>{e.preventDefault();if(btn.disabled)return;em.removeAttribute('aria-invalid');co.removeAttribute('aria-invalid');say('',false);
if(!em.value||!em.checkValidity()){em.setAttribute('aria-invalid','true');say(${JSON.stringify(ERRORS.email)},true);em.focus();${request ? '' : 'reveal();'}return}
const canonicalPhone=${phone ? "normalizePhoneNumber(f.elements.phone?.value||'')" : 'null'};
for(const n of ['name','phone','service','zip']){const el=f.elements[n];if(!el)continue;el.removeAttribute('aria-invalid');const v=el.value.trim();const ok=n==='phone'?canonicalPhone?.startsWith('+1'):n==='zip'?/^\\d{5}$/.test(v):!!v;if(!ok){el.setAttribute('aria-invalid','true');say(MSG[n],true);el.focus();return}}
if(!co.checked){co.setAttribute('aria-invalid','true');say(${JSON.stringify(ERRORS.consent)},true);co.focus();${request ? '' : 'reveal();'}return}
${requireChoice ? 'if(!checkChoice(new FormData(f)))return;\n' : ''}const b=f.querySelector('button[type="submit"]');const bl=b.textContent;btn=b;btnLabel=bl;reserve();b.disabled=true;b.setAttribute('aria-busy','true');${request ? 'verifying();' : `if(inter){label(VERIFY);say(${JSON.stringify(ERRORS.verifyPrompt)},false)}else{label(BUSY);say(BUSY,false)}`}waiting=true;tsBad=false;
const fields=[em,co,...['name','phone','service','zip'${requireChoice ? '' : ",'sms_consent'"}].map(n=>f.elements[n])${requireChoice ? ',...sms' : ''}].filter(el=>el&&!el.disabled);
const values=fields.map(el=>[el.value,el.checked]);
const tpl=document.getElementById('joined-tpl');
const reset=()=>{if(key&&wid!==undefined){tsErr=false;try{turnstile.reset(wid)}catch{${request ? 'widgetFailed()' : ''}}}};
let sending=false,timer;
try{
  await Promise.race([load(),new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error('widget')),15000)})]);
  clearTimeout(timer);promptCheck();const tk=await token();waiting=false;
  if(fields.some((el,i)=>el.value!==values[i][0]||el.checked!==values[i][1])){
    reset();say(MSG.edited,true);return
  }
${request ? '' : '  label(BUSY);say(BUSY,false);\n'}  const addr=em.value;const fd=new FormData(f);if(canonicalPhone)fd.set('phone',canonicalPhone);if(tk)fd.set('cf-turnstile-response',tk);
${requireChoice ? '  if(!checkChoice(fd)){reset();return}\n' : ''}  sending=true;
${request ? "  progress(BUSY,'Sending your request. Please keep this page open.');\n" : ''}  for(const el of fields)el.disabled=true;
  const request=new AbortController();
  timer=setTimeout(()=>request.abort(),30000);
  const r=await fetch(f.action,{method:'POST',body:fd,signal:request.signal,headers:{accept:'application/json'}});
  const j=await r.json();
  if(r.ok&&j.ok){
    f.replaceWith(tpl.content.cloneNode(true));
    const ve=document.getElementById('v-email');if(ve)ve.value=addr;
    (document.getElementById('v-code')||document.querySelector('.joined')).focus();return
  }
  const field=fields.find(el=>el.name===j.error);
  if(field)field.setAttribute('aria-invalid','true');
  reset();say(j.message||MSG.server,true);
}catch{
  waiting=false;reset();
  const hint=${request ? "' Check Leads before trying again.'" : "tpl.content.querySelector?.('#verify')?' '+MSG.checkInbox:''"};
  say(sending?MSG.interrupted+hint:MSG.verify,true)
}finally{
  clearTimeout(timer);${request ? 'clearTimeout(slow);' : ''}waiting=false;abortWait=null;
  if(sending)for(const el of fields)el.disabled=false;
  restore()${request ? ';restoreFocus()' : ''}
}});})();`;
const CLIENT = signupClient();
const PHONE_CLIENT = signupClient({ phone: true });
