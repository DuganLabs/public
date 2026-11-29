/**
 * Multi-tab coordination using `BroadcastChannel` + Web Locks API (`navigator.locks`).
 * Guarantees a single leader tab owns the live real-time transport while
 * broadcasting incoming events and accepting outbound intents from followers.
 */

export class TabCoordinator {
  constructor(options) {
    this.tabId =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `tab-${Math.random().toString(36).slice(2)}`;
    this.channelName = options.channelName ?? 'basenative-realtime-bus';
    this.lockName = options.lockName ?? 'basenative-realtime-leader';
    this.options = options;
    this.channel = null;
    this.leader = false;
    this.disposed = false;
    this.releaseLock = null;
  }

  get isLeader() {
    return this.leader;
  }

  start() {
    if (this.disposed) return;

    if (this.options.createChannel) {
      this.channel = this.options.createChannel(this.channelName);
    } else if (typeof BroadcastChannel !== 'undefined') {
      this.channel = new BroadcastChannel(this.channelName);
    }

    if (this.channel) {
      this.channel.onmessage = (event) => {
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
          new Promise((resolve) => {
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
      this.leader = true;
      this.broadcast({ kind: 'leader-elected', tabId: this.tabId });
      void this.options.onBecomeLeader();
    }
  }

  broadcast(message) {
    if (this.disposed || !this.channel) return;
    try {
      this.channel.postMessage(message);
    } catch {
      // Channel closed during teardown
    }
  }

  dispose() {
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
