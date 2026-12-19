// duganlabs T24 / brief F22: drift detection between the generated repo container and a live or
// snapshot GTM container (published version or workspace) for opted-in apps only. Normalizes away
// volatile live-only GTM metadata, compares entities by name, and flags consent downgrades
// (critical). Pure and offline by default: live reads go only through an injected read-only fetcher
// (the CLI wires none, so T24 makes zero live GTM API calls). Reports carry names, kinds and field
// names only, and are scanned and redacted so no secret or personal data is printed.
import { CONSENT_TYPES, CONSENT_UPDATE_EVENT, ENVIRONMENTS, GtmError, canonicalJson, findLeaks, generateContainer } from './generate.js';
import { redact } from './publish.js';

const NL = String.fromCharCode(10);
const byName = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

/** Exit codes of the drift command. */
export const DRIFT_EXIT = Object.freeze({ clean: 0, error: 1, drift: 2, consentDowngrade: 3 });

/** Read-only credential and target NAMES read from the environment when fetching live (values live only in Doppler duganlabs). */
export const READONLY_CREDENTIAL_ENV = Object.freeze(['GTM_READONLY_SERVICE_ACCOUNT_JSON']);
export const readTargetEnvNames = (app, env) => [
  'GTM_ACCOUNT_ID_' + app.replace(/-/g, '_').toUpperCase(),
  'GTM_CONTAINER_ID_' + app.replace(/-/g, '_').toUpperCase() + '_' + env.toUpperCase(),
];

/** Volatile live-only GTM metadata that carries no semantic meaning. */
export const VOLATILE_KEYS = Object.freeze([
  'fingerprint', 'path', 'accountId', 'containerId', 'containerVersionId', 'workspaceId', 'tagManagerUrl',
  'tagId', 'triggerId', 'variableId', 'folderId', 'parentFolderId',
]);
const VOLATILE = new Set(VOLATILE_KEYS);

/** GTM built-in trigger ids (live containers reference these without a trigger entity). */
export const BUILTIN_TRIGGERS = Object.freeze({
  '2147479553': { name: 'builtin:all-pages (pageview)', consent: false },
  '2147479572': { name: 'builtin:consent-initialization', consent: true },
  '2147479573': { name: 'builtin:initialization', consent: false },
});

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isSet = (v) => typeof v === 'string' && v.trim().length > 0;

/** Names (never values) of read-only environment entries missing for a live read. */
export function missingReadCredentials(envVars, app, env) {
  return [...READONLY_CREDENTIAL_ENV, ...readTargetEnvNames(app, env)].filter((n) => !isSet(envVars?.[n]));
}

/** Unwrap a snapshot/live payload to its containerVersion (accepts version, { containerVersion }, workspace or live-version wrappers). */
function versionOf(payload) {
  if (!isObj(payload)) return null;
  if (isObj(payload.containerVersion)) return payload.containerVersion;
  if (isObj(payload.liveVersion)) return payload.liveVersion;
  if (Array.isArray(payload.tag) || Array.isArray(payload.trigger) || Array.isArray(payload.variable)) return payload;
  return null;
}

const triggerIsConsent = (t) =>
  t?.type === 'consentInit' ||
  (t?.type === 'customEvent' && (t.customEventFilter ?? []).some((f) => (f.parameter ?? []).some((p) => p.key === 'arg1' && p.value === CONSENT_UPDATE_EVENT)));

/**
 * Normalize one container payload: strip volatile keys, resolve trigger/tag id references to names,
 * sort entities by name. Returns { version, triggers: Map(name -> {type, consent}) }.
 */
export function normalizeContainer(payload) {
  const v = versionOf(payload);
  if (!v) throw new GtmError('snapshot is not a GTM container version payload');
  const trigById = new Map();
  const triggers = new Map();
  for (const t of Array.isArray(v.trigger) ? v.trigger : []) {
    if (!isObj(t) || typeof t.name !== 'string') continue;
    if (t.triggerId !== undefined) trigById.set(String(t.triggerId), t.name);
    triggers.set(t.name, { type: t.type ?? null, consent: triggerIsConsent(t) });
  }
  const resolveTrigger = (id) => {
    const s = String(id);
    if (trigById.has(s)) return trigById.get(s);
    if (BUILTIN_TRIGGERS[s]) return BUILTIN_TRIGGERS[s].name;
    return 'unknown-trigger:' + s;
  };
  const isTriggerRef = (k) => /TriggerId$/.test(k);
  const walk = (x, key) => {
    if (Array.isArray(x)) {
      if (isTriggerRef(key)) return x.map((id) => resolveTrigger(id)).sort(byName);
      return x.map((e) => walk(e));
    }
    if (isObj(x)) {
      const out = {};
      for (const k of Object.keys(x)) {
        if (VOLATILE.has(k)) continue;
        if (isTriggerRef(k) && !Array.isArray(x[k])) { out[k] = [resolveTrigger(x[k])]; continue; }
        out[k] = walk(x[k], k);
      }
      return out;
    }
    return x;
  };
  const list = (arr) => (Array.isArray(arr) ? arr : []).filter(isObj).map((e) => walk(e)).sort((a, b) => byName(String(a.name), String(b.name)));
  const version = walk(v);
  version.tag = list(v.tag);
  version.trigger = list(v.trigger);
  version.variable = list(v.variable);
  // Built-in trigger references are consent-known too.
  for (const b of Object.values(BUILTIN_TRIGGERS)) triggers.set(b.name, { type: 'builtin', consent: b.consent });
  return { version, triggers };
}

const indexByName = (list) => {
  const m = new Map();
  for (const e of Array.isArray(list) ? list : []) if (typeof e?.name === 'string') m.set(e.name, e);
  return m;
};

function changedFields(x, y) {
  return [...new Set([...Object.keys(x), ...Object.keys(y)])].sort(byName).filter((k) => canonicalJson(x[k] ?? null) !== canonicalJson(y[k] ?? null));
}

const consentList = (cs) => (cs?.consentType?.list ?? []).map((c) => c?.value).filter((c) => typeof c === 'string').sort(byName);
const consentSummary = (cs) => (!cs ? 'none' : cs.consentStatus === 'notNeeded' ? 'notNeeded' : String(cs.consentStatus) + ':' + consentList(cs).join(','));

/** Pre-consent firing: any firing trigger that is not a consent trigger, or no firing trigger at all is fine. */
function preConsentTriggers(tag, triggers) {
  const out = [];
  for (const n of Array.isArray(tag.firingTriggerId) ? tag.firingTriggerId : []) {
    const info = triggers.get(n);
    if (!info || info.consent !== true) out.push(n);
  }
  return out;
}

/**
 * Compare one generated repo payload with one live/snapshot payload.
 * Returns { source, status, drift[], consentDowngrades[] }.
 */
export function compareContainer(repo, snapshot, source = 'snapshot') {
  const r = normalizeContainer(repo);
  const l = normalizeContainer(snapshot);
  const drift = [];
  const consentDowngrades = [];
  for (const [kind, key] of [['tag', 'tag'], ['trigger', 'trigger'], ['variable', 'variable']]) {
    const a = indexByName(r.version[key]);
    const b = indexByName(l.version[key]);
    for (const name of [...new Set([...a.keys(), ...b.keys()])].sort(byName)) {
      if (!b.has(name)) drift.push({ kind, name, change: 'removed', fields: [] });
      else if (!a.has(name)) drift.push({ kind, name, change: 'added', fields: [] });
      else if (canonicalJson(a.get(name)) !== canonicalJson(b.get(name))) drift.push({ kind, name, change: 'modified', fields: changedFields(a.get(name), b.get(name)) });
    }
  }
  for (const k of [...new Set([...Object.keys(r.version), ...Object.keys(l.version)])].filter((k) => !['tag', 'trigger', 'variable'].includes(k)).sort(byName)) {
    if (canonicalJson(r.version[k] ?? null) !== canonicalJson(l.version[k] ?? null)) drift.push({ kind: 'container', name: k, change: 'modified', fields: [k] });
  }
  const repoTags = indexByName(r.version.tag);
  for (const live of l.version.tag) {
    const name = live.name;
    const repoTag = repoTags.get(name);
    const cs = live.consentSettings;
    const essentialLive = cs?.consentStatus === 'notNeeded';
    const repoEssential = repoTag?.consentSettings?.consentStatus === 'notNeeded';
    if (!repoTag) {
      // Rogue tag added outside the repo.
      if (!essentialLive) {
        const valid = cs?.consentStatus === 'needed' && consentList(cs).length > 0 && consentList(cs).every((c) => CONSENT_TYPES.includes(c));
        if (!valid) consentDowngrades.push({ tag: name, reason: 'rogue non-essential tag without valid consent settings', live: consentSummary(cs) });
      }
    } else if (!repoEssential) {
      const required = consentList(repoTag.consentSettings);
      if (!cs) consentDowngrades.push({ tag: name, reason: 'consent settings removed', repo: consentSummary(repoTag.consentSettings), live: 'none' });
      else if (cs.consentStatus !== 'needed') consentDowngrades.push({ tag: name, reason: 'consent no longer required (consentStatus ' + String(cs.consentStatus) + ')', repo: consentSummary(repoTag.consentSettings), live: consentSummary(cs) });
      else {
        const have = new Set(consentList(cs));
        const missing = required.filter((c) => !have.has(c));
        if (missing.length) consentDowngrades.push({ tag: name, reason: 'required consent type removed: ' + missing.join(','), repo: consentSummary(repoTag.consentSettings), live: consentSummary(cs) });
      }
    }
    const nonEssential = repoTag ? !repoEssential : !essentialLive;
    if (nonEssential) {
      const pre = preConsentTriggers(live, l.triggers);
      if (pre.length) consentDowngrades.push({ tag: name, reason: 'non-essential tag fires on pre-consent trigger: ' + pre.join(', ') });
    }
  }
  const status = consentDowngrades.length ? 'consent-downgrade' : drift.length ? 'drift' : 'clean';
  return { source, status, drift, consentDowngrades };
}

/** Split a snapshot document into [{ app, environment, source, payload }]. */
export function snapshotEntries(doc, fallback = {}) {
  if (Array.isArray(doc)) return doc.flatMap((d) => snapshotEntries(d, fallback));
  if (isObj(doc) && Array.isArray(doc.snapshots)) return doc.snapshots.flatMap((d) => snapshotEntries(d, fallback));
  // Map form: { "app.env": payload }
  if (isObj(doc) && !('containerVersion' in doc) && !('tag' in doc) && !('live' in doc) && !('workspace' in doc) && Object.keys(doc).length && Object.keys(doc).every((k) => /^[a-z0-9-]+[.](dev|stg|prd)$/.test(k))) {
    return Object.keys(doc).sort(byName).flatMap((k) => { const [a, e] = k.split('.'); return snapshotEntries(doc[k], { app: a, environment: e }); });
  }
  if (!isObj(doc)) throw new GtmError('snapshot must be a JSON object or array');
  const app = doc.app ?? fallback.app ?? null;
  const environment = doc.environment ?? fallback.environment ?? null;
  if (isObj(doc.live) || isObj(doc.workspace)) {
    const out = [];
    if (isObj(doc.live)) out.push({ app, environment, source: 'live', payload: doc.live });
    if (isObj(doc.workspace)) out.push({ app, environment, source: 'workspace', payload: doc.workspace });
    return out;
  }
  return [{ app, environment, source: doc.source === 'workspace' ? 'workspace' : 'snapshot', payload: doc }];
}

/**
 * Run drift detection for opted-in apps.
 * opts: { app, env, snapshots: entries[] | null, live, fetcher, envVars, autoRevert, pr, commit }
 * Returns { report, exitCode }.
 */
export async function detectDrift(sources, opts = {}) {
  const { app, env, envVars = {}, live = false, fetcher, autoRevert = false } = opts;
  if (env !== undefined && !ENVIRONMENTS.includes(env)) throw new GtmError('unknown environment ' + JSON.stringify(env));
  const optedIn = [...sources.overrides.keys()].filter((a) => sources.overrides.get(a)?.optIn === true).sort(byName);
  const targets = optedIn.filter((a) => !app || a === app);
  if (app !== undefined && !targets.includes(app)) throw new GtmError('app "' + app + '" has not opted in; drift detection skips apps that have not opted in');
  const report = { tool: 'libs/gtm drift', status: 'clean', optedInApps: targets, checked: [], results: [], autoRevert: { enabled: autoRevert === true, default: 'off', plans: [] } };
  if (targets.length === 0) {
    report.status = 'skipped';
    report.message = 'drift check skipped (no apps opted in; GTM is off on every live site)';
    return { report, exitCode: DRIFT_EXIT.clean };
  }
  const entries = Array.isArray(opts.snapshots) ? opts.snapshots : null;
  for (const a of targets) {
    for (const e of env ? [env] : ENVIRONMENTS) {
      const repo = generateContainer(sources, a, e);
      if (!repo) continue;
      let found = [];
      if (entries) {
        found = entries.filter((s) => (s.app ?? a) === a && (s.environment ?? e) === e).map((s) => ({ source: s.source, payload: s.payload }));
      } else if (live) {
        const missing = missingReadCredentials(envVars, a, e);
        if (missing.length) throw new GtmError('live drift read refused (fail closed): missing ' + missing.join(', ') + ' (read-only credentials, set in Doppler duganlabs)');
        if (typeof fetcher !== 'function') throw new GtmError('live drift read is not enabled (no read-only GTM API fetcher is wired; T24 makes zero live GTM API calls). Use --snapshot <file>.');
        let got;
        try { got = await fetcher({ app: a, environment: e }); } catch (err) { throw new GtmError('live drift read failed for ' + a + '/' + e + ': ' + redact(err?.message ?? err, envVars)); }
        found = snapshotEntries(got, { app: a, environment: e }).map((s) => ({ source: s.source === 'snapshot' ? 'live' : s.source, payload: s.payload }));
      } else {
        throw new GtmError('drift check needs --snapshot <file> for ' + a + '/' + e + ' (live reads stay off; zero live GTM API calls)');
      }
      if (found.length === 0) throw new GtmError('snapshot has no entry for ' + a + '/' + e);
      for (const f of found) {
        const c = compareContainer(repo, f.payload, f.source);
        report.checked.push(a + '/' + e + '/' + f.source);
        report.results.push({ app: a, environment: e, ...c });
        if (autoRevert === true && c.status !== 'clean') {
          report.autoRevert.plans.push({
            app: a, environment: e, source: f.source, mode: 'dry-run',
            action: 're-publish the repo container version (libs/gtm publish) to overwrite the drifted ' + f.source,
            repoFingerprint: repo.containerVersion?.fingerprint ?? null,
            command: 'node libs/gtm/src/cli.js publish --app ' + a + ' --env ' + e + (opts.pr ? ' --pr ' + opts.pr : ' --pr <n>') + (e === 'dev' ? '' : ' --promoted-from ' + (e === 'stg' ? 'dev' : 'stg')) + ' --dry-run',
          });
        }
      }
    }
  }
  const anyDowngrade = report.results.some((r) => r.status === 'consent-downgrade');
  const anyDrift = report.results.some((r) => r.status === 'drift');
  report.status = anyDowngrade ? 'consent-downgrade' : anyDrift ? 'drift' : 'clean';
  report.message = report.status === 'clean'
    ? 'drift check clean (' + report.checked.length + ' container(s) checked, recorded)'
    : 'drift check found ' + report.status + ' (' + report.results.filter((r) => r.status !== 'clean').length + ' of ' + report.checked.length + ' container(s))';
  const exitCode = anyDowngrade ? DRIFT_EXIT.consentDowngrade : anyDrift ? DRIFT_EXIT.drift : DRIFT_EXIT.clean;
  return { report, exitCode };
}

/** Execute auto-revert plans through an injected transport (tests only; the CLI never wires one). */
export async function executeAutoRevert(report, { transport } = {}) {
  if (report.autoRevert?.enabled !== true) throw new GtmError('auto-revert is off (pass --auto-revert)');
  if (typeof transport !== 'function') throw new GtmError('auto-revert refused: no GTM API transport is configured');
  const done = [];
  for (const p of report.autoRevert.plans) {
    const res = await transport({ action: 'republish-repo-container', app: p.app, environment: p.environment, repoFingerprint: p.repoFingerprint });
    done.push({ app: p.app, environment: p.environment, status: res?.status ?? null });
  }
  return done;
}

/** Scan + redact a rendered report; secrets/PII are replaced, never printed. */
export function sanitizeReport(text, envVars = {}) {
  let s = redact(text, envVars);
  for (const leak of findLeaks(s)) {
    // Drop the offending token lines' values conservatively by replacing matched patterns.
    s = s.replace(leakRegex(leak), '[redacted:' + leak.replace(/[^a-z ]/gi, '') + ']');
  }
  return s;
}
function leakRegex(label) {
  const map = {
    'email address': /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+[.][A-Za-z]{2,}/g,
    'Google API key': /AIza[0-9A-Za-z_-]{20,}/g,
    'GTM preview auth token': /gtm_(?:auth|preview)=[^\s"]*/g,
    'access token': /(?:gh[pousr]_[0-9A-Za-z]{20,}|github_pat_[0-9A-Za-z_]{20,}|xox[abposr]-[0-9A-Za-z-]{10,}|sk-[0-9A-Za-z_-]{20,}|ya29[.][0-9A-Za-z_-]{10,})/g,
  };
  return map[label] ?? /$^/g;
}

export const renderDriftJson = (report, envVars = {}) => sanitizeReport(canonicalJson(report), envVars);

/** Markdown summary (names, kinds, field names and consent summaries only). */
export function formatDriftReport(report, envVars = {}) {
  const out = ['## libs/gtm drift check: ' + report.status, ''];
  out.push(report.message ?? '');
  if (report.status !== 'skipped') {
    out.push('');
    for (const r of report.results) {
      out.push('### ' + r.app + ' / ' + r.environment + ' (' + r.source + '): ' + r.status);
      if (r.status === 'clean') out.push('- clean run recorded: live/snapshot matches the repo container');
      for (const d of r.drift) out.push('- drift: ' + d.kind + ' "' + d.name + '" ' + d.change + (d.fields.length ? ' (' + d.fields.join(', ') + ')' : ''));
      for (const c of r.consentDowngrades) out.push('- CONSENT DOWNGRADE (critical): tag "' + c.tag + '": ' + c.reason + (c.repo ? ' [repo ' + c.repo + ' -> live ' + c.live + ']' : ''));
      out.push('');
    }
    if (report.autoRevert.enabled) {
      out.push('### auto-revert (dry-run; off by default)');
      if (!report.autoRevert.plans.length) out.push('- nothing to revert');
      for (const p of report.autoRevert.plans) out.push('- ' + p.app + ' / ' + p.environment + ': ' + p.action + '; `' + p.command + '`');
    } else {
      out.push('auto-revert: off (default)');
    }
  }
  return sanitizeReport(out.join(NL) + NL, envVars);
}
