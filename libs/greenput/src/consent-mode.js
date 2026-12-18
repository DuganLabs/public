// duganlabs T20 / brief F18: headless Google Consent Mode v2 signals and region-aware defaults.
//
// Headless only: no banner UI, no GTM snippet, no network calls, no storage. The shared loader (F21) and the
// CMP (F17) call into this module; it never loads a Google tag or GTM container itself.
//
// Guarantees:
//   - `default` consent commands are pushed to the dataLayer before any optional Google tag / GTM script.
//   - EEA / UK / CH default all four Consent Mode v2 signals to denied; other regions follow REGION_DEFAULTS_TABLE,
//     which is marked lawyer_review_pending and fails closed to denied until the lawyer approves opt-out regions.
//   - GPC (Sec-GPC: 1 or navigator.globalPrivacyControl) denies ad_storage, ad_user_data and ad_personalization.
//   - A choice emits exactly one `consent update` carrying all four signals, and the F7 ledger payloads built for
//     that same choice describe exactly the same effective categories.
//
// This module does not import or change ./consent.js (Warren's Dec 14 v2 consent wording).

/** The four Consent Mode v2 signals, in a stable order. */
export const CONSENT_MODE_SIGNALS = Object.freeze([
  'ad_storage',
  'analytics_storage',
  'ad_user_data',
  'ad_personalization',
]);

/** CMP categories (F17 / greenput F13): necessary is always on. */
export const CONSENT_CATEGORIES = Object.freeze(['necessary', 'analytics', 'advertising', 'personalization']);
export const OPTIONAL_CATEGORIES = Object.freeze(['analytics', 'advertising', 'personalization']);

/** Category -> Consent Mode v2 signal mapping (brief F18 scope). */
export const CATEGORY_SIGNALS = Object.freeze({
  necessary: Object.freeze([]),
  analytics: Object.freeze(['analytics_storage']),
  advertising: Object.freeze(['ad_storage', 'ad_user_data']),
  personalization: Object.freeze(['ad_personalization']),
});

const CATEGORY_ALIASES = Object.freeze({ essential: 'necessary', strictly_necessary: 'necessary' });

/** Signals that GPC forces to denied (CCPA 11 CCR 7025; brief F18 AC4). */
export const GPC_DENIED_SIGNALS = Object.freeze(['ad_storage', 'ad_user_data', 'ad_personalization']);

export const GRANTED = 'granted';
export const DENIED = 'denied';

const ALL_DENIED_SIGNALS = Object.freeze(
  Object.fromEntries(CONSENT_MODE_SIGNALS.map((s) => [s, DENIED])),
);

// EU 27 + Iceland, Liechtenstein, Norway (EEA), United Kingdom, Switzerland.
const EU = ['AT', 'BE', 'BG', 'HR', 'CY', 'CZ', 'DK', 'EE', 'FI', 'FR', 'DE', 'GR', 'HU', 'IE', 'IT', 'LV', 'LT', 'LU', 'MT', 'NL', 'PL', 'PT', 'RO', 'SK', 'SI', 'ES', 'SE'];
const EEA_EXTRA = ['IS', 'LI', 'NO'];
export const EEA_REGIONS = Object.freeze([...EU, ...EEA_EXTRA]);
export const UK_REGIONS = Object.freeze(['GB']);
export const CH_REGIONS = Object.freeze(['CH']);
/** ISO 3166-1 alpha-2 codes (plus Google's legacy 'UK') that default all four signals to denied. */
export const EEA_UK_CH_REGIONS = Object.freeze([...EEA_REGIONS, ...UK_REGIONS, 'UK', ...CH_REGIONS]);

const deniedCategories = () => Object.freeze({ necessary: true, analytics: false, advertising: false, personalization: false });

/**
 * Reviewed-ready region defaults table. `review` stays 'lawyer_review_pending' until the lawyer signs off the
 * region table (brief F18 lawyer_review: yes). Until then every row fails closed to necessary-only (all denied).
 * Rows are matched in order; the first row whose `regions` contains the resolved region wins, then `*`.
 */
export const REGION_DEFAULTS_TABLE = Object.freeze({
  version: 'f18-region-defaults-v1',
  review: 'lawyer_review_pending',
  rows: Object.freeze([
    Object.freeze({
      id: 'eea-uk-ch',
      regions: EEA_UK_CH_REGIONS,
      model: 'opt-in',
      categories: deniedCategories(),
    }),
    Object.freeze({
      id: 'rest-of-world',
      regions: '*',
      model: 'pending-lawyer-review',
      categories: deniedCategories(),
    }),
    Object.freeze({
      id: 'unknown',
      regions: '?',
      model: 'fail-closed',
      categories: deniedCategories(),
    }),
  ]),
});

const REGION_RE = /^[A-Z]{2}(?:-[A-Z0-9]{1,3})?$/;

/**
 * Explicitly resolve a region input to an ISO code, or null when unknown.
 * Accepts 'de', 'DE', 'US-CA', or { country, region } / { country, regionCode } (Cloudflare cf.country / cf.regionCode).
 */
export function resolveRegion(input) {
  if (input == null) return null;
  let code = '';
  if (typeof input === 'string') {
    code = input.trim().toUpperCase();
  } else if (typeof input === 'object') {
    const country = typeof input.country === 'string' ? input.country.trim().toUpperCase() : '';
    const sub = input.regionCode ?? input.subdivision;
    if (!country) return null;
    code = typeof sub === 'string' && sub.trim() && !country.includes('-') ? country + '-' + sub.trim().toUpperCase() : country;
  }
  if (code === 'UK') return 'GB';
  if (code === 'XX' || code === 'T1') return null; // Cloudflare unknown / Tor
  return REGION_RE.test(code) ? code : null;
}

function rowFor(table, region) {
  const rows = table.rows;
  if (region == null) return rows.find((r) => r.regions === '?') ?? rows.find((r) => r.regions === '*');
  const country = region.split('-')[0];
  const exact = rows.find((r) => Array.isArray(r.regions) && (r.regions.includes(region) || r.regions.includes(country)));
  return exact ?? rows.find((r) => r.regions === '*');
}

/** Detect GPC from a request (Sec-GPC: 1) and/or the browser (navigator.globalPrivacyControl === true). */
export function detectGpc({ headers, navigator: nav } = {}) {
  let h;
  if (headers) {
    if (typeof headers.get === 'function') h = headers.get('sec-gpc');
    else h = headers['sec-gpc'] ?? headers['Sec-GPC'];
  }
  if (h != null && String(h).trim() === '1') return true;
  return nav?.globalPrivacyControl === true;
}

/** Normalize a categories object: only explicit `true` grants an optional category; necessary is always true. */
export function normalizeCategories(input = {}) {
  const out = { necessary: true, analytics: false, advertising: false, personalization: false };
  if (input && typeof input === 'object') {
    for (const [k, v] of Object.entries(input)) {
      const key = CATEGORY_ALIASES[k] ?? k;
      if (OPTIONAL_CATEGORIES.includes(key) && v === true) out[key] = true;
    }
  }
  return out;
}

/** Map categories to the four Consent Mode v2 signals (GPC applied when gpc is true). */
export function categoriesToSignals(categories, { gpc = false } = {}) {
  const cats = normalizeCategories(categories);
  const signals = {};
  for (const s of CONSENT_MODE_SIGNALS) signals[s] = DENIED;
  for (const cat of OPTIONAL_CATEGORIES) {
    if (cats[cat]) for (const s of CATEGORY_SIGNALS[cat]) signals[s] = GRANTED;
  }
  if (gpc) for (const s of GPC_DENIED_SIGNALS) signals[s] = DENIED;
  return signals;
}

/** Effective categories after GPC: advertising and personalization are off when GPC is set. */
export function effectiveCategories(categories, { gpc = false } = {}) {
  const cats = normalizeCategories(categories);
  if (gpc) {
    cats.advertising = false;
    cats.personalization = false;
  }
  return cats;
}

/**
 * Region defaults: resolves the region, picks the table row, applies GPC.
 * Returns { region, rowId, review, categories, signals, gpc, gpcHonored }.
 */
export function regionDefaults(regionInput, { gpc = false, table = REGION_DEFAULTS_TABLE } = {}) {
  const region = resolveRegion(regionInput);
  const row = rowFor(table, region);
  const categories = effectiveCategories(row.categories, { gpc });
  return Object.freeze({
    region,
    rowId: row.id,
    review: table.review,
    categories: Object.freeze(categories),
    signals: Object.freeze(categoriesToSignals(row.categories, { gpc })),
    gpc: Boolean(gpc),
    gpcHonored: Boolean(gpc),
  });
}

function checkWait(v) {
  if (v == null) return null;
  if (!Number.isInteger(v) || v < 0 || v > 10000) throw new RangeError('consent-mode: wait_for_update must be an integer 0..10000 ms');
  return v;
}

/**
 * Build the ordered dataLayer commands for defaults:
 *   ['set', 'ads_data_redaction', bool] (when ads are denied by default),
 *   ['set', 'url_passthrough', bool],
 *   ['consent', 'default', { ...all four denied }]            (global fallback, fail closed),
 *   ['consent', 'default', { ...row signals, region: [...] }] (each explicit region row),
 *   ['consent', 'default', { ...resolved region signals }]    (only when the server resolved a region).
 * Later defaults for the same signal win in Consent Mode only until tags fire; the resolved-region command is last.
 */
export function buildDefaultCommands({ region, gpc = false, waitForUpdate = 500, adsDataRedaction = true, urlPassthrough = false, table = REGION_DEFAULTS_TABLE } = {}) {
  const wait = checkWait(waitForUpdate);
  const cmds = [];
  const resolved = regionDefaults(region, { gpc, table });
  if (adsDataRedaction) cmds.push(['set', 'ads_data_redaction', true]);
  cmds.push(['set', 'url_passthrough', Boolean(urlPassthrough)]);
  const withWait = (o) => (wait == null ? o : { ...o, wait_for_update: wait });
  cmds.push(['consent', 'default', withWait({ ...ALL_DENIED_SIGNALS })]);
  for (const row of table.rows) {
    if (!Array.isArray(row.regions)) continue;
    cmds.push(['consent', 'default', withWait({ ...categoriesToSignals(row.categories, { gpc }), region: [...row.regions] })]);
  }
  if (resolved.region != null) {
    cmds.push(['consent', 'default', withWait({ ...resolved.signals })]);
  }
  return { commands: cmds, defaults: resolved };
}

function ensureDataLayer(target) {
  if (!target || (typeof target !== 'object' && typeof target !== 'function')) {
    throw new TypeError('consent-mode: a window-like target or dataLayer host is required');
  }
  if (!Array.isArray(target.dataLayer)) target.dataLayer = [];
  return target.dataLayer;
}

// Google tags only treat Arguments objects pushed to the dataLayer as gtag commands.
function pushCommand(dataLayer, cmd) {
  (function gtag() {
    dataLayer.push(arguments);
  })(...cmd);
}

/** Serialize commands into an inline script string (for server-side rendering before any tag). */
export function defaultsScript(options = {}) {
  const { commands } = buildDefaultCommands(options);
  const body = commands.map((c) => 'gtag(' + c.map((x) => JSON.stringify(x)).join(',') + ');').join('');
  return 'window.dataLayer=window.dataLayer||[];function gtag(){window.dataLayer.push(arguments);}' + body;
}

/**
 * Headless Consent Mode controller.
 *   const cm = createConsentMode({ target: window, region, gpc });
 *   cm.applyDefaults();              // before any Google tag / GTM
 *   cm.loadTag(() => injectGtm());   // optional; runs only after defaults
 *   cm.update({ analytics: true });  // exactly one 'consent update'
 */
export function createConsentMode({ target = globalThis, region, gpc = false, waitForUpdate = 500, adsDataRedaction = true, urlPassthrough = false, table = REGION_DEFAULTS_TABLE } = {}) {
  let defaultsApplied = false;
  let defaults = null;
  let current = null;
  let updates = 0;

  const api = {
    applyDefaults() {
      if (defaultsApplied) return defaults;
      const dl = ensureDataLayer(target);
      const built = buildDefaultCommands({ region, gpc, waitForUpdate, adsDataRedaction, urlPassthrough, table });
      for (const c of built.commands) pushCommand(dl, c);
      defaultsApplied = true;
      defaults = built.defaults;
      current = { categories: defaults.categories, signals: defaults.signals };
      return defaults;
    },
    /** Load an optional Google tag / GTM after defaults. With no loader (app not opted into GTM) nothing loads. */
    loadTag(loader) {
      api.applyDefaults();
      if (typeof loader !== 'function') return false;
      loader();
      return true;
    },
    /** Emit exactly one consent update for a choice; returns the effective state. */
    update(choice = {}) {
      api.applyDefaults();
      const gpcNow = choice.gpc ?? gpc;
      const cats = effectiveCategories(choice.categories ?? choice, { gpc: gpcNow });
      const signals = categoriesToSignals(choice.categories ?? choice, { gpc: gpcNow });
      pushCommand(ensureDataLayer(target), ['consent', 'update', { ...signals }]);
      updates += 1;
      current = { categories: Object.freeze(cats), signals: Object.freeze(signals), gpc: Boolean(gpcNow) };
      return current;
    },
    get defaultsApplied() {
      return defaultsApplied;
    },
    get defaults() {
      return defaults;
    },
    get state() {
      return current;
    },
    get updateCount() {
      return updates;
    },
  };
  return api;
}

// ---- F7 consent-ledger payload parity -------------------------------------------------------------------

const SUBJECT_RE = /^[A-Za-z0-9._:-]{1,128}$/;
const VERSION_RE = /^[A-Za-z0-9._:-]{1,128}$/;
const F7_CHANNELS = Object.freeze(['call', 'sms', 'email']);

/**
 * F7 ledger `purpose` slug for each optional cookie category.
 * NOTE: the F7 ledger (dl-leads, migration 0012) requires a channel of call | sms | email and has no column for
 * region, GPC or categories, so the caller must pass the channel, and region / GPC / banner version are not part
 * of the F7 payload. Parity here means: the signals in the consent update equal the categories these payloads grant.
 */
export const CATEGORY_LEDGER_PURPOSE = Object.freeze({
  analytics: 'cookies-analytics',
  advertising: 'cookies-advertising',
  personalization: 'cookies-personalization',
});

/**
 * Build one F7 `recordConsent` payload per optional category for a choice. Uses the effective categories
 * (after GPC), so a GPC opt-out is recorded as a revoke for advertising and personalization.
 */
export function ledgerPayloadsForChoice({ subjectId, channel, categories, gpc = false, disclosureVersionId, captureMethod = 'web_form', source, pageUrl } = {}) {
  const sid = typeof subjectId === 'string' ? subjectId.trim() : '';
  if (!SUBJECT_RE.test(sid)) throw new TypeError('consent-mode: subjectId must be a pseudonymous id');
  const ch = typeof channel === 'string' ? channel.trim().toLowerCase() : '';
  if (!F7_CHANNELS.includes(ch)) throw new TypeError('consent-mode: channel must be one of call, sms, email (F7 ledger)');
  if (disclosureVersionId != null && !VERSION_RE.test(String(disclosureVersionId))) {
    throw new TypeError('consent-mode: invalid disclosureVersionId');
  }
  const cats = effectiveCategories(categories, { gpc });
  return OPTIONAL_CATEGORIES.map((cat) => {
    const rec = {
      subjectId: sid,
      channel: ch,
      purpose: CATEGORY_LEDGER_PURPOSE[cat],
      eventType: cats[cat] ? 'grant' : 'revoke',
      captureMethod,
    };
    if (disclosureVersionId != null) rec.disclosureVersionId = String(disclosureVersionId);
    if (source != null) rec.source = source;
    if (pageUrl != null) rec.pageUrl = pageUrl;
    if (gpc && (cat === 'advertising' || cat === 'personalization')) rec.reason = 'gpc';
    return rec;
  });
}

/** Reconstruct categories from F7 ledger payloads (latest record per category purpose wins). */
export function categoriesFromLedgerPayloads(records = []) {
  const cats = { necessary: true, analytics: false, advertising: false, personalization: false };
  for (const r of records) {
    const cat = OPTIONAL_CATEGORIES.find((c) => CATEGORY_LEDGER_PURPOSE[c] === r?.purpose);
    if (!cat) continue;
    cats[cat] = r.eventType === 'grant' || r.eventType === 're-consent';
  }
  return cats;
}

/** True when a consent update's signals describe exactly the categories in the F7 ledger payloads. */
export function signalsMatchLedger(signals, records) {
  const expected = categoriesToSignals(categoriesFromLedgerPayloads(records));
  return CONSENT_MODE_SIGNALS.every((s) => signals?.[s] === expected[s]);
}
