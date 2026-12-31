export const taskStatus = {
  active: { label: 'Active', variant: 'info' },
  pending: { label: 'Pending', variant: 'default' },
  done: { label: 'Done', variant: 'success' },
};

export function taskSummary(tasks) {
  const done = tasks.filter(task => task.status === 'done').length;
  const active = tasks.filter(task => task.status === 'active').length;
  return tasks.length + (tasks.length === 1 ? ' task' : ' tasks') + ' · ' + done + ' done · ' + active + ' active';
}
