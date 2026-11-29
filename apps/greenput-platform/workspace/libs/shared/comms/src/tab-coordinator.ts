/**
 * Multi-tab coordination using `BroadcastChannel` + Web Locks API (`navigator.locks`).
 *
 * Guarantees that across any number of open GreenPut tabs for the same origin:
 *  - Exactly ONE tab holds the `gp-comms-leader:<channel>` exclusive Web Lock
 *    and owns the live WebSocket connection.
 *  - Incoming events are broadcast over `BroadcastChannel` to all follower tabs.
 *  - Follower tabs forward outbound send/ack intents to the leader tab.
 *  - If the leader tab closes or crashes, the browser immediately releases its
 *    Web Lock and a waiting follower tab automatically takes over leadership.
 */

import type { CommsEvent } from './types.js';

export type TabBusMessage =
  | { readonly kind: 'leader-elected'; readonly tabId: string }
  | { readonly kind: 'events-received'; readonly events: readonly CommsEvent[] }
  | {
      readonly kind: 'outbound-send';
      readonly fromTabId: string;
      readonly roomId: string;
      readonly clientId: string;
      readonly payload: string;
    }
  | {
      readonly kind: 'ack-seq';
      readonly fromTabId: string;
      readonly roomId: string;
      readonly seq: number;
    }
  | { readonly kind: 'sync-requested'; readonly roomId?: string };

export interface TabCoordinatorOptions {
  readonly channelName?: string;
  readonly lockName?: string;
  readonly onBecomeLeader: () => void | Promise<void>;
  readonly onLoseLeadership?: () => void;
  readonly onMessage: (msg: TabBusMessage) => void;
  readonly locks?: LockManager;
  readonly createChannel?: (name: string) => BroadcastChannel;
}

export class TabCoordinator {
  readonly tabId: string;
  private readonly channelName: string;
  private readonly lockName: string;
  private readonly options: TabCoordinatorOptions;
  private channel: BroadcastChannel | null = null;
  private leader = false;
  private disposed = false;
  private releaseLock: (() => void) | null = null;

  constructor(options: TabCoordinatorOptions) {
    this.tabId =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `tab-${Math.random().toString(36).slice(2)}`;
    this.channelName = options.channelName ?? 'greenput-comms-bus';
    this.lockName = options.lockName ?? 'greenput-comms-leader';
    this.options = options;
  }

  get isLeader(): boolean {
    return this.leader;
  }

  start(): void {
    if (this.disposed) return;

    if (this.options.createChannel) {
      this.channel = this.options.createChannel(this.channelName);
    } else if (typeof BroadcastChannel !== 'undefined') {
      this.channel = new BroadcastChannel(this.channelName);
    }

    if (this.channel) {
      this.channel.onmessage = (event: MessageEvent<TabBusMessage>) => {
        if (this.disposed || !event.data) return;
        this.options.onMessage(event.data);
      };
    }

    const locks =
      this.options.locks ??
      (typeof navigator !== 'undefined' ? navigator.locks : undefined);

    if (locks && typeof locks.request === 'function') {
      void locks.request(
        this.lockName,
        { mode: 'exclusive' },
        () =>
          new Promise<void>((resolve) => {
            if (this.disposed) {
              resolve();
              return;
            }
            this.releaseLock = resolve;
            this.leader = true;
            this.broadcast({ kind: 'leader-elected', tabId: this.tabId });
            void this.options.onBecomeLeader();
          }),
      );
    } else {
      // Fallback for runtimes without Web Locks API: act as single-tab leader.
      this.leader = true;
      this.broadcast({ kind: 'leader-elected', tabId: this.tabId });
      void this.options.onBecomeLeader();
    }
  }

  broadcast(message: TabBusMessage): void {
    if (this.disposed || !this.channel) return;
    try {
      this.channel.postMessage(message);
    } catch {
      // Channel closed during teardown
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    const wasLeader = this.leader;
    this.leader = false;
    if (this.releaseLock) {
      this.releaseLock();
      this.releaseLock = null;
    }
    if (wasLeader) {
      this.options.onLoseLeadership?.();
    }
    if (this.channel) {
      this.channel.close();
      this.channel = null;
    }
  }
}
