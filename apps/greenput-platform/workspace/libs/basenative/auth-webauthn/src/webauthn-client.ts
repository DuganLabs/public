import { ApiError, type ApiClient } from '@basenative/fetch';
import {
  getWebAuthnCapabilities,
  signalAllAcceptedCredentials,
  signalUnknownCredential,
} from './signal-api.js';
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
  data: {
    user: TUser;
    rpId?: string;
    userId?: string;
    acceptedCredentialIds?: string[];
  };
}

interface RegisterVerifyEnvelope {
  data: {
    verified: boolean;
    credentialId?: string;
    rpId?: string;
    userId?: string;
    acceptedCredentialIds?: string[];
  };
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
 * Low-level passkey client. Owns the option/verify dance against the GreenPut
 * Worker API, supports Conditional UI + post-verification Conditional Create,
 * and invokes WebAuthn Signal API cleanup using server-provided `rpId`.
 */
export function createWebAuthnClient<TUser = AuthUser>(
  options: WebAuthnClientOptions,
): WebAuthnClient<TUser> {
  const loader = options.loadSimpleWebAuthn ?? defaultLoader;
  let conditionalAbort: AbortController | null = null;

  function abortConditional(): void {
    if (conditionalAbort) {
      conditionalAbort.abort();
      conditionalAbort = null;
    }
  }

  async function fetchAuthOptions(): Promise<PublicKeyCredentialRequestOptionsJSON> {
    const res = await options.api.post<
      OptionsEnvelope<PublicKeyCredentialRequestOptionsJSON>
    >('/api/auth/webauthn/login/options', {});
    return res.data;
  }

  async function fetchRegisterOptions(
    conditional = false,
  ): Promise<PublicKeyCredentialCreationOptionsJSON> {
    const res = await options.api.post<
      OptionsEnvelope<PublicKeyCredentialCreationOptionsJSON>
    >(
      '/api/auth/webauthn/register/options',
      conditional ? { conditional: true } : {},
    );
    return res.data;
  }

  async function verifyAuth(
    payload: AuthenticationResponseJSON,
    rpId?: string,
  ): Promise<TUser> {
    try {
      const res = await options.api.post<VerifyEnvelope<TUser>>(
        '/api/auth/webauthn/login/verify',
        payload,
      );
      if (
        res.data.rpId &&
        res.data.userId &&
        Array.isArray(res.data.acceptedCredentialIds)
      ) {
        void signalAllAcceptedCredentials(
          res.data.rpId,
          res.data.userId,
          res.data.acceptedCredentialIds,
        );
      }
      return res.data.user;
    } catch (err) {
      const isNotFound =
        (err instanceof ApiError && err.status === 404) ||
        (typeof err === 'object' &&
          err !== null &&
          (err as { status?: unknown }).status === 404);
      if (isNotFound && rpId && payload.id) {
        void signalUnknownCredential(rpId, payload.id);
      }
      throw err;
    }
  }

  async function verifyRegister(
    payload: RegistrationResponseJSON,
  ): Promise<RegisterVerifyEnvelope['data'] | undefined> {
    const res = await options.api.post<RegisterVerifyEnvelope | undefined>(
      '/api/auth/webauthn/register/verify',
      payload,
    );
    return res?.data;
  }

  async function authenticate(): Promise<TUser> {
    abortConditional();
    const optionsJSON = await fetchAuthOptions();
    const browser = await loader();
    const response = await browser.startAuthentication({ optionsJSON });
    return verifyAuth(response, optionsJSON.rpId);
  }

  async function authenticateConditional(): Promise<TUser> {
    abortConditional();
    conditionalAbort = new AbortController();
    const optionsJSON = await fetchAuthOptions();
    const browser = await loader();
    const response = await browser.startAuthentication({
      optionsJSON,
      useBrowserAutofill: true,
    });
    conditionalAbort = null;
    return verifyAuth(response, optionsJSON.rpId);
  }

  async function register(): Promise<void> {
    abortConditional();
    const optionsJSON = await fetchRegisterOptions(false);
    const browser = await loader();
    const response = await browser.startRegistration({ optionsJSON });
    const verified = await verifyRegister(response);
    if (
      verified?.rpId &&
      verified?.userId &&
      Array.isArray(verified?.acceptedCredentialIds)
    ) {
      void signalAllAcceptedCredentials(
        verified.rpId,
        verified.userId,
        verified.acceptedCredentialIds,
      );
    }
  }

  async function registerConditional(): Promise<boolean> {
    const caps = await getWebAuthnCapabilities();
    if (
      !caps.conditionalCreate ||
      typeof navigator === 'undefined' ||
      !navigator.credentials
    ) {
      return false;
    }

    abortConditional();
    const optionsJSON = await fetchRegisterOptions(true);
    const publicKey = parseCreationOptions(optionsJSON);
    const rpId = publicKey.rp?.id ?? optionsJSON.rp?.id ?? '';

    let cred: Credential | null;
    try {
      const createOptions = {
        publicKey,
        mediation: 'conditional',
      } as CredentialCreationOptions;
      cred = await navigator.credentials.create(createOptions);
    } catch (err) {
      const name = err instanceof Error ? err.name : '';
      if (
        name === 'InvalidStateError' ||
        name === 'NotAllowedError' ||
        name === 'AbortError'
      ) {
        return false;
      }
      console.warn('WebAuthn conditional create failed:', err);
      return false;
    }

    if (!cred) return false;
    const encoded = serializeRegistrationCredential(
      cred as PublicKeyCredential,
    );
    try {
      const verified = await verifyRegister(encoded);
      if (
        verified?.rpId &&
        verified?.userId &&
        Array.isArray(verified?.acceptedCredentialIds)
      ) {
        void signalAllAcceptedCredentials(
          verified.rpId,
          verified.userId,
          verified.acceptedCredentialIds,
        );
      }
      return true;
    } catch (err) {
      // Server rejected the conditionally created passkey — clean up client copy.
      if (rpId && encoded.id) {
        void signalUnknownCredential(rpId, encoded.id);
      }
      console.warn('WebAuthn conditional create verification failed:', err);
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
