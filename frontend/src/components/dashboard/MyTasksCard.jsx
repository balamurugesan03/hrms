import React, { useEffect, useState } from 'react';
import { Card, CardContent, Box, Typography, Button, Skeleton, Divider } from '@mui/material';
import ArrowForwardIcon from '@mui/icons-material/ArrowForward';
import AccountTreeIcon from '@mui/icons-material/AccountTree';
import { useNavigate } from 'react-router-dom';
import { projectApi } from '../../api/index';
import { ProgressLine, TaskStatusChip } from '../../pages/projects/ProjectBits';
import { dueLabel, isOverdue } from '../../pages/projects/projectMeta';

const PRIORITY_RANK = { critical: 0, high: 1, medium: 2, low: 3 };

// Employee dashboard: open tasks, most urgent first (overdue, then by due date and priority)
const MyTasksCard = () => {
  const navigate = useNavigate();
  const [tasks, setTasks] = useState([]);
  const [counts, setCounts] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    Promise.all([projectApi.myTasks({ status: 'open' }), projectApi.getSummary()])
      .then(([t, s]) => {
        const list = [...t.data.data].sort((a, b) => {
          const ad = a.dueDate ? new Date(a.dueDate).getTime() : Infinity;
          const bd = b.dueDate ? new Date(b.dueDate).getTime() : Infinity;
          return ad - bd || (PRIORITY_RANK[a.priority] ?? 9) - (PRIORITY_RANK[b.priority] ?? 9);
        });
        setTasks(list);
        setCounts(s.data.data.myTasks);
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  const shown = tasks.slice(0, 5);

  return (
    <Card sx={{ height: '100%' }}>
      <CardContent>
        <Box sx={{ display: 'flex', alignItems: 'center', mb: 1.5 }}>
          <Typography variant="h6" fontWeight={600}>My Tasks</Typography>
          <Button size="small" endIcon={<ArrowForwardIcon />} sx={{ ml: 'auto' }} onClick={() => navigate('/projects')}>View all</Button>
        </Box>

        {counts && (
          <Box sx={{ display: 'flex', gap: 3, mb: 1.5 }}>
            {[
              { label: 'Open', value: counts.open, color: 'text.primary' },
              { label: 'Due this week', value: counts.dueThisWeek, color: 'warning.main' },
              { label: 'Overdue', value: counts.overdue, color: 'error.main' },
              { label: 'In review', value: counts.inReview, color: 'secondary.main' },
            ].map((c) => (
              <Box key={c.label}>
                <Typography variant="h6" fontWeight={700} color={c.color} lineHeight={1.2}>{c.value}</Typography>
                <Typography variant="caption" color="text.secondary">{c.label}</Typography>
              </Box>
            ))}
          </Box>
        )}

        {loading ? (
          <><Skeleton height={48} /><Skeleton height={48} /><Skeleton height={48} /></>
        ) : shown.length === 0 ? (
          <Box sx={{ py: 3, textAlign: 'center', color: 'text.secondary' }}>
            <AccountTreeIcon sx={{ fontSize: 32, opacity: 0.4 }} />
            <Typography variant="body2">No open tasks. You're all caught up.</Typography>
          </Box>
        ) : shown.map((t, idx) => (
          <React.Fragment key={t._id}>
            {idx > 0 && <Divider />}
            <Box
              onClick={() => navigate(`/projects/${t.project?._id}?task=${t._id}`)}
              sx={{ py: 1.25, px: 1, mx: -1, borderRadius: 2, cursor: 'pointer', '&:hover': { bgcolor: 'action.hover' } }}
            >
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                <Typography variant="body2" fontWeight={600} noWrap sx={{ flex: 1, minWidth: 0 }}>{t.title}</Typography>
                <TaskStatusChip value={t.status} />
              </Box>
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, mt: 0.5 }}>
                <Typography variant="caption" color="text.secondary" noWrap sx={{ maxWidth: '45%' }}>{t.project?.name}</Typography>
                <Typography variant="caption" color={isOverdue(t) ? 'error.main' : 'text.secondary'} fontWeight={isOverdue(t) ? 700 : 400} noWrap>
                  {t.status === 'review' ? 'Awaiting review' : dueLabel(t.dueDate)}
                </Typography>
                <Box sx={{ flex: 1, minWidth: 80 }}><ProgressLine value={t.progress} height={4} /></Box>
              </Box>
            </Box>
          </React.Fragment>
        ))}
      </CardContent>
    </Card>
  );
};

export default MyTasksCard;
