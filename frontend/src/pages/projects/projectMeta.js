export const PROJECT_STATUS = [
  { value: 'planning', label: 'Planning', color: '#3b82f6' },
  { value: 'in_progress', label: 'In Progress', color: '#1976d2' },
  { value: 'on_hold', label: 'On Hold', color: '#f59e0b' },
  { value: 'completed', label: 'Completed', color: '#10b981' },
  { value: 'cancelled', label: 'Cancelled', color: '#94a3b8' },
];

export const TASK_STATUS = [
  { value: 'todo', label: 'To Do', color: '#64748b' },
  { value: 'in_progress', label: 'In Progress', color: '#1976d2' },
  { value: 'blocked', label: 'Blocked', color: '#ef4444' },
  { value: 'review', label: 'In Review', color: '#7c3aed' },
  { value: 'done', label: 'Done', color: '#10b981' },
];

export const PRIORITIES = [
  { value: 'low', label: 'Low', color: '#64748b' },
  { value: 'medium', label: 'Medium', color: '#3b82f6' },
  { value: 'high', label: 'High', color: '#f59e0b' },
  { value: 'critical', label: 'Critical', color: '#ef4444' },
];

const find = (list, v) => list.find((x) => x.value === v) || { value: v, label: v || '-', color: '#64748b' };
export const projectStatus = (v) => find(PROJECT_STATUS, v);
export const taskStatus = (v) => find(TASK_STATUS, v);
export const priority = (v) => find(PRIORITIES, v);

export const empName = (e) => (e ? `${e.firstName || ''} ${e.lastName || ''}`.trim() : 'Unassigned');

export const toInputDate = (d) => (d ? new Date(d).toISOString().slice(0, 10) : '');

const startOfToday = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d; };

export const isOverdue = (task) => !!task?.dueDate && !['done', 'review'].includes(task.status) && new Date(task.dueDate) < startOfToday();

// "Due in 3 days", "Due today", "2 days overdue"
export const dueLabel = (date) => {
  if (!date) return 'No due date';
  const days = Math.round((new Date(date).setHours(0, 0, 0, 0) - startOfToday()) / 86400000);
  if (days === 0) return 'Due today';
  if (days === 1) return 'Due tomorrow';
  if (days > 1) return `Due in ${days} days`;
  return `${-days} day${days === -1 ? '' : 's'} overdue`;
};

export const timeAgo = (date) => {
  const sec = Math.floor((Date.now() - new Date(date)) / 1000);
  if (sec < 60) return 'just now';
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min}m ago`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr}h ago`;
  const day = Math.floor(hr / 24);
  if (day < 7) return `${day}d ago`;
  return new Date(date).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
};
