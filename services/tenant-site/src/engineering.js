// Read-only projection of repository work. The caller authenticates the
// primary owner and scopes boards before this adapter sees any query string.
import { htmlHeaders, json, withBrand } from '@duganlabs/basenative';
import { bnProjectBoard, projectBoardPage } from '@duganlabs/basenative/project-board';
import { resolveExperiencePrincipal } from '@duganlabs/greenput/invitations';
import { TENANT_EXPERIENCES, canAccessExperience, resolveExperience } from '@duganlabs/greenput/experiences';
import { COLUMNS, acProgress } from '@duganlabs/pm/model';
import { buildPortfolio, priorityRank } from '@duganlabs/pm/portfolio';
import { engineeringBoardsFor } from './private-hosts.js';
import { fontResponse } from './font-response.js';
import { comparePmMirror } from './pm-mirror.js';

const operations = { href: '/operations', label: 'Studio operations' };
const context = 'Engineering · Read only';
const boardUrl = (app) => '/projects?board=' + encodeURIComponent(app);
const projectUrl = (app, key, id) =>
  (app ? boardUrl(app) + '&' : '/projects?') + key + '=' + encodeURIComponent(id);
export const portfolioTaskUrl = (app, id) => projectUrl(app, 'task', id);
const summary = (parts) => parts.filter(Boolean).join(' · ');
const taskCount = (count, type) => count + ' ' + type + (count === 1 ? ' task' : ' tasks');
const taskStatus = {
  proposed: 'Proposed',
  idea: 'Idea',
  accepted: 'Ready',
  in_progress: 'In progress',
  blocked: 'Blocked',
  review: 'In review',
  done: 'Done',
  dropped: 'Dropped',
};

function portfolio(boards, showOperations) {
  const { apps } = buildPortfolio({ apps: boards, own: 'duganlabs' });
  const items = apps.map(({ name, app, columns, openPriority, error }) => {
    if (error) return { title: name, detail: 'Board unavailable' };
    const open = COLUMNS.reduce((n, [label]) => n + (label === 'Done' ? 0 : columns[label]), 0);
    return {
      title: name,
      href: boardUrl(app),
      detail: summary([taskCount(open, 'open'), taskCount(columns.Done, 'closed'), openPriority]),
    };
  });
  const sidebarGroups = ['blocked', 'review']
    .map((status) => ({
      title: taskStatus[status],
      items: apps.flatMap(({ app, name, work }) =>
        work
          .filter((card) => card.status === status)
          .map((card) => ({
            title: card.title,
            detail: summary([name, card.id, card.priority]),
            href: portfolioTaskUrl(app, card.id),
          })),
      ),
    }))
    .filter((group) => group.items.length);
  return {
    title: 'Engineering portfolio',
    context,
    links: showOperations ? [operations] : [],
    ...bnProjectBoard({ readOnly: true, groups: [{ title: 'Product boards', items }], sidebarGroups }),
  };
}

function acceptance(brief) {
  const { done, total } = acProgress(brief);
  return total ? done + ' of ' + total + ' criteria met' : 'No checklist recorded';
}

function requirements(brief) {
  const section = (name) => brief.sections.find((s) => s.name === name)?.text;
  const criteria = section('Acceptance criteria') ?? '';
  return [
    {
      title: 'Brief overview',
      items: ['Users', 'Outcome', 'Scope', 'Metrics']
        .flatMap((title) => (section(title) ?? '').split(/(?=^### )/m).map((part) => {
          const heading = /^### (.+)\n/.exec(part);
          return { title: summary([title, heading?.[1]]), detail: part.slice(heading?.[0].length ?? 0).trim() };
        }))
        .filter((item) => item.detail),
      empty: 'No overview recorded.',
    },
    {
      title: 'Acceptance criteria',
      items: Array.from(criteria.matchAll(/^- \[([ x])\] (.+)$/gm), ([, checked, detail]) => ({
        title: checked === 'x' ? 'Met' : 'Pending',
        detail,
      })),
      empty: criteria || 'No criteria recorded.',
    },
  ];
}

// PM metadata is parsed from Markdown as strings. Reject the entire snapshot
// before adding any links, so a bad row cannot leave a partial set of edges.
function validRecords(items, pattern) {
  return Array.isArray(items) && items.every(item => typeof item?.id === 'string' && pattern.test(item.id)
    && typeof item.title === 'string' && item.title.trim()
    && typeof item.status === 'string' && Object.hasOwn(taskStatus, item.status)
    && item.props && typeof item.props === 'object' && !Array.isArray(item.props)
    && Object.values(item.props).every(value => typeof value === 'string'))
    && new Set(items.map(item => item.id)).size === items.length;
}

function hasSnapshot({ app, pm }) {
  return pm?.app === app && validRecords(pm.project?.backlog, /^T\d+$/) && validRecords(pm.briefs, /^F\d+$/)
    && pm.briefs.every(brief => Array.isArray(brief.sections)
      && brief.sections.every(section => typeof section?.name === 'string' && typeof section.text === 'string'));
}

// Both Studio and Projects must agree that a board and each linked ID
// identify exactly one record. The caller supplies the authorized scope.
export function checkedBoards(boards) {
  if (!Array.isArray(boards)) return [];
  const counts = new Map();
  for (const board of boards) {
    if (board?.app) counts.set(board.app, (counts.get(board.app) ?? 0) + 1);
  }
  // Count duplicates first. A missing descriptor cannot make another
  // snapshot with the same product key unambiguous.
  return boards.filter(board => {
    const { app, content } = board ?? {};
    return typeof app === 'string' && /^[a-z0-9-]+$/.test(app)
      && typeof content?.name === 'string' && content.name.trim()
      && typeof content.domain === 'string' && content.domain.trim()
      && (!Object.hasOwn(TENANT_EXPERIENCES, app) || TENANT_EXPERIENCES[app].domain === content.domain);
  }).map(board => counts.get(board.app) === 1 && hasSnapshot(board) ? board : { ...board, pm: null });
}

// A repository reference is plain text. The Worker cannot attest to a
// deployed branch, fetch the file or infer a public URL from PM metadata.
function verificationDocument(path) {
  if (typeof path !== 'string' || path.length > 180) return;
  if (/^docs\/(architecture|design-system|greenput)\/[a-z0-9]+(?:-[a-z0-9]+)*\.md$/.test(path)
      || path === 'apps/basenative-framework/workspace/docs/api/components.md') return path;
}

// Only the supplied snapshots participate. An explicit app/id (also written
// "app id" in old briefs) must match that app. A bare ID keeps its local
// meaning first. Only task IDs can fall back to a unique portfolio match.
function dependencyIndex(boards, organization) {
  const byId = new Map();
  const records = new Map();
  const epics = new Map();
  for (const { app, content, pm } of boards) {
    if (!pm) continue;
    const briefs = new Map(pm.briefs.map(brief => [brief.id, brief]));
    for (const item of [...pm.project.backlog, ...pm.briefs]) {
      const { id, props } = item;
      const task = id.startsWith('T');
      const priority = props.priority ?? briefs.get(props.brief)?.props.priority;
      const row = {
        title: item.title,
        detail: summary([organization && content.name, id, taskStatus[item.status], priority, props.epic, props.brief]),
        href: projectUrl(organization && app, task ? 'task' : 'brief', id),
      };
      const node = { app, row, dependencies: [], reverse: [] };
      records.set(item, node);
      if (!byId.has(id)) byId.set(id, []);
      byId.get(id).push(node);
      // Epic membership is explicit. Never load a second, unscoped PM source.
      if (organization && /^E\d+$/.test(props.epic)) {
        if (!epics.has(props.epic)) epics.set(props.epic, {
          row: { title: 'Epic ' + props.epic, href: '/projects?epic=' + props.epic },
          members: [], reverse: [],
        });
        epics.get(props.epic).members.push(row);
      }
    }
  }
  function resolve(app, ref) {
    if (epics.has(ref)) return epics.get(ref);
    const parts = /^(?:([a-z0-9-]+)[/ ])?([TF]\d+)$/.exec(ref);
    if (!parts) return null;
    const [, owner, id] = parts;
    const matches = byId.get(id) ?? [];
    const local = matches.filter(node => node.app === (owner ?? app));
    if (owner || local.length) return local.length === 1 ? local[0] : null;
    return organization && id.startsWith('T') && matches.length === 1 ? matches[0] : null;
  }
  for (const [item, node] of records) {
    const refs = [item.props.after, item.props.depends_on].filter(Boolean)
      .flatMap(list => list.split(',').map(value => value.trim()).filter(Boolean));
    const seen = new Set();
    for (const ref of new Set(refs)) {
      const target = resolve(node.app, ref);
      if (!target || target === node) node.dependencies.push({ title: ref });
      else if (!seen.has(target)) {
        seen.add(target);
        node.dependencies.push(target.row);
        target.reverse.push(node.row);
      }
    }
  }
  return { records, epics };
}

function relations(scope, organization, item) {
  const index = dependencyIndex(scope, organization);
  const node = index.records.get(item);
  const epic = index.epics.get(item.props.epic);
  const kind = item.id.startsWith('T') ? 'task' : 'brief';
  return {
    epic: epic ? [epic.row] : [],
    groups: [
      { title: 'Dependencies', items: node.dependencies, empty: 'No dependencies recorded.' },
      { title: 'Depends on this ' + kind, items: node.reverse, empty: 'No direct references recorded.' },
    ],
  };
}

function epicView(boards, id) {
  const epic = dependencyIndex(boards, true).epics.get(id);
  if (!epic) return null;
  return {
    title: epic.row.title, context,
    links: [{ label: 'Portfolio', href: '/projects' }],
    ...bnProjectBoard({ readOnly: true, groups: [
      { title: 'Tasks and briefs', items: epic.members },
      { title: 'Depends on this epic', items: epic.reverse, empty: 'No direct references recorded.' },
    ] }),
  };
}

function product(board, organization, query, scope, showOperations) {
  const { app, content, pm, mount = '' } = board;
  const base = organization ? boardUrl(app) : '/projects';
  const link = (name, id) => projectUrl(organization && app, name, id);
  const path = 'https://private.' + content.domain + mount + '/pm' + (app === 'duganlabs' ? '/duganlabs' : '');
  const briefs = new Map(pm.briefs.map((brief) => [brief.id, brief]));
  const tasks = new Map(pm.project.backlog.map((task) => [task.id, task]));
  const priority = (card) => card.props.priority ?? briefs.get(card.props.brief)?.props.priority;
  const sort = (a, b) => priorityRank(priority(a)) - priorityRank(priority(b)) || a.id.localeCompare(b.id);
  const taskRow = (card) => ({
    title: card.title,
    href: link('task', card.id),
    detail: summary([card.id, taskStatus[card.status], priority(card), card.props.epic, card.props.brief]),
  });
  const briefRow = (brief) => ({
    title: brief.title,
    href: link('brief', brief.id),
    detail: summary([brief.id, taskStatus[brief.status], brief.props.priority, acceptance(brief)]),
  });
  // Only a valid roadmap in this board may turn a task reference into a link.
  const roadmap = validRecords(pm.product?.roadmap, /^R\d+$/) ? pm.product.roadmap : null;
  const view = query.get('view');
  let title = content.name + ' projects';
  let groups;
  if (query.has('task')) {
    const card = tasks.get(query.get('task'));
    if (!card) return null;
    const { props } = card;
    const brief = briefs.get(props.brief);
    const milestone = roadmap?.find(item => item.id === props.roadmap);
    title = content.name + ' · ' + card.id;
    const refs = relations(scope, organization, card);
    groups = [
      {
        title: 'Task details',
        items: [
          { title: card.title, detail: taskRow(card).detail },
          ...(brief ? [briefRow(brief)] : []),
          ...(milestone ? [{ title: milestone.title, detail: 'Roadmap · ' + milestone.id,
            href: link('view', 'roadmap') + '#' + milestone.id }] : []),
          ...refs.epic,
          ...[
            ['Scope', props.scope_note?.trim()],
            ['Verification', props.verify],
            ['Verification document', verificationDocument(props.doc)],
            ['Blocked by', props.blocked_by],
            ['Gate', props.gated_by],
            ['Pull requests', summary([props.pr, props.prs])],
          ]
            .filter(([, detail]) => detail)
            .map(([title, detail]) => ({ title, detail })),
        ],
      },
      ...refs.groups,
    ];
  } else if (query.has('brief')) {
    const brief = briefs.get(query.get('brief'));
    if (!brief) return null;
    title = content.name + ' · ' + brief.id;
    const refs = relations(scope, organization, brief);
    groups = [
      {
        title: brief.title,
        items: [
          {
            title: acceptance(brief),
            detail: summary([
              taskStatus[brief.status],
              brief.props.priority,
              brief.props.epic,
              brief.props.prs,
            ]),
          },
          ...refs.epic,
        ],
      },
      ...requirements(brief),
      ...refs.groups,
      {
        title: 'Related tasks',
        items: pm.project.backlog
          .filter((task) => task.props.brief === brief.id)
          .sort(sort)
          .map(taskRow),
        empty: 'No tasks linked.',
      },
    ];
  } else if (view === 'briefs') {
    groups = [{ title: 'Briefs', items: pm.briefs.map(briefRow), empty: 'No briefs recorded.' }];
  } else if (view === 'roadmap') {
    // A partial roadmap cannot invalidate the independent task snapshot.
    groups = roadmap ? roadmap.map((item) => ({
      target: item.id,
      title: item.id + ' · ' + item.title,
      items: [
        {
          title: summary([taskStatus[item.status], item.props.horizon]) || 'Roadmap item',
          detail: item.props.why,
        },
        ...pm.project.backlog
          .filter((task) => task.props.roadmap === item.id)
          .sort(sort)
          .map(taskRow),
      ],
    })) : [{ title: 'Roadmap', items: [], empty: 'Roadmap unavailable.' }];
    if (!groups.length) groups.push({ title: 'Roadmap', items: [], empty: 'No roadmap items recorded.' });
  } else {
    const closed = view === 'closed';
    groups = COLUMNS.filter(([label]) => (label === 'Done') === closed)
      .map(([label, states]) => ({
        title: closed ? 'Closed tasks' : label,
        items: pm.project.backlog
          .filter((card) => states.includes(card.status))
          .sort(sort)
          .map(taskRow),
      }))
      .filter((group) => group.items.length);
    if (!groups.length)
      groups.push({
        title: closed ? 'Closed tasks' : 'Open tasks',
        items: [],
        empty: closed ? 'No tasks have been closed.' : 'All tasks are closed.',
      });
  }
  const sidebarGroups = [
    {
      title: 'Project details',
      items: [
        {
          title: 'Original board',
          href: path,
          detail: 'Open the protected PM workflow and complete history.',
        },
      ],
    },
  ];
  const links = organization ? [{ label: 'Portfolio', href: '/projects' }] : [];
  if (organization && showOperations && query.has('task')) links.push(operations);
  if (view || query.has('task') || query.has('brief')) links.push({ label: 'Open tasks', href: base });
  for (const [key, label] of [
    ['closed', 'Closed tasks'],
    ['briefs', 'Briefs'],
    ['roadmap', 'Roadmap'],
  ]) {
    if (view !== key) links.push({ label, href: link('view', key) });
  }
  return { title, context, links, ...bnProjectBoard({ readOnly: true, groups, sidebarGroups }) };
}

export function engineeringProjects(boards, url, { showOperations = false } = {}) {
  if (!Array.isArray(boards)) return null;
  const organization = url.origin === 'https://admin.duganlabs.com';
  const query = url.searchParams;
  // Scope before validating. Keep an unavailable tile, never substitute a
  // different product for a missing or malformed local board.
  const scope = checkedBoards(organization ? boards : boards.slice(0, 1));
  if (organization && !query.size) return portfolio(scope, showOperations);
  if (organization && query.size === 1 && query.has('epic')) return epicView(scope, query.get('epic'));
  const board = organization ? scope.find((entry) => entry.app === query.get('board')) : scope[0];
  if (!board?.pm || (!organization && url.origin !== 'https://admin.' + board.content.domain)) return null;
  if (organization ? query.getAll('board').length !== 1 || query.size > 2 : query.size > 1) return null;
  for (const key of query.keys()) {
    if (organization && key === 'board') continue;
    if (!['task', 'brief', 'view'].includes(key)) return null;
  }
  if (query.has('view') && !['closed', 'briefs', 'roadmap'].includes(query.get('view'))) return null;
  return product(board, organization, query, scope, showOperations);
}

const fail = (status, error) => json({ error }, status);

// This is a projection of repository work, never a project write endpoint.
// Keep business projects and all other admin surfaces in their own handlers.
export async function engineeringRoute(request, env, { store, nonce }) {
  if (env.GREENPUT_ENGINEERING_ENABLED !== 'true' || env.ALLOW_PREVIEW_HOST === 'true') return null;
  const url = new URL(request.url);
  const match = resolveExperience(url.hostname);
  if (match?.route.surface !== 'admin' || match.tenant.projectMode !== 'engineering' ||
      url.origin !== 'https://admin.' + match.tenant.domain) return null;
  if (url.pathname !== '/projects') return fontResponse(request);
  if (!['GET', 'HEAD'].includes(request.method)) return fail(405, 'read-only');
  const { tenant } = match;
  try {
    const principal = await resolveExperiencePrincipal(request, tenant, {
      ownerEnv: env, ownerSubject: env.GREENPUT_OWNER_ID,
    });
    const boards = engineeringBoardsFor(tenant, principal, env.GREENPUT_OWNER_ID);
    if (!boards || !canAccessExperience(tenant, url.hostname, principal)) return fail(403, 'owner-required');
    if (!env.DB?.prepare || !store?.getActiveByHostname) return fail(503, 'unavailable');
    const entry = await store.getActiveByHostname(tenant.domain);
    if (entry?.hostname !== tenant.domain || entry.role !== 'public_apex' ||
        entry.canonicalOrigin !== 'https://' + tenant.domain || entry.config?.status !== 'published' ||
        entry.config.manifest?.siteId !== tenant.siteId || (entry.slug ?? tenant.siteId) !== tenant.siteId ||
        (entry.config.slug ?? tenant.siteId) !== tenant.siteId) return fail(404, 'unknown-site');
    const view = engineeringProjects(boards, url, { showOperations: env.STUDIO_OPERATIONS_ENABLED === 'true' });
    if (!view) return fail(404, 'not-found');
    if (tenant.siteId === 'duganlabs' && !url.search && request.method === 'GET'
        && env.GREENPUT_PM_MIRROR_ENABLED === 'true') {
      // Compare only. This flag is absent from production configuration.
      // Legacy Git remains authoritative, even if the local comparison is unavailable.
      let status = 'unavailable';
      try {
        const mirror = await comparePmMirror(env.DB, { tenant, entry, principal,
          ownerId: env.GREENPUT_OWNER_ID, boards });
        status = mirror.state === 'matching' ? 'matches Git · ' + mirror.sourceSha.slice(0,8)
          : mirror.state;
      } catch { /* retain the verified Git board, explicitly label the mirror unavailable */ }
      view.context += ' · D1 mirror ' + status;
    }
    const { brand, siteName } = entry.config.manifest;
    const branded = withBrand({ brand, name: siteName, domain: tenant.domain });
    const body = request.method === 'HEAD' ? null : projectBoardPage(branded, { ...view, nonce });
    return new Response(body, { headers: htmlHeaders(nonce, { allowScript: true, allowFonts: true, extra: {
      'cache-control': 'private, no-store, no-transform',
      'referrer-policy': 'same-origin', 'x-robots-tag': 'noindex, nofollow, noarchive',
    } }) });
  } catch {
    return fail(503, 'unavailable');
  }
}
