/**
 * `/portal` & `/portal/chat/:id` — Multi-Provider Consumer / Homeowner Portal.
 *
 * Supports first-class global consumers (`consumer_accounts`) connected to zero,
 * one, or many service providers via `consumer_provider_links`:
 *   - Enroll a consumer Passkey (`/api/portal/webauthn/register/*`)
 *   - Switch across all connected provider conversations backed by live WebRTC
 *     `RTCDataChannel` P2P + IndexedDB sync (`CommsSyncEngine`)
 *   - View Jobs, Estimates, and Invoices across all linked providers
 */

import { effect, signal } from '@basenative/runtime';
import { resolveGreenPutApiBase } from '@basenative/fetch';
import { platformMark } from '../../brand.generated.js';
import {
  customerPasskeyGuidance,
  enrollCustomerPasskey,
} from './customer-passkey.js';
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
import { clear, el, on, type Cleanup } from '../../lib/dom.js';
import { formatCurrency, formatRelativeTime } from '../../lib/format.js';
import { bindPendingButton } from '../shared/pending.js';
import type { RouteView } from '../types.js';

interface PortalIdentity {
  readonly id: string;
  readonly email: string;
  readonly firstName: string;
  readonly lastName: string;
  readonly isGlobal: boolean;
}

interface PortalRoom {
  readonly id: string;
  readonly name: string;
  readonly workspaceId?: string;
  readonly providerName?: string;
  readonly createdAt: string;
}

interface PortalSummaryRow {
  readonly id: string;
  readonly title?: string;
  readonly workspaceId?: string;
  readonly status?: string;
  readonly total?: number;
  readonly job_number?: string;
  readonly estimate_number?: string;
  readonly scheduled_start?: string | null;
  readonly scheduled_end?: string | null;
  readonly valid_until?: string | null;
  readonly sent_at?: string | null;
  readonly accepted_at?: string | null;
  readonly invoiced_at?: string | null;
  readonly paid_at?: string | null;
  readonly providerName?: string;
}

type PortalList<T> = readonly T[] | 'loading' | 'unavailable';
type SummaryKind = 'jobs' | 'estimates' | 'invoices';

interface DisplayMessage {
  readonly id: string;
  readonly clientId?: string;
  readonly seq?: number;
  readonly senderId: string;
  readonly senderName: string;
  readonly content: string;
  readonly createdAt: string;
  readonly pending?:
    'Queuing…' | 'Queued' | 'Waiting to retry' | 'Couldn’t send' | 'Syncing…';
}

export function portalChatSocketUrl(
  roomId: string,
  options: {
    readonly apiBase?: string;
    readonly location?: { readonly protocol: string; readonly host: string };
  } = {},
): string {
  const apiBase = options.apiBase ?? resolveGreenPutApiBase();
  const loc = options.location ?? window.location;
  const origin = apiBase
    ? apiBase.replace(/^http/, 'ws')
    : `${loc.protocol === 'https:' ? 'wss:' : 'ws:'}//${loc.host}`;
  return `${origin}/api/portal/rooms/${encodeURIComponent(roomId)}/ws`;
}

const PORTAL_HOME_SHEET = defineSheet(`
[data-gp-portal-shell] {
  min-height: 100dvh;
  display: grid;
  grid-template-rows: auto 1fr;
  min-inline-size: 0;
  background: var(--gp-bg);
  color: var(--gp-text);
}
[data-gp-portal-header] {
  min-inline-size: 0;
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: var(--gp-space-3);
  padding: var(--gp-space-3) var(--gp-gutter);
  background: var(--gp-surface);
  border-bottom: 1px solid var(--gp-rule);
}
[data-gp-portal-brand] {
  min-inline-size: 0;
  overflow-wrap: anywhere;
  display: inline-flex;
  align-items: center;
  gap: var(--gp-space-2);
  font-weight: var(--gp-weight-bold);
  color: var(--gp-text-strong);
  text-decoration: none;
}
[data-gp-portal-user] {
  min-inline-size: 0;
  overflow-wrap: anywhere;
  display: inline-flex;
  align-items: center;
  flex-wrap: wrap;
  gap: var(--gp-space-2);
  font-size: var(--gp-text-sm);
  color: var(--gp-text-muted);
}
[data-gp-portal-main] {
  min-inline-size: 0;
  max-width: var(--gp-pane-max);
  width: 100%;
  margin-inline: auto;
  padding: var(--gp-space-5) var(--gp-gutter);
  display: grid;
  grid-template-columns: minmax(15rem, 19rem) minmax(0, 1.5fr) minmax(16rem, 1fr);
  gap: var(--gp-space-4);
  align-items: start;
}
[data-gp-portal-card] {
  min-inline-size: 0;
  grid-template-columns: minmax(0, 1fr);
  overflow-wrap: anywhere;
  background: var(--gp-surface);
  border: 1px solid var(--gp-rule);
  border-radius: var(--gp-radius-lg);
  overflow: hidden;
  display: grid;
}
[data-gp-portal-card-head] {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: var(--gp-space-2);
  padding: var(--gp-space-3) var(--gp-space-4);
  border-bottom: 1px solid var(--gp-rule);
}
[data-gp-portal-card-head] h1,
[data-gp-portal-card-head] h2 {
  min-inline-size: 0;
  overflow-wrap: anywhere;
  margin: 0;
  font-family: var(--gp-font-display);
  font-size: var(--gp-text-lg);
}
[data-gp-portal-pill] {
  display: inline-flex;
  align-items: center;
  gap: var(--gp-space-1);
  padding: 2px var(--gp-space-2);
  border-radius: var(--gp-radius-full);
  background: var(--gp-null-bg);
  font-size: var(--gp-text-xs);
  color: var(--gp-text-muted);
}
[data-gp-portal-pill][data-gp-connected] {
  background: var(--gp-surface-sunk);
  border: 1px solid var(--gp-success);
  color: var(--gp-primary-text);
  font-weight: var(--gp-weight-semibold);
}
[data-gp-portal-rooms] {
  list-style: none;
  margin: 0;
  padding: var(--gp-space-2);
  display: grid;
  gap: var(--gp-space-1);
}
[data-gp-portal-rooms] button {
  min-inline-size: 0;
  grid-template-columns: minmax(0, 1fr);
  overflow-wrap: anywhere;
  width: 100%;
  text-align: start;
  display: grid;
  gap: 2px;
  min-block-size: var(--gp-tap-min);
  padding: var(--gp-space-2) var(--gp-space-3);
  border-radius: var(--gp-radius-md);
  border: 1px solid transparent;
  background: transparent;
  color: var(--gp-text);
  cursor: pointer;
}
[data-gp-portal-rooms] button[aria-current='true'] {
  background: var(--gp-surface-sunk);
  border-color: var(--gp-primary);
  color: var(--gp-primary-text);
}
[data-gp-portal-rooms] small {
  color: var(--gp-text-muted);
  font-size: var(--gp-text-xs);
}
[data-gp-portal-messages] {
  min-height: 22rem;
  max-height: 55dvh;
  overflow-y: auto;
  padding: var(--gp-space-4);
  display: grid;
  gap: var(--gp-space-2);
  align-content: end;
}
[data-gp-portal-msg] {
  min-inline-size: 0;
  overflow-wrap: anywhere;
  max-width: 78%;
  padding: var(--gp-space-2) var(--gp-space-3);
  border-radius: var(--gp-radius-md);
  background: var(--gp-surface-sunk);
  display: grid;
  gap: 2px;
}
[data-gp-portal-msg][data-gp-own] {
  justify-self: end;
  background: var(--gp-primary);
  color: var(--gp-primary-fg);
}
[data-gp-portal-msg] strong {
  font-size: var(--gp-text-xs);
  opacity: 0.85;
}
[data-gp-portal-msg] small {
  font-size: var(--gp-text-2xs);
  opacity: 0.7;
}
[data-gp-portal-composer] {
  display: flex;
  gap: var(--gp-space-2);
  padding: var(--gp-space-3) var(--gp-space-4);
  border-top: 1px solid var(--gp-rule);
}
[data-gp-portal-composer][hidden] { display: none; }
[data-gp-portal-composer] input { flex: 1 1 0; min-inline-size: 0; }
[data-gp-portal-composer] button { flex: 0 0 auto; }
[data-gp-portal-side] {
  min-inline-size: 0;
  grid-template-columns: minmax(0, 1fr);
  display: grid;
  gap: var(--gp-space-4);
}
[data-gp-portal-list] {
  list-style: none;
  margin: 0;
  padding: var(--gp-space-3) var(--gp-space-4);
  display: grid;
  gap: var(--gp-space-2);
  font-size: var(--gp-text-sm);
}
[data-gp-portal-list] li {
  min-inline-size: 0;
  overflow-wrap: anywhere;
  display: flex;
  flex-direction: column;
  gap: var(--gp-space-1);
  padding-block: var(--gp-space-1);
  border-bottom: 1px solid var(--gp-rule);
}
[data-gp-portal-summary-meta] { display: flex; align-items: baseline; flex-wrap: wrap; justify-content: space-between; gap: var(--gp-space-2); }
[data-gp-portal-list] small { color: var(--gp-text-muted); }
[data-gp-portal-list] li:last-child { border-bottom: none; }
[data-gp-portal-notice] {
  padding: var(--gp-space-2) var(--gp-space-3);
  border-radius: var(--gp-radius-md);
  border: 1px solid var(--gp-success);
  background: var(--gp-surface-sunk);
  color: var(--gp-text);
  font-size: var(--gp-text-xs);
}
[data-gp-portal-notice][hidden] { display: none; }
@media (max-width: 68rem) {
  [data-gp-portal-main] { grid-template-columns: minmax(0, 1fr); }
}
`);

export interface PortalRouteParams {
  readonly id?: string;
}

export function renderPortalHomeRoute(
  deps: PlatformDeps,
  params: PortalRouteParams = {},
): RouteView {
  adoptSheet(PORTAL_HOME_SHEET);

  const apiBase = resolveGreenPutApiBase();
  const identity = signal<PortalIdentity | null>(null);
  const rooms = signal<PortalRoom[]>([]);
  const roomsState = signal<'loading' | 'ready' | 'unavailable'>('loading');
  const activeRoom = signal<PortalRoom | null>(null);
  const messages = signal<DisplayMessage[]>([]);
  const outbox = signal<readonly OutboxItem[]>([]);
  const queuing = signal<DisplayMessage | null>(null);
  const jobs = signal<PortalList<PortalSummaryRow>>('loading');
  const estimates = signal<PortalList<PortalSummaryRow>>('loading');
  const invoices = signal<PortalList<PortalSummaryRow>>('loading');
  const status = signal<CommsEngineStatus>({
    wsConnected: false,
    p2pPeers: 0,
    isLeader: true,
    outboxCount: 0,
  });
  const errorMsg = signal<string | null>(null);
  const headerNotice = signal<string | null>(null);
  const cleanups: Cleanup[] = [];
  let engine: CommsSyncEngine | null = null;
  let disposed = false;

  const brandMark = el('span', { 'aria-hidden': 'true' });
  brandMark.innerHTML = platformMark(26);

  const userLabel = el('span', { 'data-testid': 'portal-user-label' }, '');
  const headerNoticeBox = el('output', {
    'data-gp-portal-notice': '',
    role: 'status',
    'aria-live': 'polite',
    hidden: true,
    'data-testid': 'portal-passkey-status',
  });
  const enrollPasskeyBtn = el(
    'button',
    {
      type: 'button',
      'data-bn-button': '',
      'data-bn-variant': 'secondary',
      'data-testid': 'portal-enroll-passkey',
    },
    'Enroll Passkey',
  ) as HTMLButtonElement;
  const logoutBtn = el(
    'button',
    {
      type: 'button',
      'data-bn-button': '',
      'data-bn-variant': 'secondary',
      'data-testid': 'portal-logout',
    },
    'Sign out',
  ) as HTMLButtonElement;

  const header = el(
    'header',
    { 'data-gp-portal-header': '' },
    el(
      'a',
      { href: '/portal', 'data-gp-portal-brand': '' },
      brandMark,
      el('span', {}, 'GreenPut Customer Portal'),
    ),
    el(
      'div',
      { 'data-gp-portal-user': '' },
      userLabel,
      headerNoticeBox,
      enrollPasskeyBtn,
      logoutBtn,
    ),
  );

  // ── Left Sidebar: Provider conversations ──
  const roomsList = el('ul', {
    'data-gp-portal-rooms': '',
    'data-testid': 'portal-rooms-list',
  });

  const providersCard = el(
    'aside',
    {
      'data-gp-portal-card': '',
      'data-bn-entry-panel': '',
      'aria-label': 'Connected providers',
    },
    el(
      'div',
      { 'data-gp-portal-card-head': '' },
      el('h2', {}, 'Your providers'),
    ),
    roomsList,
  );

  // ── Center: Live WebRTC / Offline-First Chat ───────────────────
  const chatHeading = el(
    'h1',
    { tabindex: '-1', 'data-testid': 'portal-chat-heading' },
    'Messages',
  );
  const transportPill = el(
    'span',
    {
      'data-gp-portal-pill': '',
      'data-bn-entry-state': '',
      'data-testid': 'portal-transport-status',
      role: 'status',
    },
    'Select a provider',
  );
  const messagesBox = el('div', {
    'data-gp-portal-messages': '',
    'data-testid': 'portal-messages',
  });
  const input = el('input', {
    type: 'text',
    'data-bn-input': '',
    placeholder: 'Write a message…',
    'aria-label': 'Message',
    'data-testid': 'portal-chat-input',
  }) as HTMLInputElement;
  const sendBtn = el(
    'button',
    {
      type: 'submit',
      'data-bn-button': '',
      'data-bn-variant': 'primary',
      'data-testid': 'portal-chat-send',
    },
    'Send',
  ) as HTMLButtonElement;
  const setSending = bindPendingButton(sendBtn, 'Queuing…');
  // A provider switch must never move a draft or a late error into another room.
  const drafts = new Map<
    string,
    {
      text: string;
      sending: boolean;
      error: string | null;
      queuing?: DisplayMessage;
    }
  >();
  const sendError = signal<string | null>(null);
  const composer = el(
    'form',
    { 'data-gp-portal-composer': '' },
    input,
    sendBtn,
  );
  const errorBanner = el('output', {
    'data-bn-error': '',
    role: 'alert',
    hidden: true,
    'data-testid': 'portal-error',
  });

  const chatCard = el(
    'section',
    {
      'data-gp-portal-card': '',
      'data-bn-entry-panel': '',
      'aria-label': 'Messages with your provider',
    },
    el('div', { 'data-gp-portal-card-head': '' }, chatHeading, transportPill),
    errorBanner,
    messagesBox,
    composer,
  );

  // ── Right Sidebar: Jobs, Estimates, Invoices ───────────────────
  const jobsList = el('ul', {
    'data-gp-portal-list': '',
    'data-testid': 'portal-jobs-list',
  });
  const estimatesList = el('ul', {
    'data-gp-portal-list': '',
    'data-testid': 'portal-estimates-list',
  });
  const invoicesList = el('ul', {
    'data-gp-portal-list': '',
    'data-testid': 'portal-invoices-list',
  });

  const sideColumn = el(
    'aside',
    { 'data-gp-portal-side': '' },
    el(
      'section',
      { 'data-gp-portal-card': '', 'data-bn-entry-panel': '' },
      el('div', { 'data-gp-portal-card-head': '' }, el('h2', {}, 'Your jobs')),
      jobsList,
    ),
    el(
      'section',
      { 'data-gp-portal-card': '', 'data-bn-entry-panel': '' },
      el('div', { 'data-gp-portal-card-head': '' }, el('h2', {}, 'Estimates')),
      estimatesList,
    ),
    el(
      'section',
      { 'data-gp-portal-card': '', 'data-bn-entry-panel': '' },
      el('div', { 'data-gp-portal-card-head': '' }, el('h2', {}, 'Invoices')),
      invoicesList,
    ),
  );

  const root = el(
    'section',
    {
      'data-gp-portal-shell': '',
      'data-bn-inbox': '',
      'data-testid': 'portal-home',
    },
    header,
    el(
      'main',
      { 'data-gp-portal-main': '' },
      providersCard,
      chatCard,
      sideColumn,
    ),
  );

  function selectRoom(room: PortalRoom): void {
    const me = identity.peek();
    if (!me || !root.isConnected || !rooms.peek().includes(room)) return;
    if (activeRoom.peek()?.id === room.id) return;
    activeRoom.set(room);
    startComms(room, me);
  }

  function messageProvider(room: PortalRoom): void {
    selectRoom(room);
    chatHeading.focus();
  }

  function senderIdentifier(me: PortalIdentity | null): string {
    if (!me) return '';
    return me.isGlobal ? `consumer:${me.id}` : `customer:${me.id}`;
  }

  // ── Reactive rendering ─────────────────────────────────────────
  cleanups.push(
    effect(() => {
      const me = identity();
      const room = activeRoom();
      userLabel.textContent = me ? `${me.firstName} ${me.lastName}` : '';
      enrollPasskeyBtn.hidden = Boolean(me && !me.isGlobal);
      composer.hidden = !room;
      messagesBox.toggleAttribute('data-bn-entry-empty', !room);
      chatHeading.textContent = room?.providerName
        ? `Chat with ${room.providerName}`
        : room
          ? `Chat: ${room.name}`
          : 'Messages';
    }).dispose,
    effect(() => {
      const msg = headerNotice();
      if (msg) {
        headerNoticeBox.textContent = msg;
        headerNoticeBox.removeAttribute('hidden');
      } else {
        headerNoticeBox.textContent = '';
        headerNoticeBox.setAttribute('hidden', '');
      }
    }).dispose,
    effect(() => {
      const room = activeRoom();
      if (!room) {
        transportPill.removeAttribute('data-gp-connected');
        transportPill.textContent = 'No provider selected';
        return;
      }
      const st = status();
      const connected = st.wsConnected;
      transportPill.toggleAttribute('data-gp-connected', connected);
      const parts = [connected ? 'Live updates' : 'Live updates unavailable'];
      if (st.outboxCount > 0) {
        const label = st.outboxCount === 1 ? 'message' : 'messages';
        parts.push(`${st.outboxCount} ${label} queued`);
      }
      const message = parts.join(' · ');
      if (transportPill.textContent !== message) {
        transportPill.textContent = message;
      }
    }).dispose,
    effect(() => {
      const list = rooms();
      // Rebuild only when the room data changes, not when selection changes.
      clear(roomsList);
      if (list.length === 0) {
        const state = roomsState();
        roomsList.append(
          el(
            'li',
            { 'data-bn-secondary': '' },
            state === 'loading'
              ? 'Loading conversations…'
              : state === 'unavailable'
                ? 'Conversations are unavailable. Please try again later.'
                : 'No conversations yet.',
          ),
        );
        return;
      }
      for (const room of list) {
        const btn = el(
          'button',
          {
            type: 'button',
            'aria-current': 'false',
            'data-testid': `portal-room-${room.id}`,
          },
          el('strong', {}, room.providerName ?? room.name),
        );
        btn.addEventListener('click', () => selectRoom(room));
        roomsList.append(el('li', {}, btn));
      }
    }).dispose,
    effect(() => {
      const current = activeRoom();
      const list = rooms();
      list.forEach((room, index) => {
        roomsList.children[index]
          ?.querySelector('button')
          ?.setAttribute(
            'aria-current',
            current?.id === room.id ? 'true' : 'false',
          );
      });
    }).dispose,
    effect(() => {
      const msg = [sendError(), errorMsg()].filter(Boolean).join(' ');
      if (msg) {
        errorBanner.textContent = msg;
        errorBanner.removeAttribute('hidden');
      } else {
        errorBanner.textContent = '';
        errorBanner.setAttribute('hidden', '');
      }
    }).dispose,
    effect(() => {
      const me = identity();
      const byId = new Map<string, DisplayMessage>();
      const newMessage = queuing();
      if (newMessage) byId.set(newMessage.id, newMessage);
      for (const item of outbox()) {
        byId.set(item.clientId, {
          id: item.clientId,
          clientId: item.clientId,
          senderId: senderIdentifier(me),
          senderName: me
            ? `${me.firstName} ${me.lastName}`.trim() || me.email
            : '',
          content: item.payload,
          createdAt: item.createdAt,
          pending: item.failed
            ? 'Couldn’t send'
            : item.attempts
              ? 'Waiting to retry'
              : 'Queued',
        });
      }
      for (const message of messages()) {
        const key = message.clientId ?? message.id;
        if (!message.pending || !byId.has(key)) byId.set(key, message);
      }
      const list = [...byId.values()].sort((a, b) =>
        typeof a.seq === 'number' && typeof b.seq === 'number'
          ? a.seq - b.seq
          : a.createdAt.localeCompare(b.createdAt),
      );
      const selfIds = me
        ? new Set([`consumer:${me.id}`, `customer:${me.id}`])
        : new Set<string>();
      clear(messagesBox);
      if (list.length === 0) {
        messagesBox.append(
          el(
            'p',
            { 'data-bn-secondary': '' },
            activeRoom()
              ? 'No messages yet. Say hello to your provider.'
              : 'Choose a provider to start a conversation.',
          ),
        );
        return;
      }
      for (const m of list) {
        const own = selfIds.has(m.senderId);
        messagesBox.append(
          el(
            'article',
            {
              'data-gp-portal-msg': '',
              'data-gp-own': own ? '' : null,
              'data-testid': 'portal-chat-msg',
            },
            own ? null : el('strong', {}, m.senderName),
            el('span', {}, m.content),
            el(
              'small',
              {},
              [
                formatRelativeTime(m.createdAt),
                m.pending ?? (own && typeof m.seq === 'number' ? 'Sent' : null),
              ]
                .filter(Boolean)
                .join(' · '),
            ),
          ),
        );
      }
      requestAnimationFrame(() => {
        messagesBox.scrollTop = messagesBox.scrollHeight;
      });
    }).dispose,
    effect(() => {
      renderSummaryList(
        jobsList,
        jobs(),
        'jobs',
        'No scheduled jobs yet.',
        rooms(),
        messageProvider,
      );
    }).dispose,
    effect(() => {
      renderSummaryList(
        estimatesList,
        estimates(),
        'estimates',
        'No estimates yet.',
        rooms(),
        messageProvider,
      );
    }).dispose,
    effect(() => {
      renderSummaryList(
        invoicesList,
        invoices(),
        'invoices',
        'No invoices yet.',
        rooms(),
        messageProvider,
      );
    }).dispose,
  );

  function mergeCommsEvents(events: readonly CommsEvent[]): void {
    const byId = new Map(
      messages
        .peek()
        .map((message) => [message.clientId ?? message.id, message]),
    );
    for (const event of events) {
      byId.set(event.clientId, {
        id: event.id,
        clientId: event.clientId,
        seq: event.seq,
        senderId: event.senderId,
        senderName: event.senderName,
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
        senderId: msg.senderId,
        senderName: msg.senderName,
        content: msg.payload,
        createdAt: msg.createdAt,
        pending: 'Syncing…',
      },
    ]);
  }

  function startComms(room: PortalRoom, me: PortalIdentity): void {
    engine?.dispose();
    messages.set([]);
    outbox.set([]);
    const draft = drafts.get(room.id) ?? {
      text: '',
      sending: false,
      error: null,
    };
    drafts.set(room.id, draft);
    input.value = draft.text;
    setSending(draft.sending);
    queuing.set(draft.queuing ?? null);
    sendError.set(draft.error);
    const connection = new CommsSyncEngine({
      apiBaseUrl: apiBase,
      commsApiPrefix: '/api/portal/comms',
      roomId: room.id,
      userId: senderIdentifier(me),
      userName: `${me.firstName} ${me.lastName}`.trim() || me.email,
      wsUrl:
        typeof WebSocket === 'undefined'
          ? undefined
          : portalChatSocketUrl(room.id),
      onOutboxChange: (pending) => {
        if (engine === connection) outbox.set(pending);
      },
      onEvents: (events) => {
        if (engine === connection) mergeCommsEvents(events);
      },
      onPeerMessage: (msg) => {
        if (engine === connection) handlePeerMessage(msg);
      },
      onStatusChange: (st) => {
        if (engine === connection) status.set(st);
      },
    });
    engine = connection;
    status.set(engine.getStatus());
    void connection.start().catch(() => {
      if (engine !== connection) return;
      draft.error = 'Couldn’t open local messages. Reload to try again.';
      sendError.set(draft.error);
    });
  }

  async function getPortalList<T>(path: string): Promise<T[] | 'unavailable'> {
    try {
      const response = await fetch(`${apiBase}/api/portal/${path}`, {
        credentials: 'include',
      });
      if (!response.ok) return 'unavailable';
      const body = (await response.json()) as { data?: T[] };
      return Array.isArray(body.data) ? body.data : 'unavailable';
    } catch {
      return 'unavailable';
    }
  }

  async function refreshSummaryAndRooms(me: PortalIdentity): Promise<void> {
    const [roomList, jobList, estimateList, invoiceList] = await Promise.all([
      getPortalList<PortalRoom>('rooms'),
      getPortalList<PortalSummaryRow>('jobs'),
      getPortalList<PortalSummaryRow>('estimates'),
      getPortalList<PortalSummaryRow>('invoices'),
    ]);
    if (disposed) return;
    jobs.set(jobList);
    estimates.set(estimateList);
    invoices.set(invoiceList);
    if (roomList === 'unavailable') {
      roomsState.set('unavailable');
      return;
    }
    rooms.set(roomList);
    roomsState.set('ready');
    const selected =
      (params.id ? roomList.find((x) => x.id === params.id) : null) ??
      activeRoom() ??
      roomList[0] ??
      null;
    if (selected && activeRoom()?.id !== selected.id) {
      activeRoom.set(selected);
      startComms(selected, me);
    }
  }

  async function hydrate(): Promise<void> {
    try {
      const meRes = await fetch(`${apiBase}/api/portal/me`, {
        credentials: 'include',
      });
      if (disposed) return;
      if (meRes.status === 401) {
        await deps.router.navigate('/portal/login', { replace: true });
        return;
      }
      if (!meRes.ok) {
        errorMsg.set('Could not load your customer portal.');
        return;
      }
      const meBody = (await meRes.json()) as {
        data: {
          consumer?: Omit<PortalIdentity, 'isGlobal'>;
          customer?: Omit<PortalIdentity, 'isGlobal'>;
        };
      };

      if (disposed) return;
      const me: PortalIdentity = meBody.data.consumer
        ? { ...meBody.data.consumer, isGlobal: true }
        : { ...meBody.data.customer!, isGlobal: false };
      identity.set(me);

      await refreshSummaryAndRooms(me);
    } catch {
      errorMsg.set('Unable to reach GreenPut. Check your connection.');
    }
  }

  async function enrollPasskey(): Promise<void> {
    errorMsg.set(null);
    headerNotice.set(null);
    enrollPasskeyBtn.disabled = true;
    try {
      await enrollCustomerPasskey(apiBase);
      headerNotice.set('Passkey saved to your account.');
    } catch (err) {
      if (err instanceof Error && err.name === 'NotAllowedError') {
        headerNotice.set('Passkey enrollment cancelled.');
      } else {
        errorMsg.set(
          customerPasskeyGuidance(
            err,
            'Failed to enroll passkey on this device.',
          ),
        );
      }
    } finally {
      enrollPasskeyBtn.disabled = false;
    }
  }

  async function sendText(): Promise<void> {
    const room = activeRoom.peek();
    const draft = room && drafts.get(room.id);
    const value = input.value;
    const text = value.trim();
    const me = identity.peek();
    const connection = engine;
    if (!text || !me || !connection || !room || !draft || draft.sending) return;
    const clientId = generateUuidV7();
    draft.sending = true;
    setSending(true);
    draft.error = null;
    sendError.set(null);
    draft.queuing = {
      id: clientId,
      clientId,
      senderId: senderIdentifier(me),
      senderName: `${me.firstName} ${me.lastName}`.trim(),
      content: text,
      createdAt: new Date().toISOString(),
      pending: 'Queuing…',
    };
    queuing.set(draft.queuing);
    input.value = '';
    draft.text = '';
    try {
      await connection.enqueueMessage(text, clientId);
    } catch {
      if (!engine) return;
      draft.error = draft.text
        ? `Couldn’t confirm that “${text}” was queued. Check the conversation before retrying.`
        : 'Couldn’t confirm that your message was queued. Check the conversation before retrying.';
      if (!draft.text) draft.text = value;
      if (activeRoom.peek()?.id !== room.id) return;
      input.value = draft.text;
      sendError.set(draft.error);
    } finally {
      draft.sending = false;
      delete draft.queuing;
      if (engine && activeRoom.peek()?.id === room.id) {
        queuing.set(null);
        setSending(false);
      }
    }
  }

  cleanups.push(
    on(input, 'input', () => {
      const room = activeRoom.peek();
      const draft = room && drafts.get(room.id);
      if (draft) draft.text = input.value;
    }),
    on(composer, 'submit', (event) => {
      event.preventDefault();
      void sendText();
    }),
    on(enrollPasskeyBtn, 'click', () => {
      void enrollPasskey();
    }),
    on(logoutBtn, 'click', () => {
      void (async () => {
        await fetch(`${apiBase}/api/portal/logout`, {
          method: 'POST',
          credentials: 'include',
        }).catch(() => undefined);
        await deps.router.navigate('/portal/login', { replace: true });
      })();
    }),
  );

  void hydrate();

  return {
    element: root,
    dispose: () => {
      disposed = true;
      engine?.dispose();
      engine = null;
      for (const fn of cleanups) fn();
    },
  };
}

function dateLabel(value: string | null | undefined): string | null {
  if (!value) return null;
  // A date-only expiry is a calendar date, not midnight in the customer's
  // local timezone. Appointment timestamps, in contrast, include the local zone.
  const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(value);
  const timestamp = new Date(value);
  if (Number.isNaN(timestamp.getTime())) return null;
  const options: Intl.DateTimeFormatOptions = {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  };
  if (dateOnly) options.timeZone = 'UTC';
  else
    Object.assign(options, {
      hour: 'numeric',
      minute: '2-digit',
      timeZoneName: 'short',
    });
  return new Intl.DateTimeFormat('en-US', options).format(timestamp);
}

function renderSummaryList(
  target: HTMLElement,
  rows: PortalList<PortalSummaryRow>,
  kind: SummaryKind,
  emptyText: string,
  rooms: readonly PortalRoom[],
  onMessageProvider: (room: PortalRoom) => void,
): void {
  clear(target);
  if (typeof rows === 'string' || rows.length === 0) {
    const message =
      rows === 'loading'
        ? `Loading ${kind}…`
        : rows === 'unavailable'
          ? `Unable to load ${kind}. Please try again later.`
          : emptyText;
    target.append(
      el('li', { 'data-bn-secondary': '', role: 'status' }, message),
    );
    return;
  }
  for (const row of rows) {
    const title =
      row.title ?? row.job_number ?? row.estimate_number ?? 'Untitled record';
    const reference = row.job_number ?? row.estimate_number;
    const dates: [string, string | null | undefined][] =
      kind === 'jobs'
        ? [
            ['Appointment', row.scheduled_start],
            ['Scheduled end', row.scheduled_end],
          ]
        : kind === 'estimates'
          ? [
              ['Sent', row.sent_at],
              ['Valid until', row.valid_until],
              ['Accepted', row.accepted_at],
            ]
          : [
              ['Invoiced', row.invoiced_at],
              ['Paid', row.paid_at],
            ];
    const status = row.status
      ?.replaceAll('_', ' ')
      .replace(/^./, (letter) => letter.toUpperCase());
    const amount =
      typeof row.total === 'number' && Number.isFinite(row.total)
        ? formatCurrency(row.total, { cents: true })
        : null;

    // Match session-scoped lists by workspace, never by display name or record ID.
    const providerRooms = row.workspaceId
      ? rooms.filter((room) => room.workspaceId === row.workspaceId)
      : [];
    const room = providerRooms.length === 1 ? providerRooms[0] : undefined;
    const messageProvider = room
      ? el(
          'button',
          {
            type: 'button',
            'data-bn-button': '',
            'data-bn-variant': 'secondary',
            'aria-label': `Message provider about ${reference ?? title}`,
          },
          'Message provider',
        )
      : null;
    if (messageProvider && room) {
      messageProvider.addEventListener('click', () => {
        if (messageProvider.isConnected) onMessageProvider(room);
      });
    }

    target.append(
      el(
        'li',
        {},
        el('strong', { 'data-gp-portal-summary-title': '' }, title),
        row.providerName ? el('small', {}, row.providerName) : null,
        reference && reference !== title ? el('small', {}, reference) : null,
        el(
          'div',
          { 'data-gp-portal-summary-meta': '' },
          status ? el('span', {}, status) : null,
          amount ? el('strong', {}, `Total: ${amount}`) : null,
        ),
        ...dates.flatMap(([label, value]) => {
          const formatted = dateLabel(value);
          return formatted && value
            ? [
                el(
                  'small',
                  {},
                  `${label}: `,
                  el('time', { datetime: value }, formatted),
                ),
              ]
            : [];
        }),
        messageProvider,
      ),
    );
  }
}
