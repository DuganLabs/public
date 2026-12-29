// Synthetic signup regression only. No browser, transport, model or study activation.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdtempDisposableSync, readFileSync, renameSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { serializeConsentCookie } from '../src/cmp.js';
import { contentToSiteManifest, memoryTenantConfigStore } from '../src/tenant-config.js';
import { withdrawalRehearsal } from './_signup-withdrawal.mjs';
import { readWindow, revokeSlot, sealWindow } from './_signup-recovery.mjs';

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

// The snapshot is built only from successful admissions above. Slot numbers
// name generated fixture positions, never participants or browser identifiers.
function persist(root, { yes = 11, no = 10, firstExpiry = 7200000 } = {}) {
  const { study } = fixture();
  const slots = [];
  const tokens = [];
  for (let index = 0; index < yes + no; index++) {
    const complete = index < yes;
    const state = index === 0 ? { ...grant(), expiresAt: firstExpiry } : grant();
    tokens.push(add(study, complete ? codeStep : abandoned, state).token);
    slots.push({ codeStep: Number(complete), expiresAt: state.expiresAt });
  }
  const { id, links } = sealWindow(root, study, slots);
  const file = join(root, 'evidence.sqlite');
  const backup = join(root, 'stale.sqlite');
  // Closed SQLite files. Only this disposable working snapshot is restored.
  copyFileSync(file, backup);
  return { id, links, file, study, tokens, restore: () => copyFileSync(backup, file) };
}

function restart(root, id, key) {
  // A new process cannot rely on the rehearsal's object identities or cache.
  const module = new URL('./_signup-recovery.mjs', import.meta.url);
  const script = `import { readWindow } from ${JSON.stringify(module.href)};
    console.log(JSON.stringify(readWindow(...process.argv.slice(1))));`;
  return JSON.parse(execFileSync(process.execPath, ['--input-type=module', '-e', script, root, id, key],
    { encoding: 'utf8', timeout: 10000, env: {} }));
}

test('a restart and repeated stale restores reconcile a withdrawal before serving any old link', () => {
  using temp = mkdtempDisposableSync(join(tmpdir(), 'signup-recovery-'));
  const root = temp.path;
  const { id, links, file, restore, study, tokens } = persist(root);
  const summary = { visits: 21, codeSteps: 11, withoutCodeStep: 10 };
  assert.deepEqual(restart(root, id, links.summary), summary);
  assert.deepEqual(readWindow(root, id, links.cache), summary);
  assert.deepEqual(readWindow(root, id, links.export), summary);
  assert.deepEqual(readWindow(root, id, links.draft), { evidence: links.summary });
  assert.deepEqual(readWindow(root, id, 'search'), [links.draft]);
  assert.deepEqual(readWindow(root, id, links.recommendation), { draft: links.draft });
  assert.equal(revokeSlot(root, 'different-window', 1), false);
  assert.ok(study.withdraw(tokens[0]));
  assert.equal(revokeSlot(root, id, 1), true);
  // Stop after committing withdrawal but before any cleanup or acknowledgement.
  assert.equal(restart(root, id, links.draft), null);
  assert.deepEqual(readWindow(root, id, 'fixture-counts'), study.syntheticCounts());
  assert.equal(revokeSlot(root, id, 1), false);
  for (const key of [...Object.values(links), 'search']) {
    restore();
    assert.deepEqual(readWindow(root, id, key), key === 'search' ? [] : null);
    assert.deepEqual(readWindow(root, id, 'fixture-counts'), { visits: 20, codeSteps: 10, abandoned: 10 });
    using db = new DatabaseSync(file, { readOnly: true });
    assert.equal(db.prepare('SELECT count(*) AS n FROM derived').get().n, 0);
    assert.deepEqual(db.prepare('SELECT slot FROM contributions ORDER BY slot').all().map(row => row.slot),
      Array.from({ length: 20 }, (_, i) => i + 2));
  }
});

test('a failed purge releases nothing and the committed deletion survives recovery and retry', () => {
  using temp = mkdtempDisposableSync(join(tmpdir(), 'signup-recovery-'));
  const root = temp.path;
  const { id, links, file, restore, study, tokens } = persist(root, { yes: 10 });
  {
    using db = new DatabaseSync(file);
    db.exec("CREATE TRIGGER stop BEFORE DELETE ON derived BEGIN SELECT RAISE(ABORT,'fixture'); END");
  }
  assert.ok(study.erase(tokens[19]));
  assert.equal(revokeSlot(root, id, 20), true);
  assert.throws(() => readWindow(root, id, links.summary), /unavailable/);
  assert.throws(() => readWindow(root, id, 'search'), /unavailable/);
  {
    using db = new DatabaseSync(file, { readOnly: true });
    assert.equal(db.prepare('SELECT count(*) AS n FROM contributions').get().n, 20);
  }
  restore();
  assert.deepEqual(restart(root, id, 'search'), []);
  assert.equal(readWindow(root, id, links.summary), null);
  assert.deepEqual(readWindow(root, id, 'fixture-counts'), study.syntheticCounts());
  assert.deepEqual(readWindow(root, id, 'fixture-counts'), { visits: 19, codeSteps: 10, abandoned: 9 });
});

test('missing, foreign and regressed permissions cannot authorize a previously reconciled snapshot', () => {
  using temp = mkdtempDisposableSync(join(tmpdir(), 'signup-recovery-'));
  using other = mkdtempDisposableSync(join(tmpdir(), 'signup-independent-'));
  const root = temp.path;
  const { id, links } = persist(root);
  persist(other.path);
  const authority = join(root, 'permission.sqlite');
  const earlier = join(root, 'earlier.sqlite');
  copyFileSync(authority, earlier);
  assert.equal(revokeSlot(root, id, 1), true);
  assert.equal(readWindow(root, id, links.summary), null);
  copyFileSync(earlier, authority);
  assert.throws(() => readWindow(root, id, links.summary), /unavailable/);
  renameSync(authority, join(root, 'offline.sqlite'));
  assert.throws(() => readWindow(root, id, 'search'), /unavailable/);
  copyFileSync(join(other.path, 'permission.sqlite'), authority);
  assert.throws(() => readWindow(root, id, links.draft), /unavailable/);
});

test('an expiry survives a failed purge, clock reversal and stale restore', () => {
  using temp = mkdtempDisposableSync(join(tmpdir(), 'signup-recovery-'));
  const root = temp.path;
  const { id, links, file, restore } = persist(root, { firstExpiry: 2000 });
  {
    using db = new DatabaseSync(file);
    db.exec("CREATE TRIGGER stop BEFORE DELETE ON derived BEGIN SELECT RAISE(ABORT,'fixture'); END");
  }
  assert.throws(() => readWindow(root, id, links.cache, 2000), /unavailable/);
  restore();
  assert.equal(readWindow(root, id, links.cache, 1999), null);
  restore();
  assert.equal(readWindow(root, id, 'fixture-counts', 2001), null);
});

test('a restored snapshot cannot restart a grant, retention clock or suppressed comparison', () => {
  using temp = mkdtempDisposableSync(join(tmpdir(), 'signup-recovery-'));
  const root = temp.path;
  const { id, links, restore } = persist(root, { firstExpiry: 2000 });
  assert.equal(readWindow(root, id, links.summary, 1999).visits, 21);
  assert.equal(readWindow(root, id, links.summary, 2000), null);
  restore();
  assert.deepEqual(readWindow(root, id, 'fixture-counts', 2000), { visits: 20, codeSteps: 10, abandoned: 10 });
  assert.equal(readWindow(root, id, 'fixture-counts', 3600000), null);
  restore();
  assert.equal(restart(root, id, links.summary), null);
  assert.equal(readWindow(root, id, 'fixture-counts'), null);
  using small = mkdtempDisposableSync(join(tmpdir(), 'signup-suppressed-'));
  const suppressed = persist(small.path, { yes: 9 });
  assert.deepEqual(suppressed.links, {});
  suppressed.restore();
  assert.deepEqual(readWindow(small.path, suppressed.id, 'search'), []);
});
