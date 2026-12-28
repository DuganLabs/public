import {
  startRegistration,
  WebAuthnAbortService,
} from '@simplewebauthn/browser';
import type { PublicKeyCredentialCreationOptionsJSON } from '@simplewebauthn/types';
import { classifyAuthError } from '@basenative/auth-webauthn';
import { ApiError } from '@basenative/fetch';

// Both enrollment and sign-in use fetch directly. Only carry a known response
// code into the shared classifier, never a server message or host list.
export async function customerPasskeyError(
  response: Response,
): Promise<ApiError> {
  const body =
    response.status === 400 ? await response.json().catch(() => null) : null;
  return new ApiError('Customer passkey request failed', {
    status: response.status,
    code:
      body?.error?.code === 'RP_ORIGIN_UNSUPPORTED'
        ? body.error.code
        : undefined,
  });
}

export function customerPasskeyGuidance(
  error: unknown,
  fallback: string,
): string {
  switch (classifyAuthError(error)) {
    case 'wrong-origin':
      return 'Passkeys are unavailable at this address. Reopen your original customer portal to continue.';
    case 'rate-limited':
      return 'Too many attempts. Wait a few minutes before trying again.';
    default:
      return fallback;
  }
}

/** Requires an active customer session. A completed device prompt alone is not proof of enrollment. */
export async function enrollCustomerPasskey(
  apiBase: string,
  signal?: AbortSignal,
): Promise<void> {
  const post = (step: 'options' | 'verify', payload: unknown) =>
    fetch(`${apiBase}/api/portal/webauthn/register/${step}`, {
      method: 'POST',
      credentials: 'include',
      signal,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });

  const options = await post('options', {});
  if (!options.ok) throw await customerPasskeyError(options);
  const body = (await options.json()) as {
    data: PublicKeyCredentialCreationOptionsJSON;
  };
  signal?.throwIfAborted();
  const cancel = () => WebAuthnAbortService.cancelCeremony();
  signal?.addEventListener('abort', cancel, { once: true });
  const attestation = await startRegistration({
    optionsJSON: body.data,
  }).finally(() => signal?.removeEventListener('abort', cancel));
  signal?.throwIfAborted();
  const confirmation = await post('verify', attestation);
  if (!confirmation.ok) throw await customerPasskeyError(confirmation);
  if ((await confirmation.json())?.data?.verified !== true) {
    throw new Error('Customer enrollment not confirmed');
  }
}
