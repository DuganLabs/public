import type { SessionPrincipal } from '../lib/session';
import { z } from 'zod';
import { OUTSTANDING_LEAD_FEES_SQL } from '@greenput/shared/models';
import {
  compileServiceDefinition as compile,
  ELIGIBLE_SERVICES_SQL,
  listEligibleServices,
  SERVICE_READY_SQL,
  SERVICE_SCHEDULE_SQL,
  validZone,
  type D1Like,
  type EligibleService,
} from '@greenput/shared/pricing';
import type { Env } from '../env';
import { appOrigin } from '../lib/origins';
import { error, forbidden, json, newId, notFound } from '../lib/response';

const label = z
  .string()
  .trim()
  .min(1)
  .max(160)
  .regex(/^[^<>\p{Cc}]+$/u);
const definition = z.strictObject({
  slug: z
    .string()
    .max(64)
    .regex(/^[a-z][a-z0-9-]*$/),
  name: label,
  description: label,
  qualification: z
    .array(
      z.strictObject({
        question: label,
        why: label,
        qualifiesWhen: z.enum(['yes', 'no']),
      }),
    )
    .min(1)
    .max(12),
  hourlyRateCents: z.number().int().positive().max(100_000_000),
  durationMinutes: z.number().int().min(15).max(1440).multipleOf(15),
  spreadPercent: z.number().int().min(0).max(100),
});
type Definition = z.infer<typeof definition>;
const command = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('preview'), definition }),
  z.strictObject({
    action: z.literal('campaign-eligibility'),
    revisionId: z.uuid(),
  }),
  z.strictObject({
    action: z.literal('stage'),
    definition,
    expectedRevision: z.number().int().nonnegative(),
  }),
  z.strictObject({ action: z.literal('publish'), revisionId: z.uuid() }),
  z.strictObject({ action: z.literal('withdraw'), revisionId: z.uuid() }),
]);

interface Revision {
  id: string;
  slug: string;
  revision: number;
  definition_json: string;
  published_at: string | null;
  withdrawn_at: string | null;
}
function privateListing(data: unknown): Response {
  const response = json({ data });
  response.headers.set('Cache-Control', 'private, no-store');
  return response;
}
const conflict = () =>
  error(
    'Refresh the service and review the latest revision.',
    409,
    'REVISION_CONFLICT',
  );
const invalid = () =>
  error(
    'Check the service, qualification questions and rates.',
    422,
    'INVALID_SERVICE',
  );
const blocked = () =>
  error(
    'Confirm billing, an approved lead fee and business hours before publication.',
    409,
    'SERVICE_NOT_READY',
  );

async function stage(
  db: D1Database,
  workspace: string,
  actor: string,
  role: string,
  input: Definition,
  expected: number,
  compiled: NonNullable<ReturnType<typeof compile>>,
) {
  const { machine, rateCard, preview } = compiled;
  const { slug, name, description } = input;
  const previous = await db
    .prepare(
      `SELECT revision FROM workspace_service_revisions
      WHERE workspace_id=? AND slug=? ORDER BY revision DESC LIMIT 1`,
    )
    .bind(workspace, slug)
    .first<{ revision: number }>();
  if ((previous?.revision ?? 0) !== expected) return conflict();
  const revision = expected + 1;
  const id = newId();
  const card = newId();
  const cardVersion = newId();
  try {
    // Unique (fsm_id, version_number) and (workspace_id, slug, revision)
    // serialize concurrent editors. A collision rolls back the entire batch.
    const results = await db.batch([
      db
        .prepare(
          `INSERT OR IGNORE INTO pricing_fsms (id,workspace_id,slug,vertical,name,description,created_by)
        SELECT ?,?,?,?,?,?,? WHERE EXISTS (${operatorSql})`,
        )
        .bind(
          newId(),
          workspace,
          slug,
          machine.vertical,
          name,
          description,
          actor,
          workspace,
          actor,
          role,
        ),
      db
        .prepare(
          `INSERT INTO pricing_fsm_versions (id,fsm_id,version_number,graph_json,created_by)
        SELECT ?,id,?,?,? FROM pricing_fsms WHERE workspace_id=? AND slug=? AND vertical=?
           AND EXISTS (${operatorSql})`,
        )
        .bind(
          id,
          revision,
          JSON.stringify(machine),
          actor,
          workspace,
          slug,
          machine.vertical,
          workspace,
          actor,
          role,
        ),
      db
        .prepare(
          'INSERT INTO rate_cards (id,workspace_id,name) SELECT ?,?,? FROM pricing_fsm_versions WHERE id=?',
        )
        .bind(card, workspace, name, id),
      db
        .prepare(
          `INSERT INTO rate_card_versions (id,rate_card_id,version_number,rates_json)
        SELECT ?,?,?,? FROM pricing_fsm_versions WHERE id=?`,
        )
        .bind(cardVersion, card, revision, JSON.stringify(rateCard), id),
      db
        .prepare(
          `INSERT INTO workspace_service_revisions
        (id,workspace_id,slug,revision,rate_card_version_id,definition_json,created_by)
        SELECT ?,?,?,?,?,?,? FROM pricing_fsm_versions WHERE id=?`,
        )
        .bind(
          id,
          workspace,
          slug,
          revision,
          cardVersion,
          JSON.stringify(input),
          actor,
          id,
        ),
    ]);
    if (!results[4].meta.changes) return conflict();
  } catch (cause) {
    if (
      cause instanceof Error &&
      /UNIQUE constraint failed/.test(cause.message)
    )
      return conflict();
    throw cause;
  }
  return json({ data: { id, slug, revision, status: 'staged', preview } }, 201);
}

async function publish(
  db: D1Database,
  workspace: string,
  actor: string,
  role: string,
  row: Revision,
) {
  if (row.published_at) return conflict();
  const parsed = definition.safeParse(JSON.parse(row.definition_json));
  if (!parsed.success || parsed.data.slug !== row.slug) return invalid();
  const compiled = compile(parsed.data);
  if (!compiled) return invalid();
  const settings = await db
    .prepare(
      `SELECT timezone FROM workspaces w JOIN workspace_service_revisions r ON w.id=r.workspace_id
        WHERE w.id=? AND r.id=? AND ${SERVICE_READY_SQL} AND ${SERVICE_SCHEDULE_SQL} AND (${OUTSTANDING_LEAD_FEES_SQL})=0`,
    )
    .bind(workspace, row.id, workspace, workspace)
    .first<{ timezone: string }>();
  if (!settings) return blocked();
  try {
    new Intl.DateTimeFormat('en', { timeZone: settings.timezone });
  } catch {
    return blocked();
  }
  const token = newId();
  // Claim only the newest, still-staged, unmodified snapshots. The token
  // scopes all later statements to this transaction's successful claim.
  const result = await db.batch([
    db
      .prepare(
        `UPDATE workspace_service_revisions AS r SET publication_id=?,published_by=?,published_at=datetime('now')
      WHERE id=? AND workspace_id=? AND definition_json=? AND published_at IS NULL
      AND revision=(SELECT MAX(revision) FROM workspace_service_revisions WHERE workspace_id=? AND slug=?)
      AND EXISTS (SELECT 1 FROM workspaces w WHERE w.id=? AND w.timezone=? AND ${SERVICE_READY_SQL} AND ${SERVICE_SCHEDULE_SQL})
      AND (${OUTSTANDING_LEAD_FEES_SQL})=0
      AND EXISTS (${operatorSql})
      AND EXISTS (SELECT 1 FROM pricing_fsm_versions v JOIN pricing_fsms f ON f.id=v.fsm_id
        WHERE v.id=? AND v.status='draft' AND f.workspace_id=? AND f.slug=? AND f.vertical=?
          AND v.version_number=r.revision AND v.created_by=r.created_by AND v.graph_json=?)
      AND EXISTS (SELECT 1 FROM rate_card_versions rv JOIN rate_cards c ON c.id=rv.rate_card_id
        WHERE rv.id=r.rate_card_version_id AND rv.status='draft' AND c.workspace_id=?
          AND rv.version_number=r.revision AND rv.rates_json=?)`,
      )
      .bind(
        token,
        actor,
        row.id,
        workspace,
        row.definition_json,
        workspace,
        row.slug,
        workspace,
        settings.timezone,
        workspace,
        workspace,
        workspace,
        actor,
        role,
        row.id,
        workspace,
        row.slug,
        compiled.machine.vertical,
        JSON.stringify(compiled.machine),
        workspace,
        JSON.stringify(compiled.rateCard),
      ),
    db
      .prepare(
        `UPDATE pricing_fsm_versions SET status='published',published_at=datetime('now')
        WHERE id=(SELECT id FROM workspace_service_revisions WHERE publication_id=?)`,
      )
      .bind(token),
    db
      .prepare(
        `UPDATE rate_card_versions SET status='published',published_at=datetime('now')
        WHERE id=(SELECT rate_card_version_id FROM workspace_service_revisions WHERE publication_id=?)`,
      )
      .bind(token),
    db
      .prepare(
        `UPDATE pricing_fsms SET current_version_id=?,name=?,description=?,updated_at=datetime('now')
        WHERE workspace_id=? AND slug=? AND EXISTS (SELECT 1 FROM workspace_service_revisions WHERE publication_id=?)`,
      )
      .bind(
        row.id,
        parsed.data.name,
        parsed.data.description,
        workspace,
        row.slug,
        token,
      ),
  ]);
  if (!result[0].meta.changes) return conflict();
  return json({
    data: { id: row.id, revision: row.revision, status: 'published' },
  });
}

/** Trusted session and workspace fields come from the existing API middleware. */
type ServiceRequest = Request & {
  user?: Pick<SessionPrincipal, 'workspaceId' | 'id' | 'role'>;
  workspaceId?: string;
};

// Recheck the session role and active business link at the point of each
// write. A schedule hold blocks publication without disabling withdrawal.
export const operatorSql = `SELECT 1 FROM users u
  JOIN consumer_data_businesses b ON b.workspace_id=u.workspace_id
  WHERE u.workspace_id=? AND u.id=? AND u.role=? AND u.role IN ('owner','admin')
    AND b.suspended_at IS NULL AND length(trim(b.source))>0
    AND u.email_verified_at IN (date(u.email_verified_at),datetime(u.email_verified_at),
      strftime('%Y-%m-%dT%H:%M:%SZ',u.email_verified_at),
      strftime('%Y-%m-%dT%H:%M:%fZ',u.email_verified_at))
    AND julianday(u.email_verified_at)<=julianday('now')`;

export async function verifiedServiceOperator(
  req: ServiceRequest,
  env: Env,
): Promise<boolean> {
  const actor = req.user;
  const workspace = req.workspaceId;
  if (
    !workspace ||
    !actor?.id ||
    actor.workspaceId !== workspace ||
    req.headers.has('authorization') ||
    !['owner', 'admin'].includes(actor.role)
  )
    return false;
  return !!(await env.DB.prepare(operatorSql)
    .bind(workspace, actor.id, actor.role)
    .first());
}

// A planning check only. The result cannot authorize a campaign, spend or
// contact. Recheck the exact publication when selecting a service, never
// substitute a later revision or resolve a similarly named global template.
async function campaignPlanningEligible(
  db: D1Database,
  actor: NonNullable<ServiceRequest['user']>,
  revisionId: string,
): Promise<boolean> {
  const workspace = actor.workspaceId;
  // Use one snapshot for the current pointer, commercial readiness, linked
  // operator, approval and both compiled artifacts.
  const row = await db
    .prepare(
      `WITH eligible AS (
        ${ELIGIBLE_SERVICES_SQL} AND ${SERVICE_SCHEDULE_SQL} AND r.id=?
        AND length(trim(r.publication_id))>0 AND length(trim(r.published_by))>0
        AND julianday(r.published_at)<=julianday('now')
        AND EXISTS (SELECT 1 FROM users publisher
          WHERE publisher.id=r.published_by AND publisher.workspace_id=r.workspace_id)
        AND NOT EXISTS (SELECT 1 FROM workspace_service_revisions newer
          WHERE newer.workspace_id=r.workspace_id AND newer.slug=r.slug
          AND newer.revision>r.revision AND newer.published_at IS NOT NULL)
        AND v.version_number=r.revision AND rv.version_number=r.revision
        AND v.published_at IS NOT NULL AND rv.published_at IS NOT NULL
        AND EXISTS (${operatorSql})
      )
      SELECT e.*, r.definition_json, v.graph_json, rv.rates_json
      FROM eligible e
      JOIN workspace_service_revisions r ON r.id=e.current_version_id
      JOIN pricing_fsm_versions v ON v.id=r.id
      JOIN rate_card_versions rv ON rv.id=e.rate_card_version_id`,
    )
    .bind(
      workspace,
      workspace,
      workspace,
      revisionId,
      workspace,
      actor.id,
      actor.role,
    )
    .first<
      EligibleService & {
        definition_json: string;
        graph_json: string;
        rates_json: string;
      }
    >();
  if (!row || !validZone(row)) return false;
  const parsed = definition.safeParse(JSON.parse(row.definition_json));
  if (
    !parsed.success ||
    parsed.data.slug !== row.slug ||
    parsed.data.name !== row.name ||
    parsed.data.description !== row.description
  )
    return false;
  const compiled = compile(parsed.data);
  return (
    !!compiled &&
    compiled.machine.vertical === row.vertical &&
    JSON.stringify(compiled.machine) === row.graph_json &&
    JSON.stringify(compiled.rateCard) === row.rates_json
  );
}

export async function servicesRoute(
  req: ServiceRequest,
  env: Env,
): Promise<Response> {
  if (new URL(req.url).pathname !== '/api/services') return notFound('Service');
  const actor = req.user;
  const workspace = req.workspaceId;
  if (!actor || !workspace || !(await verifiedServiceOperator(req, env)))
    return forbidden();
  const db = env.DB;
  if (req.method === 'GET') {
    const services = await listEligibleServices(
      db as unknown as D1Like,
      workspace,
    );
    const eligible = services.map((service) => ({
      id: service.current_version_id,
      slug: service.slug,
      name: service.name,
      revision: service.revision,
    }));
    const rows = await db
      .prepare(
        `SELECT r.id,r.slug,r.revision,r.definition_json,r.published_at,r.withdrawn_at,
          p.id AS published_id, p.revision AS published_revision,
          CASE WHEN p.id IS NOT NULL THEN f.name END AS published_name,
          json_extract(p.definition_json, '$.hourlyRateCents') AS published_rate,
          json_extract(p.definition_json, '$.durationMinutes') AS published_minutes
      FROM workspace_service_revisions r
      JOIN pricing_fsms f ON f.workspace_id=r.workspace_id AND f.slug=r.slug
      LEFT JOIN workspace_service_revisions p ON p.id=f.current_version_id AND p.workspace_id=r.workspace_id
        AND p.slug=r.slug AND p.published_at IS NOT NULL AND p.withdrawn_at IS NULL
      WHERE r.workspace_id=? AND r.revision=(
        SELECT MAX(revision) FROM workspace_service_revisions WHERE workspace_id=r.workspace_id AND slug=r.slug
      ) ORDER BY r.slug`,
      )
      .bind(workspace)
      .all<
        Revision & {
          published_id: string | null;
          published_revision: number | null;
          published_name: string | null;
          published_rate: number | null;
          published_minutes: number | null;
        }
      >();
    return privateListing({
      latest: rows.results.map((row) => ({
        id: row.id,
        slug: row.slug,
        revision: row.revision,
        publishedRevisionId: row.published_id,
        publishedRevision: row.published_revision,
        publishedName: row.published_name,
        publishedHourlyRateCents: row.published_rate,
        publishedDurationMinutes: row.published_minutes,
        definition: JSON.parse(row.definition_json),
        publishedAt: row.published_at,
        withdrawnAt: row.withdrawn_at,
      })),
      eligible,
    });
  }
  if (req.method !== 'POST')
    return error('Method not allowed', 405, 'METHOD_NOT_ALLOWED');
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
    return error('Send a JSON service command.', 415, 'UNSUPPORTED_MEDIA_TYPE');
  if (Number(req.headers.get('content-length')) > 32768) return invalid();
  const raw = await req.text();
  if (raw.length > 32768) return invalid();
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return invalid();
  }
  const result = command.safeParse(body);
  if (!result.success) return invalid();
  const action = result.data;
  if (action.action === 'campaign-eligibility') {
    const { revisionId } = action;
    return privateListing({
      revisionId,
      campaignPlanningEligible: await campaignPlanningEligible(
        db,
        actor,
        revisionId,
      ),
    });
  }
  if (action.action === 'preview' || action.action === 'stage') {
    const compiled = compile(action.definition);
    if (!compiled) return invalid();
    if (action.action === 'preview') return json({ data: compiled.preview });
    return stage(
      db,
      workspace,
      actor.id,
      actor.role,
      action.definition,
      action.expectedRevision,
      compiled,
    );
  }
  const row = await db
    .prepare(
      `SELECT id,slug,revision,definition_json,published_at,withdrawn_at
    FROM workspace_service_revisions WHERE workspace_id=? AND id=?`,
    )
    .bind(workspace, action.revisionId)
    .first<Revision>();
  if (!row) return notFound('Service revision');
  if (action.action === 'publish')
    return publish(db, workspace, actor.id, actor.role, row);
  const changed = await db
    .prepare(
      `UPDATE workspace_service_revisions SET withdrawn_by=?, withdrawn_at=datetime('now')
    WHERE workspace_id=? AND id=? AND published_at IS NOT NULL AND withdrawn_at IS NULL
      AND EXISTS (${operatorSql})
      AND EXISTS (SELECT 1 FROM pricing_fsms WHERE workspace_id=? AND current_version_id=? AND slug=?)`,
    )
    .bind(
      actor.id,
      workspace,
      row.id,
      workspace,
      actor.id,
      actor.role,
      workspace,
      row.id,
      row.slug,
    )
    .run();
  if (!changed.meta.changes) return conflict();
  return json({
    data: { id: row.id, revision: row.revision, status: 'withdrawn' },
  });
}
