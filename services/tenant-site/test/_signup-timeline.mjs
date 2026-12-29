// T940405. Reference only the synthetic Worker fixture. A render reference
// can identify a state, but a separate foreground observation proves exposure.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { signupTimeline, signupWindow } from '../../../libs/greenput/test/_signup-contract.mjs';
import { tenantExperience } from '../../../libs/greenput/src/experiences.js';

export const digest = value => createHash('sha256').update(value).digest('hex');
const hashFiles = (...paths) => digest(paths.map(path =>
  readFileSync(new URL(path, import.meta.url), 'utf8').replaceAll('\r\n', '\n')).join('\n'));
const bn = '../../../libs/basenative/src/';
export const matrix = [];
for (const siteId of ['basenative', 't4bs']) {
  const sizes = [[390, 844], [768, 900], [1440, 900]];
  if (siteId === 't4bs') sizes.push([390, 480], [390, 568]);
  for (const [width, height] of sizes) for (const theme of ['light', 'dark'])
    for (const variant of ['A', 'B']) matrix.push(Object.freeze({ siteId, width, height, theme, variant }));
}
Object.freeze(matrix);

function publication(store, siteId) {
  const { domain, comingSoon } = tenantExperience(siteId);
  const page = store.getActiveByHostname(domain);
  const release = page?.config;
  assert.ok(comingSoon && page?.role === 'public_apex' && page.hostname === domain &&
    page.canonicalOrigin === 'https://' + domain && page.tenantId === release?.tenantId &&
    release?.status === 'published' && release.slug === siteId && release.manifest.siteId === siteId &&
    release.manifest.pages.find(p => p.path === '/')?.sections.some(s =>
      s.type === 'lead-capture-form' && s.props.mode === 'email-signup'), 'missing signup publication');
  return {
    siteId, version: release.version, publishedAt: release.publishedAt, tenantId: release.tenantId, etag: release.etag,
    manifest: digest(JSON.stringify(release.manifest)),
    renderer: hashFiles('../src/index.js', bn + 'builder.js', bn + 'shell.js', bn + 'render.js', bn + 'components.js'),
    styles: hashFiles(bn + 'brand.js', bn + 'styles.js', bn + 'tokens.js', '../../../libs/basenative/test/_signup-spacing.mjs'),
  };
}

const issued = new WeakMap();
export function assign(store, cell) {
  const allowed = matrix.find(entry => Object.keys(entry).every(k => entry[k] === cell[k]));
  assert.ok(allowed, 'unregistered cell');
  const release = Object.freeze(publication(store, allowed.siteId));
  const heightClass = allowed.height < 540 ? 'short' : allowed.height < 600 ? 'compact' : 'regular';
  const id = digest(JSON.stringify([release, allowed, heightClass]));
  const unit = Object.freeze({ ...allowed, release, heightClass, id,
    empty: digest(id + ':empty'), invalid: digest(id + ':invalid') });
  issued.set(unit, store);
  return unit;
}

function visible(sample) {
  if (sample?.foreground !== true || sample.settled !== true) return 'unknown';
  return sample.inside === true ? 'visible' : sample.inside === false ? 'unseen' : 'unknown';
}

const visits = new WeakMap();
export function authorize(store, unit, grant) {
  if (!unit || issued.get(unit) !== store || unit.siteId !== 't4bs' || visits.has(unit)) return false;
  const study = signupWindow({
    enabled: true, sampleRate: 1, maxVisits: 1, random: () => 0,
    publication() {
      const { domain, comingSoon } = tenantExperience(unit.siteId);
      const page = store.getActiveByHostname(domain);
      // The fixture store has no coming_soon column.
      if (page?.config) page.config.comingSoon = comingSoon;
      return page;
    },
  });
  const token = study.open(grant);
  if (!token) return false;
  visits.set(unit, { study, token });
  return true;
}

export function bind(store, unit, batch, frames, elapsedSeconds) {
  assert.ok(issued.has(unit) && issued.get(unit) === store, 'unissued assignment');
  assert.deepEqual(publication(store, unit.siteId), unit.release, 'stale release');
  const visit = visits.get(unit);
  assert.ok(visit, 'no study permission');
  const timeline = signupTimeline(batch, elapsedSeconds);
  assert.deepEqual(timeline?.map(e => e.id), ['signup.view', 'signup.focus', 'signup.submit', 'email.invalid'],
    'wrong semantic path');
  assert.ok(timeline.every(e => e.repeats === 1), 'unexpected repetition');
  const trace = timeline.map(({ id: event, second }, index) => {
    const state = index === 0 ? 'empty' : index === 3 ? 'invalid' : null;
    const frame = state && frames[state];
    if (!frame) return { event, second, state: 'unknown', ref: null, attached: false, field: 'unknown', alert: 'unknown' };
    assert.equal(frame.assignment, unit.id, 'wrong assignment');
    assert.equal(frame.ref, unit[state], 'wrong render state');
    for (const key of ['width', 'height', 'theme']) assert.equal(frame[key], unit[key], 'changed ' + key);
    assert.equal(frame.margin, unit.variant === 'A' ? '24px' : '40px', 'wrong spacing');
    assert.equal(frame.attached, true, 'detached field');
    return { event, second, state, ref: frame.ref, attached: true, field: visible(frame.field),
      alert: state === 'invalid' ? visible(frame.alert) : 'unknown' };
  });
  visits.delete(unit);
  assert.ok(visit.study.seal(visit.token, 'full', batch) &&
    visit.study.receive(visit.token, batch) === 'accepted', 'study permission invalidated');
  return trace;
}
