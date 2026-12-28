/**
 * `/portal` & `/portal/chat/:id` — Multi-Provider Consumer / Homeowner Portal.
 *
 * Supports first-class global consumers (`consumer_accounts`) connected to zero,
 * one, or many service providers via `consumer_provider_links`:
 *   - Enroll a consumer Passkey (`/api/portal/webauthn/register/*`)
 *   - Connect with additional service providers (`/api/portal/providers/:id/connect`)
 *   - Switch across all connected provider conversations backed by live WebRTC
 *     `RTCDataChannel` P2P + IndexedDB sync (`CommsSyncEngine`)
 *   - View Jobs, Estimates, and Invoices across all linked providers
 */

import { effect, signal } from '@basenative/runtime';
import { resolveGreenPutApiBase } from '@basenative/fetch';
import { platformMark } from '../../brand.generated.js';
import { startRegistration } from '@simplewebauthn/browser';
import type { PublicKeyCredentialCreationOptionsJSON } from '@simplewebauthn/types';
import {
  CommsSyncEngine,
  type CommsEngineStatus,
  type CommsEvent,
  type PeerMessage,
} from '@greenput/shared/comms';
import { multilinePicker } from '@greenput/shared/design';
import type { PlatformDeps } from '../../deps.js';
import { adoptSheet, defineSheet } from '../../styles/sheet.js';
import { clear, el, on, type Cleanup } from '../../lib/dom.js';
import { formatRelativeTime } from '../../lib/format.js';
import type { RouteView } from '../types.js';

interface PortalIdentity {
  readonly id: string;
  readonly email: string;
  readonly firstName: string;
  readonly lastName: string;
  readonly isGlobal: boolean;
}

interface ConnectedProvider {
  readonly workspaceId: string;
  readonly name: string;
}

interface ProviderDirectoryItem {
  readonly id: string;
  readonly name: string;
  readonly trade: string;
  readonly city: string;
  readonly state: string;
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
  readonly status?: string;
  readonly total?: number;
  readonly job_number?: string;
  readonly estimate_number?: string;
  readonly providerName?: string;
}

interface DisplayMessage {
  readonly id: string;
  readonly clientId?: string;
  readonly seq?: number;
  readonly senderId: string;
  readonly senderName: string;
  readonly content: string;
  readonly createdAt: string;
  readonly viaP2p?: boolean;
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
  background: var(--gp-bg);
  color: var(--gp-text);
}
[data-gp-portal-header] {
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
  display: inline-flex;
  align-items: center;
  gap: var(--gp-space-2);
  font-weight: var(--gp-weight-bold);
  color: var(--gp-text-strong);
  text-decoration: none;
}
[data-gp-portal-user] {
  display: inline-flex;
  align-items: center;
  flex-wrap: wrap;
  gap: var(--gp-space-2);
  font-size: var(--gp-text-sm);
  color: var(--gp-text-muted);
}
[data-gp-portal-main] {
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
[data-gp-portal-pill][data-gp-p2p] {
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
[data-gp-portal-connect] {
  display: grid;
  gap: var(--gp-space-2);
  padding: var(--gp-space-3) var(--gp-space-4);
  border-top: 1px solid var(--gp-rule);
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
[data-gp-portal-composer] input { flex: 1; }
[data-gp-portal-side] {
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
  display: flex;
  justify-content: space-between;
  gap: var(--gp-space-2);
  padding-block: var(--gp-space-1);
  border-bottom: 1px solid var(--gp-rule);
}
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
  [data-gp-portal-main] { grid-template-columns: 1fr; }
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
  const connectedProviders = signal<ConnectedProvider[]>([]);
  const directoryProviders = signal<ProviderDirectoryItem[]>([]);
  const rooms = signal<PortalRoom[]>([]);
  const activeRoom = signal<PortalRoom | null>(null);
  const messages = signal<DisplayMessage[]>([]);
  const jobs = signal<PortalSummaryRow[]>([]);
  const estimates = signal<PortalSummaryRow[]>([]);
  const invoices = signal<PortalSummaryRow[]>([]);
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

  // ── Left Sidebar: Provider conversations & "Connect with a provider" ──
  const roomsList = el('ul', {
    'data-gp-portal-rooms': '',
    'data-testid': 'portal-rooms-list',
  });

  const connectSelect = el('select', {
    id: 'portal-connect-provider',
    'aria-label': 'Choose a service provider to connect',
    'data-bn-input': '',
    'data-testid': 'portal-connect-select',
  }) as HTMLSelectElement;
  const providerChoice = multilinePicker(connectSelect);
  cleanups.push(providerChoice.dispose);

  const connectBtn = el(
    'button',
    {
      type: 'button',
      'data-bn-button': '',
      'data-bn-variant': 'secondary',
      'data-testid': 'portal-connect-button',
    },
    'Connect provider',
  ) as HTMLButtonElement;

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
    el(
      'div',
      { 'data-gp-portal-connect': '', 'data-testid': 'portal-connect-panel' },
      el(
        'label',
        { for: 'portal-connect-provider', 'data-bn-field': '' },
        'Add a service provider',
        providerChoice.element,
      ),
      connectBtn,
    ),
  );

  // ── Center: Live WebRTC / Offline-First Chat ───────────────────
  const chatHeading = el(
    'h1',
    { 'data-testid': 'portal-chat-heading' },
    'Messages',
  );
  const transportPill = el(
    'span',
    {
      'data-gp-portal-pill': '',
      'data-bn-entry-state': '',
      'data-testid': 'portal-transport-status',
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
    placeholder: 'Message your service provider…',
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
      const st = status();
      const room = activeRoom();
      if (!room) {
        transportPill.removeAttribute('data-gp-p2p');
        transportPill.textContent = 'No provider selected';
        return;
      }
      const parts: string[] = [];
      if (st.p2pPeers > 0) {
        parts.push(
          `WebRTC P2P (${st.p2pPeers} ${st.p2pPeers === 1 ? 'peer' : 'peers'})`,
        );
        transportPill.setAttribute('data-gp-p2p', '');
      } else {
        transportPill.removeAttribute('data-gp-p2p');
        parts.push(st.wsConnected ? 'WebSocket' : 'Offline');
      }
      parts.push(st.isLeader ? 'Leader' : 'Follower');
      if (st.outboxCount > 0) {
        parts.push(`${st.outboxCount} queued`);
      }
      transportPill.textContent = parts.join(' · ');
    }).dispose,
    effect(() => {
      const list = rooms();
      const current = activeRoom();
      clear(roomsList);
      if (list.length === 0) {
        roomsList.append(
          el('li', { 'data-bn-secondary': '' }, 'No conversations yet.'),
        );
        return;
      }
      for (const room of list) {
        const btn = el(
          'button',
          {
            type: 'button',
            'aria-current': current?.id === room.id ? 'true' : 'false',
            'data-testid': `portal-room-${room.id}`,
          },
          el('strong', {}, room.providerName ?? room.name),
          el('small', {}, `Room ${room.id.slice(0, 8)}`),
        );
        btn.addEventListener('click', () => {
          const me = identity();
          if (!me || activeRoom()?.id === room.id) return;
          messages.set([]);
          activeRoom.set(room);
          startComms(room, me);
        });
        roomsList.append(el('li', {}, btn));
      }
    }).dispose,
    effect(() => {
      const all = directoryProviders();
      const linkedIds = new Set(connectedProviders().map((p) => p.workspaceId));
      clear(connectSelect);
      const available = all.filter((p) => !linkedIds.has(p.id));
      if (available.length === 0) {
        connectSelect.append(
          el('option', { value: '' }, 'All listed providers connected'),
        );
        connectBtn.disabled = true;
        return;
      }
      connectBtn.disabled = false;
      for (const p of available) {
        const loc = [p.city, p.state].filter(Boolean).join(', ');
        const label = [p.name, p.trade ? `(${p.trade})` : '', loc]
          .filter(Boolean)
          .join(' — ');
        connectSelect.append(el('option', { value: p.id }, label));
      }
    }).dispose,
    effect(() => {
      const msg = errorMsg();
      if (msg) {
        errorBanner.textContent = msg;
        errorBanner.removeAttribute('hidden');
      } else {
        errorBanner.textContent = '';
        errorBanner.setAttribute('hidden', '');
      }
    }).dispose,
    effect(() => {
      const list = messages();
      const me = identity();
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
              ? 'No messages yet. Say hello to start a live WebRTC conversation.'
              : 'Choose a provider to start a conversation.',
          ),
        );
        return;
      }
      for (const m of list) {
        const own = selfIds.has(m.senderId);
        const meta = [
          formatRelativeTime(m.createdAt),
          m.viaP2p ? 'P2P' : null,
          typeof m.seq === 'number' ? `#${m.seq}` : null,
        ]
          .filter(Boolean)
          .join(' · ');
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
            el('small', {}, meta),
          ),
        );
      }
      requestAnimationFrame(() => {
        messagesBox.scrollTop = messagesBox.scrollHeight;
      });
    }).dispose,
    effect(() => {
      renderSummaryList(jobsList, jobs(), 'No scheduled jobs yet.');
    }).dispose,
    effect(() => {
      renderSummaryList(estimatesList, estimates(), 'No estimates yet.');
    }).dispose,
    effect(() => {
      renderSummaryList(invoicesList, invoices(), 'No invoices yet.');
    }).dispose,
  );

  function mergeCommsEvents(events: readonly CommsEvent[]): void {
    const existing = messages.peek();
    const p2pClients = new Set(
      existing.filter((m) => m.viaP2p && m.clientId).map((m) => m.clientId!),
    );
    const synced: DisplayMessage[] = events.map((ev) => ({
      id: ev.id,
      clientId: ev.clientId,
      seq: ev.seq,
      senderId: ev.senderId,
      senderName: ev.senderName,
      content: ev.payload,
      createdAt: ev.createdAt,
      viaP2p: p2pClients.has(ev.clientId),
    }));
    const syncedClients = new Set(events.map((ev) => ev.clientId));
    const pending = existing.filter(
      (m) =>
        (m.clientId && !syncedClients.has(m.clientId)) ||
        (!m.clientId &&
          !events.some(
            (ev) => ev.senderId === m.senderId && ev.payload === m.content,
          )),
    );
    const merged = [...synced, ...pending].sort((a, b) => {
      if (typeof a.seq === 'number' && typeof b.seq === 'number') {
        return a.seq - b.seq;
      }
      return a.createdAt.localeCompare(b.createdAt);
    });
    messages.set(merged);
  }

  function handlePeerMessage(msg: PeerMessage): void {
    const current = messages.peek();
    const idx = current.findIndex((m) => m.clientId === msg.clientId);
    if (idx >= 0) {
      messages.set(
        current.map((m, i) => (i === idx ? { ...m, viaP2p: true } : m)),
      );
      return;
    }
    messages.set([
      ...current,
      {
        id: msg.clientId,
        clientId: msg.clientId,
        senderId: msg.senderId,
        senderName: msg.senderName,
        content: msg.payload,
        createdAt: msg.createdAt,
        viaP2p: true,
      },
    ]);
  }

  function startComms(room: PortalRoom, me: PortalIdentity): void {
    engine?.dispose();
    engine = new CommsSyncEngine({
      apiBaseUrl: apiBase,
      commsApiPrefix: '/api/portal/comms',
      roomId: room.id,
      userId: senderIdentifier(me),
      userName: `${me.firstName} ${me.lastName}`.trim() || me.email,
      wsUrl: portalChatSocketUrl(room.id),
      onEvents: (events) => mergeCommsEvents(events),
      onPeerMessage: (msg) => handlePeerMessage(msg),
      onStatusChange: (st) => status.set(st),
    });
    void engine.start();
  }

  async function refreshSummaryAndRooms(me: PortalIdentity): Promise<void> {
    const [roomsRes, jobsRes, estRes, invRes] = await Promise.all([
      fetch(`${apiBase}/api/portal/rooms`, { credentials: 'include' }),
      fetch(`${apiBase}/api/portal/jobs`, { credentials: 'include' }),
      fetch(`${apiBase}/api/portal/estimates`, { credentials: 'include' }),
      fetch(`${apiBase}/api/portal/invoices`, { credentials: 'include' }),
    ]);

    if (jobsRes.ok) {
      const j = (await jobsRes.json()) as { data?: PortalSummaryRow[] };
      jobs.set(j.data ?? []);
    }
    if (estRes.ok) {
      const e = (await estRes.json()) as { data?: PortalSummaryRow[] };
      estimates.set(e.data ?? []);
    }
    if (invRes.ok) {
      const inv = (await invRes.json()) as { data?: PortalSummaryRow[] };
      invoices.set(inv.data ?? []);
    }
    if (roomsRes.ok) {
      const r = (await roomsRes.json()) as { data?: PortalRoom[] };
      const roomList = r.data ?? [];
      rooms.set(roomList);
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
  }

  async function hydrate(): Promise<void> {
    try {
      const [meRes, dirRes] = await Promise.all([
        fetch(`${apiBase}/api/portal/me`, { credentials: 'include' }),
        fetch(`${apiBase}/api/portal/providers`, { credentials: 'include' }),
      ]);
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
          providers?: ConnectedProvider[];
          customer?: Omit<PortalIdentity, 'isGlobal'>;
          provider?: { id: string; name: string };
        };
      };

      const me: PortalIdentity = meBody.data.consumer
        ? { ...meBody.data.consumer, isGlobal: true }
        : { ...meBody.data.customer!, isGlobal: false };
      identity.set(me);

      if (meBody.data.providers) {
        connectedProviders.set(meBody.data.providers);
      } else if (meBody.data.provider) {
        connectedProviders.set([
          {
            workspaceId: meBody.data.provider.id,
            name: meBody.data.provider.name,
          },
        ]);
      }

      if (dirRes.ok) {
        const d = (await dirRes.json()) as { data?: ProviderDirectoryItem[] };
        directoryProviders.set(d.data ?? []);
      }

      await refreshSummaryAndRooms(me);
    } catch {
      errorMsg.set('Unable to reach GreenPut. Check your connection.');
    }
  }

  async function connectSelectedProvider(): Promise<void> {
    const workspaceId = connectSelect.value;
    const me = identity();
    if (!workspaceId || !me) return;
    errorMsg.set(null);
    connectBtn.disabled = true;
    try {
      const res = await fetch(
        `${apiBase}/api/portal/providers/${encodeURIComponent(workspaceId)}/connect`,
        { method: 'POST', credentials: 'include' },
      );
      const body = (await res.json().catch(() => ({}))) as {
        data?: {
          provider: { id: string; name: string };
          roomId: string;
        };
        error?: { message?: string };
      };
      if (!res.ok || !body.data) {
        errorMsg.set(
          body.error?.message ?? 'Could not connect to that service provider.',
        );
        return;
      }
      connectedProviders.set([
        ...connectedProviders.peek(),
        {
          workspaceId: body.data.provider.id,
          name: body.data.provider.name,
        },
      ]);
      await refreshSummaryAndRooms(me);
      const createdRoom = rooms.peek().find((r) => r.id === body.data!.roomId);
      if (createdRoom) {
        messages.set([]);
        activeRoom.set(createdRoom);
        startComms(createdRoom, me);
      }
    } catch {
      errorMsg.set('Network error while connecting to provider.');
    } finally {
      connectBtn.disabled = false;
    }
  }

  async function enrollPasskey(): Promise<void> {
    errorMsg.set(null);
    headerNotice.set(null);
    enrollPasskeyBtn.disabled = true;
    try {
      const optRes = await fetch(
        `${apiBase}/api/portal/webauthn/register/options`,
        {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: '{}',
        },
      );
      if (!optRes.ok) {
        errorMsg.set('Could not start passkey enrollment.');
        return;
      }
      const optBody = (await optRes.json()) as {
        data: PublicKeyCredentialCreationOptionsJSON;
      };
      const attestation = await startRegistration({
        optionsJSON: optBody.data,
      });
      const verifyRes = await fetch(
        `${apiBase}/api/portal/webauthn/register/verify`,
        {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(attestation),
        },
      );
      if (!verifyRes.ok) {
        errorMsg.set('Could not verify passkey registration.');
        return;
      }
      headerNotice.set('Passkey saved to your account.');
    } catch (err) {
      if (err instanceof Error && err.name === 'NotAllowedError') {
        headerNotice.set('Passkey enrollment cancelled.');
      } else {
        errorMsg.set('Failed to enroll passkey on this device.');
      }
    } finally {
      enrollPasskeyBtn.disabled = false;
    }
  }

  cleanups.push(
    on(composer, 'submit', (event) => {
      event.preventDefault();
      const text = input.value.trim();
      const me = identity();
      if (!text || !me || !engine) return;
      messages.set([
        ...messages.peek(),
        {
          id: crypto.randomUUID(),
          senderId: senderIdentifier(me),
          senderName: `${me.firstName} ${me.lastName}`.trim(),
          content: text,
          createdAt: new Date().toISOString(),
        },
      ]);
      input.value = '';
      void engine.enqueueMessage(text);
    }),
    on(connectBtn, 'click', () => {
      void connectSelectedProvider();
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
      engine?.dispose();
      engine = null;
      for (const fn of cleanups) fn();
    },
  };
}

function renderSummaryList(
  target: HTMLElement,
  rows: readonly PortalSummaryRow[],
  emptyText: string,
): void {
  clear(target);
  if (rows.length === 0) {
    target.append(el('li', { 'data-bn-secondary': '' }, emptyText));
    return;
  }
  for (const row of rows) {
    const label = [
      row.title ?? row.job_number ?? row.estimate_number ?? row.id.slice(0, 8),
      row.providerName ? `(${row.providerName})` : null,
    ]
      .filter(Boolean)
      .join(' ');
    const meta = [
      row.status,
      typeof row.total === 'number' ? `$${row.total.toFixed(2)}` : null,
    ]
      .filter(Boolean)
      .join(' · ');
    target.append(el('li', {}, el('span', {}, label), el('strong', {}, meta)));
  }
}
