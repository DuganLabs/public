export interface SSEClient {
  id: string;
  metadata: Record<string, unknown>;
}

export interface SSEServerOptions {
  heartbeatInterval?: number;
}

export interface SSEServer {
  addClient(res: unknown, options?: { id?: string; metadata?: Record<string, unknown>; headers?: Record<string, string> }): string;
  removeClient(clientId: string): boolean;
  send(clientId: string, event: string, data: unknown): boolean;
  broadcast(event: string, data: unknown): number;
  getClients(): SSEClient[];
  close(): void;
}

export function createSSEServer(options?: SSEServerOptions): SSEServer;

export function sseMiddleware(sseServer: SSEServer): (req: unknown, res: unknown, next?: () => void) => void;

export interface ChannelManager {
  createChannel(name: string): { name: string; members: Set<string>; metadata: Record<string, unknown> };
  join(channelName: string, clientId: string): boolean;
  leave(channelName: string, clientId: string): boolean;
  broadcast(channelName: string, event: string, data: unknown, sendFn: (clientId: string, event: string, data: unknown) => boolean): number;
  getMembers(channelName: string): string[];
  deleteChannel(channelName: string): boolean;
  getChannels(): string[];
  removeFromAll(clientId: string): number;
}

export function createChannelManager(): ChannelManager;

export interface WSConnection {
  id: string;
  ws: unknown;
  alive: boolean;
  metadata: { url?: string; headers?: Record<string, string> };
}

export interface WSHandlerOptions {
  onConnect?: (conn: WSConnection) => void;
  onMessage?: (conn: WSConnection, data: unknown) => void;
  onClose?: (conn: WSConnection, code?: number, reason?: unknown) => void;
  onError?: (conn: WSConnection, err: Error) => void;
  heartbeatInterval?: number;
  reconnect?: boolean;
  reconnectInterval?: number;
  reconnectMaxRetries?: number;
  parseJSON?: boolean;
}

export interface WSHandler {
  handleConnection(ws: unknown, req?: unknown): WSConnection;
  send(connectionId: string, data: unknown): boolean;
  broadcast(data: unknown): number;
  getConnections(): Array<{ id: string; alive: boolean; metadata: Record<string, unknown> }>;
  startHeartbeat(): void;
  stopHeartbeat(): void;
  close(): void;
  readonly config: {
    heartbeatInterval: number;
    reconnect: boolean;
    reconnectInterval: number;
    reconnectMaxRetries: number;
    parseJSON: boolean;
  };
}

export function createWSHandler(options?: WSHandlerOptions): WSHandler;

export interface CommsEvent {
  readonly id: string;
  readonly roomId: string;
  readonly seq: number;
  readonly clientId: string;
  readonly senderId: string;
  readonly senderName: string;
  readonly eventType: 'message' | 'system' | 'ack';
  readonly payload: string;
  readonly createdAt: string;
}

export interface OutboxItem {
  readonly clientId: string;
  readonly roomId: string;
  readonly eventType: 'message' | 'system';
  readonly payload: string;
  readonly createdAt: string;
  readonly attempts: number;
}

export interface PeerMessage {
  readonly roomId: string;
  readonly clientId: string;
  readonly senderId: string;
  readonly senderName: string;
  readonly payload: string;
  readonly createdAt: string;
}

export interface RtcTransportStatus {
  readonly wsConnected: boolean;
  readonly p2pPeers: number;
  readonly peerIds: readonly string[];
}

export interface CommsEngineStatus {
  readonly wsConnected: boolean;
  readonly p2pPeers: number;
  readonly isLeader: boolean;
  readonly outboxCount: number;
}

export interface CommsStore {
  putEvents(events: readonly CommsEvent[]): Promise<void>;
  getEventsAfter(roomId: string, afterSeq: number): Promise<CommsEvent[]>;
  getAllRoomEvents(roomId: string): Promise<CommsEvent[]>;
  enqueueOutbox(item: OutboxItem): Promise<void>;
  listOutbox(roomId?: string): Promise<OutboxItem[]>;
  removeOutbox(clientId: string): Promise<void>;
  incrementOutboxAttempt(clientId: string): Promise<void>;
  getLastSeenSeq(roomId: string): Promise<number>;
  setLastSeenSeq(roomId: string, seq: number): Promise<void>;
  close(): void;
}

export function generateUuidV7(nowMs?: number): string;
export function isUuidV7(value: string): boolean;

export class IndexedDbCommsStore implements CommsStore {
  constructor(dbName?: string);
  putEvents(events: readonly CommsEvent[]): Promise<void>;
  getEventsAfter(roomId: string, afterSeq: number): Promise<CommsEvent[]>;
  getAllRoomEvents(roomId: string): Promise<CommsEvent[]>;
  enqueueOutbox(item: OutboxItem): Promise<void>;
  listOutbox(roomId?: string): Promise<OutboxItem[]>;
  removeOutbox(clientId: string): Promise<void>;
  incrementOutboxAttempt(clientId: string): Promise<void>;
  getLastSeenSeq(roomId: string): Promise<number>;
  setLastSeenSeq(roomId: string, seq: number): Promise<void>;
  close(): void;
}

export class MemoryCommsStore implements CommsStore {
  constructor();
  putEvents(events: readonly CommsEvent[]): Promise<void>;
  getEventsAfter(roomId: string, afterSeq: number): Promise<CommsEvent[]>;
  getAllRoomEvents(roomId: string): Promise<CommsEvent[]>;
  enqueueOutbox(item: OutboxItem): Promise<void>;
  listOutbox(roomId?: string): Promise<OutboxItem[]>;
  removeOutbox(clientId: string): Promise<void>;
  incrementOutboxAttempt(clientId: string): Promise<void>;
  getLastSeenSeq(roomId: string): Promise<number>;
  setLastSeenSeq(roomId: string, seq: number): Promise<void>;
  close(): void;
}

export function createCommsStore(dbName?: string): CommsStore;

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
  readonly isLeader: boolean;
  constructor(options: TabCoordinatorOptions);
  start(): void;
  broadcast(message: TabBusMessage): void;
  dispose(): void;
}

export interface RtcTransportOptions {
  readonly wsUrl: string;
  readonly roomId: string;
  readonly userId: string;
  readonly userName: string;
  readonly dataChannelLabel?: string;
  readonly iceServers?: readonly RTCIceServer[];
  readonly onEvent: (event: CommsEvent) => void;
  readonly onPeerMessage?: (message: PeerMessage) => void;
  readonly onPresence?: (
    participants: ReadonlyArray<{
      readonly userId: string;
      readonly name: string;
    }>,
  ) => void;
  readonly onConnectionChange?: (connected: boolean) => void;
  readonly onTransportChange?: (status: RtcTransportStatus) => void;
  readonly onRawMessage?: (frame: Record<string, unknown>) => void;
  readonly createWebSocket?: (url: string) => WebSocket;
  readonly createPeerConnection?: (
    config: RTCConfiguration,
  ) => RTCPeerConnection;
}

export class RtcDataChannelTransport {
  readonly isConnected: boolean;
  readonly activeDataChannelCount: number;
  readonly activePeerIds: string[];
  constructor(options: RtcTransportOptions);
  getStatus(): RtcTransportStatus;
  connect(): void;
  sendCustomFrame(payload: Record<string, unknown>): boolean;
  sendMessage(clientId: string, payload: string): boolean;
  sendAck(seq: number): boolean;
  upgradePeer(remoteUserId: string): Promise<void>;
  dispose(): void;
}

export interface LocalFirstSyncEngineOptions {
  readonly apiBaseUrl: string;
  readonly commsApiPrefix?: string;
  readonly dbName?: string;
  readonly channelName?: string;
  readonly lockName?: string;
  readonly dataChannelLabel?: string;
  readonly iceServers?: readonly RTCIceServer[];
  readonly roomId: string;
  readonly userId: string;
  readonly userName: string;
  readonly store?: CommsStore;
  readonly fetchFn?: typeof fetch;
  readonly wsUrl?: string;
  readonly onEvents?: (events: readonly CommsEvent[]) => void;
  readonly onPeerMessage?: (message: PeerMessage) => void;
  readonly onPresence?: (
    participants: ReadonlyArray<{
      readonly userId: string;
      readonly name: string;
    }>,
  ) => void;
  readonly onStatusChange?: (status: CommsEngineStatus) => void;
  readonly onRawWsMessage?: (frame: Record<string, unknown>) => void;
  readonly onOutboxChange?: (items: readonly OutboxItem[]) => void;
  readonly getServiceWorkerReady?: () => Promise<ServiceWorkerRegistration | null>;
}

export const DRAIN_OUTBOX_SYNC_TAG: 'drain-outbox';

export class LocalFirstSyncEngine {
  readonly store: CommsStore;
  readonly isLeader: boolean;
  constructor(options: LocalFirstSyncEngineOptions);
  getStatus(): CommsEngineStatus;
  sendCustomWsFrame(payload: Record<string, unknown>): boolean;
  start(): Promise<void>;
  enqueueMessage(payload: string): Promise<OutboxItem>;
  drainOutbox(): Promise<number>;
  catchUp(): Promise<CommsEvent[]>;
  acknowledge(seq: number): Promise<void>;
  registerBackgroundSync(): Promise<boolean>;
  subscribeWebPush(vapidPublicKey: string): Promise<boolean>;
  dispose(): void;
}
