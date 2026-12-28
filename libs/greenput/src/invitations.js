// GreenPut membership is separate from account creation, CRM relationships,
// workspace invitations and mail consent. This module never sends messages.
import { allowedOwners, requireOwner } from '@duganlabs/basenative/auth/access';
import { randomChallenge } from '@duganlabs/basenative/auth/webauthn';
import { json } from '@duganlabs/basenative/headers';
import { canAccessExperience, tenantExperience, TENANT_EXPERIENCES } from './experiences.js';
import { readTenantJson, TenantRequestError } from './tenant-request.js';
import { resolveTenantSession } from './handoff.js';
import { currentAssignment } from './delegation.js';
import { address, opaqueId, PORTAL_ORIGINS, resolvePortalIdentity, UUID } from './portal-session.js';

export { resolvePortalIdentity };

const TTL = 7 * 24 * 60 * 60 * 1000; // Same maximum as GreenPut teammate invitations.
const REVIEW_MS = 5 * 60_000;
const encoder = new TextEncoder();
const hex = (bytes) => Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, '0')).join('');
const digest = async (token) => hex(await crypto.subtle.digest('SHA-256', encoder.encode(token)));
const verified = (identity) => identity?.verified === true && opaqueId(identity.subject);

// Use the existing primary-owner rule from the private-host session probe.
// The primary owner is distinct from a reader, development identity or secondary owner.
// ownerSubject must be supplied by a trusted identity mapping.
export async function resolveExperiencePrincipal(request, tenant, {
  ownerEnv, ownerSubject, portal, store, sessionKey, adminEnabled,
} = {}) {
  const url = new URL(request.url);
  const route = tenant?.routes.find((entry) => entry.hostname === url.hostname);
  if (url.protocol !== 'https:' || url.port || !route) return null;
  if (ownerEnv && opaqueId(ownerSubject)) {
    const who = await requireOwner(request, ownerEnv);
    if (who.role === 'owner' && !who.dev && address(who.email)
      && address(who.email) === allowedOwners(ownerEnv)[0]) {
      return {
        subject: ownerSubject, verified: true, owner: true,
        memberships: [{ siteId: tenant.siteId, role: 'owner', active: true }],
      };
    }
  }
  if (!portal || !store) return null;
  // An ordinary portal session never authenticates an administrator host.
  if (route.surface === 'admin') return resolveTenantSession(request, tenant,
    { portal, store, sessionKey, adminEnabled });
  const identity = await resolvePortalIdentity(request, portal);
  return identity ? store.principal(tenant, identity)
    : resolveTenantSession(request, tenant, { portal, store, sessionKey });
}

function check(condition, status = 403, code = 'forbidden') {
  if (!condition) throw new TenantRequestError(status, code);
}

const invalid = (ok) => check(ok, 400, 'invalid-request');
const unavailable = (ok) => check(ok, 503, 'unavailable');
const refused = (ok) => check(ok, 409, 'invitation-unavailable');

// Only a service binding may read lead eligibility. No network fallback or
// user-supplied URL, and no raw addresses in query strings.
export function invitationLeadSource(leads) {
  async function lookup(operation, body) {
    unavailable(typeof leads?.fetch === 'function');
    const response = await leads.fetch('https://leads.internal/invitations/' + operation, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      redirect: 'error', body: JSON.stringify(body),
    });
    if (response.status === 404) return null;
    unavailable(response.ok);
    return response.json();
  }
  return {
    resolveLead: (source, leadId, chooser = false) => lookup('lead', { source, leadId, ...(chooser ? { chooser } : {}) }),
    readWaitlist: before => lookup('waitlist', { source: 't4bs', before }),
    canInvite: async (source, email) => (await lookup('eligible', { source, email }))?.eligible === true,
  };
}

/**
 * D1 adapter for the GreenPut API database (migration 050).
 * recipientKey is a non-extractable HMAC-SHA-256 CryptoKey from the server.
 * resolveLead(siteId, id) and canInvite(siteId, email) are trusted service
 * adapters. Missing eligibility data never permits approval.
 */
export function createRegistrationStore(db, {
  registry = TENANT_EXPERIENCES, recipientKey, resolveLead, canInvite, clock = Date.now, waitlistOwner, readWaitlist,
} = {}) {
  const query = (sql, ...args) => db.prepare(sql).bind(...args);
  const known = (tenant) => check(tenant && tenantExperience(tenant.siteId, registry) === tenant);

  async function principal(tenant, identity) {
    known(tenant);
    check(verified(identity));
    const { results } = await query(
      `SELECT m.role FROM tenant_memberships m JOIN consumer_accounts a ON a.id=m.consumer_id
        WHERE m.site_id=? AND m.consumer_id=? AND m.revoked_at IS NULL AND m.granted_at<=?
          AND lower(a.email)=? AND a.email_verified_at IS NOT NULL
          AND (m.source IN ('invitation','assignment') OR ?='open')
          AND (m.role NOT IN ('admin','owner','employee','contributor') OR m.source='assignment')
        ORDER BY m.role`,
      tenant.siteId, identity.subject, Date.now(), address(identity.email), tenant.registration,
    ).all();
    const memberships = results.map(({ role }) => ({ siteId: tenant.siteId, role, active: true }));
    return { subject: identity.subject, verified: true, memberships };
  }

  async function register(tenant, identity) {
    known(tenant);
    check(tenant.registration === 'open' && verified(identity) && address(identity.email));
    await query(
      `INSERT INTO tenant_memberships (site_id, consumer_id, role, source, granted_at, granted_by)
       SELECT ?, id, ?, 'open', ?, id FROM consumer_accounts
       WHERE id = ? AND lower(email) = ? AND email_verified_at IS NOT NULL
       ON CONFLICT(site_id, consumer_id, role) DO NOTHING`,
      tenant.siteId, tenant.registrationRole, clock(), identity.subject, address(identity.email),
    ).run();
    const current = await principal(tenant, identity);
    check(current.memberships.some((m) => m.role === tenant.registrationRole));
    return current;
  }

  async function authorize(tenant, actor, { playerReview = false } = {}) {
    known(tenant);
    check(tenant.registration === 'invite-only' && verified(actor)
      && canAccessExperience(tenant, 'admin.' + tenant.domain, actor));
    const primaryOwner = actor.owner === true && actor.memberships.some((m) =>
      m.active === true && m.siteId === tenant.siteId && m.role === 'owner');
    if (playerReview) check(tenant === TENANT_EXPERIENCES.t4bs && tenant.registrationRole === 'player');
    if (primaryOwner) return null;
    // A BaseNative draft editor has never had invitation management rights.
    check(tenant !== TENANT_EXPERIENCES.basenative);
    const admin = await currentAssignment(db, tenant, actor, 'admin');
    check(admin || (!playerReview && await currentAssignment(db, tenant, actor, 'owner')));
    return admin;
  }

  async function proof(tenant, value) {
    unavailable(recipientKey?.algorithm?.name === 'HMAC' && recipientKey.algorithm.hash?.name === 'SHA-256'
      && recipientKey.algorithm.length >= 256 && recipientKey.extractable === false);
    return hex(await crypto.subtle.sign('HMAC', recipientKey, encoder.encode(tenant.siteId + ':' + value)));
  }

  // Only a verified primary owner on the fixed product can browse. Assigned
  // managers retain their existing manual review, never a directory.
  function canChooseWaitlist(tenant, actor) {
    return registry === TENANT_EXPERIENCES && tenant === TENANT_EXPERIENCES.t4bs
      && typeof readWaitlist === 'function' && recipientKey?.extractable === false
      && verified(actor) && actor.owner === true && actor.subject === waitlistOwner
      && actor.memberships?.some(m => m.siteId === 't4bs' && m.role === 'owner' && m.active === true);
  }

  function choiceProof(tenant, actor, id, confirmation, expiresAt) {
    return proof(tenant, 'select-waitlist\0' + JSON.stringify([actor.subject, id, confirmation, expiresAt]));
  }

  async function waitlist(tenant, actor, before) {
    check(canChooseWaitlist(tenant, actor));
    await authorize(tenant, actor);
    invalid(before === undefined || (Number.isSafeInteger(before) && before > 0));
    const page = await readWaitlist(before);
    const limit = before ?? Number.MAX_SAFE_INTEGER;
    unavailable(Array.isArray(page?.entries) && page.entries.length <= 6 && (page.before === null
      || (Number.isSafeInteger(page.before) && page.before > 0 && page.before < limit)));
    const { results } = await query(
      `SELECT lead_id FROM tenant_invitations WHERE site_id=? AND role='player' AND source='waitlist'
       AND lead_id IN (SELECT value FROM json_each(?))
       AND (status='accepted' OR (status='approved' AND expires_at>?))`,
      tenant.siteId, JSON.stringify(page.entries.map(row => row.id)), clock(),
    ).all();
    const issued = new Set(results.map(row => row.lead_id));
    const entries = [];
    const expiresAt = clock() + REVIEW_MS;
    for (const { id, confirmation, masked, confirmedAt } of page.entries) {
      unavailable(Number.isSafeInteger(id) && id > 0 && id < limit
        && Number.isSafeInteger(confirmation) && confirmation > 0
        && typeof masked === 'string' && /^[a-z0-9•]•••@[a-z0-9•]•••$/.test(masked)
        && typeof confirmedAt === 'string' && Number.isFinite(Date.parse(confirmedAt)));
      if (issued.has(id)) continue;
      const signature = await choiceProof(tenant, actor, id, confirmation, expiresAt);
      entries.push({ masked, confirmedAt, value: id + '.' + expiresAt + '.' + signature });
    }
    return { entries, before: page.before };
  }

  async function reviewWaitlist(tenant, actor, choice) {
    check(canChooseWaitlist(tenant, actor));
    invalid(typeof choice === 'string' && /^[1-9]\d{0,15}\.\d{1,15}\.[a-f0-9]{64}$/.test(choice));
    const [id, expiry, signature] = choice.split('.');
    const expiresAt = Number(expiry);
    refused(expiresAt > clock());
    return review(tenant, actor, { leadIds: [Number(id)] }, {
      selection: { actor, expiresAt, signature },
    });
  }

  async function eligible(tenant, leadId, rawEmail, selection) {
    let email;
    if (leadId != null) {
      invalid(Number.isSafeInteger(leadId) && leadId > 0);
      unavailable(typeof resolveLead === 'function');
      const lead = await resolveLead(tenant.siteId, leadId, !!selection);
      refused(lead?.id === leadId && lead.source === tenant.siteId && lead.status === 'confirmed'
        && Number.isFinite(Date.parse(lead.confirmed_at)));
      if (selection) {
        refused(Number.isSafeInteger(lead.confirmation) && lead.confirmation > 0);
        const expected = await choiceProof(tenant, selection.actor, leadId, lead.confirmation, selection.expiresAt);
        refused(await digest(expected) === await digest(selection.signature));
      }
      email = address(lead.email);
    } else {
      email = address(rawEmail);
    }
    invalid(email);
    unavailable(typeof canInvite === 'function');
    refused(await canInvite(tenant.siteId, email) === true);
    return email;
  }

  async function review(tenant, actor, { emails, leadIds } = {}, { includePending = false, selection } = {}) {
    await authorize(tenant, actor);
    invalid((emails === undefined) !== (leadIds === undefined));
    const input = emails === undefined ? leadIds : emails;
    invalid(Array.isArray(input) && input.length > 0 && input.length <= 50);
    const rows = new Map();
    const candidates = new Map();
    for (const value of input) {
      const leadId = leadIds === undefined ? null : value;
      if (leadIds !== undefined) invalid(Number.isSafeInteger(leadId) && leadId > 0);
      const email = await eligible(tenant, leadId, value, selection);
      if (rows.has(email)) continue;
      const id = crypto.randomUUID();
      rows.set(email, { id, hash: await proof(tenant, email), leadId });
      candidates.set(id, { id, email, leadId });
    }
    const now = clock();
    await authorize(tenant, actor);
    if (selection) refused(now < selection.expiresAt);
    await query(
      `UPDATE tenant_invitations SET status = 'expired', token_hash = NULL
       WHERE site_id = ? AND status = 'approved' AND expires_at <= ?`,
      tenant.siteId, now,
    ).run();
    // Check acceptance in the insert itself. A competing acceptance releases
    // the outstanding-recipient constraint and must not create a second review.
    const available = selection ? `NOT EXISTS (SELECT 1 FROM tenant_invitations i
      WHERE i.site_id=? AND i.role=? AND i.status='accepted' AND i.recipient_hash=json_extract(value,'$.hash'))` : 'true';
    const { results } = await query(
      `INSERT INTO tenant_invitations
         (id, site_id, role, recipient_hash, source, lead_id, status, created_at, created_by)
       SELECT json_extract(value, '$.id'), ?, ?, json_extract(value, '$.hash'), ?,
              json_extract(value, '$.leadId'), 'review', ?, ?
       FROM json_each(?) WHERE ${available}
       ON CONFLICT DO NOTHING RETURNING id`,
      tenant.siteId, tenant.registrationRole, leadIds ? 'waitlist' : 'import', now,
      actor.subject, JSON.stringify([...rows.values()]),
      ...(selection ? [tenant.siteId, tenant.registrationRole] : []),
    ).all();
    if (selection) {
      // Resolve a single signed selection by the original recipient proof.
      // Imported addresses have no lead ID. Keep those decisions in their
      // original workflow and disclose only a recovery instruction.
      const [[email, item]] = rows;
      const match = await query(
        `SELECT id, status, source, lead_id FROM tenant_invitations
         WHERE site_id=? AND role=? AND recipient_hash=? AND status IN ('review','approved','accepted')
         ORDER BY CASE status WHEN 'accepted' THEN 0 WHEN 'approved' THEN 1 ELSE 2 END LIMIT 1`,
        tenant.siteId, tenant.registrationRole, item.hash,
      ).first();
      refused(match);
      check(match.status !== 'accepted', 409, 'existing-acceptance');
      check(match.status !== 'approved', 409, 'existing-code');
      check(match.source !== 'import', 409, 'existing-import');
      check(match.lead_id === item.leadId, 409, 'other-signup');
      return [{ id: match.id, email, leadId: item.leadId }];
    }
    // The operator can resubmit a source list after issuing one code to
    // recover the remaining references. No plaintext recipient list is saved.
    if (includePending) {
      const { results: pending } = await query(
        `SELECT id, recipient_hash FROM tenant_invitations
         WHERE site_id = ? AND role = ? AND status = 'review' AND source = ?
           AND recipient_hash IN (SELECT value FROM json_each(?))`,
        tenant.siteId, tenant.registrationRole, leadIds ? 'waitlist' : 'import',
        JSON.stringify([...rows.values()].map(item => item.hash)),
      ).all();
      const ids = new Map(pending.map(item => [item.recipient_hash, item.id]));
      return [...rows].filter(([, item]) => ids.has(item.hash)).map(([email, item]) =>
        ({ id: ids.get(item.hash), email, leadId: item.leadId }));
    }
    return results.map(({ id }) => candidates.get(id));
  }

  // Re-present an imported address at approval so no raw list has to be
  // stored. A waitlist lead is resolved afresh, including subscription state.
  async function approve(tenant, actor, id, email) {
    await authorize(tenant, actor);
    invalid(typeof id === 'string' && UUID.test(id));
    const pending = await query(
      `SELECT lead_id FROM tenant_invitations WHERE id = ? AND site_id = ? AND status = 'review'`,
      id, tenant.siteId,
    ).first();
    refused(pending);
    const recipient = await eligible(tenant, pending.lead_id, email);
    // The interactive review requires an operator to confirm the intended
    // address even when the server can resolve a verified waitlist record.
    if (email !== undefined) refused(address(email) === recipient);
    const hash = await proof(tenant, recipient);
    const token = randomChallenge(32);
    const tokenHash = await digest(token);
    const now = clock();
    await authorize(tenant, actor);
    const result = await query(
      `UPDATE tenant_invitations
       SET status = 'approved', approved_by = ?, approved_at = ?, expires_at = ?, token_hash = ?
       WHERE id = ? AND site_id = ? AND role = ? AND recipient_hash = ? AND status = 'review'`,
      actor.subject, now, now + TTL, tokenHash, id, tenant.siteId, tenant.registrationRole, hash,
    ).run();
    refused(result.meta.changes === 1);
    return { id, token, expiresAt: now + TTL };
  }

  async function accept(tenant, identity, token) {
    known(tenant);
    check(tenant.registration === 'invite-only' && verified(identity) && address(identity.email));
    invalid(typeof token === 'string' && /^[a-zA-Z0-9_-]{43}$/.test(token));
    const hash = await proof(tenant, address(identity.email));
    const tokenHash = await digest(token);
    const claim = crypto.randomUUID();
    const now = clock();
    // The claim is unique to this attempt. Both statements commit together.
    // A replay cannot match the winning claim or reactivate a revoked member.
    const [result] = await db.batch([
      query(
        `UPDATE tenant_invitations
         SET status = 'accepted', accepted_by = ?, accepted_at = ?, token_hash = NULL, claim_id = ?
         WHERE site_id = ? AND role = ? AND status = 'approved' AND expires_at > ?
           AND token_hash = ? AND recipient_hash = ?
           AND EXISTS (SELECT 1 FROM consumer_accounts
                       WHERE id = ? AND lower(email) = ? AND email_verified_at IS NOT NULL)
           AND NOT EXISTS (SELECT 1 FROM tenant_memberships
                           WHERE site_id = ? AND consumer_id = ? AND role = ?)`,
        identity.subject, now, claim, tenant.siteId, tenant.registrationRole, now, tokenHash, hash,
        identity.subject, address(identity.email), tenant.siteId, identity.subject, tenant.registrationRole,
      ),
      query(
        `INSERT INTO tenant_memberships (site_id, consumer_id, role, source, granted_at, granted_by)
         SELECT site_id, accepted_by, role, 'invitation', accepted_at, approved_by
         FROM tenant_invitations WHERE site_id = ? AND claim_id = ? AND status = 'accepted'`,
        tenant.siteId, claim,
      ),
    ]);
    refused(result.meta.changes === 1);
    return principal(tenant, identity);
  }

  async function revoke(tenant, actor, id) {
    await authorize(tenant, actor);
    invalid(typeof id === 'string' && UUID.test(id));
    const now = clock();
    const result = await query(
      `UPDATE tenant_invitations
       SET status = 'revoked', revoked_at = ?, revoked_by = ?, token_hash = NULL
       WHERE id = ? AND site_id = ?
         AND (status = 'review' OR (status = 'approved' AND expires_at > ?))`,
      now, actor.subject, id, tenant.siteId, now,
    ).run();
    refused(result.meta.changes === 1);
    return { id, status: 'revoked' };
  }

  // An accepted invitation is historical evidence. End only the original
  // player grant, never another role or a replacement assignment. Matching
  // the original verified address avoids exposing a directory of players.
  async function invitedPlayer(tenant, { id, email }) {
    const filter = id ? 'i.id=?' : 'i.recipient_hash=? AND lower(a.email)=?';
    const params = id ? [id] : [await proof(tenant, email), email];
    const { results } = await query(
      `SELECT i.id, i.accepted_by AS subject, i.accepted_at AS acceptedAt, i.approved_by AS grantedBy,
          i.claim_id AS claimId, a.email_verified_at AS verifiedAt, lower(a.email) AS verifiedAddress
       FROM tenant_invitations i JOIN tenant_memberships m
         ON m.site_id=i.site_id AND m.consumer_id=i.accepted_by AND m.role=i.role
         AND m.granted_at=i.accepted_at AND m.granted_by=i.approved_by
       JOIN consumer_accounts a ON a.id=m.consumer_id
       WHERE i.site_id=? AND i.role='player' AND i.status='accepted' AND i.claim_id IS NOT NULL
         AND m.source='invitation' AND m.revoked_at IS NULL AND m.granted_at<=?
         AND a.email_verified_at IS NOT NULL AND ${filter} LIMIT 2`,
      tenant.siteId, clock(), ...params,
    ).all();
    refused(results.length === 1 && opaqueId(results[0].subject) && Number.isFinite(Date.parse(results[0].verifiedAt)));
    return results[0];
  }

  // The signature stays in the confirmation form body. Only a verified
  // reviewer with the same authority can submit it. No email or consumer
  // identifier needs to make the round trip through the browser.
  async function playerConfirmation(tenant, actor, grant, player, expiresAt) {
    return proof(tenant, 'end-player\0' + JSON.stringify([
      actor.subject, grant?.grantedAt, grant?.verifiedAt, player.id, player.claimId,
      player.subject, player.acceptedAt, player.grantedBy, player.verifiedAt, player.verifiedAddress, expiresAt,
    ]));
  }

  async function reviewPlayer(tenant, actor, rawEmail) {
    const grant = await authorize(tenant, actor, { playerReview: true });
    const email = address(rawEmail);
    invalid(email);
    const player = await invitedPlayer(tenant, { email });
    const expiresAt = clock() + REVIEW_MS;
    const signature = await playerConfirmation(tenant, actor, grant, player, expiresAt);
    return { id: player.id, acceptedAt: player.acceptedAt, expiresAt, confirmation: expiresAt + '.' + signature };
  }

  async function endPlayer(tenant, actor, id, confirmation) {
    const grant = await authorize(tenant, actor, { playerReview: true });
    invalid(typeof id === 'string' && UUID.test(id) && typeof confirmation === 'string'
      && /^\d{1,15}\.[a-f0-9]{64}$/.test(confirmation));
    const [expiry, supplied] = confirmation.split('.');
    const expiresAt = Number(expiry);
    refused(expiresAt > clock());
    const player = await invitedPlayer(tenant, { id });
    const expected = await playerConfirmation(tenant, actor, grant, player, expiresAt);
    refused(await digest(supplied) === await digest(expected));
    const now = clock();
    refused(now < expiresAt);
    // Audit and revocation are one conditional change. Recheck both parties
    // in the statement so concurrent revocation or a stale review cannot win.
    const reviewer = grant ? `EXISTS (
       SELECT 1 FROM tenant_memberships r JOIN consumer_accounts a ON a.id=r.consumer_id
       WHERE r.site_id='t4bs' AND r.consumer_id=? AND r.role='admin' AND r.source='assignment'
         AND r.revoked_at IS NULL AND r.granted_at=? AND a.email_verified_at=?)` : '1';
    const result = await query(
      `UPDATE tenant_memberships SET revoked_at=?, revoked_by=?
       WHERE site_id='t4bs' AND role='player' AND source='invitation' AND revoked_at IS NULL
         AND consumer_id=? AND granted_at=? AND granted_by=? AND EXISTS (
           SELECT 1 FROM tenant_invitations i JOIN consumer_accounts a ON a.id=i.accepted_by
           WHERE i.id=? AND i.site_id='t4bs' AND i.role='player' AND i.status='accepted'
             AND i.accepted_by=tenant_memberships.consumer_id AND i.claim_id=?
             AND i.accepted_at=tenant_memberships.granted_at AND i.approved_by=tenant_memberships.granted_by
             AND a.email_verified_at=? AND lower(a.email)=?)
         AND ${reviewer}`,
      now, actor.subject, player.subject, player.acceptedAt, player.grantedBy,
      id, player.claimId, player.verifiedAt, player.verifiedAddress,
      ...(grant ? [actor.subject, grant.grantedAt, grant.verifiedAt] : []),
    ).run();
    refused(result.meta.changes === 1);
    return { id, endedAt: now };
  }

  async function list(tenant, actor) {
    await authorize(tenant, actor);
    const { results } = await query(
      `SELECT id, source, role, created_at, created_by, approved_at, approved_by,
              expires_at, accepted_at, accepted_by, revoked_at, revoked_by,
              CASE WHEN status = 'approved' AND expires_at <= ? THEN 'expired' ELSE status END AS status,
              (SELECT m.revoked_at FROM tenant_memberships m WHERE m.site_id=i.site_id
                 AND m.role='player' AND m.role=i.role AND m.source='invitation'
                 AND m.consumer_id=i.accepted_by AND m.granted_at=i.accepted_at
                 AND m.granted_by=i.approved_by) AS player_ended_at
       FROM tenant_invitations i WHERE site_id = ? ORDER BY created_at DESC, id LIMIT 100`,
      clock(), tenant.siteId,
    ).all();
    return results;
  }

  return { principal, register, review, approve, accept, revoke, list, reviewPlayer, endPlayer,
    canChooseWaitlist, waitlist, reviewWaitlist };
}

// Same-origin JSON only. Never receive identities, role grants, retention
// policy or invite tokens via URLs. The caller supplies trusted API bindings.
export async function registrationRoutes(request, { portal, store, registry = TENANT_EXPERIENCES } = {}) {
  const url = new URL(request.url);
  const route = /^\/api\/registration\/([a-z0-9-]+)\/(register|review|approve|accept|revoke|list|review-player|end-player)$/.exec(url.pathname);
  if (!route) return null;
  const [, siteId, action] = route;
  const tenant = tenantExperience(siteId, registry);
  try {
    check(tenant && PORTAL_ORIGINS.has(url.origin) && !url.search, 404, 'not-found');
    check(request.method === 'POST', 405, 'method-not-allowed');
    unavailable(portal && store);
    const identity = await resolvePortalIdentity(request, portal);
    check(identity, 401, 'verified-identity-required');
    const fields = {
      register: [], review: ['leadIds', 'emails'], approve: ['id', 'email'],
      accept: ['token'], revoke: ['id'], list: [],
      'review-player': ['email'], 'end-player': ['id', 'confirmation'],
    };
    const data = await readTenantJson(request, fields[action], 16384);
    if (action === 'register' || action === 'accept') {
      const principal = await store[action](tenant, identity, data.token);
      return json({ ok: true, memberships: principal.memberships });
    }
    const actor = await store.principal(tenant, identity);
    if (action === 'review-player') return json({ ok: true, result: await store.reviewPlayer(tenant, actor, data.email) });
    if (action === 'end-player') return json({ ok: true, result: await store.endPlayer(tenant, actor, data.id, data.confirmation) });
    const result = action === 'review'
      ? await store.review(tenant, actor, data)
      : await store[action](tenant, actor, data.id, data.email);
    return json({ ok: true, result });
  } catch (error) {
    if (error instanceof TenantRequestError) return json({ ok: false, error: error.message }, error.status);
    return json({ ok: false, error: 'unavailable' }, 503);
  }
}
