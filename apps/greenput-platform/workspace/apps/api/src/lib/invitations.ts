import type { Env } from '../env';
import { newId } from './response';

/**
 * Teammate invitations (GP-008).
 *
 * Sign-in is passkeys only, and passkey enrolment needs a session, so a user
 * row created by POST /api/workspace/users could never sign in: no
 * invitation reached them, and the recovery screen's advice to "ask to be
 * invited again" hit a 409. A `user_invitations` row is the way in — one
 * token, one session, and the inviter passes the link on by hand because
 * nothing here sends mail.
 */

/** How long an invitation link works. Long enough for a weekend, no longer. */
export const INVITATION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

/** How many passkeys this user has enrolled. Zero means they have never signed in. */
export async function credentialCount(
  env: Env,
  userId: string,
): Promise<number> {
  const row = await env.DB.prepare(
    'SELECT COUNT(*) AS cnt FROM webauthn_credentials WHERE user_id = ?',
  )
    .bind(userId)
    .first<{ cnt: number }>();
  return Number(row?.cnt ?? 0);
}

export interface IssuedInvitation {
  token: string;
  expiresAt: string;
}

/**
 * Mint a fresh invitation for a user, retiring any they have not used.
 *
 * Deleting the open rows rather than leaving them is what makes a re-invite
 * a re-issue: the link the owner read out last week stops working the moment
 * a new one exists, so there is exactly one live way in per invited user.
 */
export async function issueInvitation(
  env: Env,
  args: {
    workspaceId: string;
    userId: string;
    invitedBy: string;
    now: string;
  },
): Promise<IssuedInvitation> {
  const token = newId();
  const expiresAt = new Date(
    new Date(args.now).getTime() + INVITATION_TTL_MS,
  ).toISOString();
  await env.DB.batch([
    env.DB.prepare(
      'DELETE FROM user_invitations WHERE user_id = ? AND accepted_at IS NULL',
    ).bind(args.userId),
    env.DB.prepare(
      `INSERT INTO user_invitations (id, workspace_id, user_id, token, invited_by, expires_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ).bind(
      newId(),
      args.workspaceId,
      args.userId,
      token,
      args.invitedBy,
      expiresAt,
      args.now,
    ),
  ]);
  return { token, expiresAt };
}

const RESEND_COOLDOWN_MS = 60_000;

/** Replace only the exact unclaimed invitation named by Team settings. */
export async function reissueTeamInvitation(
  env: Env,
  args: {
    workspaceId: string;
    userId: string;
    invitationId: string;
    actorId: string;
  },
  now = new Date(),
): Promise<IssuedInvitation | null> {
  const id = newId();
  const token = newId();
  const timestamp = now.toISOString();
  const expiresAt = new Date(now.getTime() + INVITATION_TTL_MS).toISOString();
  const cooldown = new Date(now.getTime() - RESEND_COOLDOWN_MS).toISOString();
  const { workspaceId, userId, invitationId, actorId } = args;

  // Changing the row ID with the token also defeats an accept that read the
  // old token before this transaction and has yet to consume it by ID.
  const [rotation] = await env.DB.batch([
    env.DB.prepare(
      `UPDATE user_invitations
       SET id = ?, token = ?, invited_by = ?, expires_at = ?, created_at = ?
       WHERE id = ? AND workspace_id = ? AND user_id = ? AND accepted_at IS NULL
         AND id = (SELECT i.id FROM user_invitations i WHERE i.workspace_id = ? AND i.user_id = ?
                   ORDER BY i.created_at DESC, i.id DESC LIMIT 1)
         AND EXISTS (SELECT 1 FROM users actor JOIN users recipient ON recipient.workspace_id = actor.workspace_id
            WHERE recipient.id = ? AND actor.id = ? AND actor.workspace_id = ?
              AND actor.id <> recipient.id AND (actor.role = 'owner' OR (actor.role = 'admin' AND recipient.role <> 'owner')))
         AND NOT EXISTS (SELECT 1 FROM webauthn_credentials WHERE user_id = ?)
         AND NOT EXISTS (SELECT 1 FROM activity_log
            WHERE workspace_id = ? AND entity_type = 'user' AND entity_id = ?
              AND (action = 'invite_link_renewed' OR action = 'invite_email_requested')
              AND created_at > ?)`,
    ).bind(
      id,
      token,
      actorId,
      expiresAt,
      timestamp,
      invitationId,
      workspaceId,
      userId,
      workspaceId,
      userId,
      userId,
      actorId,
      workspaceId,
      userId,
      workspaceId,
      userId,
      cooldown,
    ),
    env.DB.prepare(
      `INSERT INTO activity_log (id, workspace_id, user_id, entity_type, entity_id, action, meta, created_at)
       SELECT ?, ?, ?, 'user', ?, 'invite_link_renewed', ?, ?
       WHERE EXISTS (SELECT 1 FROM user_invitations WHERE id = ? AND workspace_id = ? AND user_id = ?)`,
    ).bind(
      newId(),
      workspaceId,
      actorId,
      userId,
      JSON.stringify({ previousInvitationId: invitationId, invitationId: id }),
      timestamp,
      id,
      workspaceId,
      userId,
    ),
  ]);
  return (rotation?.meta?.changes ?? 0) === 1 ? { token, expiresAt } : null;
}

/** An invitation row joined to the user and workspace it admits. */
export interface InvitationRow {
  id: string;
  workspace_id: string;
  user_id: string;
  expires_at: string;
  accepted_at: string | null;
  first_name: string;
  last_name: string;
  email: string;
  role: string;
  workspace_name: string;
}

export async function findInvitation(
  env: Env,
  token: string,
): Promise<InvitationRow | null> {
  return env.DB.prepare(
    `SELECT i.id, i.workspace_id, i.user_id, i.expires_at, i.accepted_at,
            u.first_name, u.last_name, u.email, u.role,
            w.name AS workspace_name
     FROM user_invitations i
     JOIN users u ON u.id = i.user_id
     JOIN workspaces w ON w.id = i.workspace_id
     WHERE i.token = ?`,
  )
    .bind(token)
    .first<InvitationRow>();
}

export type InvitationState = 'open' | 'used' | 'expired';

export function invitationState(
  row: Pick<InvitationRow, 'accepted_at' | 'expires_at'>,
  now: string,
): InvitationState {
  if (row.accepted_at) return 'used';
  if (row.expires_at <= now) return 'expired';
  return 'open';
}

/**
 * Stamp the invitation as used. Conditional on it still being open, so two
 * concurrent accepts of one token cannot both mint a session: the UPDATE
 * that changes zero rows lost, and its caller must not sign anyone in.
 */
export async function consumeInvitation(
  env: Env,
  id: string,
  now: string,
): Promise<boolean> {
  const result = await env.DB.prepare(
    'UPDATE user_invitations SET accepted_at = ? WHERE id = ? AND accepted_at IS NULL AND expires_at > ?',
  )
    .bind(now, id, now)
    .run();
  return (result.meta?.changes ?? 0) === 1;
}
