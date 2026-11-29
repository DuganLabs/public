/**
 * `/portal` & `/portal/chat/:id` — Consumer / Homeowner Portal.
 *
 * Gives signed-in consumers (`gp_portal` session cookie):
 *   - Live provider <-> consumer messaging backed by `CommsSyncEngine` +
 *     `CommsRtcTransport` (WebRTC `RTCDataChannel` P2P + WebSocket signaling +
 *     IndexedDB offline outbox + monotonic `seq` delta catch-up)
 *   - Overview of their Jobs, Estimates, and Invoices with their provider
 */

import { effect, signal } from '@basenative/runtime';
import { resolveGreenPutApiBase } from '@basenative/fetch';
import { greenputMark } from '@greenput/shared/design';
import {
  CommsSyncEngine,
  type CommsEngineStatus,
  type CommsEvent,
  type PeerMessage,
} from '@greenput/shared/comms';
import type { PlatformDeps } from '../../deps.js';
import { adoptSheet, defineSheet } from '../../styles/sheet.js';
import { clear, el, on, type Cleanup } from '../../lib/dom.js';
import { formatRelativeTime } from '../../lib/format.js';
import type { RouteView } from '../types.js';

interface PortalCustomer {
  readonly id: string;
  readonly email: string;
  readonly firstName: string;
  readonly lastName: string;
}

interface PortalProvider {
  readonly id: string;
  readonly name: string;
  readonly trade: string;
  readonly phone: string;
  readonly email: string;
}

interface PortalRoom {
  readonly id: string;
  readonly name: string;
  readonly createdAt: string;
}

interface PortalSummaryRow {
  readonly id: string;
  readonly title?: string;
  readonly status?: string;
  readonly total?: number;
  readonly job_number?: string;
  readonly estimate_number?: string;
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
  gap: var(--gp-space-3);
  font-size: var(--gp-text-sm);
  color: var(--gp-text-muted);
}
[data-gp-portal-main] {
  max-width: var(--gp-pane-max);
  width: 100%;
  margin-inline: auto;
  padding: var(--gp-space-5) var(--gp-gutter);
  display: grid;
  grid-template-columns: minmax(0, 1.5fr) minmax(18rem, 1fr);
  gap: var(--gp-space-5);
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
@media (max-width: 56rem) {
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
  const customer = signal<PortalCustomer | null>(null);
  const provider = signal<PortalProvider | null>(null);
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
  const cleanups: Cleanup[] = [];
  let engine: CommsSyncEngine | null = null;

  const brandMark = el('span', { 'aria-hidden': 'true' });
  brandMark.innerHTML = greenputMark({ size: 22 });

  const userLabel = el('span', { 'data-testid': 'portal-user-label' }, '');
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
      el('span', {}, 'Greenput Customer Portal'),
    ),
    el('div', { 'data-gp-portal-user': '' }, userLabel, logoutBtn),
  );

  const chatHeading = el(
    'h1',
    { 'data-testid': 'portal-chat-heading' },
    'Messages',
  );
  const transportPill = el(
    'span',
    {
      'data-gp-portal-pill': '',
      'data-testid': 'portal-transport-status',
    },
    'Connecting…',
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
    { 'data-gp-portal-card': '', 'aria-label': 'Messages with your provider' },
    el('div', { 'data-gp-portal-card-head': '' }, chatHeading, transportPill),
    errorBanner,
    messagesBox,
    composer,
  );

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
      { 'data-gp-portal-card': '' },
      el('div', { 'data-gp-portal-card-head': '' }, el('h2', {}, 'Your Jobs')),
      jobsList,
    ),
    el(
      'section',
      { 'data-gp-portal-card': '' },
      el('div', { 'data-gp-portal-card-head': '' }, el('h2', {}, 'Estimates')),
      estimatesList,
    ),
    el(
      'section',
      { 'data-gp-portal-card': '' },
      el('div', { 'data-gp-portal-card-head': '' }, el('h2', {}, 'Invoices')),
      invoicesList,
    ),
  );

  const root = el(
    'section',
    { 'data-gp-portal-shell': '', 'data-testid': 'portal-home' },
    header,
    el('main', { 'data-gp-portal-main': '' }, chatCard, sideColumn),
  );

  // ── Reactive rendering ─────────────────────────────────────────
  cleanups.push(
    effect(() => {
      const c = customer();
      const p = provider();
      userLabel.textContent = c ? `${c.firstName} ${c.lastName}` : '';
      chatHeading.textContent = p
        ? `Chat with ${p.name}`
        : 'Messages with your provider';
    }).dispose,
    effect(() => {
      const st = status();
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
      const selfId = customer() ? `customer:${customer()!.id}` : '';
      clear(messagesBox);
      if (list.length === 0) {
        messagesBox.append(
          el(
            'p',
            { 'data-bn-secondary': '' },
            'No messages yet. Say hello to start a live conversation with your service provider.',
          ),
        );
        return;
      }
      for (const m of list) {
        const own = m.senderId === selfId;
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

  function startComms(room: PortalRoom, me: PortalCustomer): void {
    engine?.dispose();
    engine = new CommsSyncEngine({
      apiBaseUrl: apiBase,
      commsApiPrefix: '/api/portal/comms',
      roomId: room.id,
      userId: `customer:${me.id}`,
      userName: `${me.firstName} ${me.lastName}`.trim() || me.email,
      wsUrl: portalChatSocketUrl(room.id),
      onEvents: (events) => mergeCommsEvents(events),
      onPeerMessage: (msg) => handlePeerMessage(msg),
      onStatusChange: (st) => status.set(st),
    });
    void engine.start();
  }

  async function hydrate(): Promise<void> {
    try {
      const meRes = await fetch(`${apiBase}/api/portal/me`, {
        credentials: 'include',
      });
      if (meRes.status === 401) {
        await deps.router.navigate('/portal/login', { replace: true });
        return;
      }
      if (!meRes.ok) {
        errorMsg.set('Could not load your customer portal.');
        return;
      }
      const meBody = (await meRes.json()) as {
        data: { customer: PortalCustomer; provider: PortalProvider };
      };
      customer.set(meBody.data.customer);
      provider.set(meBody.data.provider);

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
        const selected =
          (params.id ? roomList.find((x) => x.id === params.id) : null) ??
          roomList[0] ??
          null;
        if (selected) {
          activeRoom.set(selected);
          startComms(selected, meBody.data.customer);
        }
      }
    } catch {
      errorMsg.set('Unable to reach GreenPut. Check your connection.');
    }
  }

  cleanups.push(
    on(composer, 'submit', (event) => {
      event.preventDefault();
      const text = input.value.trim();
      const me = customer();
      if (!text || !me || !engine) return;
      messages.set([
        ...messages.peek(),
        {
          id: crypto.randomUUID(),
          senderId: `customer:${me.id}`,
          senderName: `${me.firstName} ${me.lastName}`.trim(),
          content: text,
          createdAt: new Date().toISOString(),
        },
      ]);
      input.value = '';
      void engine.enqueueMessage(text);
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
    const label =
      row.title ?? row.job_number ?? row.estimate_number ?? row.id.slice(0, 8);
    const meta = [
      row.status,
      typeof row.total === 'number' ? `$${row.total.toFixed(2)}` : null,
    ]
      .filter(Boolean)
      .join(' · ');
    target.append(el('li', {}, el('span', {}, label), el('strong', {}, meta)));
  }
}
