import { it, expect } from 'vitest';
import { join } from 'node:path';
import { createSqliteD1 } from '@greenput/shared/testing';
import { PublicationGrants } from './sites';
import type { Env } from '../env';

it('uses only the reviewed, unexpired site, key, workspace and verified owner combination', async () => {
  const db = createSqliteD1({
    files: [join(__dirname, '../../../../schema.sql')],
  });
  try {
    const env = {
      DB: db.db,
      ENVIRONMENT: 'production',
      SITE_DIRECTORY: {},
    } as unknown as Env;
    const now = Date.now();
    const scope = {
      tenantId: 1,
      siteId: 'shop',
      apexHost: 'shop.example.com',
      ownerHost: 'private.shop.example.com',
      origin: 'https://private.shop.example.com',
      subject: 's'.repeat(43),
      capability: 'site:publish',
    };
    const request = (overrides = {}) =>
      PublicationGrants.fetch(
        new Request('https://grants.internal/check', {
          method: 'POST',
          body: JSON.stringify({ ...scope, ...overrides }),
        }),
        env,
      );
    db.raw.exec(`
      INSERT INTO workspaces(id,name,slug,billing_status) VALUES('primary','Fixture','shop','active');
      INSERT INTO users(id,workspace_id,first_name,last_name,email,role,password_hash,email_verified_at)
        VALUES ('one','primary','Sample','Owner','owner@example.com','owner','',datetime('now'));
    `);
    expect((await request()).status).toBe(403);
    db.raw
      .prepare(
        `INSERT INTO site_management_grants(id,workspace_id,user_id,tenant_id,site_id,apex_host,owner_subject,reviewed_at,expires_at)
      VALUES('grant','primary','one',1,'shop','shop.example.com',?,?,?)`,
      )
      .run(scope.subject, now - 5000, now + 60000);
    expect((await request()).status).toBe(200);
    for (const changed of [
      { siteId: 'other' },
      { tenantId: 2 },
      { subject: 'z'.repeat(43) },
      { origin: 'https://app.greenput.com' },
      { ownerHost: 'private.other.example.com' },
      { capability: 'site:launch' },
    ])
      expect((await request(changed)).status).toBe(403);
    db.raw.exec('UPDATE users SET email_verified_at=NULL');
    expect((await request()).status).toBe(403);
    db.raw.exec("UPDATE users SET email_verified_at=datetime('now')");
    db.raw
      .prepare('UPDATE site_management_grants SET expires_at=?')
      .run(now - 1000);
    expect((await request()).status).toBe(403);
  } finally {
    db.close();
  }
});
