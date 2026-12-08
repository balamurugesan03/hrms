import React, { useEffect, useMemo, useState } from 'react';
import {
  Dialog, DialogTitle, DialogContent, DialogActions, Button, Grid, TextField, MenuItem,
  Autocomplete, Chip, FormControlLabel, Checkbox, Typography, Alert,
} from '@mui/material';
import { attendanceApi } from '../../api/index';
import toast from 'react-hot-toast';

const MONTHS = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
const STATUSES = [
  { value: 'present', label: 'Present' },
  { value: 'absent', label: 'Absent' },
  { value: 'half_day', label: 'Half Day' },
  { value: 'on_leave', label: 'On Leave' },
  { value: 'holiday', label: 'Holiday' },
];
const iso = (d) => d.toLocaleDateString('en-CA'); // YYYY-MM-DD in local time
const monthBounds = (m, y) => ({ from: iso(new Date(y, m - 1, 1)), to: iso(new Date(y, m, 0)) });

const countDays = (from, to, skipSundays) => {
  if (!from || !to) return 0;
  const [fy, fm, fd] = from.split('-').map(Number);
  const [ty, tm, td] = to.split('-').map(Number);
  const end = new Date(ty, tm - 1, td);
  let n = 0;
  for (let d = new Date(fy, fm - 1, fd); d <= end; d.setDate(d.getDate() + 1)) {
    if (!(skipSundays && d.getDay() === 0)) n++;
  }
  return n;
};

const initialForm = () => {
  const now = new Date();
  return {
    month: now.getMonth() + 1, year: now.getFullYear(),
    ...monthBounds(now.getMonth() + 1, now.getFullYear()),
    employees: [], attendanceStatus: 'present',
    skipSundays: true, skipHolidays: true, overwrite: false,
  };
};

// Mark a whole month (or any date range) at once for all employees or selected ones
const BulkAttendanceDialog = ({ open, onClose, onDone, employees }) => {
  const [form, setForm] = useState(initialForm);
  const [saving, setSaving] = useState(false);

  useEffect(() => { if (open) setForm(initialForm()); }, [open]);

  const set = (patch) => setForm((f) => ({ ...f, ...patch }));
  const setMonthYear = (month, year) => set({ month, year, ...monthBounds(month, year) });
  const days = useMemo(() => countDays(form.from, form.to, form.skipSundays), [form.from, form.to, form.skipSundays]);
  const who = form.employees.length ? `${form.employees.length} selected employee(s)` : 'all active employees';

  const submit = async () => {
    if (!form.from || !form.to) { toast.error('Select From and To dates'); return; }
    if (form.to < form.from) { toast.error('To date must be on or after From date'); return; }
    setSaving(true);
    try {
      const { data } = await attendanceApi.bulkRange({
        from: form.from, to: form.to, employees: form.employees,
        attendanceStatus: form.attendanceStatus,
        skipSundays: form.skipSundays, skipHolidays: form.skipHolidays, overwrite: form.overwrite,
      });
      toast.success(data.message || 'Attendance marked');
      onDone?.({ month: form.month, year: form.year });
      onClose();
    } catch {}
    finally { setSaving(false); }
  };

  return (
    <Dialog open={open} onClose={onClose} maxWidth="sm" fullWidth PaperProps={{ sx: { borderRadius: 3 } }}>
      <DialogTitle fontWeight={600}>Bulk Mark Attendance</DialogTitle>
      <DialogContent sx={{ pt: 2 }}>
        <Grid container spacing={2} sx={{ mt: 0 }}>
          <Grid item xs={6}>
            <TextField select label="Month" fullWidth size="small" value={form.month} onChange={(e) => setMonthYear(Number(e.target.value), form.year)}>
              {MONTHS.map((m, i) => <MenuItem key={m} value={i + 1}>{m}</MenuItem>)}
            </TextField>
          </Grid>
          <Grid item xs={6}>
            <TextField select label="Year" fullWidth size="small" value={form.year} onChange={(e) => setMonthYear(form.month, Number(e.target.value))}>
              {Array.from({ length: 5 }, (_, i) => new Date().getFullYear() - 3 + i).map((y) => <MenuItem key={y} value={y}>{y}</MenuItem>)}
            </TextField>
          </Grid>
          <Grid item xs={6}>
            <TextField label="From" type="date" fullWidth size="small" value={form.from} onChange={(e) => set({ from: e.target.value })} InputLabelProps={{ shrink: true }} />
          </Grid>
          <Grid item xs={6}>
            <TextField label="To" type="date" fullWidth size="small" value={form.to} onChange={(e) => set({ to: e.target.value })} InputLabelProps={{ shrink: true }} />
          </Grid>
          <Grid item xs={12}>
            <Autocomplete
              multiple size="small" options={employees}
              value={employees.filter((e) => form.employees.includes(e._id))}
              onChange={(_, picked) => set({ employees: picked.map((e) => e._id) })}
              getOptionLabel={(e) => `${e.firstName} ${e.lastName} (${e.employeeId})`}
              isOptionEqualToValue={(o, v) => o._id === v._id}
              renderTags={(value, getTagProps) => value.map((e, i) => <Chip size="small" label={`${e.firstName} ${e.lastName}`} {...getTagProps({ index: i })} key={e._id} />)}
              renderInput={(params) => <TextField {...params} label="Employees" placeholder={form.employees.length ? '' : 'All active employees'} helperText="Leave empty for all active employees" />}
            />
          </Grid>
          <Grid item xs={12} sm={6}>
            <TextField select label="Status" fullWidth size="small" value={form.attendanceStatus} onChange={(e) => set({ attendanceStatus: e.target.value })}>
              {STATUSES.map((o) => <MenuItem key={o.value} value={o.value}>{o.label}</MenuItem>)}
            </TextField>
          </Grid>
          <Grid item xs={12}>
            <FormControlLabel control={<Checkbox size="small" checked={form.skipSundays} onChange={(e) => set({ skipSundays: e.target.checked })} />} label="Skip Sundays" />
            <FormControlLabel control={<Checkbox size="small" checked={form.skipHolidays} onChange={(e) => set({ skipHolidays: e.target.checked })} />} label="Skip company holidays" />
            <FormControlLabel control={<Checkbox size="small" checked={form.overwrite} onChange={(e) => set({ overwrite: e.target.checked })} />} label="Overwrite days already marked" />
            {!form.overwrite && (
              <Typography variant="caption" color="text.secondary" display="block">
                Days that already have attendance (punches, leave, earlier marks) are kept as they are.
              </Typography>
            )}
          </Grid>
          <Grid item xs={12}>
            <Alert severity={form.overwrite ? 'warning' : 'info'} sx={{ py: 0 }}>
              {`Marks ${days} day(s) as ${STATUSES.find((s) => s.value === form.attendanceStatus)?.label} for ${who}`}
              {form.overwrite ? ', replacing any existing records.' : '.'}
              {' '}To cut days for someone later, pick that employee and the dates, choose Absent and tick Overwrite, or edit the records one by one.
            </Alert>
          </Grid>
        </Grid>
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2.5, gap: 1 }}>
        <Button onClick={onClose} variant="outlined">Cancel</Button>
        <Button onClick={submit} variant="contained" disabled={saving || !days}>{saving ? 'Marking...' : 'Mark Attendance'}</Button>
      </DialogActions>
    </Dialog>
  );
};

export default BulkAttendanceDialog;
