/**
 * Browser-native WebRTC `RTCDataChannel` + WebSocket signaling transport.
 *
 * - Connects to a room signaling WebSocket for presence, glare-free SDP/ICE
 *   exchange, strict server-side monotonic `seq` assignment, and ack persistence.
 * - Automatically upgrades active peers to ordered WebRTC `RTCDataChannel`s
 *   for low-latency direct P2P messaging while persisting canonical events to
 *   the authoritative server log.
 */

const DEFAULT_ICE_SERVERS = [{ urls: 'stun:stun.l.google.com:19302' }];

// WebSocket readyState OPEN. A literal, so injected sockets work where no global WebSocket exists (Node 20).
const WS_OPEN = 1;

export class RtcDataChannelTransport {
  constructor(options) {
    this.options = options;
    this.channelLabel = options.dataChannelLabel ?? 'basenative-comms';
    this.ws = null;
    this.peers = new Map();
    this.connected = false;
    this.disposed = false;
  }

  get isConnected() {
    return this.connected;
  }

  get activeDataChannelCount() {
    let count = 0;
    for (const slot of this.peers.values()) {
      if (slot.channel?.readyState === 'open') count += 1;
    }
    return count;
  }

  get activePeerIds() {
    const ids = [];
    for (const [peerId, slot] of this.peers.entries()) {
      if (slot.channel?.readyState === 'open') ids.push(peerId);
    }
    return ids;
  }

  getStatus() {
    const peerIds = this.activePeerIds;
    return {
      wsConnected: this.connected,
      p2pPeers: peerIds.length,
      peerIds,
    };
  }

  emitTransportChange() {
    this.options.onTransportChange?.(this.getStatus());
  }

  connect() {
    if (this.disposed) return;
    if (this.ws && this.ws.readyState <= WS_OPEN) return;

    const factory =
      this.options.createWebSocket ?? ((url) => new WebSocket(url));
    const socket = factory(this.options.wsUrl);
    this.ws = socket;

    socket.onopen = () => {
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
      this.connected = false;
      this.options.onConnectionChange?.(false);
      this.emitTransportChange();
    };

    socket.onmessage = (event) => {
      this.handleWsMessage(event.data);
    };
  }

  sendCustomFrame(payload) {
    return this.sendWs(payload);
  }

  sendMessage(clientId, payload) {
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
          // Canonical server path below guarantees delivery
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

  sendAck(seq) {
    return this.sendWs({
      type: 'ack',
      roomId: this.options.roomId,
      seq,
    });
  }

  async upgradePeer(remoteUserId) {
    if (remoteUserId === this.options.userId) return;
    if (this.peers.has(remoteUserId)) return;
    if (
      !this.options.createPeerConnection &&
      typeof RTCPeerConnection === 'undefined'
    ) {
      return;
    }

    const pc = this.createPc(remoteUserId);
    const channel = pc.createDataChannel(this.channelLabel, { ordered: true });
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

  createPc(remoteUserId) {
    const config = {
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
          candidate:
            typeof ev.candidate.toJSON === 'function'
              ? ev.candidate.toJSON()
              : ev.candidate,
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

  attachDataChannel(remoteUserId, channel) {
    const slot = this.peers.get(remoteUserId);
    if (slot) slot.channel = channel;

    channel.onopen = () => this.emitTransportChange();
    channel.onclose = () => this.emitTransportChange();

    channel.onmessage = (ev) => {
      try {
        const parsed = JSON.parse(ev.data);
        if (
          parsed.type === 'p2p-message' &&
          parsed.roomId &&
          parsed.clientId &&
          parsed.senderId &&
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
          if (typeof parsed.seq === 'number') {
            this.options.onEvent({
              id: parsed.clientId,
              roomId: parsed.roomId,
              seq: parsed.seq,
              clientId: parsed.clientId,
              senderId: parsed.senderId,
              senderName,
              eventType: 'message',
              payload: parsed.payload,
              createdAt,
            });
            this.sendAck(parsed.seq);
          }
        }
      } catch {
        // Ignore malformed peer frames
      }
    };
  }

  handleWsMessage(raw) {
    let frame;
    try {
      frame = JSON.parse(raw);
    } catch {
      return;
    }

    this.options.onRawMessage?.(frame);

    switch (frame.type) {
      case 'event': {
        if (frame.event && typeof frame.event.seq === 'number') {
          this.options.onEvent(frame.event);
          this.sendAck(frame.event.seq);
        }
        break;
      }
      case 'presence': {
        const list = Array.isArray(frame.participants)
          ? frame.participants
          : [];
        this.options.onPresence?.(list);
        const activeIds = new Set(list.map((p) => p.userId));
        for (const existingPeerId of [...this.peers.keys()]) {
          if (!activeIds.has(existingPeerId)) {
            this.closePeer(existingPeerId);
          }
        }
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
      case 'rtc-offer':
        void this.handleRtcOffer(frame.fromUserId, frame.sdp);
        break;
      case 'rtc-answer':
        void this.handleRtcAnswer(frame.fromUserId, frame.sdp);
        break;
      case 'rtc-ice':
        void this.handleRtcIce(frame.fromUserId, frame.candidate);
        break;
      default:
        break;
    }
  }

  async handleRtcOffer(fromUserId, sdp) {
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

  async handleRtcAnswer(fromUserId, sdp) {
    const slot = this.peers.get(fromUserId);
    if (!slot) return;
    await slot.pc.setRemoteDescription({ type: 'answer', sdp });
  }

  async handleRtcIce(fromUserId, candidate) {
    const slot = this.peers.get(fromUserId);
    if (!slot) return;
    try {
      await slot.pc.addIceCandidate(candidate);
    } catch {
      // Ignore stale ICE candidates
    }
  }

  sendWs(payload) {
    if (!this.ws || this.ws.readyState !== WS_OPEN) return false;
    try {
      this.ws.send(JSON.stringify(payload));
      return true;
    } catch {
      return false;
    }
  }

  closePeer(remoteUserId) {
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

  dispose() {
    this.disposed = true;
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
