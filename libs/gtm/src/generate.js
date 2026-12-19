// duganlabs T21 / brief F19: GTM container as code. Deterministic generator of GTM API v2
// container versions from one shared base (base/container.json) plus per-app overrides
// (apps/<app>.json) for apps that opted in. Fails closed on any consent, trigger, schema,
// secret or PII problem. Pure: no network, no GTM API calls, no clock, no randomness.
//
// Consent events follow libs/greenput (F18 consent-mode.js, F17 cmp.js): the CMP pushes
// gtag('consent', 'default', ...) before any tag and one gtag('consent', 'update', ...) per choice.
// GTM surfaces the defaults at its built-in Consent Initialization event (gtm.init_consent) and a
// consent update as the dataLayer event "consent_update".

import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const LIB_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/** The seven Consent Mode consent types (Google consent mode reference). */
export const CONSENT_TYPES = Object.freeze([
  'ad_storage',
  'analytics_storage',
  'ad_user_data',
  'ad_personalization',
  'functionality_storage',
  'personalization_storage',
  'security_storage',
]);

/** Environments, matching GTM_ENVS in libs/greenput/src/loader.js (F21). */
export const ENVIRONMENTS = Object.freeze(['dev', 'stg', 'prd']);

/** Trigger kinds a non-essential tag may fire on, and the consent event each one stands for. */
export const CONSENT_TRIGGERS = Object.freeze({
  consentInit: 'gtm.init_consent',
  consentUpdate: 'consent_update',
});
export const CONSENT_UPDATE_EVENT = 'consent_update';

/** Naming conventions (README). */
export const NAME_PREFIX = 'dl - ';
export const APP_RE = /^[a-z0-9][a-z0-9-]{0,62}$/;

const VARIABLE_TYPES = Object.freeze(['c', 'v']);
const TAG_TYPES = Object.freeze(['googtag', 'gaawe', 'gaawc']);
const NL = String.fromCharCode(10);
const BS = String.fromCharCode(92); // backslash, kept out of source escapes

export class GtmError extends Error {
  constructor(errors) {
    const list = Array.isArray(errors) ? errors : [errors];
    super('libs/gtm: generation failed closed:' + NL + '- ' + list.join(NL + '- '));
    this.name = 'GtmError';
    this.errors = list;
  }
}

// ---- canonical JSON ---------------------------------------------------------------------------

const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

function sortDeep(v) {
  if (Array.isArray(v)) return v.map(sortDeep);
  if (v && typeof v === 'object') {
    const out = {};
    for (const k of Object.keys(v).sort(cmp)) out[k] = sortDeep(v[k]);
    return out;
  }
  return v;
}

/** Canonical JSON: keys sorted at every level, 2-space indent, trailing newline, LF only. */
export function canonicalJson(value) {
  return JSON.stringify(sortDeep(value), null, 2) + NL;
}

// ---- secrets and PII --------------------------------------------------------------------------

const D = '[0-9]';
const W = '[A-Za-z0-9_]';
const B = '(?:^|[^A-Za-z0-9_])';
const E = '(?:$|[^A-Za-z0-9_])';
const LEAK_PATTERNS = Object.freeze([
  ['email address', new RegExp('[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+[.][A-Za-z]{2,}')],
  ['phone number', new RegExp('[+]' + D + '[0-9 ().-]{8,}' + D + '|[(]' + D + '{3}[)] ?' + D + '{3}[ .-]' + D + '{4}|' + B + D + '{3}[ .-]' + D + '{3}[ .-]' + D + '{4}' + E)],
  ['Google API key', new RegExp('AIza[0-9A-Za-z_-]{20,}')],
  ['private key', /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  ['access token', new RegExp(B + '(?:gh[pousr]_[0-9A-Za-z]{20,}|github_pat_[0-9A-Za-z_]{20,}|xox[abposr]-[0-9A-Za-z-]{10,}|sk-[0-9A-Za-z_-]{20,}|ya29[.][0-9A-Za-z_-]{10,})' + E)],
  ['JSON web token', new RegExp(B + 'eyJ[A-Za-z0-9_-]{8,}[.][A-Za-z0-9_-]{8,}[.][A-Za-z0-9_-]{8,}')],
  ['GTM preview auth token', /gtm_(?:auth|preview)=/],
  ['GTM container id literal (container ids are config: use {{container_id}})', new RegExp(B + 'GTM' + '-[A-Z0-9]{4,}' + E)],
  ['credential field', /"(?:password|passwd|secret|client_secret|api_?key|access_?token|refresh_?token|private_key)" *: *"?(?![{])/i],
]);

/** Return leak descriptions found in text (empty when clean). */
export function findLeaks(text) {
  const hits = [];
  for (const [label, re] of LEAK_PATTERNS) if (re.test(text)) hits.push(label);
  return hits;
}
// ---- loading ----------------------------------------------------------------------------------

function readJson(path, label, errors) {
  let text;
  try {
    text = readFileSync(path, 'utf8');
  } catch (e) {
    errors.push(label + ': cannot read (' + e.code + ')');
    return null;
  }
  for (const leak of findLeaks(text)) errors.push(label + ': contains ' + leak);
  try {
    return JSON.parse(text);
  } catch (e) {
    errors.push(label + ': invalid JSON (' + e.message + ')');
    return null;
  }
}

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isStr = (v) => typeof v === 'string' && v.length > 0;

function checkKeys(obj, allowed, label, errors) {
  for (const k of Object.keys(obj)) if (!allowed.includes(k)) errors.push(label + ': unknown key "' + k + '"');
}

function checkName(name, label, errors) {
  if (!isStr(name)) { errors.push(label + ': name is required'); return false; }
  if (!name.startsWith(NAME_PREFIX)) errors.push(label + ': name "' + name + '" must start with "' + NAME_PREFIX + '"');
  return true;
}

// ---- source validation ------------------------------------------------------------------------

function validateVariable(v, label, errors) {
  if (!isObj(v)) { errors.push(label + ': must be an object'); return; }
  checkKeys(v, ['name', 'type', 'value', 'dataLayerName', 'environments'], label, errors);
  checkName(v.name, label, errors);
  if (!VARIABLE_TYPES.includes(v.type)) errors.push(label + ': type must be one of ' + VARIABLE_TYPES.join(', '));
  if (v.type === 'c' && typeof v.value !== 'string') errors.push(label + ': constant variable needs a string value');
  if (v.type === 'v' && !isStr(v.dataLayerName)) errors.push(label + ': data layer variable needs dataLayerName');
  if (v.environments !== undefined) checkEnvironments(v.environments, label, errors);
}

function checkEnvironments(envs, label, errors) {
  if (!Array.isArray(envs) || envs.length === 0) { errors.push(label + ': environments must be a non-empty array'); return; }
  for (const e of envs) if (!ENVIRONMENTS.includes(e)) errors.push(label + ': unknown environment "' + e + '"');
}

function validateTrigger(t, label, errors) {
  if (!isObj(t)) { errors.push(label + ': must be an object'); return; }
  checkKeys(t, ['name', 'type', 'event'], label, errors);
  checkName(t.name, label, errors);
  if (t.type === 'consentInit') {
    if (t.event !== undefined) errors.push(label + ': consentInit trigger takes no event');
  } else if (t.type === 'customEvent') {
    if (t.event !== CONSENT_UPDATE_EVENT) {
      errors.push(label + ': customEvent trigger must listen for "' + CONSENT_UPDATE_EVENT + '" (got ' + JSON.stringify(t.event) + '); other events can fire before consent');
    }
  } else {
    errors.push(label + ': trigger type ' + JSON.stringify(t.type) + ' is not a consent trigger (allowed: consentInit, customEvent "' + CONSENT_UPDATE_EVENT + '")');
  }
}

function validateTag(t, label, errors, triggerNames) {
  if (!isObj(t)) { errors.push(label + ': must be an object'); return; }
  checkKeys(t, ['name', 'type', 'essential', 'consent', 'triggers', 'parameters', 'environments'], label, errors);
  checkName(t.name, label, errors);
  if (!TAG_TYPES.includes(t.type)) errors.push(label + ': tag type must be one of ' + TAG_TYPES.join(', ') + ' (custom HTML and custom templates are not allowed)');
  if (t.essential !== undefined && typeof t.essential !== 'boolean') errors.push(label + ': essential must be boolean');
  const essential = t.essential === true;
  if (t.environments !== undefined) checkEnvironments(t.environments, label, errors);

  // Consent Mode v2 additional consent checks.
  if (!essential) {
    if (!Array.isArray(t.consent) || t.consent.length === 0) {
      errors.push(label + ': non-essential tag is missing consent settings (consent: [...Consent Mode v2 types])');
    }
  }
  if (t.consent !== undefined) {
    if (!Array.isArray(t.consent)) errors.push(label + ': consent must be an array');
    else for (const c of t.consent) if (!CONSENT_TYPES.includes(c)) errors.push(label + ': unknown consent type ' + JSON.stringify(c));
  }

  // Triggers.
  if (!Array.isArray(t.triggers) || t.triggers.length === 0) {
    errors.push(label + ': triggers must be a non-empty array of trigger names');
  } else {
    for (const n of t.triggers) {
      if (!triggerNames.has(n)) { errors.push(label + ': unknown trigger ' + JSON.stringify(n)); continue; }
      if (!essential && !triggerNames.get(n)) errors.push(label + ': non-essential tag uses pre-consent trigger ' + JSON.stringify(n));
    }
  }
  if (t.parameters !== undefined) {
    if (!isObj(t.parameters)) errors.push(label + ': parameters must be an object');
    else for (const [k, v] of Object.entries(t.parameters)) {
      if (typeof v !== 'string' && typeof v !== 'boolean') errors.push(label + ': parameter ' + k + ' must be a string or boolean');
    }
  }
}

function validateCollection(list, kind, label, errors) {
  if (list === undefined) return [];
  if (!Array.isArray(list)) { errors.push(label + ': ' + kind + ' must be an array'); return []; }
  return list;
}

/**
 * Load base + overrides from a libs/gtm-shaped root. Returns { base, overrides: Map<app, override> }.
 * Throws GtmError on unreadable or leaky files.
 */
export function loadSources(root = LIB_ROOT) {
  const errors = [];
  const base = readJson(join(root, 'base', 'container.json'), 'base/container.json', errors);
  const overrides = new Map();
  const appsDir = join(root, 'apps');
  if (existsSync(appsDir)) {
    for (const f of readdirSync(appsDir).sort(cmp)) {
      if (!f.endsWith('.json')) continue;
      const app = f.slice(0, -5);
      const label = 'apps/' + f;
      if (!APP_RE.test(app)) errors.push(label + ': file name must be a lower-case app id');
      const ov = readJson(join(appsDir, f), label, errors);
      if (ov !== null) overrides.set(app, ov);
    }
  }
  if (errors.length) throw new GtmError(errors);
  return { base, overrides };
}
// ---- merge and generate -----------------------------------------------------------------------

function mergeByName(kind, baseList, ov, errors, label) {
  const out = new Map();
  for (const item of baseList) if (isObj(item) && isStr(item.name)) out.set(item.name, item);
  if (ov.remove !== undefined) {
    if (!Array.isArray(ov.remove)) errors.push(label + ': remove must be an array of names');
    else for (const n of ov.remove) {
      if (kind === 'triggers') errors.push(label + ': override may not remove base consent trigger ' + JSON.stringify(n));
      else if (!out.has(n)) errors.push(label + ': remove names unknown base ' + kind + ' ' + JSON.stringify(n));
      else out.delete(n);
    }
  }
  const list = ov[kind] === undefined ? [] : ov[kind];
  if (!Array.isArray(list)) { errors.push(label + ': ' + kind + ' must be an array'); return [...out.values()]; }
  const seen = new Set();
  for (const item of list) {
    if (!isObj(item) || !isStr(item.name)) { errors.push(label + ': every ' + kind + ' needs a name'); continue; }
    if (seen.has(item.name)) errors.push(label + ': duplicate ' + kind + ' "' + item.name + '"');
    seen.add(item.name);
    if (kind === 'triggers' && baseList.some((b) => isObj(b) && b.name === item.name)) {
      errors.push(label + ': override may not redefine base trigger "' + item.name + '"');
      continue;
    }
    out.set(item.name, item);
  }
  return [...out.values()];
}

const PLACEHOLDER_RE = new RegExp('[{][{] *([a-z_]+) *[}][}]', 'g');

function template(value, ctx) {
  if (typeof value !== 'string') return value;
  return value.replace(PLACEHOLDER_RE, (m, key) => {
    if (key === 'app' || key === 'environment') return ctx[key];
    if (Object.prototype.hasOwnProperty.call(ctx.config, key)) return ctx.config[key];
    ctx.errors.push(ctx.label + ': unknown or unset placeholder ' + m);
    return m;
  });
}

function fingerprint(entity) {
  const { fingerprint: _fp, ...rest } = entity;
  return createHash('sha256').update(canonicalJson(rest)).digest('hex').slice(0, 16);
}

const byName = (a, b) => cmp(a.name, b.name);
const inEnv = (item, env) => item.environments === undefined || (Array.isArray(item.environments) && item.environments.includes(env));

function param(key, value) {
  if (typeof value === 'boolean') return { type: 'boolean', key, value: String(value) };
  return { type: 'template', key, value };
}

/**
 * Generate the GTM API v2 ContainerVersion payload for one opted-in app and environment.
 * sources: { base, overrides } from loadSources (or fixtures). Throws GtmError when the app has not
 * opted in or when validation fails.
 */
export function generateContainer(sources, app, env) {
  const errors = [];
  if (!APP_RE.test(String(app))) throw new GtmError('invalid app id ' + JSON.stringify(app));
  if (!ENVIRONMENTS.includes(env)) throw new GtmError('unknown environment ' + JSON.stringify(env) + ' (dev | stg | prd)');
  const ov = sources.overrides.get(app);
  if (!ov) throw new GtmError('app "' + app + '" has not opted in (no libs/gtm/apps/' + app + '.json); nothing is generated');
  const label = 'apps/' + app + '.json';
  if (!isObj(ov)) throw new GtmError(label + ': must be an object');
  if (ov.optIn !== true) throw new GtmError('app "' + app + '" has not opted in (' + label + ' does not set "optIn": true); nothing is generated');
  checkKeys(ov, ['app', 'optIn', 'environments', 'config', 'variables', 'triggers', 'tags', 'remove'], label, errors);
  if (ov.app !== undefined && ov.app !== app) errors.push(label + ': "app" must equal the file name "' + app + '"');
  const envs = ov.environments === undefined ? [...ENVIRONMENTS] : ov.environments;
  checkEnvironments(envs, label, errors);
  const config = {};
  if (ov.config !== undefined) {
    if (!isObj(ov.config)) errors.push(label + ': config must be an object');
    else for (const [k, v] of Object.entries(ov.config)) {
      if (!/^[a-z][a-z0-9_]*$/.test(k) || k === 'app' || k === 'environment') errors.push(label + ': invalid config key "' + k + '"');
      if (typeof v === 'string') config[k] = v;
      else if (isObj(v)) {
        checkKeys(v, ENVIRONMENTS, label + ': config.' + k, errors);
        if (typeof v[env] === 'string') config[k] = v[env];
        else if (envs.includes(env)) errors.push(label + ': config.' + k + ' has no string value for environment ' + env);
      } else errors.push(label + ': config.' + k + ' must be a string or an object keyed by environment');
    }
  }
  for (const leak of findLeaks(JSON.stringify(config))) errors.push(label + ': config contains ' + leak);

  const base = sources.base;
  if (!isObj(base)) throw new GtmError('base/container.json: must be an object');
  checkKeys(base, ['variables', 'triggers', 'tags'], 'base/container.json', errors);
  const baseTriggers = validateCollection(base.triggers, 'triggers', 'base/container.json', errors);
  const baseVariables = validateCollection(base.variables, 'variables', 'base/container.json', errors);
  const baseTags = validateCollection(base.tags, 'tags', 'base/container.json', errors);

  const triggers = mergeByName('triggers', baseTriggers, ov, errors, label);
  const variables = mergeByName('variables', baseVariables, ov, errors, label);
  const tags = mergeByName('tags', baseTags, ov, errors, label);

  // Trigger names -> true when the trigger is a consent trigger.
  const triggerNames = new Map();
  triggers.forEach((t, i) => {
    const before = errors.length;
    validateTrigger(t, 'trigger[' + i + ']', errors);
    if (isObj(t) && isStr(t.name)) {
      if (triggerNames.has(t.name)) errors.push('duplicate trigger "' + t.name + '"');
      triggerNames.set(t.name, errors.length === before);
    }
  });
  const baseConsentKinds = new Set(baseTriggers.filter(isObj).map((t) => t.type));
  if (!baseConsentKinds.has('consentInit')) errors.push('base/container.json: missing the consentInit (consent initialized) trigger');

  variables.forEach((v, i) => validateVariable(v, 'variable[' + i + ']', errors));
  tags.forEach((t, i) => validateTag(t, 'tag[' + i + ']', errors, triggerNames));
  for (const [kind, list] of [['variable', variables], ['tag', tags]]) {
    const names = new Set();
    for (const x of list) if (isObj(x)) { if (names.has(x.name)) errors.push('duplicate ' + kind + ' "' + x.name + '"'); names.add(x.name); }
  }
  if (errors.length) throw new GtmError(errors);
  if (!envs.includes(env)) return null; // opted in, but not for this environment
  // Build GTM API entities with stable ids (sorted by name, from 1).
  const ctx = { app, environment: env, config, errors, label };
  const triggerId = new Map();
  const outTriggers = triggers.filter((t) => inEnv(t, env)).sort(byName).map((t, i) => {
    const id = String(i + 1);
    triggerId.set(t.name, id);
    const e = { triggerId: id, name: t.name, type: t.type };
    if (t.type === 'customEvent') {
      e.customEventFilter = [{ type: 'equals', parameter: [param('arg0', '{{_event}}'), param('arg1', t.event)] }];
    }
    e.fingerprint = fingerprint(e);
    return e;
  });
  const outVariables = variables.filter((v) => inEnv(v, env)).sort(byName).map((v, i) => {
    const e = { variableId: String(i + 1), name: v.name, type: v.type, parameter: [] };
    if (v.type === 'c') e.parameter.push(param('value', template(v.value, ctx)));
    else {
      e.parameter.push(param('name', template(v.dataLayerName, ctx)));
      e.parameter.push({ type: 'integer', key: 'dataLayerVersion', value: '2' });
    }
    e.fingerprint = fingerprint(e);
    return e;
  });
  const outTags = tags.filter((t) => inEnv(t, env)).sort(byName).map((t, i) => {
    const firing = t.triggers.map((n) => triggerId.get(n)).filter(Boolean).sort((a, b) => Number(a) - Number(b));
    if (firing.length === 0) errors.push('tag "' + t.name + '": none of its triggers exist in environment ' + env);
    const e = {
      tagId: String(i + 1),
      name: t.name,
      type: t.type,
      parameter: Object.keys(t.parameters ?? {}).sort(cmp).map((k) => param(k, template(t.parameters[k], ctx))),
      firingTriggerId: firing,
      consentSettings: t.essential === true && !(t.consent && t.consent.length)
        ? { consentStatus: 'notNeeded' }
        : {
            consentStatus: 'needed',
            consentType: { type: 'list', list: [...new Set(t.consent)].sort(cmp).map((c) => ({ type: 'template', value: c })) },
          },
    };
    e.fingerprint = fingerprint(e);
    return e;
  });
  if (errors.length) throw new GtmError(errors);

  const version = {
    name: 'dl ' + app + ' ' + env,
    description: 'Generated from libs/gtm (base + apps/' + app + '.json) for ' + env + '. Do not edit in the GTM UI.',
    container: { name: 'dl ' + app + ' ' + env, usageContext: ['web'] },
    tag: outTags,
    trigger: outTriggers,
    variable: outVariables,
  };
  version.fingerprint = fingerprint(version);
  const payload = { exportFormatVersion: 2, app, environment: env, containerVersion: version };
  const leaks = findLeaks(canonicalJson(payload));
  if (leaks.length) throw new GtmError('generated payload for ' + app + '/' + env + ' contains ' + leaks.join(', '));
  const schemaErrors = validateContainerVersion(payload);
  if (schemaErrors.length) throw new GtmError(schemaErrors);
  return payload;
}

/** Generate every environment of every opted-in app, sorted by app then environment. Apps not opted in are skipped. */
export function generateAll(sources) {
  const out = [];
  for (const app of [...sources.overrides.keys()].sort(cmp)) {
    const ov = sources.overrides.get(app);
    if (!isObj(ov) || ov.optIn !== true) continue;
    for (const env of ENVIRONMENTS) {
      const p = generateContainer(sources, app, env);
      if (p) out.push(p);
    }
  }
  return out;
}

// ---- schema -----------------------------------------------------------------------------------

/** Structural validation of a generated GTM API v2 container version payload. Returns error strings. */
export function validateContainerVersion(p) {
  const errors = [];
  const E2 = (m) => errors.push('schema: ' + m);
  if (!isObj(p)) return ['schema: payload must be an object'];
  if (p.exportFormatVersion !== 2) E2('exportFormatVersion must be 2');
  if (!APP_RE.test(String(p.app))) E2('app must be an app id');
  if (!ENVIRONMENTS.includes(p.environment)) E2('environment must be dev | stg | prd');
  const cv = p.containerVersion;
  if (!isObj(cv)) return [...errors, 'schema: containerVersion must be an object'];
  if (!isStr(cv.name)) E2('containerVersion.name required');
  if (!/^[0-9a-f]{16}$/.test(String(cv.fingerprint))) E2('containerVersion.fingerprint must be 16 hex chars');
  if (!isObj(cv.container) || !Array.isArray(cv.container.usageContext) || !cv.container.usageContext.includes('web')) E2('container.usageContext must include web');
  for (const k of ['tag', 'trigger', 'variable']) if (!Array.isArray(cv[k])) E2('containerVersion.' + k + ' must be an array');
  if (errors.length) return errors;
  const triggerIds = new Set();
  cv.trigger.forEach((t, i) => {
    if (!isStr(t.triggerId) || !isStr(t.name)) E2('trigger[' + i + '] needs triggerId and name');
    if (!['consentInit', 'customEvent'].includes(t.type)) E2('trigger[' + i + '] type ' + JSON.stringify(t.type) + ' is not a consent trigger');
    if (t.type === 'customEvent') {
      const f = t.customEventFilter?.[0]?.parameter?.find((x) => x.key === 'arg1')?.value;
      if (f !== CONSENT_UPDATE_EVENT) E2('trigger[' + i + '] custom event must be ' + CONSENT_UPDATE_EVENT);
    }
    if (!/^[0-9a-f]{16}$/.test(String(t.fingerprint))) E2('trigger[' + i + '] fingerprint');
    if (triggerIds.has(t.triggerId)) E2('duplicate triggerId ' + t.triggerId);
    triggerIds.add(t.triggerId);
  });
  cv.variable.forEach((v, i) => {
    if (!isStr(v.variableId) || !isStr(v.name) || !VARIABLE_TYPES.includes(v.type)) E2('variable[' + i + '] invalid');
    if (!Array.isArray(v.parameter)) E2('variable[' + i + '] parameter must be an array');
  });
  cv.tag.forEach((t, i) => {
    if (!isStr(t.tagId) || !isStr(t.name) || !TAG_TYPES.includes(t.type)) E2('tag[' + i + '] invalid');
    if (!Array.isArray(t.firingTriggerId) || t.firingTriggerId.length === 0) E2('tag[' + i + '] needs firingTriggerId');
    else for (const id of t.firingTriggerId) if (!triggerIds.has(id)) E2('tag[' + i + '] fires on unknown or pre-consent trigger ' + id);
    const cs = t.consentSettings;
    if (!isObj(cs) || !['needed', 'notNeeded'].includes(cs.consentStatus)) { E2('tag[' + i + '] consentSettings.consentStatus invalid'); return; }
    if (cs.consentStatus === 'needed') {
      const list = cs.consentType?.list;
      if (cs.consentType?.type !== 'list' || !Array.isArray(list) || list.length === 0) E2('tag[' + i + '] needs a consentType list');
      else for (const c of list) if (c.type !== 'template' || !CONSENT_TYPES.includes(c.value)) E2('tag[' + i + '] unknown consent type ' + JSON.stringify(c.value));
    }
    if (!/^[0-9a-f]{16}$/.test(String(t.fingerprint))) E2('tag[' + i + '] fingerprint');
  });
  return errors;
}