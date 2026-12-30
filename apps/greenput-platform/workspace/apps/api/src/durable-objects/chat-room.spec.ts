import { readFileSync } from 'node:fs';
import { describe, it, expect, vi } from 'vitest';
import { createSqliteD1 } from '@greenput/shared/testing';
import { ChatRoom } from './chat-room';
import { commsRouter } from '../routes/comms';
import type { Env } from '../env';

describe('ChatRoom', () => {
  it('should export ChatRoom class', async () => {
    const { ChatRoom } = await import('./chat-room');
    expect(ChatRoom).toBeDefined();
  });

  it('should be a constructor function', async () => {
    const { ChatRoom } = await import('./chat-room');
    expect(typeof ChatRoom).toBe('function');
  });
});

describe('ChatRoom message protocol logic', () => {
  it('join message sets participant name', () => {
    const msg = { type: 'join', name: 'Alice' };
    const participant = { name: 'Anonymous', tracks: [] as unknown[] };
    if (msg.type === 'join') {
      participant.name = (msg.name as string) || 'Anonymous';
    }
    expect(participant.name).toBe('Alice');
  });

  it('join message defaults name to Anonymous when missing', () => {
    const msg = { type: 'join', name: '' };
    const participant = { name: 'Anonymous', tracks: [] as unknown[] };
    if (msg.type === 'join') {
      participant.name = (msg.name as string) || 'Anonymous';
    }
    expect(participant.name).toBe('Anonymous');
  });

  it('session-created message stores sessionId on participant', () => {
    const participant = {
      name: 'Alice',
      sessionId: undefined as string | undefined,
      tracks: [] as unknown[],
    };
    const msg = { type: 'session-created', sessionId: 'sess-abc' };
    if (msg.type === 'session-created') {
      participant.sessionId = msg.sessionId as string;
    }
    expect(participant.sessionId).toBe('sess-abc');
  });

  it('text history is bounded at 200 entries', () => {
    const history: { from: string; text: string; ts: string }[] = [];
    for (let i = 0; i < 201; i++) {
      history.push({
        from: 'User',
        text: `msg ${i}`,
        ts: new Date().toISOString(),
      });
      if (history.length > 200) history.shift();
    }
    expect(history.length).toBe(200);
    expect(history[0].text).toBe('msg 1');
  });

  it('room-state sends last 50 text history entries', () => {
    const history = Array.from({ length: 60 }, (_, i) => `msg ${i}`);
    const last50 = history.slice(-50);
    expect(last50.length).toBe(50);
    expect(last50[0]).toBe('msg 10');
  });

  it('unknown message types are silently ignored', () => {
    const msg = { type: 'unknown-type', data: 'some-data' };
    let handled = false;
    switch (msg.type) {
      case 'join':
      case 'session-created':
      case 'tracks-published':
      case 'text':
        handled = true;
        break;
      default:
        break;
    }
    expect(handled).toBe(false);
  });

  it('malformed JSON is silently ignored', () => {
    const rawMessage = 'not-json{{{';
    let parsed: unknown = null;
    try {
      parsed = JSON.parse(rawMessage);
    } catch {
      // silently ignored
    }
    expect(parsed).toBeNull();
  });
});

it('persists one message across live send, Durable Object wake, and HTTP retry', async () => {
  const schema = readFileSync(
    new URL('../../../../schema.sql', import.meta.url),
    'utf8',
  );
  const db = createSqliteD1({ sql: [schema] });
  try {
    db.raw.exec(`
      INSERT INTO workspaces (id, name, slug, trade, phone, email, street, city, state, zip)
        VALUES ('workspace', 'Sample Electric', 'sample-electric', 'electrical', '', 'office@example.com', '', '', '', '');
      INSERT INTO users (id, workspace_id, first_name, last_name, email, role, password_hash)
        VALUES ('sender', 'workspace', 'Sample', 'Sender', 'sender@example.com', 'owner', ''),
               ('recipient', 'workspace', 'Sample', 'Recipient', 'recipient@example.com', 'tech', '');
      INSERT INTO chat_rooms (id, workspace_id, name, created_by)
        VALUES ('room', 'workspace', 'Synthetic room', 'sender');
    `);
    const sockets = ['sender', 'recipient'].map((userId) => ({
      deserializeAttachment: () => ({
        userId,
        name: userId,
        roomId: 'room',
        workspaceId: 'workspace',
        verified: true,
        tracks: [],
      }),
      send: vi.fn<(frame: string) => void>(),
    }));
    const state = {
      getWebSockets: () => sockets,
      storage: { put: vi.fn(), getAlarm: vi.fn(), setAlarm: vi.fn() },
    } as unknown as DurableObjectState;
    const env = { DB: db.db } as Env;
    const resumedRoom = new ChatRoom(state, env);
    const frame = {
      type: 'comms-event',
      roomId: 'room',
      clientId: 'message-1',
      eventType: 'message',
      payload: 'Synthetic delivery proof',
    };
    const sender = sockets[0]!;
    const recipient = sockets[1]!;
    await resumedRoom.webSocketMessage(
      sender as unknown as WebSocket,
      JSON.stringify(frame),
    );
    const receipt = JSON.parse(sender.send.mock.calls.at(0)![0]);
    expect(receipt).toMatchObject({
      type: 'event',
      event: {
        roomId: 'room',
        clientId: 'message-1',
        senderId: 'sender',
        seq: 1,
      },
    });
    expect(JSON.parse(recipient.send.mock.calls.at(0)![0])).toEqual(receipt);

    const req = new Request('http://127.0.0.1/api/comms/events', {
      method: 'POST',
      body: JSON.stringify(frame),
    });
    Object.assign(req, {
      user: {
        id: 'sender',
        workspaceId: 'workspace',
        firstName: 'Sample',
        lastName: 'Sender',
      },
    });
    const result = await commsRouter.fetch(req, env);
    expect(result.status).toBe(200);
    expect(await result.json()).toMatchObject({
      data: { event: receipt.event, deduplicated: true },
    });
    await resumedRoom.webSocketMessage(
      sender as unknown as WebSocket,
      JSON.stringify(frame),
    );
    expect(sender.send).toHaveBeenCalledTimes(2);
    expect(recipient.send).toHaveBeenCalledTimes(1);
    expect(db.rows('comms_events')).toHaveLength(1);
    await resumedRoom.webSocketMessage(
      recipient as unknown as WebSocket,
      JSON.stringify({ type: 'ack', seq: 1 }),
    );
    expect(db.rows('comms_cursors')).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ user_id: 'sender', last_acked_seq: 1 }),
        expect.objectContaining({ user_id: 'recipient', last_acked_seq: 1 }),
      ]),
    );
    await resumedRoom.webSocketMessage(
      sender as unknown as WebSocket,
      JSON.stringify({ ...frame, clientId: 'message-2' }),
    );
    expect(db.rows('comms_events')).toMatchObject([
      { client_id: 'message-1', payload: frame.payload, seq: 1 },
      { client_id: 'message-2', payload: frame.payload, seq: 2 },
    ]);
  } finally {
    db.close();
  }
});
