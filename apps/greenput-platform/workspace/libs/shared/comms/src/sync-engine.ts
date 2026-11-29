/**
 * Local-first offline sync engine unifying:
 *  - IndexedDB (`events`, `outbox` with UUIDv7 keys, `meta` `lastSeenSeq` cursors)
 *  - Multi-tab coordination (`BroadcastChannel` + Web Locks API)
 *  - Offline outbound queueing + Background Sync (`drain-outbox`) with
 *    `window` `online` event listener fallback for Safari & Firefox
 *  - Offline inbound catch-up (`GET /api/comms/sync?after={lastSeenSeq}`)
 *  - VAPID Web Push subscription management (Declarative Web Push + SW fallback)
 */

import { createCommsStore, type CommsStore } from './idb-store.js';
import { TabCoordinator, type TabBusMessage } from './tab-coordinator.js';
import {
  CommsRtcTransport,
  type PeerMessage,
  type RtcTransportStatus,
} from './rtc-transport.js';
import { generateUuidV7 } from './uuidv7.js';
import type { CommsEvent, OutboxItem, SyncDeltaResponse } from './types.js';

export const DRAIN_OUTBOX_SYNC_TAG = 'drain-outbox';

export interface CommsEngineStatus {
  readonly wsConnected: boolean;
  readonly p2pPeers: number;
  readonly isLeader: boolean;
  readonly outboxCount: number;
}

interface SyncRegistration extends ServiceWorkerRegistration {
  readonly sync?: {
    register(tag: string): Promise<void>;
  };
}

export interface CommsSyncEngineOptions {
  readonly apiBaseUrl: string;
  /** REST prefix for sync/events/ack endpoints. Defaults to `/api/comms`. */
  readonly commsApiPrefix?: string;
  readonly roomId: string;
  readonly userId: string;
  readonly userName: string;
  readonly store?: CommsStore;
  readonly fetchFn?: typeof fetch;
  readonly wsUrl?: string;
  readonly onEvents?: (events: readonly CommsEvent[]) => void;
  readonly onPeerMessage?: (message: PeerMessage) => void;
  readonly onPresence?: (
    participants: ReadonlyArray<{
      readonly userId: string;
      readonly name: string;
    }>,
  ) => void;
  readonly onStatusChange?: (status: CommsEngineStatus) => void;
  readonly onRawWsMessage?: (frame: Record<string, unknown>) => void;
  readonly onOutboxChange?: (items: readonly OutboxItem[]) => void;
  readonly getServiceWorkerReady?: () => Promise<ServiceWorkerRegistration | null>;
}

function base64UrlToUint8Array(base64Url: string): Uint8Array {
  const padded = base64Url.replace(/-/g, '+').replace(/_/g, '/');
  const pad = (4 - (padded.length % 4)) % 4;
  const binary = atob(padded + '='.repeat(pad));
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

export class CommsSyncEngine {
  readonly store: CommsStore;
  private readonly options: CommsSyncEngineOptions;
  private readonly apiPrefix: string;
  private readonly fetchFn: typeof fetch;
  private readonly coordinator: TabCoordinator;
  private transport: CommsRtcTransport | null = null;
  private onlineListener: (() => void) | null = null;
  private swMessageListener: ((ev: MessageEvent) => void) | null = null;
  private transportStatus: RtcTransportStatus = {
    wsConnected: false,
    p2pPeers: 0,
    peerIds: [],
  };
  private outboxCount = 0;
  private disposed = false;

  constructor(options: CommsSyncEngineOptions) {
    this.options = options;
    this.apiPrefix = (options.commsApiPrefix ?? '/api/comms').replace(
      /\/+$/,
      '',
    );
    this.store = options.store ?? createCommsStore();
    this.fetchFn = options.fetchFn ?? ((input, init) => fetch(input, init));

    this.coordinator = new TabCoordinator({
      channelName: `greenput-comms:${options.roomId}`,
      lockName: `greenput-comms-leader:${options.roomId}`,
      onBecomeLeader: () => {
        this.connectTransport();
        this.emitStatus();
        void this.catchUp();
        void this.drainOutbox();
      },
      onLoseLeadership: () => {
        this.transport?.dispose();
        this.transport = null;
        this.transportStatus = { wsConnected: false, p2pPeers: 0, peerIds: [] };
        this.emitStatus();
      },
      onMessage: (msg) => {
        void this.handleTabMessage(msg);
      },
    });
  }

  get isLeader(): boolean {
    return this.coordinator.isLeader;
  }

  getStatus(): CommsEngineStatus {
    return {
      wsConnected: this.transportStatus.wsConnected,
      p2pPeers: this.transportStatus.p2pPeers,
      isLeader: this.coordinator.isLeader,
      outboxCount: this.outboxCount,
    };
  }

  sendCustomWsFrame(payload: Record<string, unknown>): boolean {
    return this.transport?.sendCustomFrame(payload) ?? false;
  }

  private emitStatus(): void {
    this.options.onStatusChange?.(this.getStatus());
  }

  private endpoint(path: string): string {
    const base = this.options.apiBaseUrl.replace(/\/+$/, '');
    return `${base}${this.apiPrefix}${path}`;
  }

  async start(): Promise<void> {
    if (this.disposed) return;

    // 1. Hydrate local events from IndexedDB immediately (local-first).
    const cached = await this.store.getAllRoomEvents(this.options.roomId);
    if (cached.length > 0) {
      this.options.onEvents?.(cached);
    }

    // 2. Start multi-tab leader election & BroadcastChannel bus.
    this.coordinator.start();

    // 3. Always execute delta catch-up on app load.
    await this.catchUp();

    // 4. Register `online` fallback for Safari/Firefox where Background Sync
    //    is unavailable — drains outbox and replays missed events on reconnect.
    if (typeof window !== 'undefined') {
      this.onlineListener = () => {
        void this.drainOutbox();
        void this.catchUp();
      };
      window.addEventListener('online', this.onlineListener);
    }

    // 5. Listen for Service Worker wake/sync messages to run delta catch-up.
    if (
      typeof navigator !== 'undefined' &&
      'serviceWorker' in navigator &&
      navigator.serviceWorker
    ) {
      this.swMessageListener = (ev: MessageEvent) => {
        const data = ev.data as { type?: string; roomId?: string } | undefined;
        if (
          data?.type === 'COMMS_WAKE_SYNC' ||
          data?.type === 'COMMS_OUTBOX_DRAINED'
        ) {
          void this.catchUp();
          void this.notifyOutboxListeners();
        }
      };
      navigator.serviceWorker.addEventListener(
        'message',
        this.swMessageListener,
      );
    }
  }

  /**
   * Queue a message locally in IndexedDB `outbox` with a monotonic UUIDv7
   * client idempotency key, then attempt live send or register Background Sync
   * (`drain-outbox`) with `window` `online` fallback.
   */
  async enqueueMessage(payload: string): Promise<OutboxItem> {
    const item: OutboxItem = {
      clientId: generateUuidV7(),
      roomId: this.options.roomId,
      eventType: 'message',
      payload,
      createdAt: new Date().toISOString(),
      attempts: 0,
    };

    await this.store.enqueueOutbox(item);
    await this.notifyOutboxListeners();

    const isOffline =
      typeof navigator !== 'undefined' && navigator.onLine === false;

    if (isOffline) {
      await this.registerBackgroundSync();
      return item;
    }

    if (this.coordinator.isLeader) {
      if (this.transport?.isConnected) {
        this.transport.sendMessage(item.clientId, item.payload);
      } else {
        await this.drainOutbox();
      }
    } else {
      // Forward to leader tab; fall back to HTTP drain if leader doesn't ack.
      this.coordinator.broadcast({
        kind: 'outbound-send',
        fromTabId: this.coordinator.tabId,
        roomId: item.roomId,
        clientId: item.clientId,
        payload: item.payload,
      });
    }

    return item;
  }

  /**
   * Drain all queued IndexedDB `outbox` items idempotently to `POST /api/comms/events`.
   * On network failure, keeps the item in `outbox` and registers Background Sync.
   */
  async drainOutbox(): Promise<number> {
    const pending = await this.store.listOutbox(this.options.roomId);
    let sent = 0;

    for (const item of pending) {
      try {
        const res = await this.fetchFn(this.endpoint('/events'), {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            roomId: item.roomId,
            clientId: item.clientId,
            eventType: item.eventType,
            payload: item.payload,
          }),
        });

        if (!res.ok) {
          await this.store.incrementOutboxAttempt(item.clientId);
          await this.registerBackgroundSync();
          continue;
        }

        const body = (await res.json()) as {
          data?: { event?: CommsEvent };
        };
        if (body.data?.event) {
          await this.ingestEvents([body.data.event]);
        } else {
          await this.store.removeOutbox(item.clientId);
        }
        sent += 1;
      } catch {
        await this.store.incrementOutboxAttempt(item.clientId);
        await this.registerBackgroundSync();
      }
    }

    await this.notifyOutboxListeners();
    return sent;
  }

  /**
   * Execute `GET /api/comms/sync?after={lastSeenSeq}&roomId={roomId}` to replay
   * all missed events in monotonic `seq` order and advance the `meta` cursor.
   */
  async catchUp(): Promise<CommsEvent[]> {
    const lastSeenSeq = await this.store.getLastSeenSeq(this.options.roomId);
    const rawEndpoint = this.endpoint('/sync');
    const url = /^https?:\/\//i.test(rawEndpoint)
      ? new URL(rawEndpoint)
      : new URL(
          rawEndpoint,
          typeof window !== 'undefined'
            ? window.location.origin
            : 'http://localhost',
        );
    url.searchParams.set('after', String(lastSeenSeq));
    url.searchParams.set('roomId', this.options.roomId);
    const requestUrl = /^https?:\/\//i.test(rawEndpoint)
      ? url.toString()
      : `${url.pathname}${url.search}`;

    try {
      const res = await this.fetchFn(requestUrl, {
        method: 'GET',
        credentials: 'include',
      });
      if (!res.ok) return [];

      const body = (await res.json()) as { data?: SyncDeltaResponse };
      const events = body.data?.events ?? [];
      if (events.length > 0) {
        await this.ingestEvents(events);
        const latest = events[events.length - 1];
        if (latest) {
          await this.acknowledge(latest.seq);
        }
      }
      return [...events];
    } catch {
      return [];
    }
  }

  /** Persist `user.lastAckedSeq` to the server so unread digests stay accurate. */
  async acknowledge(seq: number): Promise<void> {
    if (seq <= 0) return;
    if (this.transport?.isConnected) {
      this.transport.sendAck(seq);
      return;
    }
    try {
      await this.fetchFn(this.endpoint('/ack'), {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ roomId: this.options.roomId, seq }),
      });
    } catch {
      // Will retry on next catchUp
    }
  }

  /**
   * Register Service Worker Background Sync (`drain-outbox`) when supported;
   * browsers without Background Sync (Safari/Firefox) rely on the `online` listener.
   */
  async registerBackgroundSync(): Promise<boolean> {
    const reg = await this.resolveSwRegistration();
    if (!reg) return false;
    const syncReg = reg as SyncRegistration;
    if (!syncReg.sync || typeof syncReg.sync.register !== 'function') {
      return false;
    }
    try {
      await syncReg.sync.register(DRAIN_OUTBOX_SYNC_TAG);
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Subscribe the current browser to VAPID Web Push (Declarative Web Push when
   * supported by the browser, plus standard Service Worker `push` fallback).
   */
  async subscribeWebPush(vapidPublicKey: string): Promise<boolean> {
    const reg = await this.resolveSwRegistration();
    if (!reg || !reg.pushManager) return false;

    const existing = await reg.pushManager.getSubscription();
    const subscription =
      existing ??
      (await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: base64UrlToUint8Array(
          vapidPublicKey,
        ) as BufferSource,
      }));

    const subJson = subscription.toJSON();
    if (
      !subJson.endpoint ||
      !subJson.keys?.['p256dh'] ||
      !subJson.keys?.['auth']
    ) {
      return false;
    }

    const declarativeSupported =
      typeof window !== 'undefined' && 'pushManager' in window;

    const res = await this.fetchFn(
      `${this.options.apiBaseUrl}/api/comms/push/subscribe`,
      {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          endpoint: subJson.endpoint,
          keys: {
            p256dh: subJson.keys['p256dh'],
            auth: subJson.keys['auth'],
          },
          declarativeSupported,
        }),
      },
    );
    return res.ok;
  }

  private connectTransport(): void {
    if (!this.options.wsUrl || this.disposed) return;
    if (this.transport) return;

    this.transport = new CommsRtcTransport({
      wsUrl: this.options.wsUrl,
      roomId: this.options.roomId,
      userId: this.options.userId,
      userName: this.options.userName,
      onEvent: (event) => {
        void this.ingestEvents([event]);
      },
      onPeerMessage: (msg) => {
        this.options.onPeerMessage?.(msg);
      },
      onPresence: (participants) => {
        this.options.onPresence?.(participants);
      },
      onRawMessage: (frame) => {
        this.options.onRawWsMessage?.(frame);
      },
      onConnectionChange: (isUp) => {
        if (isUp) {
          void this.drainOutbox();
          void this.catchUp();
        }
      },
      onTransportChange: (status) => {
        this.transportStatus = status;
        this.emitStatus();
      },
    });
    this.transport.connect();
  }

  private async ingestEvents(events: readonly CommsEvent[]): Promise<void> {
    if (events.length === 0) return;
    await this.store.putEvents(events);
    this.coordinator.broadcast({ kind: 'events-received', events });
    const all = await this.store.getAllRoomEvents(this.options.roomId);
    this.options.onEvents?.(all);
    await this.notifyOutboxListeners();
  }

  private async handleTabMessage(msg: TabBusMessage): Promise<void> {
    switch (msg.kind) {
      case 'events-received': {
        await this.store.putEvents(msg.events);
        const all = await this.store.getAllRoomEvents(this.options.roomId);
        this.options.onEvents?.(all);
        await this.notifyOutboxListeners();
        break;
      }
      case 'outbound-send': {
        if (this.coordinator.isLeader && msg.roomId === this.options.roomId) {
          if (this.transport?.isConnected) {
            this.transport.sendMessage(msg.clientId, msg.payload);
          } else {
            void this.drainOutbox();
          }
        }
        break;
      }
      case 'ack-seq': {
        if (this.coordinator.isLeader && msg.roomId === this.options.roomId) {
          void this.acknowledge(msg.seq);
        }
        break;
      }
      case 'sync-requested': {
        if (!msg.roomId || msg.roomId === this.options.roomId) {
          void this.catchUp();
        }
        break;
      }
      default:
        break;
    }
  }

  private async notifyOutboxListeners(): Promise<void> {
    const pending = await this.store.listOutbox(this.options.roomId);
    this.outboxCount = pending.length;
    this.emitStatus();
    this.options.onOutboxChange?.(pending);
  }

  private async resolveSwRegistration(): Promise<ServiceWorkerRegistration | null> {
    if (this.options.getServiceWorkerReady) {
      return this.options.getServiceWorkerReady();
    }
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
      return null;
    }
    try {
      return await navigator.serviceWorker.ready;
    } catch {
      return null;
    }
  }

  dispose(): void {
    this.disposed = true;
    this.transport?.dispose();
    this.transport = null;
    this.coordinator.dispose();
    if (this.onlineListener && typeof window !== 'undefined') {
      window.removeEventListener('online', this.onlineListener);
      this.onlineListener = null;
    }
    if (
      this.swMessageListener &&
      typeof navigator !== 'undefined' &&
      'serviceWorker' in navigator &&
      navigator.serviceWorker
    ) {
      navigator.serviceWorker.removeEventListener(
        'message',
        this.swMessageListener,
      );
      this.swMessageListener = null;
    }
    this.store.close();
  }
}
