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
  assert.match(refusal(t, 'done', { role: 'sem' }), /merged PR/);
  assert.equal(refusal({ ...t, props: { pr: 'https://github.com/DuganLabs/public/pull/1' } }, 'done', { role: 'ci' }), null);
  assert.equal(refusal(t, 'done', { role: 'owner' }), null);
  assert.match(refusal(t, 'done', { role: 'worker' }), /may not move/);
});

test('spend: yes is accepted only by the owner', () => {
  const t = { id: 'T2', kind: 'task', status: 'proposed', props: { spend: 'yes' } };
  assert.match(refusal(t, 'accepted', { role: 'tpm' }), /only the owner/);
  assert.equal(refusal(t, 'accepted', { role: 'owner' }), null);
  assert.equal(refusal({ ...t, props: {} }, 'accepted', { role: 'tpm' }), null);
});

test('TPM owns Backlog + Ready, SEM owns In Progress, Review and Done', () => {
  const r = { id: 'R1', kind: 'roadmap', status: 'proposed', props: {} };
  assert.match(refusal(r, 'accepted', { role: 'sem' }), /belong to the TPM/);
  assert.equal(refusal(r, 'accepted', { role: 'tpm' }), null);
  const t = { id: 'T1', kind: 'task', status: 'proposed', props: {} };
  assert.equal(refusal(t, 'accepted', { role: 'tpm' }), null);
  assert.match(refusal(t, 'accepted', { role: 'sem' }), /sem may not move an item to accepted \(Backlog and Ready belong to the TPM\)/);
  const ready = { ...t, status: 'accepted' };
  assert.equal(refusal(ready, 'in_progress', { role: 'sem' }), null);
  assert.match(refusal(ready, 'in_progress', { role: 'tpm' }), /belong to the SEM/);
  assert.match(refusal(ready, 'dropped', { role: 'sem' }), /belong to the TPM/);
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
