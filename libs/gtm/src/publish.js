// duganlabs T22 / brief F20: gated publish and rollback plans for GTM containers as code.
// Dry-run by default: it prints the exact, deterministic GTM API v2 call plan and the version notes
// (PR URL + commit) without any network call. A live run needs --live, credentials from the
// environment (Doppler project duganlabs) and an injected transport; it fails closed otherwise.
// Credential VALUES are never printed, logged or written; only their NAMES appear in output.
import { ENVIRONMENTS, GtmError, canonicalJson, findLeaks, generateContainer, validateContainerVersion } from './generate.js';

const NL = String.fromCharCode(10);
export const API_ROOT = 'https://tagmanager.googleapis.com/tagmanager/v2';
export const PR_BASE = 'https://github.com/DuganLabs/public/pull/';
/** Promotion order: dev is published on merge to main; stg and prd are promoted from the step before. */
export const PROMOTION = Object.freeze({ dev: null, stg: 'dev', prd: 'stg' });
/** Credential and target NAMES read from the environment (values live only in Doppler duganlabs). */
export const CREDENTIAL_ENV = Object.freeze(['GTM_SERVICE_ACCOUNT_JSON']);
export const targetEnvNames = (app, env) => [
  'GTM_ACCOUNT_ID_' + app.replace(/-/g, '_').toUpperCase(),
  'GTM_CONTAINER_ID_' + app.replace(/-/g, '_').toUpperCase() + '_' + env.toUpperCase(),
];

const isSet = (v) => typeof v === 'string' && v.trim().length > 0;

/** Names (never values) of required environment entries that are missing. */
export function missingCredentials(envVars, app, env, { credentials = true } = {}) {
  const names = [...(credentials ? CREDENTIAL_ENV : []), ...targetEnvNames(app, env)];
  return names.filter((n) => !isSet(envVars?.[n]));
}

/** Version notes attached to every published or rolled-back container version. */
export function versionNotes({ pr, commit, action, app, env, reason }) {
  if (pr === undefined || pr === null || pr === '') throw new GtmError('a PR number is required (--pr) so every version notes its PR');
  if (!/^[0-9]+$/.test(String(pr))) throw new GtmError('--pr must be a PR number');
  if (commit !== undefined && commit !== '' && !/^[0-9a-f]{7,40}$/.test(String(commit))) throw new GtmError('--commit must be a git SHA');
  const parts = ['libs/gtm ' + action + ' ' + app + '/' + env, 'PR ' + PR_BASE + pr];
  if (commit) parts.push('commit ' + commit);
  if (reason) parts.push('reason: ' + String(reason).replace(/\s+/g, ' ').trim());
  const notes = parts.join(' | ');
  const leaks = findLeaks(notes);
  if (leaks.length) throw new GtmError('version notes contain ' + leaks.join(', '));
  return notes;
}

function checkEnv(env) {
  if (!ENVIRONMENTS.includes(env)) throw new GtmError('unknown environment ' + JSON.stringify(env) + ' (dev | stg | prd)');
}

/** Re-run the full F19 validation (schema, Consent Mode v2, secret/PII) for one opted-in app + env. */
export function validatedPayload(sources, app, env) {
  checkEnv(env);
  const p = generateContainer(sources, app, env); // throws when not opted in or invalid
  if (!p) throw new GtmError('app "' + app + '" is not enabled for environment ' + env);
  const errs = validateContainerVersion(p);
  if (errs.length) throw new GtmError(errs);
  return p;
}

const containerPath = (app, env) => 'accounts/{' + targetEnvNames(app, env)[0] + '}/containers/{' + targetEnvNames(app, env)[1] + '}';

/**
 * Deterministic publish plan. Promotion gating: stg needs --promoted-from dev and prd needs
 * --promoted-from stg (the candidate must equal what the previous environment runs).
 */
export function planPublish(sources, { app, env, pr, commit, promotedFrom, live = false, envVars = {} }) {
  const payload = validatedPayload(sources, app, env);
  const prev = PROMOTION[env];
  if (prev === null) {
    if (promotedFrom !== undefined) throw new GtmError('dev is published on merge to main; --promoted-from does not apply');
  } else if (promotedFrom !== prev) {
    throw new GtmError(env + ' is published only by promotion from ' + prev + ' (--promoted-from ' + prev + ')');
  }
  const notes = versionNotes({ pr, commit, action: 'publish', app, env });
  const base = containerPath(app, env);
  const steps = [
    { step: 1, method: 'POST', path: base + '/workspaces', body: { name: 'libs-gtm ' + app + ' ' + env } },
    { step: 2, method: 'PUT', path: base + '/workspaces/{workspaceId}', body: { containerVersion: payload.containerVersion } },
    { step: 3, method: 'POST', path: base + '/workspaces/{workspaceId}:create_version', body: { name: 'dl ' + app + ' ' + env + ' PR #' + pr, notes } },
    { step: 4, method: 'POST', path: base + '/versions/{containerVersionId}:publish', body: null },
  ];
  const missing = missingCredentials(envVars, app, env);
  if (live && missing.length) throw new GtmError('live publish refused (fail closed): missing ' + missing.join(', ') + ' (set in Doppler duganlabs)');
  return { action: 'publish', app, environment: env, mode: live ? 'live' : 'dry-run', promotedFrom: prev, fingerprint: payload.containerVersion.fingerprint, notes, credentials: { required: [...CREDENTIAL_ENV, ...targetEnvNames(app, env)], present: missing.length === 0 }, steps };
}

/** Deterministic rollback plan: republish an earlier container version in one command. */
export function planRollback(sources, { app, env, to, pr, commit, reason, live = false, envVars = {} }) {
  validatedPayload(sources, app, env); // opted-in + still valid sources, fails closed otherwise
  if (to === undefined || !/^[0-9]+$/.test(String(to))) throw new GtmError('rollback needs --to <containerVersionId> (a number)');
  if (!isSet(reason)) throw new GtmError('rollback needs --reason <text>');
  const notes = versionNotes({ pr, commit, action: 'rollback to version ' + to, app, env, reason });
  const base = containerPath(app, env);
  const steps = [
    { step: 1, method: 'GET', path: base + '/versions/' + to, body: null },
    { step: 2, method: 'POST', path: base + '/versions/' + to + ':publish', body: null },
    { step: 3, method: 'PUT', path: base + '/versions/' + to, body: { notes } },
  ];
  const missing = missingCredentials(envVars, app, env);
  if (live && missing.length) throw new GtmError('live rollback refused (fail closed): missing ' + missing.join(', ') + ' (set in Doppler duganlabs)');
  return { action: 'rollback', app, environment: env, mode: live ? 'live' : 'dry-run', to: String(to), notes, credentials: { required: [...CREDENTIAL_ENV, ...targetEnvNames(app, env)], present: missing.length === 0 }, steps };
}

/** Strip anything that looks like a credential from text before it is printed. */
export function redact(text, envVars = {}) {
  let s = String(text);
  for (const n of [...CREDENTIAL_ENV, ...Object.keys(envVars ?? {}).filter((k) => /^GTM_/.test(k))]) {
    const v = envVars?.[n];
    if (isSet(v) && v.length >= 4) s = s.split(v).join('[redacted]');
  }
  return s.replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/g, 'Bearer [redacted]').replace(/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g, '[redacted]');
}

/**
 * Execute a live plan through an injected transport and token provider (tests pass mocks; the CLI
 * uses none by default, so no live call happens unless a caller wires a real transport).
 * transport(request) -> { status, body }; getAccessToken(serviceAccountJson) -> string.
 */
export async function executePlan(plan, { transport, getAccessToken, envVars = {} }) {
  if (plan.mode !== 'live') throw new GtmError('executePlan needs a live plan (--live)');
  if (typeof transport !== 'function' || typeof getAccessToken !== 'function') throw new GtmError('live ' + plan.action + ' refused: no GTM API transport is configured');
  const missing = missingCredentials(envVars, plan.app, plan.environment);
  if (missing.length) throw new GtmError('live ' + plan.action + ' refused (fail closed): missing ' + missing.join(', '));
  let token;
  try { token = await getAccessToken(envVars.GTM_SERVICE_ACCOUNT_JSON); } catch (e) { throw new GtmError('live ' + plan.action + ' failed: could not obtain an access token (' + redact(e?.message ?? e, envVars) + ')'); }
  const ids = { account: envVars[targetEnvNames(plan.app, plan.environment)[0]], container: envVars[targetEnvNames(plan.app, plan.environment)[1]] };
  const results = [];
  for (const s of plan.steps) {
    const path = s.path
      .replace('{' + targetEnvNames(plan.app, plan.environment)[0] + '}', encodeURIComponent(ids.account))
      .replace('{' + targetEnvNames(plan.app, plan.environment)[1] + '}', encodeURIComponent(ids.container))
      .replace('{workspaceId}', encodeURIComponent(ids.workspace ?? ''))
      .replace('{containerVersionId}', encodeURIComponent(ids.version ?? ''));
    let res;
    try { res = await transport({ method: s.method, url: API_ROOT + '/' + path, headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' }, body: s.body === null ? undefined : canonicalJson(s.body) }); }
    catch (e) { throw new GtmError('live ' + plan.action + ' failed at step ' + s.step + ': ' + redact(e?.message ?? e, { ...envVars, TOKEN: token })); }
    if (!res || res.status < 200 || res.status >= 300) throw new GtmError('live ' + plan.action + ' failed at step ' + s.step + ': HTTP ' + (res?.status ?? 'no response'));
    if (res.body?.workspaceId) ids.workspace = res.body.workspaceId;
    if (res.body?.containerVersion?.containerVersionId) ids.version = res.body.containerVersion.containerVersionId;
    results.push({ step: s.step, status: res.status });
  }
  return results;
}

export const renderPlan = (plan) => canonicalJson(plan);
