import type {
  RegistrationResponseJSON,
  AuthenticationResponseJSON,
} from '@simplewebauthn/server';
import {
  base64UrlEncode,
  base64UrlDecode,
  decodeUtf8,
  utf8Bytes,
} from '../lib/base64url';
import { IRequest, Router } from 'itty-router';
import type { Env } from '../env';
import { json, error, notFound, newId, paginate } from '../lib/response';
import { appOrigin } from '../lib/origins';
import { reviewContributions } from './service-contributions';
import { qaBrandingAccess } from '../middleware/billing-gate';
import { requireAuth } from '../middleware/auth';
import type { AdminSession } from '../middleware/admin-auth';
import { validate } from '../middleware/validate';
import { rpOriginRefusal } from '../lib/webauthn-origin';
import { requireAdminSetupToken } from '../middleware/admin-setup';
import { AdminSetupSchema } from '@greenput/shared/validators';
import {
  generateRegistrationOptions,
  verifyRegistrationResponse,
  generateAuthenticationOptions,
  verifyAuthenticationResponse,
} from '@simplewebauthn/server';
import type { AuthenticatorTransportFuture } from '@simplewebauthn/types';

export const adminRouter = Router({ base: '/api/admin' });

const ADMIN_SESSION_TTL = 60 * 60 * 24; // 1 day
const CHALLENGE_TTL_SECONDS = 300; // 5 minutes

/**
 * Determine admin WebAuthn RP config based on the request origin.
 *   - Pages preview: *.greenput-admin.pages.dev → rpID = greenput-admin.pages.dev
 *   - Staging:       admin.greenput.site        → rpID = greenput.site
 *   - Production:    admin.greenput.com         → rpID = greenput.com
 */
function adminRpConfig(
  env: Env,
  requestOrigin?: string,
): {
  rpID: string;
  rpName: string;
  origins: string[];
} {
  if (env.ENVIRONMENT === 'development') {
    return {
      rpID: 'localhost',
      rpName: 'Greenput Admin',
      origins: ['http://localhost:4200', 'http://localhost:4201'],
    };
  }

  if (requestOrigin) {
    // Pages preview: *.greenput-admin.pages.dev
    const pagesMatch = requestOrigin.match(
      /^https:\/\/[a-z0-9-]+\.(greenput-admin\.pages\.dev)$/,
    );
    if (pagesMatch) {
      return {
        rpID: pagesMatch[1],
        rpName: 'Greenput Admin',
        origins: [requestOrigin],
      };
    }

    // Staging
    if (/^https:\/\/admin\.greenput\.site$/.test(requestOrigin)) {
      return {
        rpID: 'greenput.site',
        rpName: 'Greenput Admin',
        origins: [requestOrigin],
      };
    }
  }

  // Production (private.greenput.com/admin replaces retired admin.greenput.com)
  return {
    rpID: 'greenput.com',
    rpName: 'Greenput Admin',
    origins: ['https://private.greenput.com', 'https://admin.greenput.com'],
  };
}

function buildAdminSessionCookie(
  token: string,
  env: Env,
  maxAge: number,
): string {
  const parts = [
    `gp_admin_session=${token}`,
    'HttpOnly',
    'Secure',
    `Max-Age=${maxAge}`,
    'Path=/',
    'SameSite=Lax',
  ];

  if (env.ENVIRONMENT === 'production') {
    parts.push('Domain=.greenput.com');
  } else if (env.ENVIRONMENT === 'staging') {
    parts.push('Domain=.greenput.site');
  }

  return parts.join('; ');
}

// ── Admin Setup (first admin registration — only when no admins exist) ──
//
// Two independent conditions have to hold, and BOTH are enforced here rather
// than by the caller being friendly:
//
//   1. requireAdminSetupToken — the caller holds ADMIN_SETUP_TOKEN, pushed as
//      a Worker secret by the pipeline from a GitHub Actions secret of the
//      same name. (The org's policy is that secrets live in Doppler; Doppler
//      is not wired into this repo's ci.yml, so saying so here would send the
//      next person to the wrong place.) Absent on this Worker => the route 404s
//      as if it were never mounted. It runs before validate() so an
//      unauthenticated caller's body is never parsed.
//   2. The table is still empty. Checked by the INSERT itself, not by a SELECT
//      before it: two bootstraps racing each other could both read an empty
//      table and both insert.
//
// The route stays deployed rather than being compiled out once an admin exists,
// because a fresh environment (a rebuilt staging, a restored database) has to
// be bootstrappable without a hand-written row in a live database. What used to
// be "whoever arrives first" is now "whoever holds the secret, once".

adminRouter.post(
  '/auth/setup',
  requireAdminSetupToken,
  validate(AdminSetupSchema),
  async (req: IRequest, env: Env) => {
    const body = (
      req as unknown as {
        validatedBody: { email: string; displayName: string };
      }
    ).validatedBody;

    const adminId = newId();
    // One statement, so "no admin exists yet" and "write the row" cannot be
    // interleaved by a concurrent request. Deliberately does not lean on
    // admin_users.email being UNIQUE: schema.sql and the live database are
    // known to disagree about column constraints, so the guard is the
    // WHERE NOT EXISTS, which is plain SQL semantics either way.
    await env.DB.prepare(
      `INSERT INTO admin_users (id, email, display_name)
       SELECT ?, ?, ? WHERE NOT EXISTS (SELECT 1 FROM admin_users)`,
    )
      .bind(adminId, body.email, body.displayName ?? '')
      .run();

    // Read the row back rather than trusting D1's meta.changes: if the insert
    // was suppressed there is already an admin, and no session may be minted.
    const inserted = await env.DB.prepare(
      'SELECT id FROM admin_users WHERE id = ?',
    )
      .bind(adminId)
      .first<{ id: string }>();

    if (!inserted) {
      return error('Admin already configured', 403, 'ADMIN_EXISTS');
    }

    // Create session so the admin can immediately register a passkey
    const sessionToken = newId();
    const sessionData: AdminSession = {
      isAdmin: true,
      adminId,
      email: body.email,
    };

    await env.SESSIONS.put(
      `admin_session:${sessionToken}`,
      JSON.stringify(sessionData),
      { expirationTtl: ADMIN_SESSION_TTL },
    );

    const response = json({
      data: {
        user: { id: adminId, email: body.email, isAdmin: true },
        needsPasskey: true,
      },
    });

    const headers = new Headers(response.headers);
    headers.append(
      'Set-Cookie',
      buildAdminSessionCookie(sessionToken, env, ADMIN_SESSION_TTL),
    );

    return new Response(response.body, { status: 201, headers });
  },
);

// ── Passkey Register: generate options ──────────────────────

adminRouter.post(
  '/auth/webauthn/register/options',
  async (req: IRequest, env: Env) => {
    const session = (req as unknown as { adminSession?: AdminSession })
      .adminSession;
    if (!session) return error('Unauthorized', 401, 'UNAUTHORIZED');

    const adminUser = await env.DB.prepare(
      'SELECT id, email, display_name FROM admin_users WHERE id = ?',
    )
      .bind(session.adminId)
      .first<{ id: string; email: string; display_name: string }>();

    if (!adminUser) return error('Admin user not found', 404, 'NOT_FOUND');

    const existingCreds = await env.DB.prepare(
      'SELECT credential_id, transports FROM admin_webauthn_credentials WHERE admin_user_id = ?',
    )
      .bind(adminUser.id)
      .all<{ credential_id: string; transports: string | null }>();

    const excludeCredentials = (existingCreds.results ?? []).map((c) => ({
      id: c.credential_id,
      transports: c.transports
        ? (JSON.parse(c.transports) as AuthenticatorTransportFuture[])
        : undefined,
    }));

    const { rpID, rpName } = adminRpConfig(
      env,
      req.headers.get('origin') ?? undefined,
    );

    const options = await generateRegistrationOptions({
      rpID,
      rpName,
      userID: utf8Bytes(adminUser.id),
      userName: adminUser.email,
      userDisplayName: adminUser.display_name || adminUser.email,
      attestationType: 'none',
      excludeCredentials,
      authenticatorSelection: {
        residentKey: 'preferred',
        userVerification: 'preferred',
      },
    });

    await env.SESSIONS.put(
      `challenge:admin_reg:${adminUser.id}`,
      options.challenge,
      { expirationTtl: CHALLENGE_TTL_SECONDS },
    );

    return json({ data: options });
  },
);

// ── Passkey Register: verify response ───────────────────────

adminRouter.post(
  '/auth/webauthn/register/verify',
  async (req: IRequest, env: Env) => {
    const session = (req as unknown as { adminSession?: AdminSession })
      .adminSession;
    if (!session) return error('Unauthorized', 401, 'UNAUTHORIZED');

    const body = await req.json<RegistrationResponseJSON>();
    const expectedChallenge = await env.SESSIONS.get(
      `challenge:admin_reg:${session.adminId}`,
    );

    if (!expectedChallenge) {
      return error('Challenge expired or not found', 400, 'CHALLENGE_EXPIRED');
    }

    const { rpID, origins } = adminRpConfig(
      env,
      req.headers.get('origin') ?? undefined,
    );

    // The same throw-not-false failure as the contractor surface: an origin
    // adminRpConfig does not recognise falls through to rpID 'greenput.com'
    // with origins ['https://admin.greenput.com'], and the library throws
    // rather than returning verified:false — which used to escape to
    // withErrorHandler as a 500 INTERNAL. adminRpConfig is a near-verbatim copy
    // of rpConfig, so it had a near-verbatim copy of the bug; the refusal lives
    // in lib/webauthn-origin.ts precisely so it cannot be fixed on one surface
    // and forgotten on the other.
    let verification: Awaited<ReturnType<typeof verifyRegistrationResponse>>;
    try {
      verification = await verifyRegistrationResponse({
        response: body,
        expectedChallenge,
        expectedOrigin: origins,
        expectedRPID: rpID,
      });
    } catch (err) {
      const refusal = await rpOriginRefusal({
        err,
        body,
        origins,
        rpID,
        env,
        req: req as unknown as Request,
        surface: 'admin',
      });
      if (refusal) return refusal;
      throw err;
    }

    if (!verification.verified || !verification.registrationInfo) {
      return error(
        'Registration verification failed',
        400,
        'VERIFICATION_FAILED',
      );
    }

    const { credential, credentialDeviceType, credentialBackedUp } =
      verification.registrationInfo;

    await env.DB.prepare(
      `INSERT INTO admin_webauthn_credentials
       (id, admin_user_id, credential_id, public_key, counter, device_type, backed_up, transports)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    )
      .bind(
        newId(),
        session.adminId,
        credential.id,
        base64UrlEncode(credential.publicKey),
        credential.counter,
        credentialDeviceType,
        credentialBackedUp ? 1 : 0,
        JSON.stringify(credential.transports ?? []),
      )
      .run();

    await env.SESSIONS.delete(`challenge:admin_reg:${session.adminId}`);

    return json({ data: { verified: true } });
  },
);

// ── Passkey Login: generate options ─────────────────────────

adminRouter.post(
  '/auth/webauthn/login/options',
  async (req: IRequest, env: Env) => {
    const { rpID } = adminRpConfig(env, req.headers.get('origin') ?? undefined);

    const options = await generateAuthenticationOptions({
      rpID,
      userVerification: 'preferred',
    });

    await env.SESSIONS.put(
      `challenge:admin_auth:${options.challenge}`,
      'pending',
      { expirationTtl: CHALLENGE_TTL_SECONDS },
    );

    return json({ data: options });
  },
);

// An explicit step-up on the existing private origin can also open a short,
// read-only view inside the same business session. Never persist its cookie.
async function businessBinding(req: IRequest) {
  const matches = (req.headers.get('cookie') ?? '')
    .split(';')
    .map((part) => part.trim())
    .filter((part) => part.startsWith('gp_session='));
  if (matches.length !== 1 || !matches[0]?.slice('gp_session='.length))
    return null;
  return base64UrlEncode(
    new Uint8Array(
      await crypto.subtle.digest('SHA-256', utf8Bytes(matches[0])),
    ),
  );
}

// ── Passkey Login: verify response ──────────────────────────

adminRouter.post(
  '/auth/webauthn/login/verify',
  async (req: IRequest, env: Env) => {
    const body = await req.json<AuthenticationResponseJSON>();
    const credentialId = body.id;

    if (!credentialId) {
      return error('Missing credential ID', 400, 'MISSING_CREDENTIAL');
    }

    const cred = await env.DB.prepare(
      'SELECT * FROM admin_webauthn_credentials WHERE credential_id = ?',
    )
      .bind(credentialId)
      .first<{
        id: string;
        admin_user_id: string;
        credential_id: string;
        public_key: string;
        counter: number;
        transports: string | null;
      }>();

    if (!cred) {
      return error('Unauthorized', 401, 'UNAUTHORIZED');
    }

    const clientData = JSON.parse(decodeUtf8(body.response.clientDataJSON));
    const expectedChallenge = clientData.challenge;

    const challengeExists = await env.SESSIONS.get(
      `challenge:admin_auth:${expectedChallenge}`,
    );
    if (!challengeExists) {
      return error('Challenge expired or not found', 400, 'CHALLENGE_EXPIRED');
    }

    const { rpID, origins } = adminRpConfig(
      env,
      req.headers.get('origin') ?? undefined,
    );

    const publicKeyBytes = base64UrlDecode(cred.public_key);

    // Same refusal on the admin sign-in half — see the note in
    // register/verify above.
    let verification: Awaited<ReturnType<typeof verifyAuthenticationResponse>>;
    try {
      verification = await verifyAuthenticationResponse({
        response: body,
        expectedChallenge,
        expectedOrigin: origins,
        expectedRPID: rpID,
        credential: {
          id: cred.credential_id,
          publicKey: publicKeyBytes,
          counter: cred.counter,
          transports: cred.transports ? JSON.parse(cred.transports) : undefined,
        },
      });
    } catch (err) {
      const refusal = await rpOriginRefusal({
        err,
        body,
        origins,
        rpID,
        env,
        req: req as unknown as Request,
        surface: 'admin',
      });
      if (refusal) return refusal;
      throw err;
    }

    if (!verification.verified) {
      return error('Unauthorized', 401, 'UNAUTHORIZED');
    }

    await env.DB.prepare(
      'UPDATE admin_webauthn_credentials SET counter = ? WHERE id = ?',
    )
      .bind(verification.authenticationInfo.newCounter, cred.id)
      .run();

    await env.SESSIONS.delete(`challenge:admin_auth:${expectedChallenge}`);

    const adminUser = await env.DB.prepare(
      'SELECT id, email, display_name FROM admin_users WHERE id = ?',
    )
      .bind(cred.admin_user_id)
      .first<{ id: string; email: string; display_name: string }>();

    if (!adminUser) {
      return error('Unauthorized', 401, 'UNAUTHORIZED');
    }

    const sessionToken = newId();
    const sessionData: AdminSession = {
      isAdmin: true,
      adminId: adminUser.id,
      email: adminUser.email,
    };
    if (
      env.ENVIRONMENT === 'production' &&
      req.headers.get('origin') === 'https://private.greenput.com' &&
      clientData.origin === 'https://private.greenput.com' &&
      new URL(req.url).searchParams.get('view') === 'portal'
    ) {
      const binding = await businessBinding(req);
      if (binding)
        sessionData.portal = { binding, expiresAt: Date.now() + 15 * 60_000 };
    }

    await env.SESSIONS.put(
      `admin_session:${sessionToken}`,
      JSON.stringify(sessionData),
      { expirationTtl: ADMIN_SESSION_TTL },
    );

    const response = json({
      data: {
        user: {
          id: adminUser.id,
          email: adminUser.email,
          displayName: adminUser.display_name,
          isAdmin: true,
        },
      },
    });

    const headers = new Headers(response.headers);
    headers.append(
      'Set-Cookie',
      buildAdminSessionCookie(sessionToken, env, ADMIN_SESSION_TTL),
    );

    return new Response(response.body, { status: 200, headers });
  },
);

// ── Check setup status ──────────────────────────────────────

adminRouter.get('/auth/status', async (_req: IRequest, env: Env) => {
  const count = await env.DB.prepare(
    'SELECT COUNT(*) AS cnt FROM admin_users',
  ).first<{ cnt: number }>();

  return json({
    data: {
      configured: (count?.cnt ?? 0) > 0,
    },
  });
});

// ── Logout ──────────────────────────────────────────────────

adminRouter.post('/auth/logout', async (req: IRequest, env: Env) => {
  const cookieHeader = req.headers.get('cookie') ?? '';
  const match = cookieHeader.match(/(?:^|;\s*)gp_admin_session=([^;]*)/);
  const token = match ? decodeURIComponent(match[1]) : null;

  if (token) {
    await env.SESSIONS.delete(`admin_session:${token}`);
  }

  const response = json({ data: { ok: true } });
  const headers = new Headers(response.headers);
  headers.append('Set-Cookie', buildAdminSessionCookie('', env, 0));

  return new Response(response.body, { status: 200, headers });
});

// ── Me ──────────────────────────────────────────────────────

adminRouter.get('/auth/me', async (req: IRequest, _env: Env) => {
  const session = (req as unknown as { adminSession?: AdminSession })
    .adminSession;
  if (!session) return error('Unauthorized', 401, 'UNAUTHORIZED');
  return json({
    data: {
      user: { id: session.adminId, email: session.email, isAdmin: true },
    },
  });
});

// ── Metrics ───────────────────────────────────────────────────

// These are independent recorded amounts, never revenue, settlement or a
// balance. Aggregate each source before returning it so that payment attempts
// cannot multiply job values or receiver fees. A NULL amount invalidates its
// entire group. TOTAL returns zero for no rows and avoids integer overflow;
// reject unsafe results before returning anything to the console.
const metricTotals = `COUNT(*) AS n,
  CASE WHEN COUNT(cents)=COUNT(*) THEN TOTAL(cents) END AS cents`;

type MetricTotal = { n: number; cents: number | null };

function metricRecord(row: MetricTotal | null) {
  if (
    !row ||
    !Number.isSafeInteger(row.n) ||
    row.n < 0 ||
    row.cents === null ||
    !Number.isSafeInteger(row.cents) ||
    row.cents < 0
  )
    return null;
  return { count: row.n, cents: row.cents };
}

// Reserved reference workspace from scripts/preview/seed.sql. A display
// name, trade or trial state cannot identify a demonstration workspace.
const demoId = '00000000-0000-4000-8000-000000000001';
const nonDemo = (column: string) =>
  `${column} NOT IN (SELECT id FROM workspaces WHERE id='${demoId}' AND slug='demo')`;

const jobValueSql = `SELECT ${metricTotals} FROM (
  SELECT CASE WHEN total BETWEEN 0 AND 9007199254740991 AND total=CAST(total AS INTEGER)
              THEN total END AS cents
  FROM jobs WHERE status<>'cancelled' AND ${nonDemo('workspace_id')}
)`;

// Keep inconsistent successes in the denominator. Filtering them out would
// silently turn a missing customer link or another currency into a USD zero.
const customerPaymentsSql = `SELECT ${metricTotals} FROM (
  SELECT CASE WHEN lower(p.currency)='usd' AND typeof(p.amount)='integer'
    AND p.amount BETWEEN 1 AND 9007199254740991
    AND j.id IS NOT NULL AND c.id IS NOT NULL
    AND NOT EXISTS (SELECT 1 FROM lead_meter_events WHERE stripe_payment_intent_id=p.stripe_payment_intent_id)
    AND NOT EXISTS (SELECT 1 FROM deposits WHERE stripe_payment_intent_id=p.stripe_payment_intent_id)
    AND NOT EXISTS (SELECT 1 FROM workspace_usage_ledger WHERE stripe_payment_intent_id=p.stripe_payment_intent_id)
    THEN p.amount END AS cents
  FROM payments p
  LEFT JOIN jobs j ON j.id=p.job_id AND j.workspace_id=p.workspace_id AND j.customer_id=p.customer_id
  LEFT JOIN customers c ON c.id=p.customer_id AND c.workspace_id=p.workspace_id
  WHERE p.status='succeeded' AND ${nonDemo('p.workspace_id')}
)`;

// Both fee buckets must use one snapshot: a payment transition between two
// reads must never count the same booking twice. A direct booking has no
// delivery_id. If one is recorded, require its exact job and receiving shop.
// Migration 060 supplies the reversal evidence. Older databases can still
// report counts, job values and linked merchant payments.
const bookingFeesSql = `SELECT bucket, ${metricTotals} FROM (
  SELECT CASE WHEN m.status='pending' THEN 'pending' ELSE 'paid' END AS bucket,
    CASE WHEN m.price_usd BETWEEN 1 AND 90071992547409 AND m.price_usd=CAST(m.price_usd AS INTEGER)
      AND l.id IS NOT NULL AND j.id IS NOT NULL AND o.id IS NOT NULL
      AND (m.delivery_id IS NULL OR d.id IS NOT NULL)
      AND m.refund_status IS NULL AND m.refund_reason IS NULL
      AND m.refund_started_at IS NULL AND m.stripe_refund_id IS NULL
      AND NOT EXISTS (SELECT 1 FROM payments WHERE stripe_payment_intent_id=m.stripe_payment_intent_id)
      AND NOT EXISTS (SELECT 1 FROM deposits WHERE stripe_payment_intent_id=m.stripe_payment_intent_id)
      AND NOT EXISTS (SELECT 1 FROM workspace_usage_ledger WHERE stripe_payment_intent_id=m.stripe_payment_intent_id)
      AND ((m.status='invoiced' AND m.payment_status='paid')
        OR (m.status='pending' AND m.invoiced_at IS NULL AND
          (m.payment_status='failed' OR (m.stripe_payment_intent_id IS NULL AND m.charge_started_at IS NULL
            AND (m.payment_status IS NULL OR m.payment_status IN ('unconfigured','preflight_failed','no_payment_method'))))))
      THEN m.price_usd*100 END AS cents
  FROM lead_meter_events m
  LEFT JOIN leads l ON l.id=m.lead_id AND l.workspace_id=m.workspace_id
  LEFT JOIN jobs j ON j.id=m.job_id AND j.workspace_id=m.workspace_id
  LEFT JOIN opportunities o ON o.id=j.opportunity_id AND o.workspace_id=m.workspace_id AND o.lead_id=m.lead_id
  LEFT JOIN lead_deliveries d ON d.id=m.delivery_id AND d.workspace_id=m.workspace_id
    AND d.job_id=m.job_id AND d.lead_id=m.lead_id
  WHERE ${nonDemo('m.workspace_id')} AND (m.status IN ('pending','invoiced')
      OR (m.status='waived' AND m.payment_status IN ('paid','captured_after_waiver'))
      OR (m.status='refunded' AND (m.refund_status IS NOT 'succeeded' OR m.payment_status IS NOT 'refunded')))
    AND NOT (m.status='pending' AND m.price_usd=0 AND m.stripe_payment_intent_id IS NULL
      AND m.charge_started_at IS NULL AND m.refund_status IS NULL
      AND (m.payment_status IS NULL OR m.payment_status IN ('below_minimum','unconfigured')))
) GROUP BY bucket`;

async function bookingFees(db: D1Database) {
  const unavailable = { pendingFees: null, paidFees: null };
  try {
    const response = await db
      .prepare(bookingFeesSql)
      .all<MetricTotal & { bucket: 'pending' | 'paid' }>();
    if ('success' in response && !response.success) return unavailable;
    const record = (bucket: 'pending' | 'paid') =>
      metricRecord(
        response.results.find((r) => r.bucket === bucket) ?? { n: 0, cents: 0 },
      );
    return { pendingFees: record('pending'), paidFees: record('paid') };
  } catch {
    return unavailable;
  }
}

async function platformMetrics(env: Env) {
  const amount = async (sql: string) =>
    metricRecord(await env.DB.prepare(sql).first<MetricTotal>());
  const [counts, jobValue, customerPayments, fees] = await Promise.all([
    env.DB.prepare(
      `SELECT
      (SELECT COUNT(*) FROM workspaces WHERE ${nonDemo('id')}) AS workspaces,
      (SELECT COUNT(*) FROM users WHERE ${nonDemo('workspace_id')}) AS users,
      (SELECT COUNT(*) FROM leads WHERE ${nonDemo('workspace_id')}) AS leads,
      (SELECT COUNT(*) FROM jobs WHERE ${nonDemo('workspace_id')}) AS jobs`,
    ).first<{
      workspaces: number;
      users: number;
      leads: number;
      jobs: number;
    }>(),
    amount(jobValueSql).catch(() => null),
    amount(customerPaymentsSql).catch(() => null),
    bookingFees(env.DB),
  ]);
  return { ...counts, records: { jobValue, customerPayments, ...fees } };
}

adminRouter.get('/metrics', async (_req: IRequest, env: Env) =>
  privateRecords({ data: await platformMetrics(env) }),
);

// requireAdmin runs on /api/admin/* before dispatch. Recheck the business
// session separately. No API key, role name, email or workspace slug grants access.
async function portalAccess(req: IRequest, env: Env) {
  const session = (req as unknown as { adminSession?: AdminSession })
    .adminSession;
  const scope = session?.portal;
  const origin = appOrigin(env);
  if (
    !origin ||
    req.headers.get('origin') !== origin ||
    session?.isAdmin !== true ||
    !session.adminId ||
    !scope ||
    !Number.isSafeInteger(scope.expiresAt) ||
    scope.expiresAt <= Date.now() ||
    !scope.binding ||
    scope.binding !== (await businessBinding(req))
  ) {
    return error('Platform sign-in required', 403, 'FORBIDDEN');
  }
  const denied = await requireAuth(req as unknown as Request, env);
  if (denied) return denied;
  const admin = await env.DB.prepare('SELECT id FROM admin_users WHERE id=?')
    .bind(session.adminId)
    .first();
  if (!admin) return error('Platform sign-in required', 403, 'FORBIDDEN');
  return { session, scope };
}

adminRouter.all('/service-contributions', async (req: IRequest, env: Env) => {
  const access = await portalAccess(req, env);
  if (access instanceof Response) return access;
  if (
    req.headers.has('authorization') ||
    access.session.adminId !== env.SERVICE_LIBRARY_ADMIN_ID
  )
    return error('Service library access required', 403, 'FORBIDDEN');
  return reviewContributions(
    req as unknown as Request,
    env,
    access.session.adminId,
  );
});

adminRouter.get('/portal', async (req: IRequest, env: Env) => {
  const access = await portalAccess(req, env);
  if (access instanceof Response) return access;
  const { session, scope } = access;
  const { limit, offset, page } = paginate(new URL(req.url));
  if (
    !Number.isSafeInteger(offset) ||
    offset < 0 ||
    !Number.isSafeInteger(limit) ||
    limit < 1
  )
    return error('Invalid page', 400, 'INVALID_PAGE');
  const qa = await qaBrandingAccess(req as unknown as Request, env);
  const [metrics, rows, total] = await Promise.all([
    platformMetrics(env),
    env.DB.prepare(
      `SELECT w.name,
      CASE WHEN w.id=? AND w.slug='demo' THEN 'demo' WHEN w.id=? THEN 'internal-qa' ELSE 'unclassified' END AS category,
      (SELECT COUNT(*) FROM users u WHERE u.workspace_id=w.id) AS users,
      (SELECT COUNT(*) FROM users u WHERE u.workspace_id=w.id AND u.role='owner') AS owners,
      (SELECT COUNT(*) FROM leads l WHERE l.workspace_id=w.id) AS leads,
      (SELECT COUNT(*) FROM jobs j WHERE j.workspace_id=w.id) AS jobs
      FROM workspaces w ORDER BY w.name,w.id LIMIT ? OFFSET ?`,
    )
      .bind(demoId, qa?.workspaceId ?? null, limit, offset)
      .all(),
    env.DB.prepare('SELECT COUNT(*) AS n FROM workspaces').first<{
      n: number;
    }>(),
  ]);
  return privateRecords({
    data: {
      ...(qa ? { brandingQaUntil: qa.expiresAt } : {}),
      ...(session.adminId === env.SERVICE_LIBRARY_ADMIN_ID
        ? { serviceReview: true }
        : {}),
      administrator: session.email,
      expiresAt: scope.expiresAt,
      metrics,
      workspaces: rows.results,
      page,
      perPage: limit,
      total: total?.n,
    },
  });
});

// The operator tables consume a narrow projection. Keep provider settings,
// billing identifiers and raw activity payloads out of the private console.
function privateRecords(payload: unknown): Response {
  const response = json(payload);
  response.headers.set('Cache-Control', 'private, no-store');
  return response;
}

// ── Workspaces ────────────────────────────────────────────────

adminRouter.get('/workspaces', async (req: IRequest, env: Env) => {
  const url = new URL(req.url);
  const { limit, offset, page } = paginate(url);
  const q = url.searchParams.get('q');

  let where = '';
  const params: unknown[] = [];

  if (q) {
    where = 'WHERE w.name LIKE ? OR w.email LIKE ?';
    const like = `%${q}%`;
    params.push(like, like);
  }

  const [rows, countRow] = await Promise.all([
    env.DB.prepare(
      `SELECT w.id, w.name,
              (SELECT COUNT(*) FROM users u WHERE u.workspace_id = w.id) AS user_count,
              (SELECT COUNT(*) FROM leads l WHERE l.workspace_id = w.id) AS lead_count,
              (SELECT COUNT(*) FROM jobs j WHERE j.workspace_id = w.id) AS job_count
       FROM workspaces w
       ${where}
       ORDER BY w.created_at DESC
       LIMIT ? OFFSET ?`,
    )
      .bind(...params, limit, offset)
      .all(),
    env.DB.prepare(`SELECT COUNT(*) AS total FROM workspaces w ${where}`)
      .bind(...params)
      .first<{ total: number }>(),
  ]);

  return privateRecords({
    data: rows.results,
    meta: { total: countRow?.total ?? 0, page, perPage: limit },
  });
});

adminRouter.get('/workspaces/:id', async (req: IRequest, env: Env) => {
  const workspace = await env.DB.prepare(
    'SELECT id, name, billing_status, created_at FROM workspaces WHERE id = ?',
  )
    .bind(req.params!['id'])
    .first();

  if (!workspace) return notFound('Workspace');

  const users = await env.DB.prepare(
    `SELECT id, first_name, last_name, email, role, last_seen_at, created_at
     FROM users WHERE workspace_id = ?`,
  )
    .bind(req.params!['id'])
    .all();

  return privateRecords({ data: { ...workspace, users: users.results } });
});

adminRouter.delete('/workspaces/:id', async (req: IRequest, env: Env) => {
  const id = req.params!['id'];
  const existing = await env.DB.prepare(
    'SELECT id FROM workspaces WHERE id = ?',
  )
    .bind(id)
    .first();

  if (!existing) return notFound('Workspace');

  await env.DB.prepare('DELETE FROM workspaces WHERE id = ?').bind(id).run();

  return json({ data: { deleted: true } });
});

// ── Users ─────────────────────────────────────────────────────

adminRouter.get('/users', async (req: IRequest, env: Env) => {
  const url = new URL(req.url);
  const { limit, offset, page } = paginate(url);
  const q = url.searchParams.get('q');

  let where = '';
  const params: unknown[] = [];

  if (q) {
    where = 'WHERE u.first_name LIKE ? OR u.last_name LIKE ? OR u.email LIKE ?';
    const like = `%${q}%`;
    params.push(like, like, like);
  }

  const [rows, countRow] = await Promise.all([
    env.DB.prepare(
      `SELECT u.id, u.first_name, u.last_name, u.email, u.role,
              u.last_seen_at, u.created_at,
              w.name AS workspace_name
       FROM users u
       LEFT JOIN workspaces w ON w.id = u.workspace_id
       ${where}
       ORDER BY u.created_at DESC
       LIMIT ? OFFSET ?`,
    )
      .bind(...params, limit, offset)
      .all(),
    env.DB.prepare(`SELECT COUNT(*) AS total FROM users u ${where}`)
      .bind(...params)
      .first<{ total: number }>(),
  ]);

  return privateRecords({
    data: rows.results,
    meta: { total: countRow?.total ?? 0, page, perPage: limit },
  });
});

// ── Activity ──────────────────────────────────────────────────

adminRouter.get('/activity', async (req: IRequest, env: Env) => {
  const url = new URL(req.url);
  const { limit, offset, page } = paginate(url);

  const [rows, countRow] = await Promise.all([
    env.DB.prepare(
      `SELECT a.action, a.created_at, a.entity_type,
        CASE WHEN a.entity_type IN ('job','estimate','opportunity','campaign')
          AND length(a.entity_id)=36 AND a.entity_id NOT GLOB '*[^0-9A-Fa-f-]*'
          THEN a.entity_id END AS entity_id, w.name AS workspace_name
       FROM activity_log a
       LEFT JOIN workspaces w ON w.id = a.workspace_id
       ORDER BY a.created_at DESC
       LIMIT ? OFFSET ?`,
    )
      .bind(limit, offset)
      .all(),
    env.DB.prepare('SELECT COUNT(*) AS total FROM activity_log').first<{
      total: number;
    }>(),
  ]);

  return privateRecords({
    data: rows.results,
    meta: { total: countRow?.total ?? 0, page, perPage: limit },
  });
});
