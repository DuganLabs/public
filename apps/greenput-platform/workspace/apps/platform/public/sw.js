/**
 * GreenPut Service Worker — Offline Outbound (`Background Sync`) & Inbound (`Web Push`).
 *
 * - `sync`: wake a signed-in chat tab to drain its own outbox.
 * - `push`: fallback listener parsing both Declarative Web Push JSON
 *   (`{ web_push: 8030, notification: { title, body, navigate, ... } }`) and
 *   standard push payloads, displaying the notification and waking clients to
 *   run delta catch-up (`GET /api/comms/sync?after={lastSeenSeq}`).
 * - `notificationclick`: focuses or opens `navigate` and triggers delta catch-up.
 */

const DRAIN_OUTBOX_TAG = 'drain-outbox';

self.addEventListener('install', (event) => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

async function notifyClients(message) {
  const clients = await self.clients.matchAll({
    type: 'window',
    includeUncontrolled: true,
  });
  for (const client of clients) {
    client.postMessage(message);
  }
}

self.addEventListener('sync', (event) => {
  if (event.tag === DRAIN_OUTBOX_TAG) {
    event.waitUntil(notifyClients({ type: 'COMMS_WAKE_SYNC' }));
  }
});

self.addEventListener('push', (event) => {
  event.waitUntil(
    (async () => {
      let raw = {};
      try {
        raw = event.data ? event.data.json() : {};
      } catch {
        raw = {
          notification: {
            title: 'GreenPut',
            body: event.data?.text() || 'New message',
          },
        };
      }

      // Support both Declarative Web Push JSON (`web_push: 8030`) and standard payloads.
      const notif =
        raw.web_push === 8030 && raw.notification ? raw.notification : raw;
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
