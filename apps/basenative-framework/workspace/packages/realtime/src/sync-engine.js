/**
 * Local-first offline sync engine unifying:
 *  - IndexedDB (`events`, `outbox` with UUIDv7 keys, `meta` `lastSeenSeq`)
 *  - Multi-tab leadership (`BroadcastChannel` + Web Locks API)
 *  - WebRTC `RTCDataChannel` P2P + WebSocket signaling (`RtcDataChannelTransport`)
 *  - Offline outbox draining via Background Sync (`drain-outbox`) + `online` fallback
 *  - Delta catch-up (`GET .../sync?after={lastSeenSeq}`)
 *  - VAPID Web Push subscription (Declarative Web Push + Service Worker fallback)
 */

import { createCommsStore } from './idb-store.js';
import { TabCoordinator } from './tab-coordinator.js';
import { RtcDataChannelTransport } from './rtc-transport.js';
import { generateUuidV7 } from './uuidv7.js';

export const DRAIN_OUTBOX_SYNC_TAG = 'drain-outbox';

function base64UrlToUint8Array(base64Url) {
  const padded = base64Url.replace(/-/g, '+').replace(/_/g, '/');
  const pad = (4 - (padded.length % 4)) % 4;
  const binary = atob(padded + '='.repeat(pad));
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

export class LocalFirstSyncEngine {
  constructor(options) {
    this.options = options;
    this.apiPrefix = (options.commsApiPrefix ?? '/api/comms').replace(
      /\/+$/,
      '',
    );
    this.store = options.store ?? createCommsStore(options.dbName);
    this.fetchFn = options.fetchFn ?? ((input, init) => fetch(input, init));
    this.transport = null;
    this.onlineListener = null;
    this.swMessageListener = null;
    this.transportStatus = { wsConnected: false, p2pPeers: 0, peerIds: [] };
    this.outboxCount = 0;
    this.disposed = false;

    this.coordinator = new TabCoordinator({
      channelName:
        options.channelName ?? `basenative-comms:${options.roomId}`,
      lockName: options.lockName ?? `basenative-comms-leader:${options.roomId}`,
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

  get isLeader() {
    return this.coordinator.isLeader;
  }

  getStatus() {
    return {
      wsConnected: this.transportStatus.wsConnected,
      p2pPeers: this.transportStatus.p2pPeers,
      isLeader: this.coordinator.isLeader,
      outboxCount: this.outboxCount,
    };
  }

  sendCustomWsFrame(payload) {
    return this.transport?.sendCustomFrame(payload) ?? false;
  }

  emitStatus() {
    this.options.onStatusChange?.(this.getStatus());
  }

  endpoint(path) {
    const base = (this.options.apiBaseUrl ?? '').replace(/\/+$/, '');
    return `${base}${this.apiPrefix}${path}`;
  }

  async start() {
    if (this.disposed) return;

    const cached = await this.store.getAllRoomEvents(this.options.roomId);
    if (cached.length > 0) {
      this.options.onEvents?.(cached);
    }

    this.coordinator.start();
    await this.catchUp();

    if (typeof window !== 'undefined') {
      this.onlineListener = () => {
        void this.drainOutbox();
        void this.catchUp();
      };
      window.addEventListener('online', this.onlineListener);
    }

    if (
      typeof navigator !== 'undefined' &&
      'serviceWorker' in navigator &&
      navigator.serviceWorker
    ) {
      this.swMessageListener = (ev) => {
        const data = ev.data;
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

  async enqueueMessage(payload) {
    const item = {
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

  async drainOutbox() {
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

        const body = await res.json();
        if (body?.data?.event) {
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

  async catchUp() {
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

      const body = await res.json();
      const events = body?.data?.events ?? [];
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

  async acknowledge(seq) {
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
      // Retry on next catchUp
    }
  }

  async registerBackgroundSync() {
    const reg = await this.resolveSwRegistration();
    if (!reg || !reg.sync || typeof reg.sync.register !== 'function') {
      return false;
    }
    try {
      await reg.sync.register(DRAIN_OUTBOX_SYNC_TAG);
      return true;
    } catch {
      return false;
    }
  }

  async subscribeWebPush(vapidPublicKey) {
    const reg = await this.resolveSwRegistration();
    if (!reg || !reg.pushManager) return false;

    const existing = await reg.pushManager.getSubscription();
    const subscription =
      existing ??
      (await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: base64UrlToUint8Array(vapidPublicKey),
      }));

    const subJson = subscription.toJSON();
    if (!subJson.endpoint || !subJson.keys?.p256dh || !subJson.keys?.auth) {
      return false;
    }

    const declarativeSupported =
      typeof window !== 'undefined' && 'pushManager' in window;

    const res = await this.fetchFn(this.endpoint('/push/subscribe'), {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        endpoint: subJson.endpoint,
        keys: {
          p256dh: subJson.keys.p256dh,
          auth: subJson.keys.auth,
        },
        declarativeSupported,
      }),
    });
    return res.ok;
  }

  connectTransport() {
    if (!this.options.wsUrl || this.disposed) return;
    if (this.transport) return;

    this.transport = new RtcDataChannelTransport({
      wsUrl: this.options.wsUrl,
      roomId: this.options.roomId,
      userId: this.options.userId,
      userName: this.options.userName,
      dataChannelLabel: this.options.dataChannelLabel,
      iceServers: this.options.iceServers,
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

  async ingestEvents(events) {
    if (!events || events.length === 0) return;
    await this.store.putEvents(events);
    this.coordinator.broadcast({ kind: 'events-received', events });
    const all = await this.store.getAllRoomEvents(this.options.roomId);
    this.options.onEvents?.(all);
    await this.notifyOutboxListeners();
  }

  async handleTabMessage(msg) {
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

  async notifyOutboxListeners() {
    const pending = await this.store.listOutbox(this.options.roomId);
    this.outboxCount = pending.length;
    this.emitStatus();
    this.options.onOutboxChange?.(pending);
  }

  async resolveSwRegistration() {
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

  dispose() {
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
