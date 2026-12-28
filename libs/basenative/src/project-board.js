import { html, raw } from './escape.js';
import { iconReference } from './icon-reference.js';
import { bnAccordion } from './accordion.js';
import { bnAlert, bnButton, bnField, bnGroupedList } from './components.js';
import { bnWorkspaceSection } from './revision-editor.js';
import { ownerPage, mountPaths, OWNER_PATHS } from './render.js';

const hidden = (name, value) => bnField({ type: 'hidden', name, value });
const more = (href) => href ? bnButton({ href, label: 'Next page', variant: 'ghost' }) : '';

function choices(id, name, legend, options, selected) {
  return html`<fieldset class="workspace-options"><legend>${legend}</legend><div>${options.map(({ value, label }) =>
    bnField({ id: id + '-' + value, name, label, type: 'radio', value, checked: value === selected }))}</div></fieldset>`;
}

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
    ${editing ? choices(prefix, 'status', 'Status', task.moves, task.status) : ''}
    ${project ? '' : html`
      ${choices(prefix, 'priority', 'Priority', priorities, invalid?.priority ?? task?.priority ?? 'P2')}
      ${choices(prefix, 'assignee', 'Assigned to', task?.assignees ?? assignees, invalid?.assignee ?? task?.assignment ?? 'none')}`}
    ${bnButton({ label: submit, type: 'submit',
      ariaLabel: editing ? submit + ' · ' + task.title : undefined })}
  </form>`;
}

function taskRow(item, options) {
  const invalid = options.invalid?.id === item.id ? options.invalid : null;
  return bnAccordion({
    kind: 'project-task', className: 'owner-states', open: !!invalid,
    summary: html`<span class="workspace-summary"><strong>${item.title}</strong><span>${item.detail}</span></span>`,
    content: html`<div class="workspace-section">
      ${item.moves?.length ? editForm({
        ...options, prefix: 'task-' + item.id, task: item, command: 'edit',
        title: 'Edit ' + item.title, invalid,
      }) : ''}
      ${bnButton({ href: item.historyHref, label: 'View history', variant: 'ghost',
        ariaLabel: 'View history · ' + item.title })}
    </div>`,
  });
}

function overviewSections(groups) {
  return html`${groups.map(({ title, items, empty, target }) => bnWorkspaceSection(title,
    items.length ? bnGroupedList({ inset: false,
      items: items.map(({ title, detail, href }) => ({ title, detail, href,
        trailing: href ? raw(iconReference('arrow', 16)) : undefined })),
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

export function projectBoardPage(c, options) {
  const { nonce, title, context, household, links = [], error, notice, state } = options;
  const { content, sidebar } = state ? bnProjectBoard(state) : options;
  return ownerPage(c, { nonce, title, context, paths: household ? { ...mountPaths('/owner'), hub: '/projects' } : OWNER_PATHS, path: '/projects', content: html`
    <div class="owner-heading"><h1>${title}</h1>
      ${links.length ? html`<nav class="workspace-actions" aria-label="Project views">${links.map(({ href, label }) => bnButton({href, label, variant: 'ghost'}))}</nav>` : ''}
    </div>
    <div id="workspace-note">
      ${error ? bnAlert({ message: error, role: 'alert', tone: 'danger' }) : notice ? bnAlert({ message: notice, role: 'status' }) : ''}
    </div>
    <div class="revision-workspace"><div>${content}</div><div>${sidebar}</div></div>` });
}
