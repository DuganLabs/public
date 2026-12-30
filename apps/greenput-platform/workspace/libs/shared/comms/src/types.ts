/**
 * Shared local-first communications types — strict TypeScript
 * (`strict: true`, `noUncheckedIndexedAccess: true`).
 */

export interface CommsEvent {
  readonly id: string;
  readonly roomId: string;
  /** Strictly monotonic server-assigned sequence number per room. */
  readonly seq: number;
  /** Client-generated RFC 9562 UUIDv7 idempotency key. */
  readonly clientId: string;
  readonly senderId: string;
  readonly senderName: string;
  readonly eventType: 'message' | 'system' | 'ack';
  readonly payload: string;
  readonly createdAt: string;
}

export interface OutboxItem {
  /** Client-generated RFC 9562 UUIDv7 idempotency key (primary key). */
  readonly clientId: string;
  readonly roomId: string;
  readonly eventType: 'message' | 'system';
  /** Older queue records have no authenticated sender and must stay local. */
  readonly senderId?: string;
  readonly failed?: boolean;
  readonly payload: string;
  readonly createdAt: string;
  readonly attempts: number;
}

export interface SyncMetaRecord {
  readonly key: string;
  readonly lastSeenSeq: number;
  readonly updatedAt: string;
}

export interface SyncDeltaResponse {
  readonly events: readonly CommsEvent[];
  readonly latestSeq: number;
}

/**
 * Declarative Web Push JSON format (RFC / Safari & modern browsers).
 * `"web_push": 8030` allows the browser to show the notification without
 * spinning up a Service Worker, while standard Service Worker `push` listeners
 * parse the exact same JSON as a fallback.
 */
export interface DeclarativePushPayload {
  readonly web_push: 8030;
  readonly notification: {
    readonly title: string;
    readonly body: string;
    readonly navigate: string;
    readonly tag?: string;
    readonly silent?: boolean;
    readonly app_badge?: number;
    readonly data?: {
      readonly roomId: string;
      readonly seq: number;
      readonly navigate: string;
    };
  };
}

export type WsSignalFrame =
  | {
      readonly type: 'event';
      readonly event: CommsEvent;
    }
  | {
      readonly type: 'ack';
      readonly roomId: string;
      readonly seq: number;
      readonly userId?: string;
    }
  | {
      readonly type: 'rtc-offer';
      readonly fromUserId: string;
      readonly toUserId: string;
      readonly sdp: string;
    }
  | {
      readonly type: 'rtc-answer';
      readonly fromUserId: string;
      readonly toUserId: string;
      readonly sdp: string;
    }
  | {
      readonly type: 'rtc-ice';
      readonly fromUserId: string;
      readonly toUserId: string;
      readonly candidate: RTCIceCandidateInit;
    }
  | {
      readonly type: 'presence';
      readonly participants: ReadonlyArray<{
        readonly userId: string;
        readonly name: string;
      }>;
    };
