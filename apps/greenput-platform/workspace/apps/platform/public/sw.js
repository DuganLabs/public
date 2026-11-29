/**
 * GreenPut Service Worker — Offline Outbound (`Background Sync`) & Inbound (`Web Push`).
 *
 * - `sync` (`drain-outbox`): reads pending UUIDv7-keyed messages from IndexedDB
 *   `greenput-comms-v1` (`outbox` store), posts each idempotently to
 *   `/api/comms/events`, removes acknowledged entries, and notifies open tabs.
 * - `push`: fallback listener parsing both Declarative Web Push JSON
 *   (`{ web_push: 8030, notification: { title, body, navigate, ... } }`) and
 *   standard push payloads, displaying the notification and waking clients to
 *   run delta catch-up (`GET /api/comms/sync?after={lastSeenSeq}`).
 * - `notificationclick`: focuses or opens `navigate` and triggers delta catch-up.
 */

const COMMS_DB_NAME = 'greenput-comms-v1';
const COMMS_DB_VERSION = 1;
const DRAIN_OUTBOX_TAG = 'drain-outbox';

self.addEventListener('install', (event) => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

function openCommsDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(COMMS_DB_NAME, COMMS_DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('events')) {
        const events = db.createObjectStore('events', {
          keyPath: ['roomId', 'seq'],
        });
        events.createIndex('by_room_seq', ['roomId', 'seq'], { unique: true });
        events.createIndex('by_client_id', 'clientId', { unique: false });
      }
      if (!db.objectStoreNames.contains('outbox')) {
        const outbox = db.createObjectStore('outbox', { keyPath: 'clientId' });
        outbox.createIndex('by_room', 'roomId', { unique: false });
      }
      if (!db.objectStoreNames.contains('meta')) {
        db.createObjectStore('meta', { keyPath: 'key' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function idbReq(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function notifyClients(message) {
  const clients = await self.clients.matchAll({
    type: 'window',
    includeUncontrolled: true,
  });
  for (const client of clients) {
    client.postMessage(message);
  }
}

async function drainOutboxFromIdb() {
  const db = await openCommsDb();
  const readTx = db.transaction('outbox', 'readonly');
  const items = await idbReq(readTx.objectStore('outbox').getAll());
  items.sort((a, b) => String(a.clientId).localeCompare(String(b.clientId)));

  let anyFailed = false;
  for (const item of items) {
    try {
      const res = await fetch('/api/comms/events', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          roomId: item.roomId,
          clientId: item.clientId,
          eventType: item.eventType || 'message',
          payload: item.payload,
        }),
      });

      if (!res.ok) {
        anyFailed = true;
        continue;
      }

      const body = await res.json();
      const writeTx = db.transaction(['events', 'outbox', 'meta'], 'readwrite');
      writeTx.objectStore('outbox').delete(item.clientId);
      if (body && body.data && body.data.event) {
        const ev = body.data.event;
        writeTx.objectStore('events').put(ev);
        writeTx.objectStore('meta').put({
          key: `lastSeenSeq:${ev.roomId}`,
          lastSeenSeq: ev.seq,
          updatedAt: new Date().toISOString(),
        });
      }
      await new Promise((resolve, reject) => {
        writeTx.oncomplete = () => resolve();
        writeTx.onerror = () => reject(writeTx.error);
      });
    } catch {
      anyFailed = true;
    }
  }

  db.close();
  await notifyClients({ type: 'COMMS_OUTBOX_DRAINED' });
  if (anyFailed) {
    // Rejecting signals the browser to retry the Background Sync later.
    throw new Error('Some outbox messages failed to drain');
  }
}

self.addEventListener('sync', (event) => {
  if (event.tag === DRAIN_OUTBOX_TAG) {
    event.waitUntil(drainOutboxFromIdb());
  }
});

self.addEventListener('push', (event) => {
  event.waitUntil(
    (async () => {
      let raw = {};
      try {
        raw = event.data ? event.data.json() : {};
      } catch {
        raw = { notification: { title: 'GreenPut', body: event.data?.text() || 'New message' } };
      }

      // Support both Declarative Web Push JSON (`web_push: 8030`) and standard payloads.
      const notif = raw.web_push === 8030 && raw.notification ? raw.notification : raw;
      const title = notif.title || 'New message on GreenPut';
      const navigate = notif.navigate || notif.data?.navigate || '/chat';
      const roomId = notif.data?.roomId || null;

      await self.registration.showNotification(title, {
        body: notif.body || 'You have an unread message.',
        tag: notif.tag || (roomId ? `gp-room-${roomId}` : 'gp-comms'),
        silent: Boolean(notif.silent),
        data: {
          navigate,
          roomId,
          seq: notif.data?.seq ?? 0,
        },
      });

      // Wake any open tabs to run `GET /api/comms/sync?after={lastSeenSeq}`.
      await notifyClients({ type: 'COMMS_WAKE_SYNC', roomId });
    })(),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl =
    (event.notification.data && event.notification.data.navigate) || '/chat';
  const roomId =
    (event.notification.data && event.notification.data.roomId) || null;

  event.waitUntil(
    (async () => {
      const clients = await self.clients.matchAll({
        type: 'window',
        includeUncontrolled: true,
      });
      for (const client of clients) {
        if ('focus' in client) {
          await client.focus();
          client.postMessage({ type: 'COMMS_WAKE_SYNC', roomId });
          if ('navigate' in client && targetUrl) {
            try {
              await client.navigate(targetUrl);
            } catch {
              // ignore cross-origin navigation errors
            }
          }
          return;
        }
      }
      if (self.clients.openWindow) {
        await self.clients.openWindow(targetUrl);
      }
    })(),
  );
});
