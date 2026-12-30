// Synthetic T4BS regression only. No browser hooks, collection endpoint, model,
// account linkage or outgoing transport. HiPower remains the commercial study.
import { createHash } from 'node:crypto';
import { CMP_COOKIE_NAME, parseConsentCookie } from '../src/cmp.js';
import { detectGpc } from '../src/consent-mode.js';
import { tenantExperience } from '../src/experiences.js';

export const dictionary = Object.freeze([
  'signup.view', 'signup.focus', 'signup.submit', 'signup.repeat',
  'email.invalid', 'consent.missing', 'signup.error', 'signup.code-step',
  'signup.abandon', 'privacy.navigate', 'signup.inert-click',
  'signup.slow-response', 'field.missing-label', 'feedback.helpful',
  'feedback.confusing', 'flow.advance', 'flow.back', 'client.error',
]);
const siteId = 't4bs';
const tenant = tenantExperience(siteId);
const origin = 'https://' + tenant.domain;
const bounded = (n, max) => Number.isSafeInteger(n) && n > 0 && n <= max;
const dense = rows => Array.isArray(rows) && Object.keys(rows).length === rows.length;

// The signup observer contract reserves the last five v1 codes for other scopes.
// A normalized timeline contains no submitted values or free-form attributes.
export function signupTimeline(batch, elapsedSeconds) {
  if (!batch || Object.getPrototypeOf(batch) !== Object.prototype ||
      Object.keys(batch).length !== 3 || !['version', 'siteId', 'events'].every(k => Object.hasOwn(batch, k)) ||
      batch.version !== 1 || batch.siteId !== siteId ||
      !Number.isInteger(elapsedSeconds) || elapsedSeconds < 0 || elapsedSeconds >= 120 ||
      !dense(batch.events) || !bounded(batch.events.length, 32)) return null;
  const timeline = [];
  let count = 0, submitted = false;
  for (const tuple of batch.events) {
    if (!dense(tuple) || tuple.length !== 3) return null;
    const [index, second, repeats] = tuple;
    const previous = timeline.at(-1);
    if (!Number.isInteger(index) || index < 0 || index > 12 ||
        !Number.isInteger(second) || second < (previous?.second ?? 0) || second > elapsedSeconds ||
        !bounded(repeats, 32) || (count += repeats) > 32) return null;
    const id = dictionary[index];
    if (!previous && (id !== 'signup.view' || second !== 0 || repeats !== 1)) return null;
    if (previous && (id === 'signup.view' || (previous.id === id && previous.second === second))) return null;
    if (id === 'signup.submit') submitted = true;
    if (!submitted && ['signup.repeat', 'signup.code-step', 'signup.slow-response'].includes(id)) return null;
    if (['signup.code-step', 'signup.abandon'].includes(id) &&
        (repeats !== 1 || timeline.length + 1 !== batch.events.length)) return null;
    timeline.push({ id, second, repeats });
  }
  return timeline;
}

export function validateBatch(batch, elapsedSeconds) {
  const timeline = signupTimeline(batch, elapsedSeconds);
  return timeline && createHash('sha256').update(JSON.stringify(timeline)).digest('hex');
}

function activeRelease(page) {
  const entry = page?.config;
  const root = entry?.manifest?.pages?.find(p => p.path === '/');
  if (!tenant.comingSoon || page?.hostname !== tenant.domain || page.role !== 'public_apex' ||
      page.canonicalOrigin !== origin || !bounded(page.tenantId, Number.MAX_SAFE_INTEGER) ||
      entry?.tenantId !== page.tenantId || entry.slug !== siteId || entry.manifest?.siteId !== siteId ||
      entry.status !== 'published' || entry.comingSoon !== true || !bounded(entry.version, Number.MAX_SAFE_INTEGER) ||
      typeof entry.etag !== 'string' || !entry.etag || !Number.isFinite(Date.parse(entry.publishedAt)) ||
      !root?.sections?.some(s => s.type === 'lead-capture-form' && s.props?.mode === 'email-signup')) return null;
  return JSON.stringify([entry.tenantId, entry.version, entry.etag, entry.publishedAt]);
}

function permitted(grant, now) {
  const request = grant?.request;
  const cookie = request?.headers?.get('cookie');
  const gpc = request?.headers?.get('sec-gpc');
  return grant?.purpose === 't4bs-signup-regression-v1' && grant.voluntary === true &&
    grant.mode === 'synthetic' && Number.isSafeInteger(grant.expiresAt) && now < grant.expiresAt &&
    request?.url === origin + '/' && typeof cookie === 'string' &&
    cookie.split(';').filter(p => p.split('=')[0].trim() === CMP_COOKIE_NAME).length === 1 &&
    parseConsentCookie(cookie)?.categories.analytics === true && (gpc === null || gpc === '0') &&
    !detectGpc({ headers: request.headers, navigator: grant.navigator });
}

// A fixture authority supplies the publication, changing consent and the
// original complete batch. Object identity is a local, single-use receipt.
// It cannot establish visitor identity or act as a network credential.
export function signupWindow({
  enabled = false, sampleRate = 0, maxVisits = 1000, retentionMs = 3600000, inferenceBudget = 0,
  publication, clock = Date.now, random = Math.random,
} = {}) {
  if (!bounded(maxVisits, 1000) || !bounded(retentionMs, 3600000) || inferenceBudget !== 0 ||
      !Number.isFinite(sampleRate) || sampleRate < 0 || sampleRate > 1) throw new RangeError('Invalid signup limits');
  const start = clock();
  const pinned = enabled === true && sampleRate > 0 ? activeRelease(publication?.()) : null;
  const spent = new WeakSet();
  const receipts = new Map();
  let previous = start, issued = 0, closed = !pinned;

  function active() {
    if (closed) return false;
    const now = clock();
    try {
      if (!Number.isSafeInteger(now) || !Number.isSafeInteger(previous) || now < previous ||
          now - start >= retentionMs || activeRelease(publication()) !== pinned) closed = true;
    } catch { closed = true; }
    if (closed) receipts.clear();
    previous = now;
    return !closed;
  }
  function resolve(token) {
    if (!active()) return null;
    const row = receipts.get(token);
    if (!row) return null;
    if (!permitted(row.grant, previous) || row.expiry !== row.grant.expiresAt ||
        (!row.accepted && previous - row.started >= 120000)) {
      receipts.delete(token);
      return null;
    }
    return row;
  }
  function open(grant) {
    if (!active() || issued >= maxVisits || !permitted(grant, previous) || spent.has(grant)) return null;
    spent.add(grant); // a sampling miss cannot be redrawn
    const draw = random();
    if (!Number.isFinite(draw) || draw < 0 || draw >= sampleRate) return null;
    const token = Object.freeze({});
    receipts.set(token, { grant, started: previous, expiry: grant.expiresAt });
    issued++;
    return token;
  }
  function seal(token, status, batch) {
    const row = resolve(token);
    if (!row || row.digest) return false;
    const delay = Math.floor((previous - row.started) / 1000);
    if (status === 'full') row.digest = validateBatch(batch, delay);
    if (!row.digest) receipts.delete(token);
    return !!row.digest;
  }
  function receive(token, batch) {
    const row = resolve(token);
    if (!row?.digest || row.digest !== validateBatch(batch, Math.floor((previous - row.started) / 1000))) return 'denied';
    if (row.accepted) return 'replay';
    row.accepted = true;
    row.outcome = dictionary[batch.events.at(-1)[0]];
    return 'accepted';
  }
  function totals() {
    if (!active()) return null;
    const result = { visits: 0, codeSteps: 0, abandoned: 0 };
    for (const token of receipts.keys()) {
      const row = resolve(token);
      if (!row?.accepted) continue;
      result.visits++;
      if (row.outcome === 'signup.code-step') result.codeSteps++;
      if (row.outcome === 'signup.abandon') result.abandoned++;
    }
    return closed ? null : result;
  }
  return Object.freeze({ open, seal, receive, totals, revoke: token => receipts.delete(token) });
}
