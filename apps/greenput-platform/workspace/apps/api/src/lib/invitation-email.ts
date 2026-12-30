import type { Env } from '../env';
import { sendEmail } from '@greenput/shared/notifications';
import { inviteShareLink } from '@greenput/shared/utils';
import { appOrigin } from './origins';
import { validateEmailAddress } from './email-validation';
import {
  credentialCount,
  invitationState,
  type InvitationRow,
} from './invitations';

export const INVITE_EMAIL_DAILY_CAP = 10;
const action = 'invite_email_requested';
const accepted = 'invite_email_accepted';
const unconfirmed = 'invite_email_unconfirmed';
const cancelled = 'invite_email_cancelled';
const deliveryActions =
  "'invite_email_requested','invite_email_accepted','invite_email_unconfirmed','invite_email_cancelled'";
const claimId = (id: string) => `invite-email:${id}`;
export type InviteEmailDelivery =
  'not_requested' | 'pending' | 'accepted' | 'unconfirmed' | 'not_sent';

function deliveryStatus(value?: string | null): InviteEmailDelivery {
  return value === accepted
    ? 'accepted'
    : value === unconfirmed
      ? 'unconfirmed'
      : value === cancelled
        ? 'not_sent'
        : value === action
          ? 'pending'
          : 'not_requested';
}

export async function teamInvitationStatus(
  env: Env,
  workspaceId: string,
  now = new Date().toISOString(),
) {
  const rows = await env.DB.prepare(
    `SELECT i.id, i.user_id, i.expires_at, i.accepted_at,
      (SELECT strftime('%Y-%m-%dT%H:%M:%fZ', MIN(julianday(c.created_at))) FROM webauthn_credentials c
       WHERE c.user_id = i.user_id AND i.accepted_at IS NOT NULL
         AND CAST(strftime('%s', c.created_at) AS INTEGER) >= CAST(strftime('%s', i.accepted_at) AS INTEGER)) AS enrolled_at,
      (SELECT a.action FROM activity_log a WHERE a.id = 'invite-email:' || i.id AND a.workspace_id = i.workspace_id) AS delivery_action
    FROM user_invitations i JOIN users u ON u.id = i.user_id AND u.workspace_id = i.workspace_id
    WHERE i.workspace_id = ? AND i.id = (SELECT j.id FROM user_invitations j
      WHERE j.workspace_id = i.workspace_id AND j.user_id = i.user_id ORDER BY j.created_at DESC, j.id DESC LIMIT 1)`,
  )
    .bind(workspaceId)
    .all<{
      id: string;
      user_id: string;
      expires_at: string;
      accepted_at: string | null;
      enrolled_at: string | null;
      delivery_action: string | null;
    }>();
  return (rows.results ?? []).map((row) => ({
    userId: row.user_id,
    invitationId: row.id,
    // Legacy accepted_at is the token claim, before registration succeeds.
    // The earliest still-present credential at/after the claim is evidence
    // of passkey enrollment, not a durable historical acceptance receipt.
    state: row.accepted_at
      ? row.enrolled_at
        ? ('enrolled' as const)
        : ('claimed' as const)
      : row.expires_at <= now
        ? ('expired' as const)
        : ('pending' as const),
    claimedAt: row.accepted_at,
    enrolledAt: row.enrolled_at,
    expiresAt: row.expires_at,
    emailDelivery: deliveryStatus(row.delivery_action),
  }));
}

export type InviteEmailResult =
  | { ok: true; status: Exclude<InviteEmailDelivery, 'not_requested'> }
  | {
      ok: false;
      reason:
        'NOT_FOUND' | 'CLOSED' | 'ENROLLED' | 'UNAVAILABLE' | 'RATE_LIMIT';
    };

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * The recipient and message are exclusively derived from the exact scoped
 * invitation, never arbitrary send inputs. Claim the existing audit row
 * atomically BEFORE dispatch, including the workspace/day and recipient cap.
 * A transport error is ambiguous: retain the claim and report unconfirmed;
 * repeating the same request can read its state but cannot send again.
 */
export async function emailTeamInvitation(
  env: Env,
  params: {
    workspaceId: string;
    userId: string;
    actorId: string;
    token: string;
  },
  now = new Date(),
): Promise<InviteEmailResult> {
  const row = await env.DB.prepare(
    `SELECT i.id, i.workspace_id, i.user_id, i.expires_at, i.accepted_at,
      u.first_name, u.last_name, u.email, u.role, w.name AS workspace_name
    FROM user_invitations i JOIN users u ON u.id = i.user_id AND u.workspace_id = i.workspace_id
    JOIN workspaces w ON w.id = i.workspace_id WHERE i.workspace_id = ? AND i.user_id = ? AND i.token = ?`,
  )
    .bind(params.workspaceId, params.userId, params.token)
    .first<InvitationRow>();
  if (!row) return { ok: false, reason: 'NOT_FOUND' };
  const timestamp = now.toISOString();
  const before = new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString();
  if (invitationState(row, timestamp) !== 'open')
    return { ok: false, reason: 'CLOSED' };
  if (await credentialCount(env, row.user_id))
    return { ok: false, reason: 'ENROLLED' };
  const id = claimId(row.id);
  const lookup = () =>
    env.DB.prepare(
      "SELECT action FROM activity_log WHERE id = ? AND workspace_id = ? AND entity_type = 'user' AND entity_id = ?",
    )
      .bind(id, params.workspaceId, params.userId)
      .first<{ action: string }>();
  const existing = deliveryStatus((await lookup())?.action);
  if (existing !== 'not_requested') return { ok: true, status: existing };
  // Only the existing configured transactional SendGrid path; no staging,
  // no fallback to a mock success, and no new runtime settings or secrets.
  const origin = appOrigin(env);
  if (
    !origin ||
    env.ENVIRONMENT !== 'production' ||
    !env.EMAIL_FROM ||
    !env.SENDGRID_API_KEY ||
    !validateEmailAddress(row.email).valid ||
    validateEmailAddress(row.email).email !== row.email
  ) {
    return { ok: false, reason: 'UNAVAILABLE' };
  }
  // A workspace-salted address digest lets the cap survive deleting and
  // recreating a teammate without putting the address or token in the audit row.
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(
      params.workspaceId + '\0' + row.email.trim().toLowerCase(),
    ),
  );
  const recipientHash = JSON.stringify({
    recipientHash: Array.from(new Uint8Array(digest), (x) =>
      x.toString(16).padStart(2, '0'),
    ).join(''),
  });
  const inserted = await env.DB.prepare(
    `INSERT OR IGNORE INTO activity_log
      (id, workspace_id, user_id, entity_type, entity_id, action, meta, created_at)
    SELECT ?, ?, ?, 'user', ?, ?, ?, ?
    WHERE EXISTS (SELECT 1 FROM user_invitations WHERE id = ? AND workspace_id = ? AND user_id = ? AND token = ? AND accepted_at IS NULL AND expires_at > ?)
      AND NOT EXISTS (SELECT 1 FROM webauthn_credentials WHERE user_id = ?)
      AND (SELECT COUNT(*) FROM activity_log WHERE workspace_id = ? AND action IN (${deliveryActions}) AND created_at >= ?) < ?
      AND NOT EXISTS (SELECT 1 FROM activity_log WHERE workspace_id = ? AND entity_type = 'user' AND (entity_id = ? OR meta = ?) AND action IN (${deliveryActions}) AND created_at >= ?)`,
  )
    .bind(
      id,
      params.workspaceId,
      params.actorId,
      params.userId,
      action,
      recipientHash,
      timestamp,
      row.id,
      params.workspaceId,
      params.userId,
      params.token,
      timestamp,
      params.userId,
      params.workspaceId,
      before,
      INVITE_EMAIL_DAILY_CAP,
      params.workspaceId,
      params.userId,
      recipientHash,
      before,
    )
    .run();
  if ((inserted.meta?.changes ?? 0) !== 1) {
    const prior = deliveryStatus((await lookup())?.action);
    return prior === 'not_requested'
      ? { ok: false, reason: 'RATE_LIMIT' }
      : { ok: true, status: prior };
  }
  // Recheck the exact invitation after the claim so an already revoked,
  // expired or accepted row cannot reach the transport.
  const open = await env.DB.prepare(
    `SELECT i.id FROM user_invitations i JOIN users u ON u.id = i.user_id AND u.workspace_id = i.workspace_id
    WHERE i.id = ? AND i.workspace_id = ? AND i.user_id = ? AND i.token = ? AND i.accepted_at IS NULL AND i.expires_at > ?
      AND u.email = ? AND NOT EXISTS (SELECT 1 FROM webauthn_credentials WHERE user_id = i.user_id)`,
  )
    .bind(
      row.id,
      params.workspaceId,
      params.userId,
      params.token,
      new Date().toISOString(),
      row.email,
    )
    .first<{ id: string }>();
  if (!open) {
    await env.DB.prepare(
      'UPDATE activity_log SET action = ? WHERE id = ? AND workspace_id = ? AND action = ?',
    )
      .bind(cancelled, id, params.workspaceId, action)
      .run();
    return { ok: false, reason: 'CLOSED' };
  }
  const share = inviteShareLink(origin, params.token, {
    businessName: row.workspace_name,
    inviteeFirstName: row.first_name,
    expiresAt: row.expires_at,
  });
  let sent = false;
  try {
    const result = await sendEmail(env, {
      to: row.email,
      subject: 'Your GreenPut teammate invitation',
      text: share.message,
      html: `<p>${escapeHtml(share.message).replace(/\n/g, '<br>')}</p>`,
    });
    sent = result.success;
  } catch {
    /* Never log a token, address or provider payload. */
  }
  const state = sent ? accepted : unconfirmed;
  await env.DB.prepare(
    'UPDATE activity_log SET action = ? WHERE id = ? AND workspace_id = ? AND action = ?',
  )
    .bind(state, id, params.workspaceId, action)
    .run();
  return { ok: true, status: sent ? 'accepted' : 'unconfirmed' };
}
