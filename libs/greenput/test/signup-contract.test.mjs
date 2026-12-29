// T940403. T4BS is a synthetic compatibility fixture, independent of the
// HiPower learning and settlement tests. No test submits a form or contacts a service.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { serializeConsentCookie } from '../src/cmp.js';
import { contentToSiteManifest, memoryTenantConfigStore } from '../src/tenant-config.js';
import { dictionary, signupTimeline, signupWindow, validateBatch } from './_signup-contract.mjs';

const source = JSON.parse(readFileSync(new URL('../../../services/tenant-site/tenants/t4bs/content.json', import.meta.url)));
const manifest = contentToSiteManifest(source, 't4bs');
const yes = serializeConsentCookie({ analytics: true }).split(';')[0];
const no = serializeConsentCookie({ analytics: false }).split(';')[0];
const request = (url = 'https://t4bs.com/', headers = {}) => new Request(url, { headers: { cookie: yes, ...headers } });
const grant = () => ({
  mode: 'synthetic', purpose: 't4bs-signup-regression-v1', request: request(),
  voluntary: true, expiresAt: 3600000,
});
const batch = (events = [[0, 0, 1], [1, 1, 1], [2, 2, 1], [4, 2, 1]]) =>
  ({ version: 1, siteId: 't4bs', events });
const complete = batch([[0, 0, 1], [2, 0, 1], [7, 0, 1]]);

function fixture(options) {
  const store = memoryTenantConfigStore([{ tenantId: 1, manifest,
    hostnames: [{ hostname: source.domain, role: 'public_apex' }] }]);
  const time = { now: 0 };
  const publication = () => {
    const page = store.getActiveByHostname(source.domain);
    // The in-memory store has no coming_soon column. Supply the decision
    // explicitly for this fixture, never infer anything about the live apex.
    page.config.comingSoon = true;
    return page;
  };
  const config = { publication, enabled: true, sampleRate: 1, clock: () => time.now, random: () => 0, ...options };
  return { study: signupWindow(config), time, publication, store, config };
}

test('v1 positions stay fixed and the four-event specimen maps to named semantic states', () => {
  assert.deepEqual(dictionary, [
    'signup.view', 'signup.focus', 'signup.submit', 'signup.repeat',
    'email.invalid', 'consent.missing', 'signup.error', 'signup.code-step',
    'signup.abandon', 'privacy.navigate', 'signup.inert-click',
    'signup.slow-response', 'field.missing-label', 'feedback.helpful',
    'feedback.confusing', 'flow.advance', 'flow.back', 'client.error',
  ]);
  assert.deepEqual(signupTimeline(batch(), 2), [
    { id: 'signup.view', second: 0, repeats: 1 },
    { id: 'signup.focus', second: 1, repeats: 1 },
    { id: 'signup.submit', second: 2, repeats: 1 },
    { id: 'email.invalid', second: 2, repeats: 1 },
  ]);
  assert.equal(validateBatch(batch(), 1), null);
  assert.ok(validateBatch(batch([[0, 0, 1], [10, 119, 31]]), 119));
});

test('unknown or extra fields, reserved codes, invalid order and expanded event overruns fail closed', () => {
  for (const change of [{ version: 2 }, { siteId: 'hipowerinc' }, { text: 'extra' }, { events: null }])
    assert.equal(validateBatch({ ...batch(), ...change }, 2), null);
  for (const events of [[], [[999, 0, 1]], [[0, 0, 1], [13, 0, 1]], [[0, 0, 1], [17, 0, 1]],
    [[0, 0, 1], [1, 0, 32]], [[0, 1, 1]], [[0, 0, 1], [1, 120, 1]],
    [[0, 0, 1], [1, 1, 1], [1, 1, 1]], [[0, 0, 1], [1, 3, 1], [2, 1, 1]],
    [[0, 0, 1], [7, 0, 1]], [[0, 0, 1], [3, 0, 1]], [[0, 0, 2]],
    [[0, 0, 1], [8, 1, 1], [2, 2, 1]], [[0, 0, 1], [1, 1, 1, 9]], [[0, 0, 1], [1, 1, 0]]])
    assert.equal(validateBatch(batch(events), 119), null);
});

test('sampling is off by default, single-draw and bounded, with zero inference budget', () => {
  assert.equal(signupWindow().open(grant()), null);
  assert.equal(fixture({ enabled: false }).study.open(grant()), null);
  assert.equal(fixture({ sampleRate: 0 }).study.open(grant()), null);
  const draws = [0.25, 0.24];
  const { study } = fixture({ sampleRate: 0.25, random: () => draws.shift() });
  const state = grant();
  assert.equal(study.open(state), null);
  assert.equal(study.open(state), null);
  assert.ok(study.open(grant()));
  for (const change of [{ sampleRate: 1.1 }, { maxVisits: 1001 }, { retentionMs: 3600001 }, { inferenceBudget: 1 }])
    assert.throws(() => signupWindow(change), RangeError);
});

test('a voluntary synthetic grant and unambiguous analytics permission are required on the exact public apex', () => {
  const { study } = fixture();
  for (const change of [
    { mode: 'live' }, { voluntary: false }, { purpose: 'other' }, { expiresAt: 0 },
    { navigator: { globalPrivacyControl: true } },
    ...['http://t4bs.com/', 'https://play.t4bs.com/', 'https://private.t4bs.com/', 'https://hipowerinc.com/',
      'https://t4bs.com/?q=1', 'https://t4bs.com/#anchor', 'https://t4bs.com/verify'].map(url => ({ request: request(url) })),
    ...[{ 'sec-gpc': '1' }, { 'sec-gpc': '0,1' }, { cookie: no }, { cookie: '' }, { cookie: yes + '; ' + no },
      { cookie: 'malformed' }].map(headers => ({ request: request(undefined, headers) })),
  ]) assert.equal(study.open({ ...grant(), ...change }), null);
});

test('pin the active email-signup publication and discard the window after replacement or rollback', () => {
  const { config, publication, study, store } = fixture();
  for (const change of [{ comingSoon: false }, { comingSoon: undefined }, { status: 'draft' }, { tenantId: 2 },
    { slug: 'other' }, { publishedAt: undefined }, { manifest: { siteId: 't4bs', pages: [] } }]) {
    const page = publication();
    Object.assign(page.config, change);
    assert.equal(signupWindow({ ...config, publication: () => page }).open(grant()), null);
  }
  const token = study.open(grant());
  assert.ok(study.seal(token, 'full', complete));
  store.publishVersion(1, manifest);
  assert.equal(study.receive(token, complete), 'denied');
  store.rollbackVersion(1, 1);
  assert.equal(study.totals(), null);
});

test('truncation and dropped telemetry cannot become abandonment or accept a replacement', () => {
  const { study } = fixture();
  for (const status of ['truncated', 'dropped', 'unknown', undefined]) {
    const token = study.open(grant());
    const events = batch([[0, 0, 1], [8, 0, 1]]);
    assert.equal(study.seal(token, status, events), false);
    assert.equal(study.seal(token, 'full', events), false);
    assert.equal(study.receive(token, events), 'denied');
  }
  assert.deepEqual(study.totals(), { visits: 0, codeSteps: 0, abandoned: 0 });
});

test('a single-use receipt binds the exact batch and an identical retry counts once', () => {
  const { study, time } = fixture();
  const token = study.open(grant());
  time.now = 2000;
  assert.ok(study.seal(token, 'full', batch()));
  assert.equal(study.receive({}, batch()), 'denied');
  assert.equal(fixture().study.receive(token, batch()), 'denied');
  assert.equal(study.receive(token, complete), 'denied');
  assert.equal(study.receive(token, batch()), 'accepted');
  assert.equal(study.receive(token, batch()), 'replay');
  assert.equal(study.receive(token, complete), 'denied');
  assert.deepEqual(study.totals(), { visits: 1, codeSteps: 0, abandoned: 0 });
});

test('recheck permission before recording, receiving and reviewing a mixed window', () => {
  const { study, time } = fixture();
  const a = grant(), b = grant(), c = grant(), d = grant();
  c.expiresAt = 2000;
  const [first, second, third, fourth] = [a, b, c, d].map(g => study.open(g));
  a.voluntary = false;
  assert.equal(study.seal(first, 'full', complete), false);
  for (const token of [second, third, fourth]) assert.ok(study.seal(token, 'full', complete));
  b.request = request(undefined, { 'sec-gpc': '1' });
  assert.equal(study.receive(second, complete), 'denied');
  for (const token of [third, fourth]) assert.equal(study.receive(token, complete), 'accepted');
  assert.equal(study.totals().visits, 2);
  time.now = 2000;
  assert.equal(study.totals().visits, 1);
  d.request = request(undefined, { cookie: no });
  assert.equal(study.totals().visits, 0);
  d.request = request();
  assert.equal(study.receive(fourth, complete), 'denied');
});

test('visit timeout, retention, monotonic clock and 1,000-visit limit cannot silently renew', () => {
  const late = fixture();
  const pending = late.study.open(grant());
  assert.ok(late.study.seal(pending, 'full', complete));
  late.time.now = 120000;
  assert.equal(late.study.receive(pending, complete), 'denied');
  late.time.now = 0;
  assert.equal(late.study.totals(), null);
  const { study, time } = fixture();
  let last;
  for (let i = 0; i < 1000; i++) {
    last = study.open(grant());
    assert.ok(study.seal(last, 'full', complete));
    assert.equal(study.receive(last, complete), 'accepted');
  }
  assert.equal(study.totals().visits, 1000);
  assert.ok(study.revoke(last));
  assert.equal(study.totals().visits, 999);
  assert.equal(study.open(grant()), null);
  time.now = 3600000;
  assert.equal(study.totals(), null);
});
