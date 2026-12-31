import { APPEARANCE_CSS, PAGE_APPEARANCE_CSS, bnFooter, bnNavbar, emitBrandCss, hasMark, iconReference, withIconSprite } from '@duganlabs/basenative';
import { glyphSvg } from '@duganlabs/basenative/logo';
// duganlabs T19 / brief F17: shared Consent Management Platform (CMP) package for GreenPut tenants.
//
// One shared banner + preferences layer + no-JS POST fallback built on BaseNative semantic tokens,
// wired into createTenant() via content.cmp / options.cmp config (no per-site forks).
//
// Guarantees:
//   - Necessary-only defaults; no pre-ticked boxes; Reject all matches Accept all in size, fill,
//     border, weight and contrast; closing the banner any other way counts as a reject.
//   - Non-modal banner in document flow (no focus trap, no dimming, never covers the signup form
//     at 375px, never obscures focused controls). Modal preferences layer traps focus and closes
//     without saving on Escape.
//   - Server-side region detection from Cloudflare request country (never stored with PII) and
//     GPC handling (Sec-GPC: 1 and navigator.globalPrivacyControl) before any script runs.
//   - First-party state-only cookie (dl_consent) holding only consent state and banner version;
//     a banner version bump re-prompts.
//   - Emits F18 Consent Mode v2 defaults before optional tags and one consent update per choice,
//     working fully with zero GTM loaded (gtm.enabled is false by default).
//   - Writes decisions to the F7 consent ledger (via env.LEADS service binding) with banner
//     version, region, GPC flag and effective categories.
//   - Turnstile stays active under necessary-only; Cloudflare Web Analytics beacon is exempt
//     per duganlabs T63 / F35 (cookieless, Route B) and never loads on /confirm/* or /unsubscribe/*.
//   - Does NOT touch ./consent.js (Warren's Dec 14 GreenPut v2 lead-form consent wording).

import { esc, html, raw } from '@duganlabs/basenative/escape';
import { CSS as BASENATIVE_CSS, PAGE_CSS } from '@duganlabs/basenative/styles';
const rgba = (hex, a) => { const n = parseInt(hex.slice(1), 16); return 'rgba(' + ((n >> 16) & 255) + ',' + ((n >> 8) & 255) + ',' + (n & 255) + ',' + a + ')'; };
function themeVars(t) {
  const dark = t.accentDark ?? t.accent;
  const ink = t.accentInk ?? '#ffffff';
  const inkDark = t.accentInkDark ?? ink;
  const strong = t.accentStrong ?? t.accent;
  const strongDark = t.accentStrongDark ?? dark;
  return ':root{--accent:' + t.accent + ';--accent-fill:' + (t.accentFill ?? t.accent) + ';--accent-ring:' + (t.accentRing ?? 'transparent') + ';--accent-ink:' + ink + ';--accent-strong:' + strong + ';--accent-soft:' + rgba(strong, 0.1) + (t.accentRing ? ';--btn-disabled-opacity:1;--btn-disabled-mute:60%' : '') + '} @media (prefers-color-scheme:dark){:root{--accent:' + dark + ';--accent-fill:' + dark + ';--accent-ring:transparent;--accent-ink:' + inkDark + ';--accent-strong:' + strongDark + ';--accent-soft:' + rgba(strongDark, 0.16) + (t.accentRing ? ';--btn-disabled-opacity:.6;--btn-disabled-mute:100%' : '') + '}}';
}
import {
  CONSENT_CATEGORIES,
  OPTIONAL_CATEGORIES,
  REGION_DEFAULTS_TABLE,
  resolveRegion,
  detectGpc,
  normalizeCategories,
  effectiveCategories,
  categoriesToSignals,
  regionDefaults,
  defaultsScript,
  createConsentMode,
  ledgerPayloadsForChoice,
} from './consent-mode.js';
import { recordConsent } from './consent-ledger.js';

export const CMP_COOKIE_NAME = 'dl_consent';
export const CMP_BANNER_VERSION = 'cmp-v1';
export const CMP_COPY_REVIEW = 'lawyer_review_pending';
export const CMP_SETTINGS_PATH = '/cookie-settings';
export const CMP_SALE_SHARE_ANCHOR = 'dl-cmp-sale-share';
export const CMP_API_PATH = '/api/consent/preferences';
export const CMP_COOKIE_MAX_AGE_SECONDS = 180 * 24 * 60 * 60; // 180 days

const VERSION_RE = /^[A-Za-z0-9._:-]{1,64}$/;
const COOKIE_NAME_RE = /^[A-Za-z0-9_-]{1,64}$/;
const TOKEN_PAGE_RE = /^\/(confirm|unsubscribe|b)(\/|$)/;
const regionFromRequest = (req) => resolveRegion(req?.cf?.country ? req.cf : req?.headers?.get?.('cf-ipcountry'));

/** Default category definitions (marked lawyer_review_pending). */
export const DEFAULT_CMP_CATEGORIES = Object.freeze({
  necessary: Object.freeze({
    id: 'necessary',
    label: 'Necessary',
    description: 'Required for core site functionality, security, and spam protection.',
    alwaysOn: true,
  }),
  analytics: Object.freeze({
    id: 'analytics',
    label: 'Analytics',
    description: 'Helps us understand how visitors use the site so we can improve it.',
    alwaysOn: false,
  }),
  advertising: Object.freeze({
    id: 'advertising',
    label: 'Advertising',
    description: 'Used to measure and deliver relevant advertising.',
    alwaysOn: false,
  }),
  personalization: Object.freeze({
    id: 'personalization',
    label: 'Personalization',
    description: 'Remembers your preferences to tailor content and features.',
    alwaysOn: false,
  }),
});

/** Default banner & preferences copy (marked lawyer_review_pending until counsel approves). */
export const DEFAULT_CMP_COPY = Object.freeze({
  review: CMP_COPY_REVIEW,
  heading: 'Cookie preferences',
  intro: 'We use necessary cookies to keep this site working and secure. You can choose whether to allow optional cookies.',
  privacyLinkLabel: 'Privacy policy',
  acceptAll: 'Accept all',
  rejectAll: 'Reject all',
  customize: 'Customize',
  saveChoices: 'Save choices',
  closeLabel: 'Close cookie preferences',
  dismissLabel: 'Close and reject optional cookies',
  footerLinkLabel: 'Cookie settings',
  doNotSellLabel: 'Do Not Sell or Share My Personal Information',
  alwaysOnLabel: 'Always on',
  gpcOffLabel: 'Off (GPC)',
  savedAnnouncement: 'Cookie preferences saved',
  unsavedAnnouncement: 'Your choice applies to this page. We couldn’t save it, so you may be asked again.',
  gpcNotice: 'Opt-out preference signal honored',
  gpcDetail: 'Your browser sent a Global Privacy Control (GPC) signal, so advertising and personalization cookies remain off.',
  backToSite: 'Back to site',
});

/** Default CMP config. GTM is strictly off by default; default copy is marked lawyer_review_pending. */
export const DEFAULT_CMP_CONFIG = Object.freeze({
  enabled: false,
  version: CMP_BANNER_VERSION,
  review: CMP_COPY_REVIEW,
  cookieName: CMP_COOKIE_NAME,
  cookieMaxAgeSeconds: CMP_COOKIE_MAX_AGE_SECONDS,
  settingsPath: CMP_SETTINGS_PATH,
  apiPath: CMP_API_PATH,
  privacyPath: '/privacy',
  gtm: Object.freeze({ enabled: false }),
  categories: DEFAULT_CMP_CATEGORIES,
  copy: DEFAULT_CMP_COPY,
});

/** Validate optional content.cmp config overrides. Returns an array of error strings (empty = valid). */
export function validateCmpConfig(cfg) {
  if (cfg === undefined || cfg === null || cfg === false || cfg === true) return [];
  if (typeof cfg !== 'object' || Array.isArray(cfg)) return ['cmp: must be an object or boolean'];
  const errors = [];
  const need = (ok, msg) => { if (!ok) errors.push(msg); };
  need(cfg.enabled === undefined || typeof cfg.enabled === 'boolean', 'cmp.enabled: boolean');
  need(cfg.version === undefined || (typeof cfg.version === 'string' && VERSION_RE.test(cfg.version)), 'cmp.version: 1-64 chars [A-Za-z0-9._:-]');
  need(cfg.cookieName === undefined || (typeof cfg.cookieName === 'string' && COOKIE_NAME_RE.test(cfg.cookieName)), 'cmp.cookieName: 1-64 chars [A-Za-z0-9_-]');
  if (cfg.gtm !== undefined) {
    need(cfg.gtm && typeof cfg.gtm === 'object' && !Array.isArray(cfg.gtm), 'cmp.gtm: object');
    need(cfg.gtm?.enabled === undefined || typeof cfg.gtm.enabled === 'boolean', 'cmp.gtm.enabled: boolean');
  }
  if (cfg.categories !== undefined) {
    need(cfg.categories && typeof cfg.categories === 'object' && !Array.isArray(cfg.categories), 'cmp.categories: object');
    for (const [key, val] of Object.entries(cfg.categories ?? {})) {
      need(CONSENT_CATEGORIES.includes(key), 'cmp.categories.' + key + ': unknown category');
      if (val && typeof val === 'object') {
        need(val.label === undefined || (typeof val.label === 'string' && val.label.length > 0 && val.label.length <= 60), 'cmp.categories.' + key + '.label: 1-60 chars');
        need(val.description === undefined || (typeof val.description === 'string' && val.description.length > 0 && val.description.length <= 240), 'cmp.categories.' + key + '.description: 1-240 chars');
      }
    }
  }
  if (cfg.copy !== undefined) {
    need(cfg.copy && typeof cfg.copy === 'object' && !Array.isArray(cfg.copy), 'cmp.copy: object');
    for (const [key, val] of Object.entries(cfg.copy ?? {})) {
      need(typeof val === 'string' && val.length > 0 && val.length <= 400, 'cmp.copy.' + key + ': 1-400 char string');
    }
  }
  return errors;
}

/** Merge per-site config overrides onto DEFAULT_CMP_CONFIG. */
export function resolveCmpConfig(rawCfg = {}) {
  const input = rawCfg === true ? { enabled: true } : rawCfg && typeof rawCfg === 'object' ? rawCfg : {};
  const categories = {};
  for (const id of CONSENT_CATEGORIES) {
    const base = DEFAULT_CMP_CATEGORIES[id];
    const override = input.categories?.[id] ?? {};
    categories[id] = Object.freeze({
      id,
      label: typeof override.label === 'string' && override.label.trim() ? override.label.trim() : base.label,
      description: typeof override.description === 'string' && override.description.trim() ? override.description.trim() : base.description,
      alwaysOn: id === 'necessary',
    });
  }
  const copy = { ...DEFAULT_CMP_COPY };
  if (input.copy && typeof input.copy === 'object') {
    for (const key of Object.keys(DEFAULT_CMP_COPY)) {
      if (typeof input.copy[key] === 'string' && input.copy[key].trim()) {
        copy[key] = input.copy[key].trim();
      }
    }
  }
  return Object.freeze({
    enabled: Boolean(input.enabled),
    version: typeof input.version === 'string' && VERSION_RE.test(input.version) ? input.version : CMP_BANNER_VERSION,
    review: typeof input.review === 'string' && input.review.trim() ? input.review.trim() : CMP_COPY_REVIEW,
    cookieName: typeof input.cookieName === 'string' && COOKIE_NAME_RE.test(input.cookieName) ? input.cookieName : CMP_COOKIE_NAME,
    cookieMaxAgeSeconds: Number.isInteger(input.cookieMaxAgeSeconds) && input.cookieMaxAgeSeconds > 0
      ? input.cookieMaxAgeSeconds
      : CMP_COOKIE_MAX_AGE_SECONDS,
    settingsPath: CMP_SETTINGS_PATH,
    apiPath: CMP_API_PATH,
    privacyPath: '/privacy',
    gtm: Object.freeze({ enabled: Boolean(input.gtm?.enabled) }),
    categories: Object.freeze(categories),
    copy: Object.freeze(copy),
  });
}

/**
 * Serialize consent state into the state-only first-party cookie value:
 *   v=<version>&a=<0|1>&ad=<0|1>&p=<0|1>
 * Holds ONLY consent state and banner version — never PII, tracking IDs, or region.
 */
export function encodeConsentCookieValue(categories, { version = CMP_BANNER_VERSION, gpc = false } = {}) {
  if (typeof version !== 'string' || !VERSION_RE.test(version)) {
    throw new TypeError('cmp: invalid banner version');
  }
  const eff = effectiveCategories(categories, { gpc });
  return 'v=' + encodeURIComponent(version) + '&a=' + (eff.analytics ? '1' : '0') + '&ad=' + (eff.advertising ? '1' : '0') + '&p=' + (eff.personalization ? '1' : '0');
}

/** Build a Set-Cookie header value for the first-party state-only consent cookie. */
export function serializeConsentCookie(
  categories,
  {
    version = CMP_BANNER_VERSION,
    gpc = false,
    cookieName = CMP_COOKIE_NAME,
    maxAge = CMP_COOKIE_MAX_AGE_SECONDS,
    secure = true,
  } = {},
) {
  const val = encodeConsentCookieValue(categories, { version, gpc });
  const parts = [cookieName + '=' + val, 'Path=/', 'SameSite=Lax', 'Max-Age=' + maxAge];
  if (secure) parts.push('Secure');
  return parts.join('; ');
}

/**
 * Parse the first-party state-only cookie from a Cookie header string.
 * Returns null if absent, malformed, contains unexpected fields, or if version !== current version
 * (so a banner version bump automatically re-prompts).
 * Always enforces GPC override on the returned categories.
 */
export function parseConsentCookie(
  cookieHeader,
  { cookieName = CMP_COOKIE_NAME, version = CMP_BANNER_VERSION, gpc = false } = {},
) {
  if (typeof cookieHeader !== 'string' || !cookieHeader) return null;
  let rawVal = null;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx < 0) continue;
    const name = part.slice(0, idx).trim();
    if (name === cookieName) {
      rawVal = part.slice(idx + 1).trim();
      break;
    }
  }
  if (!rawVal) return null;
  const fields = new Map();
  for (const pair of rawVal.split('&')) {
    const eq = pair.indexOf('=');
    if (eq < 0) return null;
    const k = pair.slice(0, eq);
    const v = pair.slice(eq + 1);
    if (!['v', 'a', 'ad', 'p'].includes(k) || fields.has(k)) return null;
    fields.set(k, v);
  }
  if (fields.size !== 4) return null;
  let cookieVersion;
  try {
    cookieVersion = decodeURIComponent(fields.get('v'));
  } catch {
    return null;
  }
  if (!VERSION_RE.test(cookieVersion) || cookieVersion !== version) return null;
  const bit = (k) => {
    const v = fields.get(k);
    return v === '1' ? true : v === '0' ? false : null;
  };
  const a = bit('a');
  const ad = bit('ad');
  const p = bit('p');
  if (a === null || ad === null || p === null) return null;
  const cats = effectiveCategories({ necessary: true, analytics: a, advertising: ad, personalization: p }, { gpc });
  return Object.freeze({
    version: cookieVersion,
    categories: cats,
    signals: categoriesToSignals(cats, { gpc }),
  });
}

/**
 * Resolve server-side CMP state for an incoming Request.
 * Region is resolved on the server from Cloudflare metadata / headers and never persisted in the cookie.
 */
export function resolveCmpRequestState(request, configInput = {}, { table = REGION_DEFAULTS_TABLE } = {}) {
  const config = resolveCmpConfig(configInput);
  const region = regionFromRequest(request);
  const gpc = detectGpc({ headers: request?.headers });
  const defaults = regionDefaults(region, { gpc, table });
  const cookie = parseConsentCookie(request?.headers?.get?.('cookie') ?? '', {
    cookieName: config.cookieName,
    version: config.version,
    gpc,
  });
  const decided = cookie !== null;
  const categories = decided ? cookie.categories : defaults.categories;
  const signals = categoriesToSignals(categories, { gpc });
  const showBanner = !decided;
  return Object.freeze({
    region,
    gpc,
    version: config.version,
    review: config.review,
    decided,
    showBanner,
    categories,
    signals,
    defaults,
    cookieName: config.cookieName,
  });
}

/**
 * Build and optionally write F7 consent ledger records for a CMP decision.
 * Every decision includes banner version, region, GPC flag, and effective categories.
 * Uses env.LEADS service binding when provided; never stores raw PII.
 */
export async function recordCmpDecision({
  leads = null,
  subjectId = null,
  channel = 'email',
  categories,
  region = '?',
  gpc = false,
  version = CMP_BANNER_VERSION,
  source,
  pageUrl,
  captureMethod = 'web_form',
} = {}) {
  const eff = effectiveCategories(categories, { gpc });
  const signals = categoriesToSignals(eff, { gpc });
  const sid = typeof subjectId === 'string' && subjectId.trim()
    ? subjectId.trim()
    : 'cmp_anon_' + crypto.randomUUID().replace(/-/g, '');
  const payloads = ledgerPayloadsForChoice({
    subjectId: sid,
    channel,
    categories: eff,
    gpc,
    disclosureVersionId: version,
    captureMethod,
    source,
    pageUrl,
  });
  const decision = Object.freeze({
    version,
    region,
    gpc: Boolean(gpc),
    categories: eff,
    signals,
    payloads,
  });
  if (!leads || typeof leads.fetch !== 'function') {
    return Object.freeze({ ...decision, written: false, results: [] });
  }
  const results = [];
  for (const payload of payloads) {
    try {
      const r = await recordConsent(leads, payload);
      results.push(r);
    } catch {
      results.push({ ok: false, status: 503, body: { error: 'ledger-unavailable' } });
    }
  }
  const written = results.length === payloads.length && results.every((r) => r.ok);
  return Object.freeze({ ...decision, written, results });
}

/**
 * Headless / runtime CMP controller integrating F18 Consent Mode v2, first-party cookie persistence,
 * GPC enforcement, onConsentChange subscriptions, and optional tag gating (works with zero GTM).
 */
export function createCmpController({
  target = globalThis,
  region = '?',
  gpc = false,
  version = CMP_BANNER_VERSION,
  cookieName = CMP_COOKIE_NAME,
  initialChoice = null,
  onSave = null,
  table = REGION_DEFAULTS_TABLE,
} = {}) {
  const resolvedGpc = Boolean(gpc || detectGpc({ navigator: target?.navigator }));
  const consentMode = createConsentMode({ target, region, gpc: resolvedGpc, table });
  consentMode.applyDefaults();

  const listeners = new Set();
  const defaults = regionDefaults(region, { gpc: resolvedGpc, table });
  let decided = Boolean(initialChoice && initialChoice.version === version);
  let categories = decided
    ? effectiveCategories(initialChoice.categories, { gpc: resolvedGpc })
    : defaults.categories;
  let signals = categoriesToSignals(categories, { gpc: resolvedGpc });

  if (decided) {
    consentMode.update(categories);
  }

  const snapshot = (source = 'init') =>
    Object.freeze({
      version,
      region,
      gpc: resolvedGpc,
      decided,
      categories,
      signals,
      source,
    });

  function applyDecision(nextCategories, source) {
    decided = true;
    categories = effectiveCategories(nextCategories, { gpc: resolvedGpc });
    signals = consentMode.update(categories).signals;
    const cookieValue = encodeConsentCookieValue(categories, { version, gpc: resolvedGpc });
    const state = snapshot(source);
    if (typeof onSave === 'function') {
      onSave({ ...state, cookieName, cookieValue });
    }
    for (const fn of [...listeners]) {
      fn(state);
    }
    return state;
  }

  return Object.freeze({
    getState: () => snapshot('read'),
    getConsentMode: () => consentMode,
    onConsentChange(listener) {
      if (typeof listener !== 'function') throw new TypeError('cmp: onConsentChange listener must be a function');
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    acceptAll() {
      return applyDecision({ necessary: true, analytics: true, advertising: true, personalization: true }, 'accept');
    },
    rejectAll() {
      return applyDecision({ necessary: true, analytics: false, advertising: false, personalization: false }, 'reject');
    },
    dismiss() {
      return applyDecision({ necessary: true, analytics: false, advertising: false, personalization: false }, 'dismiss');
    },
    saveChoices(next) {
      return applyDecision(normalizeCategories(next), 'save');
    },
    loadOptionalTag(category, loaderFn) {
      if (typeof loaderFn !== 'function') throw new TypeError('cmp: loaderFn must be a function');
      if (category === 'necessary') { let out; consentMode.loadTag(() => { out = loaderFn(); }); return { loaded: true, result: out }; }
      if (!OPTIONAL_CATEGORIES.includes(category)) return { loaded: false, reason: 'unknown-category' };
      if (!decided || !categories[category]) return { loaded: false, reason: 'consent-denied' };
      { let out; consentMode.loadTag(() => { out = loaderFn(); }); return { loaded: true, result: out }; }
    },
  });
}

/** Shared CMP stylesheet built exclusively on BaseNative semantic tokens (light & dark, reduced motion). */
export const CMP_CSS = [
  '/* Shared CMP (duganlabs T19 / F17) — BaseNative tokens only, non-modal banner + modal preferences */',
  '.cmp-banner{width:100%;max-width:1120px;margin:0 auto var(--spacing-6);padding-inline:max(24px,env(safe-area-inset-left,0px)) max(24px,env(safe-area-inset-right,0px))}',
  '@media (min-width:768px){.cmp-banner{padding-inline:max(40px,env(safe-area-inset-left,0px)) max(40px,env(safe-area-inset-right,0px))}}',
  '.cmp-banner[hidden],.cmp-modal[hidden]{display:none !important}',
  '.cmp-card{background:var(--color-background-grouped-2);color:var(--color-text-label);border:1px solid var(--color-border-separator-opaque);border-radius:var(--size-radius-container);padding:var(--spacing-5);box-shadow:var(--shadow-raised);max-width:100%}',
  '.cmp-head{display:flex;align-items:flex-start;justify-content:space-between;gap:var(--spacing-3);margin-bottom:var(--spacing-3)}',
  '.cmp-title{margin:0;font-size:1.0625rem;line-height:1.3;font-weight:700;letter-spacing:-.01em;color:var(--color-text-label)}',
  '.cmp-intro{margin:0 0 var(--spacing-3);font-size:.9375rem;line-height:1.5;color:var(--color-text-label-2)}',
  '.cmp-intro a{color:var(--color-tint-strong,var(--color-tint));text-underline-offset:3px;font-weight:500}',
  '.cmp-gpc[hidden]{display:none !important}',
  '.cmp-gpc{display:flex;flex-direction:column;gap:2px;margin:0 0 var(--spacing-4);padding:var(--spacing-3) var(--spacing-4);border-radius:10px;background:var(--color-tint-fill);border:1px solid var(--color-tint-strong,var(--color-tint));color:var(--color-text-label);font-size:.875rem;line-height:1.45}',
  '.cmp-gpc strong{font-weight:700;color:var(--color-text-label)}',
  '.cmp-gpc span{color:var(--color-text-label-2)}',
  '.cmp-cat-list{display:grid;gap:var(--spacing-2);margin:0 0 var(--spacing-4);padding:0;list-style:none}',
  '@media (min-width:768px){.cmp-cat-list{grid-template-columns:repeat(2,minmax(0,1fr));gap:var(--spacing-2) var(--spacing-4)}}',
  '.cmp-cat-list li{font-size:.875rem;line-height:1.45;color:var(--color-text-label-2)}',
  '.cmp-cat-list strong{color:var(--color-text-label);font-weight:600}',
  '.cmp-actions{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:var(--spacing-3)}',
  '.cmp-equal-pair{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:var(--spacing-3);width:100%;min-width:0}',
  '@media (min-width:640px){.cmp-equal-pair{width:auto;flex:0 1 auto;grid-template-columns:repeat(2,minmax(148px,1fr))}}',
  '.cmp-btn{display:inline-flex;align-items:center;justify-content:center;gap:.375rem;min-height:var(--size-target-min,2.75rem);min-width:var(--size-target-min,2.75rem);padding:.625rem 1.25rem;border-radius:var(--size-radius-control,10px);font:inherit;font-size:.9375rem;font-weight:600;line-height:1.2;text-align:center;cursor:pointer;text-decoration:none;transition:opacity .15s ease,transform .08s ease;max-width:100%}',
  '.cmp-btn:active{transform:translateY(1px)}',
  '.cmp-btn-equal{background:var(--color-tint);color:var(--color-text-on-tint);border:1px solid var(--color-tint-strong,var(--color-tint));width:100%}',
  '.cmp-btn-equal:hover{opacity:.92}',
  '.cmp-btn-secondary{background:var(--color-background-grouped-2);color:var(--color-text-label);border:1px solid var(--color-border-separator-opaque)}',
  '.cmp-btn-secondary:hover{background:var(--color-tint-fill)}',
  '.cmp-btn-text{display:inline-flex;align-items:center;justify-content:center;min-height:var(--size-target-min,2.75rem);min-width:var(--size-target-min,2.75rem);padding:.5rem .75rem;border:0;background:transparent;color:var(--color-tint-strong,var(--color-tint));font:inherit;font-size:.9375rem;font-weight:600;text-decoration:underline;text-underline-offset:3px;cursor:pointer;border-radius:8px}',
  '.cmp-close{display:inline-flex;align-items:center;justify-content:center;flex:none;width:var(--size-target-min,2.75rem);height:var(--size-target-min,2.75rem);padding:0;border-radius:var(--size-radius-control,10px);border:1px solid var(--color-border-separator-opaque);background:var(--color-background-grouped-2);color:var(--color-text-label);font:inherit;font-size:1.25rem;line-height:1;cursor:pointer}',
  '.cmp-close:hover{background:var(--color-tint-fill)}',
  '.cmp-banner :focus-visible,.cmp-modal :focus-visible,.cmp-page :focus-visible{outline:2px solid var(--color-tint-strong,var(--color-tint));outline-offset:3px}',
  '.cmp-modal{position:fixed;inset:0;z-index:1000;display:flex;align-items:center;justify-content:center;padding:var(--spacing-4);background:rgba(11,12,14,.6)}',
  '.cmp-dialog{width:100%;max-width:560px;max-height:calc(100svh - 2rem);overflow-y:auto;background:var(--color-background-grouped-2);color:var(--color-text-label);border:1px solid var(--color-border-separator-opaque);border-radius:var(--size-radius-container);padding:var(--spacing-5);box-shadow:var(--shadow-raised)}',
  '.cmp-toggle-list{display:grid;gap:var(--spacing-3);margin:0 0 var(--spacing-5)}',
  '.cmp-toggle-row{display:flex;align-items:flex-start;justify-content:space-between;gap:var(--spacing-4);padding:var(--spacing-3) var(--spacing-4);border-radius:10px;border:1px solid var(--color-border-separator-opaque);background:var(--color-background)}',
  '.cmp-toggle-copy{min-width:0;flex:1 1 auto}',
  '.cmp-toggle-head{display:flex;flex-wrap:wrap;align-items:center;gap:var(--spacing-2);margin-bottom:4px}',
  '.cmp-toggle-label{font-size:.9375rem;font-weight:600;color:var(--color-text-label);cursor:pointer}',
  '.cmp-toggle-desc{margin:0;font-size:.875rem;line-height:1.45;color:var(--color-text-label-2)}',
  '.cmp-badge{display:inline-flex;align-items:center;padding:2px 8px;border-radius:999px;font-size:.75rem;font-weight:600;border:1px solid var(--color-border-separator-opaque);color:var(--color-text-label);background:var(--color-background-grouped-2)}',
  '.cmp-check-wrap{display:inline-flex;align-items:center;justify-content:center;min-width:var(--size-target-min,2.75rem);min-height:var(--size-target-min,2.75rem);flex:none}',
  '.cmp-check{width:24px;height:24px;margin:0;accent-color:var(--color-tint);cursor:pointer}',
  '.cmp-check:disabled{cursor:not-allowed;opacity:.85}',
  '.cmp-modal-actions{display:flex;flex-direction:column;gap:var(--spacing-3)}',
  '/* CDO review of PR #412: in the column .cmp-modal-actions the 280px flex-basis would stretch the pair to 280px tall; keep it content height. */',
  '.cmp-modal-actions .cmp-equal-pair{flex:0 0 auto;width:100%}',
  '.cmp-saved{margin:0 0 var(--spacing-4);padding:var(--spacing-3) var(--spacing-4);border-radius:10px;border:1px solid var(--color-success-strong);background:var(--color-background-grouped-2);color:var(--color-success-strong);font-size:.9375rem;font-weight:600}',
  '.cmp-settings-page{background:var(--color-background)}',
  '.cmp-page{padding:var(--spacing-6) 0 var(--spacing-8)}',
  '.cmp-page .cmp-card{max-width:640px;margin:0 auto}',
  '.cmp-back{display:inline-flex;align-items:center;min-height:var(--size-target-min,2.75rem);margin-top:var(--spacing-4);color:var(--color-tint-strong,var(--color-tint));font-weight:600;text-underline-offset:3px}',
  '/* greenput T15 / F13: footer Do Not Sell or Share link + GPC indicator near the footer links */',
  '.cmp-footer-gpc{display:inline-flex;align-items:center;min-height:32px;font-size:.8125rem;font-weight:600;color:var(--color-text-label)}',
  '.cmp-footer-gpc[hidden]{display:none !important}',
  '.cmp-toggle-row:target{outline:2px solid var(--color-tint-strong,var(--color-tint));outline-offset:3px}',
  '@media (prefers-reduced-motion:reduce){.cmp-banner,.cmp-modal,.cmp-dialog,.cmp-btn,.cmp-close{transition:none !important;animation:none !important}}',
].join('\n');

function renderGpcNotice(copy, active = true) {
  return html`<div class="cmp-gpc" role="status" data-cmp-gpc-notice${active ? '' : raw(' hidden')}>
  <strong>${copy.gpcNotice}</strong>
  <span>${copy.gpcDetail}</span>
</div>`;
}

function renderToggleRows(config, state, idPrefix) {
  const rows = [];
  for (const id of CONSENT_CATEGORIES) {
    const cat = config.categories[id];
    const isNecessary = id === 'necessary';
    const gpcLocked = state.gpc && (id === 'advertising' || id === 'personalization');
    const checked = isNecessary ? true : gpcLocked ? false : Boolean(state.categories[id]);
    const disabled = isNecessary || gpcLocked;
    const inputId = idPrefix + '-' + id;
    const descId = idPrefix + '-' + id + '-desc';
    const badgeText = isNecessary ? config.copy.alwaysOnLabel : gpcLocked ? config.copy.gpcOffLabel : '';
    rows.push(html`<div class="cmp-toggle-row" data-cmp-cat="${id}"${id === 'advertising' ? raw(' id="' + CMP_SALE_SHARE_ANCHOR + '"') : ''}>
  <div class="cmp-toggle-copy">
    <div class="cmp-toggle-head">
      <label class="cmp-toggle-label" for="${inputId}">${cat.label}</label>
      ${badgeText ? html`<span class="cmp-badge"${isNecessary ? raw(' id="' + idPrefix + '-' + id + '-badge"') : ''}>${badgeText}</span>` : ''}
    </div>
    <p class="cmp-toggle-desc" id="${descId}">${cat.description}</p>
  </div>
  <span class="cmp-check-wrap">
    <input class="cmp-check" id="${inputId}" name="${id}" type="checkbox" value="1" data-cmp-toggle="${id}" aria-describedby="${isNecessary ? descId + ' ' + idPrefix + '-' + id + '-badge' : descId}"${checked ? raw(' checked') : ''}${disabled ? raw(' disabled') : ''}>
  </span>
</div>`);
  }
  return rows;
}

/**
 * Render the non-modal CMP banner, modal preferences layer, and aria-live announcer HTML.
 * Uses BaseNative semantic tokens; no inline style attributes (strict nonce CSP compatible).
 */
export function renderCmpMarkup(configInput, state) {
  const config = resolveCmpConfig(configInput);
  const { copy } = config;
  const bannerHidden = state.showBanner ? '' : raw(' hidden');
  const catItems = CONSENT_CATEGORIES.map((id) => {
    const cat = config.categories[id];
    return html`<li><strong>${cat.label}:</strong> ${cat.description}</li>`;
  });
  return html`<section id="dl-cmp-banner" class="cmp-banner" role="region" aria-labelledby="dl-cmp-banner-title" data-cmp-version="${config.version}" data-cmp-review="${config.review}" data-cmp-gpc="${state.gpc ? '1' : '0'}"${bannerHidden}>
  <div class="cmp-card">
    <div class="cmp-head">
      <h2 id="dl-cmp-banner-title" class="cmp-title">${copy.heading}</h2>
      <button type="button" class="cmp-close" data-cmp-action="dismiss" aria-label="${copy.dismissLabel}">${raw(iconReference('close'))}</button>
    </div>
    <p class="cmp-intro">${copy.intro} <a href="${config.privacyPath}">${copy.privacyLinkLabel}</a>.</p>
    ${renderGpcNotice(copy, state.gpc)}
    <ul class="cmp-cat-list">${catItems}</ul>
    <div class="cmp-actions">
      <div class="cmp-equal-pair">
        <button type="button" class="cmp-btn cmp-btn-equal" data-cmp-action="accept">${copy.acceptAll}</button>
        <button type="button" class="cmp-btn cmp-btn-equal" data-cmp-action="reject">${copy.rejectAll}</button>
      </div>
      <button type="button" class="cmp-btn-text" data-cmp-action="customize">${copy.customize}</button>
    </div>
  </div>
</section>
<div id="dl-cmp-modal" class="cmp-modal" hidden>
  <div class="cmp-dialog" role="dialog" aria-modal="true" aria-labelledby="dl-cmp-modal-title" tabindex="-1">
    <div class="cmp-head">
      <h2 id="dl-cmp-modal-title" class="cmp-title">${copy.heading}</h2>
      <button type="button" class="cmp-close" data-cmp-close aria-label="${copy.closeLabel}">${raw(iconReference('close'))}</button>
    </div>
    <p class="cmp-intro">${copy.intro} <a href="${config.privacyPath}">${copy.privacyLinkLabel}</a>.</p>
    ${renderGpcNotice(copy, state.gpc)}
    <div class="cmp-toggle-list">${renderToggleRows(config, state, 'dl-cmp-pref')}</div>
    <div class="cmp-modal-actions">
      <div class="cmp-equal-pair">
        <button type="button" class="cmp-btn cmp-btn-equal" data-cmp-action="accept">${copy.acceptAll}</button>
        <button type="button" class="cmp-btn cmp-btn-equal" data-cmp-action="reject">${copy.rejectAll}</button>
      </div>
      <button type="button" class="cmp-btn cmp-btn-secondary" data-cmp-action="save">${copy.saveChoices}</button>
    </div>
  </div>
</div>
<div class="sr-only" role="status" aria-live="polite" data-cmp-live></div>`.s;
}

function footerPrivacyControls(config, state, { modal = false } = {}) {
  const focusAttrs = modal ? raw(' data-cmp-dns data-cmp-open data-cmp-focus="sale-share"') : '';
  const optOutHref = config.settingsPath + '#' + CMP_SALE_SHARE_ANCHOR;
  return html`<a href="${optOutHref}"${focusAttrs}>${config.copy.doNotSellLabel}</a><a href="${config.settingsPath}" data-cmp-open>${config.copy.footerLinkLabel}</a><span class="cmp-footer-gpc" data-cmp-footer-gpc${state.gpc ? '' : raw(' hidden')}>${config.copy.gpcNotice}</span>`;
}

/**
 * Render the standalone server-rendered no-JS preferences page (/cookie-settings).
 * Saves via standard <form method="post" action="/cookie-settings"> with zero JS required.
 */
export function renderCmpSettingsPage(c, configInput, state, { nonce = '', saved = false, returnTo = '/', ownerFooterHref } = {}) {
  const config = resolveCmpConfig(configInput);
  const { copy } = config;
  const safeReturn = typeof returnTo === 'string' && returnTo.startsWith('/') && !returnTo.startsWith('//') ? returnTo : '/';
  // Use the public BaseNative page palette and its CSS-only appearance control for branded sites.
  // Legacy theme-only hosts retain their existing system palette and consent fallback.
  const branded = Boolean(c.brand?.primary);
  const pageCss = branded
    ? emitBrandCss(c.brand, c.domain, { pageAppearance: true }) + PAGE_CSS + APPEARANCE_CSS + PAGE_APPEARANCE_CSS
    : BASENATIVE_CSS + themeVars(c.theme);
  const brandMark = hasMark(c)
    ? html`<span class="mark" aria-hidden="true">${raw(glyphSvg({ ...c, name: esc(c.name) }, { color: 'currentColor', size: 18 }))}</span>`
    : '';
  return withIconSprite(html`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light dark">
<title>${copy.footerLinkLabel} — ${c.name}</title>
<meta name="robots" content="noindex,nofollow">
<style nonce="${nonce}">${raw(pageCss)}${raw(CMP_CSS)}</style>
</head>
<body class="cmp-settings-page">
<a class="skip" href="#main">Skip to content</a>
${bnNavbar({ brandHref: '/', brandMark, brandName: c.name, variant: 'glass' })}
<main id="main" class="wrap cmp-page" tabindex="-1">
  <div class="cmp-card" data-cmp-version="${config.version}" data-cmp-review="${config.review}" data-cmp-gpc="${state.gpc ? '1' : '0'}">
    <h1 class="cmp-title">${copy.heading}</h1>
    <p class="cmp-intro">${copy.intro} <a href="${config.privacyPath}">${copy.privacyLinkLabel}</a>.</p>
    ${saved ? html`<p class="cmp-saved" role="status" aria-live="polite">${copy.savedAnnouncement}</p>` : ''}
    ${renderGpcNotice(copy, state.gpc)}
    <form method="post" action="${config.settingsPath}">
      <input type="hidden" name="return_to" value="${safeReturn}">
      <div class="cmp-toggle-list">${renderToggleRows(config, state, 'dl-cmp-nojs')}</div>
      <div class="cmp-modal-actions">
        <div class="cmp-equal-pair">
          <button type="submit" name="action" value="accept" class="cmp-btn cmp-btn-equal">${copy.acceptAll}</button>
          <button type="submit" name="action" value="reject" class="cmp-btn cmp-btn-equal">${copy.rejectAll}</button>
        </div>
        <button type="submit" name="action" value="save" class="cmp-btn cmp-btn-secondary">${copy.saveChoices}</button>
      </div>
    </form>
    <a class="cmp-back" href="${safeReturn}">${copy.backToSite}</a>
  </div>
</main>
${bnFooter({
  variant: 'public',
  copyright: html`© ${new Date().getUTCFullYear()} ${c.name}`,
  links: [{ href: config.privacyPath, label: 'Privacy' }],
  ownerLink: ownerFooterHref ? { href: ownerFooterHref, label: 'Owner sign in' } : { href: '/login', label: 'Log in' },
  appearance: branded ? 'page' : false,
  privacyControls: footerPrivacyControls(config, state),
})}
</body>
</html>`.s);
}

/**
 * Inline browser runtime for the CMP (executed inside <script nonce="...">).
 * Runs after Consent Mode v2 defaults in <head>; requires zero GTM and zero external scripts.
 */
export function renderCmpClientScript(configInput, state) {
  const config = resolveCmpConfig(configInput);
  const boot = JSON.stringify({
    version: config.version,
    cookieName: config.cookieName,
    maxAge: config.cookieMaxAgeSeconds,
    apiPath: config.apiPath,
    region: state.region,
    gpc: state.gpc,
    decided: state.decided,
    categories: state.categories,
    savedText: config.copy.savedAnnouncement,
    unsavedText: config.copy.unsavedAnnouncement,
    gpcNotice: config.copy.gpcNotice,
    gpcDetail: config.copy.gpcDetail,
    gpcOffLabel: config.copy.gpcOffLabel,
  }).replace(/</g, '\\u003c');

  return [
    '(function(){',
    'var B=' + boot + ';',
    "var gpc=Boolean(B.gpc||(typeof navigator!=='undefined'&&navigator.globalPrivacyControl===true));",
    'var state={version:B.version,region:B.region,gpc:gpc,decided:Boolean(B.decided),categories:{necessary:true,analytics:Boolean(B.categories.analytics),advertising:gpc?false:Boolean(B.categories.advertising),personalization:gpc?false:Boolean(B.categories.personalization)}};',
    'var listeners=[];',
    "function toSignals(c){return{ad_storage:(!gpc&&c.advertising)?'granted':'denied',analytics_storage:c.analytics?'granted':'denied',ad_user_data:(!gpc&&c.advertising)?'granted':'denied',ad_personalization:(!gpc&&c.personalization)?'granted':'denied'};}",
    "function emitGtagUpdate(sig){window.dataLayer=window.dataLayer||[];function gtag(){window.dataLayer.push(arguments);}gtag('consent','update',sig);}",
    `function readCookie(){
      try{return document.cookie.split(';').map(function(s){return s.trim();}).find(function(s){return s.startsWith(B.cookieName+'=');});}
      catch(_){return undefined;}
    }
    var lastCookie=readCookie();
    window.addEventListener('pageshow',function(e){
      // History restoration can skip HTTP revalidation after a choice on another page.
      if(e.persisted&&readCookie()!==lastCookie)location.reload();
    });
    function writeCookie(c){
      var value=B.cookieName+'=v='+encodeURIComponent(B.version)+'&a='+(c.analytics?'1':'0')+'&ad='+(c.advertising?'1':'0')+'&p='+(c.personalization?'1':'0');
      try{document.cookie=value+'; Path=/; SameSite=Lax; Max-Age='+B.maxAge+(location.protocol==='https:'?'; Secure':'');}
      catch(_){return false;}
      lastCookie=readCookie();
      return lastCookie===value;
    }
    function announce(saved){
      var el=document.querySelector('[data-cmp-live]');
      if(!el)return;
      el.className=saved?'sr-only':'cmp-banner';
      el.textContent='';
      setTimeout(function(){el.textContent=saved?B.savedText:B.unsavedText;},10);
    }`,
    "function syncCheckboxes(){['analytics','advertising','personalization'].forEach(function(id){var el=document.querySelector('[data-cmp-toggle=\"'+id+'\"]');if(!el)return;var locked=gpc&&(id==='advertising'||id==='personalization');el.checked=locked?false:Boolean(state.categories[id]);el.disabled=locked;});}",
    'function notify(src){var sig=toSignals(state.categories);var snap={version:state.version,region:state.region,gpc:gpc,decided:state.decided,categories:Object.assign({},state.categories),signals:sig,source:src};listeners.slice().forEach(function(fn){try{fn(snap);}catch(_){}});return snap;}',
    `function persist(next,src){
      state.decided=true;
      state.categories={necessary:true,analytics:Boolean(next.analytics),advertising:!gpc&&Boolean(next.advertising),personalization:!gpc&&Boolean(next.personalization)};
      emitGtagUpdate(toSignals(state.categories));
      var saved=writeCookie(state.categories);
      syncCheckboxes();
      var banner=document.getElementById('dl-cmp-banner');
      var trigger=lastTrigger||document.activeElement;
      var fromBanner=banner&&banner.contains(trigger);
      if(banner)banner.hidden=true;
      closeModal(!fromBanner);
      if(fromBanner){
        var settings=document.querySelector('[data-cmp-open]:not([data-cmp-dns])');
        if(settings)settings.focus();
      }
      announce(saved);
      // Only the synchronous write sets the browser choice. A slow ledger
      // response must never overwrite a newer decision with its Set-Cookie.
      try{fetch(B.apiPath,{method:'POST',headers:{'content-type':'application/json'},credentials:'omit',
        body:JSON.stringify({action:src,categories:state.categories,gpc:gpc})}).catch(function(){});}catch(_){}
      return notify(src);
    }`,
    'var lastTrigger=null;',
    "function focusables(root){return Array.prototype.slice.call(root.querySelectorAll('a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex=\"-1\"])')).filter(function(el){return !el.hidden&&el.offsetParent!==null;});}",
    "function openModal(trigger){var m=document.getElementById('dl-cmp-modal');if(!m)return;lastTrigger=trigger||document.activeElement;syncCheckboxes();m.hidden=false;var dlg=m.querySelector('.cmp-dialog');var f=dlg?focusables(dlg):[];if(f.length)f[0].focus();else if(dlg)dlg.focus();if(trigger&&trigger.getAttribute&&trigger.getAttribute('data-cmp-focus')==='sale-share'){var row=dlg?dlg.querySelector('[data-cmp-cat=advertising]'):null;if(row){if(row.scrollIntoView)row.scrollIntoView({block:'nearest'});var cb=row.querySelector('[data-cmp-toggle]');if(cb)cb.focus({preventScroll:true});}}}",
    "function closeModal(restore){var m=document.getElementById('dl-cmp-modal');if(!m||m.hidden)return;m.hidden=true;if(restore&&lastTrigger&&typeof lastTrigger.focus==='function'){lastTrigger.focus();}lastTrigger=null;}",
    "document.addEventListener('keydown',function(e){var m=document.getElementById('dl-cmp-modal');if(!m||m.hidden)return;if(e.key==='Escape'){e.preventDefault();closeModal(true);return;}if(e.key==='Tab'){var dlg=m.querySelector('.cmp-dialog');if(!dlg)return;var f=focusables(dlg);if(!f.length){e.preventDefault();return;}var first=f[0],last=f[f.length-1];if(e.shiftKey&&document.activeElement===first){e.preventDefault();last.focus();}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus();}}});",
    "document.addEventListener('click',function(e){var t=e.target&&e.target.closest?e.target.closest('[data-cmp-action],[data-cmp-open],[data-cmp-close]'):null;if(t){if(t.hasAttribute('data-cmp-open')){e.preventDefault();openModal(t);return;}if(t.hasAttribute('data-cmp-close')){e.preventDefault();closeModal(true);return;}var act=t.getAttribute('data-cmp-action');if(act==='customize'){e.preventDefault();openModal(t);return;}if(act==='accept'){e.preventDefault();persist({analytics:true,advertising:true,personalization:true},'accept');return;}if(act==='reject'||act==='dismiss'){e.preventDefault();persist({analytics:false,advertising:false,personalization:false},act);return;}if(act==='save'){e.preventDefault();var a=document.querySelector('[data-cmp-toggle=\"analytics\"]');var ad=document.querySelector('[data-cmp-toggle=\"advertising\"]');var p=document.querySelector('[data-cmp-toggle=\"personalization\"]');persist({analytics:Boolean(a&&a.checked),advertising:Boolean(ad&&ad.checked),personalization:Boolean(p&&p.checked)},'save');return;}}var m=document.getElementById('dl-cmp-modal');if(m&&!m.hidden&&e.target===m){closeModal(true);}});",
    "if(gpc){Array.prototype.forEach.call(document.querySelectorAll('[data-cmp-gpc-notice],[data-cmp-footer-gpc]'),function(el){el.hidden=false;});}",
    'if(state.decided){emitGtagUpdate(toSignals(state.categories));}',
    'window.__dlCmp={',
    '  getState:function(){return{version:state.version,region:state.region,gpc:gpc,decided:state.decided,categories:Object.assign({},state.categories),signals:toSignals(state.categories)};},',
    "  onConsentChange:function(fn){if(typeof fn!=='function')return function(){};listeners.push(fn);return function(){var i=listeners.indexOf(fn);if(i>=0)listeners.splice(i,1);};},",
    '  openSettings:function(){openModal(document.activeElement);},',
    "  acceptAll:function(){return persist({analytics:true,advertising:true,personalization:true},'accept');},",
    "  rejectAll:function(){return persist({analytics:false,advertising:false,personalization:false},'reject');},",
    "  saveChoices:function(c){return persist(c||{},'save');},",
    "  loadOptionalTag:function(cat,fn){if(typeof fn!=='function')return{loaded:false,reason:'invalid-loader'};if(cat==='necessary')return{loaded:true,result:fn()};if(!state.decided||!state.categories[cat])return{loaded:false,reason:'consent-denied'};return{loaded:true,result:fn()};}",
    '};',
    '})();',
  ].join('\n');
}

/**
 * Handle /cookie-settings (GET no-JS page, POST no-JS form fallback) and POST /api/consent/preferences.
 * Returns a Response when matched, or undefined to fall through to other routes.
 */
export async function cmpRoutes(ctx, configInput = {}) {
  const config = resolveCmpConfig(configInput);
  if (!config.enabled || ctx.ownerHost) return undefined;
  const { c, request, env, url, method, isRead, path, nonce, page } = ctx;
  const secure = url.protocol === 'https:';

  if (path === config.settingsPath) {
    if (isRead) {
      const state = resolveCmpRequestState(request, config);
      const saved = url.searchParams.get('saved') === '1';
      const returnTo = url.searchParams.get('return_to') ?? '/';
      const body = renderCmpSettingsPage(c, config, state, { nonce, saved, returnTo, ownerFooterHref: ctx.ownerFooterHref });
      return page(body, 200, {
        allowScript: false,
        analytics: false,
        cache: 'private, no-cache',
        extra: { vary: 'Cookie, Sec-GPC' },
      });
    }
    if (method === 'POST') {
      const form = await request.formData().catch(() => null);
      const action = String(form?.get('action') ?? 'save');
      const rawReturn = String(form?.get('return_to') ?? '/');
      const returnTo = rawReturn.startsWith('/') && !rawReturn.startsWith('//') ? rawReturn : '/';
      const region = regionFromRequest(request);
      const gpc = detectGpc({ headers: request.headers });
      let next;
      if (action === 'accept') {
        next = { necessary: true, analytics: true, advertising: true, personalization: true };
      } else if (action === 'reject') {
        next = { necessary: true, analytics: false, advertising: false, personalization: false };
      } else {
        next = {
          necessary: true,
          analytics: form?.get('analytics') === '1',
          advertising: form?.get('advertising') === '1',
          personalization: form?.get('personalization') === '1',
        };
      }
      const eff = effectiveCategories(next, { gpc });
      const setCookie = serializeConsentCookie(eff, {
        version: config.version,
        gpc,
        cookieName: config.cookieName,
        maxAge: config.cookieMaxAgeSeconds,
        secure,
      });
      await recordCmpDecision({
        leads: env?.LEADS,
        categories: eff,
        region,
        gpc,
        version: config.version,
        source: c.source,
        pageUrl: url.origin + config.settingsPath,
      });
      const dest = config.settingsPath + '?saved=1&return_to=' + encodeURIComponent(returnTo);
      return new Response(null, {
        status: 303,
        headers: {
          location: dest,
          'set-cookie': setCookie,
          'cache-control': 'no-store',
          vary: 'Cookie, Sec-GPC',
        },
      });
    }
    return new Response('Method Not Allowed', { status: 405, headers: { allow: 'GET, HEAD, POST' } });
  }

  if (path === config.apiPath) {
    if (method !== 'POST') {
      return new Response(JSON.stringify({ ok: false, error: 'method-not-allowed' }), {
        status: 405,
        headers: { 'content-type': 'application/json; charset=utf-8', allow: 'POST', 'cache-control': 'no-store' },
      });
    }
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== 'object') {
      return new Response(JSON.stringify({ ok: false, error: 'invalid-json' }), {
        status: 400,
        headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
      });
    }
    const region = regionFromRequest(request);
    const gpc = Boolean(detectGpc({ headers: request.headers }) || body.gpc === true);
    const action = typeof body.action === 'string' ? body.action : 'save';
    let next;
    if (action === 'accept') {
      next = { necessary: true, analytics: true, advertising: true, personalization: true };
    } else if (action === 'reject' || action === 'dismiss') {
      next = { necessary: true, analytics: false, advertising: false, personalization: false };
    } else {
      next = normalizeCategories(body.categories);
    }
    const eff = effectiveCategories(next, { gpc });
    const setCookie = serializeConsentCookie(eff, {
      version: config.version,
      gpc,
      cookieName: config.cookieName,
      maxAge: config.cookieMaxAgeSeconds,
      secure,
    });
    const ledger = await recordCmpDecision({
      leads: env?.LEADS,
      subjectId: typeof body.subjectId === 'string' ? body.subjectId : null,
      categories: eff,
      region,
      gpc,
      version: config.version,
      source: c.source,
      pageUrl: url.origin + '/',
    });
    return new Response(
      JSON.stringify({
        ok: true,
        state: { version: config.version, region, gpc, decided: true, categories: eff, signals: ledger.signals },
        ledgerWritten: ledger.written,
      }),
      {
        status: 200,
        headers: {
          'content-type': 'application/json; charset=utf-8',
          'set-cookie': setCookie,
          'cache-control': 'no-store',
          vary: 'Cookie, Sec-GPC',
        },
      },
    );
  }

  return undefined;
}

/**
 * Inject the CMP (Consent Mode v2 defaults in <head>, CMP styles, non-modal banner,
 * preferences modal, footer "Cookie settings" link, and client runtime) into a public HTML response.
 * Never alters /confirm/*, /unsubscribe/*, /cookie-settings, or private owner responses.
 */
export async function injectCmpIntoResponse(response, request, configInput = {}) {
  const config = resolveCmpConfig(configInput);
  if (!config.enabled) return response;
  const ct = response.headers.get('content-type') ?? '';
  if (!ct.includes('text/html') || response.status >= 300) return response;
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, '') || '/';
  if (TOKEN_PAGE_RE.test(path) || path === config.settingsPath) return response;
  if (url.hostname.startsWith('private.')) return response;
  // greenput T15 / F13: owner pages served on a public host (the /owner mount on pendingbusiness and t4bs, and
  // localhost dev, which BaseNative treats as the owner host) are never altered: they carry noindex and no site footer.
  if (/^\/owner(\/|$)/.test(path)) return response;

  const htmlText = await response.text();
  const nonceMatch = htmlText.match(/<style nonce="([^"]+)">/);
  if (['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) && !htmlText.includes('<footer class="foot"')) return new Response(htmlText, { status: response.status, headers: response.headers });
  if (!nonceMatch || htmlText.includes('<section id="dl-cmp-banner" class="cmp-banner"')) {
    return new Response(htmlText, { status: response.status, headers: response.headers });
  }
  const nonce = nonceMatch[1];

  const state = resolveCmpRequestState(request, config);
  const defaultsJs = defaultsScript({ region: state.region, gpc: state.gpc });
  const cmpMarkup = renderCmpMarkup(config, state);
  const clientJs = renderCmpClientScript(config, state);
  // greenput T15 / F13: footer "Do Not Sell or Share My Personal Information" next to the reopen-choices
  // "Cookie settings" link (opens the CMP preferences modal; no-JS falls back to /cookie-settings), plus the
  // GPC indicator text near the footer link. The DNS link opens preferences with advertising and
  // personalization in view (CMP modal via JS; no-JS: /cookie-settings#dl-cmp-sale-share, the no-JS Advertising row).
  const footerLink = String(footerPrivacyControls(config, state, { modal: true }));

  let out = htmlText;
  out = out.replace('</style>', CMP_CSS + '</style>');
  out = out.replace('</head>', '<script nonce="' + nonce + '">' + defaultsJs + '</script>\n</head>');
  if (out.includes('<footer class="foot"')) {
    out = out.replace('<footer class="foot"', cmpMarkup + '\n<footer class="foot"');
  } else {
    out = out.replace('</body>', cmpMarkup + '\n</body>');
  }
  if (out.includes('<!--site-footer-privacy-->')) {
    out = out.replace('<!--site-footer-privacy-->', () => footerLink);
  } else if (out.includes('<nav aria-label="Footer">') && !out.includes('data-cmp-open')) {
    out = out.replace('</nav>\n</div></footer>', footerLink + '</nav>\n</div></footer>');
    if (!out.includes('data-cmp-open')) {
      out = out.replace('</nav></div></footer>', footerLink + '</nav></div></footer>');
    }
  }
  out = out.replace('</body>', '<script nonce="' + nonce + '">' + clientJs + '</script>\n</body>');

  const headers = new Headers(response.headers);
  const csp = headers.get('content-security-policy');
  if (csp && csp.includes("script-src 'none'")) {
    headers.set('content-security-policy', csp.replace("script-src 'none'", "script-src 'nonce-" + nonce + "'"));
  }
  const existingVary = headers.get('vary');
  headers.set('vary', existingVary ? existingVary + ', Cookie, Sec-GPC' : 'Cookie, Sec-GPC');
  headers.set('cache-control', 'private, no-cache, no-transform');

  return new Response(withIconSprite(out), { status: response.status, headers });
}
