/**
 * Local-first IndexedDB store (`events`, `outbox`, `meta`) with monotonic
 * `seq` indexing, UUIDv7 outbox keys, `lastSeenSeq` cursors, and a matching
 * in-memory fallback for SSR / unit tests.
 */

const DEFAULT_DB_NAME = 'basenative-realtime-v1';
const DB_VERSION = 1;
const STORE_EVENTS = 'events';
const STORE_OUTBOX = 'outbox';
const STORE_META = 'meta';

const metaKey = (roomId) => `lastSeenSeq:${roomId}`;

function promisifyRequest(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(request.error ?? new Error('IndexedDB request failed'));
  });
}

function waitForTransaction(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () =>
      reject(tx.error ?? new Error('IndexedDB transaction failed'));
    tx.onabort = () =>
      reject(tx.error ?? new Error('IndexedDB transaction aborted'));
  });
}

export class IndexedDbCommsStore {
  constructor(dbName = DEFAULT_DB_NAME) {
    this.dbName = dbName;
    this.dbPromise = null;
  }

  open() {
    if (this.dbPromise) return this.dbPromise;
    this.dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(this.dbName, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_EVENTS)) {
          const eventsStore = db.createObjectStore(STORE_EVENTS, {
            keyPath: ['roomId', 'seq'],
          });
          eventsStore.createIndex('by_room_seq', ['roomId', 'seq'], {
            unique: true,
          });
          eventsStore.createIndex('by_client_id', 'clientId', {
            unique: false,
          });
        }
        if (!db.objectStoreNames.contains(STORE_OUTBOX)) {
          const outboxStore = db.createObjectStore(STORE_OUTBOX, {
            keyPath: 'clientId',
          });
          outboxStore.createIndex('by_room', 'roomId', { unique: false });
        }
        if (!db.objectStoreNames.contains(STORE_META)) {
          db.createObjectStore(STORE_META, { keyPath: 'key' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () =>
        reject(req.error ?? new Error('Failed to open IndexedDB'));
    });
    return this.dbPromise;
  }

  async putEvents(events) {
    if (!events || events.length === 0) return;
    const db = await this.open();
    const tx = db.transaction(
      [STORE_EVENTS, STORE_OUTBOX, STORE_META],
      'readwrite',
    );
    const eventsStore = tx.objectStore(STORE_EVENTS);
    const outboxStore = tx.objectStore(STORE_OUTBOX);
    const metaStore = tx.objectStore(STORE_META);

    const maxByRoom = new Map();
    for (const ev of events) {
      eventsStore.put(ev);
      if (ev.clientId) outboxStore.delete(ev.clientId);
      const prev = maxByRoom.get(ev.roomId) ?? 0;
      if (ev.seq > prev) maxByRoom.set(ev.roomId, ev.seq);
    }

    for (const [roomId, maxSeq] of maxByRoom) {
      const key = metaKey(roomId);
      const existing = await promisifyRequest(metaStore.get(key));
      const nextSeq = Math.max(existing?.lastSeenSeq ?? 0, maxSeq);
      metaStore.put({
        key,
        lastSeenSeq: nextSeq,
        updatedAt: new Date().toISOString(),
      });
    }

    await waitForTransaction(tx);
  }

  async getEventsAfter(roomId, afterSeq) {
    const db = await this.open();
    const tx = db.transaction(STORE_EVENTS, 'readonly');
    const index = tx.objectStore(STORE_EVENTS).index('by_room_seq');
    const range = IDBKeyRange.bound(
      [roomId, afterSeq + 1],
      [roomId, Number.MAX_SAFE_INTEGER],
    );
    return promisifyRequest(index.getAll(range));
  }

  async getAllRoomEvents(roomId) {
    return this.getEventsAfter(roomId, -1);
  }

  async enqueueOutbox(item) {
    const db = await this.open();
    const tx = db.transaction(STORE_OUTBOX, 'readwrite');
    tx.objectStore(STORE_OUTBOX).put(item);
    await waitForTransaction(tx);
  }

  async listOutbox(roomId) {
    const db = await this.open();
    const tx = db.transaction(STORE_OUTBOX, 'readonly');
    const store = tx.objectStore(STORE_OUTBOX);
    const all = roomId
      ? await promisifyRequest(store.index('by_room').getAll(roomId))
      : await promisifyRequest(store.getAll());
    return all.sort((a, b) => a.clientId.localeCompare(b.clientId));
  }

  async removeOutbox(clientId) {
    const db = await this.open();
    const tx = db.transaction(STORE_OUTBOX, 'readwrite');
    tx.objectStore(STORE_OUTBOX).delete(clientId);
    await waitForTransaction(tx);
  }

  async incrementOutboxAttempt(clientId) {
    const db = await this.open();
    const tx = db.transaction(STORE_OUTBOX, 'readwrite');
    const store = tx.objectStore(STORE_OUTBOX);
    const existing = await promisifyRequest(store.get(clientId));
    if (existing) {
      store.put({ ...existing, attempts: (existing.attempts ?? 0) + 1 });
    }
    await waitForTransaction(tx);
  }

  async getLastSeenSeq(roomId) {
    const db = await this.open();
    const tx = db.transaction(STORE_META, 'readonly');
    const rec = await promisifyRequest(
      tx.objectStore(STORE_META).get(metaKey(roomId)),
    );
    return rec?.lastSeenSeq ?? 0;
  }

  async setLastSeenSeq(roomId, seq) {
    const db = await this.open();
    const tx = db.transaction(STORE_META, 'readwrite');
    const store = tx.objectStore(STORE_META);
    const key = metaKey(roomId);
    const existing = await promisifyRequest(store.get(key));
    const nextSeq = Math.max(existing?.lastSeenSeq ?? 0, seq);
    store.put({
      key,
      lastSeenSeq: nextSeq,
      updatedAt: new Date().toISOString(),
    });
    await waitForTransaction(tx);
  }

  close() {
    if (!this.dbPromise) return;
    void this.dbPromise.then((db) => db.close()).catch(() => undefined);
    this.dbPromise = null;
  }
}

export class MemoryCommsStore {
  constructor() {
    this.events = new Map();
    this.outbox = new Map();
    this.meta = new Map();
  }

  async putEvents(events) {
    for (const ev of events) {
      this.events.set(`${ev.roomId}:${ev.seq}`, ev);
      if (ev.clientId) this.outbox.delete(ev.clientId);
      const key = metaKey(ev.roomId);
      const prev = this.meta.get(key)?.lastSeenSeq ?? 0;
      if (ev.seq > prev) {
        this.meta.set(key, {
          key,
          lastSeenSeq: ev.seq,
          updatedAt: new Date().toISOString(),
        });
      }
    }
  }

  async getEventsAfter(roomId, afterSeq) {
    return [...this.events.values()]
      .filter((e) => e.roomId === roomId && e.seq > afterSeq)
      .sort((a, b) => a.seq - b.seq);
  }

  async getAllRoomEvents(roomId) {
    return this.getEventsAfter(roomId, -1);
  }

  async enqueueOutbox(item) {
    this.outbox.set(item.clientId, item);
  }

  async listOutbox(roomId) {
    return [...this.outbox.values()]
      .filter((i) => !roomId || i.roomId === roomId)
      .sort((a, b) => a.clientId.localeCompare(b.clientId));
  }

  async removeOutbox(clientId) {
    this.outbox.delete(clientId);
  }

  async incrementOutboxAttempt(clientId) {
    const existing = this.outbox.get(clientId);
    if (existing) {
      this.outbox.set(clientId, {
        ...existing,
        attempts: (existing.attempts ?? 0) + 1,
      });
    }
  }

  async getLastSeenSeq(roomId) {
    return this.meta.get(metaKey(roomId))?.lastSeenSeq ?? 0;
  }

  async setLastSeenSeq(roomId, seq) {
    const key = metaKey(roomId);
    const prev = this.meta.get(key)?.lastSeenSeq ?? 0;
    this.meta.set(key, {
      key,
      lastSeenSeq: Math.max(prev, seq),
      updatedAt: new Date().toISOString(),
    });
  }

  close() {
    // No-op
  }
}

export function createCommsStore(dbName = DEFAULT_DB_NAME) {
  if (typeof indexedDB !== 'undefined') {
    return new IndexedDbCommsStore(dbName);
  }
  return new MemoryCommsStore();
}
