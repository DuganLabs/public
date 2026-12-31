/**
 * Unit & component tests for:
 *  - RFC 9562 monotonic UUIDv7 generation
 *  - Local-first CommsSyncEngine (outbox, Background Sync `drain-outbox`,
 *    `window` `online` fallback, `GET /api/comms/sync?after=...` delta replay)
 *  - Multi-tab leader election (`TabCoordinator` with Web Locks & BroadcastChannel)
 *  - WebAuthn Signal API helpers & Conditional Create
 *  - `<gp-phone-verify>` compliance Web Component (unchecked-by-default SMS OTP
 *    checkbox separate from Terms, `/privacy` + `/terms` links, single numeric OTP)
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  CommsSyncEngine,
  DRAIN_OUTBOX_SYNC_TAG,
  generateUuidV7,
  isUuidV7,
  MemoryCommsStore,
  TabCoordinator,
  type CommsEvent,
} from '@greenput/shared/comms';
import {
  isValidBase64Url,
  signalAllAcceptedCredentials,
  signalCurrentUserDetails,
  signalUnknownCredential,
} from '@basenative/auth-webauthn';
import { createApiClient } from '@basenative/fetch';
import { normalizeUsMobile } from '@greenput/shared/utils';
import {
  registerPhoneVerifyElement,
  type GpPhoneVerifyElement,
} from '../components/gp-phone-verify.js';

describe('UUIDv7 monotonic generator', () => {
  it('generates valid RFC 9562 UUIDv7 strings in strict lexicographic order', () => {
    const ids: string[] = [];
    for (let i = 0; i < 20; i++) {
      ids.push(generateUuidV7(1_730_000_000_000));
    }
    for (const id of ids) {
      expect(isUuidV7(id)).toBe(true);
    }
    const sorted = [...ids].sort();
    expect(ids).toEqual(sorted);
    expect(new Set(ids).size).toBe(20);
  });
});

describe('CommsSyncEngine (offline outbox, Background Sync & online fallback)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('queues offline sends in outbox, registers drain-outbox sync, and drains on online event', async () => {
    const store = new MemoryCommsStore();
    const registeredTags: string[] = [];
    const postedClientIds: string[] = [];
    let seqCounter = 0;

    const fakeFetch: typeof fetch = vi.fn(async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('/api/comms/sync')) {
        return new Response(
          JSON.stringify({ data: { events: [], latestSeq: seqCounter } }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.includes('/api/comms/events') && init?.method === 'POST') {
        const body = JSON.parse(String(init.body)) as {
          roomId: string;
          clientId: string;
          payload: string;
        };
        postedClientIds.push(body.clientId);
        seqCounter += 1;
        const ev: CommsEvent = {
          id: `ev-${seqCounter}`,
          roomId: body.roomId,
          seq: seqCounter,
          clientId: body.clientId,
          senderId: 'u1',
          senderName: 'Alice',
          eventType: 'message',
          payload: body.payload,
          createdAt: new Date().toISOString(),
        };
        return new Response(
          JSON.stringify({ data: { event: ev, latestSeq: seqCounter } }),
          { status: 201, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response(JSON.stringify({ data: {} }), { status: 200 });
    });

    const receivedBatches: CommsEvent[][] = [];
    const engine = new CommsSyncEngine({
      apiBaseUrl: 'https://api.greenput.com',
      roomId: 'room-offline',
      userId: 'u1',
      userName: 'Alice',
      store,
      fetchFn: fakeFetch,
      onEvents: (evs) => receivedBatches.push([...evs]),
      getServiceWorkerReady: async () =>
        ({
          sync: {
            register: async (tag: string) => {
              registeredTags.push(tag);
            },
          },
        }) as unknown as ServiceWorkerRegistration,
    });

    await engine.start();

    // Simulate offline state
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    const queued = await engine.enqueueMessage('Queued while offline');
    expect(isUuidV7(queued.clientId)).toBe(true);
    // A durable write can complete before serviceWorker.ready resolves.
    await vi.waitFor(() =>
      expect(registeredTags).toContain(DRAIN_OUTBOX_SYNC_TAG),
    );
    expect(await store.listOutbox('room-offline')).toHaveLength(1);

    // Simulate network coming back online (Safari/Firefox fallback)
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
    window.dispatchEvent(new Event('online'));
    await vi.waitFor(async () =>
      expect(await store.listOutbox('room-offline')).toHaveLength(0),
    );

    expect(postedClientIds).toEqual([queued.clientId]);
    expect(await store.getLastSeenSeq('room-offline')).toBe(1);
    const stored = await store.getAllRoomEvents('room-offline');
    expect(stored).toHaveLength(1);
    expect(stored[0]?.payload).toBe('Queued while offline');

    engine.dispose();
  });

  it('replays missed events in order via GET /api/comms/sync?after={lastSeenSeq}', async () => {
    const store = new MemoryCommsStore();
    // Neither an out-of-order room event nor another user advances this replay.
    const scope = 'sync:/api/comms:u1:room-delta';
    await store.setLastSeenSeq('room-delta', 9);
    await store.setLastSeenSeq('sync:/api/comms:u2:room-delta', 11);
    await store.setLastSeenSeq(scope, 5);

    const requestedUrls: string[] = [];
    const fakeFetch: typeof fetch = vi.fn(async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      requestedUrls.push(url);
      if (url.includes('/api/comms/sync')) {
        return new Response(
          JSON.stringify({
            data: {
              events: [
                {
                  id: 'e6',
                  roomId: 'room-delta',
                  seq: 6,
                  clientId: generateUuidV7(),
                  senderId: 'u2',
                  senderName: 'Bob',
                  eventType: 'message',
                  payload: 'Missed #6',
                  createdAt: new Date().toISOString(),
                },
                {
                  id: 'e7',
                  roomId: 'room-delta',
                  seq: 7,
                  clientId: generateUuidV7(),
                  senderId: 'u2',
                  senderName: 'Bob',
                  eventType: 'message',
                  payload: 'Missed #7',
                  createdAt: new Date().toISOString(),
                },
              ],
              latestSeq: 7,
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response(JSON.stringify({ data: {} }), { status: 200 });
    });

    const engine = new CommsSyncEngine({
      apiBaseUrl: 'https://api.greenput.com',
      roomId: 'room-delta',
      userId: 'u1',
      userName: 'Alice',
      store,
      fetchFn: fakeFetch,
    });

    const caught = await engine.catchUp();
    expect(caught.map((e) => e.seq)).toEqual([6, 7]);
    expect(requestedUrls.some((u) => u.includes('after=5'))).toBe(true);
    expect(await store.getLastSeenSeq(scope)).toBe(7);
    expect(await store.getLastSeenSeq('sync:/api/comms:u2:room-delta')).toBe(
      11,
    );

    engine.dispose();
  });
});

describe('TabCoordinator (Web Locks + BroadcastChannel)', () => {
  it('elects a single leader and promotes follower when leader disposes', async () => {
    const waitQueue: Array<() => void> = [];
    let locked = false;
    const fakeLocks = {
      request: async (
        _name: string,
        _opts: LockOptions,
        cb: (lock: Lock | null) => Promise<void>,
      ) => {
        if (locked) {
          await new Promise<void>((resolve) => waitQueue.push(resolve));
        }
        locked = true;
        try {
          await cb({ name: 'gp', mode: 'exclusive' });
        } finally {
          locked = false;
          const next = waitQueue.shift();
          next?.();
        }
      },
    } as unknown as LockManager;

    let tab1Leader = false;
    let tab2Leader = false;
    const tab1 = new TabCoordinator({
      locks: fakeLocks,
      onBecomeLeader: () => {
        tab1Leader = true;
      },
      onMessage: () => undefined,
    });
    const tab2 = new TabCoordinator({
      locks: fakeLocks,
      onBecomeLeader: () => {
        tab2Leader = true;
      },
      onMessage: () => undefined,
    });

    tab1.start();
    tab2.start();
    await new Promise((r) => setTimeout(r, 10));
    expect(tab1Leader).toBe(true);
    expect(tab2Leader).toBe(false);

    // Closing tab1 releases the Web Lock -> tab2 becomes leader
    tab1.dispose();
    await new Promise((r) => setTimeout(r, 10));
    expect(tab2Leader).toBe(true);

    tab2.dispose();
  });
});

describe('WebAuthn Signal API helpers', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('validates unpadded Base64URL strings strictly', () => {
    expect(isValidBase64Url('abcDEF123_-')).toBe(true);
    expect(isValidBase64Url('')).toBe(false);
    expect(isValidBase64Url('a')).toBe(false); // length % 4 === 1
    expect(isValidBase64Url('abc=')).toBe(false); // padded
    expect(isValidBase64Url('abc+def')).toBe(false); // non-url-safe
  });

  it('invokes feature-detected Signal APIs and logs errors via console.warn', async () => {
    const unknownSpy = vi.fn().mockResolvedValue(undefined);
    const allAcceptedSpy = vi.fn().mockResolvedValue(undefined);
    const userDetailsSpy = vi
      .fn()
      .mockRejectedValue(new Error('not supported'));
    const warnSpy = vi
      .spyOn(console, 'warn')
      .mockImplementation(() => undefined);

    const originalPkc = globalThis.PublicKeyCredential;
    (globalThis as unknown as Record<string, unknown>)['PublicKeyCredential'] =
      {
        signalUnknownCredential: unknownSpy,
        signalAllAcceptedCredentials: allAcceptedSpy,
        signalCurrentUserDetails: userDetailsSpy,
      };

    try {
      expect(await signalUnknownCredential('greenput.com', 'cred_12345')).toBe(
        true,
      );
      expect(unknownSpy).toHaveBeenCalledWith({
        rpId: 'greenput.com',
        credentialId: 'cred_12345',
      });

      expect(
        await signalAllAcceptedCredentials('greenput.com', 'dXNlcg', [
          'cred_12345',
          'bad=id',
        ]),
      ).toBe(true);
      expect(allAcceptedSpy).toHaveBeenCalledWith({
        rpId: 'greenput.com',
        userId: 'dXNlcg',
        allAcceptedCredentialIds: ['cred_12345'],
      });

      expect(
        await signalCurrentUserDetails(
          'greenput.com',
          'dXNlcg',
          'alice@greenput.com',
          'Alice Spark',
        ),
      ).toBe(false);
      expect(warnSpy).toHaveBeenCalled();
    } finally {
      (globalThis as unknown as Record<string, unknown>)[
        'PublicKeyCredential'
      ] = originalPkc;
    }
  });
});

describe('<gp-phone-verify> compliance & SMS OTP component', () => {
  beforeEach(() => {
    registerPhoneVerifyElement();
  });

  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('normalizes valid U.S. mobile numbers and rejects invalid ones', () => {
    expect(normalizeUsMobile('(949) 555-0199')).toBe('+19495550199');
    expect(normalizeUsMobile('1-949-555-0199')).toBe('+19495550199');
    expect(normalizeUsMobile('123')).toBeNull();
  });

  it('renders unchecked-by-default SMS OTP checkbox separate from Terms with /privacy & /terms links', async () => {
    const fakeFetch: typeof fetch = vi.fn(async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.endsWith('/api/auth/otp/verify/start')) {
        return new Response(
          JSON.stringify({
            data: { status: 'pending', phone: '••• ••• 0199' },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.endsWith('/api/auth/otp/verify/check')) {
        expect(JSON.parse(String(init?.body))).toMatchObject({
          phone: '+19495550199',
        });
        return new Response(
          JSON.stringify({
            data: {
              verified: true,
              phone: '+19495550199',
              verifiedAt: '2026-11-28T18:00:00Z',
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response('{}', { status: 404 });
    });

    const el = document.createElement(
      'gp-phone-verify',
    ) as GpPhoneVerifyElement;
    el.api = createApiClient({
      baseUrl: 'https://api.greenput.com',
      fetch: fakeFetch,
    });
    document.body.append(el);

    const termsBox = el.querySelector(
      '[data-testid="onboarding-terms-checkbox"]',
    ) as HTMLInputElement;
    const smsBox = el.querySelector(
      '[data-testid="onboarding-sms-otp-consent"]',
    ) as HTMLInputElement;
    const phoneInput = el.querySelector(
      '[data-testid="onboarding-verify-phone"]',
    ) as HTMLInputElement;
    const sendBtn = el.querySelector(
      '[data-testid="onboarding-send-otp"]',
    ) as HTMLButtonElement;

    // Both checkboxes exist separately and are UNCHECKED by default
    expect(termsBox).not.toBeNull();
    expect(smsBox).not.toBeNull();
    expect(termsBox).not.toBe(smsBox);
    expect(termsBox.checked).toBe(false);
    expect(smsBox.checked).toBe(false);

    // Links to /privacy and /terms exist inside the SMS consent copy
    const hrefs = [...el.querySelectorAll('a')].map((a) =>
      a.getAttribute('href'),
    );
    expect(hrefs.some((h) => h?.includes('/privacy'))).toBe(true);
    expect(hrefs.some((h) => h?.includes('/terms'))).toBe(true);

    // Entering phone alone leaves Send disabled until SMS OTP consent is checked
    phoneInput.value = '(949) 555-0199';
    phoneInput.dispatchEvent(new Event('input', { bubbles: true }));
    expect(sendBtn.disabled).toBe(true);

    // Checking SMS OTP consent enables Send
    smsBox.checked = true;
    smsBox.dispatchEvent(new Event('change', { bubbles: true }));
    expect(sendBtn.disabled).toBe(false);

    // Submit start -> transitions to single numeric OTP input
    el.querySelector('[data-testid="phone-verify-start-form"]')?.dispatchEvent(
      new Event('submit', { cancelable: true }),
    );
    await new Promise((r) => setTimeout(r, 20));

    const otpInput = el.querySelector(
      '[data-testid="onboarding-otp-code"]',
    ) as HTMLInputElement;
    expect(otpInput.type).toBe('text');
    expect(otpInput.inputMode).toBe('numeric');
    expect(otpInput.autocomplete).toBe('one-time-code');
    expect(otpInput.getAttribute('aria-describedby')).toBe(
      'gp-otp-format-hint',
    );

    let verifiedEventFired = false;
    el.addEventListener('gp-phone-verified', () => {
      verifiedEventFired = true;
    });

    otpInput.value = '482910';
    otpInput.dispatchEvent(new Event('input', { bubbles: true }));
    el.querySelector('[data-testid="phone-verify-check-form"]')?.dispatchEvent(
      new Event('submit', { cancelable: true }),
    );
    await new Promise((r) => setTimeout(r, 20));

    expect(verifiedEventFired).toBe(true);
  });
});
