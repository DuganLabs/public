import { html, raw, esc } from './escape.js';
import { CSS } from './styles.js';
import { icon } from './icons.js';
import { themeColors } from './brand.js';
import { hasMark, inlineMark } from './logo.js';
import { PRIVATE_FORM_PATH } from './auth/gate.js';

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

function orgJsonLd(c) {
  if (!c.legalName) return '';
  const payload = JSON.stringify({
    '@context': 'https://schema.org',
    '@type': 'Organization',
    name: c.name,
    legalName: c.legalName,
    url: `https://${c.domain}`,
  });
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

export function layout(c, { title, description, nonce, body, path = '/', noindex = false, bodyClass = '', scripts = '', canonicalHost = '', canonicalOnNoindex = false }) {
  // canonicalHost (t4bs/T763800): the host the page's own URL is named on; default the apex (c.domain).
  const pageUrl = `https://${canonicalHost || c.domain}${path}`;
  const ogUrl = `https://${c.domain}${ogPath(path, c)}`;
  const tc = themeColors(c.theme);
  return '<!doctype html>' + html`<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${title}</title>
<meta name="description" content="${description}">
${noindex ? raw('<meta name="robots" content="noindex, nofollow">') : ''}
<meta name="theme-color" media="(prefers-color-scheme: light)" content="${tc.light}">
<meta name="theme-color" media="(prefers-color-scheme: dark)" content="${tc.dark}">
<meta name="color-scheme" content="light dark">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="icon" href="/favicon-light.png" type="image/png" media="(prefers-color-scheme: light)">
<link rel="icon" href="/favicon-dark.png" type="image/png" media="(prefers-color-scheme: dark)">
<link rel="alternate icon" href="/favicon.ico" sizes="any">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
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
<meta name="twitter:image" content="${ogUrl}">
<style nonce="${nonce}">${raw(CSS)}${raw(themeVars(c.theme))}</style>
${raw(orgJsonLd(c))}
</head>
<body${bodyClass ? html` class="${bodyClass}"` : ''}>
<a class="skip" href="#main">Skip to content</a>
${body}
${raw(scripts)}
</body>
</html>`.s;
}

function nav(c, { login = true } = {}) {
  return html`<header class="wrap nav">
  <a class="brand" href="/">${markEl(c)}<span>${c.name}</span></a>
  ${login ? html`<a class="navlink" href="/login">Log in</a>` : ''}
</header>`;
}

function linked(text, links) {
  const a = attribution({ text, links }).toString();
  return raw(a.slice('<small class="attrib">'.length, -'</small>'.length));
}

function attribution({ text, links = {} }) {
  const parts = [];
  let rest = text;
  for (const label of Object.keys(links).sort((a, b) => text.indexOf(a) - text.indexOf(b))) {
    const i = rest.indexOf(label);
    if (i < 0) continue;
    parts.push(html`${rest.slice(0, i)}<a href="${links[label]}">${label}</a>`);
    rest = rest.slice(i + label.length);
  }
  parts.push(html`${rest}`);
  return html`<small class="attrib">${parts}</small>`;
}

function badge({ text, links = {}, label, href, withLabel, withHref }) {
  const mark = html`<svg class="gp-mark" width="14" height="14" viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path fill="currentColor" d="M8 1c3.9 0 7 3.1 7 7s-3.1 7-7 7c-1 0-1.900-.200-2.700-.600C8.600 12.400 10 10.500 10 8.200 10 6 8.700 4.200 6.800 3.400 7.200 1.900 7.600 1 8 1zM1 8c0-1.300.4-2.600 1-3.600C4.200 4.900 5.800 6.300 5.800 8.200c0 1.500-.8 2.800-2 3.500A7 7 0 011 8z"/></svg>`;
  const link = (t, h) => html`<a href="${h}" rel="noopener">${t}</a>`;
  // With `text`, the badge shows that exact approved wording with its labels linked (ADR 0008 decision 3).
  const body = typeof text === 'string' && text ? linked(text, links) : html`Built on ${link(label, href)}${withLabel ? html` with ${link(withLabel, withHref)}` : ''}`;
  return html`<small class="attrib gp-badge">${mark}<span>${body}</span></small>`;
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
  const termsLink = byline ? html`<a href="/terms">Terms</a>` : '';
  return html`<footer class="foot" data-bn="site-footer" data-variant="default"><div class="wrap">
  <span>© ${year} ${c.name}${bylineBit}${c.brand?.attribution ? '' : parent}${attrib}</span>
  <nav aria-label="Footer"><a href="/privacy">Privacy</a>${termsLink}<a href="/login">Log in</a></nav>
</div></footer>`;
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
  <div class="field" data-bn="field" data-variant="field">
    <label class="sr-only" for="email">Email address</label>
    <input id="email" name="email" type="email" inputmode="email" autocomplete="email" autocorrect="off" autocapitalize="none" spellcheck="false" enterkeyhint="done" placeholder="${c.placeholder ?? 'you@example.com'}" required maxlength="254" aria-describedby="status"${emailInvalid ? raw(' aria-invalid="true"') : ''}>
    <button class="btn" type="submit" data-bn="button" data-variant="primary">${cta}</button>
  </div>
  <input type="hidden" name="consent_version" value="${c.consentVersion}">
  <div class="consent">
    <input id="consent" type="checkbox" name="consent" value="yes" required aria-describedby="status"${consentInvalid ? raw(' aria-invalid="true"') : ''} data-bn="checkbox" data-variant="checkbox">
    <span class="consent-text">${consentLabel(c, consent)}</span>
  </div>
  <div id="ts"></div>
  <p id="status" class="status${err ? ' err' : ''}" role="${err ? 'alert' : 'status'}" aria-live="${err ? 'assertive' : 'polite'}">${err}</p>
</form>
<template id="joined-tpl">${joined(c, priv)}</template>`;
}

/** Pilot lead form (name, phone, service, ZIP, optional SMS opt-in). Same Turnstile + /api/lead flow as the email form. */
function leadForm(c, env, state, { cta, consent, err, emailInvalid, consentInvalid, priv = false }) {
  const lf = c.leadForm;
  const has = (f) => lf.fields.includes(f);
  const bad = (k) => (state.error === k ? raw(' aria-invalid="true"') : '');
  const sms = lf.smsConsent;
  return html`<form id="lead" class="signup lf" method="post" action="/api/lead" data-sitekey="${env.TURNSTILE_SITE_KEY ?? ''}" novalidate>
  ${has('name') ? html`<div class="lf-row" data-bn="field" data-variant="field"><label for="name">Name</label><input id="name" name="name" type="text" autocomplete="name" enterkeyhint="next" required maxlength="120"${bad('name')}></div>` : ''}
  ${has('phone') ? html`<div class="lf-row" data-bn="field" data-variant="field"><label for="phone">Mobile phone</label><input id="phone" name="phone" type="tel" inputmode="tel" autocomplete="tel" enterkeyhint="next" required maxlength="20"${bad('phone')}></div>` : ''}
  <div class="lf-row" data-bn="field" data-variant="field"><label for="email">Email</label><input id="email" name="email" type="email" inputmode="email" autocomplete="email" autocorrect="off" autocapitalize="none" spellcheck="false" enterkeyhint="next" placeholder="${c.placeholder ?? 'you@example.com'}" required maxlength="254" aria-describedby="status"${emailInvalid ? raw(' aria-invalid="true"') : ''}></div>
  ${has('service') ? html`<div class="lf-row" data-bn="field" data-variant="field"><label for="service">Service needed</label><select id="service" name="service" required${bad('service')}><option value="">Choose a service</option>${lf.services.map((x) => html`<option value="${x}">${x}</option>`)}</select></div>` : ''}
  ${has('zip') ? html`<div class="lf-row" data-bn="field" data-variant="field"><label for="zip">ZIP code</label><input id="zip" name="zip" type="text" inputmode="numeric" pattern="[0-9]{5}" autocomplete="postal-code" enterkeyhint="done" required maxlength="5"${bad('zip')}></div>` : ''}
  <input type="hidden" name="consent_version" value="${c.consentVersion}">
  <div class="consent">
    <input id="consent" type="checkbox" name="consent" value="yes" required aria-describedby="status"${consentInvalid ? raw(' aria-invalid="true"') : ''} data-bn="checkbox" data-variant="checkbox">
    <span class="consent-text">${consentLabel(c, c.consentText?.lead ?? consent.replace('Email me about', 'Contact me about my request with'))}</span>
  </div>
  ${sms ? html`<div class="consent">
    <input id="sms_consent" type="checkbox" name="sms_consent" value="yes" data-bn="checkbox" data-variant="checkbox">
    <span class="consent-text"><label for="sms_consent">${sms.text}</label></span>
  </div>` : ''}
  <div id="ts"></div>
  <button class="btn" type="submit" data-bn="button" data-variant="primary">${cta}</button>
  <p id="status" class="status${err ? ' err' : ''}" role="${err ? 'alert' : 'status'}" aria-live="${err ? 'assertive' : 'polite'}">${err}</p>
</form>
<template id="joined-tpl">${joined(c, priv)}</template>`;
}

// With host-supplied consent text the privacy sentence is "See our Privacy policy." (part of the hashed consent text).
const consentLabel = (c, text) => c.consentText
  ? html`<label for="consent">${text}</label> See our <a href="/privacy">Privacy policy</a>.`
  : html`<label for="consent">${text}</label> <a href="/privacy">Privacy policy</a>.`;

/** The 6-digit verification code step (a host that confirms signups by emailed code). */
function codeForm(c, { email = '', error = '' } = {}) {
  return html`<form id="verify" class="signup verify" method="post" action="/verify" novalidate>
  <div class="lf-row" data-bn="field" data-variant="field"><label for="v-email">Email</label><input id="v-email" name="email" type="email" inputmode="email" autocomplete="email" autocorrect="off" autocapitalize="none" spellcheck="false" required maxlength="254" value="${email}"></div>
  <div class="lf-row" data-bn="field" data-variant="field"><label for="v-code">6-digit code</label><input id="v-code" name="code" type="text" inputmode="numeric" pattern="[0-9]{6}" autocomplete="one-time-code" enterkeyhint="done" required minlength="6" maxlength="6"${error ? raw(' aria-invalid="true" aria-describedby="v-status"') : ''}></div>
  <button class="btn" type="submit" data-bn="button" data-variant="primary">Verify</button>
  ${error ? html`<p id="v-status" class="status err" role="alert">${error}</p>` : ''}
</form>`;
}

/** /verify: enter the emailed code. */
export function codePage(c, { nonce, path = '/verify', home = '/', title = 'Enter your code', text = '', email = '', error = '' }) {
  const body = html`<main id="main" tabindex="-1" class="center"><div class="card" data-bn="card" data-variant="default">
  ${markEl(c)}
  <h1>${title}</h1>${text ? html`<p>${text}</p>` : ''}
  ${codeForm(c, { email, error })}
  <a class="back" href="${home}">← Back to ${c.name}</a>
</div></main>`;
  return layout(c, { title: title + ' · ' + c.name, description: title, nonce, body, path, noindex: true });
}

function joined(c, priv = false) {
  if (priv) return html`<div class="joined" role="status" tabindex="-1">${raw(icon('check', 22))}<div><strong>Lead sent.</strong><br><span class="muted">It went through the same pipeline as a real lead. See it under Leads in the hub.</span></div></div>`;
  // c.joinedNote ({ title, text }) lets a host replace the confirmation, e.g. a tenant that confirms signups by email first.
  if (c.joinedNote) return html`<div class="joined" role="status" tabindex="-1">${raw(icon('check', 22))}<div><strong>${c.joinedNote.title}</strong><br><span class="muted">${c.joinedNote.text}</span></div></div>${c.joinedNote.code ? codeForm(c) : ''}`;
  return html`<div class="joined" role="status" tabindex="-1">${raw(icon('check', 22))}<div><strong>You're on the list.</strong><br><span class="muted">We'll email you when ${c.name} opens up.</span></div></div>`;
}

export const ERRORS = {
  email: 'Please enter a valid email address.',
  consent: 'Please tick the box so we can email you.',
  name: 'Please enter your name.',
  phone: 'Please enter a valid US phone number.',
  service: 'Please choose a service.',
  zip: 'Please enter a 5-digit ZIP code.',
  verify: 'We could not confirm you are human. If a “Verify you are human” box appears, tick it, then send again. JavaScript must be on.',
  // Shown while Turnstile needs a tap (interactive challenge, common in privacy browsers such as Brave).
  verifyPrompt: 'Complete the check above to continue.',
  rate: 'Too many attempts. Please try again in a few minutes.',
  server: 'Something went wrong on our side. Please try again.',
};

function visual(c) {
  if (!c.visual?.rows?.length) return '';
  return html`<div class="visual" aria-hidden="true"><div class="panel">
  <div class="panel-head"><i></i><i></i><i></i><small>${c.name}</small></div>
  ${c.visual.rows.map((r) => html`<div class="row"><span class="ic">${raw(icon(r.icon, 18))}</span><div><b>${r.title}</b><span>${r.detail ?? ''}</span></div><span class="tick">${raw(icon('check', 16))}</span></div>`)}
</div></div>`;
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
  if (signin && !c.todo) {
    const { h1, sub } = signinHero(c);
    const hero = html`<section class="hero solo signin-hero" aria-labelledby="h">
  <div><h1 id="h">${h1}</h1>
  ${sub ? html`<p class="lede subline">${sub}</p>` : ''}
  ${c.form !== false ? signupForm(c, env, state) : ''}
  <p class="signin"><a href="${signin.href}">${signin.label}</a></p></div>
</section>`;
    // Scoped to this layout so every other apex stays byte-identical (parity snapshot).
    const css = '<style nonce="' + esc(nonce) + '">.signin-main{display:flex;flex-direction:column;justify-content:center}.hero.signin-hero,.hero.signin-hero.solo{max-width:640px;margin-inline:auto;padding:48px 0;text-align:center}.signin-hero .lede{margin-inline:auto}.signin-hero .signup{margin-inline:auto;text-align:left}.signin{margin:20px 0 0}.signin a{color:var(--fg);text-decoration:underline;text-underline-offset:3px;display:inline-flex;align-items:center;min-height:44px;padding:0 8px}</style>';
    const body = html`${raw(css)}<div class="glow" aria-hidden="true"></div>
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
      scripts: (c.form !== false ? `<script nonce="${esc(nonce)}">${CLIENT}</script>` : '') + beaconTag(analytics, nonce),
    });
  }
  const todo = !!c.todo;
  const hasForm = c.form !== false;
  const title = todo ? `${c.domain} · Coming soon` : c.headline === c.name ? c.name : `${c.name} · ${c.headline}`;
  const description = c.brand?.description ?? (todo ? `${c.domain} is coming soon.` : c.idea);
  const hero = todo
    ? html`<section class="hero solo" aria-labelledby="h">
  <div><p class="eyebrow"><span class="dot" aria-hidden="true"></span>${eyebrow(c)}</p>
  <h1 id="h">${c.domain}</h1>
  <p class="lede">Something new is on the way. Leave your email and you'll hear first when it opens.</p>
  ${hasForm ? signupForm(c, env, state) : ''}
  <p class="todo">TODO(owner): product idea not provided yet. No copy is invented here.</p></div>
</section>`
    : html`<section class="hero${c.visual ? '' : ' solo'}" aria-labelledby="h">
  <div><p class="eyebrow"><span class="dot" aria-hidden="true"></span>${eyebrow(c)}</p>
  <h1 id="h">${c.headline}</h1>
  <p class="lede">${c.idea}</p>
  ${hasForm ? signupForm(c, env, state) : ''}</div>
  ${visual(c)}
</section>`;
  const points = todo || !c.points?.length ? '' : html`<section class="points" aria-label="What ${c.name} does">
  ${c.points.map((p, i) => html`<article class="point"><span class="num" aria-hidden="true">${p.icon ? raw(icon(p.icon, 16)) : String(i + 1)}</span><h2>${p.title}</h2><p>${p.body}</p></article>`)}
</section>`;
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
    scripts: (hasForm ? `<script nonce="${esc(nonce)}">${CLIENT}</script>` : '') + beaconTag(analytics, nonce),
  });
}

export function login(c, { nonce, host, enrolled = false, paths = OWNER_PATHS }) {
  const target = host && host.startsWith('private.') ? host : c.name;
  const body = html`<main id="main" tabindex="-1" class="center"><div class="card auth" data-bn="card" data-variant="default">
  ${markEl(c)}
  <span class="eyebrow">Welcome back</span>
  <h1>Sign in</h1>
  <p class="lead">Use the passkey already on this device to continue to ${target}.</p>
  <form id="passkey-login" class="auth-form" method="post" action="${paths.auth}/login/verify" novalidate>
    <input id="passkey-user" class="webauthn-fill" type="text" name="username" autocomplete="username webauthn" tabindex="-1" aria-label="Username (passkey autofill)" value="">
    <button id="passkey-btn" class="btn" type="submit" data-bn="button" data-variant="primary">
      <span class="btn-ic" aria-hidden="true">${raw(icon('lock', 16))}</span>
      <span class="btn-label">Sign in with passkey</span>
    </button>
    <p id="auth-status" class="status" role="status" aria-live="polite"></p>
  </form>
  <noscript><p class="noscript-note">Passkey sign-in needs JavaScript. Turn it on and reload this page.</p></noscript>
  ${enrolled ? '' : html`<a class="quiet" href="${paths.setup}">Set up a passkey</a>`}
  <div class="meta">${raw(icon('shield', 14))}<span>Secured by BaseNative</span></div>
  <a class="back" href="https://${c.domain}/">← Back to ${c.name}</a>
</div></main>`;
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
  const body = html`<main id="main" tabindex="-1" class="center"><div class="card auth" data-bn="card" data-variant="default">
  ${markEl(c)}
  <span class="eyebrow">Owner access</span>
  <h1>Set up a passkey</h1>
  <p class="lead">This adds a passkey on this device for the owner of ${c.name}. ${signedIn ? 'You’re already signed in, so no setup token is needed.' : 'You’ll need the setup token.'}</p>
  <form id="passkey-enroll" class="setup-form" method="post" action="${paths.auth}/register/verify" novalidate>
    <div class="control">
      <label for="enroll-email">Owner email</label>
      <input id="enroll-email" name="email" type="email" autocomplete="username email" required maxlength="254" spellcheck="false"${email ? raw(` value="${esc(email)}"`) : ''}>
    </div>
    ${signedIn ? '' : html`<div class="control">
      <label for="setup-token">Setup token</label>
      <input id="setup-token" name="setupToken" type="password" autocomplete="one-time-code" required maxlength="256">
    </div>`}
    <button id="enroll-btn" class="btn" type="submit" data-bn="button" data-variant="primary">
      <span class="btn-ic" aria-hidden="true">${raw(icon('lock', 16))}</span>
      <span class="btn-label">Create passkey</span>
    </button>
    <p id="auth-status" class="status" role="status" aria-live="polite"></p>
  </form>
  <a class="quiet" href="${paths.login}">Back to sign in</a>
  <div class="meta">${raw(icon('shield', 14))}<span>Secured by BaseNative</span></div>
</div></main>`;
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

export function privacy(c, { nonce, analytics = '' }) {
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
  const body = html`${nav(c)}<main id="main" tabindex="-1" class="wrap prose">
  <h1>Privacy</h1>
  ${content}${stats}
</main>${footer(c)}`;
  return layout(c, { title: `Privacy · ${c.name}`, description: `How ${c.name} handles your data.`, nonce, body, path: '/privacy', noindex: true, scripts: beaconTag(analytics, nonce) });
}

export function terms(c, { nonce, analytics = '' }) {
  const body = html`${nav(c)}<main id="main" tabindex="-1" class="wrap prose">
  <h1>Terms of Service</h1>
  <p>These terms govern your use of ${c.domain} and the ${c.name} service, which is operated as a sole proprietorship.</p>
  <p>By using the site you agree to these terms and our <a href="/privacy">Privacy policy</a>.</p>
</main>${footer(c)}`;
  return layout(c, { title: `Terms · ${c.name}`, description: `Terms of service for ${c.name}.`, nonce, body, path: '/terms', noindex: true, scripts: beaconTag(analytics, nonce) });
}


export function message(c, { nonce, title, text, status = 'Not found', path = '/', home = '/' }) {
  const body = html`<main id="main" tabindex="-1" class="center"><div class="card" data-bn="card" data-variant="default">
  ${markEl(c)}
  <h1>${title}</h1><p>${text}</p>
  <a class="back" href="${home}">← Back to ${c.name}</a>
</div></main>`;
  return layout(c, { title: `${status} · ${c.name}`, description: text, nonce, body, path, noindex: true });
}

const ACTION_LABEL = { confirm_contractor: 'Accept this booking', confirm_homeowner: 'Confirm my booking', cancel_contractor: 'Cancel this booking', cancel_homeowner: 'Cancel this booking', spam: 'Flag as spam' };
/** Signed booking-link page. d is dl-leads' /booking answer: GET shows what the link does, POST shows the result. */
/** A notice page with at most one POST button (e.g. confirm your email, send a new link). Nothing happens on GET. */
export function actionPage(c, { nonce, title, text, path = '/', home = '/', action = null, links = [] }) {
  const form = action ? html`<form method="post" action="${action.href}"><button class="btn" type="submit" data-bn="button" data-variant="primary">${action.label}</button></form>` : '';
  const body = html`<main id="main" tabindex="-1" class="center"><div class="card" data-bn="card" data-variant="default">
  ${markEl(c)}
  <h1>${title}</h1><p>${text}</p>
  ${form}
  ${links.length ? html`<p class="muted">${links.map((l) => html`<a href="${l.href}">${l.label}</a> `)}</p>` : ''}
  <a class="back" href="${home}">← Back to ${c.name}</a>
</div></main>`;
  return layout(c, { title: title + ' · ' + c.name, description: text, nonce, body, path, noindex: true });
}

export function bookingPage(c, { nonce, path, home, token, act, d }) {
  let title; let text; let forms = '';
  const form = (t, action) => html`<form method="post" action="/b/${t}"><button class="btn" type="submit" data-bn="button" data-variant="primary">${ACTION_LABEL[action]}</button></form>`;
  if (act) {
    title = d.title ?? 'No change'; text = d.text ?? 'This link is not valid.';
    if (d.ok && d.next?.token) forms = html`<p class="muted">Changed your mind?</p>${form(d.next.token, d.next.action)}`;
  } else if (d.ok) {
    title = c.name; text = `${d.tenant}: ${d.service || 'service request'}${d.zip ? ` in ${d.zip}` : ''}. ${d.status === 'open' ? 'Press the button to continue.' : d.status === 'committed' ? 'This booking is already confirmed.' : `This booking is ${d.status}.`}`;
    if (d.status === 'open' || (d.status === 'committed' && d.action.startsWith('cancel'))) forms = form(token, d.action);
  } else { title = 'Link not valid'; text = 'This link is invalid or has expired.'; }
  const body = html`<main id="main" tabindex="-1" class="center"><div class="card" data-bn="card" data-variant="default">
  ${markEl(c)}
  <h1>${title}</h1><p>${text}</p>
  ${forms}
  <a class="back" href="${home}">← Back to ${c.name}</a>
</div></main>`;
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

export function hub(c, { nonce, email, total, stats, links = [], paths = LEGACY_PATHS }) {
  const st = stats ?? { total, last7: null, last1: null };
  const card = (href, ic, title, text, ext = false) => html`<a class="hubcard" href="${href}"${ext ? raw(' rel="noopener"') : ''}><span class="ic">${raw(icon(ic, 18))}</span><span><b>${title}</b><span>${text}</span></span><span class="go">${raw(icon('arrow', 16))}</span></a>`;
  const body = html`<div class="app">
<header class="bar"><div class="wrap">
  <a class="brand" href="${paths.hub}">${markEl(c)}<span>${c.name}</span><span class="pill">Private</span></a>
  <div class="who"><span>${email}</span><a href="${paths.logout}">Sign out</a></div>
</div></header>
<main id="main" tabindex="-1" class="wrap page">
  <h1>Welcome back</h1>
  <p class="sub">Only you can see this. The public sees the coming-soon page.</p>
  ${st.last7 === null ? '' : html`<dl class="stats" aria-label="Signups">
    <div class="stat"><dt>Total signups</dt><dd>${st.total}</dd></div>
    <div class="stat"><dt>Last 7 days</dt><dd>${st.last7}</dd></div>
    <div class="stat"><dt>Last 24 hours</dt><dd>${st.last1}</dd></div>
  </dl>`}
  <h2 class="hub-h">Shortcuts</h2>
  <div class="hub">
    ${c.form === false && !c.privateForm && c.leadsScope !== 'all' ? '' : card(paths.leads, 'inbox', 'Leads', `${total} signup${total === 1 ? '' : 's'} from the coming-soon page${c.leadsScope === 'all' ? 's' : ''}`)}
    ${c.privateForm && paths === OWNER_PATHS ? card(PRIVATE_FORM_PATH, 'spark', 'Pilot lead form', 'Send a test lead through the live pipeline') : ''}
    ${links.map((l) => card(l.href, l.icon ?? 'layers', l.title, l.text))}
    ${c.privateUrl && paths === LEGACY_PATHS ? card(c.privateUrl, 'lock', `Open ${c.privateLabel ?? 'the current site'}`, new URL(c.privateUrl).host + ' · behind the same login', true) : ''}
    ${card(`https://${c.domain}/`, 'spark', 'View public page', c.domain, true)}
  </div>
</main></div>`;
  return layout(c, { title: `Private · ${c.name}`, description: 'Private area.', nonce, body, path: paths.hub, noindex: true });
}

/** Owner-only pilot lead form (content.privateForm): the public form, behind the owner login on private.<domain>. */
export function leadFormPage(c, env, { nonce, state = {}, email, paths = OWNER_PATHS }) {
  const body = html`<div class="app">
<header class="bar"><div class="wrap">
  <a class="brand" href="${paths.hub}">${markEl(c)}<span>${c.name}</span><span class="pill">Private</span></a>
  <div class="who"><span>${email}</span><a href="${paths.logout}">Sign out</a></div>
</div></header>
<main id="main" tabindex="-1" class="wrap page">
  <h1>Pilot lead form</h1>
  <p class="sub">Only you can see this. A submission is a real lead: same Turnstile check, same routing and alerts. Use an address you control. <a href="${paths.hub}">Back to the hub</a></p>
  ${signupForm(c, env, state, true)}
</main></div>`;
  return layout(c, { title: `Pilot lead form · ${c.name}`, description: 'Private area.', nonce, body, path: PRIVATE_FORM_PATH, noindex: true, scripts: `<script nonce="${esc(nonce)}">${CLIENT}</script>` });
}

const fmt = (iso) => {
  const d = new Date(iso.endsWith('Z') ? iso : iso + 'Z');
  return d.toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'America/Los_Angeles' });
};

// Subscribers by state (double opt-in). Shown only when some signup is not confirmed, so other tenants' views do not change.
const STATE_LABELS = { confirmed: 'Confirmed', pending: 'Pending confirmation', unsubscribed: 'Unsubscribed', suppressed: 'Suppressed' };
const REASON_LABELS = { hard_bounce: 'hard bounces', complaint: 'complaints', soft_bounce_limit: 'repeated soft bounces' };
const stateLine = (states, suppression) => {
  const entries = Object.entries(states ?? {});
  const listed = suppression?.total > 0;
  if (!entries.some(([k, n]) => k !== 'confirmed' && n > 0) && !listed) return '';
  const sup = listed ? ' Suppression list (all sites, hashed): ' + suppression.total + ' (' + Object.entries(REASON_LABELS).filter(([k]) => suppression[k] > 0).map(([k, l]) => suppression[k] + ' ' + l).join(', ') + ').' : '';
  return html`<p class="sub" id="by-state">By state: ${entries.map(([k, n]) => (STATE_LABELS[k] ?? k) + ' ' + n).join(' · ')}. Only confirmed signups are counted and listed below.${sup}</p>`;
};

export function leadsView(c, { nonce, data, email, source, q, sources, paths = LEGACY_PATHS }) {
  const scopeAll = c.leadsScope === 'all';
  const qs = (s) => {
    const p = new URLSearchParams({ ...(s ? { source: s } : {}), ...(q ? { q } : {}) }).toString();
    return p ? `?${p}` : '';
  };
  const nil = raw('<span class="nil"><span aria-hidden="true">—</span><span class="sr-only">None</span></span>');
  const chips = scopeAll
    ? html`<nav class="chips" aria-label="Filter by site">
  <a class="chip" href="${paths.leads}${q ? `?q=${encodeURIComponent(q)}` : ''}"${!source ? raw(' aria-current="page"') : ''}>All</a>
  ${sources.map((s) => html`<a class="chip" href="${paths.leads}${qs(s)}"${s === source ? raw(' aria-current="page"') : ''}>${s}</a>`)}
</nav>`
    : html`<span class="sub">Signups on ${c.domain}</span>`;
  const rows = data.leads.length
    ? data.leads.map((l) => html`<tr role="row"><td role="cell" data-label="Email">${l.email}</td><td role="cell" data-label="Name">${l.name || nil}</td><td role="cell" data-label="Phone">${l.phone || nil}</td><td role="cell" data-label="ZIP">${l.zip || nil}</td><td role="cell" data-label="Interested in">${l.interest || nil}</td><td role="cell" data-label="Site"><span class="src">${l.source}</span></td><td role="cell" data-label="Signed up"><time datetime="${l.created_at}">${fmt(l.created_at)}</time></td></tr>`)
    : [html`<tr><td colspan="7" class="empty">No signups yet.</td></tr>`];
  const body = html`<div class="app">
<header class="bar"><div class="wrap">
  <a class="brand" href="${paths.hub}">${markEl(c)}<span>${c.name}</span><span class="pill">Private</span></a>
  <div class="who"><span>${email}</span><a href="${paths.logout}">Sign out</a></div>
</div></header>
<main id="main" tabindex="-1" class="wrap page">
  <a class="back-link" href="${paths.hub}">← Private hub</a>
  <h1>Leads</h1>
  <p class="sub">Interest captured by the coming-soon pages. Times are Pacific.</p>
  ${stateLine(data.states, data.suppression)}
  <dl class="stats">
    <div class="stat"><dt>Total signups</dt><dd>${data.stats.total}</dd></div>
    <div class="stat"><dt>Last 7 days</dt><dd>${data.stats.last7}</dd></div>
    <div class="stat"><dt>Last 24 hours</dt><dd>${data.stats.last1}</dd></div>
    <div class="stat"><dt>Sites with signups</dt><dd>${data.stats.sources}</dd></div>
  </dl>
  <div class="tools">
    ${chips}
    <search>
      <form class="search" method="get" action="${paths.leads}">
        ${source ? html`<input type="hidden" name="source" value="${source}">` : ''}
        <label class="sr-only" for="q">Search leads</label>
        <input id="q" name="q" type="search" value="${q ?? ''}" placeholder="Search email or name" autocorrect="off" autocapitalize="none" spellcheck="false" enterkeyhint="search">
        <button class="btn ghost" type="submit" data-bn="button" data-variant="ghost">Search</button>
        <a class="btn ghost" href="${paths.csv}${qs(source)}" data-bn="button" data-variant="ghost">Export CSV</a>
      </form>
    </search>
  </div>
  <div class="scroll" tabindex="0" role="region" aria-label="Leads table"><table class="table" role="table">
    <caption class="sr-only">Leads, newest first</caption>
    <thead role="rowgroup"><tr role="row"><th scope="col" role="columnheader">Email</th><th scope="col" role="columnheader">Name</th><th scope="col" role="columnheader">Phone</th><th scope="col" role="columnheader">ZIP</th><th scope="col" role="columnheader">Interested in</th><th scope="col" role="columnheader">Site</th><th scope="col" role="columnheader">Signed up</th></tr></thead>
    <tbody role="rowgroup">${rows}</tbody>
  </table></div>
</main></div>`;
  return layout(c, { title: `Leads · ${c.name}`, description: 'Private leads view.', nonce, body, path: paths.leads, noindex: true });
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

const CLIENT = `(()=>{const f=document.getElementById('lead');const MSG=${JSON.stringify(ERRORS)};if(!f)return;const s=document.getElementById('status');const em=f.email;const co=f.consent;const key=f.dataset.sitekey;let wid,ready,inter=false,tsErr=false,waiting=false,tsBad=false,abortWait=null,btn=null,btnLabel='';const BUSY='Requesting…',VERIFY='Verifying…';const label=(t)=>{if(btn)btn.textContent=t};const reserve=()=>{if(!btn||!btn.style||btn.style.minWidth||typeof btn.cloneNode!=='function'||!f.parentNode||typeof getComputedStyle!=='function')return;const c=btn.cloneNode(true);const cs=getComputedStyle(btn);c.removeAttribute('id');c.style.cssText='position:absolute;visibility:hidden;pointer-events:none;min-width:0;width:auto';c.style.font=cs.font;c.style.letterSpacing=cs.letterSpacing;c.style.padding=cs.padding;c.style.border=cs.border;let w=0;for(const t of [btnLabel,VERIFY,BUSY]){c.textContent=t;f.parentNode.append(c);w=Math.max(w,c.getBoundingClientRect().width)}c.remove();if(w>0)btn.style.minWidth=Math.ceil(w)+'px'};const restore=()=>{if(!btn)return;btn.disabled=false;btn.setAttribute('aria-busy','false');label(btnLabel)};const promptCheck=()=>{if(waiting&&inter){label(VERIFY);say(${JSON.stringify(ERRORS.verifyPrompt)},false)}};const tsFail=()=>{if(!waiting)return;tsBad=true;if(abortWait)abortWait()};
const say=(msg,isErr)=>{s.className=isErr?'status err':'status';s.setAttribute('role',isErr?'alert':'status');s.setAttribute('aria-live',isErr?'assertive':'polite');s.textContent=msg};
const load=()=>ready||(ready=new Promise((res,rej)=>{if(!key){res();return}window.__ts=()=>{wid=turnstile.render('#ts',{sitekey:key,action:'lead',appearance:'interaction-only','before-interactive-callback':()=>{inter=true;if(waiting)label(VERIFY);say(${JSON.stringify(ERRORS.verifyPrompt)},false)},'after-interactive-callback':()=>{inter=false;if(waiting){label(BUSY);say(BUSY,false)}},'error-callback':()=>{tsErr=true;tsFail();return true},'expired-callback':()=>{tsFail()},'timeout-callback':()=>{tsFail()}});res()};const sc=document.createElement('script');sc.src='https://challenges.cloudflare.com/turnstile/v0/api.js?onload=__ts&render=explicit';sc.async=true;sc.onerror=()=>{ready=null;rej(new Error('verify'))};document.head.append(sc)}));
const token=()=>new Promise((res,rej)=>{if(!key){res('');return}let n=0;let t;if(tsBad){rej(new Error('verify'));return}const stop=()=>{clearInterval(t);abortWait=null};abortWait=()=>{stop();rej(new Error('verify'))};t=setInterval(()=>{const v=turnstile.getResponse(wid);if(v){stop();res(v)}else if(tsErr||tsBad||++n>(inter?1200:150)){stop();rej(new Error('verify'))}else promptCheck()},100);promptCheck()});
em.addEventListener('input',()=>{em.removeAttribute('aria-invalid');if(s.classList.contains('err'))say('',false)});
co.addEventListener('change',()=>{co.removeAttribute('aria-invalid');if(s.classList.contains('err'))say('',false)});
f.addEventListener('focusin',()=>{load().catch(()=>{})},{once:true});btn=f.querySelector('button[type="submit"]');btnLabel=btn?btn.textContent:'';const arm=()=>{try{reserve()}catch{}};if(document.fonts&&document.fonts.ready)document.fonts.ready.then(arm);else arm();
f.addEventListener('submit',async(e)=>{e.preventDefault();em.removeAttribute('aria-invalid');co.removeAttribute('aria-invalid');say('',false);
if(!em.value||!em.checkValidity()){em.setAttribute('aria-invalid','true');say(${JSON.stringify(ERRORS.email)},true);em.focus();return}
for(const n of ['name','phone','service','zip']){const el=f.elements[n];if(!el)continue;el.removeAttribute('aria-invalid');const v=el.value.trim();const d=v.replace(/\\D/g,'');const ok=n==='phone'?(d.length===10||(d.length===11&&d[0]==='1')):n==='zip'?/^\\d{5}$/.test(v):!!v;if(!ok){el.setAttribute('aria-invalid','true');say(MSG[n],true);el.focus();return}}
if(!co.checked){co.setAttribute('aria-invalid','true');say(${JSON.stringify(ERRORS.consent)},true);co.focus();return}
const b=f.querySelector('button[type="submit"]');const bl=b.textContent;btn=b;btnLabel=bl;reserve();b.disabled=true;b.setAttribute('aria-busy','true');if(inter){label(VERIFY);say(${JSON.stringify(ERRORS.verifyPrompt)},false)}else{label(BUSY);say(BUSY,false)}waiting=true;tsBad=false;
try{await load();promptCheck();const tk=await token();waiting=false;label(BUSY);say(BUSY,false);const fd=new FormData(f);if(tk)fd.set('cf-turnstile-response',tk);
const r=await fetch(f.action,{method:'POST',body:fd,headers:{accept:'application/json'}});const j=await r.json().catch(()=>({}));
if(r.ok&&j.ok){const tpl=document.getElementById('joined-tpl');const addr=em.value;f.replaceWith(tpl.content.cloneNode(true));const ve=document.getElementById('v-email');if(ve)ve.value=addr;document.querySelector('.joined').focus();return}
if(f.elements[j.error]&&j.error!=='consent')f.elements[j.error].setAttribute('aria-invalid','true');if(j.error==='consent')co.setAttribute('aria-invalid','true');
say(j.message||${JSON.stringify(ERRORS.server)},true);if(key&&wid!==undefined)turnstile.reset(wid)}
catch{waiting=false;say(${JSON.stringify(ERRORS.verify)},true);if(key&&wid!==undefined){tsErr=false;try{turnstile.reset(wid)}catch{}}}finally{waiting=false;abortWait=null;restore()}});})();`;
