import type { Env } from '../env';
import type { SessionRequest } from '../middleware/auth';
import { sha256Hex } from '../lib/email-validation';
import { error, forbidden, json } from '../lib/response';

const lifetime = 15 * 60_000;
const eligible = `id=? AND workspace_id=? AND email=? COLLATE BINARY
  AND role='owner' AND email_verified_at IS NULL`;
const audit = `INSERT INTO activity_log
  (id,workspace_id,user_id,entity_type,entity_id,action)`;

function approval(value: string) {
  try {
    const a = JSON.parse(value);
    if (
      typeof a.approvalId === 'string' &&
      /^[a-zA-Z0-9_-]{8,64}$/.test(a.approvalId) &&
      Number.isSafeInteger(a.expiresAt) &&
      a.expiresAt > Date.now()
    )
      return a;
  } catch {
    /* Unconfigured */
  }
  return null;
}

// The session selects the subject. The approval only narrows that choice.
// Never accept a recipient, sending identity, message body or redirect.
export async function ownerVerification(req: SessionRequest, env: Env) {
  const u = req.user;
  const pilot = approval(env.OWNER_EMAIL_PILOT ?? '');
  const body = await req.json<Record<string, unknown>>().catch(() => null);
  const hidden = () => json({ data: { state: 'unavailable' } });
  if (
    !body ||
    new URL(req.url).origin !== 'https://api.greenput.com' ||
    !u ||
    u.role !== 'owner' ||
    req.workspaceId !== u.workspaceId ||
    req.headers.has('authorization') ||
    req.headers.get('origin') !== 'https://app.greenput.com' ||
    req.headers.get('content-type')?.split(';')[0] !== 'application/json'
  )
    return forbidden();
  const checking = body.action === 'status' && Object.keys(body).length === 1;
  if (
    !env.OWNER_VERIFICATION ||
    env.ENVIRONMENT !== 'production' ||
    !pilot ||
    pilot.workspaceId !== u.workspaceId ||
    pilot.userId !== u.id ||
    pilot.emailSha256 !== (await sha256Hex(u.email))
  )
    return checking ? hidden() : forbidden();

  const db = env.DB;
  const subject = [u.id, u.workspaceId, u.email];
  const receipt = 'owner-email:' + pilot.approvalId;
  const scope = [u.workspaceId, u.id, u.id];
  const key = [receipt, u.id, u.email];
  if (
    !(await db
      .prepare('SELECT 1 FROM users WHERE ' + eligible)
      .bind(...subject)
      .first())
  )
    return checking ? hidden() : forbidden();
  const valid = `id=? AND subject_type='user' AND subject_id=? AND email=? COLLATE BINARY
      AND used_at IS NULL AND julianday(expires_at)>julianday('now')`;
  const pending = () =>
    db
      .prepare(
        'SELECT expires_at FROM email_verification_tokens WHERE ' + valid,
      )
      .bind(...key)
      .first<{ expires_at: string }>();
  const ready = () => pilot.expiresAt > Date.now() + lifetime;
  const response = (state: string, expiresAt?: string) =>
    json({ data: { state, receipt, email: u.email, expiresAt } });
  if (checking) {
    const token = await pending();
    if (token) return response('accepted', token.expires_at);
    const spent = await db
      .prepare('SELECT 1 FROM activity_log WHERE id=?')
      .bind(receipt)
      .first();
    return spent ? response('closed') : ready() ? response('ready') : hidden();
  }
  if (body.receipt !== receipt) return forbidden();
  const record = (action: string) =>
    db
      .prepare(audit + ` VALUES(?,?,?,'user',?,?)`)
      .bind(receipt + ':' + action, ...scope, 'owner_email_' + action);
  if (body.action === 'request' && Object.keys(body).length === 2 && ready()) {
    // Commit before any external effect. Even a timeout spends this approval.
    const reserved = await db
      .prepare(
        audit +
          `
      SELECT ?,workspace_id,id,'user',id,'owner_email_requested' FROM users WHERE ${eligible}
      AND NOT EXISTS (SELECT 1 FROM activity_log WHERE workspace_id=? AND user_id=?
        AND action='owner_email_requested' AND created_at >= datetime('now','-15 minutes'))
      ON CONFLICT(id) DO NOTHING`,
      )
      .bind(receipt, ...subject, u.workspaceId, u.id)
      .run();
    if (reserved.meta.changes !== 1)
      return error('Request already used or on hold.', 429);
    const code = crypto.randomUUID().replaceAll('-', '').slice(0, 12);
    const expiresAt = new Date(Date.now() + lifetime).toISOString();
    const delivery = await env.OWNER_VERIFICATION.fetch(
      'https://owner.internal/verify',
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        redirect: 'error',
        body: JSON.stringify({
          approvalId: pilot.approvalId,
          email: u.email,
          code,
        }),
      },
    ).catch(() => null);
    if (delivery?.status !== 204) {
      await record('unconfirmed').run();
      return response('closed');
    }
    // A tagged digest cannot be redeemed at the public preview-link endpoint.
    const hash = 'owner:' + (await sha256Hex(receipt + ':' + code));
    const [issued] = await db.batch([
      db
        .prepare(
          `INSERT INTO email_verification_tokens(id,subject_type,subject_id,email,token_hash,expires_at)
        SELECT ?,'user',id,email,?,? FROM users WHERE ${eligible}`,
        )
        .bind(receipt, hash, expiresAt, ...subject),
      record('accepted'),
    ]);
    return issued.meta.changes === 1
      ? response('accepted', expiresAt)
      : response('closed');
  }
  if (
    body.action !== 'confirm' ||
    Object.keys(body).length !== 3 ||
    typeof body.code !== 'string' ||
    !/^[a-f0-9]{12}$/.test(body.code)
  )
    return forbidden();
  if (!(await pending())) return response('closed');
  const hash = 'owner:' + (await sha256Hex(receipt + ':' + body.code));
  const attempt = crypto.randomUUID();
  const verified = receipt + ':verified:' + attempt;
  const now = new Date().toISOString();
  // D1 serializes the batch. A fresh, bounded audit entry is required in
  // the same transaction as checking the live owner and consuming the code.
  const [attempted, confirmed] = await db.batch([
    db
      .prepare(
        audit +
          ` SELECT ?,?,?,'user',?,'owner_email_attempt'
      WHERE (SELECT count(*) FROM activity_log WHERE workspace_id=? AND user_id=?
      AND action='owner_email_attempt' AND created_at>=datetime('now','-15 minutes')) < 5`,
      )
      .bind(attempt, ...scope, u.workspaceId, u.id),
    db
      .prepare(
        audit +
          `
      SELECT ?,workspace_id,id,'user',id,'owner_email_verified' FROM users WHERE ${eligible}
      AND EXISTS(SELECT 1 FROM activity_log WHERE id=?)
      AND EXISTS(SELECT 1 FROM email_verification_tokens WHERE ${valid} AND token_hash=?)`,
      )
      .bind(verified, ...subject, attempt, ...key, hash),
    db
      .prepare(
        `UPDATE users SET email_verified_at=?,updated_at=? WHERE ${eligible}
      AND EXISTS(SELECT 1 FROM activity_log WHERE id=?)`,
      )
      .bind(now, now, ...subject, verified),
    db
      .prepare(
        `UPDATE email_verification_tokens SET used_at=? WHERE id=?
      AND EXISTS(SELECT 1 FROM activity_log WHERE id=?)`,
      )
      .bind(now, receipt, verified),
  ]);
  if (attempted.meta.changes !== 1)
    return error('Too many attempts. Request a new review.', 429);
  return confirmed.meta.changes === 1
    ? response('verified')
    : error('Invalid or expired code.');
}
