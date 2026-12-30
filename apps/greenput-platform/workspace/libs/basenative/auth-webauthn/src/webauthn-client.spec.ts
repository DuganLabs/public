import { describe, it, expect, vi } from 'vitest';
import { createApiClient } from '@basenative/fetch';
import { createWebAuthnClient } from './webauthn-client.js';
import type {
  AuthenticationResponseJSON,
  PublicKeyCredentialRequestOptionsJSON,
  PublicKeyCredentialCreationOptionsJSON,
  RegistrationResponseJSON,
  SimpleWebAuthnBrowser,
} from './types.js';

const sampleAuthOptions: PublicKeyCredentialRequestOptionsJSON = {
  challenge: 'challenge-bytes',
  rpId: 'app.greenput.com',
  userVerification: 'preferred',
};

const sampleRegOptions: PublicKeyCredentialCreationOptionsJSON = {
  challenge: 'challenge-bytes',
  rp: { id: 'app.greenput.com', name: 'GreenPut' },
  user: { id: 'u1', name: 'jane', displayName: 'Jane' },
  pubKeyCredParams: [{ type: 'public-key', alg: -7 }],
};

const sampleAuthResponse = {
  id: 'cred-id',
  rawId: 'cred-id',
  type: 'public-key',
  response: {
    clientDataJSON: 'x',
    authenticatorData: 'y',
    signature: 'z',
    userHandle: 'u',
  },
  clientExtensionResults: {},
} as unknown as AuthenticationResponseJSON;

const sampleRegResponse = {
  id: 'cred-id',
  rawId: 'cred-id',
  type: 'public-key',
  response: {
    clientDataJSON: 'x',
    attestationObject: 'y',
  },
  clientExtensionResults: {},
} as unknown as RegistrationResponseJSON;

const user = {
  id: 'user-1',
  email: 'jane@greenput.com',
  firstName: 'Jane',
  lastName: 'Doe',
  role: 'owner',
  workspaceId: 'ws-1',
};

function makeApi(routes: Record<string, () => Response | Promise<Response>>) {
  const calls: { url: string; init: RequestInit }[] = [];
  const fetchImpl = vi.fn(
    async (input: Request | string | URL, init: RequestInit = {}) => {
      const url = input instanceof Request ? input.url : String(input);
      calls.push({ url, init });
      const matched = Object.entries(routes).find(([path]) =>
        url.endsWith(path),
      );
      if (!matched) return new Response('not found', { status: 404 });
      return matched[1]();
    },
  );
  return {
    api: createApiClient({ baseUrl: 'https://api.test', fetch: fetchImpl }),
    fetchImpl,
    calls,
  };
}

function jsonResponse(body: unknown) {
  return new Response(JSON.stringify(body), {
    headers: { 'content-type': 'application/json' },
  });
}

function installAutofillPicker(
  get: (options: CredentialRequestOptions) => Promise<unknown>,
  check: () => Promise<boolean> = async () => true,
) {
  const field = document.createElement('input');
  field.setAttribute('autocomplete', 'username webauthn');
  document.body.append(field);
  vi.stubGlobal(
    'PublicKeyCredential',
    class {
      static isConditionalMediationAvailable = check;
    },
  );
  vi.stubGlobal('navigator', { credentials: { get } });
  return () => {
    field.remove();
    vi.unstubAllGlobals();
  };
}

const syntheticAssertion = () => ({
  id: 'fixture',
  rawId: new ArrayBuffer(1),
  type: 'public-key',
  response: {
    clientDataJSON: new ArrayBuffer(1),
    authenticatorData: new ArrayBuffer(1),
    signature: new ArrayBuffer(1),
  },
  getClientExtensionResults: () => ({}),
});

describe('createWebAuthnClient', () => {
  it('does not tell a shared RP to hide passkeys on a business-only miss or partial list', async () => {
    const unknown = vi.fn();
    const accepted = vi.fn();
    vi.stubGlobal('PublicKeyCredential', {
      signalUnknownCredential: unknown,
      signalAllAcceptedCredentials: accepted,
    });
    try {
      const rpId = 'greenput.com';
      const partial = {
        rpId,
        userId: 'dXNlcg',
        acceptedCredentialIds: ['cred-id'],
      };
      const { api } = makeApi({
        '/api/auth/webauthn/login/options': () =>
          jsonResponse({ data: { ...sampleAuthOptions, rpId } }),
        '/api/auth/webauthn/login/verify': vi
          .fn()
          .mockResolvedValueOnce(new Response('not found', { status: 404 }))
          .mockResolvedValueOnce(jsonResponse({ data: { user, ...partial } })),
        '/api/auth/webauthn/register/options': () =>
          jsonResponse({ data: sampleRegOptions }),
        '/api/auth/webauthn/register/verify': () =>
          jsonResponse({ data: { verified: true, ...partial } }),
      });
      const client = createWebAuthnClient({
        api,
        loadSimpleWebAuthn: async () => ({
          startAuthentication: async () => sampleAuthResponse,
          startRegistration: async () => sampleRegResponse,
        }),
      });
      await expect(client.authenticate()).rejects.toMatchObject({
        status: 404,
      });
      await expect(client.authenticate()).resolves.toEqual(user);
      await client.register();
      expect(unknown).not.toHaveBeenCalled();
      expect(accepted).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('does not invalidate a conditional registration on a lost verification response', async () => {
    const unknown = vi.fn();
    const accepted = vi.fn();
    vi.stubGlobal('PublicKeyCredential', {
      getClientCapabilities: async () => ({ conditionalCreate: true }),
      parseCreationOptionsFromJSON: () => ({ rp: { id: 'greenput.com' } }),
      signalUnknownCredential: unknown,
      signalAllAcceptedCredentials: accepted,
    });
    vi.stubGlobal('navigator', {
      credentials: {
        create: async () => ({ toJSON: () => sampleRegResponse }),
      },
    });
    try {
      const { api } = makeApi({
        '/api/auth/webauthn/register/options': () =>
          jsonResponse({ data: sampleRegOptions }),
        '/api/auth/webauthn/register/verify': vi
          .fn()
          .mockRejectedValueOnce(new Error('offline'))
          .mockResolvedValueOnce(
            jsonResponse({
              data: {
                verified: true,
                rpId: 'greenput.com',
                userId: 'dXNlcg',
                acceptedCredentialIds: [],
              },
            }),
          ),
      });
      const client = createWebAuthnClient({ api });
      await expect(client.registerConditional()).resolves.toBe(false);
      await expect(client.registerConditional()).resolves.toBe(true);
      expect(unknown).not.toHaveBeenCalled();
      expect(accepted).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('an explicit sign-in supersedes late autofill options before a browser prompt can open', async () => {
    let finish!: (res: Response) => void;
    const delayed = new Promise<Response>((resolve) => {
      finish = resolve;
    });
    const startAuthentication = vi.fn(async () => sampleAuthResponse);
    const { api, calls } = makeApi({
      '/api/auth/webauthn/login/options': vi
        .fn()
        .mockReturnValueOnce(delayed)
        .mockImplementation(() => jsonResponse({ data: sampleAuthOptions })),
      '/api/auth/webauthn/login/verify': () => jsonResponse({ data: { user } }),
    });
    const client = createWebAuthnClient({
      api,
      loadSimpleWebAuthn: async () => ({
        startAuthentication,
        startRegistration: vi.fn(),
      }),
    });
    const pending = client.authenticateConditional().catch((e) => e);
    await vi.waitFor(() => expect(calls).toHaveLength(1));
    await expect(client.authenticate()).resolves.toEqual(user);
    finish(jsonResponse({ data: sampleAuthOptions }));
    expect(await pending).toMatchObject({ name: 'AbortError' });
    expect(startAuthentication).toHaveBeenCalledTimes(1);
    expect(calls.filter((c) => c.url.endsWith('/verify'))).toHaveLength(1);
  });

  it('late autofill detection cannot replace the explicit browser picker', async () => {
    let finishCheck!: (available: boolean) => void;
    const check = vi.fn(
      () =>
        new Promise<boolean>((resolve) => {
          finishCheck = resolve;
        }),
    );
    let release!: () => void;
    const wait = new Promise<void>((resolve) => {
      release = resolve;
    });
    const get = vi.fn(
      async ({ signal, mediation }: CredentialRequestOptions) => {
        if (mediation === 'conditional')
          throw new Error('Late conditional picker');
        await wait;
        signal?.throwIfAborted();
        return syntheticAssertion();
      },
    );
    const restore = installAutofillPicker(get, check);
    try {
      const { api, calls } = makeApi({
        '/api/auth/webauthn/login/options': () =>
          jsonResponse({ data: sampleAuthOptions }),
        '/api/auth/webauthn/login/verify': () =>
          jsonResponse({ data: { user } }),
      });
      const client = createWebAuthnClient({ api });
      const background = client.authenticateConditional().catch((e) => e);
      await vi.waitFor(() => expect(check).toHaveBeenCalledOnce());
      const explicit = client.authenticate().catch((e) => e);
      await vi.waitFor(() => expect(get).toHaveBeenCalledOnce());
      finishCheck(true);
      const stopped = await background;
      release();
      const result = await explicit;
      expect(get.mock.calls[0]?.[0]?.signal?.aborted).toBe(false);
      expect(get).toHaveBeenCalledOnce();
      expect(stopped).toMatchObject({ name: 'AbortError' });
      expect(result).toEqual(user);
      expect(calls.filter((c) => c.url.endsWith('/verify'))).toHaveLength(1);
    } finally {
      release();
      restore();
    }
  });

  it('cancels an active browser picker and never submits a late assertion', async () => {
    let finish!: (value: unknown) => void;
    const get = vi.fn<(options: CredentialRequestOptions) => Promise<unknown>>(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    const restore = installAutofillPicker(get);
    try {
      const { api, calls } = makeApi({
        '/api/auth/webauthn/login/options': () =>
          jsonResponse({ data: sampleAuthOptions }),
        '/api/auth/webauthn/login/verify': () =>
          jsonResponse({ data: { user } }),
      });
      const client = createWebAuthnClient({ api });
      const pending = client.authenticateConditional().catch((e) => e);
      await vi.waitFor(() => expect(get).toHaveBeenCalledOnce());
      client.abortConditional();
      client.abortConditional();
      expect(get.mock.calls[0]?.[0].signal?.aborted).toBe(true);
      finish(syntheticAssertion());
      expect(await pending).toMatchObject({ name: 'AbortError' });
      expect(calls.map((c) => c.url)).toEqual([
        'https://api.test/api/auth/webauthn/login/options',
      ]);
    } finally {
      restore();
    }
  });

  it('requests the verification required by the server even on older preferred options', async () => {
    const startAuthentication = vi.fn(async () => sampleAuthResponse);
    const startRegistration = vi.fn();

    const { api, calls } = makeApi({
      '/api/auth/webauthn/login/options': () =>
        jsonResponse({ data: sampleAuthOptions }),
      '/api/auth/webauthn/login/verify': () => jsonResponse({ data: { user } }),
    });

    const client = createWebAuthnClient<typeof user>({
      api,
      loadSimpleWebAuthn: async (): Promise<SimpleWebAuthnBrowser> => ({
        startAuthentication,
        startRegistration,
      }),
    });

    const result = await client.authenticate();

    expect(result).toEqual(user);
    expect(startAuthentication).toHaveBeenCalledWith({
      optionsJSON: { ...sampleAuthOptions, userVerification: 'required' },
    });
    expect(calls.map((c) => c.url)).toEqual([
      'https://api.test/api/auth/webauthn/login/options',
      'https://api.test/api/auth/webauthn/login/verify',
    ]);
  });

  it.each([true, false])(
    'uses conditional mediation and verifies one assertion (native JSON: %s)',
    async (nativeJson) => {
      const get = vi.fn(async () =>
        nativeJson
          ? { toJSON: () => sampleAuthResponse }
          : syntheticAssertion(),
      );
      const restore = installAutofillPicker(get);
      try {
        const { api, calls } = makeApi({
          '/api/auth/webauthn/login/options': () =>
            jsonResponse({ data: sampleAuthOptions }),
          '/api/auth/webauthn/login/verify': () =>
            jsonResponse({ data: { user } }),
        });
        const client = createWebAuthnClient({ api });
        await expect(client.authenticateConditional()).resolves.toEqual(user);
        expect(get).toHaveBeenCalledWith(
          expect.objectContaining({
            mediation: 'conditional',
            publicKey: expect.objectContaining({
              rpId: sampleAuthOptions.rpId,
              userVerification: 'required',
              allowCredentials: [],
            }),
          }),
        );
        const body = JSON.parse(String(calls[1]?.init.body));
        expect(body).toEqual(
          nativeJson
            ? sampleAuthResponse
            : {
                id: 'fixture',
                rawId: 'AA',
                type: 'public-key',
                response: {
                  clientDataJSON: 'AA',
                  authenticatorData: 'AA',
                  signature: 'AA',
                },
                clientExtensionResults: {},
              },
        );
      } finally {
        restore();
      }
    },
  );

  it('register() POSTs the attestation response', async () => {
    const startRegistration = vi.fn(async () => sampleRegResponse);

    const { api, calls } = makeApi({
      '/api/auth/webauthn/register/options': () =>
        jsonResponse({ data: sampleRegOptions }),
      '/api/auth/webauthn/register/verify': () =>
        new Response(null, { status: 204 }),
    });

    const client = createWebAuthnClient({
      api,
      loadSimpleWebAuthn: async () => ({
        startAuthentication: vi.fn(),
        startRegistration,
      }),
    });

    await client.register();

    expect(startRegistration).toHaveBeenCalledWith({
      optionsJSON: sampleRegOptions,
    });
    expect(calls.map((c) => c.url)).toEqual([
      'https://api.test/api/auth/webauthn/register/options',
      'https://api.test/api/auth/webauthn/register/verify',
    ]);
  });

  it('abortConditional cancels in-flight conditional auth', () => {
    const { api } = makeApi({});
    const client = createWebAuthnClient({
      api,
      loadSimpleWebAuthn: async () => ({
        startAuthentication: vi.fn(),
        startRegistration: vi.fn(),
      }),
    });
    expect(() => client.abortConditional()).not.toThrow();
    expect(() => client.abortConditional()).not.toThrow();
  });
});
