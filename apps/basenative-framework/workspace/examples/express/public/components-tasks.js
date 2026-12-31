import { effect, signal } from '/basenative.js';
// Keep this dependency on the same version as the demo module's script URL.
const taskState = new URL('./task-state.js', import.meta.url);
taskState.search = new URL(import.meta.url).search;
const { taskStatus, taskSummary } = await import(taskState.href);

const app = document.querySelector('[data-tasks]');
const list = app.querySelector('[data-task-list]');
const template = app.querySelector('[data-task-row-template]');
const form = app.querySelector('[data-task-form]');
const input = form.elements.title;
const summary = app.querySelector('[data-task-summary]');
const empty = app.querySelector('[data-task-empty]');
const filters = [...app.querySelectorAll('[data-task-filter]')];

const rows = new Map(Array.from(list.children, row => [Number(row.dataset.taskId), row]));
const seed = Array.from(rows, ([id, row]) => ({
  id, title: row.querySelector('[data-task-title]').textContent, status: row.dataset.status,
}));
const storageKey = 'bn-tasks';
function savedTasks() {
  try {
    const tasks = JSON.parse(localStorage.getItem(storageKey));
    if (Array.isArray(tasks) &&
        new Set(tasks.map(task => task?.id)).size === tasks.length &&
        tasks.every(task => Number.isSafeInteger(task?.id) && task.id > 0 &&
          typeof task.title === 'string' && task.title.trim() && task.title.length <= input.maxLength &&
          Object.hasOwn(taskStatus, task.status))) return tasks;
  } catch {
    // Blocked storage or old data still leaves a usable sample.
  }
  return seed;
}

const tasks = signal(savedTasks());
const filter = signal('all');
let nextId = Math.max(0, ...seed.map(task => task.id), ...tasks().map(task => task.id)) + 1;

function renderRow(row, task) {
  const { label, variant } = taskStatus[task.status];
  const title = row.querySelector('[data-task-title]');
  const badge = row.querySelector('small');
  const completion = row.querySelector('input');
  const remove = row.querySelector('[data-task-remove]');
  row.dataset.taskId = task.id;
  row.dataset.status = task.status;
  if (title.textContent !== task.title) title.textContent = task.title;
  if (badge.textContent !== label) badge.textContent = label;
  badge.dataset.variant = variant;
  completion.setAttribute('aria-label', 'Complete ' + task.title);
  completion.checked = task.status === 'done';
  completion.disabled = remove.disabled = false;
  remove.setAttribute('aria-label', 'Remove ' + task.title);
}

effect(() => {
  const snapshot = tasks();
  const ids = new Set(snapshot.map(task => task.id));
  for (const [id, row] of rows) {
    if (ids.has(id)) continue;
    row.remove();
    rows.delete(id);
  }
  let cursor = list.firstElementChild;
  for (const task of snapshot) {
    const row = rows.get(task.id) ?? template.content.firstElementChild.cloneNode(true);
    renderRow(row, task);
    rows.set(task.id, row);
    if (row !== cursor) list.insertBefore(row, cursor);
    cursor = row.nextElementSibling;
  }
  const text = taskSummary(snapshot);
  if (summary.textContent !== text) summary.textContent = text;
  try {
    localStorage.setItem(storageKey, JSON.stringify(snapshot));
  } catch {
    // Changes still work for this visit.
  }
});

const selectedFilter = () => filters.find(button => button.dataset.taskFilter === filter());
effect(() => {
  const selected = filter();
  let visible = 0;
  for (const task of tasks()) {
    const row = rows.get(task.id);
    row.hidden = selected !== 'all' && task.status !== selected;
    if (!row.hidden) visible++;
  }
  for (const button of filters) button.setAttribute('aria-pressed', String(button === selectedFilter()));
  empty.hidden = !!visible;
  list.hidden = !visible;
  empty.textContent = visible ? '' : selected === 'all' ? 'No tasks yet. Add a task to get started.' :
    'No ' + taskStatus[selected].label.toLowerCase() + ' tasks. Choose All to see the rest.';
});

input.addEventListener('input', () => input.setCustomValidity(''));
form.addEventListener('submit', event => {
  event.preventDefault();
  const title = input.value.trim();
  if (!title) {
    input.setCustomValidity('Enter a task title.');
    input.reportValidity();
    return;
  }
  tasks.set([...tasks(), { id: nextId++, title, status: 'active' }]);
  filter.set('all');
  input.value = '';
  input.focus();
});

list.addEventListener('change', event => {
  const control = event.target;
  if (control.type !== 'checkbox') return;
  const row = control.closest('[data-task-id]');
  const status = control.checked ? 'done' : 'active';
  if (filter() !== 'all' && filter() !== status) selectedFilter().focus();
  tasks.set(tasks().map(task => task.id === Number(row.dataset.taskId) ? { ...task, status } : task));
});

app.addEventListener('click', event => {
  const button = event.target.closest('button');
  if (!button) return;
  if (button.hasAttribute('data-task-filter')) filter.set(button.dataset.taskFilter);
  if (button.hasAttribute('data-task-reset')) {
    tasks.set(seed);
    filter.set('all');
    form.reset();
    input.setCustomValidity('');
  }
  if (button.hasAttribute('data-task-remove')) {
    const row = button.closest('[data-task-id]');
    const visible = [...list.children].filter(item => !item.hidden);
    const index = visible.indexOf(row);
    const neighbor = visible[index + 1] ?? visible[index - 1];
    (neighbor?.querySelector('[data-task-remove]') ?? input).focus();
    tasks.set(tasks().filter(task => task.id !== Number(row.dataset.taskId)));
  }
});

for (const fieldset of app.querySelectorAll('fieldset')) fieldset.disabled = false;
