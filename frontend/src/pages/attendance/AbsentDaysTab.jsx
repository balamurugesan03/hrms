import React, { useState, useEffect } from 'react';
import { Box, Grid, Typography, Chip } from '@mui/material';
import EventBusyIcon from '@mui/icons-material/EventBusy';
import HourglassBottomIcon from '@mui/icons-material/HourglassBottom';
import FunctionsIcon from '@mui/icons-material/Functions';
import { attendanceApi } from '../../api/index';
import DataTable from '../../components/common/DataTable';
import StatCard from '../../components/common/StatCard';
import { formatDate } from '../../utils/helpers';
import { useAuth } from '../../contexts/AuthContext';

const TYPE_LABELS = {
  no_punch: { label: 'No punch', color: 'error' },
  marked_absent: { label: 'Marked absent', color: 'error' },
  half_day: { label: 'Half day', color: 'warning' },
};

// One employee's absent days in the selected month: date, weekday and why it counts.
// Sundays, holidays and approved leave are not absences (same rules as payroll LOP).
const AbsentDaysTab = ({ month, year, employee }) => {
  const { user } = useAuth();
  const isEmployee = user?.role === 'employee';
  const employeeId = isEmployee ? user?.employee : employee;
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!employeeId) { setData(null); return; }
    let cancelled = false;
    setLoading(true);
    attendanceApi.getAbsentDays({ employee: employeeId, month, year })
      .then(({ data: res }) => { if (!cancelled) setData(res.data); })
      .catch(() => { if (!cancelled) setData(null); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [employeeId, month, year]);

  if (!employeeId) {
    return (
      <Box sx={{ py: 8, textAlign: 'center' }}>
        <EventBusyIcon sx={{ fontSize: 48, color: 'text.disabled' }} />
        <Typography color="text.secondary">Select an employee to see their absent days</Typography>
      </Box>
    );
  }

  const columns = [
    { field: 'sno', headerName: '#', width: 50, renderCell: ({ row }) => data.days.indexOf(row) + 1 },
    { field: 'date', headerName: 'Date', width: 130, renderCell: ({ value }) => formatDate(value) },
    { field: 'day', headerName: 'Day', width: 120 },
    {
      field: 'type', headerName: 'Type', width: 140,
      renderCell: ({ value }) => <Chip size="small" variant="outlined" label={TYPE_LABELS[value]?.label || value} color={TYPE_LABELS[value]?.color || 'default'} />,
    },
    { field: 'count', headerName: 'Days', width: 70 },
    {
      field: 'notes', headerName: 'Punch / Notes', minWidth: 180,
      renderCell: ({ row }) => [row.checkIn && `In ${row.checkIn}`, row.checkOut && `Out ${row.checkOut}`, row.notes].filter(Boolean).join(' · ') || '-',
    },
  ];

  const s = data?.summary;
  return (
    <Box>
      {data && (
        <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
          {data.employee.firstName} {data.employee.lastName} ({data.employee.employeeId}) · {formatDate(data.from)} – {formatDate(data.to)}
          {' '}· Sundays, holidays and approved leave are not counted
        </Typography>
      )}
      <Grid container spacing={2.5} sx={{ mb: 2 }}>
        <Grid item xs={12} sm={4}><StatCard title="Total Absent Days" value={s?.totalAbsent ?? 0} icon={<FunctionsIcon />} color="error" loading={loading} /></Grid>
        <Grid item xs={6} sm={4}><StatCard title="Full Days" value={s?.fullDays ?? 0} icon={<EventBusyIcon />} color="error" loading={loading} /></Grid>
        <Grid item xs={6} sm={4}><StatCard title="Half Days" value={s?.halfDays ?? 0} icon={<HourglassBottomIcon />} color="warning" loading={loading} /></Grid>
      </Grid>
      <DataTable columns={columns} rows={data?.days || []} loading={loading} emptyMessage="No absent days in this month" />
    </Box>
  );
};

export default AbsentDaysTab;
