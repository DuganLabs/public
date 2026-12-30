/**
 * Typed IndexedDB store for GreenPut's local-first communications engine.
 *
 * Object stores:
 *  - `events`: keyed by `[roomId, seq]`, indexed by `by_room_seq` (`[roomId, seq]`)
 *              and `by_client_id` (`clientId`) for idempotent deduplication.
 *  - `outbox`: keyed by `clientId` (client-generated UUIDv7 idempotency key),
 *              indexed by `by_room` (`roomId`).
 *  - `meta`:   keyed by `key` (e.g., `lastSeenSeq:<roomId>` or `lastSeenSeq:global`).
 *
 * Falls back cleanly to an in-memory store in environments without `indexedDB`
 * (e.g., SSR or unit tests that don't polyfill IDB).
 */

import type { CommsEvent, OutboxItem, SyncMetaRecord } from './types.js';

export function confirmsOutboxItem(
  event: CommsEvent,
  item: OutboxItem,
): boolean {
  return (
    Number.isSafeInteger(event.seq) &&
    event.seq > 0 &&
    typeof event.id === 'string' &&
    event.id.length > 0 &&
    event.roomId === item.roomId &&
    event.clientId === item.clientId &&
    (item.senderId === undefined || event.senderId === item.senderId) &&
    event.eventType === item.eventType &&
    event.payload === item.payload
  );
}

export const COMMS_DB_NAME = 'greenput-comms-v1';
export const COMMS_DB_VERSION = 1;

export interface CommsStore {
  putEvents(events: readonly CommsEvent[]): Promise<void>;
  getEventsAfter(roomId: string, afterSeq: number): Promise<CommsEvent[]>;
  getAllRoomEvents(roomId: string): Promise<CommsEvent[]>;
  enqueueOutbox(item: OutboxItem): Promise<void>;
  listOutbox(roomId?: string): Promise<OutboxItem[]>;
  removeOutbox(clientId: string): Promise<void>;
  incrementOutboxAttempt(clientId: string, failed?: boolean): Promise<void>;
  getLastSeenSeq(scopeKey: string): Promise<number>;
  setLastSeenSeq(scopeKey: string, seq: number): Promise<void>;
  close(): void;
}

function reqToPromise<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () =>
      reject(req.error ?? new Error('IndexedDB request failed'));
  });
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () =>
      reject(tx.error ?? new Error('IndexedDB transaction failed'));
    tx.onabort = () =>
      reject(tx.error ?? new Error('IndexedDB transaction aborted'));
  });
}

function metaKey(scopeKey: string): string {
  return `lastSeenSeq:${scopeKey}`;
}

export class CommsIdbStore implements CommsStore {
  private dbPromise: Promise<IDBDatabase> | null = null;
  private readonly dbName: string;
  private readonly idbFactory: IDBFactory;

  constructor(
    dbName: string = COMMS_DB_NAME,
    idbFactory: IDBFactory = indexedDB,
  ) {
    this.dbName = dbName;
    this.idbFactory = idbFactory;
  }

  private open(): Promise<IDBDatabase> {
    if (!this.dbPromise) {
      this.dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
        const request = this.idbFactory.open(this.dbName, COMMS_DB_VERSION);
        request.onupgradeneeded = () => {
          const db = request.result;
          if (!db.objectStoreNames.contains('events')) {
            const events = db.createObjectStore('events', {
              keyPath: ['roomId', 'seq'],
            });
            events.createIndex('by_room_seq', ['roomId', 'seq'], {
              unique: true,
            });
            events.createIndex('by_client_id', 'clientId', { unique: false });
          }
          if (!db.objectStoreNames.contains('outbox')) {
            const outbox = db.createObjectStore('outbox', {
              keyPath: 'clientId',
            });
            outbox.createIndex('by_room', 'roomId', { unique: false });
          }
          if (!db.objectStoreNames.contains('meta')) {
            db.createObjectStore('meta', { keyPath: 'key' });
          }
        };
        request.onsuccess = () => resolve(request.result);
        request.onerror = () =>
          reject(request.error ?? new Error('Failed to open IndexedDB'));
      });
    }
    return this.dbPromise;
  }

  async putEvents(events: readonly CommsEvent[]): Promise<void> {
    if (events.length === 0) return;
    const db = await this.open();
    const tx = db.transaction(['events', 'outbox', 'meta'], 'readwrite');
    const eventStore = tx.objectStore('events');
    const outboxStore = tx.objectStore('outbox');
    const metaStore = tx.objectStore('meta');

    const maxByRoom = new Map<string, number>();
    let globalMax = 0;

    for (const ev of events) {
      eventStore.put(ev);
      if (ev.clientId) {
        const pending = (await reqToPromise(outboxStore.get(ev.clientId))) as
          OutboxItem | undefined;
        if (pending && confirmsOutboxItem(ev, pending))
          outboxStore.delete(ev.clientId);
      }
      const prev = maxByRoom.get(ev.roomId) ?? 0;
      if (ev.seq > prev) maxByRoom.set(ev.roomId, ev.seq);
      if (ev.seq > globalMax) globalMax = ev.seq;
    }

    const now = new Date().toISOString();
    for (const [roomId, seq] of maxByRoom) {
      const existing = (await reqToPromise(metaStore.get(metaKey(roomId)))) as
        SyncMetaRecord | undefined;
      if (!existing || seq > existing.lastSeenSeq) {
        metaStore.put({
          key: metaKey(roomId),
          lastSeenSeq: seq,
          updatedAt: now,
        } satisfies SyncMetaRecord);
      }
    }

    const existingGlobal = (await reqToPromise(
      metaStore.get(metaKey('global')),
    )) as SyncMetaRecord | undefined;
    if (!existingGlobal || globalMax > existingGlobal.lastSeenSeq) {
      metaStore.put({
        key: metaKey('global'),
        lastSeenSeq: globalMax,
        updatedAt: now,
      } satisfies SyncMetaRecord);
    }

    await txDone(tx);
  }

  async getEventsAfter(
    roomId: string,
    afterSeq: number,
  ): Promise<CommsEvent[]> {
    const db = await this.open();
    const tx = db.transaction('events', 'readonly');
    const index = tx.objectStore('events').index('by_room_seq');
    const range = IDBKeyRange.bound(
      [roomId, afterSeq + 1],
      [roomId, Number.MAX_SAFE_INTEGER],
    );
    const results = (await reqToPromise(index.getAll(range))) as CommsEvent[];
    return results.sort((a, b) => a.seq - b.seq);
  }

  async getAllRoomEvents(roomId: string): Promise<CommsEvent[]> {
    return this.getEventsAfter(roomId, 0);
  }

  async enqueueOutbox(item: OutboxItem): Promise<void> {
    const db = await this.open();
    const tx = db.transaction('outbox', 'readwrite');
    tx.objectStore('outbox').put(item);
    await txDone(tx);
  }

  async listOutbox(roomId?: string): Promise<OutboxItem[]> {
    const db = await this.open();
    const tx = db.transaction('outbox', 'readonly');
    const store = tx.objectStore('outbox');
    const items = roomId
      ? ((await reqToPromise(
          store.index('by_room').getAll(roomId),
        )) as OutboxItem[])
      : ((await reqToPromise(store.getAll())) as OutboxItem[]);
    // UUIDv7 keys sort chronologically by creation time.
    return items.sort((a, b) => a.clientId.localeCompare(b.clientId));
  }

  async removeOutbox(clientId: string): Promise<void> {
    const db = await this.open();
    const tx = db.transaction('outbox', 'readwrite');
    tx.objectStore('outbox').delete(clientId);
    await txDone(tx);
  }

  async incrementOutboxAttempt(
    clientId: string,
    failed?: boolean,
  ): Promise<void> {
    const db = await this.open();
    const tx = db.transaction('outbox', 'readwrite');
    const store = tx.objectStore('outbox');
    const existing = (await reqToPromise(store.get(clientId))) as
      OutboxItem | undefined;
    if (existing) {
      store.put({ ...existing, attempts: existing.attempts + 1, failed });
    }
    await txDone(tx);
  }

  async getLastSeenSeq(scopeKey: string): Promise<number> {
    const db = await this.open();
    const tx = db.transaction('meta', 'readonly');
    const record = (await reqToPromise(
      tx.objectStore('meta').get(metaKey(scopeKey)),
    )) as SyncMetaRecord | undefined;
    return record?.lastSeenSeq ?? 0;
  }

  async setLastSeenSeq(scopeKey: string, seq: number): Promise<void> {
    const db = await this.open();
    const tx = db.transaction('meta', 'readwrite');
    const store = tx.objectStore('meta');
    const existing = (await reqToPromise(store.get(metaKey(scopeKey)))) as
      SyncMetaRecord | undefined;
    if (!existing || seq > existing.lastSeenSeq) {
      store.put({
        key: metaKey(scopeKey),
        lastSeenSeq: seq,
        updatedAt: new Date().toISOString(),
      } satisfies SyncMetaRecord);
    }
    await txDone(tx);
  }

  close(): void {
    if (this.dbPromise) {
      void this.dbPromise.then((db) => db.close());
      this.dbPromise = null;
    }
  }
}

/** In-memory CommsStore fallback for SSR and Node unit tests without IndexedDB. */
export class MemoryCommsStore implements CommsStore {
  private readonly events = new Map<string, CommsEvent>();
  private readonly outbox = new Map<string, OutboxItem>();
  private readonly meta = new Map<string, number>();

  async putEvents(events: readonly CommsEvent[]): Promise<void> {
    for (const ev of events) {
      this.events.set(`${ev.roomId}:${ev.seq}`, ev);
      const pending = this.outbox.get(ev.clientId);
      if (pending && confirmsOutboxItem(ev, pending))
        this.outbox.delete(ev.clientId);
      const prevRoom = this.meta.get(metaKey(ev.roomId)) ?? 0;
      if (ev.seq > prevRoom) this.meta.set(metaKey(ev.roomId), ev.seq);
      const prevGlobal = this.meta.get(metaKey('global')) ?? 0;
      if (ev.seq > prevGlobal) this.meta.set(metaKey('global'), ev.seq);
    }
  }

  async getEventsAfter(
    roomId: string,
    afterSeq: number,
  ): Promise<CommsEvent[]> {
    const out: CommsEvent[] = [];
    for (const ev of this.events.values()) {
      if (ev.roomId === roomId && ev.seq > afterSeq) out.push(ev);
    }
    return out.sort((a, b) => a.seq - b.seq);
  }

  async getAllRoomEvents(roomId: string): Promise<CommsEvent[]> {
    return this.getEventsAfter(roomId, 0);
  }

  async enqueueOutbox(item: OutboxItem): Promise<void> {
    this.outbox.set(item.clientId, item);
  }

  async listOutbox(roomId?: string): Promise<OutboxItem[]> {
    const all = [...this.outbox.values()];
    const filtered = roomId ? all.filter((i) => i.roomId === roomId) : all;
    return filtered.sort((a, b) => a.clientId.localeCompare(b.clientId));
  }

  async removeOutbox(clientId: string): Promise<void> {
    this.outbox.delete(clientId);
  }

  async incrementOutboxAttempt(
    clientId: string,
    failed?: boolean,
  ): Promise<void> {
    const existing = this.outbox.get(clientId);
    if (existing) {
      this.outbox.set(clientId, {
        ...existing,
        attempts: existing.attempts + 1,
        failed,
      });
    }
  }

  async getLastSeenSeq(scopeKey: string): Promise<number> {
    return this.meta.get(metaKey(scopeKey)) ?? 0;
  }

  async setLastSeenSeq(scopeKey: string, seq: number): Promise<void> {
    const prev = this.meta.get(metaKey(scopeKey)) ?? 0;
    if (seq > prev) this.meta.set(metaKey(scopeKey), seq);
  }

  close(): void {
    // No-op for memory store
  }
}

export function createCommsStore(dbName: string = COMMS_DB_NAME): CommsStore {
  if (typeof indexedDB !== 'undefined') {
    return new CommsIdbStore(dbName, indexedDB);
  }
  return new MemoryCommsStore();
}
