/**
 * `/chat/:id` — WebSocket-backed messaging + Cloudflare Calls WebRTC video.
 *
 * Reached from `/chat` (the list) and from the Message action on a customer
 * or a job (GP-055); the header names the room and links back to what it
 * is about.
 *
 * Architecture:
 *   - Durable Object WS at `wss://api.greenput.com/api/chat/rooms/:id/ws`
 *     carries join, text, typing, read-receipt, participant-* events. The
 *     socket goes to the API ORIGIN (`chatSocketUrl`), not the page's host:
 *     on app.greenput.com the API is a different origin, and a socket to
 *     `window.location.host` would be answered by the static site.
 *   - WebRTC offer/answer flows through Cloudflare Calls via the
 *     `/session`, `/tracks/publish`, `/tracks/pull`, `/renegotiate`
 *     endpoints. Each user publishes their own audio + video tracks
 *     and pulls every remote participant's tracks.
 *   - On disconnect we close the peer connection, stop local tracks,
 *     and back off reconnection up to 5 attempts.
 *
 * Reconnect: exponential backoff (2^attempt * 1s, capped at 30s).
 */

import { computed, effect, signal } from '@basenative/runtime';
import { createResource, resolveGreenPutApiBase } from '@basenative/fetch';
import type { ChatMessage, ChatRoom } from '@greenput/shared/models';
import {
  CommsSyncEngine,
  type CommsEngineStatus,
  type CommsEvent,
  type PeerMessage,
} from '@greenput/shared/comms';
import type { PlatformDeps } from '../../deps.js';
import { adoptSheet, defineSheet } from '../../styles/sheet.js';
import { LIST_ROUTE_SHEET } from '../../styles/list-route.js';
import { clear, el, on, type Cleanup } from '../../lib/dom.js';
import { formatRelativeTime } from '../../lib/format.js';
import { bindPendingButton } from '../shared/pending.js';
import type { RouteView } from '../types.js';

interface RemoteParticipant {
  userId: string;
  name: string;
  sessionId?: string;
  tracks: { trackName: string; mid: string; kind: 'audio' | 'video' }[];
}

interface ReadReceipt {
  userId: string;
  name: string;
  lastReadAt: string;
}

interface DisplayChatMessage extends ChatMessage {
  clientId?: string;
  seq?: number;
  viaP2p?: boolean;
}

const TYPING_CLEAR_MS = 3000;

/** What the route says when the API answers `CALLS_NOT_CONFIGURED`. */
export const VIDEO_UNAVAILABLE_MESSAGE =
  'Video calling is not set up for this workspace yet. Messaging still works.';

/**
 * The WebSocket address for a room: the same origin every other request
 * goes to (`resolveGreenPutApiBase`), with `wss:` in place of `https:`. When
 * the resolver has no answer — localhost, the static e2e build — the API is
 * served from the page's own host, and the socket follows the page's scheme.
 */
export function chatSocketUrl(
  roomId: string,
  options: {
    readonly apiBase?: string;
    readonly location?: { readonly protocol: string; readonly host: string };
  } = {},
): string {
  const apiBase = options.apiBase ?? resolveGreenPutApiBase();
  const location = options.location ?? window.location;
  const origin = apiBase
    ? apiBase.replace(/^http/, 'ws')
    : `${location.protocol === 'https:' ? 'wss:' : 'ws:'}//${location.host}`;
  return `${origin}/api/chat/rooms/${encodeURIComponent(roomId)}/ws`;
}

/** Where the room's subject lives, for the header link. */
export function subjectHref(
  room: Pick<ChatRoom, 'entityType' | 'entityId'>,
): { readonly href: string; readonly label: string } | null {
  if (!room.entityId) return null;
  if (room.entityType === 'customer') {
    return { href: `/customers/${room.entityId}`, label: 'Open customer' };
  }
  if (room.entityType === 'job') {
    return { href: `/jobs/${room.entityId}`, label: 'Open job' };
  }
  return null;
}

const CHAT_SHEET = defineSheet(`
[data-bn-chat] {
  display: grid;
  grid-template-rows: auto minmax(0, 1fr) auto;
  block-size: 100%;
  min-block-size: 0;
  min-inline-size: 0;
  background: var(--gp-surface);
}
[data-bn-chat-header] {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: var(--gp-space-3) var(--gp-space-5);
  border-bottom: 1px solid var(--gp-rule);
  gap: var(--gp-space-3);
}
[data-bn-chat-header] > div:first-child { min-inline-size: 0; overflow-wrap: anywhere; }
[data-bn-chat-header] h1 {
  margin: 0;
  font-family: var(--gp-font-display);
  font-size: var(--gp-text-xl);
}
[data-bn-chat-header] [data-bn-secondary] { font-size: var(--gp-text-sm); }
[data-bn-chat-header] [data-bn-chat-back] {
  display: inline-flex;
  align-items: center;
  min-block-size: var(--gp-tap-min);
  color: var(--gp-text-muted);
  font-size: var(--gp-text-sm);
  font-weight: var(--gp-weight-medium);
  text-decoration: none;
}
[data-bn-chat-header] [data-bn-chat-back]:hover,
[data-bn-chat-header] [data-bn-chat-back]:focus-visible {
  color: var(--gp-primary);
  text-decoration: underline;
}
[data-bn-chat-body] {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 18rem);
  min-block-size: 0;
  min-inline-size: 0;
}
[data-bn-chat-stream] {
  display: grid;
  grid-template-rows: minmax(0, 1fr) auto auto auto;
  min-block-size: 0;
  min-inline-size: 0;
}
[data-bn-chat-messages] {
  overflow-y: auto;
  min-block-size: 0;
  min-inline-size: 0;
  overscroll-behavior-block: contain;
  padding-inline: var(--gp-space-4);
  display: grid;
  gap: var(--gp-space-2);
  align-content: safe end;
}
[data-bn-chat-msg]:first-child { margin-block-start: var(--gp-space-4); }
[data-bn-chat-msg]:last-child { margin-block-end: var(--gp-space-4); }
[data-bn-chat-msg] {
  max-width: 75%;
  overflow-wrap: anywhere;
  padding: var(--gp-space-2) var(--gp-space-3);
  border-radius: var(--gp-radius-md);
  background: var(--gp-surface-sunk);
  display: grid;
  gap: 2px;
}
[data-bn-chat-msg][data-bn-own] {
  justify-self: end;
  background: var(--gp-primary);
  color: var(--gp-primary-fg);
}
[data-bn-chat-msg] strong { font-size: var(--gp-text-xs); opacity: 0.8; }
[data-bn-chat-msg] [data-bn-msg-meta] {
  font-size: 0.6875rem;
  opacity: 0.6;
}
[data-bn-typing] {
  padding: var(--gp-space-2) var(--gp-space-4);
  font-size: var(--gp-text-sm);
  color: var(--gp-text-muted);
  font-style: italic;
}
[data-bn-chat-input] {
  display: flex;
  gap: var(--gp-space-2);
  padding: var(--gp-space-3) var(--gp-space-4);
  border-top: 1px solid var(--gp-rule);
}
[data-bn-chat-input] input {
  flex: 1 1 0;
  min-inline-size: 0;
  font-size: max(1rem, var(--gp-text-base));
}
[data-bn-chat-side] {
  display: grid;
  grid-template-rows: auto 1fr auto;
  border-inline-start: 1px solid var(--gp-rule);
  background: var(--gp-bg);
  min-block-size: 0;
}
[data-bn-call-area] {
  padding: var(--gp-space-3);
  display: grid;
  gap: var(--gp-space-2);
  border-bottom: 1px solid var(--gp-rule);
}
[data-bn-call-area][hidden] { display: none; }
[data-bn-call-area] video {
  width: 100%;
  background: var(--gp-surface-ink);
  border-radius: var(--gp-radius-md);
  aspect-ratio: 16 / 10;
  object-fit: cover;
}
[data-bn-participants] {
  padding: var(--gp-space-3);
  overflow-y: auto;
  display: grid;
  gap: var(--gp-space-2);
  align-content: start;
}
[data-bn-participant] {
  display: flex;
  align-items: center;
  gap: var(--gp-space-2);
  padding: var(--gp-space-2);
  border-radius: var(--gp-radius-md);
  background: var(--gp-surface);
  border: 1px solid var(--gp-rule);
}
[data-bn-participant] [data-bn-avatar] {
  width: 1.75rem;
  height: 1.75rem;
  border-radius: var(--gp-radius-full);
  background: var(--gp-primary);
  color: var(--gp-primary-fg);
  display: grid;
  place-items: center;
  font-size: var(--gp-text-xs);
  font-weight: 600;
}
[data-bn-call-actions] {
  display: flex;
  gap: var(--gp-space-2);
  padding: var(--gp-space-3);
  border-top: 1px solid var(--gp-rule);
}
[data-bn-call-actions] [data-bn-button] { flex: 1; }
[data-bn-call-actions] [data-bn-button][data-bn-active] {
  background: var(--gp-success);
  color: white;
}
[data-bn-readers] {
  font-size: var(--gp-text-xs);
  color: var(--gp-text-muted);
  padding: 0 var(--gp-space-4) var(--gp-space-2);
}
[data-bn-status-group] {
  display: inline-flex;
  align-items: center;
  flex-wrap: nowrap;
  gap: var(--gp-space-2);
  min-inline-size: 0;
}
[data-bn-status-pill],
[data-bn-transport-pill] {
  display: inline-flex;
  align-items: center;
  gap: var(--gp-space-1);
  padding: 2px var(--gp-space-2);
  border-radius: var(--gp-radius-full);
  background: var(--gp-null-bg);
  color: var(--gp-null-ink);
  box-shadow: inset 0 0 0 1px var(--gp-rule-strong);
  font-size: var(--gp-text-xs);
  white-space: nowrap;
}
/* Preserve the complete status at extreme zoom or unusually large queues. */
[data-bn-transport-pill] { min-inline-size: 0; white-space: normal; overflow-wrap: anywhere; }
[data-bn-transport-pill][data-bn-p2p] {
  background: var(--gp-surface-sunk);
  border: 1px solid var(--gp-success);
  color: var(--gp-primary-text);
  font-weight: var(--gp-weight-semibold);
}
[data-bn-status-pill][data-bn-online]::before {
  content: '';
  flex: none;
  width: 0.4rem;
  height: 0.4rem;
  border-radius: var(--gp-radius-full);
  background: var(--gp-success);
}
[data-bn-status-pill][data-bn-offline]::before {
  content: '';
  flex: none;
  width: 0.4rem;
  height: 0.4rem;
  border-radius: var(--gp-radius-full);
  background: var(--gp-text-subtle);
}
@media (max-width: 720px) {
  [data-bn-chat-header] {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    padding-inline: var(--gp-space-3);
    gap: var(--gp-space-1);
  }
  [data-bn-status-group] { justify-content: space-between; gap: var(--gp-space-1); }
  [data-bn-chat-body] { grid-template-columns: minmax(0, 1fr); }
  [data-bn-chat-side] { display: none; }
}
`);

export interface ChatRouteParams {
  readonly id: string;
}

export function renderChatRoute(
  deps: PlatformDeps,
  params: ChatRouteParams,
): RouteView {
  adoptSheet(LIST_ROUTE_SHEET);
  adoptSheet(CHAT_SHEET);

  const roomId = params.id;
  const cleanups: Cleanup[] = [];

  const connecting = signal(false);
  const joined = signal(false);
  const callActive = signal(false);
  const audioEnabled = signal(true);
  const videoEnabled = signal(true);
  const errorMsg = signal<string | null>(null);
  const messages = signal<DisplayChatMessage[]>([]);
  const participants = signal<RemoteParticipant[]>([]);
  const typingUsers = signal<string[]>([]);
  const readReceipts = signal<ReadReceipt[]>([]);
  const sendError = signal<string | null>(null);
  const transportStatus = signal<CommsEngineStatus>({
    wsConnected: false,
    p2pPeers: 0,
    isLeader: true,
    outboxCount: 0,
  });

  const currentUser = computed(() => {
    const u = deps.auth.user();
    return {
      id: u?.id ?? 'guest',
      name: u ? `${u.firstName} ${u.lastName}` : 'Anonymous',
    };
  });

  // ── the room itself: its name, and what it is about ────────────────────
  const roomResource = createResource<{ data: ChatRoom }>(
    () => deps.chat.getRoom(roomId),
    { auto: true },
  );

  // ── DOM scaffolding ────────────────────────────────────────────────────
  const backLink = el(
    'a',
    { href: '/chat', 'data-bn-chat-back': '', 'data-testid': 'chat-back' },
    '← Messages',
  );
  const headerTitle = el(
    'h1',
    { 'data-testid': 'chat-heading' },
    `Room ${roomId.slice(0, 8)}`,
  );
  const subject = el('span', {
    'data-bn-secondary': '',
    'data-testid': 'chat-subject',
  });
  cleanups.push(
    effect(() => {
      const room = roomResource.data()?.data;
      clear(subject);
      if (!room || typeof room.name !== 'string') return;
      headerTitle.textContent = room.name;
      const link = subjectHref(room);
      if (link) subject.append(el('a', { href: link.href }, link.label));
    }).dispose,
  );
  const statusPill = el('span', { 'data-bn-status-pill': '', role: 'status' });
  const transportPill = el(
    'span',
    {
      'data-bn-transport-pill': '',
      role: 'status',
      'data-testid': 'chat-transport-status',
    },
    'WebSocket',
  );

  const messagesContainer = el('div', { 'data-bn-chat-messages': '' });
  const typingNode = el('p', { 'data-bn-typing': '', hidden: true });
  const messageField = el('input', {
    type: 'text',
    'data-bn-input': '',
    placeholder: 'Type a message…',
    'data-testid': 'chat-input',
    'aria-label': 'Message',
  }) as HTMLInputElement;

  let typingTimeout: ReturnType<typeof setTimeout> | null = null;
  on(messageField, 'keydown', () => {
    if (!commsEngine) return;
    if (typingTimeout) clearTimeout(typingTimeout);
    sendMessage('typing');
    typingTimeout = setTimeout(() => {
      typingTimeout = null;
    }, 1500);
  });

  const sendBtn = el(
    'button',
    {
      type: 'submit',
      'data-bn-button': '',
      'data-bn-variant': 'primary',
      'data-testid': 'chat-send',
    },
    'Send',
  );

  const setSending = bindPendingButton(sendBtn, 'Queuing…');
  let sending = false;
  const messageForm = el(
    'form',
    { 'data-bn-chat-input': '' },
    messageField,
    sendBtn,
  );
  cleanups.push(
    on(messageForm, 'submit', (event) => {
      event.preventDefault();
      void sendText();
    }),
  );

  const localVideo = el('video', {
    autoplay: 'true',
    muted: 'true',
    playsinline: 'true',
    'data-bn-local-video': '',
  }) as HTMLVideoElement;

  const callActions = el('div', { 'data-bn-call-actions': '' });
  const startCallBtn = el(
    'button',
    {
      type: 'button',
      'data-bn-button': '',
      'data-bn-variant': 'primary',
      'data-testid': 'chat-start-call',
    },
    'Start video call',
  );
  const audioToggle = el(
    'button',
    {
      type: 'button',
      'data-bn-button': '',
      'data-bn-variant': 'secondary',
      'data-testid': 'chat-toggle-audio',
    },
    'Mute',
  );
  const videoToggle = el(
    'button',
    {
      type: 'button',
      'data-bn-button': '',
      'data-bn-variant': 'secondary',
      'data-testid': 'chat-toggle-video',
    },
    'Camera off',
  );
  const hangupBtn = el(
    'button',
    {
      type: 'button',
      'data-bn-button': '',
      'data-bn-variant': 'danger',
      'data-testid': 'chat-hangup',
    },
    'Hang up',
  );

  function syncCallActions(): void {
    clear(callActions);
    if (!callActive()) {
      callActions.append(startCallBtn);
    } else {
      callActions.append(audioToggle, videoToggle, hangupBtn);
    }
  }
  syncCallActions();
  cleanups.push(
    effect(() => {
      callActive();
      syncCallActions();
    }).dispose,
  );

  const participantsList = el('div', { 'data-bn-participants': '' });
  const callArea = el(
    'div',
    { 'data-bn-call-area': '', hidden: true },
    el('p', { 'data-bn-secondary': '' }, 'Your camera (visible only to you).'),
    localVideo,
  );
  cleanups.push(
    effect(() => {
      if (callActive()) callArea.removeAttribute('hidden');
      else callArea.setAttribute('hidden', '');
    }).dispose,
  );

  const side = el(
    'aside',
    { 'data-bn-chat-side': '' },
    // Keep the preview row in the grid when its content is hidden.
    el('div', {}, callArea),
    participantsList,
    callActions,
  );

  const readers = el('div', { 'data-bn-readers': '' });
  const stream = el(
    'div',
    { 'data-bn-chat-stream': '' },
    messagesContainer,
    readers,
    typingNode,
    messageForm,
  );

  const root = el(
    'section',
    { 'data-bn-chat': '', 'data-bn-route': 'chat' },
    el(
      'header',
      { 'data-bn-chat-header': '' },
      el('div', {}, backLink, headerTitle, subject),
      el('div', { 'data-bn-status-group': '' }, transportPill, statusPill),
    ),
    el('div', { 'data-bn-chat-body': '' }, stream, side),
    el('output', {
      'data-bn-error': '',
      role: 'alert',
      hidden: true,
      'data-testid': 'chat-error',
    }),
  );

  // ── reactive bindings ──────────────────────────────────────────────────
  cleanups.push(
    effect(() => {
      const ok = joined();
      statusPill.setAttribute(ok ? 'data-bn-online' : 'data-bn-offline', '');
      statusPill.removeAttribute(ok ? 'data-bn-offline' : 'data-bn-online');
      statusPill.textContent = connecting()
        ? 'Connecting…'
        : ok
          ? 'Connected'
          : 'Disconnected';
    }).dispose,
  );

  cleanups.push(
    effect(() => {
      const st = transportStatus();
      const parts: string[] = [];
      if (st.p2pPeers > 0) {
        parts.push(
          `P2P (${st.p2pPeers} ${st.p2pPeers === 1 ? 'peer' : 'peers'})`,
        );
        transportPill.setAttribute('data-bn-p2p', '');
      } else {
        transportPill.removeAttribute('data-bn-p2p');
        parts.push(st.wsConnected ? 'WebSocket' : 'Offline');
      }
      parts.push(st.isLeader ? 'Leader' : 'Follower');
      if (st.outboxCount > 0) {
        parts.push(`${st.outboxCount} queued`);
      }
      transportPill.textContent = parts.join(' · ');
    }).dispose,
  );

  cleanups.push(
    effect(() => {
      audioToggle.textContent = audioEnabled() ? 'Mute' : 'Unmute';
      videoToggle.textContent = videoEnabled() ? 'Camera off' : 'Camera on';
    }).dispose,
  );

  cleanups.push(
    effect(() => {
      const list = messages();
      const me = currentUser();
      clear(messagesContainer);
      for (const msg of list) {
        const own = msg.userId === me.id;
        messagesContainer.append(
          el(
            'div',
            {
              'data-bn-chat-msg': '',
              'data-bn-own': own ? '' : null,
            },
            own ? null : el('strong', {}, msg.userName),
            el('span', {}, msg.content),
            el(
              'span',
              { 'data-bn-msg-meta': '' },
              [
                formatRelativeTime(msg.createdAt),
                msg.viaP2p ? 'P2P' : null,
                typeof msg.seq === 'number' ? `#${msg.seq}` : null,
              ]
                .filter(Boolean)
                .join(' · '),
            ),
          ),
        );
      }
      requestAnimationFrame(() => {
        messagesContainer.scrollTop = messagesContainer.scrollHeight;
      });
    }).dispose,
  );

  cleanups.push(
    effect(() => {
      const list = participants();
      clear(participantsList);
      participantsList.append(
        el('p', { 'data-bn-secondary': '' }, `${list.length + 1} in room`),
      );
      const me = currentUser();
      participantsList.append(participantNode(me.name, true));
      for (const p of list) {
        participantsList.append(participantNode(p.name, false));
      }
    }).dispose,
  );

  cleanups.push(
    effect(() => {
      const names = typingUsers();
      if (names.length === 0) {
        typingNode.setAttribute('hidden', '');
        return;
      }
      typingNode.removeAttribute('hidden');
      typingNode.textContent =
        names.length === 1
          ? `${names[0]} is typing…`
          : `${names.join(', ')} are typing…`;
    }).dispose,
  );

  cleanups.push(
    effect(() => {
      const list = readReceipts();
      const me = currentUser();
      const others = list.filter((r) => r.userId !== me.id);
      readers.textContent = others.length
        ? `Read by ${others.map((r) => r.name).join(', ')}`
        : '';
    }).dispose,
  );

  cleanups.push(
    effect(() => {
      const message = [sendError(), errorMsg()].filter(Boolean).join(' ');
      const node = root.querySelector(
        '[data-testid="chat-error"]',
      ) as HTMLElement;
      if (message) {
        node.textContent = message;
        node.removeAttribute('hidden');
      } else {
        node.setAttribute('hidden', '');
      }
    }).dispose,
  );

  // ── Local-first CommsSyncEngine + WebRTC P2P + Calls plumbing ─────────
  let commsEngine: CommsSyncEngine | null = null;
  let pc: RTCPeerConnection | null = null;
  let localStream: MediaStream | null = null;
  let sessionId: string | null = null;
  const typingClearTimers = new Map<string, ReturnType<typeof setTimeout>>();

  function sendMessage(
    type: string,
    extra: Record<string, unknown> = {},
  ): void {
    commsEngine?.sendCustomWsFrame({ type, ...extra });
  }

  function mergeCommsEvents(events: readonly CommsEvent[]): void {
    const existing = messages.peek();
    const byClient = new Map<string, DisplayChatMessage>();
    const p2pClients = new Set<string>();
    for (const m of existing) {
      if (m.clientId) {
        byClient.set(m.clientId, m);
        if (m.viaP2p) p2pClients.add(m.clientId);
      }
    }

    const legacyMessages = existing.filter(
      (m) =>
        !m.clientId &&
        typeof m.seq !== 'number' &&
        !events.some(
          (ev) => ev.senderId === m.userId && ev.payload === m.content,
        ),
    );

    const synced: DisplayChatMessage[] = events.map((ev) => ({
      id: ev.id,
      clientId: ev.clientId,
      seq: ev.seq,
      userId: ev.senderId,
      userName: ev.senderName,
      content: ev.payload,
      createdAt: ev.createdAt,
      viaP2p: p2pClients.has(ev.clientId) || byClient.get(ev.clientId)?.viaP2p,
    }));

    const syncedClientIds = new Set(events.map((ev) => ev.clientId));
    const pendingP2p = existing.filter(
      (m) => m.clientId && !syncedClientIds.has(m.clientId),
    );

    const combined = [...legacyMessages, ...synced, ...pendingP2p].sort(
      (a, b) => {
        if (typeof a.seq === 'number' && typeof b.seq === 'number') {
          return a.seq - b.seq;
        }
        return a.createdAt.localeCompare(b.createdAt);
      },
    );
    messages.set(combined);
  }

  function handlePeerMessage(msg: PeerMessage): void {
    const current = messages.peek();
    const existingIdx = current.findIndex((m) => m.clientId === msg.clientId);
    if (existingIdx >= 0) {
      const updated = current.map((m, idx) =>
        idx === existingIdx ? { ...m, viaP2p: true } : m,
      );
      messages.set(updated);
      return;
    }
    messages.set([
      ...current,
      {
        id: msg.clientId,
        clientId: msg.clientId,
        userId: msg.senderId,
        userName: msg.senderName,
        content: msg.payload,
        createdAt: msg.createdAt,
        viaP2p: true,
      },
    ]);
  }

  async function sendText(): Promise<void> {
    const draft = messageField.value;
    const text = draft.trim();
    if (!text || sending) return;
    const engine = commsEngine;
    if (!engine) {
      sendError.set('Messaging is unavailable. Your draft is still here.');
      return;
    }
    const me = currentUser();
    const optimisticId = crypto.randomUUID();
    sending = true;
    setSending(true);
    sendError.set(null);
    messages.set([
      ...messages.peek(),
      {
        id: optimisticId,
        userId: me.id,
        userName: me.name,
        content: text,
        createdAt: new Date().toISOString(),
      },
    ]);
    messageField.value = '';
    try {
      // An outbox entry can still be offline. The transport pill owns that state.
      await engine.enqueueMessage(text);
    } catch {
      if (commsEngine !== engine) return;
      messages.set(messages.peek().filter((m) => m.id !== optimisticId));
      // Preserve a newer draft and leave the failed text available to copy.
      const newerDraft = messageField.value;
      if (!newerDraft) messageField.value = draft;
      sendError.set(
        newerDraft
          ? `Couldn’t confirm that “${text}” was queued. Check the conversation before retrying.`
          : 'Couldn’t confirm that your message was queued. Check the conversation before retrying.',
      );
    } finally {
      sending = false;
      if (commsEngine === engine) setSending(false);
    }
  }

  function joinRoom(): void {
    if (typeof WebSocket === 'undefined') return;
    connecting.set(true);
    errorMsg.set(null);
    const me = currentUser();
    const wsUrl = chatSocketUrl(roomId);
    commsEngine = new CommsSyncEngine({
      apiBaseUrl: resolveGreenPutApiBase(),
      roomId,
      userId: me.id,
      userName: me.name,
      wsUrl,
      onEvents: (events) => {
        mergeCommsEvents(events);
      },
      onPeerMessage: (msg) => {
        handlePeerMessage(msg);
      },
      onPresence: (list) => {
        const selfId = currentUser().id;
        participants.set(
          list
            .filter((p) => p.userId !== selfId)
            .map((p) => ({ userId: p.userId, name: p.name, tracks: [] })),
        );
      },
      onStatusChange: (status) => {
        transportStatus.set(status);
        joined.set(status.wsConnected);
        if (status.wsConnected) {
          connecting.set(false);
        }
      },
      onRawWsMessage: (frame) => {
        handleMessage(frame);
      },
    });
    void commsEngine.start();
  }

  function handleMessage(msg: Record<string, unknown>): void {
    const type = String(msg['type']);
    switch (type) {
      case 'room-state': {
        const history = msg['messages'] as ChatMessage[] | undefined;
        if (history) messages.set(history);
        const existing = msg['participants'] as RemoteParticipant[] | undefined;
        if (existing) {
          participants.set(
            existing.filter((p) => p.userId !== currentUser().id),
          );
        }
        sendMessage('read-receipt', { roomId });
        break;
      }
      case 'participant-joined': {
        participants.set([
          ...participants.peek(),
          {
            userId: String(msg['userId']),
            name: String(msg['name']),
            tracks: [],
          },
        ]);
        break;
      }
      case 'participant-left': {
        const id = String(msg['userId']);
        participants.set(participants.peek().filter((p) => p.userId !== id));
        break;
      }
      case 'text': {
        const senderId = String(msg['userId']);
        if (senderId === currentUser().id) break;
        messages.set([
          ...messages.peek(),
          {
            id: String(msg['id']),
            userId: senderId,
            userName: String(msg['userName']),
            content: String(msg['content']),
            createdAt: String(msg['createdAt']),
          },
        ]);
        sendMessage('read-receipt', { roomId });
        break;
      }
      case 'typing': {
        const id = String(msg['userId']);
        const name = String(msg['name']);
        if (id === currentUser().id) break;
        const current = typingUsers.peek();
        if (!current.includes(name)) typingUsers.set([...current, name]);
        const existing = typingClearTimers.get(id);
        if (existing) clearTimeout(existing);
        typingClearTimers.set(
          id,
          setTimeout(() => {
            typingUsers.set(typingUsers.peek().filter((n) => n !== name));
            typingClearTimers.delete(id);
          }, TYPING_CLEAR_MS),
        );
        break;
      }
      case 'read-receipt': {
        const receipt: ReadReceipt = {
          userId: String(msg['userId']),
          name: String(msg['name']),
          lastReadAt: String(msg['lastReadAt']),
        };
        const filtered = readReceipts
          .peek()
          .filter((r) => r.userId !== receipt.userId);
        readReceipts.set([...filtered, receipt]);
        break;
      }
    }
  }

  async function startCall(): Promise<void> {
    errorMsg.set(null);
    if (typeof navigator === 'undefined' || !navigator.mediaDevices) {
      errorMsg.set('Camera + microphone access requires HTTPS.');
      return;
    }
    try {
      // The Calls session first, the camera second: a workspace whose API
      // Worker has no CALLS_APP_ID answers 503 CALLS_NOT_CONFIGURED, and
      // that is said plainly here before anyone is asked for their camera.
      const sessionRes = await deps.chat.createSession(roomId);
      sessionId = sessionRes.data.sessionId ?? null;
      if (!sessionId) throw new Error('No session ID returned.');

      localStream = await navigator.mediaDevices.getUserMedia({
        audio: true,
        video: true,
      });
      localVideo.srcObject = localStream;

      pc = new RTCPeerConnection({
        iceServers: [{ urls: 'stun:stun.cloudflare.com:3478' }],
      });
      const transceivers: { mid: string; kind: string; trackName: string }[] =
        [];
      const me = currentUser();
      for (const track of localStream.getTracks()) {
        const transceiver = pc.addTransceiver(track, { direction: 'sendonly' });
        transceivers.push({
          mid: transceiver.mid ?? '0',
          kind: track.kind,
          trackName: `${me.name}-${track.kind}`,
        });
      }
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      const publishRes = await deps.chat.publishTracks(roomId, {
        sessionId,
        sdpOffer: offer.sdp ?? '',
        tracks: transceivers.map((t) => ({
          location: 'local',
          mid: t.mid,
          trackName: t.trackName,
        })),
      });
      if (publishRes.data.sdpAnswer) {
        await pc.setRemoteDescription({
          type: 'answer',
          sdp: publishRes.data.sdpAnswer,
        });
      }
      sendMessage('session-created', { sessionId });
      sendMessage('tracks-published', {
        tracks: transceivers.map((t) => ({
          trackName: t.trackName,
          mid: t.mid,
          kind: t.kind,
        })),
      });
      callActive.set(true);
    } catch (err) {
      errorMsg.set(
        err instanceof Error &&
          'code' in err &&
          err.code === 'CALLS_NOT_CONFIGURED'
          ? VIDEO_UNAVAILABLE_MESSAGE
          : err instanceof Error
            ? err.message
            : 'Could not start call.',
      );
      sessionId = null;
      stopLocalStream();
    }
  }

  function toggleAudio(): void {
    if (!localStream) return;
    const track = localStream.getAudioTracks()[0];
    if (!track) return;
    track.enabled = !track.enabled;
    audioEnabled.set(track.enabled);
  }
  function toggleVideo(): void {
    if (!localStream) return;
    const track = localStream.getVideoTracks()[0];
    if (!track) return;
    track.enabled = !track.enabled;
    videoEnabled.set(track.enabled);
  }
  function stopLocalStream(): void {
    localStream?.getTracks().forEach((t) => t.stop());
    localStream = null;
    localVideo.srcObject = null;
  }
  function hangup(): void {
    pc?.close();
    pc = null;
    sessionId = null;
    stopLocalStream();
    callActive.set(false);
  }

  cleanups.push(
    on(startCallBtn, 'click', () => {
      void startCall();
    }),
    on(audioToggle, 'click', toggleAudio),
    on(videoToggle, 'click', toggleVideo),
    on(hangupBtn, 'click', hangup),
  );

  joinRoom();

  return {
    element: root,
    dispose: () => {
      commsEngine?.dispose();
      commsEngine = null;
      hangup();
      typingClearTimers.forEach((t) => clearTimeout(t));
      typingClearTimers.clear();
      roomResource.dispose();
      for (const fn of cleanups) fn();
    },
  };
}

function participantNode(name: string, self: boolean): HTMLElement {
  const initials = name
    .split(/\s+/)
    .map((part) => part[0] ?? '')
    .slice(0, 2)
    .join('')
    .toUpperCase();
  return el(
    'div',
    { 'data-bn-participant': '' },
    el('span', { 'data-bn-avatar': '', 'aria-hidden': 'true' }, initials),
    el(
      'div',
      {},
      el('strong', {}, name),
      self ? el('span', { 'data-bn-secondary': '' }, 'You') : null,
    ),
  );
}
