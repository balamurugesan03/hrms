import React, { useCallback, useEffect, useState } from 'react';
import { Box, Button, Grid, Paper, Typography, Skeleton, IconButton, Tooltip } from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import EditIcon from '@mui/icons-material/Edit';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import toast from 'react-hot-toast';
import { projectApi } from '../../api/index';
import { useAuth } from '../../contexts/AuthContext';
import PageHeader from '../../components/common/PageHeader';
import { formatDate } from '../../utils/helpers';
import { ProjectStatusChip, PriorityChip, ProgressLine, EmpAvatar } from './ProjectBits';
import { TASK_STATUS, dueLabel, isOverdue, empName } from './projectMeta';
import ProjectFormDialog from './ProjectFormDialog';
import TaskFormDialog from './TaskFormDialog';
import TaskDrawer from './TaskDrawer';

const ProjectDetail = () => {
  const { id } = useParams();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const { user } = useAuth();
  const isHR = ['super_admin', 'hr_manager'].includes(user?.role);
  const [project, setProject] = useState(null);
  const [editOpen, setEditOpen] = useState(false);
  const [taskForm, setTaskForm] = useState(null); // { task?, status? }
  const taskId = params.get('task');

  const load = useCallback(async () => {
    try { const { data } = await projectApi.getById(id); setProject(data.data); } catch { navigate('/projects'); }
  }, [id, navigate]);
  useEffect(() => { load(); }, [load]);

  const openTask = (tid) => setParams(tid ? { task: tid } : {});
  const closeDrawer = useCallback(() => setParams({}), [setParams]);

  const deleteTask = async (task) => {
    if (!window.confirm(`Delete task "${task.title}"?`)) return;
    try { await projectApi.deleteTask(task._id); toast.success('Task deleted'); closeDrawer(); load(); } catch { /* toast shown */ }
  };
  const deleteProject = async () => {
    if (!window.confirm(`Delete project ${project.name} and all its tasks?`)) return;
    try { await projectApi.delete(project._id); toast.success('Project deleted'); navigate('/projects'); } catch { /* toast shown */ }
  };

  if (!project) return <Box><Skeleton height={60} /><Skeleton variant="rounded" height={160} sx={{ my: 2 }} /><Skeleton variant="rounded" height={300} /></Box>;
  const manage = project.canManage;

  return (
    <Box>
      <PageHeader
        title={project.name}
        subtitle={`${project.code} · ${project.client || 'Internal'}`}
        breadcrumbs={[{ label: 'Projects', path: '/projects' }, { label: project.code }]}
        action={manage && (
          <Box sx={{ display: 'flex', gap: 1 }}>
            <Button variant="outlined" startIcon={<EditIcon />} onClick={() => setEditOpen(true)}>Edit</Button>
            {isHR && <Tooltip title="Delete project"><IconButton color="error" onClick={deleteProject}><DeleteOutlineIcon /></IconButton></Tooltip>}
            <Button variant="contained" startIcon={<AddIcon />} onClick={() => setTaskForm({})}>Add Task</Button>
          </Box>
        )}
      />

      <Grid container spacing={2} sx={{ mb: 3 }}>
        <Grid item xs={12} md={8}>
          <Paper variant="outlined" sx={{ p: 2.5, borderRadius: 3, height: '100%' }}>
            <Box sx={{ display: 'flex', gap: 1, mb: 2, flexWrap: 'wrap' }}>
              <ProjectStatusChip value={project.status} /><PriorityChip value={project.priority} />
            </Box>
            <ProgressLine value={project.stats.progress} height={8} />
            <Typography variant="caption" color="text.secondary">
              {project.stats.done}/{project.stats.total} tasks done · {project.stats.hours}h logged{project.stats.overdue ? ` · ${project.stats.overdue} overdue` : ''}
            </Typography>
            <Grid container spacing={2} sx={{ mt: 1 }}>
              <Grid item xs={4}><Typography variant="caption" color="text.secondary">Start</Typography><Typography variant="body2" fontWeight={600}>{formatDate(project.startDate)}</Typography></Grid>
              <Grid item xs={4}><Typography variant="caption" color="text.secondary">Due</Typography><Typography variant="body2" fontWeight={600}>{formatDate(project.dueDate)}</Typography></Grid>
              <Grid item xs={4}><Typography variant="caption" color="text.secondary">Manager</Typography><Typography variant="body2" fontWeight={600}>{project.manager?.name || 'HR'}</Typography></Grid>
            </Grid>
            {project.description && <Typography variant="body2" color="text.secondary" sx={{ mt: 2, whiteSpace: 'pre-wrap' }}>{project.description}</Typography>}
          </Paper>
        </Grid>
        <Grid item xs={12} md={4}>
          <Paper variant="outlined" sx={{ p: 2.5, borderRadius: 3, height: '100%' }}>
            <Typography variant="subtitle2" fontWeight={700} sx={{ mb: 1.5 }}>Team ({project.members.length})</Typography>
            {project.members.filter((m) => m.employee).map((m) => (
              <Box key={m.employee._id} sx={{ display: 'flex', alignItems: 'center', gap: 1.5, mb: 1.25 }}>
                <EmpAvatar employee={m.employee} size={30} />
                <Box sx={{ minWidth: 0 }}>
                  <Typography variant="body2" fontWeight={600} noWrap>{empName(m.employee)}</Typography>
                  <Typography variant="caption" color="text.secondary">{m.role}</Typography>
                </Box>
              </Box>
            ))}
          </Paper>
        </Grid>
      </Grid>

      {/* Board: one column per task status */}
      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: 'repeat(5, minmax(200px, 1fr))' }, gap: 2, overflowX: 'auto' }}>
        {TASK_STATUS.map((col) => {
          const list = project.tasks.filter((t) => t.status === col.value);
          return (
            <Box key={col.value} sx={{ bgcolor: 'action.hover', borderRadius: 3, p: 1.5, minHeight: 160 }}>
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 1.5, px: 0.5 }}>
                <Box sx={{ width: 8, height: 8, borderRadius: '50%', bgcolor: col.color }} />
                <Typography variant="body2" fontWeight={700}>{col.label}</Typography>
                <Typography variant="caption" color="text.secondary">{list.length}</Typography>
                {manage && col.value !== 'done' && (
                  <IconButton size="small" sx={{ ml: 'auto' }} onClick={() => setTaskForm({ status: col.value })}><AddIcon fontSize="small" /></IconButton>
                )}
              </Box>
              {list.map((t) => (
                <Paper key={t._id} onClick={() => openTask(t._id)} sx={{ p: 1.5, mb: 1.25, borderRadius: 2, cursor: 'pointer', borderLeft: 3, borderColor: col.color, '&:hover': { boxShadow: 3 } }}>
                  <Typography variant="body2" fontWeight={600} sx={{ mb: 1 }}>{t.title}</Typography>
                  {t.status !== 'done' && t.status !== 'todo' && <ProgressLine value={t.progress} height={4} />}
                  <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mt: 1 }}>
                    <PriorityChip value={t.priority} />
                    <Typography variant="caption" color={isOverdue(t) ? 'error.main' : 'text.secondary'} fontWeight={isOverdue(t) ? 700 : 400} noWrap>
                      {t.status === 'done' ? 'Done' : t.dueDate ? dueLabel(t.dueDate) : ''}
                    </Typography>
                    <Box sx={{ ml: 'auto' }}><EmpAvatar employee={t.assignedTo} size={24} /></Box>
                  </Box>
                </Paper>
              ))}
            </Box>
          );
        })}
      </Box>

      <ProjectFormDialog open={editOpen} project={project} isHR={isHR} onClose={() => setEditOpen(false)} onSaved={() => { setEditOpen(false); load(); }} />
      <TaskFormDialog open={!!taskForm} project={project} task={taskForm?.task} defaultStatus={taskForm?.status}
        onClose={() => setTaskForm(null)} onSaved={() => { setTaskForm(null); load(); }} />
      <TaskDrawer taskId={taskId} open={!!taskId} onClose={closeDrawer} onChanged={load}
        onEdit={(t) => setTaskForm({ task: t })} onDelete={deleteTask} />
    </Box>
  );
};

export default ProjectDetail;
