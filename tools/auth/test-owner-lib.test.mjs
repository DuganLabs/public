import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ownerArea, planOrphanRemoval, deleteSql, b64ToB64url, b64urlToB64 } from './test-owner-lib.mjs';

test('hub-mounted hosts sign in at /owner/login?next=/owner and enroll at /owner/owner-setup', () => {
  const a = ownerArea('https://private.t4bs.com', '/owner');
  assert.equal(a.loginUrl, 'https://private.t4bs.com/owner/login?next=%2Fowner');
  assert.equal(a.setupUrl, 'https://private.t4bs.com/owner/owner-setup');
  assert.equal(a.pageUrl('/pm'), 'https://private.t4bs.com/owner/pm');
  const p = ownerArea('https://private.pendingbusiness.com/', '/owner/');
  assert.equal(p.loginUrl, 'https://private.pendingbusiness.com/owner/login?next=%2Fowner');
});

test('other hosts keep /login and /owner-setup', () => {
  const a = ownerArea('https://private.hipowerinc.com', '');
  assert.equal(a.loginUrl, 'https://private.hipowerinc.com/login');
  assert.equal(a.setupUrl, 'https://private.hipowerinc.com/owner-setup');
  assert.equal(a.pageUrl('pm'), 'https://private.hipowerinc.com/pm');
});

test('credential ids round-trip between base64 and base64url', () => {
  const id = 'ab+/cd==';
  assert.equal(b64ToB64url(id), 'ab-_cd');
  assert.equal(b64urlToB64('ab-_cd'), 'ab+/cd==');
});

const T = 'svc-test@example.com';
const K = 'KEEP' + 'k'.repeat(20);
const O1 = 'ORPH' + 'a'.repeat(20);
const O2 = 'ORPH' + 'b'.repeat(20);
const REAL = ['REAL' + 'x'.repeat(20), 'REAL' + 'y'.repeat(20), 'REAL' + 'z'.repeat(20)];
const rows = [
  { credential_id: K, email: T, rp_id: 'pendingbusiness.com' },
  { credential_id: O1, email: T, rp_id: 'pendingbusiness.com' },
  { credential_id: O2, email: 'SVC-TEST@example.com', rp_id: 'pendingbusiness.com' },
  ...REAL.map(id => ({ credential_id: id, email: 'owner@example.com', rp_id: 'pendingbusiness.com' })),
  { credential_id: 'T4BS' + 'q'.repeat(20), email: T, rp_id: 't4bs.com' },
];

test("orphan removal selects only the test owner's extra keys for that rpId, never the owner's", () => {
  const plan = planOrphanRemoval(rows, { testEmail: T, keepId: K, rpId: 'pendingbusiness.com', expect: 2 });
  assert.deepEqual(plan.orphans, [O1, O2]);
  for (const id of REAL) assert.ok(!plan.orphans.includes(id));
  const sql = deleteSql({ orphans: plan.orphans, testEmail: T, rpId: 'pendingbusiness.com' });
  assert.match(sql, /credential_id IN \('ORPHa+', 'ORPHb+'\) AND lower\(email\) = 'svc-test@example.com' AND rp_id = 'pendingbusiness.com';$/);
});

test('orphan removal refuses when unsafe', () => {
  assert.throws(() => planOrphanRemoval(rows, { testEmail: T, keepId: 'MISSING' + 'm'.repeat(20), rpId: 'pendingbusiness.com' }), /not in owner_passkeys/);
  assert.throws(() => planOrphanRemoval(rows, { testEmail: T, keepId: K, rpId: 'pendingbusiness.com', expect: 1 }), /expected 1/);
  assert.throws(() => planOrphanRemoval(rows, { testEmail: "x' OR 1=1 --@a.co", keepId: K, rpId: 'pendingbusiness.com' }), /plain address/);
  assert.throws(() => planOrphanRemoval(rows, { testEmail: T, keepId: '', rpId: 'pendingbusiness.com' }), /no usable id/);
  assert.equal(deleteSql({ orphans: [], testEmail: T, rpId: 'pendingbusiness.com' }), '');
});
