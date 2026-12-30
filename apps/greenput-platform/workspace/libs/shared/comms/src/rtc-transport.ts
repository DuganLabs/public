/**
 * Real-time transport combining:
 *  - Signaling WebSocket gateway (`/api/chat/rooms/:id/ws`) for presence,
 *    strict server-side monotonic `seq` assignment, and ack persistence.
 *  - Direct peer-to-peer WebRTC `RTCDataChannel` upgrade (`greenput-comms`)
 *    for low-latency live messaging between active peers, while still
 *    persisting canonical event records and `ack` frames to the server log.
 */

import type { CommsEvent, WsSignalFrame } from './types.js';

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

export interface RtcTransportOptions {
  readonly wsUrl: string;
  readonly roomId: string;
  readonly userId: string;
  readonly userName: string;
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

interface PeerSlot {
  readonly pc: RTCPeerConnection;
  channel: RTCDataChannel | null;
}

const DEFAULT_ICE_SERVERS: readonly RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
];

export class CommsRtcTransport {
  private readonly options: RtcTransportOptions;
  private ws: WebSocket | null = null;
  private readonly peers = new Map<string, PeerSlot>();
  private connected = false;
  private disposed = false;
  private reconnectTimer: ReturnType<typeof setTimeout> | undefined;
  private reconnectAttempt = 0;

  constructor(options: RtcTransportOptions) {
    this.options = options;
  }

  get isConnected(): boolean {
    return this.connected;
  }

  get activeDataChannelCount(): number {
    let count = 0;
    for (const slot of this.peers.values()) {
      if (slot.channel?.readyState === 'open') count += 1;
    }
    return count;
  }

  get activePeerIds(): string[] {
    const ids: string[] = [];
    for (const [peerId, slot] of this.peers.entries()) {
      if (slot.channel?.readyState === 'open') ids.push(peerId);
    }
    return ids;
  }

  getStatus(): RtcTransportStatus {
    const peerIds = this.activePeerIds;
    return {
      wsConnected: this.connected,
      p2pPeers: peerIds.length,
      peerIds,
    };
  }

  private emitTransportChange(): void {
    this.options.onTransportChange?.(this.getStatus());
  }

  connect(): void {
    if (this.disposed) return;
    if (this.ws && this.ws.readyState <= WebSocket.OPEN) return;

    const factory =
      this.options.createWebSocket ?? ((url: string) => new WebSocket(url));
    const socket = factory(this.options.wsUrl);
    this.ws = socket;

    socket.onopen = () => {
      this.reconnectAttempt = 0;
      this.connected = true;
      this.options.onConnectionChange?.(true);
      this.emitTransportChange();
      this.sendWs({
        type: 'join',
        userId: this.options.userId,
        name: this.options.userName,
        roomId: this.options.roomId,
      });
    };

    socket.onclose = () => {
      if (this.disposed || socket !== this.ws) return;
      this.ws = null;
      this.connected = false;
      for (const peerId of this.peers.keys()) this.closePeer(peerId);
      const delay = Math.min(1000 * 2 ** this.reconnectAttempt++, 30_000);
      this.reconnectTimer = setTimeout(() => this.connect(), delay);
      this.options.onConnectionChange?.(false);
      this.emitTransportChange();
    };

    socket.onmessage = (event: MessageEvent<string>) => {
      this.handleWsMessage(event.data);
    };
  }

  /** Send a custom signaling or auxiliary JSON frame over the room WebSocket. */
  sendCustomFrame(payload: Record<string, unknown>): boolean {
    return this.sendWs(payload);
  }

  /**
   * Send a message over open WebRTC DataChannels for instant peer delivery AND
   * through the signaling WebSocket so the server assigns a strict monotonic
   * `seq` and persists it to the authoritative event log.
   */
  sendMessage(clientId: string, payload: string): boolean {
    const p2pFrame = JSON.stringify({
      type: 'p2p-message',
      roomId: this.options.roomId,
      clientId,
      senderId: this.options.userId,
      senderName: this.options.userName,
      payload,
      createdAt: new Date().toISOString(),
    });

    for (const slot of this.peers.values()) {
      if (slot.channel?.readyState === 'open') {
        try {
          slot.channel.send(p2pFrame);
        } catch {
          // Non-fatal: canonical server path below guarantees delivery.
        }
      }
    }

    return this.sendWs({
      type: 'comms-event',
      clientId,
      eventType: 'message',
      payload,
    });
  }

  /** Persist read/delivery acknowledgment up to monotonic `seq` on the server. */
  sendAck(seq: number): boolean {
    return this.sendWs({
      type: 'ack',
      roomId: this.options.roomId,
      seq,
    });
  }

  /** Initiate a WebRTC `RTCDataChannel` upgrade with an active peer. */
  async upgradePeer(remoteUserId: string): Promise<void> {
    if (remoteUserId === this.options.userId) return;
    if (this.peers.has(remoteUserId)) return;
    if (
      !this.options.createPeerConnection &&
      typeof RTCPeerConnection === 'undefined'
    ) {
      return;
    }

    const pc = this.createPc(remoteUserId);
    const channel = pc.createDataChannel('greenput-comms', { ordered: true });
    this.attachDataChannel(remoteUserId, channel);
    this.peers.set(remoteUserId, { pc, channel });

    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    if (offer.sdp) {
      this.sendWs({
        type: 'rtc-offer',
        toUserId: remoteUserId,
        sdp: offer.sdp,
      });
    }
  }

  private createPc(remoteUserId: string): RTCPeerConnection {
    const config: RTCConfiguration = {
      iceServers: [...(this.options.iceServers ?? DEFAULT_ICE_SERVERS)],
    };
    const pc = this.options.createPeerConnection
      ? this.options.createPeerConnection(config)
      : new RTCPeerConnection(config);

    pc.onicecandidate = (ev) => {
      if (ev.candidate) {
        this.sendWs({
          type: 'rtc-ice',
          toUserId: remoteUserId,
          candidate: ev.candidate.toJSON(),
        });
      }
    };

    pc.ondatachannel = (ev) => {
      this.attachDataChannel(remoteUserId, ev.channel);
    };

    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'failed' || pc.connectionState === 'closed') {
        this.closePeer(remoteUserId);
      }
    };

    return pc;
  }

  private attachDataChannel(
    remoteUserId: string,
    channel: RTCDataChannel,
  ): void {
    const slot = this.peers.get(remoteUserId);
    if (slot) slot.channel = channel;

    channel.onopen = () => {
      this.emitTransportChange();
    };

    channel.onclose = () => {
      this.emitTransportChange();
    };

    channel.onmessage = (ev: MessageEvent<string>) => {
      try {
        const parsed = JSON.parse(ev.data) as {
          type?: string;
          roomId?: string;
          clientId?: string;
          senderId?: string;
          senderName?: string;
          payload?: string;
          createdAt?: string;
        };
        if (
          parsed.type === 'p2p-message' &&
          parsed.roomId === this.options.roomId &&
          parsed.clientId &&
          parsed.senderId === remoteUserId &&
          parsed.payload !== undefined
        ) {
          const createdAt = parsed.createdAt ?? new Date().toISOString();
          const senderName = parsed.senderName ?? 'Peer';
          this.options.onPeerMessage?.({
            roomId: parsed.roomId,
            clientId: parsed.clientId,
            senderId: parsed.senderId,
            senderName,
            payload: parsed.payload,
            createdAt,
          });
        }
      } catch {
        // Ignore malformed peer frames
      }
    };
  }

  private handleWsMessage(raw: string): void {
    let frame: WsSignalFrame | { type: string; [key: string]: unknown };
    try {
      frame = JSON.parse(raw) as typeof frame;
    } catch {
      return;
    }

    this.options.onRawMessage?.(frame as Record<string, unknown>);

    switch (frame.type) {
      case 'event': {
        const ev = (frame as Extract<WsSignalFrame, { type: 'event' }>).event;
        if (
          ev?.roomId === this.options.roomId &&
          Number.isSafeInteger(ev.seq) &&
          ev.seq > 0
        ) {
          this.options.onEvent(ev);
        }
        break;
      }
      case 'presence': {
        const list = (frame as Extract<WsSignalFrame, { type: 'presence' }>)
          .participants;
        this.options.onPresence?.(list);
        const activeIds = new Set(list.map((p) => p.userId));
        for (const existingPeerId of [...this.peers.keys()]) {
          if (!activeIds.has(existingPeerId)) {
            this.closePeer(existingPeerId);
          }
        }
        // Deterministic initiator rule: lexicographically smaller userId initiates
        // WebRTC DataChannel upgrade to avoid glare.
        for (const peer of list) {
          if (
            peer.userId !== this.options.userId &&
            this.options.userId < peer.userId
          ) {
            void this.upgradePeer(peer.userId);
          }
        }
        this.emitTransportChange();
        break;
      }
      case 'rtc-offer': {
        const offer = frame as Extract<WsSignalFrame, { type: 'rtc-offer' }>;
        void this.handleRtcOffer(offer.fromUserId, offer.sdp);
        break;
      }
      case 'rtc-answer': {
        const answer = frame as Extract<WsSignalFrame, { type: 'rtc-answer' }>;
        void this.handleRtcAnswer(answer.fromUserId, answer.sdp);
        break;
      }
      case 'rtc-ice': {
        const ice = frame as Extract<WsSignalFrame, { type: 'rtc-ice' }>;
        void this.handleRtcIce(ice.fromUserId, ice.candidate);
        break;
      }
      default:
        break;
    }
  }

  private async handleRtcOffer(fromUserId: string, sdp: string): Promise<void> {
    if (
      !this.options.createPeerConnection &&
      typeof RTCPeerConnection === 'undefined'
    ) {
      return;
    }
    this.closePeer(fromUserId);
    const pc = this.createPc(fromUserId);
    this.peers.set(fromUserId, { pc, channel: null });
    await pc.setRemoteDescription({ type: 'offer', sdp });
    const answer = await pc.createAnswer();
    await pc.setLocalDescription(answer);
    if (answer.sdp) {
      this.sendWs({
        type: 'rtc-answer',
        toUserId: fromUserId,
        sdp: answer.sdp,
      });
    }
  }

  private async handleRtcAnswer(
    fromUserId: string,
    sdp: string,
  ): Promise<void> {
    const slot = this.peers.get(fromUserId);
    if (!slot) return;
    await slot.pc.setRemoteDescription({ type: 'answer', sdp });
  }

  private async handleRtcIce(
    fromUserId: string,
    candidate: RTCIceCandidateInit,
  ): Promise<void> {
    const slot = this.peers.get(fromUserId);
    if (!slot) return;
    try {
      await slot.pc.addIceCandidate(candidate);
    } catch {
      // Ignore stale ICE candidates
    }
  }

  private sendWs(payload: Record<string, unknown>): boolean {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return false;
    try {
      this.ws.send(JSON.stringify(payload));
      return true;
    } catch {
      return false;
    }
  }

  private closePeer(remoteUserId: string): void {
    const slot = this.peers.get(remoteUserId);
    if (!slot) return;
    try {
      slot.channel?.close();
    } catch {
      // ignore
    }
    try {
      slot.pc.close();
    } catch {
      // ignore
    }
    this.peers.delete(remoteUserId);
    this.emitTransportChange();
  }

  dispose(): void {
    this.disposed = true;
    clearTimeout(this.reconnectTimer);
    this.connected = false;
    for (const userId of [...this.peers.keys()]) {
      this.closePeer(userId);
    }
    if (this.ws) {
      try {
        this.ws.close();
      } catch {
        // ignore
      }
      this.ws = null;
    }
  }
}
