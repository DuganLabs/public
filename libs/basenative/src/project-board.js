// Reusable native project picker and task/revision sections. The host supplies
// allowed transitions, scoped field options and URLs; no client script.
import { html } from './escape.js';
import { bnAccordion } from './accordion.js';
import { bnButton, bnField, bnGroupedList } from './components.js';
import { bnWorkspaceSection } from './catalog-workspace.js';

const hidden = (name, value) => bnField({ type: 'hidden', name, value });
const more = (href) => href ? bnButton({ href, label: 'Next page', variant: 'ghost' }) : '';

function editForm({ prefix, command, title, action, token, task, priorities, assignees, invalid }) {
  const editing = !!task;
  const project = command === 'project';
  const label = project ? 'Project name' : 'Task name';
  const submit = editing ? 'Save changes' : project ? 'Create project' : 'Add task';
  return html`<form method="post" action="${action}" aria-label="${title}">
    ${hidden('token', token)}${hidden('command', command)}
    ${editing ? html`${hidden('id', task.id)}${hidden('version', task.version)}` : ''}
    ${bnField({
      id: prefix + '-title', name: 'title', label: label + ' (required)', required: true,
      value: invalid?.title ?? task?.title, maxlength: project ? 120 : 160, enterkeyhint: 'done',
      ariaInvalid: !!invalid, ariaDescribedBy: invalid ? 'workspace-note' : undefined,
      attrs: { autofocus: !!invalid },
    })}
    ${editing ? bnField({
      id: prefix + '-status', name: 'status', type: 'select', label: 'Status',
      options: task.moves, value: task.status,
    }) : ''}
    ${project ? '' : html`
      ${bnField({
        id: prefix + '-priority', name: 'priority', type: 'select', label: 'Priority',
        options: priorities, value: invalid?.priority ?? task?.priority ?? 'P2',
      })}
      ${bnField({
        id: prefix + '-assignee', name: 'assignee', type: 'select', label: 'Assigned to',
        options: task?.assignees ?? assignees, value: task?.assignment ?? 'none',
      })}`}
    ${bnButton({ label: submit, type: 'submit',
      ariaLabel: editing ? submit + ' · ' + task.title : undefined })}
  </form>`;
}

function taskRow(item, options) {
  const invalid = options.invalid?.id === item.id ? options.invalid : null;
  return bnAccordion({
    kind: 'project-task', open: !!invalid,
    summary: html`<strong>${item.title}</strong> · ${item.detail}`,
    content: html`<div class="workspace-stack">
      ${item.moves?.length ? editForm({
        ...options, prefix: 'task-' + item.id, task: item, command: 'edit',
        title: 'Edit ' + item.title, invalid,
      }) : ''}
      ${bnButton({ href: item.historyHref, label: 'View history', variant: 'ghost',
        ariaLabel: 'View history · ' + item.title })}
    </div>`,
  });
}

// Read-only boards accept plain rows only. Omit the editor, task actions
// and trusted content slots even if an item includes them.
function overviewSections(groups) {
  return html`${groups.map(({ title, items, empty, target }) => bnWorkspaceSection(title,
    items.length ? bnGroupedList({ inset: false,
      items: items.map(({ title, detail, href }) => ({ title, detail, href })),
    }) : html`<p>${empty}</p>`, { target }))}`;
}

export function bnProjectBoard(options) {
  const { projects, groups, history, nextHref, backHref, invalid } = options;
  if (options.readOnly) return {
    content: overviewSections(groups),
    sidebar: options.sidebarGroups?.length ? overviewSections(options.sidebarGroups) : undefined,
  };
  if (history) {
    return { content: bnWorkspaceSection('Task history', html`
      ${bnGroupedList({ inset: false, items: history })}${more(nextHref)}
      ${bnButton({ href: backHref, label: 'Return to project', variant: 'ghost' })}`) };
  }
  if (projects) {
    return {
      content: bnWorkspaceSection('New project', editForm({
        ...options, prefix: 'new-project', command: 'project', title: 'New project',
      })),
      sidebar: bnWorkspaceSection('Project list', html`
        ${projects.length ? bnGroupedList({ inset: false, items: projects })
          : html`<p>Create your first project to start tracking tasks.</p>`}${more(nextHref)}`),
    };
  }
  const create = bnWorkspaceSection('New task', editForm({
    ...options, prefix: 'new-task', command: 'add', title: 'New task', invalid: invalid?.id ? null : invalid,
  }));
  const board = groups.length ? groups.map((group) => bnWorkspaceSection(group.title, html`
    <div data-bn="project-group">${group.items.map((item) => taskRow(item, options))}</div>`))
    : [bnWorkspaceSection('Tasks', html`<p>Add a task to this project, then open it to update its priority or status.</p>`)];
  return { content: html`${board}${more(nextHref)}`, sidebar: create };
}
