import React from 'react';
import { Box, Chip, LinearProgress, Typography, Avatar, AvatarGroup, Tooltip } from '@mui/material';
import FlagIcon from '@mui/icons-material/Flag';
import { priority, projectStatus, taskStatus, empName } from './projectMeta';
import { getInitials, getApiUrl } from '../../utils/helpers';

const tint = (hex) => `${hex}1f`;

export const PriorityChip = ({ value, size = 'small' }) => {
  const p = priority(value);
  return (
    <Chip
      size={size}
      icon={<FlagIcon sx={{ fontSize: '14px !important', color: `${p.color} !important` }} />}
      label={p.label}
      sx={{ height: 22, fontSize: 11, fontWeight: 600, bgcolor: tint(p.color), color: p.color }}
    />
  );
};

const DotChip = ({ meta }) => (
  <Chip
    size="small"
    label={(
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}>
        <Box sx={{ width: 7, height: 7, borderRadius: '50%', bgcolor: meta.color }} />
        {meta.label}
      </Box>
    )}
    sx={{ height: 22, fontSize: 11, fontWeight: 600, bgcolor: tint(meta.color), color: meta.color }}
  />
);

export const ProjectStatusChip = ({ value }) => <DotChip meta={projectStatus(value)} />;
export const TaskStatusChip = ({ value }) => <DotChip meta={taskStatus(value)} />;

export const ProgressLine = ({ value = 0, showLabel = true, height = 6, color }) => {
  const v = Math.max(0, Math.min(100, Math.round(value)));
  const barColor = color || (v >= 100 ? '#10b981' : v >= 60 ? '#1976d2' : v >= 25 ? '#3b82f6' : '#94a3b8');
  return (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.25, width: '100%' }}>
      <LinearProgress
        variant="determinate"
        value={v}
        sx={{
          flex: 1, height, borderRadius: height,
          bgcolor: 'action.hover',
          '& .MuiLinearProgress-bar': { borderRadius: height, bgcolor: barColor },
        }}
      />
      {showLabel && <Typography variant="caption" fontWeight={700} sx={{ minWidth: 34, textAlign: 'right' }}>{v}%</Typography>}
    </Box>
  );
};

const photoUrl = (e) => (e?.photo ? getApiUrl(`uploads/photos/${e.photo}`) : undefined);

export const EmpAvatar = ({ employee, size = 28, sx = {} }) => (
  <Tooltip title={employee ? empName(employee) : 'Unassigned'}>
    <Avatar src={photoUrl(employee)} sx={{ width: size, height: size, fontSize: size * 0.4, fontWeight: 600, bgcolor: employee ? 'primary.main' : 'action.disabled', ...sx }}>
      {employee ? getInitials(empName(employee)) : '?'}
    </Avatar>
  </Tooltip>
);

export const MemberAvatars = ({ members = [], max = 5, size = 28 }) => (
  <AvatarGroup max={max} sx={{ justifyContent: 'flex-end', '& .MuiAvatar-root': { width: size, height: size, fontSize: size * 0.4, borderWidth: 2 } }}>
    {members.filter((m) => m.employee).map((m) => (
      <Tooltip key={m.employee._id} title={`${empName(m.employee)} · ${m.role}`}>
        <Avatar src={photoUrl(m.employee)} sx={{ bgcolor: 'primary.main', fontWeight: 600 }}>{getInitials(empName(m.employee))}</Avatar>
      </Tooltip>
    ))}
  </AvatarGroup>
);
