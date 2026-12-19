// duganlabs T23 / brief F21: shared consent + optional GTM loader for every GreenPut tenant.
//
// One entry (rendered by createTenant in ./tenant.js for all domain apps, seeded by
// tools/scripts/new-app.mjs) loads, strictly in this order:
//   1. Consent Mode v2 defaults (./consent-mode.js, F18) in <head>, before any tag;
//   2. the shared CMP (./cmp.js, F17): styles, banner, preferences modal, client runtime;
//   3. the GTM container, ONLY when the app opted in through content.json "loader.gtm"
//      and a valid container exists for the deploy target's environment.
//
// Guarantees:
//   - GTM is off by default: with no loader.gtm.enabled === true the response is exactly what the
//     CMP injection produced before this module existed (byte-identical), so GTM-off apps emit no
//     Google tag manager request and keep their CSP unchanged.
//   - The environment comes from the deploy target (env.DEPLOY_ENV, else the request host:
//     workers.dev staging hosts and localhost map to stg/dev, everything else is production).
//     Production only ever uses containers.prd and never carries gtm_auth / gtm_preview.
//     A missing or invalid container for the target environment fails closed (no GTM).
//   - CSP gains the Google Tag Manager origin only when GTM is actually injected.
//   - This is the only module allowed to contain a GTM snippet (tools/ci/gtm-snippet-guard.mjs).
//   - Zero PII: the loader reads only config, the deploy target and the host.
//   - Does not import or change ./consent.js (Warren's Dec 14 v2 lead-form consent wording).

import {
  resolveCmpConfig,
  resolveCmpRequestState,
  renderCmpMarkup,
  renderCmpClientScript,
  injectCmpIntoResponse,
} from './cmp.js';
import { defaultsScript, createConsentMode } from './consent-mode.js';

export const LOADER_ORDER = Object.freeze(['defaults', 'cmp', 'gtm']);
export const GTM_ENVS = Object.freeze(['dev', 'stg', 'prd']);
export const GTM_ORIGIN = 'https://www.googletagmanager.com';
export const DEFAULT_LOADER_CONFIG = Object.freeze({ gtm: Object.freeze({ enabled: false }) });

const CONTAINER_RE = /^GTM-[A-Z0-9]{4,12}$/;
const PREVIEW_RE = /^env-[0-9]{1,6}$/;
const AUTH_RE = /^[A-Za-z0-9_-]{1,64}$/;
const ENV_ALIASES = Object.freeze({
  dev: 'dev', development: 'dev', local: 'dev',
  stg: 'stg', staging: 'stg', preview: 'stg',
  prd: 'prd', prod: 'prd', production: 'prd',
});
const CONTAINER_KEYS = Object.freeze({ dev: ['dev', 'development'], stg: ['stg', 'staging'], prd: ['prd', 'prod', 'production'] });
const TOKEN_PAGE_RE = /^\/(?:confirm|unsubscribe)(?:\/|$)/;
const GTM_MARK = 'data-dl-loader="gtm"';

const attr = (v) => String(v).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/** Normalize a deploy environment name to dev | stg | prd, or null when unknown. */
export function normalizeGtmEnv(value) {
  if (typeof value !== 'string') return null;
  return ENV_ALIASES[value.trim().toLowerCase()] ?? null;
}

/**
 * Deploy target -> GTM environment. env.DEPLOY_ENV (set per wrangler env) wins when present; an
 * unknown explicit value returns null, which disables GTM (fail closed). Without DEPLOY_ENV the
 * request host decides: localhost/127.0.0.1 -> dev, *.workers.dev -> stg, any custom domain
 * (production apex or private host) -> prd.
 */
export function resolveDeployEnv({ env, request } = {}) {
  const explicit = env?.DEPLOY_ENV;
  if (explicit !== undefined && explicit !== null && String(explicit).trim() !== '') return normalizeGtmEnv(String(explicit));
  let host = '';
  try { host = new URL(request?.url ?? '').hostname.toLowerCase(); } catch { host = ''; }
  if (host === 'localhost' || host === '127.0.0.1' || host === '[::1]' || host.endsWith('.localhost')) return 'dev';
  if (host.endsWith('.workers.dev')) return 'stg';
  return 'prd';
}

/** Validate optional content.loader config. Returns error strings (empty = valid). */
export function validateLoaderConfig(cfg) {
  if (cfg === undefined || cfg === null) return [];
  if (!isObj(cfg)) return ['loader: must be an object'];
  const errors = [];
  const need = (ok, msg) => { if (!ok) errors.push(msg); };
  for (const k of Object.keys(cfg)) need(k === 'gtm' || k === 'categories', 'loader.' + k + ': unknown key');
  if (cfg.categories !== undefined) {
    need(isObj(cfg.categories), 'loader.categories: object');
    if (isObj(cfg.categories)) for (const [k, v] of Object.entries(cfg.categories)) {
      need(['analytics', 'advertising', 'personalization'].includes(k), 'loader.categories.' + k + ': unknown category');
      need(typeof v === 'boolean', 'loader.categories.' + k + ': boolean');
    }
  }
  const g = cfg.gtm;
  if (g === undefined) return errors;
  if (!isObj(g)) { errors.push('loader.gtm: object'); return errors; }
  for (const k of Object.keys(g)) need(['enabled', 'containers', 'containerId', 'environments'].includes(k), 'loader.gtm.' + k + ': unknown key');
  need(g.enabled === undefined || typeof g.enabled === 'boolean', 'loader.gtm.enabled: boolean');
  need(g.containerId === undefined || (typeof g.containerId === 'string' && CONTAINER_RE.test(g.containerId)), 'loader.gtm.containerId: GTM-XXXX container id');
  if (g.containers !== undefined) {
    need(isObj(g.containers), 'loader.gtm.containers: object keyed by dev | stg | prd');
    if (isObj(g.containers)) for (const [k, v] of Object.entries(g.containers)) {
      need(normalizeGtmEnv(k) !== null, 'loader.gtm.containers.' + k + ': unknown environment');
      need(typeof v === 'string' && CONTAINER_RE.test(v), 'loader.gtm.containers.' + k + ': GTM-XXXX container id');
    }
  }
  if (g.environments !== undefined) {
    need(isObj(g.environments), 'loader.gtm.environments: object keyed by dev | stg');
    if (isObj(g.environments)) for (const [k, v] of Object.entries(g.environments)) {
      const e = normalizeGtmEnv(k);
      need(e === 'dev' || e === 'stg', 'loader.gtm.environments.' + k + ': only dev | stg may carry preview params');
      need(isObj(v), 'loader.gtm.environments.' + k + ': object');
      if (isObj(v)) {
        need(typeof v.auth === 'string' && AUTH_RE.test(v.auth), 'loader.gtm.environments.' + k + '.auth: token');
        need(typeof v.preview === 'string' && PREVIEW_RE.test(v.preview), 'loader.gtm.environments.' + k + '.preview: env-N');
      }
    }
  }
  if (g.enabled === true) {
    const hasAny = typeof g.containerId === 'string' || (isObj(g.containers) && Object.values(g.containers).some((v) => typeof v === 'string'));
    need(hasAny, 'loader.gtm.enabled: needs containerId or containers');
  }
  return errors;
}

/** Resolve content.loader (falling back to the legacy content.cmp.gtm.enabled flag, which never carries a container). */
export function resolveLoaderConfig(content = {}, cmpConfigInput) {
  const raw = isObj(content) && isObj(content.loader) ? content.loader : {};
  const g = isObj(raw.gtm) ? raw.gtm : {};
  const legacy = isObj(cmpConfigInput) && isObj(cmpConfigInput.gtm) ? cmpConfigInput.gtm.enabled === true : false;
  return Object.freeze({
    valid: validateLoaderConfig(isObj(content) ? content.loader : undefined).length === 0,
    categories: isObj(raw.categories) ? Object.freeze({ ...raw.categories }) : null,
    gtm: Object.freeze({
      enabled: g.enabled === true || (g.enabled === undefined && legacy),
      containerId: typeof g.containerId === 'string' ? g.containerId : null,
      containers: isObj(g.containers) ? Object.freeze({ ...g.containers }) : null,
      environments: isObj(g.environments) ? Object.freeze({ ...g.environments }) : null,
    }),
  });
}

/**
 * Pick the GTM container for a deploy environment. Fails closed (active: false) when GTM is off,
 * the config is invalid, the environment is unknown, or no valid container exists for that
 * environment. Production reads only containers.prd (or the shared containerId); it never falls
 * back to a dev/stg container and never receives preview params.
 */
export function resolveGtmTarget(loaderConfig, deployEnv) {
  const off = (reason) => Object.freeze({ active: false, reason, env: deployEnv ?? null, containerId: null, preview: null });
  const cfg = loaderConfig ?? resolveLoaderConfig({});
  if (!cfg.valid) return off('invalid-config');
  if (!cfg.gtm.enabled) return off('gtm-off');
  if (!GTM_ENVS.includes(deployEnv)) return off('unknown-env');
  let id = null;
  if (cfg.gtm.containers) {
    for (const k of CONTAINER_KEYS[deployEnv]) if (typeof cfg.gtm.containers[k] === 'string') { id = cfg.gtm.containers[k]; break; }
  }
  if (id === null && cfg.gtm.containerId) id = cfg.gtm.containerId;
  if (typeof id !== 'string' || !CONTAINER_RE.test(id)) return off('no-container-for-env');
  let preview = null;
  if (deployEnv !== 'prd' && cfg.gtm.environments) {
    for (const k of CONTAINER_KEYS[deployEnv]) {
      const p = cfg.gtm.environments[k];
      if (isObj(p) && typeof p.auth === 'string' && AUTH_RE.test(p.auth) && typeof p.preview === 'string' && PREVIEW_RE.test(p.preview)) {
        preview = { auth: p.auth, preview: p.preview };
        break;
      }
    }
  }
  return Object.freeze({ active: true, reason: 'ok', env: deployEnv, containerId: id, preview: preview ? Object.freeze(preview) : null });
}

/** The GTM container snippet (head script form + noscript iframe), built only here. */
export function gtmSnippet(target, nonce = '') {
  if (!target?.active) return '';
  const id = target.containerId;
  if (!CONTAINER_RE.test(id)) return '';
  let extra = '';
  let extraQ = '';
  if (target.env !== 'prd' && target.preview) {
    extra = '&gtm_auth=' + target.preview.auth + '&gtm_preview=' + target.preview.preview + '&gtm_cookies_win=x';
    extraQ = '&amp;gtm_auth=' + attr(target.preview.auth) + '&amp;gtm_preview=' + attr(target.preview.preview) + '&amp;gtm_cookies_win=x';
  }
  const n = nonce ? ' nonce="' + attr(nonce) + '"' : '';
  const js = "(function(w,d,s,l,i){w[l]=w[l]||[];w[l].push({'gtm.start':new Date().getTime(),event:'gtm.js'});var f=d.getElementsByTagName(s)[0],j=d.createElement(s),dl=l!='dataLayer'?'&l='+l:'';j.async=true;j.src=" + JSON.stringify(GTM_ORIGIN + '/gtm.js?id=') + "+i+dl+" + JSON.stringify(extra) + ";if(f&&f.parentNode){f.parentNode.insertBefore(j,f);}else{(d.head||d.documentElement).appendChild(j);}})(window,document,'script','dataLayer'," + JSON.stringify(id) + ");";
  return '<script' + n + ' ' + GTM_MARK + ' data-dl-gtm-env="' + attr(target.env) + '">' + js + '</script>\n'
    + '<noscript><iframe src="' + GTM_ORIGIN + '/ns.html?id=' + attr(id) + extraQ + '" height="0" width="0" style="display:none;visibility:hidden" title="Google Tag Manager"></iframe></noscript>';
}

/** Add the Google Tag Manager origin to the CSP directives GTM needs. Only called when GTM is injected. */
export function withGtmCsp(csp) {
  if (typeof csp !== 'string' || !csp) return csp;
  const add = { 'script-src': GTM_ORIGIN, 'img-src': GTM_ORIGIN, 'connect-src': GTM_ORIGIN, 'frame-src': GTM_ORIGIN };
  return csp.split(';').map((part) => {
    const p = part.trim();
    if (!p) return p;
    const name = p.split(/\s+/)[0].toLowerCase();
    if (!add[name] || p.includes(GTM_ORIGIN)) return p;
    const tokens = p.split(/\s+/).filter((t) => t !== "'none'");
    tokens.push(add[name]);
    return tokens.join(' ');
  }).join('; ');
}

/**
 * Inject the loader into a public HTML response: Consent Mode v2 defaults, then the CMP, then
 * GTM only when opted in and resolved for the deploy target. Idempotent.
 */
export async function injectLoaderIntoResponse(response, request, { cmp, content, env } = {}) {
  const cmpConfig = resolveCmpConfig(cmp);
  const loaderConfig = resolveLoaderConfig(content ?? {}, cmp);
  const deployEnv = resolveDeployEnv({ env, request });
  const target = resolveGtmTarget(loaderConfig, deployEnv);

  // GTM off (every current site): exactly the previous CMP behaviour.
  if (!target.active) return cmpConfig.enabled ? injectCmpIntoResponse(response, request, cmpConfig) : response;

  const ct = response.headers.get('content-type') ?? '';
  if (!ct.includes('text/html') || response.status >= 300) return response;
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, '') || '/';
  if (TOKEN_PAGE_RE.test(path) || path === cmpConfig.settingsPath) return response;
  if (url.hostname.startsWith('private.')) return response;

  let res = response;
  if (cmpConfig.enabled) res = await injectCmpIntoResponse(response, request, cmpConfig);
  let out = await res.text();
  if (out.includes(GTM_MARK)) return new Response(out, { status: res.status, headers: res.headers });
  const nonceMatch = out.match(/<style nonce="([^"]+)">/) || out.match(/<script nonce="([^"]+)">/);
  if (!nonceMatch || !out.includes('</head>') || !out.includes('</body>')) return new Response(out, { status: res.status, headers: res.headers });
  const nonce = nonceMatch[1];

  if (!cmpConfig.enabled) {
    // No CMP on this page: still emit Consent Mode v2 defaults in <head> before GTM.
    if (!out.includes('gtag("consent","default"')) {
      const state = resolveCmpRequestState(request, cmpConfig);
      out = out.replace('</head>', '<script nonce="' + nonce + '" data-dl-loader="defaults">' + defaultsScript({ region: state.region, gpc: state.gpc }) + '</script>\n</head>');
    }
    const headers0 = new Headers(res.headers);
    const csp0 = headers0.get('content-security-policy');
    if (csp0 && csp0.includes("script-src 'none'")) headers0.set('content-security-policy', csp0.replace("script-src 'none'", "script-src 'nonce-" + nonce + "'"));
    res = new Response(out, { status: res.status, headers: headers0 });
  }

  // GTM goes after the CMP runtime (end of <body>), so the document order is defaults -> CMP -> GTM.
  const snippet = gtmSnippet(target, nonce);
  out = out.includes('</body>') ? out.replace('</body>', snippet + '\n</body>') : out + snippet;

  const headers = new Headers(res.headers);
  const csp = headers.get('content-security-policy');
  if (csp) headers.set('content-security-policy', withGtmCsp(csp));
  return new Response(out, { status: res.status, headers });
}

/**
 * Browser-side idempotent init, for pages that boot the loader on the client. Applies Consent
 * Mode v2 defaults first, runs the optional CMP init, then loads GTM only when the resolved
 * target is active. Returns the steps that ran, in order.
 */
export function initConsentLoader({ target = globalThis, region, gpc = false, loader, deployEnv = 'prd', cmpInit, document: doc = target?.document } = {}) {
  if (!target || typeof target !== 'object') throw new TypeError('loader: a window-like target is required');
  if (target.__dlConsentLoader) return target.__dlConsentLoader;
  const steps = [];
  const cm = createConsentMode({ target, region, gpc });
  cm.applyDefaults();
  steps.push('defaults');
  if (typeof cmpInit === 'function') cmpInit();
  steps.push('cmp');
  const cfg = loader && loader.gtm && 'valid' in loader ? loader : resolveLoaderConfig({ loader: loader ?? {} });
  const gtm = resolveGtmTarget(cfg, deployEnv);
  let gtmLoaded = false;
  if (gtm.active && doc && typeof doc.createElement === 'function') {
    cm.loadTag(() => {
      const s = doc.createElement('script');
      s.async = true;
      let src = GTM_ORIGIN + '/gtm.js?id=' + encodeURIComponent(gtm.containerId);
      if (gtm.env !== 'prd' && gtm.preview) src += '&gtm_auth=' + encodeURIComponent(gtm.preview.auth) + '&gtm_preview=' + encodeURIComponent(gtm.preview.preview) + '&gtm_cookies_win=x';
      s.src = src;
      (doc.head || doc.documentElement).appendChild(s);
    });
    gtmLoaded = true;
    steps.push('gtm');
  }
  const result = Object.freeze({ steps: Object.freeze(steps), gtmLoaded, env: deployEnv, containerId: gtm.containerId, reason: gtm.reason, consentMode: cm });
  target.__dlConsentLoader = result;
  return result;
}

export const mountConsentLoader = initConsentLoader;
