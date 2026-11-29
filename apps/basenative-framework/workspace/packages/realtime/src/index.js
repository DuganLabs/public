/**
 * Realtime communication utilities: SSE, WebSocket helpers, named channels,
 * WebRTC RTCDataChannel P2P transport, multi-tab coordination, and local-first
 * IndexedDB offline sync.
 */

export { createSSEServer, sseMiddleware } from './sse.js';
export { createChannelManager } from './channel.js';
export { createWSHandler } from './ws.js';
export { generateUuidV7, isUuidV7 } from './uuidv7.js';
export {
  IndexedDbCommsStore,
  MemoryCommsStore,
  createCommsStore,
} from './idb-store.js';
export { TabCoordinator } from './tab-coordinator.js';
export { RtcDataChannelTransport } from './rtc-transport.js';
export { LocalFirstSyncEngine, DRAIN_OUTBOX_SYNC_TAG } from './sync-engine.js';
