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
import {
  createResource,
  isApiError,
  resolveGreenPutApiBase,
} from '@basenative/fetch';
import { GP_ICON_BACK } from '@greenput/shared/design';
import { fromHtml } from '../../lib/html.js';
import type { ChatMessage, ChatRoom } from '@greenput/shared/models';
import {
  CommsSyncEngine,
  generateUuidV7,
  type OutboxItem,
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
  pending?:
    'Queuing…' | 'Queued' | 'Waiting to retry' | 'Couldn’t send' | 'Syncing…';
}

const TYPING_CLEAR_MS = 3000;

/** What the route says when the API answers `CALLS_NOT_CONFIGURED`. */
export const VIDEO_UNAVAILABLE_MESSAGE =
  'Video calling is not set up for this workspace yet. You can still send messages.';

function videoCallError(error: unknown): string {
  if (isApiError(error)) {
    if (error.code === 'CALLS_NOT_CONFIGURED') return VIDEO_UNAVAILABLE_MESSAGE;
    if (error.status === 402) {
      return 'A billing issue is blocking video calls. You can still send messages.';
    }
    if (error.status === 401 || error.status === 403) {
      return 'You do not have access to start a video call in this chat.';
    }
  }
  if (error instanceof DOMException) {
    if (error.name === 'NotAllowedError') {
      return 'Allow camera and microphone access in your browser, then try again.';
    }
    if (error.name === 'NotFoundError' || error.name === 'NotReadableError') {
      return 'Check that your camera and microphone are connected and available, then try again.';
    }
  }
  return 'Couldn’t start the video call. Try again or send a message.';
}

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
  display: grid;
  grid-template-areas: 'subject actions' 'status actions';
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: center;
  padding: var(--gp-space-3) var(--gp-space-5);
  border-bottom: 1px solid var(--gp-rule);
  gap: var(--gp-space-3);
}
[data-bn-chat-header] > div:first-child {
  grid-area: subject;
  min-inline-size: 0;
  overflow-wrap: anywhere;
}
[data-bn-chat-header] [data-bn-status-group] { grid-area: status; }
[data-bn-chat-header] [data-bn-call-actions] { grid-area: actions; }
[data-bn-chat-header] h1 {
  margin: 0;
  font-family: var(--gp-font-display);
  font-size: var(--gp-text-xl);
}
[data-bn-chat-header] [data-bn-secondary] { font-size: var(--gp-text-sm); }
[data-bn-chat-header] [data-bn-chat-back] {
  display: inline-flex;
  gap: var(--gp-space-1);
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
  grid-template-rows: auto minmax(0, 1fr);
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
  flex-wrap: wrap;
}
[data-bn-call-actions] [data-bn-button] { flex: 1 1 auto; }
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
[data-bn-transport-pill][hidden] { display: none; }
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
    grid-template-areas: 'subject' 'status' 'actions';
    grid-template-columns: minmax(0, 1fr);
    padding-inline: var(--gp-space-3);
    gap: var(--gp-space-1);
  }
  [data-bn-status-group] { justify-content: space-between; gap: var(--gp-space-1); }
  [data-bn-chat-body] { grid-template-columns: minmax(0, 1fr); }
  [data-bn-chat-body]:has([data-bn-call-area]:not([hidden])) {
    grid-template-rows: minmax(0, 1fr) auto;
  }
  [data-bn-chat-side]:not(:has([data-bn-call-area]:not([hidden]))),
  [data-bn-chat-side] [data-bn-participants] { display: none; }
  [data-bn-chat-side] { border-inline-start: 0; }
  [data-bn-call-area] video {
    width: auto;
    max-inline-size: 100%;
    max-block-size: calc(var(--gp-tap-min) * 2);
  }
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
  const outbox = signal<readonly OutboxItem[]>([]);
  const queuing = signal<DisplayChatMessage | null>(null);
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
    {
      href: '/chat',
      'aria-label': 'Back to messages',
      'data-bn-chat-back': '',
      'data-testid': 'chat-back',
    },
    fromHtml(GP_ICON_BACK),
    'Messages',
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
  const transportPill = el('span', {
    'data-bn-transport-pill': '',
    role: 'status',
    'data-testid': 'chat-transport-status',
  });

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

  const setStartingCall = bindPendingButton(startCallBtn, 'Starting call…');
  const callError = signal<string | null>(null);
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
      callActions,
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
          ? 'Live updates'
          : 'Live updates unavailable';
    }).dispose,
  );

  cleanups.push(
    effect(() => {
      const count = transportStatus().outboxCount;
      transportPill.textContent = count
        ? `${count} ${count === 1 ? 'message' : 'messages'} queued`
        : '';
      transportPill.toggleAttribute('hidden', count === 0);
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
      const me = currentUser();
      const byId = new Map<string, DisplayChatMessage>();
      const newMessage = queuing();
      if (newMessage) byId.set(newMessage.id, newMessage);
      for (const item of outbox()) {
        byId.set(item.clientId, {
          id: item.clientId,
          clientId: item.clientId,
          userId: me.id,
          userName: me.name,
          content: item.payload,
          createdAt: item.createdAt,
          pending: item.failed
            ? 'Couldn’t send'
            : item.attempts
              ? 'Waiting to retry'
              : 'Queued',
        });
      }
      for (const msg of messages()) byId.set(msg.clientId ?? msg.id, msg);
      const list = [...byId.values()].sort((a, b) =>
        typeof a.seq === 'number' && typeof b.seq === 'number'
          ? a.seq - b.seq
          : a.createdAt.localeCompare(b.createdAt),
      );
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
                msg.pending ??
                  (own && typeof msg.seq === 'number' ? 'Sent' : null),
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
      const message = [sendError(), errorMsg(), callError()]
        .filter(Boolean)
        .join(' ');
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
  let callAttempt: AbortController | null = null;
  const typingClearTimers = new Map<string, ReturnType<typeof setTimeout>>();

  function sendMessage(
    type: string,
    extra: Record<string, unknown> = {},
  ): void {
    commsEngine?.sendCustomWsFrame({ type, ...extra });
  }

  function mergeCommsEvents(events: readonly CommsEvent[]): void {
    const byId = new Map(
      messages.peek().map((msg) => [msg.clientId ?? msg.id, msg]),
    );
    for (const event of events) {
      byId.set(event.clientId, {
        id: event.id,
        clientId: event.clientId,
        seq: event.seq,
        userId: event.senderId,
        userName: event.senderName,
        content: event.payload,
        createdAt: event.createdAt,
      });
    }
    messages.set([...byId.values()]);
  }

  function handlePeerMessage(msg: PeerMessage): void {
    const current = messages.peek();
    if (current.some((item) => item.clientId === msg.clientId)) return;
    messages.set([
      ...current,
      {
        id: msg.clientId,
        clientId: msg.clientId,
        userId: msg.senderId,
        userName: msg.senderName,
        content: msg.payload,
        createdAt: msg.createdAt,
        pending: 'Syncing…',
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
    const clientId = generateUuidV7();
    sending = true;
    setSending(true);
    sendError.set(null);
    queuing.set({
      id: clientId,
      clientId,
      userId: me.id,
      userName: me.name,
      content: text,
      createdAt: new Date().toISOString(),
      pending: 'Queuing…',
    });
    messageField.value = '';
    try {
      await engine.enqueueMessage(text, clientId);
    } catch {
      if (commsEngine !== engine) return;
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
      if (commsEngine === engine) {
        queuing.set(null);
        setSending(false);
      }
    }
  }

  function joinRoom(userId: string, userName: string): void {
    connecting.set(true);
    errorMsg.set(null);
    const wsUrl = chatSocketUrl(roomId);
    const engine = new CommsSyncEngine({
      apiBaseUrl: resolveGreenPutApiBase(),
      roomId,
      userId,
      userName,
      wsUrl: typeof WebSocket === 'undefined' ? undefined : wsUrl,
      onOutboxChange: (pending) => {
        if (commsEngine === engine) outbox.set(pending);
      },
      onEvents: (events) => {
        if (commsEngine === engine) mergeCommsEvents(events);
      },
      onPeerMessage: (msg) => {
        if (commsEngine === engine) handlePeerMessage(msg);
      },
      onPresence: (list) => {
        if (commsEngine !== engine) return;
        const selfId = currentUser().id;
        participants.set(
          list
            .filter((p) => p.userId !== selfId)
            .map((p) => ({ userId: p.userId, name: p.name, tracks: [] })),
        );
      },
      onStatusChange: (status) => {
        if (commsEngine !== engine) return;
        transportStatus.set(status);
        joined.set(status.wsConnected);
        connecting.set(false);
      },
      onRawWsMessage: (frame) => {
        if (commsEngine === engine) handleMessage(frame);
      },
    });
    commsEngine = engine;
    void engine.start().catch(() => {
      if (commsEngine !== engine) return;
      connecting.set(false);
      errorMsg.set('Couldn’t open local messages. Reload to try again.');
    });
  }

  function handleMessage(msg: Record<string, unknown>): void {
    const type = String(msg['type']);
    switch (type) {
      case 'room-state': {
        const history = msg['messages'] as ChatMessage[] | undefined;
        if (history) {
          const byId = new Map(history.map((msg) => [msg.id, msg]));
          for (const msg of messages.peek()) byId.set(msg.id, msg);
          messages.set([...byId.values()]);
        }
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
    if (callAttempt || callActive.peek()) return;
    callError.set(null);
    if (typeof navigator.mediaDevices?.getUserMedia !== 'function') {
      callError.set(
        'Video calling requires a browser with secure camera and microphone access.',
      );
      return;
    }
    const attempt = new AbortController();
    callAttempt = attempt;
    const wasFocused = document.activeElement === startCallBtn;
    setStartingCall(true);
    try {
      // Check server readiness before requesting camera or microphone access.
      const sessionRes = await deps.chat.createSession(roomId);
      if (attempt.signal.aborted) return;
      const nextSessionId = sessionRes.data.sessionId;
      if (!nextSessionId) throw new Error('No session ID returned.');

      const media = await navigator.mediaDevices.getUserMedia({
        audio: true,
        video: true,
      });
      if (attempt.signal.aborted) {
        media.getTracks().forEach((track) => track.stop());
        return;
      }
      localStream = media;
      localVideo.srcObject = media;

      const connection = new RTCPeerConnection({
        iceServers: [{ urls: 'stun:stun.cloudflare.com:3478' }],
      });
      pc = connection;
      const transceivers: { mid: string; kind: string; trackName: string }[] =
        [];
      const me = currentUser();
      for (const track of localStream.getTracks()) {
        const transceiver = connection.addTransceiver(track, {
          direction: 'sendonly',
        });
        transceivers.push({
          mid: transceiver.mid ?? String(transceivers.length),
          kind: track.kind,
          trackName: `${me.name}-${track.kind}`,
        });
      }
      const offer = await connection.createOffer();
      if (attempt.signal.aborted) return;
      await connection.setLocalDescription(offer);
      if (attempt.signal.aborted) return;
      const publishRes = await deps.chat.publishTracks(roomId, {
        sessionId: nextSessionId,
        sdpOffer: offer.sdp ?? '',
        tracks: transceivers.map((t) => ({
          location: 'local',
          mid: t.mid,
          trackName: t.trackName,
        })),
      });
      if (attempt.signal.aborted) return;
      if (!publishRes.data.sdpAnswer)
        throw new Error('No video session answer.');
      await connection.setRemoteDescription({
        type: 'answer',
        sdp: publishRes.data.sdpAnswer,
      });
      if (attempt.signal.aborted) return;
      sendMessage('session-created', { sessionId: nextSessionId });
      sendMessage('tracks-published', {
        tracks: transceivers.map((t) => ({
          trackName: t.trackName,
          mid: t.mid,
          kind: t.kind,
        })),
      });
      callActive.set(true);
      if (wasFocused && document.activeElement === document.body)
        hangupBtn.focus();
    } catch (error) {
      if (attempt.signal.aborted) return;
      endCall();
      callError.set(videoCallError(error));
    } finally {
      if (callAttempt === attempt) {
        callAttempt = null;
        setStartingCall(false);
        if (
          !callActive.peek() &&
          wasFocused &&
          document.activeElement === document.body
        ) {
          startCallBtn.focus();
        }
      }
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
  function endCall(): void {
    pc?.close();
    pc = null;
    stopLocalStream();
    audioEnabled.set(true);
    videoEnabled.set(true);
    callActive.set(false);
  }

  function hangup(): void {
    callAttempt?.abort();
    callAttempt = null;
    setStartingCall(false);
    endCall();
  }

  cleanups.push(
    on(startCallBtn, 'click', () => {
      void startCall();
    }),
    on(audioToggle, 'click', toggleAudio),
    on(videoToggle, 'click', toggleVideo),
    on(hangupBtn, 'click', () => {
      hangup();
      startCallBtn.focus();
    }),
  );

  let sessionUserId: string | undefined;
  cleanups.push(
    effect(() => {
      const user = deps.auth.user();
      if (sessionUserId === user?.id) return;
      sessionUserId = user?.id;
      hangup();
      callError.set(null);
      commsEngine?.dispose();
      commsEngine = null;
      joined.set(false);
      participants.set([]);
      messages.set([]);
      outbox.set([]);
      queuing.set(null);
      if (user)
        joinRoom(
          user.id,
          `${user.firstName} ${user.lastName}`.trim() || user.email,
        );
    }).dispose,
  );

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
      self ? el('span', { 'data-bn-secondary': '' }, ' (you)') : null,
    ),
  );
}
