import { resolve } from 'node:path';
import { isoBase64URL } from '@simplewebauthn/server/helpers';
import { createSqliteD1 } from '@greenput/shared/testing';
import { describe, expect, it } from 'vitest';
import {
  base64UrlDecode,
  base64UrlEncode,
  decodeUtf8,
  utf8Bytes,
} from './base64url';

describe('Worker Base64URL representation', () => {
  it.each(['', 'workspace-1', 'Café', '東京 · 🌿'])(
    'matches the existing UTF-8 wire format for %s',
    (value) => {
      const prior = Buffer.from(value, 'utf8').toString('base64url');
      expect(base64UrlEncode(utf8Bytes(value))).toBe(prior);
      expect(isoBase64URL.fromUTF8String(value)).toBe(prior);
      expect(decodeUtf8(prior)).toBe(value);
    },
  );
  it('preserves arbitrary binary data and array boundaries', () => {
    const full = Uint8Array.from({ length: 256 }, (_, i) => i);
    for (const length of [1, 2, 3, 17, 255, 256]) {
      const slice = full.subarray(256 - length);
      const prior = Buffer.from(slice).toString('base64url');
      expect(base64UrlEncode(slice)).toBe(prior);
      expect(base64UrlDecode(prior)).toEqual(slice);
      expect(isoBase64URL.toBuffer(prior)).toEqual(slice);
    }
  });
  it('does not silently discard invalid encoding characters', () => {
    expect(() => base64UrlDecode('YW!Jj')).toThrow();
  });

  it('keeps the leading byte-order mark as text, matching the previous decoder', () => {
    const text = '\uFEFFfixture';
    const prior = Buffer.from(text, 'utf8').toString('base64url');
    expect(decodeUtf8(prior)).toBe(text);
  });

  it('reads existing stored public-key bytes without rewriting any record', () => {
    const sqlite = createSqliteD1({
      files: [resolve(__dirname, '../../../../schema.sql')],
      sql: [
        "INSERT INTO workspaces (id,name) VALUES ('ws','Fixture')",
        "INSERT INTO users (id, workspace_id, first_name, last_name, email, role, password_hash) VALUES ('staff','ws','Test','Staff','staff@example.com','owner','')",
        "INSERT INTO admin_users (id,email) VALUES ('admin','admin@example.com')",
        "INSERT INTO consumer_accounts (id,email,first_name,last_name) VALUES ('customer','customer@example.com','Test','Customer')",
      ],
    });
    try {
      // Synthetic binary fixtures only. These never participate in a ceremony.
      const columns = [
        ['webauthn_credentials', 'user_id', 'staff'],
        ['admin_webauthn_credentials', 'admin_user_id', 'admin'],
        ['consumer_passkeys', 'consumer_id', 'customer'],
      ] as const;
      for (const [table, column, owner] of columns) {
        const bytes = Uint8Array.of(0, 128, 255, 254, 127, owner.length);
        const prior = Buffer.from(bytes).toString('base64url');
        sqlite.raw
          .prepare(
            `INSERT INTO ${table} (id, ${column}, credential_id, public_key, counter)
          VALUES ('fixture',?,'sample',?,3)`,
          )
          .run(owner, prior);
        const stored = sqlite.rows<{ public_key: string; counter: number }>(
          table,
        )[0];
        expect(stored.counter).toBe(3);
        const decoded = base64UrlDecode(stored.public_key);
        expect(decoded).toEqual(bytes);
        expect(isoBase64URL.fromBuffer(decoded)).toBe(stored.public_key);
        expect(base64UrlEncode(decoded)).toBe(prior);
      }
    } finally {
      sqlite.close();
    }
  });
});
