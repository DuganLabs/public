import { withBrand, htmlHeaders, baseSecurityHeaders } from '@duganlabs/basenative';
import { projectBoardPage } from '@duganlabs/basenative/project-board';
import { readBoundedText, TenantRequestError } from './tenant-request.js';
import { singleCookie, UUID } from './portal-session.js';

const headers = {
  'cache-control': 'private, no-store, no-transform', 'referrer-policy': 'same-origin',
  'x-robots-tag': 'noindex, nofollow, noarchive',
};
const formCookie = '__Host-project-form';
const settings = '; HttpOnly; Secure; SameSite=Strict; Path=/';
const labels = {
  idea: 'Idea', proposed: 'Proposed', accepted: 'Ready', in_progress: 'In progress',
  blocked: 'Blocked', review: 'In review', done: 'Done', dropped: 'Dropped',
};
const priorities = ['Urgent', 'High', 'Normal', 'Low'].map((label, index) => ({ value: 'P' + index, label }));
const assignees = [{ value: 'none', label: 'Unassigned' }, { value: 'self', label: 'Me' }];
const notices = new Map([['project', 'Project created.'], ['add', 'Task added.'], ['edit', 'Changes saved.']]);
const boardLink = (id) => '/projects?project=' + id;
const date = new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' });
const timestamp = (value) => date.format(value) + ' UTC';

function validate(ok, status = 400) {
  if (!ok) throw new TenantRequestError(status, 'invalid-request');
}

async function readForm(request, token, projectId) {
  validate(request.headers.get('origin') === new URL(request.url).origin, 403);
  validate(request.headers.get('content-type')?.split(';')[0] === 'application/x-www-form-urlencoded', 415);
  const form = new URLSearchParams(await readBoundedText(request, 4096));
  validate(token && form.get('token') === token, 403);
  const command = form.get('command');
  validate(projectId ? command === 'add' || command === 'edit' : command === 'project');
  const allowed = ['command', 'token', 'title'];
  if (projectId) allowed.push('assignee', 'priority');
  if (command === 'edit') allowed.push('id', 'version', 'status');
  validate([...form.keys()].length === allowed.length && allowed.every((key) => form.getAll(key).length === 1));
  if (command === 'edit') validate(UUID.test(form.get('id')) && /^[1-9]\d*$/.test(form.get('version')));
  return Object.fromEntries(form);
}

// Native forms and the JSON endpoints invoke the same authorized repository.
// Identity, assignment scope and the next lifecycle state are checked there.
async function apply(board, projectId, subject, input) {
  if (input.command === 'project') return (await board.createProject({ title: input.title })).id;
  const task = { title: input.title, priority: input.priority };
  if (input.assignee === 'self') task.assignee = subject;
  else if (input.assignee === 'none') task.assignee = null;
  else validate(input.command === 'edit' && input.assignee === 'keep');
  if (input.command === 'edit') {
    task.version = Number(input.version);
    task.status = input.status;
  }
  await board.writeCard(projectId, task, input.id);
  return projectId;
}

async function view(board, projectId, taskId, after, subject) {
  if (!projectId) {
    const { items, next } = await board.projects(after);
    return {
      title: 'Projects', action: '/projects',
      projects: items.map((item) => ({
        title: item.title, detail: timestamp(item.createdAt), href: boardLink(item.id),
      })),
      nextHref: next && '/projects?after=' + next,
    };
  }
  const action = boardLink(projectId);
  if (taskId) {
    const { items, next } = await board.history(projectId, taskId, Number(after));
    validate(items.length, 404);
    return {
      title: items.at(-1).title, backHref: action,
      history: items.map((row) => ({
        title: row.version + ' · ' + row.title,
        detail: labels[row.status] + ' · ' + priorities[Number(row.priority[1])].label + ' · ' + timestamp(row.updatedAt),
      })),
      nextHref: next && action + '&task=' + taskId + '&after=' + next,
    };
  }
  const { project, items, next } = await board.cards(projectId, after);
  const tasks = items.sort((a, b) => a.priority.localeCompare(b.priority) || a.title.localeCompare(b.title));
  const groups = Object.entries(labels).map(([status, title]) => ({
    title,
    items: tasks.filter((task) => task.status === status).map((task) => {
      const assignment = !task.assignee ? 'none' : task.assignee === subject ? 'self' : 'keep';
      return {
        ...task, assignment, historyHref: action + '&task=' + task.id,
        detail: priorities[Number(task.priority[1])].label + ' · ' +
          (assignment === 'self' ? 'Me' : assignment === 'keep' ? 'Team member' : 'Unassigned'),
        assignees: assignment === 'keep' ? [...assignees, { value: 'keep', label: 'Current team member' }] : assignees,
        moves: status === 'done' ? [] : Object.entries(labels)
          .filter(([to]) => board.canMove(status, to)).map(([value, label]) => ({ value, label })),
      };
    }),
  })).filter((group) => group.items.length);
  return { title: project.title, action, groups, priorities, assignees, nextHref: next && action + '&after=' + next };
}

export async function projectPage(request, { tenant, principal, store, manifest, nonce, household = false, renewals = false }) {
  const url = new URL(request.url);
  const projectId = url.searchParams.get('project');
  const taskId = url.searchParams.get('task');
  const after = url.searchParams.get('after') ?? '';
  const supplied = singleCookie(request, formCookie);
  const existing = /^[a-f0-9]{32}$/.test(supplied) ? supplied : null;
  const token = existing ?? crypto.randomUUID().replaceAll('-', '');
  const links = [];
  if (household && renewals && url.origin === 'https://app.theduganhouse.com') {
    links.unshift({ href: '/renewals', label: 'Renewals' });
  }
  if (projectId) links.push({ href: '/projects', label: 'All projects' });
  let status = 200, error, invalid, state;
  try {
    const origin = household ? 'https://app.theduganhouse.com' : 'https://admin.' + tenant.domain;
    validate(url.origin === origin && url.pathname === '/projects', 404);
    validate((projectId === null || UUID.test(projectId)) && (!taskId || (projectId && UUID.test(taskId))));
    const board = store.forPrincipal(tenant, principal, url.hostname);
    if (request.method === 'POST') {
      validate(!taskId);
      const input = await readForm(request, existing, projectId);
      try {
        const id = await apply(board, projectId, principal.subject, input);
        return new Response(null, { status: 303, headers: {
          ...baseSecurityHeaders(), ...headers, location: boardLink(id),
          'set-cookie': '__Host-project-result=' + input.command + '; Max-Age=30' + settings,
        } });
      } catch (cause) {
        if (!(cause instanceof TenantRequestError) || ![400, 409, 422].includes(cause.status)) throw cause;
        status = cause.status;
        if (status === 400) {
          error = 'Enter a name in plain text without angle brackets.';
          invalid = input;
        } else {
          error = status === 409 ? 'This task changed. Review the latest version before saving again.'
            : 'Check the assignment and choose an available status.';
        }
      }
    } else validate(['GET', 'HEAD'].includes(request.method), 405);
    state = await view(board, projectId, taskId, after, principal.subject);
  } catch (cause) {
    status = cause instanceof TenantRequestError ? cause.status : 503;
    error = status === 503 ? 'Projects are temporarily unavailable. Try again later.'
      : 'We could not open this project. Reload the project list and check your access.';
  }
  const result = singleCookie(request, '__Host-project-result');
  const brand = withBrand({brand: manifest.brand, name: manifest.siteName, domain: tenant.domain});
  const body = projectBoardPage(brand, {
    title: household && !projectId ? 'Maintenance projects' : state?.title || 'Projects',
    household, nonce, links, context: household ? 'Household · Owner only' : 'Projects · ' + tenant.domain,
    error, notice: notices.get(result), state: state && { ...state, token, invalid },
  });
  const outgoing = new Headers(htmlHeaders(nonce, { allowScript: true, allowFonts: true, extra: headers }));
  if (!existing && state) outgoing.append('set-cookie', formCookie + '=' + token + settings);
  if (result) outgoing.append('set-cookie', '__Host-project-result=; Max-Age=0' + settings);
  return new Response(request.method === 'HEAD' ? null : body, { status, headers: outgoing });
}
