import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSqliteD1, type SqliteD1 } from '@greenput/shared/testing';
import worker from '../index';
import { clearRateLimitStore } from '../middleware/rate-limit';
import site from '../../../tenant-site/src/index';

describe('workspace branding through the API and tenant Workers', () => {
  let sqlite: SqliteD1;
  beforeEach(() => {
    clearRateLimitStore();
    sqlite = createSqliteD1({
      files: [join(__dirname, '../../../../schema.sql')],
      sql: [
        `
        INSERT INTO workspaces (id, name, slug, billing_status) VALUES
          ('first','First Repair','first-repair','active'),
          ('other','Other Repair','other-repair','active');
        INSERT INTO users (id,workspace_id,first_name,last_name,email,role,password_hash)
          VALUES ('editor','first','Test','Editor','editor@example.com','owner','');
      `,
      ],
    });
  });
  afterEach(() => sqlite.close());

  const app = 'https://app.greenput.com';
  function call(
    body?: object,
    origin = app,
    role = 'owner',
    workspaceId = 'first',
    approval?: object,
    path = '/api/branding',
  ) {
    const now = Date.now();
    const session = JSON.stringify({
      id: 'editor',
      role,
      workspaceId,
      email: 'editor@example.com',
      firstName: 'Test',
      lastName: 'Editor',
      createdAt: now,
      expiresAt: now + 3600000,
    });
    return worker.fetch(
      new Request('https://api.greenput.com' + path, {
        method: body ? 'PATCH' : 'GET',
        headers: {
          origin,
          cookie: 'gp_session=fixture',
          'content-type': 'application/json',
        },
        body: JSON.stringify(body),
      }),
      {
        ENVIRONMENT: 'production',
        DB: sqlite.db,
        INTERNAL_QA_BRANDING: approval,
        SESSIONS: {
          get: async (key: string) =>
            key === 'session:fixture' ? session : null,
        },
      } as never,
      { waitUntil: vi.fn() } as never,
    );
  }
  const page = async (host: string) => {
    const response = await site.fetch(new Request('https://' + host + '/'), {
      DB: sqlite.db,
      ENVIRONMENT: 'test',
    });
    expect(response.status).toBe(200);
    return response.text();
  };

  it('creates, patches and reloads only this workspace and renders its public fields on both host types', async () => {
    const defaults = await call();
    expect(defaults.headers.get('cache-control')).toContain('no-store');
    expect(await defaults.json()).toMatchObject({
      data: { primaryColor: '#10b981' },
    });
    const palette = {
      primaryColor: '#123456',
      secondaryColor: '#ffffff',
      accentColor: '#445566',
      fontFamily: 'Inter',
      emailFooter: 'Only for email',
    };
    const saved = await call(palette);
    expect(saved.status).toBe(200);
    expect(await saved.json()).toMatchObject({
      data: { ...palette, workspaceId: 'first' },
    });
    const updated = await call({ primaryColor: '#225588' });
    expect(updated.status).toBe(200);
    expect(await updated.json()).toMatchObject({
      data: { ...palette, primaryColor: '#225588' },
    });
    expect(await (await call()).json()).toMatchObject({
      data: { ...palette, primaryColor: '#225588' },
    });
    expect(sqlite.rows('branding')).toHaveLength(1);
    expect(sqlite.rows('activity_log')).toHaveLength(2);
    const html = await page('first-repair.greenput.com');
    expect(html).toContain('--gp-button-fill:#225588');
    expect(html).toContain('--font-family:Inter');
    expect(html).not.toContain(palette.emailFooter);
    expect(await page('other-repair.greenput.com')).not.toContain('#225588');
    sqlite.raw.exec(`UPDATE workspaces SET custom_hostname='first.example.com',
      custom_domain_status='active' WHERE id='first'`);
    expect(await page('first.example.com')).toContain(
      '--gp-button-fill:#225588',
    );
  });

  it('rejects invalid input, stale roles, other workspaces and sibling origins before writing', async () => {
    expect((await call({})).status).toBe(400);
    expect((await call({ primaryColor: 'red' })).status).toBe(400);
    const patch = { fontFamily: 'Georgia' };
    expect(
      (await call(patch, 'https://other-repair.greenput.com')).status,
    ).toBe(403);
    expect((await call(patch, app, 'tech')).status).toBe(403);
    expect((await call(patch, app, 'owner', 'other')).status).toBe(403);
    sqlite.raw.exec("UPDATE users SET role='admin'");
    expect((await call(patch)).status).toBe(403);
    expect(sqlite.rows('branding')).toHaveLength(0);
    expect(sqlite.rows('activity_log')).toHaveLength(0);
    expect((await call(patch, app, 'admin')).status).toBe(200);
  });

  it('accepts only an approved verified QA owner for branding with an expired trial and no provider activity', async () => {
    sqlite.raw.exec("UPDATE workspaces SET billing_status='trial_expired'");
    const approval = {
      workspaceId: 'first',
      ownerId: 'editor',
      slug: 'first-repair',
      approvalId: 'review-1',
      expiresAt: Date.now() + 60000,
    };
    const patch = {
      primaryColor: '#123456',
      fontFamily: 'Inter',
      emailFooter: 'Fixture',
    };
    const save = (changes: object = {}) =>
      call(patch, app, 'owner', 'first', { ...approval, ...changes });
    expect((await save()).status).toBe(402);
    sqlite.raw.exec("UPDATE users SET email_verified_at=datetime('now')");
    expect((await call(patch)).status).toBe(402);
    for (const changes of [
      { ownerId: 'other' },
      { workspaceId: 'other' },
      { slug: 'demo' },
      { approvalId: '' },
      { expiresAt: 1 },
    ])
      expect((await save(changes)).status).toBe(402);
    expect((await call(patch, app, 'admin', 'first', approval)).status).toBe(
      402,
    );
    expect((await call(patch, app, 'owner', 'other', approval)).status).toBe(
      402,
    );
    for (const path of ['/api/jobs', '/api/chat', '/api/branding?scope=all'])
      expect(
        (await call(patch, app, 'owner', 'first', approval, path)).status,
      ).toBe(402);
    expect(
      (
        await call(
          { logoUrl: 'https://example.com/logo' },
          app,
          'owner',
          'first',
          approval,
        )
      ).status,
    ).toBe(403);
    expect(sqlite.rows('activity_log')).toHaveLength(0);
    const before = sqlite.rows('workspaces');
    expect((await save()).status).toBe(200);
    expect(await (await call()).json()).toMatchObject({
      data: { ...patch, workspaceId: 'first' },
    });
    expect(sqlite.rows('workspaces')).toEqual(before);
    expect(sqlite.rows('workspace_usage_ledger')).toEqual([]);
    const [entry] = sqlite.rows<{ meta: string }>('activity_log');
    if (!entry) throw new Error('Expected the approval receipt');
    expect(JSON.parse(entry.meta)).toMatchObject({
      scope: 'internal-qa-branding',
      approvalId: 'review-1',
    });
    sqlite.raw.exec(
      "UPDATE workspaces SET stripe_customer_id='connected' WHERE id='first'",
    );
    expect((await save()).status).toBe(402);
    expect(sqlite.rows('activity_log')).toHaveLength(1);
  });

  it('keeps the previous value if billing or the audit write prevents a save', async () => {
    expect((await call({ primaryColor: '#111111' })).status).toBe(200);
    sqlite.raw.exec(
      "UPDATE workspaces SET billing_status='past_due' WHERE id='first'",
    );
    expect((await call({ primaryColor: '#222222' })).status).toBe(402);
    sqlite.raw.exec(`
      UPDATE workspaces SET billing_status='active' WHERE id='first';
      CREATE TRIGGER reject_audit BEFORE INSERT ON activity_log
        BEGIN SELECT RAISE(ABORT, 'audit unavailable'); END;
    `);
    expect((await call({ primaryColor: '#333333' })).status).toBe(500);
    expect(await (await call()).json()).toMatchObject({
      data: { primaryColor: '#111111' },
    });
    expect(sqlite.rows('activity_log')).toHaveLength(1);
  });
});

describe('branding schema validation', () => {
  it('rejects empty body', async () => {
    const { UpdateBrandingSchema } =
      await import('@greenput/shared/validators');
    expect(UpdateBrandingSchema.safeParse({}).success).toBe(false);
  });

  it('accepts valid hex colors', async () => {
    const { UpdateBrandingSchema } =
      await import('@greenput/shared/validators');
    expect(
      UpdateBrandingSchema.safeParse({ primaryColor: '#ff5733' }).success,
    ).toBe(true);
    expect(
      UpdateBrandingSchema.safeParse({ accentColor: '#3b82f6' }).success,
    ).toBe(true);
  });

  it('rejects invalid hex colors', async () => {
    const { UpdateBrandingSchema } =
      await import('@greenput/shared/validators');
    expect(
      UpdateBrandingSchema.safeParse({ primaryColor: 'red' }).success,
    ).toBe(false);
    expect(
      UpdateBrandingSchema.safeParse({ primaryColor: '#f00' }).success,
    ).toBe(false);
  });

  it('accepts nullable logoUrl and valid URL', async () => {
    const { UpdateBrandingSchema } =
      await import('@greenput/shared/validators');
    expect(UpdateBrandingSchema.safeParse({ logoUrl: null }).success).toBe(
      true,
    );
    expect(
      UpdateBrandingSchema.safeParse({
        logoUrl: 'https://example.com/logo.png',
      }).success,
    ).toBe(true);
    expect(
      UpdateBrandingSchema.safeParse({ logoUrl: 'not-a-url' }).success,
    ).toBe(false);
  });

  it('accepts secondaryColor and accentColor', async () => {
    const { UpdateBrandingSchema } =
      await import('@greenput/shared/validators');
    expect(
      UpdateBrandingSchema.safeParse({ secondaryColor: '#1f2937' }).success,
    ).toBe(true);
    expect(
      UpdateBrandingSchema.safeParse({ accentColor: '#3b82f6' }).success,
    ).toBe(true);
  });

  it('accepts fontFamily field', async () => {
    const { UpdateBrandingSchema } =
      await import('@greenput/shared/validators');
    expect(
      UpdateBrandingSchema.safeParse({ fontFamily: 'Inter' }).success,
    ).toBe(true);
  });

  it('rejects empty string fontFamily', async () => {
    const { UpdateBrandingSchema } =
      await import('@greenput/shared/validators');
    expect(UpdateBrandingSchema.safeParse({ fontFamily: '' }).success).toBe(
      false,
    );
  });

  it('accepts null customDomain', async () => {
    const { UpdateBrandingSchema } =
      await import('@greenput/shared/validators');
    expect(UpdateBrandingSchema.safeParse({ customDomain: null }).success).toBe(
      true,
    );
  });
});
