// Pure helpers for tools/auth (tested by test-owner-lib.test.mjs). No secrets, no I/O.

/** Where the owner area's login, setup and pages are. mount is '/owner' on hub-mounted hosts, '' elsewhere. */
export function ownerArea(base, mount = '') {
  const origin = new URL(base).origin;
  const m = String(mount || '').replace(/\/+$/, '');
  const landing = m || '/';
  return {
    mount: m,
    loginUrl: m ? `${origin}${m}/login?next=${encodeURIComponent(landing)}` : `${origin}/login`,
    setupUrl: `${origin}${m}/owner-setup`,
    pageUrl: (p) => `${origin}${m}${p.startsWith('/') ? p : '/' + p}`,
  };
}

export const b64urlToB64 = (s) => s.replace(/-/g, '+').replace(/_/g, '/').padEnd(s.length + (4 - s.length % 4) % 4, '=');
export const b64ToB64url = (s) => s.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

const ID = /^[A-Za-z0-9_-]{16,512}$/;
const EMAIL = /^[^\s'"\\;]+@[^\s'"\\;]+\.[A-Za-z]{2,}$/;

/**
 * Which dl-leads owner_passkeys rows are orphaned test-owner passkeys for one rpId: rows whose email IS the test
 * owner's and whose rp_id is that rpId, minus the one credential TEST_OWNER_CREDENTIALS keeps. Nothing else can be
 * selected: a row with any other email (the owner's real keys) never matches. Throws when it is unsafe to go on.
 */
export function planOrphanRemoval(rows, { testEmail, keepId, rpId, expect }) {
  const email = String(testEmail || '').trim().toLowerCase();
  if (!EMAIL.test(email)) throw new Error('TEST_OWNER_EMAILS is not a single plain address');
  if (!ID.test(String(keepId || ''))) throw new Error(`TEST_OWNER_CREDENTIALS has no usable id for ${rpId}`);
  const mine = rows.filter(r => String(r.email || '').trim().toLowerCase() === email && String(r.rp_id || '').trim().toLowerCase() === rpId);
  if (!mine.some(r => r.credential_id === keepId)) throw new Error('the kept test-owner credential is not in owner_passkeys; refusing (it would leave no working key)');
  const orphans = mine.filter(r => r.credential_id !== keepId).map(r => r.credential_id);
  for (const id of orphans) if (!ID.test(id)) throw new Error('unexpected credential id shape; refusing');
  if (expect !== undefined && orphans.length !== expect) throw new Error(`expected ${expect} orphan(s), found ${orphans.length}; refusing`);
  return { orphans, kept: keepId };
}

/** The one DELETE: exact ids AND the test owner's email AND the rpId, so it can only ever remove those rows. */
export function deleteSql({ orphans, testEmail, rpId }) {
  if (!orphans.length) return '';
  const email = String(testEmail).trim().toLowerCase();
  if (!EMAIL.test(email) || !/^[a-z0-9.-]+$/.test(rpId) || orphans.some(id => !ID.test(id))) throw new Error('unsafe value; refusing');
  return `DELETE FROM owner_passkeys WHERE credential_id IN (${orphans.map(id => `'${id}'`).join(', ')}) AND lower(email) = '${email}' AND rp_id = '${rpId}';`;
}
