// Operational projects live in GreenPut. No git credentials, PRs or CI actions
// are involved. The host injects libs/pm's pure state graph, keeping the
// existing pm -> greenput package dependency acyclic.
import { json } from '@duganlabs/basenative/headers';
import { canAccessExperience, resolveExperience, TENANT_EXPERIENCES } from './experiences.js';
import { readTenantJson, TenantRequestError } from './tenant-request.js';
import { currentAssignment } from './delegation.js';

const UUID = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
const opaque = (id) => typeof id === 'string' && /^[a-zA-Z0-9_:-]{1,128}$/.test(id);
const current = `NOT EXISTS (SELECT 1 FROM business_project_cards later
  WHERE later.site_id=c.site_id AND later.project_id=c.project_id
    AND later.id=c.id AND later.version>c.version)`;
const fields = `c.id,c.title,c.status,c.priority,c.assignee,c.version,c.updated_at AS updatedAt`;
const writable = ['title', 'priority', 'assignee'];
const batchSize = 100;

// A household task has one owner for its entire lifetime. A later reassignment
// cannot repair an earlier foreign revision. The unique positive version key
// makes count = max a check for an unbroken history starting at version one.
// Return zero for a new task and no row for an inconsistent legacy history.
const householdVersion = (cardId) => `(SELECT count(*) FROM business_project_cards h
  WHERE h.site_id=p.site_id AND h.project_id=p.id AND h.id=${cardId}
  HAVING count(*)=coalesce(max(h.version),0)
    AND count(*) FILTER (WHERE typeof(h.version)<>'integer' OR h.updated_by IS NOT p.created_by
      OR (h.assignee IS NOT NULL AND h.assignee IS NOT p.created_by))=0)`;

function requireProject(condition, status = 403, message = 'forbidden') {
  if (!condition) throw new TenantRequestError(status, message);
}
const valid = (condition) => requireProject(condition, 400, 'invalid-request');
const found = (condition) => requireProject(condition, 404, 'not-found');
const conflict = (condition) => requireProject(condition, 409, 'revision-conflict');

function titleOf(value, limit) {
  valid(typeof value === 'string' && value.trim() && value.length <= limit && !/[\x00-\x1f<>]/.test(value));
  return value.trim();
}

function page(rows, key = 'id') {
  const items = rows.slice(0, batchSize);
  return { items, next: rows.length > batchSize ? items.at(-1)[key] : null };
}

export function createProjectStore(db, { canTransition, registry = TENANT_EXPERIENCES, clock = Date.now, household = false } = {}) {
  requireProject(db?.prepare && typeof canTransition === 'function', 503, 'projects-unavailable');

  // Each request receives a fresh tenant-scoped repository. Records from a
  // previous tenant cannot be fetched by knowing a card or project UUID.
  function forPrincipal(tenant, principal, hostname) {
    const resolved = resolveExperience(hostname, registry);
    found(resolved && resolved.tenant === tenant && tenant.capabilities.includes('projects')
      && resolved.route.publication === 'application');
    if (household) {
      found(tenant === TENANT_EXPERIENCES.theduganhouse && tenant.registration === 'owner-only'
        && tenant.capabilities.includes('household') && resolved.route.surface === 'app');
      requireProject(principal?.owner === true);
    } else {
      found(tenant.projectMode === 'business' && ['admin', 'projects'].includes(resolved.route.surface));
    }
    requireProject(opaque(principal?.subject) && canAccessExperience(tenant, hostname, principal));
    const { siteId } = tenant;
    const subject = principal.subject;
    const has = (role) => resolved.route.roles.includes(role) && principal.memberships.some((grant) =>
      grant?.active === true && grant.siteId === siteId && grant.role === role);
    const role = ['owner','admin','employee','contributor'].find(has);
    requireProject(role);
    const owner = role === 'owner';
    const manager = owner || role === 'admin';
    const primary = owner && principal.owner === true;
    async function authorize() {
      if (primary) return null;
      const grant = await currentAssignment(db, tenant, principal, role);
      requireProject(grant);
      return grant;
    }
    // A membership might be revoked while the request checks a card or
    // assignee. Recheck the same grant at the point D1 appends a revision.
    const live = primary ? '1' : `EXISTS (SELECT 1 FROM tenant_memberships m
      JOIN consumer_accounts a ON a.id=m.consumer_id
      WHERE m.site_id=? AND m.consumer_id=? AND m.source='assignment' AND m.role=?
        AND m.revoked_at IS NULL AND m.granted_at=? AND a.email_verified_at=?)`;
    const grantArgs = (grant) => grant ? [siteId,subject,role,grant.grantedAt,grant.verifiedAt] : [];
    const prepare = (sql, ...args) => db.prepare(sql).bind(siteId, ...args);
    const rows = async (...args) => (await prepare(...args).all()).results;
    const assigned = manager ? null : subject;
    const scope = household ? [subject] : [assigned, assigned];
    const projectAccess = household ? 'p.created_by=?' : `(? IS NULL OR EXISTS (
      SELECT 1 FROM business_project_cards c WHERE c.site_id=p.site_id AND c.project_id=p.id
        AND c.assignee=? AND ${current}))`;
    const cardAccess = household ? `EXISTS (SELECT 1 FROM business_projects p
      WHERE p.site_id=c.site_id AND p.id=c.project_id AND p.created_by=?
        AND ${householdVersion('c.id')}>0)` : '(? IS NULL OR c.assignee=?)';

    async function projects(after = '') {
      await authorize();
      valid(after === '' || UUID.test(after));
      return page(await rows(
        `SELECT p.id, p.title, p.created_at AS createdAt FROM business_projects p
         WHERE p.site_id=? AND p.id>? AND ${projectAccess}
         ORDER BY p.id LIMIT ?`,
        after, ...scope, batchSize + 1,
      ));
    }

    async function createProject({ title }) {
      requireProject(manager);
      const grant = await authorize();
      const project = { id: crypto.randomUUID(), title: titleOf(title, 120), createdAt: clock() };
      const result = await prepare(
        `INSERT INTO business_projects (site_id,id,title,created_at,created_by) SELECT ?,?,?,?,? WHERE ${live}`,
        project.id, project.title, project.createdAt, subject, ...grantArgs(grant),
      ).run();
      requireProject(result.meta.changes === 1);
      return project;
    }

    async function projectInfo(projectId) {
      await authorize();
      found(UUID.test(projectId));
      const project = await prepare(
        `SELECT p.id, p.title FROM business_projects p WHERE p.site_id=? AND p.id=? AND ${projectAccess}`,
        projectId, ...scope,
      ).first();
      found(project);
      return project;
    }

    async function cards(projectId, after = '') {
      valid(after === '' || UUID.test(after));
      const project = await projectInfo(projectId);
      return { project, ...page(await rows(
        `SELECT ${fields} FROM business_project_cards c
         WHERE c.site_id=? AND c.project_id=? AND c.id>? AND ${current}
           AND ${cardAccess} ORDER BY c.id LIMIT ?`,
        projectId, after, ...scope, batchSize + 1,
      )) };
    }

    async function history(projectId, id, after = 0) {
      requireProject(manager);
      await authorize();
      valid(Number.isSafeInteger(after) && after >= 0);
      found(UUID.test(projectId) && UUID.test(id));
      const revisions = await rows(
        `SELECT ${fields}, c.updated_by AS updatedBy FROM business_project_cards c
         WHERE c.site_id=? AND c.project_id=? AND c.id=? AND c.version>? AND ${cardAccess}
         ORDER BY c.version LIMIT ?`,
        projectId, id, after, ...scope, batchSize + 1,
      );
      // An empty later page is valid only for a visible household task.
      if (household && !revisions.length && after > 0) {
        found(await prepare(
          `SELECT 1 FROM business_project_cards c WHERE c.site_id=? AND c.project_id=? AND c.id=? AND ${cardAccess}`,
          projectId, id, ...scope,
        ).first());
      } else found(revisions.length || after > 0);
      return page(revisions, 'version');
    }

    async function writeCard(projectId, data, id = null) {
      const grant = await authorize();
      let before = { id: crypto.randomUUID(), status: 'idea', priority: 'P2', assignee: null, version: 0 };
      if (id === null) {
        requireProject(manager);
        valid(Object.keys(data).every((key) => writable.includes(key)));
        await projectInfo(projectId);
      } else {
        found(UUID.test(projectId) && UUID.test(id));
        before = await prepare(
          `SELECT ${fields} FROM business_project_cards c
           WHERE c.site_id=? AND c.project_id=? AND c.id=? AND ${current}
             AND ${cardAccess}`,
          projectId, id, ...scope,
        ).first();
        found(before);
        valid(Number.isSafeInteger(data.version) && Object.keys(data).length > 1);
        conflict(before.version === data.version && before.status !== 'done');
        if (!manager) {
          requireProject(Object.keys(data).every((key) => ['version', 'status'].includes(key))
            && ['in_progress', 'blocked', 'review'].includes(data.status));
        }
      }

      const { title = before.title, priority = before.priority,
        assignee = before.assignee, status = before.status } = data;
      const cleanTitle = titleOf(title, 160);
      valid(['P0', 'P1', 'P2', 'P3'].includes(priority));
      requireProject(canTransition(before.status, status), 422, 'invalid-move');
      if (status === 'done') requireProject(owner);
      if (assignee !== null) {
        valid(opaque(assignee));
        const self = assignee === subject;
        requireProject(self || (tenant.registration !== 'owner-only' && await prepare(
          `SELECT 1 FROM tenant_memberships m JOIN consumer_accounts a ON a.id=m.consumer_id
           WHERE m.site_id=? AND m.consumer_id=? AND m.revoked_at IS NULL
             AND m.source='assignment' AND m.granted_at<=?
             AND m.role IN ('owner','admin','employee','contributor') AND a.email_verified_at IS NOT NULL`,
          assignee, Date.now(),
        ).first()), 422, 'invalid-assignee');
      }

      const card = { id: before.id, title: cleanTitle, priority, status, assignee,
        version: before.version + 1, updatedAt: clock() };
      // Only one writer can append version N+1. A stale editor never wins by
      // blindly overwriting the other user's latest status or assignment.
      // Recheck the household owner and complete history in the same statement
      // as the append, including when this is the first task in the project.
      const append = household ? `EXISTS (SELECT 1 FROM business_projects p
        WHERE p.site_id=? AND p.id=? AND p.created_by=? AND ${householdVersion('?')}=?)` : live;
      const appendArgs = household ? [siteId, projectId, subject, card.id, before.version] : grantArgs(grant);
      const result = await prepare(
        `INSERT INTO business_project_cards
           (site_id, project_id, id, version, title, priority, status, assignee, updated_at, updated_by)
         SELECT ?,?,?,?,?,?,?,?,?,? WHERE ${append}
         ON CONFLICT(site_id,project_id,id,version) DO NOTHING`,
        projectId, card.id, card.version, card.title, priority, status, assignee, card.updatedAt, subject, ...appendArgs,
      ).run();
      if (!result.meta.changes) await authorize();
      conflict(result.meta.changes === 1);
      return card;
    }
    const canMove = (from, to) => canTransition(from, to) && (owner || to !== 'done')
      && (manager || ['in_progress', 'blocked', 'review'].includes(to));
    return { projects, createProject, cards, history, writeCard, canMove };
  }
  return { forPrincipal };
}

export async function projectRoutes(request, { tenant, principal, store }) {
  const url = new URL(request.url);
  if (url.pathname !== '/api/projects' && !url.pathname.startsWith('/api/projects/')) return null;
  try {
    requireProject(url.protocol === 'https:' && !url.port);
    requireProject(store?.forPrincipal, 503, 'projects-unavailable');
    const board = store.forPrincipal(tenant, principal, url.hostname);
    const match = /^\/api\/projects(?:\/([^/]+)\/cards(?:\/([^/]+)(\/history)?)?)?$/.exec(url.pathname);
    found(match);
    const [, projectId, cardId, history] = match;
    const read = request.method === 'GET';
    requireProject(read ? !cardId || history : request.method === (cardId ? 'PATCH' : 'POST') && !history,
      405, 'method-not-allowed');
    const params = [...url.searchParams.keys()];
    valid(!params.length || (read && params.length === 1 && params[0] === 'after'));
    if (read) {
      const after = url.searchParams.get('after') ?? '';
      const data = history ? await board.history(projectId, cardId, Number(after))
        : projectId ? await board.cards(projectId, after) : await board.projects(after);
      return json({ ok: true, [history ? 'history' : projectId ? 'cards' : 'projects']: data.items, next: data.next });
    }
    if (!projectId) {
      const project = await board.createProject(await readTenantJson(request, ['title']));
      return json({ ok: true, project }, 201);
    }
    const data = await readTenantJson(request, cardId ? [...writable, 'status', 'version'] : writable);
    const card = await board.writeCard(projectId, data, cardId);
    return json({ ok: true, card }, cardId ? 200 : 201);
  } catch (error) {
    if (error instanceof TenantRequestError) return json({ ok: false, error: error.message }, error.status);
    return json({ ok: false, error: 'projects-unavailable' }, 503);
  }
}
