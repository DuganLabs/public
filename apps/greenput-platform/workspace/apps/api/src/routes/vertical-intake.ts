import { z } from 'zod';
import {
  canonicalJoin,
  loadFlowByVersion,
  loadPhotoReview,
  loadSession,
  qualifyVertical,
  RESIDENTIAL_ELECTRICAL,
  sessionAnswers,
  type D1Like,
  type PhotoReading,
  type RateCard,
} from '@greenput/shared/pricing';
import { availableSlots } from '@greenput/shared/scheduling';
import { appOrigin } from '../lib/origins';
import { error, forbidden, json, newId, notFound } from '../lib/response';
import { operatorSql, verifiedServiceOperator } from './services';
import type { Env } from '../env';

const id = z.string().min(1).max(160);
const cost = z.number().int().nonnegative().max(100_000_000);
const zipCodes = z
  .array(z.string().regex(/^\d{5}$/))
  .min(1)
  .max(500);
const commands = z.discriminatedUnion('action', [
  z.strictObject({
    action: z.literal('rates'),
    templateId: id,
    expectedVersion: z.number().int().nonnegative(),
    hourlyCents: cost.positive(),
    minimumCents: cost,
    tripCents: cost,
    tripPolicy: z.enum(['always', 'diagnostic_only', 'never']),
    markupPercent: z.number().min(0).max(100),
    materialCents: z.record(z.string().max(96), cost),
    confirmTemplateAndOverrides: z.literal(true),
  }),
  z.strictObject({
    action: z.literal('subscribe'),
    fsmVersionId: id,
    rateCardVersionId: id,
    serviceZips: zipCodes,
    qualifiedUntil: z.iso.datetime(),
    confirmQualificationAndRates: z.literal(true),
  }),
  z.strictObject({ action: z.literal('withdraw'), subscriptionId: id }),
  z.strictObject({
    action: z.literal('qualify'),
    subscriptionId: id,
    answers: z.record(
      z.string().max(80),
      z.union([
        z.string().max(160),
        z.number().finite(),
        z.array(z.string().max(80)).max(50),
      ]),
    ),
  }),
  z.strictObject({
    action: z.literal('review-session'),
    subscriptionId: id,
    sessionId: id,
  }),
]);

function receipt(data: unknown) {
  const response = json({ data });
  response.headers.set('Cache-Control', 'private, no-store');
  return response;
}

// Use an operator's session only. Publication, staff access, customer account
// grants and booking each have independent authority and separate receipts.
type OperatorRequest = Parameters<typeof verifiedServiceOperator>[0];
const activeOperator = `EXISTS (${operatorSql})`;

/** No inferred enrollment, service registration, lead delivery or payment. */
export async function verticalIntake(req: OperatorRequest, env: Env) {
  if (
    !req.user ||
    !req.workspaceId ||
    !(await verifiedServiceOperator(req, env))
  )
    return forbidden();
  const workspace = req.workspaceId;
  const actor = req.user.id;
  const db = env.DB as unknown as D1Like;
  const installed = await db
    .prepare(
      "SELECT 1 FROM sqlite_master WHERE type='table' AND name='vertical_service_subscriptions'",
    )
    .first();
  if (!installed)
    return error('Shared service setup is pending.', 503, 'SCHEMA_PENDING');
  if (req.method === 'GET') {
    const template = await db
      .prepare(
        `SELECT r.id, r.rates_json FROM rate_card_versions r JOIN rate_cards c ON c.id=r.rate_card_id
       WHERE c.workspace_id IS NULL AND r.status='published'
         AND json_extract(r.rates_json,'$.slug')='greenput-default-electrical-us'
       ORDER BY r.version_number DESC, r.id LIMIT 1`,
      )
      .first<{ id: string; rates_json: string }>();
    const rates = await db
      .prepare(
        `SELECT r.id, r.version_number AS version, r.rates_json
       FROM rate_card_versions r JOIN rate_cards c ON c.id=r.rate_card_id
       WHERE c.workspace_id=? AND c.id=? AND r.status='published'
       ORDER BY r.version_number DESC LIMIT 1`,
      )
      .bind(workspace, 'vertical:' + workspace)
      .first<{ id: string; version: number; rates_json: string }>();
    const catalog = await db
      .prepare(
        `SELECT f.slug, f.name, v.id AS fsmVersionId, v.version_number AS version,
        json_extract(v.graph_json,'$.includes_fragments') AS fragments
       FROM pricing_fsms f JOIN pricing_fsm_versions v ON v.fsm_id=f.id AND ${await canonicalJoin(db)}
       WHERE f.workspace_id IS NULL AND v.status='published'
         AND json_extract(v.graph_json,'$.trade')='electrical' ORDER BY f.slug`,
      )
      .all<{
        slug: string;
        name: string;
        fsmVersionId: string;
        version: number;
        fragments: string | null;
      }>();
    const subscriptions = await db
      .prepare(
        `SELECT s.id, f.slug, s.fsm_version_id AS fsmVersionId,
        s.rate_card_version_id AS rateCardVersionId, s.approved_at AS approvedAt,
        s.qualified_until AS qualifiedUntil, s.withdrawn_at AS withdrawnAt,
        v.version_number AS version, rv.version_number AS rateVersion, s.service_zips AS zips
       FROM vertical_service_subscriptions s JOIN pricing_fsms f ON f.id=s.fsm_id
       JOIN pricing_fsm_versions v ON v.id=s.fsm_version_id AND v.fsm_id=f.id
       JOIN rate_card_versions rv ON rv.id=s.rate_card_version_id
       JOIN rate_cards c ON c.id=rv.rate_card_id AND c.workspace_id=s.workspace_id
       WHERE s.workspace_id=? ORDER BY s.approved_at DESC, s.id`,
      )
      .bind(workspace)
      .all();
    return receipt({
      vertical: RESIDENTIAL_ELECTRICAL,
      template: template && {
        id: template.id,
        rates: JSON.parse(template.rates_json),
      },
      currentRates: rates && {
        id: rates.id,
        version: rates.version,
        rates: JSON.parse(rates.rates_json),
      },
      services: catalog.results.map(({ fragments, ...service }) => ({
        ...service,
        subflows: JSON.parse(fragments ?? '[]'),
      })),
      subscriptions: subscriptions.results.map(({ zips, ...rest }) => ({
        ...rest,
        serviceZips: JSON.parse(String(zips)),
      })),
    });
  }
  if (req.method !== 'POST') return error('Method not allowed', 405);
  const origin = req.headers.get('origin');
  if (
    !origin ||
    (origin !== appOrigin(env) && origin !== new URL(req.url).origin)
  )
    return forbidden();
  if (
    req.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !==
    'application/json'
  )
    return error('Send a JSON service request.', 415);
  const raw = await req.text();
  if (raw.length > 32768) return error('Request too large.', 413);
  let input: unknown;
  try {
    input = JSON.parse(raw);
  } catch {
    return error('Invalid JSON.', 400);
  }
  const parsed = commands.safeParse(input);
  if (!parsed.success) return error('Invalid service request.', 400);
  const command = parsed.data;
  if (command.action === 'rates') {
    if (req.user.role !== 'owner') return forbidden();
    const template = await db
      .prepare(
        `SELECT r.rates_json FROM rate_card_versions r JOIN rate_cards c ON c.id=r.rate_card_id
       WHERE r.id=? AND c.workspace_id IS NULL AND r.status='published'
         AND json_extract(r.rates_json,'$.slug')='greenput-default-electrical-us'`,
      )
      .bind(command.templateId)
      .first<{ rates_json: string }>();
    if (!template) return notFound('Rate template');
    const rates: RateCard = JSON.parse(template.rates_json);
    for (const [key, cents] of Object.entries(command.materialCents)) {
      if (!Object.hasOwn(rates.materials.catalog, key))
        return error('Unknown material.', 400);
      rates.materials.catalog[key].cost = cents / 100;
    }
    const cardId = 'vertical:' + workspace;
    const versionId = 'vertical:' + newId();
    const payload = {
      ...rates,
      slug: 'workspace-electrical',
      name: 'Residential electrical',
      tuning_state: 'tuned',
      template_id: command.templateId,
      approved_by: actor,
      labor: {
        ...(rates['labor'] as object),
        electrician_hourly: command.hourlyCents / 100,
      },
      fees: {
        ...(rates['fees'] as object),
        minimum_job: command.minimumCents / 100,
        trip_charge: command.tripCents / 100,
        trip_charge_policy: command.tripPolicy,
      },
      materials: { ...rates.materials, markup_pct: command.markupPercent },
    };
    const [, result] = await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO rate_cards(id,workspace_id,name) SELECT ?,?,'Residential electrical'
          WHERE ?=0 AND ${activeOperator} ON CONFLICT(id) DO NOTHING`,
      ).bind(
        cardId,
        workspace,
        command.expectedVersion,
        workspace,
        actor,
        'owner',
      ),
      env.DB.prepare(
        `INSERT INTO rate_card_versions(id,rate_card_id,version_number,rates_json,status,published_at)
         SELECT ?,c.id,?,?,'published',datetime('now') FROM rate_cards c
         WHERE c.id=? AND c.workspace_id=? AND ${activeOperator}
          AND COALESCE((SELECT MAX(version_number) FROM rate_card_versions WHERE rate_card_id=c.id),0)=?
          ON CONFLICT DO NOTHING`,
      ).bind(
        versionId,
        command.expectedVersion + 1,
        JSON.stringify(payload),
        cardId,
        workspace,
        workspace,
        actor,
        'owner',
        command.expectedVersion,
      ),
    ]);
    return result.meta.changes === 1
      ? receipt({
          id: versionId,
          version: command.expectedVersion + 1,
          status: 'rates-saved',
        })
      : error('Review the latest rate version.', 409, 'RATE_CONFLICT');
  }
  if (command.action === 'withdraw' || command.action === 'subscribe') {
    if (req.user.role !== 'owner') return forbidden();
    if (command.action === 'withdraw') {
      const result = await env.DB.prepare(
        `UPDATE vertical_service_subscriptions SET withdrawn_at=datetime('now'),withdrawn_by=?
          WHERE workspace_id=? AND id=? AND withdrawn_at IS NULL AND ${activeOperator}`,
      )
        .bind(
          actor,
          workspace,
          command.subscriptionId,
          workspace,
          actor,
          'owner',
        )
        .run();
      return result.meta.changes === 1
        ? receipt({ id: command.subscriptionId, status: 'withdrawn' })
        : notFound('Subscription');
    }
    const subscriptionId = newId();
    const result = await env.DB.prepare(
      `INSERT INTO vertical_service_subscriptions
       (id,workspace_id,fsm_id,fsm_version_id,rate_card_version_id,service_zips,qualified_until,approved_by)
       SELECT ?,?,f.id,v.id,r.id,?,?,? FROM pricing_fsms f
       JOIN pricing_fsm_versions v ON v.fsm_id=f.id AND ${await canonicalJoin(db)}
       JOIN rate_card_versions r ON r.id=? AND r.status='published' AND r.id LIKE 'vertical:%'
       JOIN rate_cards c ON c.id=r.rate_card_id AND c.workspace_id=?
       WHERE f.workspace_id IS NULL AND v.id=? AND v.status='published'
         AND json_extract(v.graph_json,'$.trade')='electrical'
         AND json_extract(r.rates_json,'$.tuning_state')='tuned'
         AND julianday(?)>julianday('now') AND ${activeOperator}
       ON CONFLICT DO NOTHING`,
    )
      .bind(
        subscriptionId,
        workspace,
        JSON.stringify([...new Set(command.serviceZips)].sort()),
        command.qualifiedUntil,
        actor,
        command.rateCardVersionId,
        workspace,
        command.fsmVersionId,
        command.qualifiedUntil,
        workspace,
        actor,
        'owner',
      )
      .run();
    return result.meta.changes === 1
      ? receipt({
          id: subscriptionId,
          status: 'subscribed',
          fsmVersionId: command.fsmVersionId,
          rateCardVersionId: command.rateCardVersionId,
        })
      : error(
          'Review the version, qualification, rates and current subscription.',
          409,
          'SUBSCRIPTION_CONFLICT',
        );
  }

  // Never load by slug or latest rate. Both pointers belong to the signed-off
  // subscription. A newly released machine cannot change an existing quote.
  const row = await db
    .prepare(
      `SELECT s.fsm_version_id, s.rate_card_version_id, s.service_zips
       FROM vertical_service_subscriptions s
       JOIN pricing_fsms f ON f.id=s.fsm_id AND f.workspace_id IS NULL
       JOIN pricing_fsm_versions v ON v.id=s.fsm_version_id AND v.fsm_id=f.id AND v.status='published'
       JOIN rate_card_versions rv ON rv.id=s.rate_card_version_id AND rv.status='published'
       JOIN rate_cards c ON c.id=rv.rate_card_id AND c.workspace_id=s.workspace_id
      WHERE s.workspace_id=? AND s.id=? AND s.withdrawn_at IS NULL
        AND julianday(s.qualified_until)>julianday('now')`,
    )
    .bind(workspace, command.subscriptionId)
    .first<{
      fsm_version_id: string;
      rate_card_version_id: string;
      service_zips: string;
    }>();
  if (!row) return notFound('Subscription');
  const flow = await loadFlowByVersion(
    db,
    row.fsm_version_id,
    row.rate_card_version_id,
  );
  if (!flow) return notFound('Service');
  let answers;
  let review: PhotoReading | undefined;
  if (command.action === 'review-session') {
    // Never attach a reviewed panel from one property to another set of facts.
    const session = await loadSession(db, command.sessionId);
    if (
      !session ||
      session.workspace_id !== workspace ||
      session.fsm_version_id !== flow.version.id ||
      session.rate_card_version_id !== flow.rateCardVersion.id
    )
      return notFound('Session');
    answers = sessionAnswers(session);
    const photo = await loadPhotoReview(db, session.id, 'panel_photo');
    if (
      photo &&
      photo.workspace_id === workspace &&
      photo.reviewed_by &&
      photo.reviewed_at
    )
      review = {
        status: photo.status,
        method: photo.method,
        fields: JSON.parse(photo.fields_json),
        confidence: photo.confidence,
      };
  } else answers = command.answers;
  const result = qualifyVertical(
    flow,
    JSON.parse(row.service_zips),
    answers,
    review,
  );
  const offer =
    result.status === 'quote'
      ? await availableSlots(
          env.DB,
          workspace,
          result.durationMinutes,
          new Date(),
        )
      : null;
  return receipt({
    vertical: RESIDENTIAL_ELECTRICAL,
    service: flow.fsm.slug,
    fsmVersionId: flow.version.id,
    rateCardVersionId: flow.rateCardVersion.id,
    result,
    offer,
    committed: false,
  });
}
