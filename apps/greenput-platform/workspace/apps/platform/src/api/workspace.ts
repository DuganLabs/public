import type { ApiClient } from '@basenative/fetch';
import type {
  ShareableResponse,
  UserRole,
  Workspace,
  WorkspaceUser,
} from '@greenput/shared/models';

/**
 * What `PATCH /api/workspace` accepts (`UpdateWorkspaceSchema`). The model's
 * optional fields are absent when unset, but clearing one on the wire is an
 * explicit `null` — the same convention `licenseNumber`/`logoUrl` already
 * follow server-side — so the two that Settings → Workspace can clear
 * (GP-039) admit it here.
 */
export type WorkspacePatch = Partial<
  Omit<Workspace, 'serviceArea' | 'serviceRadiusMiles'>
> & {
  serviceArea?: string | null;
  serviceRadiusMiles?: number | null;
};

export type InviteEmailDelivery =
  'not_requested' | 'pending' | 'accepted' | 'unconfirmed' | 'not_sent';
export interface TeamInvitationStatus {
  userId: string;
  invitationId?: string;
  state: 'pending' | 'claimed' | 'enrolled' | 'expired';
  claimedAt: string | null;
  enrolledAt: string | null;
  expiresAt: string;
  emailDelivery: InviteEmailDelivery;
}

export interface WorkspaceApi {
  get(): Promise<{
    data: Workspace;
    capabilities?: { serviceRevisions?: boolean };
  }>;
  update(patch: WorkspacePatch): Promise<{ data: Workspace }>;
  listUsers(): Promise<{ data: WorkspaceUser[] }>;
  listInvitationStatus(): Promise<{ data: TeamInvitationStatus[] }>;
  resendInvitation(
    userId: string,
    invitationId: string,
  ): Promise<ShareableResponse<WorkspaceUser>>;
  emailInvitation(
    userId: string,
    token: string,
  ): Promise<{
    data: { status: Exclude<InviteEmailDelivery, 'not_requested'> };
  }>;
  /**
   * Invite a teammate. Answers `{ data, share }` — the accept-invite link
   * the inviter can copy or request email delivery separately (GP-008). Inviting an
   * email that exists but has never enrolled a passkey re-issues the link.
   */
  invite(payload: {
    firstName: string;
    lastName: string;
    email: string;
    role: UserRole;
  }): Promise<ShareableResponse<WorkspaceUser>>;
  updateUserRole(id: string, role: UserRole): Promise<{ data: WorkspaceUser }>;
  removeUser(id: string): Promise<{ data: { deleted: boolean } }>;
}

export function createWorkspaceApi(api: ApiClient): WorkspaceApi {
  return {
    get: () => api.get('/api/workspace'),
    update: (patch) => api.patch('/api/workspace', patch),
    listUsers: () => api.get('/api/workspace/users'),
    listInvitationStatus: () => api.get('/api/workspace/users/invitations'),
    resendInvitation: (id, invitationId) =>
      api.post(
        `/api/workspace/users/${encodeURIComponent(id)}/invitation/resend`,
        { invitationId },
      ),
    emailInvitation: (id, token) =>
      api.post(
        `/api/workspace/users/${encodeURIComponent(id)}/invitation/email`,
        { token },
      ),
    invite: (payload) => api.post('/api/workspace/users', payload),
    updateUserRole: (id, role) =>
      api.patch(`/api/workspace/users/${id}`, { role }),
    removeUser: (id) => api.delete(`/api/workspace/users/${id}`),
  };
}
