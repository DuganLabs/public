import { describe, it, expect, vi, afterEach } from 'vitest';
import { join } from 'node:path';
import { createSqliteD1, type SqliteD1 } from '@greenput/shared/testing';

const SCHEMA = join(__dirname, '..', '..', '..', '..', 'schema.sql');

/** Long enough to clear ADMIN_SETUP_TOKEN_MIN_LENGTH. */
const SETUP_TOKEN = 'setup-token-that-is-long-enough-to-be-a-secret';

vi.mock('@simplewebauthn/server', () => ({
  generateRegistrationOptions: vi.fn().mockResolvedValue({
    challenge: 'reg-challenge',
    rp: { name: 'Greenput Admin', id: 'localhost' },
    user: { id: 'dXNlci0x', name: 'admin@greenput.com', displayName: 'Admin' },
    pubKeyCredParams: [{ type: 'public-key', alg: -7 }],
  }),
  verifyRegistrationResponse: vi.fn().mockResolvedValue({
    verified: true,
    registrationInfo: {
      credential: {
        id: 'cred-admin-1',
        publicKey: new Uint8Array([1, 2, 3]),
        counter: 0,
        transports: ['internal'],
      },
      credentialDeviceType: 'singleDevice',
      credentialBackedUp: false,
    },
  }),
  generateAuthenticationOptions: vi.fn().mockResolvedValue({
    challenge: 'auth-challenge',
    rpId: 'localhost',
  }),
  verifyAuthenticationResponse: vi.fn().mockResolvedValue({
    verified: true,
    authenticationInfo: { newCounter: 1 },
  }),
}));

import { adminRouter } from './admin';

function makeEnv(overrides: Record<string, unknown> = {}) {
  const kvStore = new Map<string, string>();
  return {
    DB: {
      prepare: vi.fn().mockReturnValue({
        bind: vi.fn().mockReturnThis(),
        first: vi.fn().mockResolvedValue(null),
        all: vi.fn().mockResolvedValue({ results: [] }),
        run: vi.fn().mockResolvedValue({}),
      }),
    },
    SESSIONS: {
      put: vi.fn().mockImplementation((key: string, val: string) => {
        kvStore.set(key, val);
        return Promise.resolve();
      }),
      get: vi
        .fn()
        .mockImplementation((key: string) =>
          Promise.resolve(kvStore.get(key) ?? null),
        ),
      delete: vi.fn().mockResolvedValue(undefined),
    },
    ENVIRONMENT: 'development',
    ...overrides,
  };
}

function makeReq(
  path: string,
  init: RequestInit = {},
  adminSession?: Record<string, unknown>,
) {
  const req = new Request(`https://admin.greenput.com/api/admin${path}`, init);
  if (adminSession) {
    (req as unknown as Record<string, unknown>)['adminSession'] = adminSession;
  }
  return req;
}

describe('adminRouter', () => {
  it('exports adminRouter with fetch', () => {
    expect(adminRouter).toBeDefined();
    expect(typeof adminRouter.fetch).toBe('function');
  });
});

// These run against the real schema.sql through createSqliteD1, not a vi.fn()
// stand-in for DB.prepare: the guard that stops a second platform admin being
// created is the `WHERE NOT EXISTS` in the INSERT itself, which a mock would
// never parse.
describe('POST /api/admin/auth/setup', () => {
  let sqlite: SqliteD1 | undefined;

  afterEach(() => {
    sqlite?.close();
    sqlite = undefined;
  });

  function realEnv(overrides: Record<string, unknown> = {}) {
    sqlite = createSqliteD1({ files: [SCHEMA] });
    const base = makeEnv(overrides);
    return { ...base, DB: sqlite.db } as unknown as typeof base;
  }

  function setupReq(token?: string, body?: Record<string, unknown>) {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (token !== undefined) headers['X-Admin-Setup-Token'] = token;
    return makeReq('/auth/setup', {
      method: 'POST',
      headers,
      body: JSON.stringify(
        body ?? { email: 'admin@greenput.com', displayName: 'Admin' },
      ),
    });
  }

  it('404s and writes nothing when ADMIN_SETUP_TOKEN is not configured', async () => {
    const env = realEnv();
    const res = await adminRouter.fetch(setupReq(), env);

    expect(res.status).toBe(404);
    const body = (await res.json()) as { error: { code: string } };
    expect(body.error.code).toBe('NOT_FOUND');
    expect(res.headers.get('set-cookie')).toBeNull();
    expect(sqlite?.rows('admin_users')).toHaveLength(0);
    expect(env.SESSIONS.put).not.toHaveBeenCalled();
  });

  it('404s when a token is presented but none is configured', async () => {
    const env = realEnv();
    const res = await adminRouter.fetch(setupReq(SETUP_TOKEN), env);

    expect(res.status).toBe(404);
    expect(sqlite?.rows('admin_users')).toHaveLength(0);
  });

  it('404s on a wrong token, byte-identically to an unmounted path', async () => {
    const env = realEnv({ ADMIN_SETUP_TOKEN: SETUP_TOKEN });
    const res = await adminRouter.fetch(setupReq(`${SETUP_TOKEN}x`), env);

    expect(res.status).toBe(404);
    expect(await res.text()).toBe(
      JSON.stringify({ error: { code: 'NOT_FOUND', message: 'Not found' } }),
    );
    expect(sqlite?.rows('admin_users')).toHaveLength(0);
  });

  it('404s on a correct prefix of the token', async () => {
    const env = realEnv({ ADMIN_SETUP_TOKEN: SETUP_TOKEN });
    const res = await adminRouter.fetch(
      setupReq(SETUP_TOKEN.slice(0, -1)),
      env,
    );

    expect(res.status).toBe(404);
    expect(sqlite?.rows('admin_users')).toHaveLength(0);
  });

  it('404s when the configured token is too short to be a secret', async () => {
    const env = realEnv({ ADMIN_SETUP_TOKEN: 'short' });
    const res = await adminRouter.fetch(setupReq('short'), env);

    expect(res.status).toBe(404);
    expect(sqlite?.rows('admin_users')).toHaveLength(0);
  });

  it('404s before the body is even valid, so it cannot be probed', async () => {
    const env = realEnv();
    const res = await adminRouter.fetch(
      setupReq(undefined, { nope: true }),
      env,
    );

    // The token gate runs before validate(), so this is 404 rather than the
    // 400 an authorised caller would get.
    expect(res.status).toBe(404);
  });

  it('returns 400 when email is missing, once the token is right', async () => {
    const env = realEnv({ ADMIN_SETUP_TOKEN: SETUP_TOKEN });
    const res = await adminRouter.fetch(
      setupReq(SETUP_TOKEN, { displayName: 'Admin' }),
      env,
    );

    expect(res.status).toBe(400);
    expect(sqlite?.rows('admin_users')).toHaveLength(0);
  });

  it('returns 201, inserts one row and sets a session cookie on first setup', async () => {
    const env = realEnv({ ADMIN_SETUP_TOKEN: SETUP_TOKEN });
    const res = await adminRouter.fetch(setupReq(SETUP_TOKEN), env);

    expect(res.status).toBe(201);
    const body = (await res.json()) as {
      data: { user: { id: string }; needsPasskey: boolean };
    };
    expect(body.data.needsPasskey).toBe(true);
    expect(res.headers.get('set-cookie')).toContain('gp_admin_session=');

    const rows = sqlite?.rows<{ id: string; email: string }>('admin_users');
    expect(rows).toHaveLength(1);
    expect(rows?.[0].email).toBe('admin@greenput.com');
    expect(rows?.[0].id).toBe(body.data.user.id);
  });

  it('returns 403 and mints no session when an admin already exists', async () => {
    const env = realEnv({ ADMIN_SETUP_TOKEN: SETUP_TOKEN });
    sqlite?.raw
      .prepare('INSERT INTO admin_users (id, email) VALUES (?, ?)')
      .run('admin-existing', 'first@greenput.com');

    const res = await adminRouter.fetch(
      setupReq(SETUP_TOKEN, { email: 'second@greenput.com' }),
      env,
    );

    expect(res.status).toBe(403);
    const body = (await res.json()) as { error: { code: string } };
    expect(body.error.code).toBe('ADMIN_EXISTS');
    expect(res.headers.get('set-cookie')).toBeNull();
    expect(sqlite?.rows('admin_users')).toHaveLength(1);
    expect(env.SESSIONS.put).not.toHaveBeenCalled();
  });

  it('lets only one of two concurrent bootstraps win', async () => {
    const env = realEnv({ ADMIN_SETUP_TOKEN: SETUP_TOKEN });

    const [a, b] = await Promise.all([
      adminRouter.fetch(
        setupReq(SETUP_TOKEN, { email: 'a@greenput.com' }),
        env,
      ),
      adminRouter.fetch(
        setupReq(SETUP_TOKEN, { email: 'b@greenput.com' }),
        env,
      ),
    ]);

    expect([a.status, b.status].sort()).toEqual([201, 403]);
    expect(sqlite?.rows('admin_users')).toHaveLength(1);
  });
});

describe('GET /api/admin/auth/status', () => {
  it('returns configured: false when no admins exist', async () => {
    const env = makeEnv();
    (
      env.DB.prepare('').bind().first as ReturnType<typeof vi.fn>
    ).mockResolvedValue({ cnt: 0 });
    const res = await adminRouter.fetch(makeReq('/auth/status'), env);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { data: { configured: boolean } };
    expect(body.data.configured).toBe(false);
  });

  it('returns configured: true when admins exist', async () => {
    const env = makeEnv();
    (
      env.DB.prepare('').bind().first as ReturnType<typeof vi.fn>
    ).mockResolvedValue({ cnt: 1 });
    const res = await adminRouter.fetch(makeReq('/auth/status'), env);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { data: { configured: boolean } };
    expect(body.data.configured).toBe(true);
  });
});

describe('GET /api/admin/auth/me', () => {
  it('returns 401 when no session', async () => {
    const env = makeEnv();
    const res = await adminRouter.fetch(makeReq('/auth/me'), env);
    expect(res.status).toBe(401);
  });

  it('returns admin user when session is present', async () => {
    const env = makeEnv();
    const res = await adminRouter.fetch(
      makeReq(
        '/auth/me',
        {},
        { isAdmin: true, adminId: 'admin-1', email: 'admin@greenput.com' },
      ),
      env,
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as { data: { user: { email: string } } };
    expect(body.data.user.email).toBe('admin@greenput.com');
  });
});

describe('POST /api/admin/auth/logout', () => {
  it('returns 200 and clears cookie', async () => {
    const env = makeEnv();
    const res = await adminRouter.fetch(
      makeReq('/auth/logout', { method: 'POST' }),
      env,
    );
    expect(res.status).toBe(200);
    const setCookie = res.headers.get('set-cookie');
    expect(setCookie).toContain('gp_admin_session=');
    expect(setCookie).toContain('Max-Age=0');
  });
});

describe('GET /api/admin/metrics', () => {
  let fixture: SqliteD1;
  // Test only the reversal-evidence columns expected by the reader. This is
  // not a migration, deployment, refund, payment intent or provider operation.
  const feeEvidenceColumns = `ALTER TABLE lead_meter_events ADD COLUMN charge_started_at TEXT;
    ALTER TABLE lead_meter_events ADD COLUMN refund_status TEXT;
    ALTER TABLE lead_meter_events ADD COLUMN refund_started_at TEXT;
    ALTER TABLE lead_meter_events ADD COLUMN stripe_refund_id TEXT;`;
  const empty = { count: 0, cents: 0 };
  const counts = { workspaces: 2, users: 1, leads: 1, jobs: 1 };
  const jobValue = { count: 1, cents: 30000 };
  const fee = { count: 1, cents: 500 };
  const initial = {
    jobValue,
    customerPayments: empty,
    pendingFees: fee,
    paidFees: empty,
  };
  const booking = `
    INSERT INTO workspaces(id,name) VALUES ('shop','Sample'),('other','Elsewhere');
    INSERT INTO users(id,workspace_id,email,first_name,last_name,role,password_hash)
      VALUES ('owner','shop','owner@example.invalid','A','B','owner','');
    INSERT INTO customers(id,workspace_id,first_name,last_name,created_by)
      VALUES ('buyer','shop','A','B','owner'),('alternate','shop','C','D','owner');
    INSERT INTO leads(id,workspace_id,first_name,last_name,created_by)
      VALUES ('lead','shop','A','B','owner');
    INSERT INTO opportunities(id,workspace_id,lead_id,customer_id,title,created_by)
      VALUES ('offer','shop','lead','buyer','Sample','owner');
    INSERT INTO jobs(id,workspace_id,opportunity_id,customer_id,job_number,title,
      scheduled_start,scheduled_end,total,created_by)
      VALUES ('visit','shop','offer','buyer','1001','Sample','2026-01-01','2026-01-02',30000,'owner');
    INSERT INTO lead_meter_events(id,workspace_id,lead_id,job_id,vertical,price_usd)
      VALUES ('booking','shop','lead','visit','sample',5);`;
  const payment = `INSERT INTO payments(id,workspace_id,job_id,customer_id,stripe_payment_intent_id,
      amount,currency,status) VALUES ('payment','shop','visit','buyer','first',30000,'USD','succeeded');`;

  afterEach(() => fixture.close());

  async function metrics() {
    const before = fixture.raw.prepare('SELECT total_changes() AS n').get();
    const res = await adminRouter.fetch(makeReq('/metrics'), {
      DB: fixture.db,
    });
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toContain('no-store');
    expect(fixture.raw.prepare('SELECT total_changes() AS n').get()).toEqual(
      before,
    );
    const body = (await res.json()) as {
      data: { records: Record<string, unknown> };
    };
    expect(body.data).not.toHaveProperty('revenue');
    return body.data;
  }

  it('keeps the seeded demo out of every non-demo measure, including fees', async () => {
    fixture = createSqliteD1({
      files: [SCHEMA],
      sql: [feeEvidenceColumns, booking, payment],
    });
    const id = '00000000-0000-4000-8000-000000000001';
    fixture.raw.exec(
      `UPDATE workspaces SET name='Rivertown Electric' WHERE id='shop'`,
    );
    expect((await metrics()).records).toEqual({
      ...initial,
      customerPayments: jobValue,
    });
    fixture.raw.exec(`PRAGMA defer_foreign_keys=ON;
      BEGIN;
      UPDATE workspaces SET id='${id}',slug='demo' WHERE id='shop';
      ${['users', 'customers', 'leads', 'opportunities', 'jobs', 'payments', 'lead_meter_events'].map((t) => `UPDATE ${t} SET workspace_id='${id}' WHERE workspace_id='shop';`).join('\n')}
      COMMIT;`);
    expect(await metrics()).toEqual({
      workspaces: 1,
      users: 0,
      leads: 0,
      jobs: 0,
      records: {
        jobValue: empty,
        customerPayments: empty,
        pendingFees: empty,
        paidFees: empty,
      },
    });
  });

  it('requires a separate fresh admin confirmation for the exact portal session', async () => {
    fixture = createSqliteD1({
      files: [SCHEMA],
      sql: [feeEvidenceColumns, booking],
    });
    fixture.raw
      .exec(`INSERT INTO admin_users(id,email) VALUES('op','operator@example.com');
      INSERT INTO admin_webauthn_credentials(id,admin_user_id,credential_id,public_key)
      VALUES('key','op','credential','YQ');`);
    const env = makeEnv({ DB: fixture.db, ENVIRONMENT: 'production' });
    const origin = 'https://private.greenput.com';
    const app = 'https://app.greenput.com';
    const cookie = 'gp_session=business';
    const business = {
      id: 'owner',
      workspaceId: 'shop',
      role: 'owner',
      createdAt: Date.now(),
      expiresAt: Date.now() + 3600000,
    };
    await env.SESSIONS.put('session:business', JSON.stringify(business));
    await env.SESSIONS.put('challenge:admin_auth:challenge', 'pending');
    const data = Buffer.from(
      JSON.stringify({ challenge: 'challenge', origin }),
    ).toString('base64url');
    const auth = await adminRouter.fetch(
      makeReq('/auth/webauthn/login/verify?view=portal', {
        method: 'POST',
        headers: { origin, cookie },
        body: JSON.stringify({
          id: 'credential',
          response: { clientDataJSON: data },
        }),
      }),
      env,
    );
    expect(auth.status).toBe(200);
    const token = auth.headers.get('set-cookie')?.split(';')[0]?.split('=')[1];
    const record = await env.SESSIONS.get('admin_session:' + token);
    if (!record) throw new Error('Expected a separate session');
    const session = JSON.parse(record);
    const read = (who: Record<string, unknown>, c = cookie, from = app) =>
      adminRouter.fetch(
        makeReq('/portal', { headers: { origin: from, cookie: c } }, who),
        env,
      );
    for (const res of [
      await read(business),
      await read({ ...session, portal: undefined }),
      await read(session, 'gp_session=other'),
      await read(session, cookie, origin),
      await read({ ...session, portal: { ...session.portal, expiresAt: 1 } }),
      await read({ ...session, adminId: 'removed' }),
      await read(session, cookie + '; ' + cookie),
    ])
      expect(res.status).toBe(403);
    const result = await read(session);
    expect(result.status).toBe(200);
    expect(result.headers.get('cache-control')).toContain('no-store');
    const payload = await result.text();
    expect(payload).toContain('Sample');
    expect(payload).not.toMatch(/owner@example|credential|binding|session:/);
    await env.SESSIONS.put('revoked:business', 'yes');
    expect((await read(session)).status).toBe(401);
  });

  it('keeps a booking, its customer attempts and its one receiver fee independent', async () => {
    fixture = createSqliteD1({ files: [SCHEMA], sql: [feeEvidenceColumns] });
    const { raw } = fixture;
    expect(await metrics()).toEqual({
      workspaces: 0,
      users: 0,
      jobs: 0,
      leads: 0,
      records: {
        jobValue: empty,
        customerPayments: empty,
        pendingFees: empty,
        paidFees: empty,
      },
    });
    raw.exec(booking);
    expect(await metrics()).toEqual({ ...counts, records: initial });
    raw.exec(`UPDATE jobs SET status='paid';
      INSERT INTO payments(id,workspace_id,job_id,customer_id,amount,status) VALUES
        ('attempt','shop','visit','buyer',30000,'failed'),
        ('processing','shop','visit','buyer',30000,'processing'),
        ('refund','shop','visit','buyer',30000,'refunded');`);
    expect((await metrics()).records).toEqual(initial);
    raw.exec(payment);
    expect((await metrics()).records).toEqual({
      ...initial,
      customerPayments: jobValue,
    });
    raw.exec(`UPDATE lead_meter_events SET status='invoiced', payment_status='paid',
        stripe_payment_intent_id='fee';
      UPDATE payments SET status='refunded' WHERE id='payment';`);
    expect((await metrics()).records).toEqual({
      ...initial,
      pendingFees: empty,
      paidFees: fee,
    });
    raw.exec(`UPDATE jobs SET status='cancelled';
      UPDATE lead_meter_events SET status='refunded', payment_status='refunded', refund_status='succeeded';`);
    expect(await metrics()).toEqual({
      ...counts,
      records: {
        jobValue: empty,
        customerPayments: empty,
        pendingFees: empty,
        paidFees: empty,
      },
    });
  });

  it('counts a direct booking and a delivered lead once each, independently of customer attempts', async () => {
    fixture = createSqliteD1({
      files: [SCHEMA],
      sql: [feeEvidenceColumns, booking, payment],
    });
    const { raw } = fixture;
    raw.exec(`
      INSERT INTO leads(id,workspace_id,first_name,last_name,created_by)
        VALUES ('second','shop','A','B','owner');
      INSERT INTO opportunities(id,workspace_id,lead_id,customer_id,title,created_by)
        VALUES ('next','shop','second','buyer','Sample','owner');
      INSERT INTO jobs(id,workspace_id,opportunity_id,customer_id,job_number,title,
        scheduled_start,scheduled_end,total,created_by)
        VALUES ('again','shop','next','buyer','1002','Sample','2026-01-04','2026-01-05',5000,'owner');
      INSERT INTO lead_deliveries(id,lead_id,workspace_id,job_id,user_id,slot_start,slot_end)
        VALUES ('delivery','second','shop','again','owner','2026-01-04','2026-01-05');
      INSERT INTO lead_meter_events(id,workspace_id,lead_id,job_id,delivery_id,vertical,price_usd,status,payment_status)
        VALUES ('delivered','shop','second','again','delivery','sample',7,'invoiced','paid');`);
    const records = {
      jobValue: { count: 2, cents: 35000 },
      customerPayments: jobValue,
      pendingFees: fee,
      paidFees: { count: 1, cents: 700 },
    };
    expect((await metrics()).records).toEqual(records);
    raw.exec("UPDATE lead_deliveries SET lead_id='lead'");
    expect((await metrics()).records).toEqual({ ...records, paidFees: null });
    raw.exec(
      "UPDATE lead_deliveries SET lead_id='second'; UPDATE jobs SET total=9007199254740991 WHERE id='again'",
    );
    expect((await metrics()).records).toEqual({ ...records, jobValue: null });
    raw.exec(
      "UPDATE lead_meter_events SET payment_status='below_minimum',price_usd=0 WHERE id='booking'",
    );
    expect((await metrics()).records).toEqual({
      ...records,
      jobValue: null,
      pendingFees: empty,
    });
  });

  it('withholds all successful payment amounts when one success is inconsistent', async () => {
    fixture = createSqliteD1({
      files: [SCHEMA],
      sql: [feeEvidenceColumns, booking, payment],
    });
    const { raw } = fixture;
    raw.exec(`INSERT INTO payments(id,workspace_id,job_id,customer_id,amount,status)
      VALUES ('extra','shop','visit','buyer',125,'succeeded')`);
    expect((await metrics()).records).toEqual({
      ...initial,
      customerPayments: { count: 2, cents: 30125 },
    });
    for (const change of [
      "currency='eur'",
      "customer_id='alternate'",
      "workspace_id='other'",
      'job_id=NULL',
      'amount=0',
      'amount=1.5',
      'amount=-10',
      'amount=9007199254740991',
    ]) {
      raw.exec(`SAVEPOINT one; UPDATE payments SET ${change} WHERE id='extra'`);
      expect((await metrics()).records, change).toEqual({
        ...initial,
        customerPayments: null,
      });
      raw.exec('ROLLBACK TO one; RELEASE one');
    }
    raw.exec(`UPDATE lead_meter_events SET status='invoiced',payment_status='paid',
      stripe_payment_intent_id='first'`);
    expect((await metrics()).records).toEqual({
      ...initial,
      customerPayments: null,
      pendingFees: empty,
      paidFees: null,
    });
  });

  it('opens the matching workspace and user from the same local booking', async () => {
    fixture = createSqliteD1({
      files: [SCHEMA],
      sql: [feeEvidenceColumns, booking],
    });
    fixture.raw.exec(`
      INSERT INTO activity_log(id,workspace_id,user_id,entity_type,entity_id,action,meta)
        VALUES ('activity','shop','owner','job','visit','invoiced','private-record');
      UPDATE workspaces SET stripe_customer_id='billing-record' WHERE id='shop';
    `);
    const read = async (path: string) => {
      const res = await adminRouter.fetch(makeReq(path), { DB: fixture.db });
      expect(res.status).toBe(200);
      expect(res.headers.get('cache-control')).toContain('no-store');
      const body = await res.text();
      expect(body).not.toMatch(
        /private-record|billing-record|password_hash|stripe_customer_id/,
      );
      return JSON.parse(body).data;
    };
    expect(await read('/workspaces?q=Sample')).toEqual([
      {
        id: 'shop',
        name: 'Sample',
        user_count: 1,
        lead_count: 1,
        job_count: 1,
      },
    ]);
    const user = {
      id: 'owner',
      first_name: 'A',
      last_name: 'B',
      role: 'owner',
      email: 'owner@example.invalid',
      last_seen_at: null,
      created_at: expect.any(String),
    };
    expect(await read('/users?q=owner')).toEqual([
      { ...user, workspace_name: 'Sample' },
    ]);
    expect(await read('/workspaces/shop')).toEqual({
      id: 'shop',
      name: 'Sample',
      billing_status: 'trialing',
      created_at: expect.any(String),
      users: [user],
    });
    expect(await read('/workspaces/other')).toMatchObject({ users: [] });
    expect(await read('/activity')).toEqual([
      {
        entity_type: 'job',
        entity_id: null,
        workspace_name: 'Sample',
        action: 'invoiced',
        created_at: expect.any(String),
      },
    ]);
  });

  it('keeps unknowns local to the affected record group', async () => {
    fixture = createSqliteD1({
      files: [SCHEMA],
      sql: [feeEvidenceColumns, booking],
    });
    const { raw } = fixture;
    for (const total of ['-100', '0.25', '9007199254740992', "'not priced'"]) {
      raw.exec(`UPDATE jobs SET total=${total}`);
      expect((await metrics()).records).toEqual({ ...initial, jobValue: null });
    }
    raw.exec('UPDATE jobs SET total=30000');
    for (const state of [
      'failed',
      'preflight_failed',
      'unconfigured',
      'no_payment_method',
    ]) {
      raw.prepare('UPDATE lead_meter_events SET payment_status=?').run(state);
      expect((await metrics()).records).toEqual(initial);
    }
    for (const change of [
      "payment_status='processing'",
      "payment_status='charging'",
      "payment_status='capture_unknown'",
      "payment_status='paid'",
      "refund_status='requested'",
      "workspace_id='other'",
      "delivery_id='unlinked'",
      'job_id=NULL',
      'price_usd=1.3',
      'price_usd=-5',
    ]) {
      raw.exec(`SAVEPOINT one; UPDATE lead_meter_events SET ${change}`);
      expect((await metrics()).records, change).toEqual({
        ...initial,
        pendingFees: null,
      });
      raw.exec('ROLLBACK TO one; RELEASE one');
    }
    raw.exec(
      `UPDATE lead_meter_events SET status='invoiced',payment_status='paid'`,
    );
    for (const change of [
      'payment_status=NULL',
      "payment_status='failed'",
      "refund_status='unknown'",
      "status='waived', payment_status='captured_after_waiver'",
      "status='refunded', payment_status=NULL",
      "refund_status='failed'",
      "refund_reason='fraud'",
      "stripe_refund_id='unconfirmed'",
    ]) {
      raw.exec(`SAVEPOINT one; UPDATE lead_meter_events SET ${change}`);
      expect((await metrics()).records, change).toEqual({
        ...initial,
        pendingFees: empty,
        paidFees: null,
      });
      raw.exec('ROLLBACK TO one; RELEASE one');
    }
  });

  it('retains counts and merchant records before migration 060 and reads fee evidence after it', async () => {
    fixture = createSqliteD1({ files: [SCHEMA], sql: [booking, payment] });
    expect(await metrics()).toEqual({
      ...counts,
      records: {
        ...initial,
        customerPayments: jobValue,
        pendingFees: null,
        paidFees: null,
      },
    });
    fixture.raw.exec(feeEvidenceColumns);
    expect((await metrics()).records).toEqual({
      ...initial,
      customerPayments: jobValue,
    });
  });
});

describe('GET /api/admin/workspaces', () => {
  it('returns 200 with empty list', async () => {
    const env = makeEnv();
    const res = await adminRouter.fetch(makeReq('/workspaces'), env);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { data: unknown[] };
    expect(Array.isArray(body.data)).toBe(true);
  });
});

describe('GET /api/admin/workspaces/:id', () => {
  it('returns 404 when workspace not found', async () => {
    const env = makeEnv();
    const res = await adminRouter.fetch(
      makeReq('/workspaces/ws-not-found'),
      env,
    );
    expect(res.status).toBe(404);
  });

  it('returns 200 with workspace and users when found', async () => {
    const env = makeEnv();
    (
      env.DB.prepare('').bind().first as ReturnType<typeof vi.fn>
    ).mockResolvedValue({
      id: 'ws-1',
      name: 'Acme Plumbing',
      email: 'acme@example.com',
    });
    const res = await adminRouter.fetch(makeReq('/workspaces/ws-1'), env);
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      data: { id: string; users: unknown[] };
    };
    expect(body.data.id).toBe('ws-1');
    expect(Array.isArray(body.data.users)).toBe(true);
  });
});

describe('DELETE /api/admin/workspaces/:id', () => {
  it('returns 404 when workspace not found', async () => {
    const env = makeEnv();
    const res = await adminRouter.fetch(
      makeReq('/workspaces/ws-not-found', { method: 'DELETE' }),
      env,
    );
    expect(res.status).toBe(404);
  });

  it('returns 200 when workspace is deleted', async () => {
    const env = makeEnv();
    (
      env.DB.prepare('').bind().first as ReturnType<typeof vi.fn>
    ).mockResolvedValue({ id: 'ws-1' });
    const res = await adminRouter.fetch(
      makeReq('/workspaces/ws-1', { method: 'DELETE' }),
      env,
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as { data: { deleted: boolean } };
    expect(body.data.deleted).toBe(true);
  });
});

describe('GET /api/admin/users', () => {
  it('returns 200 with user list', async () => {
    const env = makeEnv();
    const res = await adminRouter.fetch(makeReq('/users'), env);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { data: unknown[] };
    expect(Array.isArray(body.data)).toBe(true);
  });
});

describe('GET /api/admin/activity', () => {
  it('returns 200 with activity list', async () => {
    const env = makeEnv();
    const res = await adminRouter.fetch(makeReq('/activity'), env);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { data: unknown[] };
    expect(Array.isArray(body.data)).toBe(true);
  });
});

describe('admin route logic', () => {
  describe('pagination query parameters', () => {
    it('defaults to page 1 when not specified', () => {
      const url = new URL('https://admin.greenput.com/api/admin/workspaces');
      const page = Math.max(
        1,
        parseInt(url.searchParams.get('page') ?? '1', 10),
      );
      expect(page).toBe(1);
    });

    it('defaults to 25 per page', () => {
      const url = new URL('https://admin.greenput.com/api/admin/workspaces');
      const perPage = Math.min(
        100,
        parseInt(url.searchParams.get('perPage') ?? '25', 10),
      );
      expect(perPage).toBe(25);
    });

    it('caps perPage at 100', () => {
      const url = new URL(
        'https://admin.greenput.com/api/admin/workspaces?perPage=500',
      );
      const perPage = Math.min(
        100,
        parseInt(url.searchParams.get('perPage') ?? '25', 10),
      );
      expect(perPage).toBe(100);
    });

    it('computes correct SQL offset from page and perPage', () => {
      const page = 3;
      const perPage = 25;
      const offset = (page - 1) * perPage;
      expect(offset).toBe(50);
    });
  });
});
