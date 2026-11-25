import React, { useEffect, useState } from 'react';
import {
  Dialog, DialogTitle, DialogContent, DialogActions, Button, Grid, TextField, MenuItem, IconButton,
} from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import toast from 'react-hot-toast';
import { projectApi } from '../../api/index';
import { PRIORITIES, TASK_STATUS, empName, toInputDate } from './projectMeta';

const EMPTY = { title: '', description: '', assignedTo: '', priority: 'medium', status: 'todo', startDate: '', dueDate: '', estimatedHours: '' };

const TaskFormDialog = ({ open, onClose, onSaved, project, task, defaultStatus }) => {
  const editing = !!task;
  const [form, setForm] = useState(EMPTY);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setForm(task ? {
      title: task.title || '', description: task.description || '', assignedTo: task.assignedTo?._id || '',
      priority: task.priority || 'medium', status: task.status || 'todo',
      startDate: toInputDate(task.startDate), dueDate: toInputDate(task.dueDate), estimatedHours: task.estimatedHours ?? '',
    } : { ...EMPTY, status: defaultStatus || 'todo', dueDate: toInputDate(project?.dueDate) });
  }, [open, task, project, defaultStatus]);

  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const handleSave = async () => {
    if (!form.title.trim()) { toast.error('Task title is required'); return; }
    setSaving(true);
    try {
      const payload = { ...form, estimatedHours: form.estimatedHours === '' ? null : Number(form.estimatedHours) };
      const { data } = editing ? await projectApi.updateTask(task._id, payload) : await projectApi.createTask(project._id, payload);
      toast.success(editing ? 'Task updated' : 'Task created');
      onSaved(data.data);
    } catch { /* toast shown by api */ } finally { setSaving(false); }
  };

  return (
    <Dialog open={open} onClose={onClose} maxWidth="sm" fullWidth PaperProps={{ sx: { borderRadius: 3 } }}>
      <DialogTitle sx={{ display: 'flex', alignItems: 'center', fontWeight: 700 }}>
        {editing ? 'Edit task' : 'New task'}
        <IconButton onClick={onClose} sx={{ ml: 'auto' }} size="small"><CloseIcon fontSize="small" /></IconButton>
      </DialogTitle>
      <DialogContent dividers>
        <Grid container spacing={2}>
          <Grid item xs={12}><TextField label="Title *" fullWidth size="small" value={form.title} onChange={set('title')} autoFocus /></Grid>
          <Grid item xs={12}>
            <TextField label="Description / expected outcome" fullWidth size="small" multiline minRows={3} value={form.description} onChange={set('description')}
              placeholder="What needs to be done and what counts as done" />
          </Grid>
          <Grid item xs={12}>
            <TextField select label="Assign to" fullWidth size="small" value={form.assignedTo} onChange={set('assignedTo')}
              helperText={project?.members?.length ? '' : 'Add members to the project first'}>
              <MenuItem value="">Unassigned</MenuItem>
              {(project?.members || []).filter((m) => m.employee).map((m) => (
                <MenuItem key={m.employee._id} value={m.employee._id}>{empName(m.employee)} · {m.role}</MenuItem>
              ))}
            </TextField>
          </Grid>
          <Grid item xs={6}>
            <TextField select label="Priority" fullWidth size="small" value={form.priority} onChange={set('priority')}>
              {PRIORITIES.map((p) => <MenuItem key={p.value} value={p.value}>{p.label}</MenuItem>)}
            </TextField>
          </Grid>
          <Grid item xs={6}>
            <TextField select label="Status" fullWidth size="small" value={form.status} onChange={set('status')}>
              {TASK_STATUS.map((p) => <MenuItem key={p.value} value={p.value}>{p.label}</MenuItem>)}
            </TextField>
          </Grid>
          <Grid item xs={6} sm={4}><TextField label="Start date" type="date" fullWidth size="small" value={form.startDate} onChange={set('startDate')} InputLabelProps={{ shrink: true }} /></Grid>
          <Grid item xs={6} sm={4}><TextField label="Due date" type="date" fullWidth size="small" value={form.dueDate} onChange={set('dueDate')} InputLabelProps={{ shrink: true }} /></Grid>
          <Grid item xs={12} sm={4}><TextField label="Estimate (hours)" type="number" fullWidth size="small" value={form.estimatedHours} onChange={set('estimatedHours')} inputProps={{ min: 0, step: 0.5 }} /></Grid>
        </Grid>
      </DialogContent>
      <DialogActions sx={{ px: 3, py: 2, gap: 1 }}>
        <Button onClick={onClose} variant="outlined">Cancel</Button>
        <Button onClick={handleSave} variant="contained" disabled={saving}>{saving ? 'Saving…' : editing ? 'Save changes' : 'Create task'}</Button>
      </DialogActions>
    </Dialog>
  );
};

export default TaskFormDialog;
