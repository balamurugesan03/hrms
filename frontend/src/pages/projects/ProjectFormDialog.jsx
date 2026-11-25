import React, { useEffect, useState } from 'react';
import {
  Dialog, DialogTitle, DialogContent, DialogActions, Button, Grid, TextField, MenuItem,
  Autocomplete, Box, Typography, IconButton, Avatar, Divider,
} from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import toast from 'react-hot-toast';
import { projectApi, employeeApi } from '../../api/index';
import { PROJECT_STATUS, PRIORITIES, empName, toInputDate } from './projectMeta';
import { getInitials } from '../../utils/helpers';

const EMPTY = { name: '', client: '', description: '', priority: 'medium', status: 'planning', startDate: '', dueDate: '', manager: '' };

const ProjectFormDialog = ({ open, onClose, onSaved, project, isHR }) => {
  const editing = !!project;
  const [form, setForm] = useState(EMPTY);
  const [members, setMembers] = useState([]); // [{ employee: {...}, role }]
  const [employees, setEmployees] = useState([]);
  const [managers, setManagers] = useState([]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setForm(project ? {
      name: project.name || '', client: project.client || '', description: project.description || '',
      priority: project.priority || 'medium', status: project.status || 'planning',
      startDate: toInputDate(project.startDate), dueDate: toInputDate(project.dueDate),
      manager: project.manager?._id || '',
    } : EMPTY);
    setMembers(project ? project.members.filter((m) => m.employee).map((m) => ({ employee: m.employee, role: m.role })) : []);
    projectApi.memberOptions().then(({ data }) => setEmployees(data.data)).catch(() => {});
    if (isHR) employeeApi.getApproverOptions().then(({ data }) => setManagers(data.data)).catch(() => {});
  }, [open, project, isHR]);

  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const handleSave = async () => {
    if (!form.name.trim()) { toast.error('Project name is required'); return; }
    if (form.startDate && form.dueDate && form.dueDate < form.startDate) { toast.error('Due date cannot be before start date'); return; }
    setSaving(true);
    const payload = {
      ...form,
      members: members.map((m) => ({ employee: m.employee._id, role: m.role || 'Member' })),
    };
    if (!isHR) delete payload.manager;
    try {
      const { data } = editing ? await projectApi.update(project._id, payload) : await projectApi.create(payload);
      toast.success(editing ? 'Project updated' : 'Project created');
      onSaved(data.data);
    } catch { /* toast shown by api */ } finally { setSaving(false); }
  };

  const selectedIds = new Set(members.map((m) => m.employee._id));

  return (
    <Dialog open={open} onClose={onClose} maxWidth="md" fullWidth PaperProps={{ sx: { borderRadius: 3 } }}>
      <DialogTitle sx={{ display: 'flex', alignItems: 'center', fontWeight: 700 }}>
        {editing ? `Edit project · ${project.code}` : 'New project'}
        <IconButton onClick={onClose} sx={{ ml: 'auto' }} size="small"><CloseIcon fontSize="small" /></IconButton>
      </DialogTitle>
      <DialogContent dividers>
        <Grid container spacing={2}>
          <Grid item xs={12} md={8}><TextField label="Project name *" fullWidth size="small" value={form.name} onChange={set('name')} autoFocus /></Grid>
          <Grid item xs={12} md={4}><TextField label="Client" fullWidth size="small" value={form.client} onChange={set('client')} placeholder="Internal" /></Grid>
          <Grid item xs={12}><TextField label="Description / scope" fullWidth size="small" multiline minRows={3} value={form.description} onChange={set('description')} /></Grid>
          <Grid item xs={6} md={3}>
            <TextField select label="Priority" fullWidth size="small" value={form.priority} onChange={set('priority')}>
              {PRIORITIES.map((p) => <MenuItem key={p.value} value={p.value}>{p.label}</MenuItem>)}
            </TextField>
          </Grid>
          <Grid item xs={6} md={3}>
            <TextField select label="Status" fullWidth size="small" value={form.status} onChange={set('status')}>
              {PROJECT_STATUS.map((p) => <MenuItem key={p.value} value={p.value}>{p.label}</MenuItem>)}
            </TextField>
          </Grid>
          <Grid item xs={6} md={3}><TextField label="Start date" type="date" fullWidth size="small" value={form.startDate} onChange={set('startDate')} InputLabelProps={{ shrink: true }} /></Grid>
          <Grid item xs={6} md={3}><TextField label="Due date" type="date" fullWidth size="small" value={form.dueDate} onChange={set('dueDate')} InputLabelProps={{ shrink: true }} /></Grid>
          {isHR && (
            <Grid item xs={12}>
              <TextField select label="Project manager" fullWidth size="small" value={form.manager} onChange={set('manager')}
                helperText="Can add tasks, assign members' work and review submitted results">
                <MenuItem value="">None (HR manages)</MenuItem>
                {managers.map((u) => <MenuItem key={u._id} value={u._id}>{u.name} · {u.role.replace('_', ' ')}</MenuItem>)}
              </TextField>
            </Grid>
          )}

          <Grid item xs={12}><Divider sx={{ my: 0.5 }} /></Grid>
          <Grid item xs={12}>
            <Typography variant="subtitle2" fontWeight={700} sx={{ mb: 1 }}>Team members</Typography>
            <Autocomplete
              size="small"
              options={employees.filter((e) => !selectedIds.has(e._id))}
              getOptionLabel={(e) => `${empName(e)} (${e.employeeId})`}
              renderOption={(props, e) => (
                <Box component="li" {...props} key={e._id} sx={{ display: 'flex', gap: 1.5, alignItems: 'center' }}>
                  <Avatar sx={{ width: 28, height: 28, fontSize: 12 }}>{getInitials(empName(e))}</Avatar>
                  <Box>
                    <Typography variant="body2" fontWeight={600}>{empName(e)}</Typography>
                    <Typography variant="caption" color="text.secondary">
                      {e.employeeId}{e.designation?.designationName ? ` · ${e.designation.designationName}` : ''}{e.department?.departmentName ? ` · ${e.department.departmentName}` : ''}
                    </Typography>
                  </Box>
                </Box>
              )}
              value={null}
              blurOnSelect
              onChange={(_, e) => e && setMembers((m) => [...m, { employee: e, role: e.designation?.designationName || 'Member' }])}
              renderInput={(params) => <TextField {...params} placeholder="Search employees to add…" />}
            />
            <Box sx={{ mt: 1.5, display: 'flex', flexDirection: 'column', gap: 1 }}>
              {members.length === 0 && (
                <Typography variant="body2" color="text.secondary" sx={{ py: 1 }}>No members yet. Only members can be assigned tasks.</Typography>
              )}
              {members.map((m, idx) => (
                <Box key={m.employee._id} sx={{ display: 'flex', alignItems: 'center', gap: 1.5, p: 1, borderRadius: 2, border: 1, borderColor: 'divider' }}>
                  <Avatar sx={{ width: 32, height: 32, fontSize: 13, bgcolor: 'primary.main' }}>{getInitials(empName(m.employee))}</Avatar>
                  <Box sx={{ minWidth: 0, flex: 1 }}>
                    <Typography variant="body2" fontWeight={600} noWrap>{empName(m.employee)}</Typography>
                    <Typography variant="caption" color="text.secondary">{m.employee.employeeId}</Typography>
                  </Box>
                  <TextField
                    size="small" placeholder="Role" value={m.role}
                    onChange={(e) => setMembers((list) => list.map((x, i) => (i === idx ? { ...x, role: e.target.value } : x)))}
                    sx={{ width: 180 }}
                  />
                  <IconButton size="small" onClick={() => setMembers((list) => list.filter((_, i) => i !== idx))}><CloseIcon fontSize="small" /></IconButton>
                </Box>
              ))}
            </Box>
          </Grid>
        </Grid>
      </DialogContent>
      <DialogActions sx={{ px: 3, py: 2, gap: 1 }}>
        <Button onClick={onClose} variant="outlined">Cancel</Button>
        <Button onClick={handleSave} variant="contained" disabled={saving}>{saving ? 'Saving…' : editing ? 'Save changes' : 'Create project'}</Button>
      </DialogActions>
    </Dialog>
  );
};

export default ProjectFormDialog;
