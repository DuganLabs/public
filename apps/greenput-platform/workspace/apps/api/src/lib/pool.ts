import type { Env } from '../env';
import { newId } from './response';
import { quoteLeadFee } from './lead-meter';
import { assertCanReceiveLeads } from './lead-billing-gate';
import { resolveLeadRate } from './lead-rate-card';
import {
  findActiveConsent,
  CONSENT_PURPOSE,
  type D1Like,
} from '@greenput/shared/consent';

/**
 * The network pool mechanism (gap analysis C1: "the data model cannot
 * move a lead between workspaces"). Three pieces:
 *
 * 1. CROSS-WORKSPACE IDENTITY — `consumers`: one row per person, matched
 *    by phone, then email. Resolved lazily from a lead the first time it
 *    is offered. Only the exact grant used for this offer is linked.
 * 2. THE GRANT — a lead may be offered ONLY under the consumer's
 *    reroute consent: an active consent record for the offering
 *    workspace with a verified, unexpired decision for this exact
 *    recipient, lead revision and wording. A network opt-in alone
 *    never authorizes a move.
 *    On acceptance a NEW consent record grants the receiving workspace
 *    the same fields, sourced 'pool_offer', so the receiver's right to
 *    use the fields for the specified purpose is itself on record.
 * 3. THE REASSIGNMENT PATH — acceptance re-points leads.workspace_id to
 *    the receiver, writes lead_transfers, and stamps accepted_at. It
 *    does NOT bill (WS-1, canonical model v14): a pool accept is a lead
 *    transfer, not a booking — no job, no slot, no booking exists here.
 *    The receiver bills when the lead books into their schedule via
 *    schedule-aware delivery, at the rate-card rate for the lead's
 *    service, under the meter's UNIQUE(lead_id, workspace_id). The
 *    priceUsd/vertical on the result are that future booking's quoted
 *    rate (quoteLeadFee), kept on the response shape for existing
 *    consumers. An already-accepted lead can never be offered, so a
 *    transfer can never carry a second shop's claim on the same lead.
 */

export interface Consumer {
  readonly id: string;
  readonly phone: string;
  readonly email: string;
  readonly firstName: string;
  readonly lastName: string;
}

/** Resolve an existing identity or reserve an ID without copying any fields. */
async function resolveConsumer(
  env: Env,
  person: {
    phone: string;
    email: string;
    firstName: string;
    lastName: string;
  },
): Promise<Consumer & { existing: boolean }> {
  const db = env.DB;
  const phone = person.phone.trim();
  const email = person.email.trim().toLowerCase();

  let row = phone
    ? await db
        .prepare('SELECT * FROM consumers WHERE phone = ?')
        .bind(phone)
        .first<Record<string, unknown>>()
    : null;
  if (!row && email) {
    row = await db
      .prepare('SELECT * FROM consumers WHERE email = ?')
      .bind(email)
      .first<Record<string, unknown>>();
  }

  if (row) {
    return {
      existing: true,
      id: String(row['id']),
      phone: String(row['phone'] ?? ''),
      email: String(row['email'] ?? ''),
      firstName: String(row['first_name'] ?? ''),
      lastName: String(row['last_name'] ?? ''),
    };
  }
  return { ...person, id: newId(), existing: false };
}

// Only the digest is retained with an offer. The exact same expression is
// compared at each write, so edits between validation and commit fail closed.
// The consumer link is checked separately because offering may establish it.
const snapshotSql = (
  version: 'l.updated_at' | 'c.reroute_lead_version',
) => `json_array(
  c.id,c.workspace_id,c.lead_id,c.purpose,c.fields,c.source,c.consent_text,
  c.consumer_phone,c.consumer_email,c.granted_at,c.revoked_at,c.allow_network_reroute,
  c.reroute_to_workspace_id,c.reroute_verified_at,c.reroute_expires_at,
  c.reroute_lead_version,c.reroute_wording_version,
  ${version},l.service_type,l.first_name,l.last_name,l.phone,l.email,
  l.street,l.city,l.state,l.zip)`;
const grantSnapshotSql = snapshotSql('l.updated_at');
export const transferredGrantSql = snapshotSql('c.reroute_lead_version');

const noOtherGrantSql = `NOT EXISTS (SELECT 1 FROM consent_records peer
  WHERE peer.workspace_id = l.workspace_id AND peer.lead_id = l.id
    AND peer.revoked_at IS NULL AND peer.id <> c.id)`;

/** The pool never writes verification evidence or accepts it from the caller. */
async function verifiedGrant(
  db: D1Database,
  lead: Record<string, unknown>,
  recipient: string,
  now: string,
) {
  const grant = await findActiveConsent({
    db: db as unknown as D1Like,
    workspaceId: String(lead['workspace_id']),
    leadId: String(lead['id']),
  });
  const phone = String(lead['phone'] ?? '').trim();
  const email = String(lead['email'] ?? '')
    .trim()
    .toLowerCase();
  if (
    !grant?.allowNetworkReroute ||
    !grant.fields.includes('name') ||
    !grant.fields.includes('job_details') ||
    new Set(grant.fields).size !== grant.fields.length ||
    (!phone && !email) ||
    (phone && !grant.fields.includes('phone')) ||
    (email && !grant.fields.includes('email')) ||
    grant.consumerPhone !== phone ||
    grant.consumerEmail !== email ||
    !grant.consentText.trim()
  )
    return null;
  const evidence = await db
    .prepare(
      `SELECT ${grantSnapshotSql} AS snapshot
       FROM consent_records c JOIN leads l ON l.id=c.lead_id AND l.workspace_id=c.workspace_id
      WHERE c.id=? AND l.id=? AND l.workspace_id=? AND l.updated_at=?
        AND c.purpose=? AND c.fields=? AND c.consent_text=? AND c.granted_at=?
        AND c.allow_network_reroute=1 AND c.revoked_at IS NULL
        AND c.reroute_to_workspace_id=? AND c.reroute_lead_version=l.updated_at
        AND c.reroute_wording_version='pool-reroute-v1'
        AND julianday(c.reroute_verified_at) >= julianday(c.granted_at)
        AND julianday(c.reroute_verified_at) >= julianday(l.updated_at)
        AND julianday(c.reroute_verified_at) <= julianday(?)
        AND julianday(c.reroute_expires_at) > julianday(?)
        AND (?=1 OR coalesce(l.street,'') || coalesce(l.city,'') ||
          coalesce(l.state,'') || coalesce(l.zip,'') = '')
        AND ${noOtherGrantSql}`,
    )
    .bind(
      grant.id,
      lead['id'],
      lead['workspace_id'],
      lead['updated_at'],
      CONSENT_PURPOSE,
      JSON.stringify(grant.fields),
      grant.consentText,
      grant.grantedAt,
      recipient,
      now,
      now,
      Number(grant.fields.includes('service_address')),
    )
    .first<{ snapshot: string }>();
  if (!evidence) return null;
  const digest = await grantDigest(evidence.snapshot);
  return { ...grant, snapshot: evidence.snapshot, digest };
}

export async function grantDigest(snapshot: string): Promise<string> {
  const bytes = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(snapshot),
  );
  return Array.from(new Uint8Array(bytes), (n) =>
    n.toString(16).padStart(2, '0'),
  ).join('');
}

export type OfferFailure =
  | 'LEAD_NOT_FOUND'
  | 'TARGET_NOT_FOUND'
  | 'TARGET_IS_SELF'
  | 'LEAD_ACCEPTED'
  | 'LEAD_WITHDRAWN'
  | 'ALREADY_OFFERED'
  | 'NO_REROUTE_CONSENT';

export type OfferResult =
  | { readonly ok: true; readonly offerId: string; readonly consumerId: string }
  | { readonly ok: false; readonly reason: OfferFailure };

export async function offerLead(
  env: Env,
  params: {
    leadId: string;
    fromWorkspaceId: string;
    toWorkspaceId: string;
    now?: Date;
  },
): Promise<OfferResult> {
  const db = env.DB;
  const now = (params.now ?? new Date()).toISOString();

  const lead = await db
    .prepare('SELECT * FROM leads WHERE id = ? AND workspace_id = ?')
    .bind(params.leadId, params.fromWorkspaceId)
    .first<Record<string, unknown>>();
  if (!lead) return { ok: false, reason: 'LEAD_NOT_FOUND' };
  if (params.toWorkspaceId === params.fromWorkspaceId) {
    return { ok: false, reason: 'TARGET_IS_SELF' };
  }
  const target = await db
    .prepare('SELECT id FROM workspaces WHERE id = ?')
    .bind(params.toWorkspaceId)
    .first<{ id: string }>();
  if (!target) return { ok: false, reason: 'TARGET_NOT_FOUND' };
  if (lead['accepted_at']) return { ok: false, reason: 'LEAD_ACCEPTED' };
  if (lead['withdrawn_at']) return { ok: false, reason: 'LEAD_WITHDRAWN' };

  const open = await db
    .prepare(
      `SELECT id FROM lead_offers WHERE lead_id = ? AND status = 'offered' LIMIT 1`,
    )
    .bind(params.leadId)
    .first<{ id: string }>();
  if (open) return { ok: false, reason: 'ALREADY_OFFERED' };

  // Check the exact lead before creating a cross-workspace identity.
  // Phone or email matches alone must never authorize an offer.
  const grant = await verifiedGrant(db, lead, params.toWorkspaceId, now);
  if (!grant) {
    return { ok: false, reason: 'NO_REROUTE_CONSENT' };
  }
  const { consumerPhone: phone, consumerEmail: email } = grant;
  const consumer = await resolveConsumer(env, {
    phone,
    email,
    firstName: String(lead['first_name'] ?? ''),
    lastName: String(lead['last_name'] ?? ''),
  });
  if (
    (grant.consumerId !== null && grant.consumerId !== consumer.id) ||
    (phone && consumer.phone !== phone) ||
    (email && consumer.email !== email)
  ) {
    return { ok: false, reason: 'NO_REROUTE_CONSENT' };
  }

  const offerId = newId();
  // Serialize competing offers and recheck the grant in the same transaction.
  // A shared phone number is never a reason to link another person's record.
  const authorized = `FROM leads l JOIN consent_records c ON c.workspace_id = l.workspace_id AND c.lead_id = l.id
       WHERE l.id = ? AND l.workspace_id = ? AND l.accepted_at IS NULL
         AND l.withdrawn_at IS NULL AND l.status <> 'withdrawn'
         AND c.id = ? AND (c.consumer_id IS NULL OR c.consumer_id = ?)
         AND c.consumer_phone = ? AND c.consumer_email = ?
         AND trim(l.phone) = c.consumer_phone AND lower(trim(l.email)) = c.consumer_email
         AND c.purpose = ? AND c.allow_network_reroute = 1 AND c.revoked_at IS NULL
         AND julianday(c.reroute_expires_at) > julianday(COALESCE(?, 'now'))
         AND ${grantSnapshotSql} = ? AND ${noOtherGrantSql}
         AND NOT EXISTS (SELECT 1 FROM lead_offers WHERE lead_id = l.id AND status = 'offered')`;
  const bindings = [
    params.leadId,
    params.fromWorkspaceId,
    grant.id,
    consumer.id,
    phone,
    email,
    CONSENT_PURPOSE,
    params.now?.toISOString() ?? null,
    grant.snapshot,
  ];
  const [, offered] = await db.batch([
    // Do not create an orphan identity on withdrawal or change identifiers
    // on another consumer merely because a single contact field matched.
    db
      .prepare(
        `INSERT INTO consumers (id,phone,email,first_name,last_name)
      SELECT ?, c.consumer_phone,c.consumer_email,l.first_name,l.last_name
      ${authorized} AND ?=0 AND c.consumer_id IS NULL ON CONFLICT DO NOTHING`,
      )
      .bind(consumer.id, ...bindings, Number(consumer.existing)),
    db
      .prepare(
        `INSERT INTO lead_offers
         (id, lead_id, consumer_id, from_workspace_id, to_workspace_id, status, offered_at,
          origin_consent_id, origin_consent_digest)
       SELECT ?, l.id, ?, l.workspace_id, ?, 'offered', ?, c.id, ?
       ${authorized}
       AND EXISTS (SELECT 1 FROM consumers person WHERE person.id=?
         AND (c.consumer_phone='' OR person.phone=c.consumer_phone)
         AND (c.consumer_email='' OR person.email=c.consumer_email))`,
      )
      .bind(
        offerId,
        consumer.id,
        params.toWorkspaceId,
        now,
        grant.digest,
        ...bindings,
        consumer.id,
      ),
    db
      .prepare(
        `UPDATE consent_records SET consumer_id = ?
       WHERE id = ? AND consumer_id IS NULL
         AND EXISTS (SELECT 1 FROM lead_offers WHERE id = ?)`,
      )
      .bind(consumer.id, grant.id, offerId),
    // As on acceptance, force rollback if a trigger suppressed a required
    // write. Do not touch an existing identity when an offer lost the race.
    db
      .prepare(
        `INSERT INTO consumers SELECT p.* FROM consumers p WHERE p.id=?
      AND (?=0 OR EXISTS (SELECT 1 FROM lead_offers WHERE id=?))
      AND NOT EXISTS (SELECT 1 FROM lead_offers o JOIN consent_records c
        ON c.id=o.origin_consent_id AND c.consumer_id=p.id
        WHERE o.id=? AND o.consumer_id=p.id AND c.revoked_at IS NULL)`,
      )
      .bind(consumer.id, Number(consumer.existing), offerId, offerId),
  ]);
  if (offered?.meta.changes !== 1) {
    const conflict = await db
      .prepare(
        "SELECT 1 FROM lead_offers WHERE lead_id = ? AND status = 'offered'",
      )
      .bind(params.leadId)
      .first();
    return {
      ok: false,
      reason: conflict ? 'ALREADY_OFFERED' : 'NO_REROUTE_CONSENT',
    };
  }

  return { ok: true, offerId, consumerId: consumer.id };
}

export type AcceptFailure =
  | 'OFFER_NOT_FOUND'
  | 'OFFER_NOT_OPEN'
  | 'LEAD_GONE'
  | 'UNMAPPED_SERVICE'
  | 'CARD_REQUIRED'
  | 'DELIVERY_PAUSED';

export type AcceptResult =
  | {
      readonly ok: true;
      readonly leadId: string;
      readonly priceUsd: number;
      readonly vertical: string;
    }
  | { readonly ok: false; readonly reason: AcceptFailure };

/**
 * One D1 batch claims the transfer, moves the lead and copies consent.
 * All dependent writes require this attempt's newly generated transfer ID.
 * No fee bills here; the fee fires when the lead books (WS-1).
 */
export async function acceptLeadOffer(
  env: Env,
  params: { offerId: string; toWorkspaceId: string; now?: Date },
): Promise<AcceptResult> {
  const db = env.DB;
  const now = (params.now ?? new Date()).toISOString();

  const offer = await db
    .prepare('SELECT * FROM lead_offers WHERE id = ? AND to_workspace_id = ?')
    .bind(params.offerId, params.toWorkspaceId)
    .first<Record<string, unknown>>();
  if (!offer) return { ok: false, reason: 'OFFER_NOT_FOUND' };
  if (offer['status'] !== 'offered') {
    return { ok: false, reason: 'OFFER_NOT_OPEN' };
  }

  const lead = await db
    .prepare('SELECT * FROM leads WHERE id = ?')
    .bind(String(offer['lead_id']))
    .first<Record<string, unknown>>();
  if (
    !lead ||
    String(lead['workspace_id']) !== String(offer['from_workspace_id']) ||
    lead['accepted_at'] ||
    lead['withdrawn_at']
  ) {
    return { ok: false, reason: 'LEAD_GONE' };
  }

  // Rate check BEFORE any mutation (the lead-meter rule): an unmapped
  // service must fail loudly, not move a lead whose eventual booking
  // could never be priced.
  const rate = resolveLeadRate(String(lead['service_type'] ?? ''));
  if (!rate) return { ok: false, reason: 'UNMAPPED_SERVICE' };

  const fromWorkspaceId = String(offer['from_workspace_id']);
  const consumerId = String(offer['consumer_id']);
  const leadId = String(offer['lead_id']);
  const grant = await verifiedGrant(db, lead, params.toWorkspaceId, now);
  if (
    !grant ||
    grant.consumerId !== consumerId ||
    grant.id !== offer['origin_consent_id'] ||
    grant.digest !== offer['origin_consent_digest']
  ) {
    return { ok: false, reason: 'LEAD_GONE' };
  }

  const receive = await assertCanReceiveLeads(env, params.toWorkspaceId);
  if (!receive.ok) return { ok: false, reason: receive.code };

  // No billing on a pool accept (WS-1): the accept moves the lead and
  // nothing else — no job, no slot, no booking. The receiver's fee
  // fires at booking commit (schedule-aware delivery) under
  // (lead_id, receiver workspace). priceUsd/vertical stay on the
  // result as the quoted rate that booking will bill, resolved the
  // same way the meter resolves it (rate card, then workspace
  // override) — the rate check above guarantees it resolves.
  const quoted = await quoteLeadFee(
    env,
    params.toWorkspaceId,
    String(lead['service_type'] ?? ''),
  );

  // Repeat the ownership and permission checks at the point of mutation.
  // Reject ambiguous grants and grants added after the offer. Bind the raw
  // purpose and field set because the shared reader normalizes both.
  const transferId = newId();
  const receiverGrantId = newId();
  const [claim] = await db.batch([
    db
      .prepare(
        `INSERT INTO lead_transfers
         (id, lead_id, offer_id, consumer_id, from_workspace_id, to_workspace_id, created_at,
          origin_consent_id, receiver_consent_id)
       SELECT ?, l.id, o.id, o.consumer_id, o.from_workspace_id, o.to_workspace_id, ?, c.id, ?
       FROM lead_offers o
       JOIN leads l ON l.id = o.lead_id AND l.workspace_id = o.from_workspace_id
       JOIN consent_records c ON c.workspace_id = l.workspace_id AND c.lead_id = l.id
         AND c.consumer_id = o.consumer_id
       JOIN consumers person ON person.id = c.consumer_id
         AND (c.consumer_phone = '' OR person.phone = c.consumer_phone)
         AND (c.consumer_email = '' OR person.email = c.consumer_email)
       WHERE o.id = ? AND o.status = 'offered' AND o.responded_at IS NULL
         AND o.from_workspace_id = ? AND o.to_workspace_id = ? AND o.consumer_id = ?
         AND o.from_workspace_id <> o.to_workspace_id AND o.offered_at = ?
         AND julianday(o.offered_at) <= julianday(?)
         AND l.id = ? AND l.accepted_at IS NULL AND l.withdrawn_at IS NULL
         AND l.status <> 'withdrawn' AND l.service_type = ? AND l.updated_at = ?
         AND trim(l.phone) = c.consumer_phone AND lower(trim(l.email)) = c.consumer_email
         AND o.origin_consent_id = c.id AND o.origin_consent_digest = ?
         AND julianday(c.reroute_verified_at) <= julianday(o.offered_at)
         AND julianday(c.reroute_expires_at) > julianday(COALESCE(?, 'now'))
         AND ${grantSnapshotSql} = ? AND ${noOtherGrantSql}
         AND NOT EXISTS (SELECT 1 FROM lead_transfers WHERE lead_id = l.id)`,
      )
      .bind(
        transferId,
        now,
        receiverGrantId,
        params.offerId,
        fromWorkspaceId,
        params.toWorkspaceId,
        consumerId,
        offer['offered_at'],
        now,
        leadId,
        lead['service_type'],
        lead['updated_at'],
        grant.digest,
        params.now?.toISOString() ?? null,
        grant.snapshot,
      ),
    db
      .prepare(
        `UPDATE lead_offers SET status = 'accepted', responded_at = ?
       WHERE id = (SELECT offer_id FROM lead_transfers WHERE id = ?)`,
      )
      .bind(now, transferId),
    db
      .prepare(
        `UPDATE leads SET workspace_id = ?, accepted_at = ?, updated_at = ?
       WHERE id = (SELECT lead_id FROM lead_transfers WHERE id = ?)`,
      )
      .bind(params.toWorkspaceId, now, now, transferId),
    // Existing permission covers this transfer only. Do not delegate a
    // further reroute to the receiving workspace.
    db
      .prepare(
        `INSERT INTO consent_records
         (id, workspace_id, lead_id, consumer_id, consumer_phone, consumer_email,
          fields, purpose, allow_network_reroute, source, consent_text, granted_at, created_at,
          reroute_wording_version)
       SELECT ?, t.to_workspace_id, t.lead_id, t.consumer_id, c.consumer_phone, c.consumer_email,
          c.fields, c.purpose, 0, 'pool_offer', c.consent_text, t.created_at, t.created_at,
          c.reroute_wording_version
       FROM lead_transfers t JOIN consent_records c ON c.id = t.origin_consent_id
       WHERE t.id = ? AND c.revoked_at IS NULL AND c.allow_network_reroute = 1`,
      )
      .bind(receiverGrantId, transferId),
    // D1 rolls back a batch on error, but a trigger can silently suppress
    // a write. Re-inserting the claim's primary key forces rollback if a
    // claimed transfer lacks any of its required effects. A losing attempt
    // has no such claim and remains a zero-write conflict.
    db
      .prepare(
        `INSERT INTO lead_transfers SELECT t.* FROM lead_transfers t
       WHERE t.id = ? AND NOT EXISTS (
         SELECT 1 FROM leads l
         JOIN lead_offers o ON o.id = t.offer_id AND o.status = 'accepted'
         JOIN consent_records c ON c.id = t.receiver_consent_id AND c.id = ? AND c.lead_id = l.id
           AND c.workspace_id = t.to_workspace_id AND c.consumer_id = t.consumer_id
           AND c.source = 'pool_offer' AND c.allow_network_reroute = 0
         JOIN consent_records origin ON origin.id = t.origin_consent_id
           AND origin.id = o.origin_consent_id AND origin.id = ? AND origin.revoked_at IS NULL
           AND origin.workspace_id = t.from_workspace_id AND origin.lead_id = t.lead_id
           AND origin.reroute_to_workspace_id = t.to_workspace_id
           AND origin.reroute_wording_version = c.reroute_wording_version
           AND origin.consent_text = c.consent_text
           AND origin.allow_network_reroute = 1 AND origin.fields = c.fields
           AND origin.purpose = c.purpose
         WHERE l.id = t.lead_id AND l.workspace_id = t.to_workspace_id
           AND l.accepted_at = t.created_at AND l.withdrawn_at IS NULL
           AND o.responded_at = t.created_at AND c.revoked_at IS NULL
       )`,
      )
      .bind(transferId, receiverGrantId, grant.id),
  ]);
  if (claim?.meta.changes !== 1) {
    return { ok: false, reason: 'OFFER_NOT_OPEN' };
  }

  return {
    ok: true,
    leadId,
    priceUsd: quoted?.priceUsd ?? rate.priceUsd,
    vertical: quoted?.vertical ?? rate.vertical,
  };
}

export async function declineLeadOffer(
  env: Env,
  params: { offerId: string; toWorkspaceId: string; now?: Date },
): Promise<{ ok: boolean; reason?: 'OFFER_NOT_FOUND' | 'OFFER_NOT_OPEN' }> {
  const now = (params.now ?? new Date()).toISOString();
  const offer = await env.DB.prepare(
    'SELECT id, status FROM lead_offers WHERE id = ? AND to_workspace_id = ?',
  )
    .bind(params.offerId, params.toWorkspaceId)
    .first<{ id: string; status: string }>();
  if (!offer) return { ok: false, reason: 'OFFER_NOT_FOUND' };
  if (offer.status !== 'offered') {
    return { ok: false, reason: 'OFFER_NOT_OPEN' };
  }
  await env.DB.prepare(
    `UPDATE lead_offers SET status = 'declined', responded_at = ?
     WHERE id = ? AND status = 'offered'`,
  )
    .bind(now, params.offerId)
    .run();
  return { ok: true };
}
