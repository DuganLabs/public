import test from 'node:test';
import assert from 'node:assert/strict';
import { serializeConsentCookie } from '@duganlabs/greenput/cmp';
import { fixture } from './_signup.mjs';
import { assign, authorize, bind, matrix } from './_signup-timeline.mjs';

const cell = { siteId: 't4bs', width: 390, height: 480, theme: 'light', variant: 'A' };
const batch = { version: 1, siteId: 't4bs', events: [[0, 0, 1], [1, 0, 1], [2, 0, 1], [4, 0, 1]] };
const grant = (analytics = true) => ({
  voluntary: true, mode: 'synthetic', purpose: 't4bs-signup-regression-v1', expiresAt: Date.now() + 120000,
  request: new Request('https://t4bs.com/', { headers: { cookie: serializeConsentCookie({ analytics }).split(';')[0] } }),
});
const visible = { foreground: true, settled: true, inside: true };
const frame = unit => ({
  assignment: unit.id, ref: unit.invalid, attached: true, margin: '24px',
  width: unit.width, height: unit.height, theme: unit.theme, field: visible, alert: visible,
});

test('both Worker pages render signup and provide 24 canonical + 8 short-height cases', async t => {
  const x = fixture(t);
  for (const site of ['basenative', 't4bs']) {
    const response = await x.request(site);
    assert.equal(response.status, 200);
    const html = await response.text();
    assert.match(html, /<form [^>]*id="lead"[^>]*>/);
    assert.match(html, /id="lead-default-email"/);
    assert.match(html, /action="\/api\/lead"/);
  }
  const units = matrix.map(entry => assign(x.store, entry));
  assert.equal(units.length, 32);
  assert.equal(units.filter(u => u.heightClass === 'regular').length, 24);
  assert.equal(units.filter(u => u.siteId === 't4bs').length, 20);
  assert.equal(new Set(units.flatMap(u => [u.empty, u.invalid])).size, 64);
  for (const key of ['manifest', 'renderer', 'styles']) assert.match(units[0].release[key], /^[a-f0-9]{64}$/);
  assert.throws(() => assign(x.store, { ...cell, siteId: 'basenative' }), /unregistered/);
  assert.equal(authorize(x.store, units[0], grant()), false);
});

test('no visit without distinct voluntary permission and CMP opt-in, both rechecked on binding', t => {
  const { store } = fixture(t);
  const unit = assign(store, cell);
  for (const denied of [grant(false), { ...grant(), voluntary: false }, { ...grant(), purpose: 'other' }])
    assert.equal(authorize(store, unit, denied), false);
  const read = () => bind(store, unit, batch, { invalid: frame(unit) }, 0);
  assert.throws(read, /no study permission/);
  const state = grant();
  assert.ok(authorize(store, unit, state));
  state.request = grant(false).request;
  assert.throws(read, /permission invalidated/);
});

test('assignment, attachment and settled foreground exposure are independent', t => {
  const { store } = fixture(t);
  const run = fn => {
    const unit = assign(store, cell);
    assert.ok(authorize(store, unit, grant()));
    return bind(store, unit, batch, fn(unit), 0);
  };
  assert.ok(run(() => ({})).every(row => !row.attached && row.ref === null && row.field === 'unknown'));
  const trace = run(u => ({
    empty: { ...frame(u), ref: u.empty },
    invalid: { ...frame(u), alert: { ...visible, inside: false } },
  }));
  assert.deepEqual(trace.map(row => row.state), ['empty', 'unknown', 'unknown', 'invalid']);
  assert.deepEqual(trace.map(row => row.field), ['visible', 'unknown', 'unknown', 'visible']);
  assert.equal(trace[3].alert, 'unseen');
  for (const change of [{ foreground: false }, { settled: false }, { inside: null }]) {
    const row = run(u => ({ invalid: { ...frame(u), field: { ...visible, ...change } } }))[3];
    assert.ok(row.attached);
    assert.equal(row.field, 'unknown');
  }
});

test('stale releases, wrong states, mismatched frames and foreign actions cannot bind', t => {
  const { store } = fixture(t);
  const unit = assign(store, cell);
  const other = assign(store, { ...cell, variant: 'B' });
  assert.ok(authorize(store, unit, grant()));
  const read = (change = {}, events = batch) => bind(store, unit, events,
    { invalid: { ...frame(unit), ...change } }, 0);
  assert.throws(() => bind(store, { ...unit }, batch, {}, 0), /unissued/);
  for (const patch of [{ assignment: other.id }, { ref: other.invalid }, { ref: unit.empty }, { width: 768 },
    { height: 568 }, { theme: 'dark' }, { margin: '40px' }, { attached: false }]) assert.throws(() => read(patch));
  assert.throws(() => read({}, { ...batch, siteId: 'basenative' }), /wrong semantic path/);
  const current = store.getActiveByHostname('t4bs.com').config;
  store.publishVersion(current.tenantId, current.manifest);
  assert.throws(() => read(), /stale release/);
  assert.notEqual(assign(store, cell).invalid, unit.invalid);
});
