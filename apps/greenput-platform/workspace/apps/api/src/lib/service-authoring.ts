import type { Env } from '../env';

// Only the Worker can opt in a specific workspace. No client-supplied
// workspace, request parameter or role can turn on the editor.
export function serviceAuthoringEnabled(
  workspaceId: string | undefined,
  env: Env,
): boolean {
  return (
    typeof workspaceId === 'string' &&
    /^[a-zA-Z0-9_-]{1,128}$/.test(workspaceId) &&
    workspaceId === env.SERVICE_AUTHORING_WORKSPACE_ID
  );
}
