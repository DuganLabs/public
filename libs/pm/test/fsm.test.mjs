import { test } from 'node:test';
import assert from 'node:assert/strict';
import { STATES, TRANSITIONS, canTransition, refusal, transition } from '../src/fsm.js';

test('declares an explicit row for every state, and only known targets', () => {
  assert.deepEqual(Object.keys(TRANSITIONS).sort(), [...STATES].sort());
  for (const to of Object.values(TRANSITIONS).flat()) assert.ok(STATES.includes(to), to);
});

test('done is terminal; same-state is a no-op', () => {
  for (const s of STATES) {
    assert.equal(canTransition(s, s), true);
    if (s !== 'done') assert.equal(canTransition('done', s), false);
  }
  assert.equal(canTransition('idea', 'done'), false);
  assert.equal(canTransition('nope', 'idea'), false);
});

test('done needs a merged PR unless the owner closes it', () => {
  const t = { id: 'T1', kind: 'task', status: 'review', props: {} };
  assert.match(refusal(t, 'done', { role: 'project-manager' }), /merged PR/);
  assert.equal(refusal({ ...t, props: { pr: 'https://github.com/DuganLabs/public/pull/1' } }, 'done', { role: 'ci' }), null);
  assert.equal(refusal(t, 'done', { role: 'owner' }), null);
  assert.match(refusal(t, 'done', { role: 'worker' }), /may not move/);
});

test('spend: yes is accepted only by the owner', () => {
  const t = { id: 'T2', kind: 'task', status: 'proposed', props: { spend: 'yes' } };
  assert.match(refusal(t, 'accepted', { role: 'project-manager' }), /only the owner/);
  assert.equal(refusal(t, 'accepted', { role: 'owner' }), null);
  assert.equal(refusal({ ...t, props: {} }, 'accepted', { role: 'project-manager' }), null);
});

test('roles stay in their lane', () => {
  const r = { id: 'R1', kind: 'roadmap', status: 'proposed', props: {} };
  assert.match(refusal(r, 'accepted', { role: 'project-manager' }), /product-manager/);
  assert.equal(refusal(r, 'accepted', { role: 'product-manager' }), null);
  const t = { id: 'T1', kind: 'task', status: 'proposed', props: {} };
  assert.match(refusal(t, 'accepted', { role: 'product-manager' }), /only proposes/);
  assert.match(refusal(t, 'accepted', { role: 'robot' }), /unknown role/);
});

test('transition records history and throws with the refusal', () => {
  const t = { id: 'T1', kind: 'task', status: 'accepted', props: {} };
  const moved = transition(t, 'in_progress', { role: 'worker', at: '2026-12-05T00:00:00Z' });
  assert.equal(moved.status, 'in_progress');
  assert.deepEqual(moved.history, [{ from: 'accepted', to: 'in_progress', role: 'worker', at: '2026-12-05T00:00:00Z' }]);
  assert.equal(t.status, 'accepted');
  assert.throws(() => transition(t, 'done', { role: 'owner' }), /T1: accepted -> done/);
});
