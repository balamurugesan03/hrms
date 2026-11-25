import React, { useCallback, useEffect, useState } from 'react';
import {
  Drawer, Box, Typography, IconButton, Divider, Grid, TextField, MenuItem, Button, Slider,
  ToggleButtonGroup, ToggleButton, Link, Skeleton, Alert, Avatar, Tooltip, Paper,
} from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import EditIcon from '@mui/icons-material/Edit';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import SendIcon from '@mui/icons-material/Send';
import TaskAltIcon from '@mui/icons-material/TaskAlt';
import ReplayIcon from '@mui/icons-material/Replay';
import TrendingUpIcon from '@mui/icons-material/TrendingUp';
import ChatBubbleOutlineIcon from '@mui/icons-material/ChatBubbleOutline';
import EditNoteIcon from '@mui/icons-material/EditNote';
import OpenInNewIcon from '@mui/icons-material/OpenInNew';
import toast from 'react-hot-toast';
import { projectApi } from '../../api/index';
import { useAuth } from '../../contexts/AuthContext';
import { formatDate } from '../../utils/helpers';
import { PriorityChip, TaskStatusChip, ProgressLine, EmpAvatar } from './ProjectBits';
import { empName, dueLabel, isOverdue, timeAgo, taskStatus } from './projectMeta';

const KIND_META = {
  submitted: { icon: <SendIcon sx={{ fontSize: 15 }} />, color: '#7c3aed', label: 'submitted the result' },
  approved: { icon: <TaskAltIcon sx={{ fontSize: 15 }} />, color: '#10b981', label: 'approved the task' },
  changes_requested: { icon: <ReplayIcon sx={{ fontSize: 15 }} />, color: '#ef4444', label: 'requested changes' },
  progress: { icon: <TrendingUpIcon sx={{ fontSize: 15 }} />, color: '#1976d2', label: 'updated progress' },
  comment: { icon: <ChatBubbleOutlineIcon sx={{ fontSize: 15 }} />, color: '#64748b', label: 'commented' },
  edited: { icon: <EditNoteIcon sx={{ fontSize: 15 }} />, color: '#64748b', label: 'edited the task' },
};

const safeHref = (url) => (/^https?:\/\//i.test(url || '') ? url : `https://${url}`);

const Section = ({ title, children, sx }) => (
  <Box sx={{ px: 3, py: 2.25, ...sx }}>
    <Typography variant="overline" color="text.secondary" fontWeight={700} sx={{ letterSpacing: 0.8 }}>{title}</Typography>
    <Box sx={{ mt: 1 }}>{children}</Box>
  </Box>
);

const Meta = ({ label, children }) => (
  <Box>
    <Typography variant="caption" color="text.secondary" display="block">{label}</Typography>
    <Box sx={{ mt: 0.5 }}>{children}</Box>
  </Box>
);

const TaskDrawer = ({ taskId, open, onClose, onChanged, onEdit, onDelete }) => {
  const { user } = useAuth();
  const [task, setTask] = useState(null);
  const [loading, setLoading] = useState(false);
  const [mode, setMode] = useState('progress'); // progress | submit
  const [upd, setUpd] = useState({ status: 'in_progress', progress: 0, hoursSpent: '', note: '', resultLink: '' });
  const [reviewNote, setReviewNote] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!taskId) return;
    setLoading(true);
    try {
      const { data } = await projectApi.getTask(taskId);
      setTask(data.data);
    } catch { onClose(); } finally { setLoading(false); }
  }, [taskId, onClose]);

  useEffect(() => { if (open) load(); else { setTask(null); setReviewNote(''); } }, [open, load]);

  useEffect(() => {
    if (!task) return;
    setMode('progress');
    setUpd({
      status: ['todo', 'blocked'].includes(task.status) ? task.status : 'in_progress',
      progress: task.progress || 0, hoursSpent: '', note: '', resultLink: task.resultLink || '',
    });
  }, [task?._id, task?.updates?.length]); // eslint-disable-line react-hooks/exhaustive-deps

  const isHR = ['super_admin', 'hr_manager'].includes(user?.role);
  const canManage = !!task && (isHR || String(task.project?.manager) === String(user?._id));
  const isAssignee = !!task?.assignedTo && String(task.assignedTo._id) === String(user?.employee?._id || user?.employee);
  const canUpdate = !!task && (canManage || (isAssignee && task.status !== 'done'));

  const applyResult = (t, msg) => { setTask(t); onChanged?.(t); toast.success(msg); };

  const submitUpdate = async () => {
    const submitting = mode === 'submit';
    if (submitting && !upd.note.trim()) { toast.error('Describe the result you are submitting'); return; }
    if (!submitting && upd.status === 'blocked' && task.status !== 'blocked' && !upd.note.trim()) { toast.error('Tell us what is blocking the task'); return; }
    setBusy(true);
    try {
      const payload = submitting
        ? { status: 'review', progress: upd.progress < 100 ? 100 : upd.progress, note: upd.note, hoursSpent: upd.hoursSpent, resultLink: upd.resultLink }
        : { status: upd.status, progress: upd.progress, note: upd.note, hoursSpent: upd.hoursSpent };
      const { data } = await projectApi.addUpdate(task._id, payload);
      applyResult(data.data, submitting ? 'Result submitted for review' : 'Update saved');
    } catch { /* toast shown by api */ } finally { setBusy(false); }
  };

  const review = async (action) => {
    if (action === 'changes' && !reviewNote.trim()) { toast.error('Explain what needs to change'); return; }
    setBusy(true);
    try {
      const { data } = await projectApi.review(task._id, { action, note: reviewNote });
      setReviewNote('');
      applyResult(data.data, action === 'approve' ? 'Task approved' : 'Sent back for changes');
    } catch { /* toast shown by api */ } finally { setBusy(false); }
  };

  const overdue = isOverdue(task);

  return (
    <Drawer anchor="right" open={open} onClose={onClose} PaperProps={{ sx: { width: { xs: '100%', sm: 520 }, display: 'flex', flexDirection: 'column' } }}>
      {loading || !task ? (
        <Box sx={{ p: 3 }}>
          <Skeleton width="40%" /><Skeleton height={40} /><Skeleton variant="rounded" height={120} sx={{ mt: 2 }} /><Skeleton variant="rounded" height={200} sx={{ mt: 2 }} />
        </Box>
      ) : (
        <>
          {/* Header */}
          <Box sx={{ px: 3, pt: 2.5, pb: 2, borderBottom: 1, borderColor: 'divider' }}>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
              <Typography variant="caption" color="text.secondary" fontWeight={600} noWrap>
                {task.project?.code} · {task.project?.name}
              </Typography>
              <Box sx={{ ml: 'auto', display: 'flex' }}>
                {canManage && <Tooltip title="Edit task"><IconButton size="small" onClick={() => onEdit?.(task)}><EditIcon fontSize="small" /></IconButton></Tooltip>}
                {canManage && <Tooltip title="Delete task"><IconButton size="small" color="error" onClick={() => onDelete?.(task)}><DeleteOutlineIcon fontSize="small" /></IconButton></Tooltip>}
                <IconButton size="small" onClick={onClose}><CloseIcon fontSize="small" /></IconButton>
              </Box>
            </Box>
            <Typography variant="h6" fontWeight={700} sx={{ mt: 0.5, lineHeight: 1.3 }}>{task.title}</Typography>
            <Box sx={{ display: 'flex', gap: 1, mt: 1.25, flexWrap: 'wrap' }}>
              <TaskStatusChip value={task.status} />
              <PriorityChip value={task.priority} />
            </Box>
          </Box>

          <Box sx={{ flex: 1, overflowY: 'auto' }}>
            <Section title="Details">
              <Grid container spacing={2}>
                <Grid item xs={6}>
                  <Meta label="Assignee">
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                      <EmpAvatar employee={task.assignedTo} size={26} />
                      <Typography variant="body2" fontWeight={600} noWrap>{empName(task.assignedTo)}</Typography>
                    </Box>
                  </Meta>
                </Grid>
                <Grid item xs={6}>
                  <Meta label="Due">
                    <Typography variant="body2" fontWeight={600}>{formatDate(task.dueDate)}</Typography>
                    {task.dueDate && task.status !== 'done' && (
                      <Typography variant="caption" color={overdue ? 'error.main' : 'text.secondary'} fontWeight={overdue ? 700 : 400}>{dueLabel(task.dueDate)}</Typography>
                    )}
                  </Meta>
                </Grid>
                <Grid item xs={6}>
                  <Meta label="Time logged">
                    <Typography variant="body2" fontWeight={600}>
                      {task.loggedHours || 0}h{task.estimatedHours ? <Typography component="span" variant="body2" color="text.secondary"> / {task.estimatedHours}h est.</Typography> : ''}
                    </Typography>
                  </Meta>
                </Grid>
                <Grid item xs={6}>
                  <Meta label="Progress"><ProgressLine value={task.status === 'done' ? 100 : task.progress} /></Meta>
                </Grid>
              </Grid>
              {task.description && (
                <Typography variant="body2" sx={{ mt: 2, whiteSpace: 'pre-wrap', color: 'text.secondary' }}>{task.description}</Typography>
              )}
            </Section>

            {task.result && (
              <>
                <Divider />
                <Section title={task.status === 'done' ? 'Approved result' : 'Submitted result'}>
                  <Paper variant="outlined" sx={{ p: 2, borderRadius: 2, borderColor: task.status === 'done' ? 'success.light' : 'secondary.light', bgcolor: task.status === 'done' ? '#10b98110' : '#7c3aed0d' }}>
                    <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap' }}>{task.result}</Typography>
                    {task.resultLink && (
                      <Link href={safeHref(task.resultLink)} target="_blank" rel="noopener noreferrer" variant="body2" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.5, mt: 1, wordBreak: 'break-all' }}>
                        {task.resultLink} <OpenInNewIcon sx={{ fontSize: 14 }} />
                      </Link>
                    )}
                    <Typography variant="caption" color="text.secondary" display="block" sx={{ mt: 1 }}>
                      Submitted {task.submittedAt ? timeAgo(task.submittedAt) : ''}{task.status === 'done' && task.reviewedBy ? ` · approved by ${task.reviewedBy.name}` : ''}
                    </Typography>
                  </Paper>
                </Section>
              </>
            )}

            {canManage && task.status === 'review' && (
              <>
                <Divider />
                <Section title="Review" sx={{ bgcolor: '#7c3aed08' }}>
                  <TextField fullWidth size="small" multiline minRows={2} placeholder="Feedback (required when requesting changes)"
                    value={reviewNote} onChange={(e) => setReviewNote(e.target.value)} />
                  <Box sx={{ display: 'flex', gap: 1, mt: 1.5 }}>
                    <Button variant="contained" color="success" startIcon={<TaskAltIcon />} disabled={busy} onClick={() => review('approve')}>Approve</Button>
                    <Button variant="outlined" color="error" startIcon={<ReplayIcon />} disabled={busy} onClick={() => review('changes')}>Request changes</Button>
                  </Box>
                </Section>
              </>
            )}

            {canUpdate && (
              <>
                <Divider />
                <Section title={isAssignee ? 'Update your work' : 'Add update'}>
                  {task.status === 'review' && isAssignee && !canManage ? (
                    <Alert severity="info" sx={{ borderRadius: 2 }}>Your result is waiting for review. You will be notified when it is approved or sent back.</Alert>
                  ) : (
                    <>
                      {(isAssignee || canManage) && task.status !== 'review' && (
                        <ToggleButtonGroup exclusive size="small" value={mode} onChange={(_, v) => v && setMode(v)} sx={{ mb: 2 }} fullWidth>
                          <ToggleButton value="progress"><TrendingUpIcon fontSize="small" sx={{ mr: 0.75 }} />Progress update</ToggleButton>
                          <ToggleButton value="submit"><SendIcon fontSize="small" sx={{ mr: 0.75 }} />Submit result</ToggleButton>
                        </ToggleButtonGroup>
                      )}
                      <Grid container spacing={2}>
                        {mode === 'progress' && task.status !== 'review' && (
                          <Grid item xs={12} sm={6}>
                            <TextField select label="Status" fullWidth size="small" value={upd.status} onChange={(e) => setUpd({ ...upd, status: e.target.value })}>
                              {['todo', 'in_progress', 'blocked'].map((s) => <MenuItem key={s} value={s}>{taskStatus(s).label}</MenuItem>)}
                            </TextField>
                          </Grid>
                        )}
                        <Grid item xs={12} sm={mode === 'progress' && task.status !== 'review' ? 6 : 12}>
                          <TextField label="Hours spent (this update)" type="number" fullWidth size="small" value={upd.hoursSpent}
                            onChange={(e) => setUpd({ ...upd, hoursSpent: e.target.value })} inputProps={{ min: 0, max: 24, step: 0.5 }} />
                        </Grid>
                        {mode === 'progress' && (
                          <Grid item xs={12}>
                            <Typography variant="caption" color="text.secondary">Completion: <b>{upd.progress}%</b></Typography>
                            <Slider value={upd.progress} step={5} min={0} max={100} marks={[{ value: 0 }, { value: 25 }, { value: 50 }, { value: 75 }, { value: 100 }]}
                              onChange={(_, v) => setUpd({ ...upd, progress: v })} sx={{ mt: 0.5 }} />
                          </Grid>
                        )}
                        <Grid item xs={12}>
                          <TextField fullWidth size="small" multiline minRows={mode === 'submit' ? 4 : 2}
                            label={mode === 'submit' ? 'Result / work summary *' : 'Note'}
                            placeholder={mode === 'submit' ? 'What was delivered, how it was verified, anything the reviewer should know' : 'What did you do? Any blockers?'}
                            value={upd.note} onChange={(e) => setUpd({ ...upd, note: e.target.value })} />
                        </Grid>
                        {mode === 'submit' && (
                          <Grid item xs={12}>
                            <TextField fullWidth size="small" label="Link to deliverable (optional)" placeholder="https://…"
                              value={upd.resultLink} onChange={(e) => setUpd({ ...upd, resultLink: e.target.value })} />
                          </Grid>
                        )}
                      </Grid>
                      <Button variant="contained" fullWidth sx={{ mt: 2 }} disabled={busy} onClick={submitUpdate}
                        startIcon={mode === 'submit' ? <SendIcon /> : <TrendingUpIcon />}>
                        {mode === 'submit' ? 'Submit for review' : 'Save update'}
                      </Button>
                    </>
                  )}
                </Section>
              </>
            )}

            <Divider />
            <Section title={`Activity (${task.updates?.length || 0})`}>
              {[...(task.updates || [])].reverse().map((u, idx, arr) => {
                const meta = KIND_META[u.kind] || KIND_META.comment;
                return (
                  <Box key={u._id || idx} sx={{ display: 'flex', gap: 1.5, position: 'relative', pb: idx === arr.length - 1 ? 0 : 2 }}>
                    {idx !== arr.length - 1 && <Box sx={{ position: 'absolute', left: 13, top: 30, bottom: 0, width: 2, bgcolor: 'divider' }} />}
                    <Avatar sx={{ width: 28, height: 28, bgcolor: `${meta.color}1f`, color: meta.color }}>{meta.icon}</Avatar>
                    <Box sx={{ minWidth: 0, flex: 1 }}>
                      <Typography variant="body2">
                        <b>{u.by?.name || 'Someone'}</b> <Typography component="span" variant="body2" color="text.secondary">{meta.label}</Typography>
                      </Typography>
                      <Typography variant="caption" color="text.secondary">
                        {timeAgo(u.at)}
                        {u.progress != null && u.kind === 'progress' ? ` · ${u.progress}%` : ''}
                        {u.status && ['progress', 'edited'].includes(u.kind) ? ` · ${taskStatus(u.status).label}` : ''}
                        {u.hoursSpent ? ` · ${u.hoursSpent}h logged` : ''}
                      </Typography>
                      {u.note && u.kind !== 'edited' && (
                        <Paper variant="outlined" sx={{ mt: 0.75, px: 1.5, py: 1, borderRadius: 2, bgcolor: 'action.hover', borderColor: 'transparent' }}>
                          <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap' }}>{u.note}</Typography>
                        </Paper>
                      )}
                    </Box>
                  </Box>
                );
              })}
              {!task.updates?.length && <Typography variant="body2" color="text.secondary">No activity yet</Typography>}
            </Section>
          </Box>
        </>
      )}
    </Drawer>
  );
};

export default TaskDrawer;
