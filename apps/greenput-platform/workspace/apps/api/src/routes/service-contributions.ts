import { z } from 'zod';
import {
  canonicalJoin,
  compileContribution,
  type D1Like,
  type Machine,
  type RateCard,
} from '@greenput/shared/pricing';
import type {
  ServiceProposal,
  ServiceSubmission,
} from '@greenput/shared/models';
import type { Env } from '../env';
import { appOrigin } from '../lib/origins';
import { error, forbidden, json, newId, notFound } from '../lib/response';
import { operatorSql, verifiedServiceOperator } from './services';

const text = z
  .string()
  .trim()
  .min(1)
  .max(160)
  .regex(/^[^<>\p{Cc}]+$/u);
const next = z.union([
  z.enum(['continue', 'review']),
  z.number().int().min(2).max(6),
]);
const proposal = z.strictObject({
  baseVersionId: text,
  name: text,
  slug: z
    .string()
    .max(64)
    .regex(/^[a-z][a-z0-9-]*$/),
  kind: z.enum(['question', 'branch', 'service', 'subflow']),
  questions: z
    .array(
      z.strictObject({
        ask: text,
        why: text,
        yes: next,
        no: next,
        fallback: z.literal('review'),
      }),
    )
    .min(1)
    .max(6),
});
const submission = z.strictObject({
  action: z.enum(['preview', 'submit']),
  proposal,
  expectedRevision: z.number().int().nonnegative(),
});
const review = z.discriminatedUnion('action', [
  z.strictObject({
    action: z.enum(['simulate', 'approve', 'decline']),
    id: z.uuid(),
  }),
  z.strictObject({
    action: z.literal('publish'),
    id: z.uuid(),
    confirmSharedRelease: z.literal(true),
  }),
  z.strictObject({
    action: z.literal('rollback'),
    id: z.uuid(),
    releaseId: z.uuid(),
    confirmSharedRelease: z.literal(true),
  }),
]);
const conflict = () =>
  error(
    'Reload and check the latest proposal and service version.',
    409,
    'VERSION_CONFLICT',
  );
const invalid = () =>
  error(
    'Use distinct forward paths. Reach every question and continue to the selected service on at least one path.',
    422,
    'INVALID_PROPOSAL',
  );
function receipt(data: unknown) {
  const result = json({ data });
  result.headers.set('Cache-Control', 'private, no-store');
  return result;
}

async function body(req: Request, env: Env) {
  const origin = appOrigin(env);
  if (
    !origin ||
    req.headers.get('origin') !== origin ||
    req.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase() !==
      'application/json'
  )
    return null;
  const raw = await req.text();
  if (raw.length > 8192) return null;
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return null;
  }
}

async function installed(db: D1Database) {
  const tables = await db
    .prepare(
      `SELECT count(*) AS n FROM sqlite_master WHERE type='table'
    AND name IN ('vertical_service_releases','vertical_service_proposals')`,
    )
    .first<{ n: number }>();
  return tables?.n === 2;
}

const latest = `p.revision=(SELECT MAX(revision) FROM vertical_service_proposals
  WHERE workspace_id=p.workspace_id AND slug=p.slug)`;
const independent = `NOT EXISTS (SELECT 1 FROM users u JOIN admin_users a ON lower(a.email)=lower(u.email)
  WHERE u.workspace_id=p.workspace_id AND a.id=?) AND p.workspace_id<>?`;
const baseQuery = async (
  db: D1Database,
) => `FROM pricing_fsms f JOIN pricing_fsm_versions v
  ON v.fsm_id=f.id AND ${await canonicalJoin(db as unknown as D1Like)}
  WHERE f.workspace_id IS NULL AND v.status='published' AND json_extract(v.graph_json,'$.trade')='electrical'`;

async function list(db: D1Database, workspace: string, admin?: string) {
  // Never share provider identity, contacts, billing, rates or customer answers.
  const rows = await db
    .prepare(
      `SELECT p.id, p.revision,p.proposal_json,p.fixtures_json,
    p.submitted_at AS submittedAt,p.decided_at AS decidedAt,v.version_number AS version,
    l.id AS releaseId,
    CASE WHEN r.action='publish' AND l.id=r.id THEN 1 ELSE 0 END AS canRollback,
    CASE WHEN EXISTS (SELECT 1 FROM vertical_service_releases WHERE proposal_id=p.id AND action='rollback') THEN 'rolled-back'
      WHEN l.id IS NOT NULL THEN 'published'
      WHEN NOT (${latest}) THEN 'superseded'
      WHEN p.decision IS NOT NULL THEN p.decision
      WHEN p.simulated_at IS NOT NULL THEN 'simulated' ELSE 'submitted' END AS status
    FROM vertical_service_proposals p
    LEFT JOIN pricing_fsm_versions v ON v.id=p.published_version_id
    LEFT JOIN vertical_service_releases l ON l.proposal_id=p.id AND l.action='publish'
    LEFT JOIN vertical_service_releases r ON r.fsm_id=l.fsm_id AND r.sequence=(
      SELECT MAX(sequence) FROM vertical_service_releases WHERE fsm_id=l.fsm_id)
    WHERE ${admin ? independent : 'p.workspace_id=?'}
    ORDER BY p.submitted_at DESC,p.slug,p.revision DESC`,
    )
    .bind(...(admin ? [admin, workspace] : [workspace]))
    .all<
      Omit<ServiceSubmission, 'proposal' | 'fixtures' | 'canRollback'> & {
        proposal_json: string;
        fixtures_json: string | null;
        canRollback: number;
      }
    >();
  return rows.results.map(
    ({
      proposal_json,
      fixtures_json,
      canRollback,
      ...row
    }): ServiceSubmission => ({
      ...row,
      proposal: JSON.parse(proposal_json),
      fixtures: JSON.parse(fixtures_json ?? '[]'),
      canRollback: !!admin && canRollback === 1,
    }),
  );
}

async function candidate(
  db: D1Database,
  input: ServiceProposal,
  template?: string,
) {
  const base = await db
    .prepare(
      `SELECT f.id,f.vertical,v.graph_json ${await baseQuery(db)}
    AND v.id=? AND f.slug=json_extract(v.graph_json,'$.slug') AND f.vertical=json_extract(v.graph_json,'$.vertical')`,
    )
    .bind(input.baseVersionId)
    .first<{ id: string; vertical: string; graph_json: string }>();
  const card = await db
    .prepare(
      `SELECT r.id,r.rates_json FROM rate_card_versions r JOIN rate_cards c ON c.id=r.rate_card_id
    WHERE c.workspace_id IS NULL AND r.status='published' AND (? IS NULL OR r.id=?)
      AND json_extract(r.rates_json,'$.slug')='greenput-default-electrical-us'
    ORDER BY r.version_number DESC,r.id LIMIT 1`,
    )
    .bind(template ?? null, template ?? null)
    .first<{ id: string; rates_json: string }>();
  if (!base || !card) return null;
  if (
    input.kind === 'service' &&
    (await db
      .prepare(
        'SELECT 1 FROM pricing_fsms WHERE workspace_id IS NULL AND slug=?',
      )
      .bind(input.slug)
      .first())
  )
    return null;
  const compiled = compileContribution(
    JSON.parse(base.graph_json) as Machine,
    JSON.parse(card.rates_json) as RateCard,
    input,
  );
  return compiled && { ...compiled, base, template: card.id };
}

type OperatorRequest = Parameters<typeof verifiedServiceOperator>[0];
export async function providerContributions(req: OperatorRequest, env: Env) {
  if (
    !req.user ||
    !req.workspaceId ||
    !(await verifiedServiceOperator(req, env))
  )
    return forbidden();
  const db = env.DB,
    workspace = req.workspaceId,
    actor = req.user;
  if (!(await installed(db)))
    return error('Shared proposal setup is pending.', 503);
  if (req.method === 'GET') {
    const services = await db
      .prepare(
        `SELECT f.slug,json_extract(v.graph_json,'$.name') AS name,v.id AS baseVersionId,
      v.version_number AS version ${await baseQuery(db)} ORDER BY f.slug`,
      )
      .all();
    return receipt({
      services: services.results,
      submissions: await list(db, workspace),
    });
  }
  if (req.method !== 'POST') return error('Method not allowed', 405);
  const parsed = submission.safeParse(await body(req, env));
  if (!parsed.success)
    return error('Check the proposal fields and fallback.', 400);
  const { action, proposal: input, expectedRevision } = parsed.data;
  const compiled = await candidate(db, input);
  if (!compiled) return invalid();
  if (action === 'preview')
    return receipt({ fixtures: compiled.fixtures, status: 'preview' });
  const id = newId(),
    revision = expectedRevision + 1;
  const saved = await db
    .prepare(
      `INSERT INTO vertical_service_proposals
    (id,workspace_id,submitted_by,slug,revision,base_version_id,template_id,proposal_json)
    SELECT ?,?,?,?,?,?,?,? WHERE EXISTS (${operatorSql})
      AND ?=COALESCE((SELECT MAX(revision) FROM vertical_service_proposals WHERE workspace_id=? AND slug=?),0)
      AND EXISTS (SELECT 1 ${await baseQuery(db)} AND v.id=?) ON CONFLICT DO NOTHING`,
    )
    .bind(
      id,
      workspace,
      actor.id,
      input.slug,
      revision,
      input.baseVersionId,
      compiled.template,
      JSON.stringify(input),
      workspace,
      actor.id,
      actor.role,
      expectedRevision,
      workspace,
      input.slug,
      input.baseVersionId,
    )
    .run();
  return saved.meta.changes === 1
    ? receipt({ status: 'submitted', id, revision })
    : conflict();
}

// Called only after requireAdmin, a fresh portal-bound passkey, a live
// business session, an existing admin record and the designated publisher.
export async function reviewContributions(
  req: OperatorRequest,
  env: Env,
  admin: string,
) {
  if (
    !req.workspaceId ||
    admin !== env.SERVICE_LIBRARY_ADMIN_ID ||
    !admin ||
    req.headers.has('authorization')
  )
    return forbidden();
  const db = env.DB,
    workspace = req.workspaceId;
  if (!(await installed(db)))
    return error('Shared proposal setup is pending.', 503);
  if (req.method === 'GET')
    return receipt({ submissions: await list(db, workspace, admin) });
  if (req.method !== 'POST') return error('Method not allowed', 405);
  const parsed = review.safeParse(await body(req, env));
  if (!parsed.success) return error('Review request invalid.', 400);
  const { action, id } = parsed.data;
  const row = await db
    .prepare(
      `SELECT p.* FROM vertical_service_proposals p WHERE p.id=? AND ${independent}`,
    )
    .bind(id, admin, workspace)
    .first<{
      proposal_json: string;
      template_id: string;
      fixtures_json: string | null;
      decision: string | null;
      published_version_id: string | null;
    }>();
  if (!row) return notFound('Proposal');
  if (parsed.data.action === 'rollback') {
    const releaseId = newId();
    const result = await db
      .prepare(
        `INSERT INTO vertical_service_releases
      (id,fsm_id,sequence,proposal_id,action,fsm_version_id,previous_version_id,actor_id)
      SELECT ?,l.fsm_id,l.sequence+1,p.id,'rollback',l.previous_version_id,l.fsm_version_id,?
      FROM vertical_service_releases l JOIN vertical_service_proposals p ON p.id=l.proposal_id
      WHERE l.id=? AND p.id=? AND l.action='publish' AND ${independent}
        AND l.sequence=(SELECT MAX(sequence) FROM vertical_service_releases WHERE fsm_id=l.fsm_id)
        AND (l.previous_version_id IS NULL OR EXISTS (SELECT 1 FROM pricing_fsm_versions
          WHERE id=l.previous_version_id AND fsm_id=l.fsm_id AND status='published'))`,
      )
      .bind(releaseId, admin, parsed.data.releaseId, id, admin, workspace)
      .run();
    return result.meta.changes === 1
      ? receipt({ id, status: 'rolled-back', releaseId })
      : conflict();
  }
  if (row.published_version_id) return conflict();
  const guard = `p.id=? AND ${latest} AND ${independent} AND p.published_version_id IS NULL`;
  if (action === 'decline') {
    const result = await db
      .prepare(
        `UPDATE vertical_service_proposals AS p SET decision='declined',decided_by=?,decided_at=datetime('now')
      WHERE ${guard} AND p.decision IS NULL`,
      )
      .bind(admin, id, admin, workspace)
      .run();
    return result.meta.changes === 1
      ? receipt({ id, status: 'declined' })
      : conflict();
  }
  const input = proposal.safeParse(JSON.parse(row.proposal_json));
  if (!input.success) return invalid();
  const compiled = await candidate(db, input.data, row.template_id);
  if (!compiled) return conflict();
  const fixtures = JSON.stringify(compiled.fixtures);
  if (action === 'simulate') {
    const result = await db
      .prepare(
        `UPDATE vertical_service_proposals AS p SET simulated_by=?,simulated_at=datetime('now'),fixtures_json=?
      WHERE ${guard} AND p.decision IS NULL`,
      )
      .bind(admin, fixtures, id, admin, workspace)
      .run();
    return result.meta.changes === 1
      ? receipt({ id, status: 'simulated', fixtures: compiled.fixtures })
      : conflict();
  }
  if (row.fixtures_json !== fixtures) return conflict();
  if (action === 'approve') {
    const result = await db
      .prepare(
        `UPDATE vertical_service_proposals AS p SET decision='approved',decided_by=?,decided_at=datetime('now')
      WHERE ${guard} AND p.decision IS NULL AND p.fixtures_json=? AND p.simulated_by=?`,
      )
      .bind(admin, id, admin, workspace, fixtures, admin)
      .run();
    return result.meta.changes === 1
      ? receipt({ id, status: 'approved' })
      : conflict();
  }
  if (row.decision !== 'approved') return conflict();
  const fresh = input.data.kind === 'service';
  const fsm = fresh ? newId() : compiled.base.id;
  const versionId = newId(),
    releaseId = newId();
  const machine = compiled.machine;
  const ready = `${guard} AND p.decision='approved' AND p.decided_by=? AND p.fixtures_json=?
    AND EXISTS (SELECT 1 ${await baseQuery(db)} AND v.id=p.base_version_id AND v.graph_json=?)`;
  const args = [
    id,
    admin,
    workspace,
    admin,
    fixtures,
    compiled.base.graph_json,
  ];
  // D1 commits the global row, immutable version, receipt and release together.
  // Never update current_version_id, rates, subscriptions or existing sessions.
  const statements = [];
  if (fresh)
    statements.push(
      db
        .prepare(
          `INSERT INTO pricing_fsms(id,slug,name,vertical)
    SELECT ?,?,?,? FROM vertical_service_proposals p WHERE ${ready} ON CONFLICT DO NOTHING`,
        )
        .bind(fsm, machine.slug, machine.name, machine.vertical, ...args),
    );
  statements.push(
    db
      .prepare(
        `INSERT INTO pricing_fsm_versions(id,fsm_id,version_number,graph_json,status,published_at)
      SELECT ?,?,n,json_set(?, '$.version',n),'published',datetime('now')
      FROM vertical_service_proposals p CROSS JOIN (SELECT COALESCE(MAX(version_number),0)+1 AS n FROM pricing_fsm_versions WHERE fsm_id=?)
      WHERE ${ready} AND EXISTS(SELECT 1 FROM pricing_fsms WHERE id=? AND workspace_id IS NULL)`,
      )
      .bind(versionId, fsm, JSON.stringify(machine), fsm, ...args, fsm),
    db
      .prepare(
        `UPDATE vertical_service_proposals SET published_version_id=?
      WHERE id=? AND EXISTS (SELECT 1 FROM pricing_fsm_versions WHERE id=?)`,
      )
      .bind(versionId, id, versionId),
    db
      .prepare(
        `INSERT INTO vertical_service_releases(id,fsm_id,sequence,proposal_id,action,fsm_version_id,previous_version_id,actor_id)
      SELECT ?,?,COALESCE((SELECT MAX(sequence) FROM vertical_service_releases WHERE fsm_id=?),0)+1,
      id,'publish',published_version_id,?,? FROM vertical_service_proposals WHERE id=? AND published_version_id=?`,
      )
      .bind(
        releaseId,
        fsm,
        fsm,
        fresh ? null : input.data.baseVersionId,
        admin,
        id,
        versionId,
      ),
  );
  const result = await db.batch(statements);
  return result.at(-1)?.meta.changes === 1
    ? receipt({ id, status: 'published', releaseId, versionId })
    : conflict();
}
