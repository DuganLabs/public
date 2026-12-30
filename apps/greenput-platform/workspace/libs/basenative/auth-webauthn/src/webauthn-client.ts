import type { ApiClient } from '@basenative/fetch';
import { isConditionalMediationAvailable } from './feature-detect.js';
import { getWebAuthnCapabilities } from './signal-api.js';
import type {
  AuthUser,
  AuthenticationResponseJSON,
  PublicKeyCredentialCreationOptionsJSON,
  PublicKeyCredentialRequestOptionsJSON,
  RegistrationResponseJSON,
  SimpleWebAuthnBrowser,
  SimpleWebAuthnLoader,
} from './types.js';

export interface WebAuthnClientOptions {
  readonly api: ApiClient;
  readonly loadSimpleWebAuthn?: SimpleWebAuthnLoader;
}

export interface WebAuthnClient<TUser = AuthUser> {
  authenticate(): Promise<TUser>;
  authenticateConditional(): Promise<TUser>;
  abortConditional(): void;
  register(): Promise<void>;
  /**
   * Post-verification WebAuthn Conditional Create (`mediation: 'conditional'`).
   * Silently returns `false` if unsupported, declined, or already created;
   * returns `true` only when a passkey was verified and saved on the server.
   */
  registerConditional(): Promise<boolean>;
}

const defaultLoader: SimpleWebAuthnLoader = () =>
  import('@simplewebauthn/browser') as Promise<SimpleWebAuthnBrowser>;

interface OptionsEnvelope<T> {
  data: T;
}

interface VerifyEnvelope<TUser> {
  data: { user: TUser };
}

function encodeBase64Url(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i] ?? 0);
  }
  return btoa(binary)
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

function decodeBase64Url(value: string): ArrayBuffer {
  const padded = value.replace(/-/g, '+').replace(/_/g, '/');
  const pad = (4 - (padded.length % 4)) % 4;
  const binary = atob(padded + '='.repeat(pad));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

// Autofill needs an attempt-scoped signal. SimpleWebAuthn starts its shared
// abort controller *after* async feature detection, which lets a cancelled
// background request replace an explicit prompt that has already opened.
async function requestAutofill(
  options: PublicKeyCredentialRequestOptionsJSON,
  signal: AbortSignal,
): Promise<AuthenticationResponseJSON> {
  const available = await isConditionalMediationAvailable();
  signal.throwIfAborted();
  if (
    !available ||
    !document.querySelector('input[autocomplete$="webauthn"]')
  ) {
    throw new DOMException('Passkey autofill unavailable', 'NotSupportedError');
  }
  const cred = (await navigator.credentials.get({
    mediation: 'conditional',
    signal,
    publicKey: {
      ...options,
      challenge: decodeBase64Url(options.challenge),
      allowCredentials: [],
    },
  })) as PublicKeyCredential | null;
  signal.throwIfAborted();
  if (!cred) throw new DOMException('No passkey selected', 'NotAllowedError');
  if (typeof cred.toJSON === 'function')
    return cred.toJSON() as AuthenticationResponseJSON;

  // Older browsers support conditional mediation without WebAuthn JSON methods.
  const data = cred.response as AuthenticatorAssertionResponse;
  const attachment = cred.authenticatorAttachment;
  return {
    id: cred.id,
    rawId: encodeBase64Url(cred.rawId),
    type: 'public-key',
    response: {
      clientDataJSON: encodeBase64Url(data.clientDataJSON),
      authenticatorData: encodeBase64Url(data.authenticatorData),
      signature: encodeBase64Url(data.signature),
      userHandle: data.userHandle
        ? encodeBase64Url(data.userHandle)
        : undefined,
    },
    clientExtensionResults: cred.getClientExtensionResults(),
    authenticatorAttachment:
      attachment === 'platform' || attachment === 'cross-platform'
        ? attachment
        : undefined,
  };
}

function parseCreationOptions(
  optionsJSON: PublicKeyCredentialCreationOptionsJSON,
): PublicKeyCredentialCreationOptions {
  const pkc = PublicKeyCredential as unknown as {
    parseCreationOptionsFromJSON?: (
      json: PublicKeyCredentialCreationOptionsJSON,
    ) => PublicKeyCredentialCreationOptions;
  };
  if (typeof pkc.parseCreationOptionsFromJSON === 'function') {
    return pkc.parseCreationOptionsFromJSON(optionsJSON);
  }
  const raw = optionsJSON as unknown as {
    rp: PublicKeyCredentialRpEntity;
    user: { id: string; name: string; displayName: string };
    challenge: string;
    pubKeyCredParams: PublicKeyCredentialParameters[];
    timeout?: number;
    excludeCredentials?: Array<{
      id: string;
      type: PublicKeyCredentialType;
      transports?: AuthenticatorTransport[];
    }>;
    authenticatorSelection?: AuthenticatorSelectionCriteria;
    attestation?: AttestationConveyancePreference;
  };
  return {
    rp: raw.rp,
    user: {
      id: decodeBase64Url(raw.user.id),
      name: raw.user.name,
      displayName: raw.user.displayName,
    },
    challenge: decodeBase64Url(raw.challenge),
    pubKeyCredParams: raw.pubKeyCredParams,
    timeout: raw.timeout,
    excludeCredentials: raw.excludeCredentials?.map((c) => ({
      id: decodeBase64Url(c.id),
      type: c.type,
      transports: c.transports,
    })),
    authenticatorSelection: raw.authenticatorSelection,
    attestation: raw.attestation,
  };
}

function serializeRegistrationCredential(
  cred: PublicKeyCredential,
): RegistrationResponseJSON {
  const withToJson = cred as PublicKeyCredential & {
    toJSON?: () => RegistrationResponseJSON;
  };
  if (typeof withToJson.toJSON === 'function') {
    return withToJson.toJSON();
  }
  const response = cred.response as AuthenticatorAttestationResponse;
  return {
    id: cred.id,
    rawId: encodeBase64Url(cred.rawId),
    type: 'public-key',
    response: {
      clientDataJSON: encodeBase64Url(response.clientDataJSON),
      attestationObject: encodeBase64Url(response.attestationObject),
      transports:
        typeof response.getTransports === 'function'
          ? (response.getTransports() as RegistrationResponseJSON['response']['transports'])
          : undefined,
    },
    clientExtensionResults: cred.getClientExtensionResults(),
  };
}

/**
 * These endpoints can only describe one GreenPut role. The RP is also used
 * by owner, admin and customer passkeys. A 404, a failed verification or a
 * role-scoped list is never authoritative for browser credential cleanup.
 */
export function createWebAuthnClient<TUser = AuthUser>(
  options: WebAuthnClientOptions,
): WebAuthnClient<TUser> {
  const loader = options.loadSimpleWebAuthn ?? defaultLoader;
  let conditional: AbortController | undefined;

  function abortConditional(): void {
    const pending = conditional;
    conditional = undefined;
    pending?.abort();
  }

  async function runConditional<T>(
    run: (signal: AbortSignal) => Promise<T>,
  ): Promise<T> {
    abortConditional();
    const pending = new AbortController();
    conditional = pending;
    try {
      const result = await run(pending.signal);
      pending.signal.throwIfAborted();
      return result;
    } finally {
      if (conditional === pending) conditional = undefined;
    }
  }

  async function signIn(signal?: AbortSignal): Promise<TUser> {
    const { data: request } = await options.api.post<
      OptionsEnvelope<PublicKeyCredentialRequestOptionsJSON>
    >('/api/auth/webauthn/login/options', {}, { signal });
    signal?.throwIfAborted();
    // The login verifier requires device verification. Older options endpoints
    // return "preferred", which can produce assertions the server must reject.
    // Use the same requirement for the passkey button and autofill.
    const optionsJSON: PublicKeyCredentialRequestOptionsJSON = {
      ...request,
      userVerification: 'required',
    };
    const response = signal
      ? await requestAutofill(optionsJSON, signal)
      : await (await loader()).startAuthentication({ optionsJSON });
    signal?.throwIfAborted();
    const res = await options.api.post<VerifyEnvelope<TUser>>(
      '/api/auth/webauthn/login/verify',
      response,
      { signal },
    );
    return res.data.user;
  }

  function authenticate(): Promise<TUser> {
    abortConditional();
    return signIn();
  }

  function authenticateConditional(): Promise<TUser> {
    return runConditional(signIn);
  }

  async function fetchRegisterOptions(
    signal?: AbortSignal,
  ): Promise<PublicKeyCredentialCreationOptionsJSON> {
    const res = await options.api.post<
      OptionsEnvelope<PublicKeyCredentialCreationOptionsJSON>
    >(
      '/api/auth/webauthn/register/options',
      signal ? { conditional: true } : {},
      { signal },
    );
    return res.data;
  }

  async function verifyRegister(
    response: RegistrationResponseJSON,
    signal?: AbortSignal,
  ): Promise<void> {
    await options.api.post('/api/auth/webauthn/register/verify', response, {
      signal,
    });
  }

  async function register(): Promise<void> {
    abortConditional();
    const optionsJSON = await fetchRegisterOptions();
    const browser = await loader();
    const response = await browser.startRegistration({ optionsJSON });
    await verifyRegister(response);
  }

  async function registerConditional(): Promise<boolean> {
    try {
      return await runConditional(async (signal) => {
        const caps = await getWebAuthnCapabilities();
        if (
          !caps.conditionalCreate ||
          typeof navigator === 'undefined' ||
          !navigator.credentials
        )
          return false;
        signal.throwIfAborted();
        const optionsJSON = await fetchRegisterOptions(signal);
        signal.throwIfAborted();
        const cred = await navigator.credentials.create({
          publicKey: parseCreationOptions(optionsJSON),
          mediation: 'conditional',
          signal,
        } as CredentialCreationOptions);
        signal.throwIfAborted();
        if (!cred) return false;
        await verifyRegister(
          serializeRegistrationCredential(cred as PublicKeyCredential),
          signal,
        );
        return true;
      });
    } catch {
      // Optional background enrollment. A lost response does not tell us
      // whether the server stored the new credential.
      return false;
    }
  }

  return {
    authenticate,
    authenticateConditional,
    abortConditional,
    register,
    registerConditional,
  };
}
