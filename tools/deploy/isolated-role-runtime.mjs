import { WorkerEntrypoint, WorkflowEntrypoint } from 'cloudflare:workers';
import { signOwnerSession } from './isolated-role-owner.mjs';
import { verifyIsolatedRoleJourney } from './isolated-role-journey.mjs';
import tenantProduct from './isolated-role-tenant.bundle.mjs';
import gameProduct from './isolated-role-game.bundle.mjs';
import siteFixtures from './isolated-role-site-fixtures.mjs';

const issuer = 'https://account.greenput.com';
const play = 'https://play.t4bs.com';
const account = 'https://account.t4bs.com';
const pending = 'https://app.pendingbusiness.com';
const notFound = () => new Response(null, { status: 404 });
const ownerEmail = 'role-proof-owner@example.com';
const allowedTenantRequests = new Set([
  'POST ' + issuer + '/api/registration/t4bs/review',
  'POST ' + issuer + '/api/registration/t4bs/approve',
  'POST ' + issuer + '/api/registration/t4bs/accept',
  'POST ' + issuer + '/api/registration/t4bs/review-player',
  'POST ' + issuer + '/api/registration/t4bs/end-player',
  'POST ' + issuer + '/api/session/authorize',
  'POST ' + account + '/api/session/claim',
  'POST ' + play + '/api/session/claim',
  'GET ' + account + '/membership',
  'GET ' + play + '/api/play/access',
  'GET https://app.theduganhouse.com/projects',
  'GET https://app.theduganhouse.com/api/projects',
  'GET ' + pending + '/api/health',
  'GET ' + pending + '/api/plaid/status',
]);
const allowedGameRequests = new Set([
  'POST ' + play + '/api/session/claim',
  'GET ' + play + '/api/auth/me',
  'GET ' + play + '/api/moderate/pending',
  'GET ' + play + '/api/admin/catalogue',
]);

export default { fetch: notFound };

export class IsolatedTenant extends WorkerEntrypoint {
  run(request, keys) {
    if (!allowedTenantRequests.has(request.method + ' ' + request.url)) return notFound();
    const { SITE_DB, ACCOUNT_DB, GAME_DB, HOUSEHOLD_DB, SESSIONS, TREASURY } = this.env;
    return tenantProduct.fetch(request, {
      DB: SITE_DB, GREENPUT_DB: ACCOUNT_DB, GAME_DB, HOUSEHOLD_DB, GREENPUT_SESSIONS: SESSIONS,
      T4BS_PLAY_ENABLED: 'true', HOUSEHOLD_APP_ENABLED: 'true', PENDINGBUSINESS_APP_ENABLED: 'true',
      GREENPUT_OWNER_ID: 'role-proof-owner', OWNER_EMAILS: ownerEmail, OWNER_AUTH_SECRET: keys.owner,
      GREENPUT_HANDOFF_KEY: keys.handoff, INVITATION_KEY: keys.invitation,
      APP_PENDINGBUSINESS: { fetch: request => TREASURY.run(request) },
      LEADS: { async fetch(url, options) {
        if (url !== 'https://leads.internal/invitations/eligible' || options?.method !== 'POST') return notFound();
        const { email, source } = JSON.parse(options.body);
        return Response.json({ eligible: source === 't4bs' && /^role-proof-(first|peer)@example\.com$/.test(email) });
      } },
    }, this.ctx);
  }
}

export class IsolatedTreasury extends WorkerEntrypoint {
  async run(request) {
    if (request.method !== 'GET' || request.url !== pending + '/api/health' ||
        !request.headers.get('cookie')?.startsWith('dl_owner_session=')) return notFound();
    const tables = await this.env.DB.prepare('SELECT EXISTS (SELECT 1 FROM users LIMIT 1) AS populated').first();
    return tables?.populated === 0 ? Response.json({ isolatedTreasuryBinding: true }) : notFound();
  }
}

export class IsolatedGame extends WorkerEntrypoint {
  run(request, keys) {
    if (!allowedGameRequests.has(request.method + ' ' + request.url)) return notFound();
    const { DB, TENANT } = this.env;
    return gameProduct.fetch(request, {
      DB, ADMIN_HANDLES: 'role-proof-owner',
      OWNER: { fetch: (url, options) => TENANT.run(new Request(url, options), keys) },
      ASSETS: { fetch: notFound },
    }, this.ctx);
  }
}

async function fixtureAccount(store, sessions, suffix, now) {
  const subject = 'role-proof-' + suffix;
  const email = subject + '@example.com';
  const token = crypto.randomUUID();
  await store.prepare(
    "INSERT INTO consumer_accounts (id,email,email_verified_at,first_name,last_name) VALUES (?,?,?,'','')",
  ).bind(subject, email, new Date(now).toISOString()).run();
  await sessions.put('portal:' + token, JSON.stringify({ consumerId: subject, email }), { expirationTtl: 3_600 });
  return { subject, email, cookie: 'gp_portal=' + token };
}

function ephemeralKey() {
  return btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))));
}

export class IsolatedRoleProof extends WorkflowEntrypoint {
  async run(event, step) {
    const { EXPECTED_RUN } = this.env;
    if (event.instanceId !== EXPECTED_RUN) throw new Error('Unexpected isolated proof instance');
    return step.do('Synthetic host and role policy', { retries: { limit: 0, delay: '1 second' } }, async () => {
      const { FIXTURE_SITE, FIXTURE_ACCOUNT, FIXTURE_SESSIONS, TENANT, GAME } = this.env;
      const now = Date.now();
      await FIXTURE_SITE.batch(siteFixtures.map(sql => FIXTURE_SITE.prepare(sql)));
      const manager = await fixtureAccount(FIXTURE_ACCOUNT, FIXTURE_SESSIONS, 'manager', now);
      const first = await fixtureAccount(FIXTURE_ACCOUNT, FIXTURE_SESSIONS, 'first', now);
      const peer = await fixtureAccount(FIXTURE_ACCOUNT, FIXTURE_SESSIONS, 'peer', now);
      await FIXTURE_ACCOUNT.prepare(`INSERT INTO tenant_memberships
        (site_id,consumer_id,role,source,granted_at,granted_by) VALUES ('t4bs',?,'admin','assignment',?,'role-proof-owner')`)
        .bind(manager.subject, now).run();
      const keys = { owner: ephemeralKey(), handoff: ephemeralKey(), invitation: ephemeralKey() };
      const ownerCookie = 'dl_owner_session=' + await signOwnerSession(ownerEmail, keys.owner, now);
      return verifyIsolatedRoleJourney({
        tenant: { fetch: request => TENANT.run(request, keys) },
        game: { fetch: request => GAME.run(request, keys) },
        fixture: { manager, first, peer, ownerCookie },
      });
    });
  }
}
