import React, { useCallback, useEffect, useState } from 'react';
import {
  Box, Button, Grid, Card, CardActionArea, CardContent, Typography, Tabs, Tab, TextField,
  InputAdornment, Skeleton, Paper,
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import SearchIcon from '@mui/icons-material/Search';
import { useNavigate } from 'react-router-dom';
import { projectApi } from '../../api/index';
import { useAuth } from '../../contexts/AuthContext';
import PageHeader from '../../components/common/PageHeader';
import useDebounce from '../../hooks/useDebounce';
import { formatDate } from '../../utils/helpers';
import { ProjectStatusChip, PriorityChip, ProgressLine, MemberAvatars, TaskStatusChip } from './ProjectBits';
import { dueLabel, isOverdue } from './projectMeta';
import ProjectFormDialog from './ProjectFormDialog';
import TaskDrawer from './TaskDrawer';

const Stat = ({ label, value, color = 'text.primary' }) => (
  <Paper variant="outlined" sx={{ p: 2, borderRadius: 3 }}>
    <Typography variant="caption" color="text.secondary" fontWeight={600} sx={{ textTransform: 'uppercase', letterSpacing: 0.5 }}>{label}</Typography>
    <Typography variant="h5" fontWeight={700} color={color}>{value ?? 0}</Typography>
  </Paper>
);

const ProjectsPage = () => {
  const { user } = useAuth();
  const navigate = useNavigate();
  const isHR = ['super_admin', 'hr_manager'].includes(user?.role);
  const [tab, setTab] = useState(isHR ? 'projects' : 'tasks');
  const [status, setStatus] = useState('');
  const [search, setSearch] = useState('');
  const debounced = useDebounce(search, 400);
  const [projects, setProjects] = useState([]);
  const [tasks, setTasks] = useState([]);
  const [summary, setSummary] = useState(null);
  const [loading, setLoading] = useState(true);
  const [openForm, setOpenForm] = useState(false);
  const [taskId, setTaskId] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [p, s, t] = await Promise.all([
        projectApi.getAll({ status: status || undefined, search: debounced || undefined }),
        projectApi.getSummary(),
        user?.employee ? projectApi.myTasks({ status: 'all' }) : Promise.resolve({ data: { data: [] } }),
      ]);
      setProjects(p.data.data); setSummary(s.data.data); setTasks(t.data.data);
    } catch { /* toast shown by api */ } finally { setLoading(false); }
  }, [status, debounced, user?.employee]);

  useEffect(() => { load(); }, [load]);
  const closeDrawer = useCallback(() => setTaskId(null), []);

  const my = summary?.myTasks;
  return (
    <Box>
      <PageHeader
        title="Projects"
        subtitle={isHR ? 'Plan projects, assign work and review results' : 'Your projects and assigned tasks'}
        action={isHR && <Button variant="contained" startIcon={<AddIcon />} onClick={() => setOpenForm(true)}>New Project</Button>}
      />

      <Grid container spacing={2} sx={{ mb: 3 }}>
        {my ? (<>
          <Grid item xs={6} md={3}><Stat label="Open tasks" value={my.open} /></Grid>
          <Grid item xs={6} md={3}><Stat label="Due this week" value={my.dueThisWeek} color="warning.main" /></Grid>
          <Grid item xs={6} md={3}><Stat label="Overdue" value={my.overdue} color="error.main" /></Grid>
          <Grid item xs={6} md={3}><Stat label="Completed" value={my.done} color="success.main" /></Grid>
        </>) : (<>
          <Grid item xs={6} md={3}><Stat label="Projects" value={summary?.projects?.total} /></Grid>
          <Grid item xs={6} md={3}><Stat label="In progress" value={summary?.projects?.in_progress} color="primary.main" /></Grid>
          <Grid item xs={6} md={3}><Stat label="Pending reviews" value={summary?.pendingReviews} color="secondary.main" /></Grid>
          <Grid item xs={6} md={3}><Stat label="Overdue tasks" value={summary?.overdueTasks} color="error.main" /></Grid>
        </>)}
      </Grid>

      {user?.employee && (
        <Tabs value={tab} onChange={(_, v) => setTab(v)} sx={{ mb: 2 }}>
          <Tab value="tasks" label="My Tasks" />
          <Tab value="projects" label="Projects" />
        </Tabs>
      )}

      {tab === 'tasks' && user?.employee ? (
        <Paper variant="outlined" sx={{ borderRadius: 3 }}>
          {loading ? <Box sx={{ p: 2 }}><Skeleton height={60} /><Skeleton height={60} /></Box> : tasks.length === 0 ? (
            <Typography color="text.secondary" sx={{ p: 4, textAlign: 'center' }}>No tasks assigned to you yet</Typography>
          ) : tasks.map((t) => (
            <Box key={t._id} onClick={() => setTaskId(t._id)} sx={{ display: 'flex', alignItems: 'center', gap: 2, px: 2.5, py: 1.75, borderBottom: 1, borderColor: 'divider', cursor: 'pointer', '&:hover': { bgcolor: 'action.hover' } }}>
              <Box sx={{ flex: 1, minWidth: 0 }}>
                <Typography variant="body2" fontWeight={600} noWrap>{t.title}</Typography>
                <Typography variant="caption" color="text.secondary">{t.project?.code} · {t.project?.name}</Typography>
              </Box>
              <Box sx={{ width: 140, display: { xs: 'none', sm: 'block' } }}><ProgressLine value={t.status === 'done' ? 100 : t.progress} /></Box>
              <Typography variant="caption" sx={{ width: 110, display: { xs: 'none', md: 'block' } }} color={isOverdue(t) ? 'error.main' : 'text.secondary'} fontWeight={isOverdue(t) ? 700 : 400}>
                {t.status === 'done' ? 'Completed' : dueLabel(t.dueDate)}
              </Typography>
              <PriorityChip value={t.priority} />
              <TaskStatusChip value={t.status} />
            </Box>
          ))}
        </Paper>
      ) : (
        <>
          <Box sx={{ display: 'flex', gap: 1.5, mb: 2, flexWrap: 'wrap' }}>
            <TextField size="small" placeholder="Search name, code, client" value={search} onChange={(e) => setSearch(e.target.value)} sx={{ minWidth: 260 }}
              InputProps={{ startAdornment: <InputAdornment position="start"><SearchIcon fontSize="small" /></InputAdornment> }} />
            <Tabs value={status} onChange={(_, v) => setStatus(v)} variant="scrollable">
              <Tab value="" label="All" />
              <Tab value="planning" label="Planning" />
              <Tab value="in_progress" label="In progress" />
              <Tab value="on_hold" label="On hold" />
              <Tab value="completed" label="Completed" />
            </Tabs>
          </Box>
          <Grid container spacing={2}>
            {loading && [1, 2, 3].map((i) => <Grid item xs={12} md={6} lg={4} key={i}><Skeleton variant="rounded" height={190} /></Grid>)}
            {!loading && projects.length === 0 && (
              <Grid item xs={12}><Typography color="text.secondary" sx={{ p: 4, textAlign: 'center' }}>No projects found</Typography></Grid>
            )}
            {!loading && projects.map((p) => (
              <Grid item xs={12} md={6} lg={4} key={p._id}>
                <Card variant="outlined" sx={{ borderRadius: 3, height: '100%', transition: 'box-shadow .2s', '&:hover': { boxShadow: 3 } }}>
                  <CardActionArea onClick={() => navigate(`/projects/${p._id}`)} sx={{ height: '100%' }}>
                    <CardContent>
                      <Box sx={{ display: 'flex', justifyContent: 'space-between', mb: 1 }}>
                        <Typography variant="caption" color="text.secondary" fontWeight={700}>{p.code}</Typography>
                        <ProjectStatusChip value={p.status} />
                      </Box>
                      <Typography variant="subtitle1" fontWeight={700} noWrap>{p.name}</Typography>
                      <Typography variant="body2" color="text.secondary" noWrap sx={{ mb: 2 }}>{p.client || 'Internal'}{p.manager ? ` · PM: ${p.manager.name}` : ''}</Typography>
                      <ProgressLine value={p.stats.progress} />
                      <Typography variant="caption" color="text.secondary">
                        {p.stats.done}/{p.stats.total} tasks done{p.stats.review ? ` · ${p.stats.review} in review` : ''}{p.stats.overdue ? ` · ${p.stats.overdue} overdue` : ''}
                      </Typography>
                      <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', mt: 2 }}>
                        <Box sx={{ display: 'flex', gap: 1, alignItems: 'center' }}>
                          <PriorityChip value={p.priority} />
                          <Typography variant="caption" color="text.secondary">{p.dueDate ? `Due ${formatDate(p.dueDate)}` : ''}</Typography>
                        </Box>
                        <MemberAvatars members={p.members} max={4} size={26} />
                      </Box>
                    </CardContent>
                  </CardActionArea>
                </Card>
              </Grid>
            ))}
          </Grid>
        </>
      )}

      <ProjectFormDialog open={openForm} isHR={isHR} onClose={() => setOpenForm(false)} onSaved={(p) => { setOpenForm(false); navigate(`/projects/${p._id}`); }} />
      <TaskDrawer taskId={taskId} open={!!taskId} onClose={closeDrawer} onChanged={load} />
    </Box>
  );
};

export default ProjectsPage;
