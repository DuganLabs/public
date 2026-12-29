// Synthetic signup regression only. No browser, transport, model or study activation.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { serializeConsentCookie } from '../src/cmp.js';
import { contentToSiteManifest, memoryTenantConfigStore } from '../src/tenant-config.js';
import { withdrawalRehearsal } from './_signup-withdrawal.mjs';

const source = JSON.parse(readFileSync(new URL('../../../services/tenant-site/tenants/t4bs/content.json', import.meta.url)));
const manifest = contentToSiteManifest(source, 't4bs');
const cookie = analytics => serializeConsentCookie({ analytics }).split(';')[0];
const request = (headers = {}) => new Request('https://t4bs.com/', { headers: { cookie: cookie(true), ...headers } });
const grant = () => ({
  mode: 'synthetic', purpose: 't4bs-signup-regression-v1', voluntary: true,
  expiresAt: 7200000, request: request(),
});
const batch = outcome => ({ version: 1, siteId: 't4bs', events: [[0, 0, 1], [2, 0, 1], [outcome, 0, 1]] });
const codeStep = batch(7), abandoned = batch(8);

function fixture() {
  const store = memoryTenantConfigStore([{ tenantId: 1, manifest,
    hostnames: [{ hostname: source.domain, role: 'public_apex' }] }]);
  const time = { now: 0 };
  const study = withdrawalRehearsal({
    enabled: true, sampleRate: 1, random: () => 0, clock: () => time.now,
    publication() {
      const page = store.getActiveByHostname(source.domain);
      page.config.comingSoon = true; // synthetic publication only
      return page;
    },
  });
  return { study, time, store };
}

function add(study, events, state = grant()) {
  const token = study.open(state);
  assert.ok(token);
  assert.ok(study.seal(token, 'full', events));
  assert.equal(study.receive(token, events), 'accepted');
  return { token, state };
}

function seed(study, yes = 10, no = 10) {
  return Array.from({ length: yes + no }, (_, i) => add(study, i < yes ? codeStep : abandoned));
}

function assertRetired(study, handles) {
  assert.equal(study.resolve(handles.summary), null);
  assert.equal(study.resolve(handles.draft), null);
  assert.deepEqual(study.search(), []);
  assert.equal(study.links(), null);
}

const losses = {
  withdrawal: ({ study, token }) => assert.ok(study.withdraw(token)),
  deletion: ({ study, token }) => assert.ok(study.erase(token)),
  'GPC header': ({ state }) => { state.request = request({ 'sec-gpc': '1' }); },
  'GPC navigator': ({ state }) => { state.navigator = { globalPrivacyControl: true }; },
  expiry: ({ time, state }) => { time.now = state.expiresAt; },
  'purpose change': ({ state }) => { state.purpose = 'newsletter'; },
  'voluntary opt-out': ({ state }) => { state.voluntary = false; },
  'analytics opt-out': ({ state }) => { state.request = request({ cookie: cookie(false) }); },
};

for (const [reason, remove] of Object.entries(losses)) {
  test(reason + ' blocks recording, delivery and receipt replay independently', () => {
    for (const boundary of ['recording', 'delivery', 'replay']) {
      const { study, time } = fixture();
      const state = { ...grant(), expiresAt: 2000 };
      const token = study.open(state);
      assert.ok(token);
      if (boundary !== 'recording') assert.ok(study.seal(token, 'full', codeStep));
      if (boundary === 'replay') assert.equal(study.receive(token, codeStep), 'accepted');
      remove({ study, time, state, token });
      if (boundary === 'recording') assert.equal(study.seal(token, 'full', codeStep), false);
      assert.equal(study.receive(token, codeStep), 'denied');
      assert.deepEqual(study.syntheticCounts(), { visits: 0, codeSteps: 0, abandoned: 0 });
    }
  });

  test(reason + ' removes only the affected receipt and retires its entire evidence chain', () => {
    const { study, time } = fixture();
    const [peer] = seed(study);
    const { token, state } = add(study, codeStep, { ...grant(), expiresAt: 2000 });
    const handles = study.links();
    assert.deepEqual(study.resolve(handles.summary), { visits: 21, codeSteps: 11, withoutCodeStep: 10 });
    const draft = study.resolve(handles.draft);
    assert.equal(draft.evidence, handles.summary);
    assert.equal(study.search()[0], handles.draft);
    assert.equal(study.receive(token, codeStep), 'replay');
    assert.equal(study.links(), handles);

    remove({ study, time, state, token });

    // A saved deep link is the first read. No caller-driven refresh.
    assert.equal(study.resolve(draft.evidence), null);
    assertRetired(study, handles);
    assert.deepEqual(study.syntheticCounts(), { visits: 20, codeSteps: 10, abandoned: 10 });
    assert.equal(study.receive(peer.token, codeStep), 'replay');
    assert.equal(study.erase(token), false);
    Object.assign(state, grant(), { navigator: undefined, expiresAt: 2000 });
    assert.equal(study.open(state), null);
    assert.equal(study.receive(token, codeStep), 'denied');
    add(study, codeStep);
    assert.equal(study.syntheticCounts().visits, 21);
    assertRetired(study, handles);
  });
}

test('deny both small cells, their complements, totals and arbitrary overlapping queries', () => {
  for (const [yes, no] of [[0, 0], [0, 20], [9, 10], [10, 9], [21, 1]]) {
    const { study } = fixture();
    seed(study, yes, no);
    assert.equal(study.links(), null);
    assert.deepEqual(study.search(), []);
  }
  const { study } = fixture();
  seed(study);
  assert.equal(study.links({ codeSteps: true }), null);
  const handles = study.links();
  assert.ok(handles);
  assert.equal(study.links({ codeSteps: false }), null);
  assert.equal(study.resolve(structuredClone(handles.draft)), null);
  assert.equal(fixture().study.resolve(handles.summary), null);
});

test('denied grants and erased pending batches cannot contribute or retire unrelated published evidence', () => {
  const { study } = fixture();
  seed(study);
  const handles = study.links();
  assert.equal(study.open({ ...grant(), purpose: 'newsletter' }), null);
  const token = study.open(grant());
  assert.ok(study.seal(token, 'full', abandoned));
  assert.equal(study.erase(structuredClone(token)), false);
  assert.equal(study.withdraw(token), true);
  assert.equal(study.receive(token, abandoned), 'denied');
  assert.deepEqual(study.syntheticCounts(), { visits: 20, codeSteps: 10, abandoned: 10 });
  assert.equal(study.links(), handles);
});

test('a new contribution cannot mask the simultaneous loss of an identical outcome', () => {
  const { study } = fixture();
  const [target] = seed(study);
  const handles = study.links();
  target.state.voluntary = false;
  add(study, codeStep);
  assert.deepEqual(study.syntheticCounts(), { visits: 20, codeSteps: 10, abandoned: 10 });
  assertRetired(study, handles);
});

test('search, draft and release lookups independently enforce retention, consent and publication changes', () => {
  for (const firstRead of ['search', 'draft', 'release']) {
    const { study, time, store } = fixture();
    const rows = seed(study);
    const handles = study.links();
    if (firstRead === 'search') {
      time.now = 3600000; // grants still valid, window expired
      assert.deepEqual(study.search(), []);
      assert.equal(study.syntheticCounts(), null);
    } else if (firstRead === 'draft') {
      rows.at(-1).state.voluntary = false;
      assert.equal(study.resolve(handles.draft), null);
      assert.deepEqual(study.syntheticCounts(), { visits: 19, codeSteps: 10, abandoned: 9 });
    } else {
      store.publishVersion(1, manifest);
      assert.equal(study.links(), null);
      store.rollbackVersion(1, 1);
      assert.equal(study.syntheticCounts(), null);
    }
    assertRetired(study, handles);
  }
});
