import { accountCheck } from './platform-dsar.js';
import { readBoundedText } from './tenant-request.js';
import { readPlatformExport } from './account-export-map.js';
import { ACCOUNT_EXPORT_VERSION, LEADS_EXPORT_VERSION, leadsExportFields } from './account-export-contract.js';

const enc = new TextEncoder();
const maxBytes = 384 * 1024;
const lifetime = 10 * 60_000;
const ref = /^dsar_[0-9a-f]{16,64}$/;
const tokenPattern = /^gpx1\.([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})\.([a-zA-Z0-9_-]{43})$/;
const responseHeaders = { 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff' };
const fail = (status, code = 'export-unavailable') => Response.json({ error: code }, { status, headers: responseHeaders });

const current = `FROM consumer_data_requests r
  JOIN consumer_accounts a ON a.id=r.consumer_id AND a.email_verified_at=r.verified_at
  JOIN consumer_data_subject_links l
    ON l.consumer_id=r.consumer_id AND l.subject_id=r.subject_id AND l.verified_at=r.verified_at
  JOIN consumer_data_request_events v ON v.request_uid=r.request_uid AND v.action='release'
  WHERE r.request_uid=? AND r.consumer_id=? AND r.verified_at=? AND v.occurred_at<=? AND v.expires_at>?
    AND r.request_type IN ('access','export') AND NOT EXISTS (
      SELECT 1 FROM consumer_data_request_events d WHERE d.request_uid=r.request_uid AND d.action='download'
    ) AND NOT EXISTS (SELECT 1 FROM consumer_data_requests er JOIN consumer_data_request_events e ON e.request_uid=er.request_uid
      WHERE er.consumer_id=r.consumer_id AND e.action='erase' AND e.occurred_at>=v.occurred_at)`;
const same = `AND r.subject_id=? AND r.account_check=? AND r.received_at=? AND a.email=?
  AND r.request_type=? AND v.id=? AND v.review_id=? AND v.occurred_at=? AND v.expires_at>=?`;

async function hash(bytes) {
  const d = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(d), b => b.toString(16).padStart(2, '0')).join('');
}

function message(row) {
  return enc.encode(JSON.stringify(['greenput-account-export-v1', row.id, row.release_id, row.request_uid,
    row.consumer_id, row.subject_id, row.account_check, row.verified_at, row.received_at, row.request_type,
    row.review_id, row.approved_at, row.map_version, row.expires_at, row.digest]));
}

const base64url = bytes => btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');

function ready({ scope, signingKey, encryptionKey, principal, requestUid }) {
  return scope === 'isolated-synthetic' && signingKey?.extractable === false && signingKey.algorithm?.name === 'HMAC'
    && signingKey.algorithm.hash?.name === 'SHA-256' && signingKey.algorithm.length >= 256
    && encryptionKey?.extractable === false && encryptionKey.algorithm?.name === 'AES-GCM' && encryptionKey.algorithm.length === 256
    && typeof requestUid === 'string' && ref.test(requestUid) && typeof principal?.consumerId === 'string'
    && /^[a-zA-Z0-9_-]{1,128}$/.test(principal.consumerId) && Number.isFinite(Date.parse(principal.verifiedAt));
}

const scoped = ({ principal, requestUid }, at) => [requestUid, principal.consumerId, principal.verifiedAt, at, at];
const binds = (r, end) => [r.subject_id, r.account_check, r.received_at, r.email, r.request_type,
  r.release_id, r.review_id, r.approved_at, end];
const args = (db, sql, ...values) => db.prepare(sql).bind(...values);

async function readReview(input, at) {
  const row = await args(input.db, `SELECT r.*,a.email,v.id AS release_id,v.review_id,v.expires_at,v.occurred_at AS approved_at ${current}`,
    ...scoped(input, at)).first();
  if (!row || !/^synthetic\+[a-z0-9-]{1,64}@example\.com$/.test(row.email)
    || !/^review_[0-9a-f]{16,64}$/.test(row.review_id) || !Number.isSafeInteger(row.expires_at)
    || !Number.isSafeInteger(row.approved_at) || !(row.approved_at >= Date.parse(row.verified_at))
    || row.account_check !== await accountCheck(row.request_uid, row.subject_id, row.email)) return null;
  return row;
}

function matchesSnapshot(snapshot, row, at) {
  return snapshot?.map_version === ACCOUNT_EXPORT_VERSION && snapshot.request_uid === row.request_uid
    && snapshot.consumer_id === row.consumer_id && snapshot.subject_id === row.subject_id
    && snapshot.verified_at === row.verified_at && snapshot.account_check === row.account_check
    && snapshot.received_at === row.received_at && snapshot.request_type === row.request_type
    && snapshot.release_id === row.release_id && snapshot.review_id === row.review_id && snapshot.approved_at === row.approved_at
    && snapshot.expires_at > at && snapshot.expires_at <= row.expires_at && snapshot.ciphertext != null;
}

async function readLeads(leads, review, checkOnly) {
  const action = checkOnly ? 'export-snapshot-check' : 'export-snapshot';
  const response = await leads.fetch(new Request(`https://leads.internal/dsar/requests/${review.request_uid}/${action}`, {
    method: 'POST', redirect: 'error', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ subjectId: review.subject_id, receivedAt: review.received_at, accountCheck: review.account_check }),
  }));
  if (response.status === 409) return null;
  if (response.status !== 200) throw new Error('Leads export unavailable');
  const data = JSON.parse(await readBoundedText(response, maxBytes));
  if (data.version !== LEADS_EXPORT_VERSION || data.requestUid !== review.request_uid || data.subjectId !== review.subject_id
    || data.receivedAt !== review.received_at || data.requestType !== review.request_type) return null;
  if (checkOnly) return data;
  const entries = Object.entries(leadsExportFields);
  if (!data.stores || Object.keys(data.stores).length !== entries.length) return null;
  for (const [table, fields] of entries) {
    const names = fields.split(',');
    const rows = data.stores[table];
    if (!Array.isArray(rows) || rows.some(row => !row || Object.keys(row).length !== names.length
      || names.some(name => !Object.hasOwn(row, name)))) return null;
  }
  return data;
}

// This account service is unregistered. An isolated caller must supply the
// authenticated principal and distinct purpose-specific signing/encryption keys.
export async function prepareSignedAccountExport(input) {
  if (!ready(input)) return fail(404);
  const { db, leads, signingKey, encryptionKey, now = Date.now } = input;
  try {
    const review = await readReview(input, now());
    if (!review) return fail(409, 'review-required');
    const read = () => args(db, 'SELECT * FROM account_export_snapshots WHERE release_id=?', review.release_id).first();
    let snapshot = await read();
    if (snapshot) {
      if (!await readLeads(leads, review, true)) return fail(409, 'review-required');
    } else {
      const atRead = now();
      const exactReview = args(db, `SELECT 1 ${current} ${same}`, ...scoped(input, atRead), ...binds(review, atRead));
      const [platform, upstream] = await Promise.all([
        readPlatformExport(db, review.consumer_id, exactReview), readLeads(leads, review, false),
      ]);
      if (!platform || !upstream) return fail(409, 'coverage-review-required');
      const bytes = enc.encode(JSON.stringify({ version: ACCOUNT_EXPORT_VERSION, leadsVersion: LEADS_EXPORT_VERSION, requestType: review.request_type,
        stores: { platform, leads: upstream.stores } }));
      if (bytes.byteLength > maxBytes) return fail(409, 'export-size-review-required');
      const at = now();
      const row = { ...review, id: crypto.randomUUID(), map_version: ACCOUNT_EXPORT_VERSION,
        expires_at: Math.min(review.expires_at, at + lifetime), digest: await hash(bytes) };
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const ciphertext = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: message(row) }, encryptionKey, bytes));
      const writeAt = now();
      if (row.expires_at <= writeAt) return fail(409, 'review-required');
      await args(db, `INSERT INTO account_export_snapshots
        SELECT ?,v.id,r.request_uid,r.consumer_id,r.subject_id,r.account_check,r.verified_at,r.received_at,r.request_type,
          v.review_id,v.occurred_at,?,?,?,?,? ${current} ${same}
        ON CONFLICT(release_id) DO NOTHING`, row.id, row.map_version, row.expires_at, row.digest, iv, ciphertext,
      ...scoped(input, writeAt), ...binds(review, row.expires_at)).run();
      snapshot = await read();
    }
    const latest = await readReview(input, now());
    if (!latest || !matchesSnapshot(snapshot, latest, now())) return fail(409, 'review-required');
    const sig = new Uint8Array(await crypto.subtle.sign('HMAC', signingKey, message(snapshot)));
    return Response.json({ token: `gpx1.${snapshot.id}.${base64url(sig)}`, expiresAt: snapshot.expires_at },
      { status: 201, headers: responseHeaders });
  } catch {
    return fail(503);
  }
}

export async function downloadSignedAccountExport(input, token) {
  if (!ready(input)) return fail(404);
  const parsed = typeof token === 'string' && token.match(tokenPattern);
  if (!parsed) return fail(404);
  const [, snapshotId, encoded] = parsed;
  const { db, leads, signingKey, encryptionKey, now = Date.now } = input;
  try {
    const review = await readReview(input, now());
    if (!review) return fail(409, 'review-required');
    const snapshot = await args(db, 'SELECT * FROM account_export_snapshots WHERE id=? AND release_id=?', snapshotId, review.release_id).first();
    if (!matchesSnapshot(snapshot, review, now())) return fail(404);
    const decoded = atob(encoded.replaceAll('-', '+').replaceAll('_', '/') + '=');
    const signature = Uint8Array.from(decoded, c => c.charCodeAt(0));
    const context = message(snapshot);
    if (base64url(signature) !== encoded || !await crypto.subtle.verify('HMAC', signingKey, signature, context)) return fail(404);
    if (!await readLeads(leads, review, true)) return fail(409, 'review-required');
    const bytes = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: Uint8Array.from(snapshot.iv), additionalData: context },
      encryptionKey, Uint8Array.from(snapshot.ciphertext));
    if (await hash(bytes) !== snapshot.digest) return fail(404);
    const at = now();
    const id = crypto.randomUUID();
    const [claim] = await db.batch([
      args(db, `INSERT INTO consumer_data_request_events
        SELECT ?,r.request_uid,'download','self',NULL,?,NULL ${current} ${same}
        AND EXISTS (SELECT 1 FROM account_export_snapshots s WHERE s.id=? AND s.release_id=v.id
          AND s.review_id=v.review_id AND s.approved_at=v.occurred_at AND s.verified_at=r.verified_at AND s.account_check=r.account_check
          AND s.map_version=? AND s.digest=? AND s.expires_at=? AND s.expires_at>? AND s.ciphertext IS NOT NULL)`,
      id, at, ...scoped(input, at), ...binds(review, snapshot.expires_at),
      snapshot.id, snapshot.map_version, snapshot.digest, snapshot.expires_at, at),
      args(db, `UPDATE account_export_snapshots SET ciphertext=NULL,iv=NULL WHERE id=? AND EXISTS (
        SELECT 1 FROM consumer_data_request_events d WHERE d.id=? AND d.request_uid=account_export_snapshots.request_uid
          AND d.action='download')`, snapshot.id, id),
    ]);
    if (claim.meta.changes !== 1) return fail(409, 'review-required');
    return new Response(bytes, { headers: { ...responseHeaders, 'content-type': 'application/json; charset=utf-8',
      'content-disposition': 'attachment; filename="account-export.json"' } });
  } catch {
    return fail(503);
  }
}
