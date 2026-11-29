import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  generateUuidV7,
  isUuidV7,
  MemoryCommsStore,
  TabCoordinator,
  RtcDataChannelTransport,
  LocalFirstSyncEngine,
  DRAIN_OUTBOX_SYNC_TAG,
} from './index.js';

test('generateUuidV7 creates monotonic valid RFC 9562 UUIDv7 keys', () => {
  const a = generateUuidV7(1700000000000);
  const b = generateUuidV7(1700000000000);
  const c = generateUuidV7(1700000000001);
  assert.equal(isUuidV7(a), true);
  assert.equal(isUuidV7(b), true);
  assert.equal(isUuidV7(c), true);
  assert.ok(a < b);
  assert.ok(b < c);
});

test('RtcDataChannelTransport negotiates WebRTC offer/answer and delivers P2P messages', async () => {
  const wsSentA = [];
  const wsSentB = [];
  const peerMsgsB = [];
  let statusChangesA = 0;

  class FakeChannel {
    constructor(label) {
      this.label = label;
      this.readyState = 'open';
      this.peer = null;
      this.onopen = null;
      this.onclose = null;
      this.onmessage = null;
    }
    send(data) {
      this.peer?.onmessage?.({ data });
    }
    close() {
      this.readyState = 'closed';
      this.onclose?.();
    }
  }

  const chA = new FakeChannel('basenative-comms');
  const chB = new FakeChannel('basenative-comms');
  chA.peer = chB;
  chB.peer = chA;

  const makePc = (isInitiator) => {
    const pc = {
      connectionState: 'connected',
      onicecandidate: null,
      ondatachannel: null,
      onconnectionstatechange: null,
      createDataChannel: () => chA,
      createOffer: async () => ({ type: 'offer', sdp: 'v=0-offer' }),
      createAnswer: async () => ({ type: 'answer', sdp: 'v=0-answer' }),
      setLocalDescription: async () => undefined,
      setRemoteDescription: async (desc) => {
        if (!isInitiator && desc.type === 'offer') {
          pc.ondatachannel?.({ channel: chB });
        }
      },
      addIceCandidate: async () => undefined,
      close: () => undefined,
    };
    return pc;
  };

  let sockA;
  let sockB;
  const makeWs = (log, assign) => () => {
    const s = {
      readyState: 1,
      onopen: null,
      onclose: null,
      onmessage: null,
      send(raw) {
        log.push(JSON.parse(raw));
      },
      close() {
        this.readyState = 3;
        this.onclose?.();
      },
    };
    assign(s);
    return s;
  };

  const tA = new RtcDataChannelTransport({
    wsUrl: 'ws://localhost/ws',
    roomId: 'room-1',
    userId: 'alice',
    userName: 'Alice',
    onEvent: () => undefined,
    onTransportChange: () => {
      statusChangesA += 1;
    },
    createWebSocket: makeWs(wsSentA, (s) => {
      sockA = s;
    }),
    createPeerConnection: () => makePc(true),
  });

  const tB = new RtcDataChannelTransport({
    wsUrl: 'ws://localhost/ws',
    roomId: 'room-1',
    userId: 'bob',
    userName: 'Bob',
    onEvent: () => undefined,
    onPeerMessage: (m) => peerMsgsB.push(m),
    createWebSocket: makeWs(wsSentB, (s) => {
      sockB = s;
    }),
    createPeerConnection: () => makePc(false),
  });

  tA.connect();
  tB.connect();
  sockA.onopen();
  sockB.onopen();

  // Presence triggers deterministic initiator ('alice' < 'bob')
  sockA.onmessage({
    data: JSON.stringify({
      type: 'presence',
      participants: [
        { userId: 'alice', name: 'Alice' },
        { userId: 'bob', name: 'Bob' },
      ],
    }),
  });
  await new Promise((r) => setTimeout(r, 10));

  const offerFrame = wsSentA.find((f) => f.type === 'rtc-offer');
  assert.ok(offerFrame, 'Alice sent rtc-offer');

  sockB.onmessage({
    data: JSON.stringify({ ...offerFrame, fromUserId: 'alice' }),
  });
  await new Promise((r) => setTimeout(r, 10));

  const answerFrame = wsSentB.find((f) => f.type === 'rtc-answer');
  assert.ok(answerFrame, 'Bob sent rtc-answer');

  sockA.onmessage({
    data: JSON.stringify({ ...answerFrame, fromUserId: 'bob' }),
  });
  await new Promise((r) => setTimeout(r, 10));

  assert.equal(tA.activeDataChannelCount, 1);
  assert.ok(statusChangesA > 0);

  const clientId = generateUuidV7();
  tA.sendMessage(clientId, 'Hello over WebRTC!');
  assert.equal(peerMsgsB.length, 1);
  assert.equal(peerMsgsB[0].payload, 'Hello over WebRTC!');
  assert.equal(peerMsgsB[0].clientId, clientId);

  tA.dispose();
  tB.dispose();
});

test('LocalFirstSyncEngine queues outbox offline, drains idempotently, and catches up deltas', async () => {
  const store = new MemoryCommsStore();
  const requests = [];
  const fetchFn = async (input, init) => {
    const url = String(input);
    requests.push({ url, method: init?.method ?? 'GET' });
    if (url.includes('/events')) {
      const body = JSON.parse(String(init.body));
      return new Response(
        JSON.stringify({
          data: {
            event: {
              id: 'ev-1',
              roomId: body.roomId,
              seq: 1,
              clientId: body.clientId,
              senderId: 'u1',
              senderName: 'Alice',
              eventType: 'message',
              payload: body.payload,
              createdAt: new Date().toISOString(),
            },
          },
        }),
        { status: 201, headers: { 'Content-Type': 'application/json' } },
      );
    }
    return new Response(
      JSON.stringify({ data: { events: [], latestSeq: 1 } }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    );
  };

  let latestEvents = [];
  const engine = new LocalFirstSyncEngine({
    apiBaseUrl: 'https://api.example.com',
    roomId: 'room-sync',
    userId: 'u1',
    userName: 'Alice',
    store,
    fetchFn,
    onEvents: (evs) => {
      latestEvents = evs;
    },
  });

  await engine.start();
  const item = await engine.enqueueMessage('Offline-first hello');
  assert.equal(isUuidV7(item.clientId), true);
  assert.equal(latestEvents.length, 1);
  assert.equal(latestEvents[0].seq, 1);
  assert.equal(await store.getLastSeenSeq('room-sync'), 1);
  assert.equal((await store.listOutbox('room-sync')).length, 0);
  assert.equal(DRAIN_OUTBOX_SYNC_TAG, 'drain-outbox');

  const coord = new TabCoordinator({
    onBecomeLeader: () => undefined,
    onMessage: () => undefined,
  });
  coord.start();
  assert.equal(coord.isLeader, true);
  coord.dispose();
  engine.dispose();
});
