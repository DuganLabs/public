import { IRequest, Router } from 'itty-router';
import type { Env } from '../env';
import { forbidden, newId } from '../lib/response';
import { appOrigin } from '../lib/origins';
import type { SessionRequest } from '../middleware/auth';
import { brandingApproval, qaOwnerCondition } from '../middleware/billing-gate';
import { requireRole } from '../middleware/rbac';
import { entity } from '../lib/serialize';
import {
  DEFAULT_BRAND_ACCENT_COLOR,
  DEFAULT_BRAND_PRIMARY_COLOR,
  DEFAULT_BRAND_SECONDARY_COLOR,
  WIRE_BRANDING,
} from '@greenput/shared/models';
import { validate } from '../middleware/validate';
import {
  UpdateBrandingSchema,
  type UpdateBrandingInput,
} from '@greenput/shared/validators';

export const brandingRouter = Router({ base: '/api/branding' });

// GET /api/branding
brandingRouter.get('/', async (req: IRequest, env: Env) => {
  const workspaceId = (req as Record<string, unknown>).workspaceId as string;

  let branding = await env.DB.prepare(
    'SELECT * FROM branding WHERE workspace_id = ?',
  )
    .bind(workspaceId)
    .first<Record<string, unknown>>();

  if (!branding) {
    // Return defaults when no branding row exists yet
    branding = {
      id: null,
      workspace_id: workspaceId,
      logo_url: null,
      favicon_url: null,
      primary_color: DEFAULT_BRAND_PRIMARY_COLOR,
      secondary_color: DEFAULT_BRAND_SECONDARY_COLOR,
      accent_color: DEFAULT_BRAND_ACCENT_COLOR,
      font_family: 'system-ui',
      custom_domain: null,
      email_footer: '',
      updated_at: null,
    };
  }

  return brandingResponse(branding);
});

function brandingResponse(row: Record<string, unknown>): Response {
  const response = entity(WIRE_BRANDING, row);
  response.headers.set('Cache-Control', 'private, no-store');
  return response;
}

const fields = {
  logoUrl: 'logo_url',
  faviconUrl: 'favicon_url',
  primaryColor: 'primary_color',
  secondaryColor: 'secondary_color',
  accentColor: 'accent_color',
  fontFamily: 'font_family',
  customDomain: 'custom_domain',
  emailFooter: 'email_footer',
} satisfies Record<keyof UpdateBrandingInput, string>;

// PATCH /api/branding affects the public workspace site. Match the workspace
// editor's role gate and recheck the current role inside the audited write.
brandingRouter.patch<IRequest, [Env]>(
  '/',
  requireRole('admin'),
  validate(UpdateBrandingSchema),
  async (req: IRequest, env: Env) => {
    const { workspaceId, user, validatedBody } =
      req as unknown as SessionRequest & {
        validatedBody: UpdateBrandingInput;
      };
    const origin = req.headers.get('origin');
    const allowedOrigin =
      env.ENVIRONMENT === 'staging'
        ? 'https://app.greenput.site'
        : appOrigin(env);
    if (
      !workspaceId ||
      !user?.id ||
      user.workspaceId !== workspaceId ||
      req.headers.has('authorization') ||
      !origin ||
      origin !== allowedOrigin
    )
      return forbidden();

    // Only fixed column names reach SQL. Omitted fields keep their prior
    // values on update and use schema defaults on first save.
    const keys = (Object.keys(fields) as (keyof typeof fields)[]).filter(
      (key) => validatedBody[key] !== undefined,
    );
    const qa = brandingApproval(req as unknown as Request);
    if (
      qa &&
      keys.some(
        (key) =>
          ![
            'primaryColor',
            'secondaryColor',
            'accentColor',
            'fontFamily',
            'emailFooter',
          ].includes(key),
      )
    )
      return forbidden();
    const columns = keys.map((key) => fields[key]);
    const now = new Date().toISOString();
    const operator = `FROM users WHERE workspace_id=? AND id=? AND role=?
      AND role IN ('owner','admin') ${qa ? qaOwnerCondition : ''}`;
    const actor = [
      workspaceId,
      user.id,
      user.role,
      ...(qa ? [qa.slug, qa.expiresAt] : []),
    ];
    const meta = qa
      ? JSON.stringify({
          scope: 'internal-qa-branding',
          approvalId: qa.approvalId,
          expiresAt: qa.expiresAt,
        })
      : null;
    const [write] = await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO branding (id, workspace_id, updated_at, ${columns.join(', ')})
         SELECT ?, workspace_id, ?, ${columns.map(() => '?').join(', ')} ${operator}
         ON CONFLICT(workspace_id) DO UPDATE SET updated_at=excluded.updated_at,
           ${columns.map((col) => `${col}=excluded.${col}`).join(', ')}`,
      ).bind(newId(), now, ...keys.map((key) => validatedBody[key]), ...actor),
      env.DB.prepare(
        `INSERT INTO activity_log (id, workspace_id, user_id, entity_type, entity_id, action, created_at,meta)
         SELECT ?, workspace_id, id, 'branding', workspace_id, 'updated', ?, ? ${operator}`,
      ).bind(newId(), now, meta, ...actor),
    ]);
    if (write.meta.changes !== 1) return forbidden();
    const updated = await env.DB.prepare(
      'SELECT * FROM branding WHERE workspace_id = ?',
    )
      .bind(workspaceId)
      .first<Record<string, unknown>>();
    return updated ? brandingResponse(updated) : forbidden();
  },
);
