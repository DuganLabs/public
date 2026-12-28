import {
  startRegistration,
  WebAuthnAbortService,
} from '@simplewebauthn/browser';
import type { PublicKeyCredentialCreationOptionsJSON } from '@simplewebauthn/types';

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
  if (!options.ok) throw new Error('Customer enrollment unavailable');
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
  if (
    !confirmation.ok ||
    (await confirmation.json())?.data?.verified !== true
  ) {
    throw new Error('Customer enrollment not confirmed');
  }
}
