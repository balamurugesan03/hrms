import React, { useState, useEffect, useCallback } from 'react';
import {
  Box, Dialog, DialogTitle, DialogContent, IconButton, Typography, Avatar, Grid, Paper, TextField,
  MenuItem, Button, Tooltip, CircularProgress, Divider,
} from '@mui/material';
import { alpha, useTheme } from '@mui/material/styles';
import CloseIcon from '@mui/icons-material/Close';
import ChevronLeftIcon from '@mui/icons-material/ChevronLeft';
import ChevronRightIcon from '@mui/icons-material/ChevronRight';
import toast from 'react-hot-toast';
import { attendanceApi } from '../../api/index';
import { ATTENDANCE_STATUS_OPTIONS } from '../../utils/helpers';
import ConfirmDialog from '../../components/common/ConfirmDialog';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

// Colour + label for every status a calendar day can have
const STATUS_META = {
  present: { label: 'Present', color: 'success' },
  absent: { label: 'Absent', color: 'error' },
  half_day: { label: 'Half Day', color: 'info' },
  late: { label: 'Late', color: 'warning' },
  on_leave: { label: 'Leave', color: 'secondary' },
  holiday: { label: 'Holiday', color: 'primary' },
  weekend: { label: 'Week Off', color: 'grey' },
  upcoming: { label: '', color: 'none' },
  not_employed: { label: '—', color: 'none' },
};

const EDIT_STATUSES = [...ATTENDANCE_STATUS_OPTIONS, { value: 'weekend', label: 'Week Off' }];

const useStatusColor = () => {
  const theme = useTheme();
  return (status) => {
    const c = STATUS_META[status]?.color;
    if (!c || c === 'none') return null;
    if (c === 'grey') return theme.palette.grey[500];
    return theme.palette[c].main;
  };
};

const SummaryTile = ({ label, value, color }) => (
  <Paper variant="outlined" sx={{ p: 1.5, borderRadius: 2, borderLeft: 4, borderLeftColor: color || 'divider', height: '100%' }}>
    <Typography variant="h5" fontWeight={700} sx={{ color }}>{value}</Typography>
    <Typography variant="caption" color="text.secondary">{label}</Typography>
  </Paper>
);

/**
 * One employee's month on a calendar: every day coloured by status, with totals on top.
 * HR / admins can click a day to change its status, punch times or notes, or clear the record.
 */
const EmployeeAttendanceCalendar = ({ open, onClose, employeeId, initialMonth, initialYear, canEdit, onChanged }) => {
  const statusColor = useStatusColor();
  const [month, setMonth] = useState(initialMonth || new Date().getMonth() + 1);
  const [year, setYear] = useState(initialYear || new Date().getFullYear());
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [selected, setSelected] = useState(null); // day object being edited
  const [form, setForm] = useState({ attendanceStatus: 'present', checkIn: '', checkOut: '', notes: '' });
  const [saving, setSaving] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);

  useEffect(() => {
    if (open) {
      setMonth(initialMonth || new Date().getMonth() + 1);
      setYear(initialYear || new Date().getFullYear());
      setSelected(null);
    }
  }, [open, employeeId, initialMonth, initialYear]);

  const load = useCallback(async () => {
    if (!open || !employeeId) return;
    setLoading(true);
    try {
      const { data: res } = await attendanceApi.getCalendar({ employee: employeeId, month, year });
      setData(res.data);
    } catch {
      setData(null);
    } finally {
      setLoading(false);
    }
  }, [open, employeeId, month, year]);

  useEffect(() => { load(); }, [load]);

  const shiftMonth = (delta) => {
    const d = new Date(year, month - 1 + delta, 1);
    setMonth(d.getMonth() + 1);
    setYear(d.getFullYear());
    setSelected(null);
  };

  const pickDay = (day) => {
    if (!canEdit || day.status === 'not_employed') return;
    setSelected(day);
    const r = day.record;
    const fallback = ['upcoming', 'not_employed'].includes(day.status) ? 'present' : day.status;
    setForm({
      attendanceStatus: r?.attendanceStatus || fallback,
      checkIn: r?.checkIn || '',
      checkOut: r?.checkOut || '',
      notes: r?.notes || '',
    });
  };

  const afterChange = async (msg) => {
    toast.success(msg);
    await load();
    onChanged?.();
  };

  const save = async () => {
    if (!selected) return;
    setSaving(true);
    try {
      if (selected.record?._id) {
        await attendanceApi.update(selected.record._id, form);
      } else {
        await attendanceApi.mark({ employee: employeeId, date: selected.date, ...form });
      }
      setSelected(null);
      await afterChange('Attendance saved');
    } catch {
      // axios interceptor shows the error
    } finally {
      setSaving(false);
    }
  };

  const clearRecord = async () => {
    if (!selected?.record?._id) return;
    try {
      await attendanceApi.remove(selected.record._id);
      setConfirmClear(false);
      setSelected(null);
      await afterChange('Attendance record removed');
    } catch {}
  };

  const emp = data?.employee;
  const s = data?.summary;
  const firstWeekday = new Date(year, month - 1, 1).getDay();
  const todayKey = new Date().toLocaleDateString('en-CA');

  return (
    <Dialog open={open} onClose={onClose} maxWidth="lg" fullWidth PaperProps={{ sx: { borderRadius: 3 } }}>
      <DialogTitle sx={{ display: 'flex', alignItems: 'center', gap: 1.5, pb: 1 }}>
        <Avatar sx={{ bgcolor: 'primary.main', width: 40, height: 40, fontSize: 14 }}>
          {emp ? `${emp.firstName?.[0] || ''}${emp.lastName?.[0] || ''}` : ''}
        </Avatar>
        <Box sx={{ flex: 1, minWidth: 0 }}>
          <Typography variant="h6" fontWeight={600} noWrap>{emp ? `${emp.firstName} ${emp.lastName}` : 'Attendance'}</Typography>
          <Typography variant="caption" color="text.secondary">
            {[emp?.employeeId, emp?.department?.departmentName, emp?.designation?.designationName].filter(Boolean).join(' · ')}
          </Typography>
        </Box>
        <IconButton onClick={() => shiftMonth(-1)}><ChevronLeftIcon /></IconButton>
        <TextField select size="small" value={month} onChange={(e) => { setMonth(Number(e.target.value)); setSelected(null); }} sx={{ width: 130 }}>
          {MONTHS.map((m, i) => <MenuItem key={m} value={i + 1}>{m}</MenuItem>)}
        </TextField>
        <TextField select size="small" value={year} onChange={(e) => { setYear(Number(e.target.value)); setSelected(null); }} sx={{ width: 95 }}>
          {Array.from({ length: 6 }, (_, i) => new Date().getFullYear() - 4 + i).map((y) => <MenuItem key={y} value={y}>{y}</MenuItem>)}
        </TextField>
        <IconButton onClick={() => shiftMonth(1)}><ChevronRightIcon /></IconButton>
        <IconButton onClick={onClose} sx={{ ml: 1 }}><CloseIcon /></IconButton>
      </DialogTitle>

      <DialogContent>
        {s && (
          <Grid container spacing={1.5} sx={{ mb: 2 }}>
            <Grid item xs={6} sm={3} md={1.5}><SummaryTile label="Present" value={s.present} color={statusColor('present')} /></Grid>
            <Grid item xs={6} sm={3} md={1.5}><SummaryTile label="Absent" value={s.absent} color={statusColor('absent')} /></Grid>
            <Grid item xs={6} sm={3} md={1.5}><SummaryTile label="Half Day" value={s.halfDay} color={statusColor('half_day')} /></Grid>
            <Grid item xs={6} sm={3} md={1.5}><SummaryTile label="Late" value={s.late} color={statusColor('late')} /></Grid>
            <Grid item xs={6} sm={3} md={1.5}><SummaryTile label="Leave" value={s.onLeave} color={statusColor('on_leave')} /></Grid>
            <Grid item xs={6} sm={3} md={1.5}><SummaryTile label="Holiday" value={s.holiday} color={statusColor('holiday')} /></Grid>
            <Grid item xs={6} sm={3} md={1.5}><SummaryTile label="Week Off" value={s.weeklyOff} color={statusColor('weekend')} /></Grid>
            <Grid item xs={6} sm={3} md={1.5}><SummaryTile label={`Days worked · ${s.workingHours}h`} value={s.presentDays} /></Grid>
          </Grid>
        )}

        <Box sx={{ display: 'flex', gap: 2, flexDirection: { xs: 'column', md: 'row' } }}>
          <Box sx={{ flex: 1, position: 'relative' }}>
            {loading && (
              <Box sx={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1, bgcolor: (t) => alpha(t.palette.background.paper, 0.6) }}>
                <CircularProgress size={28} />
              </Box>
            )}
            <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: 0.75 }}>
              {WEEKDAYS.map((w) => (
                <Typography key={w} variant="caption" fontWeight={600} color="text.secondary" align="center">{w}</Typography>
              ))}
              {Array.from({ length: firstWeekday }, (_, i) => <Box key={`pad${i}`} />)}
              {(data?.days || []).map((day) => {
                const color = statusColor(day.status);
                const isSel = selected?.date === day.date;
                const r = day.record;
                const clickable = canEdit && day.status !== 'not_employed';
                const tip = [
                  day.holidayName,
                  day.leave && `${day.leave.type || 'Leave'}${day.leave.halfDay ? ' (half day)' : ''}`,
                  r?.late && `${r.late.minutes} min late${r.late.reason ? ` · ${r.late.reason}` : ''}`,
                  r?.notes,
                  day.derived && day.status === 'absent' && 'No punch recorded',
                ].filter(Boolean).join(' — ');
                return (
                  <Tooltip key={day.date} title={tip} disableHoverListener={!tip}>
                    <Paper
                      variant="outlined"
                      onClick={() => pickDay(day)}
                      sx={{
                        minHeight: 78, p: 0.75, borderRadius: 1.5, cursor: clickable ? 'pointer' : 'default',
                        bgcolor: color ? alpha(color, 0.12) : 'transparent',
                        borderColor: isSel ? 'primary.main' : color ? alpha(color, 0.5) : 'divider',
                        borderWidth: isSel ? 2 : 1,
                        borderStyle: day.derived && color ? 'dashed' : 'solid',
                        opacity: day.status === 'not_employed' ? 0.4 : 1,
                        '&:hover': clickable ? { boxShadow: 2 } : {},
                        display: 'flex', flexDirection: 'column',
                      }}
                    >
                      <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <Typography variant="body2" fontWeight={day.date === todayKey ? 800 : 600}
                          sx={day.date === todayKey ? { color: 'primary.main', textDecoration: 'underline' } : {}}>
                          {Number(day.date.slice(8))}
                        </Typography>
                        {color && (
                          <Typography variant="caption" fontWeight={700} sx={{ color, fontSize: 10, lineHeight: 1.2 }}>
                            {STATUS_META[day.status]?.label}
                          </Typography>
                        )}
                      </Box>
                      {(r?.checkIn || r?.checkOut) && (
                        <Typography variant="caption" color="text.secondary" sx={{ fontSize: 10.5, mt: 'auto' }}>
                          {r.checkIn || '--:--'} – {r.checkOut || '--:--'}
                        </Typography>
                      )}
                      {!r && day.holidayName && (
                        <Typography variant="caption" color="text.secondary" noWrap sx={{ fontSize: 10.5, mt: 'auto' }}>{day.holidayName}</Typography>
                      )}
                      {!r && day.leave && (
                        <Typography variant="caption" color="text.secondary" noWrap sx={{ fontSize: 10.5, mt: 'auto' }}>{day.leave.type || 'Leave'}</Typography>
                      )}
                    </Paper>
                  </Tooltip>
                );
              })}
            </Box>
            <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 1.5 }}>
              Dashed border = no attendance record for that day (status comes from holidays, weekly off, approved leave, or no punch).
              {canEdit && ' Click a day to edit it.'}
            </Typography>
          </Box>

          {canEdit && (
            <Paper variant="outlined" sx={{ width: { xs: '100%', md: 280 }, p: 2, borderRadius: 2, alignSelf: 'flex-start' }}>
              {!selected ? (
                <Typography variant="body2" color="text.secondary">Select a day on the calendar to change its attendance.</Typography>
              ) : (
                <>
                  <Typography variant="subtitle1" fontWeight={600}>
                    {new Date(`${selected.date}T00:00:00`).toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'short', year: 'numeric' })}
                  </Typography>
                  <Typography variant="caption" color="text.secondary">
                    {selected.record ? 'Existing record' : 'No record yet — saving will create one'}
                  </Typography>
                  <Divider sx={{ my: 1.5 }} />
                  <TextField select label="Status" fullWidth size="small" sx={{ mb: 1.5 }} value={form.attendanceStatus}
                    onChange={(e) => setForm({ ...form, attendanceStatus: e.target.value })}>
                    {EDIT_STATUSES.map((o) => <MenuItem key={o.value} value={o.value}>{o.label}</MenuItem>)}
                  </TextField>
                  <Box sx={{ display: 'flex', gap: 1, mb: 1.5 }}>
                    <TextField label="Check In" type="time" size="small" fullWidth InputLabelProps={{ shrink: true }} value={form.checkIn}
                      onChange={(e) => setForm({ ...form, checkIn: e.target.value })} />
                    <TextField label="Check Out" type="time" size="small" fullWidth InputLabelProps={{ shrink: true }} value={form.checkOut}
                      onChange={(e) => setForm({ ...form, checkOut: e.target.value })} />
                  </Box>
                  <TextField label="Notes" fullWidth size="small" multiline rows={2} sx={{ mb: 2 }} value={form.notes}
                    onChange={(e) => setForm({ ...form, notes: e.target.value })} />
                  {selected.record?.late && (
                    <Typography variant="caption" color="warning.main" sx={{ display: 'block', mb: 1.5 }}>
                      {selected.record.late.minutes} min late · {selected.record.late.reason} ({selected.record.late.status})
                    </Typography>
                  )}
                  <Box sx={{ display: 'flex', gap: 1 }}>
                    <Button variant="contained" fullWidth onClick={save} disabled={saving}>{saving ? 'Saving…' : 'Save'}</Button>
                    <Button variant="outlined" onClick={() => setSelected(null)}>Cancel</Button>
                  </Box>
                  {selected.record && (
                    <Button color="error" size="small" fullWidth sx={{ mt: 1 }} onClick={() => setConfirmClear(true)}>Remove record</Button>
                  )}
                </>
              )}
            </Paper>
          )}
        </Box>
      </DialogContent>

      <ConfirmDialog
        open={confirmClear}
        title="Remove Attendance Record"
        message="Remove this day's attendance record? A past working day with no record counts as absent in payroll."
        onConfirm={clearRecord}
        onClose={() => setConfirmClear(false)}
      />
    </Dialog>
  );
};

export default EmployeeAttendanceCalendar;
