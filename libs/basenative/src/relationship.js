// A server-rendered permissions and activity view. The host supplies copy,
// grouped records and action choices. Identifiers and field labels are text.
import { html } from './escape.js';
import { bnButton, bnField, bnGroupedList } from './components.js';
import { bnWorkspaceSection } from './workspace-section.js';

export function bnFieldGroup(legend, fields) {
  return html`<fieldset data-bn="field-group"><legend>${legend}</legend>${fields}</fieldset>`;
}

function requiredChoice(group, id) {
  const help = id + '-help';
  return bnFieldGroup(group.label, html`<p id="${help}">${group.help}</p>
    ${group.options.map(({ label, value }, index) => bnField({
      type: 'radio', id: id + '-' + index, name: group.name, value, label,
      required: true, ariaDescribedBy: help,
    }))}`);
}

function decisionForm(form, id, token, action) {
  const legend = id + '-legend';
  const help = id + '-help';
  const hidden = { ...form.values, token };
  const controls = form.choices?.map(({ value, label, detail }, index) => {
    const choiceId = id + '-choice-' + index;
    // Keep both lines inside the native label so the whole row activates it.
    const labelContent = detail
      ? html`<label class="choice-detail" for="${choiceId}"><span>${label}</span><span class="sr-only"> · </span><strong>${detail}</strong></label>`
      : undefined;
    return bnField({
      id: choiceId, name: form.name, type: form.multiple ? 'checkbox' : 'radio',
      value, label, labelContent, required: !form.multiple, ariaInvalid: form.invalid,
      ariaDescribedBy: form.invalid ? 'workspace-note ' + help : help,
      attrs: { autofocus: form.invalid && index === 0 },
    });
  });
  return html`<form action="${action}" method="post" aria-labelledby="${legend}">
    ${Object.entries(hidden).map(([name, value]) => bnField({ type: 'hidden', name, value }))}
    <fieldset>
      <legend id="${legend}">${form.title}</legend>
      <p id="${help}">${form.description}</p>
      ${controls}${form.acknowledge ? bnField({ id: id + '-agree', name: 'agree', type: 'checkbox', required: true,
        label: form.acknowledge, value: 'yes', ariaDescribedBy: help }) : ''}
    </fieldset>
    ${form.requiredChoice ? requiredChoice(form.requiredChoice, id + '-required') : ''}
    ${bnButton({ label: form.button, ariaLabel: form.button + ' · ' + form.title,
      type: 'submit', name: 'action', value: form.command, variant: form.variant })}
  </form>`;
}

export function bnRelationship({ sections = [], sidebar = [], token, action = '/actions' }) {
  function render(items, prefix) {
    return items.map(({ title, description, items: records = [], forms = [], formsFirst = false }, index) => {
      const list = records.length ? bnGroupedList({ inset: false, items: records }) : '';
      const decisions = forms.map((form, n) => decisionForm(form, prefix + '-' + index + '-' + n, token, action));
      return bnWorkspaceSection(title, html`
        ${description ? html`<p>${description}</p>` : ''}
        ${formsFirst ? decisions : list}
        ${formsFirst ? list : decisions}`);
    });
  }
  return { content: render(sections, 'relationship'), sidebar: sidebar.length ? render(sidebar, 'aside') : '' };
}
