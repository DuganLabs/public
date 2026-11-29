/**
 * WebAuthn Signal API client helpers — feature-detected, fail-soft.
 *
 * Rules enforced:
 * - Never derive `rpId` from `window.location.hostname`; always accept the
 *   server-provided `rpId`.
 * - Validate unpadded Base64URL identifiers before calling Signal APIs.
 * - Wrap all Signal API calls in try/catch and report failures with
 *   `console.warn` (never `console.error`).
 */

const BASE64URL_RE = /^[A-Za-z0-9_-]+$/;

export function isValidBase64Url(value: string): boolean {
  return value.length > 0 && value.length % 4 !== 1 && BASE64URL_RE.test(value);
}

interface PublicKeyCredentialSignalApi {
  signalUnknownCredential?: (options: {
    rpId: string;
    credentialId: string;
  }) => Promise<void>;
  signalAllAcceptedCredentials?: (options: {
    rpId: string;
    userId: string;
    allAcceptedCredentialIds: string[];
  }) => Promise<void>;
  signalCurrentUserDetails?: (options: {
    rpId: string;
    userId: string;
    name: string;
    displayName: string;
  }) => Promise<void>;
  getClientCapabilities?: () => Promise<Record<string, boolean>>;
}

function getPkcSignalApi(): PublicKeyCredentialSignalApi | null {
  if (typeof PublicKeyCredential === 'undefined') return null;
  return PublicKeyCredential as unknown as PublicKeyCredentialSignalApi;
}

/**
 * Query WebAuthn client capabilities (`conditionalGet`, `conditionalCreate`, etc.)
 * with graceful fallback for browsers that lack `getClientCapabilities()`.
 */
export async function getWebAuthnCapabilities(): Promise<{
  readonly conditionalGet: boolean;
  readonly conditionalCreate: boolean;
  readonly signalUnknownCredential: boolean;
  readonly signalAllAcceptedCredentials: boolean;
  readonly signalCurrentUserDetails: boolean;
}> {
  const pkc = getPkcSignalApi();
  if (!pkc) {
    return {
      conditionalGet: false,
      conditionalCreate: false,
      signalUnknownCredential: false,
      signalAllAcceptedCredentials: false,
      signalCurrentUserDetails: false,
    };
  }

  let conditionalGet = false;
  let conditionalCreate = false;
  if (typeof pkc.getClientCapabilities === 'function') {
    try {
      const caps = await pkc.getClientCapabilities();
      conditionalGet = Boolean(caps['conditionalGet']);
      conditionalCreate = Boolean(caps['conditionalCreate']);
    } catch {
      conditionalGet = false;
      conditionalCreate = false;
    }
  } else if (
    typeof PublicKeyCredential.isConditionalMediationAvailable === 'function'
  ) {
    try {
      conditionalGet =
        await PublicKeyCredential.isConditionalMediationAvailable();
    } catch {
      conditionalGet = false;
    }
  }

  return {
    conditionalGet,
    conditionalCreate,
    signalUnknownCredential: typeof pkc.signalUnknownCredential === 'function',
    signalAllAcceptedCredentials:
      typeof pkc.signalAllAcceptedCredentials === 'function',
    signalCurrentUserDetails:
      typeof pkc.signalCurrentUserDetails === 'function',
  };
}

/**
 * Notify the authenticator that `credentialId` is not recognized by `rpId`
 * (e.g., after a 404 on login/verify or failed conditional-create verification).
 */
export async function signalUnknownCredential(
  rpId: string,
  credentialId: string,
): Promise<boolean> {
  const pkc = getPkcSignalApi();
  if (!pkc || typeof pkc.signalUnknownCredential !== 'function') return false;
  if (!rpId || !isValidBase64Url(credentialId)) return false;
  try {
    await pkc.signalUnknownCredential({ rpId, credentialId });
    return true;
  } catch (err) {
    console.warn('WebAuthn signalUnknownCredential failed:', err);
    return false;
  }
}

/**
 * Reconcile the authenticator's stored passkey list with the server's
 * authoritative accepted credential IDs for `userId`.
 */
export async function signalAllAcceptedCredentials(
  rpId: string,
  userId: string,
  allAcceptedCredentialIds: readonly string[],
): Promise<boolean> {
  const pkc = getPkcSignalApi();
  if (!pkc || typeof pkc.signalAllAcceptedCredentials !== 'function') {
    return false;
  }
  if (!rpId || !isValidBase64Url(userId)) return false;
  const validIds = allAcceptedCredentialIds.filter(isValidBase64Url);
  try {
    await pkc.signalAllAcceptedCredentials({
      rpId,
      userId,
      allAcceptedCredentialIds: validIds,
    });
    return true;
  } catch (err) {
    console.warn('WebAuthn signalAllAcceptedCredentials failed:', err);
    return false;
  }
}

/**
 * Propagate updated username / displayName to the user's password manager.
 */
export async function signalCurrentUserDetails(
  rpId: string,
  userId: string,
  name: string,
  displayName: string,
): Promise<boolean> {
  const pkc = getPkcSignalApi();
  if (!pkc || typeof pkc.signalCurrentUserDetails !== 'function') return false;
  if (!rpId || !isValidBase64Url(userId) || !name) return false;
  try {
    await pkc.signalCurrentUserDetails({
      rpId,
      userId,
      name,
      displayName: displayName || name,
    });
    return true;
  } catch (err) {
    console.warn('WebAuthn signalCurrentUserDetails failed:', err);
    return false;
  }
}
