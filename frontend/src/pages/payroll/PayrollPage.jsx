import React, { useState, useEffect, useCallback } from 'react';
import {
  Box, Button, Grid, TextField, MenuItem, Typography, Dialog, DialogTitle,
  DialogContent, DialogActions, IconButton, Tooltip, Card, CardContent,
  List, ListItem, ListItemText, Divider, Alert, CircularProgress,
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import VisibilityIcon from '@mui/icons-material/Visibility';
import PaidIcon from '@mui/icons-material/Paid';
import PictureAsPdfIcon from '@mui/icons-material/PictureAsPdf';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import { payrollApi, employeeApi } from '../../api/index';
import DataTable from '../../components/common/DataTable';
import PageHeader from '../../components/common/PageHeader';
import StatusChip from '../../components/common/StatusChip';
import usePagination from '../../hooks/usePagination';
import { formatCurrency, formatDate, MONTHS, downloadBlob } from '../../utils/helpers';
import { useAuth } from '../../contexts/AuthContext';
import toast from 'react-hot-toast';

const fmtMins = (mins = 0) => `${Math.floor(mins / 60)}h ${mins % 60}m`;

// Same formulas as the server (services/payrollCalculator.js)
const isDA = (name = '') => /^\s*(da\b|dearness)/i.test(name);
const BALANCE_NAME = 'Other Allowance';
const ESI_ROW = /^ESI\b/i;
const PF_ROW = /^(E?PF\b|provident)/i;
const ESI_WAGE_LIMIT = 21000;
const num = (v) => (v === '' || v == null || Number.isNaN(Number(v)) ? null : Number(v));
const sumRows = (rows) => rows.reduce((n, r) => n + (Number(r.amount) || 0), 0);

/**
 * Gross is fixed. LOP = Gross / period days × LOP days; Payable Gross = Gross − LOP;
 * PF = PF Salary × payable ratio × PF %; ESI = ESI Salary × payable ratio × ESI % (0 above Rs. 21,000);
 * Net = Payable Gross + Overtime + Bonus − PF − ESI − other deductions.
 */
const calcPayroll = (form, summary, esiRule, defaults) => {
  const gross = Number(form.monthlyGross) || 0;
  const basic = Number(form.basicSalary) || 0;
  const da = Number(form.da) || 0;
  const named = form.allowances.filter((a) => a.name && Number(a.amount) > 0 && !isDA(a.name) && a.name !== BALANCE_NAME);
  const balance = gross - basic - da - sumRows(named); // "Other Allowance": the rest of the Gross
  const basicDA = basic + da;
  const days = summary?.daysInPeriod || 0;
  const lopDays = summary?.lopDays || 0;
  const payableDays = days ? Math.max(0, days - lopDays) : 0;
  const payRatio = days ? payableDays / days : 1;
  const payableGross = Math.round(gross * payRatio);
  const lop = gross - payableGross;
  const pfSalary = num(form.pfSalary) ?? basicDA;
  const esiSalary = num(form.esiSalary) ?? (esiRule === 'new' ? basicDA : gross);
  const pfRate = num(form.pfRate) ?? defaults.pf;
  const esiRate = num(form.esiRate) ?? defaults.esi;
  const pfWage = Math.round(pfSalary * payRatio);
  const esiWage = esiSalary > 0 && esiSalary <= ESI_WAGE_LIMIT ? Math.round(esiSalary * payRatio) : 0;
  const pf = Math.round((pfWage * pfRate) / 100);
  const esi = Math.round((esiWage * esiRate) / 100);
  const otherDeductions = sumRows(form.deductions.filter((d) => d.name && !ESI_ROW.test(d.name) && !PF_ROW.test(d.name) && !/^Loss of Pay/.test(d.name)));
  const overtime = Number(form.overtimePay) || 0;
  const bonus = Number(form.bonus) || 0;
  return {
    gross, balance, basicDA, payableDays, payRatio, payableGross, lop, perDay: days ? gross / days : 0,
    pfSalary, esiSalary, pfRate, esiRate, pfWage, esiWage, pf, esi, otherDeductions, overtime, bonus,
    net: Math.max(0, payableGross + overtime + bonus - pf - esi - otherDeductions),
    employerEsi: Math.round((esiWage * defaults.esiEmployer) / 100),
    contributions: [
      { name: 'Statutory Bonus (8.33%)', amount: Math.round(basicDA * 0.0833) },
      { name: 'EL', amount: Math.round((basicDA / 26) * 1.3) },
      { name: 'Gratuity', amount: Math.round(((basicDA / 26) * 15) / 12) },
    ],
  };
};

const DEFAULT_RATES = { pf: 12, esi: 0.75, esiEmployer: 3.25 };

// Structure from the employee's salary settings (editable for this month). Without a Basic, use 50% of Gross.
const structureFor = (emp = {}) => {
  const gross = Number(emp.salary) || 0;
  return {
    monthlyGross: gross,
    basicSalary: emp.basicSalary ?? Math.round(gross * 0.5),
    da: emp.da ?? 0,
    pfSalary: emp.pfSalary ?? '',
    esiSalary: emp.esiSalary ?? '',
    pfRate: emp.pfRate ?? '',
    esiRate: emp.esiRate ?? '',
    allowances: [],
    deductions: [{ name: 'Professional Tax', amount: gross ? 200 : 0 }],
  };
};

const newForm = () => ({
  employee: '', month: new Date().getMonth() + 1, year: new Date().getFullYear(),
  ...structureFor(), overtimePay: 0, bonus: 0, remarks: '',
});

// Attendance / leave / permission breakdown that drives Loss of Pay
const BreakdownGrid = ({ s }) => {
  const items = [
    ['Days in period', s.daysInPeriod],
    ['Working days', s.workingDays],
    ['Weekly off + Holidays', `${s.weeklyOffs ?? 0} + ${s.holidays ?? 0}`],
    ['Present', s.presentDays],
    ['Late days', s.lateDays],
    ['Half days', s.halfDays],
    ['Paid leave', s.paidLeaveDays],
    ['Unpaid leave', s.unpaidLeaveDays, 'error.main'],
    ['Absent', s.absentDays, 'error.main'],
    ['Permission used', fmtMins(s.permissionMinutes || 0)],
    ['Permission → half-day', s.permissionHalfDays, 'error.main'],
    ...(s.notEmployedDays ? [['Before joining / after exit', s.notEmployedDays, 'error.main']] : []),
    ['LOP days', s.lopDays, 'error.main'],
  ];
  return (
    <Grid container spacing={1}>
      {items.map(([label, value, color]) => (
        <Grid item xs={6} sm={3} key={label}>
          <Box sx={{ p: 1, borderRadius: 1.5, bgcolor: 'action.hover', height: '100%' }}>
            <Typography variant="caption" color="text.secondary" display="block" noWrap>{label}</Typography>
            <Typography fontWeight={700} color={Number(value) > 0 && color ? color : 'text.primary'}>{value ?? 0}</Typography>
          </Box>
        </Grid>
      ))}
    </Grid>
  );
};

// Salary calculation summary of a saved payroll
const PayrollDetails = ({ p }) => {
  const daAmount = p.da ?? sumRows((p.allowances || []).filter((a) => isDA(a.name)));
  const overtime = p.overtimePay || 0;
  const bonus = p.bonus || 0;
  const monthlyGross = p.monthlyGross ?? ((p.grossSalary || 0) - overtime - bonus);
  const payableGross = p.payableGross ?? monthlyGross - (p.lopDeduction || 0);
  const otherDeductions = (p.totalDeductions || 0) - (p.pf || 0) - (p.esi || 0) - (p.lopDeduction || 0);
  const pct = (v) => (v != null ? `${v}%` : '-');
  const rows = [
    ['Gross Salary (monthly)', formatCurrency(monthlyGross)],
    ['Basic Salary', formatCurrency(p.basicSalary)],
    ['DA', formatCurrency(daAmount)],
    ['Allowances', formatCurrency((p.totalAllowances || 0) - daAmount)],
    ['Total Days (payroll period)', p.daysInPeriod ?? '-'],
    ['Present Days', p.presentDays ?? 0],
    ['Paid Leave Days', p.paidLeaveDays ?? 0],
    ['Unpaid Leave / Absent Days', (p.unpaidLeaveDays || 0) + (p.absentDays || 0), 'error.main'],
    ['Payable Days', p.payableDays ?? '-'],
    [`Total LOP (${p.lopDays ?? 0} days)`, `-${formatCurrency(p.lopDeduction || 0)}`, 'error.main'],
    ['Payable Gross Salary', formatCurrency(payableGross)],
    ['PF Salary', `${formatCurrency(p.pfSalary ?? p.basicDA)} (earned ${formatCurrency(p.earnedBasicDA ?? p.basicDA)})`],
    ['PF Percentage', pct(p.pfRate ?? 12)],
    ['PF Amount', `-${formatCurrency(p.pf)}`, 'error.main'],
    ['ESI Salary', p.esiSalary != null ? `${formatCurrency(p.esiSalary)} (earned ${formatCurrency(p.esiWage || 0)})` : formatCurrency(p.esiWage || 0)],
    ['ESI Percentage', pct(p.esiRate ?? 0.75)],
    ['ESI Amount', `-${formatCurrency(p.esi)}`, 'error.main'],
    ['Bonus', `+${formatCurrency(bonus)}`],
    ...(overtime ? [['Overtime Pay', `+${formatCurrency(overtime)}`]] : []),
    ['Other Deductions', `-${formatCurrency(Math.max(0, otherDeductions))}`, 'error.main'],
  ];
  return (
    <Card variant="outlined" sx={{ mb: 2 }}>
      <CardContent sx={{ py: 1.5, '&:last-child': { pb: 1.5 } }}>
        <Typography variant="subtitle2" fontWeight={600} sx={{ mb: 1 }}>Payroll Details</Typography>
        {rows.map(([label, value, color]) => (
          <Box key={label} sx={{ display: 'flex', justifyContent: 'space-between', mb: 0.25 }}>
            <Typography variant="body2" color="text.secondary">{label}</Typography>
            <Typography variant="body2" color={color}>{value}</Typography>
          </Box>
        ))}
        <Divider sx={{ my: 1 }} />
        <Box sx={{ display: 'flex', justifyContent: 'space-between' }}>
          <Typography fontWeight={700}>Final Net Salary Payable</Typography>
          <Typography fontWeight={700} color="success.main">{formatCurrency(p.netSalary)}</Typography>
        </Box>
        <Typography variant="caption" color="text.secondary" display="block" sx={{ mt: 0.5 }}>
          Net = Gross − LOP − PF − ESI − other deductions + bonus{overtime ? ' + overtime' : ''}
        </Typography>
      </CardContent>
    </Card>
  );
};

const AmountRows = ({ title, rows, onChange }) => (
  <Box sx={{ mb: 2 }}>
    <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 1 }}>
      <Typography variant="subtitle2" fontWeight={600}>{title}</Typography>
      <Button size="small" onClick={() => onChange([...rows, { name: '', amount: 0 }])}>+ Add</Button>
    </Box>
    {rows.map((r, i) => (
      <Box key={i} sx={{ display: 'flex', gap: 1, mb: 1 }}>
        <TextField size="small" label="Name" value={r.name} sx={{ flex: 2 }}
          onChange={(e) => onChange(rows.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} />
        <TextField size="small" label="Amount" type="number" value={r.amount} sx={{ flex: 1 }}
          onChange={(e) => onChange(rows.map((x, j) => (j === i ? { ...x, amount: parseFloat(e.target.value) || 0 } : x)))} />
        <IconButton size="small" onClick={() => onChange(rows.filter((_, j) => j !== i))}><DeleteOutlineIcon fontSize="small" /></IconButton>
      </Box>
    ))}
  </Box>
);

const PayrollPage = () => {
  const { user } = useAuth();
  const [records, setRecords] = useState([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [employees, setEmployees] = useState([]);
  const [month, setMonth] = useState(new Date().getMonth() + 1);
  const [year, setYear] = useState(new Date().getFullYear());
  const [openProcess, setOpenProcess] = useState(false);
  const [viewPayslip, setViewPayslip] = useState(null);
  const [form, setForm] = useState(newForm);
  const [preview, setPreview] = useState(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const isHR = ['super_admin', 'hr_manager'].includes(user?.role);

  const { page, limit, handlePageChange, handleLimitChange } = usePagination(10);

  const fetchPayrolls = useCallback(async () => {
    setLoading(true);
    try {
      const { data } = await payrollApi.getAll({ page, limit, month, year });
      setRecords(data.data);
      setTotal(data.pagination.total);
    } catch {}
    finally { setLoading(false); }
  }, [page, limit, month, year]);

  useEffect(() => { fetchPayrolls(); }, [fetchPayrolls]);
  // Reload on every open so new employees / salary changes are picked up
  useEffect(() => {
    if (isHR && openProcess) employeeApi.getAll({ limit: 200, status: 'active' }).then(({ data }) => setEmployees(data.data)).catch(() => {});
  }, [isHR, openProcess]);

  // Load attendance / leave breakdown whenever employee or period changes
  useEffect(() => {
    setPreview(null);
    if (!openProcess || !form.employee || !form.month || !form.year) return undefined;
    let stale = false; // ignore a slower response for a previously selected employee / month
    setPreviewLoading(true);
    payrollApi.preview({ employee: form.employee, month: form.month, year: form.year })
      .then(({ data }) => {
        if (stale) return;
        setPreview(data.data);
        // Reopening a saved payroll: start from its salary structure (PF / ESI / LOP rows are recalculated)
        const ex = data.data.existing;
        if (ex && ex.status !== 'paid') {
          const da = ex.da ?? sumRows((ex.allowances || []).filter((a) => isDA(a.name)));
          // The balance row is re-worked from the Gross, so only named allowances are loaded
          const named = (ex.allowances || []).filter((a) => !isDA(a.name) && a.name !== BALANCE_NAME);
          setForm((f) => ({
            ...f,
            monthlyGross: ex.monthlyGross ?? (ex.basicSalary + sumRows(ex.allowances || [])),
            basicSalary: ex.basicSalary,
            da,
            allowances: named,
            pfSalary: ex.pfSalary ?? '',
            esiSalary: ex.esiSalary ?? '',
            pfRate: ex.pfRate ?? '',
            esiRate: ex.esiRate ?? '',
            deductions: (ex.deductions || []).filter((d) => !/^Loss of Pay/.test(d.name) && !ESI_ROW.test(d.name) && !PF_ROW.test(d.name)),
            overtimePay: ex.overtimePay || 0,
            bonus: ex.bonus || 0,
            remarks: ex.remarks || '',
          }));
        }
      })
      .catch(() => {})
      .finally(() => { if (!stale) setPreviewLoading(false); });
    return () => { stale = true; };
  }, [openProcess, form.employee, form.month, form.year]);

  // Start fresh next time so the previous employee's figures are not shown
  const closeProcess = () => {
    setOpenProcess(false);
    setForm(newForm());
  };

  const selectEmployee = (id) => {
    const emp = employees.find((e) => e._id === id);
    setForm((f) => ({ ...f, employee: id, ...structureFor(emp) }));
  };

  // Live calculation (same formula as the server); ESI default rule comes from the joining date
  const s = preview?.summary;
  const rates = preview?.rates || DEFAULT_RATES;
  const c = calcPayroll(form, s, preview?.esiRule || 'old', rates);
  const overGross = c.balance < 0;
  const locked = preview?.existingStatus === 'paid';

  const handleProcess = async () => {
    if (!form.employee || form.basicSalary === '') return toast.error('Select an employee and enter basic salary');
    if (!(Number(form.monthlyGross) > 0)) return toast.error('Enter the Gross Salary');
    if (overGross) return toast.error('Basic + DA + allowances are more than the Gross Salary');
    setSaving(true);
    try {
      await payrollApi.process(form);
      toast.success('Payroll processed');
      setOpenProcess(false);
      setForm(newForm());
      fetchPayrolls();
    } catch {}
    finally { setSaving(false); }
  };

  const handleMarkPaid = async (id) => {
    try {
      await payrollApi.markPaid(id, { paymentMode: 'bank_transfer' });
      toast.success('Marked as paid');
      fetchPayrolls();
    } catch {}
  };

  const handleDownloadPayslip = async (row) => {
    try {
      const { data } = await payrollApi.downloadPayslip(row._id);
      downloadBlob(data, `Payslip_${row.employee?.employeeId || 'EMP'}_${MONTHS[row.month - 1]}_${row.year}.pdf`);
    } catch {}
  };

  const handleViewPayslip = async (id) => {
    const { data } = await payrollApi.getById(id);
    setViewPayslip(data.data);
  };

  const columns = [
    { field: 'employee', headerName: 'Employee', minWidth: 160, renderCell: ({ value }) => value ? `${value.firstName} ${value.lastName}` : '-' },
    { field: 'month', headerName: 'Month', width: 90, renderCell: ({ value }) => MONTHS[value - 1] },
    { field: 'year', headerName: 'Year', width: 70 },
    {
      field: 'monthlyGross', headerName: 'Gross', width: 110,
      renderCell: ({ row }) => formatCurrency(row.monthlyGross ?? (row.grossSalary - (row.overtimePay || 0) - (row.bonus || 0))),
    },
    {
      field: 'payableGross', headerName: 'Payable Gross', width: 130,
      renderCell: ({ row }) => formatCurrency(row.payableGross ?? (row.grossSalary - (row.overtimePay || 0) - (row.lopDeduction || 0))),
    },
    { field: 'payableDays', headerName: 'Payable Days', width: 110, renderCell: ({ row }) => row.payableDays != null ? `${row.payableDays} / ${row.daysInPeriod ?? '-'}` : '-' },
    {
      field: 'lopDays', headerName: 'LOP', width: 120,
      renderCell: ({ row }) => row.lopDays
        ? <Typography variant="body2" color="error.main">{row.lopDays}d · -{formatCurrency(row.lopDeduction)}</Typography>
        : '-',
    },
    { field: 'totalDeductions', headerName: 'Deductions', width: 110, renderCell: ({ value }) => formatCurrency(value) },
    { field: 'netSalary', headerName: 'Net Salary', width: 120, renderCell: ({ value }) => <Typography fontWeight={600} color="success.main">{formatCurrency(value)}</Typography> },
    { field: 'status', headerName: 'Status', width: 110, renderCell: ({ value }) => <StatusChip status={value} /> },
    {
      field: 'actions', headerName: 'Actions', width: 140, align: 'center',
      renderCell: ({ row }) => (
        <Box>
          <Tooltip title="View Payslip"><IconButton size="small" color="info" onClick={() => handleViewPayslip(row._id)}><VisibilityIcon fontSize="small" /></IconButton></Tooltip>
          <Tooltip title="Download PDF"><IconButton size="small" color="primary" onClick={() => handleDownloadPayslip(row)}><PictureAsPdfIcon fontSize="small" /></IconButton></Tooltip>
          {isHR && row.status === 'processed' && (
            <Tooltip title="Mark Paid"><IconButton size="small" color="success" onClick={() => handleMarkPaid(row._id)}><PaidIcon fontSize="small" /></IconButton></Tooltip>
          )}
        </Box>
      ),
    },
  ];

  return (
    <Box>
      <PageHeader
        title="Payroll Management"
        subtitle="Salary is adjusted automatically for leave, absence, half-days and permission overuse"
        action={isHR && <Button variant="contained" startIcon={<AddIcon />} onClick={() => setOpenProcess(true)}>Process Payroll</Button>}
      />

      <Box sx={{ display: 'flex', gap: 2, mb: 2 }}>
        <TextField select value={month} onChange={(e) => setMonth(parseInt(e.target.value))} size="small" sx={{ width: 130 }} label="Month">
          {MONTHS.map((m, i) => <MenuItem key={i} value={i + 1}>{m}</MenuItem>)}
        </TextField>
        <TextField select value={year} onChange={(e) => setYear(parseInt(e.target.value))} size="small" sx={{ width: 100 }} label="Year">
          {Array.from({ length: 5 }, (_, i) => new Date().getFullYear() - 3 + i).map((y) => <MenuItem key={y} value={y}>{y}</MenuItem>)}
        </TextField>
      </Box>

      <DataTable columns={columns} rows={records} loading={loading} total={total} page={page} limit={limit} onPageChange={handlePageChange} onLimitChange={handleLimitChange} />

      {/* Process Dialog */}
      <Dialog open={openProcess} onClose={closeProcess} maxWidth="md" fullWidth PaperProps={{ sx: { borderRadius: 3 } }}>
        <DialogTitle fontWeight={600}>Process Payroll</DialogTitle>
        <DialogContent>
          <Grid container spacing={2} sx={{ mt: 0 }}>
            <Grid item xs={12} sm={6}>
              <TextField select label="Employee *" fullWidth size="small" value={form.employee} onChange={(e) => selectEmployee(e.target.value)}>
                <MenuItem value="">Select Employee</MenuItem>
                {employees.map((e) => <MenuItem key={e._id} value={e._id}>{`${e.firstName} ${e.lastName} (${e.employeeId})`}</MenuItem>)}
              </TextField>
            </Grid>
            <Grid item xs={6} sm={3}>
              <TextField select label="Month" fullWidth size="small" value={form.month} onChange={(e) => setForm({ ...form, month: parseInt(e.target.value) })}>
                {MONTHS.map((m, i) => <MenuItem key={i} value={i + 1}>{m}</MenuItem>)}
              </TextField>
            </Grid>
            <Grid item xs={6} sm={3}>
              <TextField label="Year" type="number" fullWidth size="small" value={form.year} onChange={(e) => setForm({ ...form, year: parseInt(e.target.value) })} />
            </Grid>

            <Grid item xs={12}>
              {previewLoading && <Box sx={{ textAlign: 'center', py: 2 }}><CircularProgress size={24} /></Box>}
              {!previewLoading && s && (
                <Card variant="outlined">
                  <CardContent>
                    <Typography variant="subtitle2" fontWeight={600} sx={{ mb: 1 }}>
                      Attendance, leave & permission for {MONTHS[form.month - 1]} {form.year} ({formatDate(s.periodStart)} – {formatDate(s.periodEnd)})
                    </Typography>
                    <BreakdownGrid s={s} />
                    <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 1 }}>
                      LOP = absent days + unpaid leave + uncovered half-days + permissions beyond the monthly limit (½ day each).
                    </Typography>
                  </CardContent>
                </Card>
              )}
              {!previewLoading && s && !s.attendanceRecords && s.absentDays > 0 && (
                <Alert severity="warning" sx={{ mt: 1 }}>
                  No attendance records for this month — all {s.absentDays} past working day(s) are counted as absent (LOP). Mark attendance first if this is not correct.
                </Alert>
              )}
              {locked && <Alert severity="warning" sx={{ mt: 1 }}>Payroll for this month is already paid and cannot be changed.</Alert>}
              {['draft', 'processed'].includes(preview?.existingStatus) && (
                <Alert severity="info" sx={{ mt: 1 }}>
                  Payroll for this month is already {preview.existingStatus}; its salary structure is loaded. Processing again replaces it with the latest attendance.
                </Alert>
              )}
            </Grid>

            <Grid item xs={12} md={6}>
              {(() => {
                const setNum = (key) => (e) => setForm({ ...form, [key]: e.target.value === '' ? '' : parseFloat(e.target.value) || 0 });
                return (
                  <>
                    <TextField label="Gross Salary (monthly) *" type="number" fullWidth size="small" sx={{ mb: 2 }} value={form.monthlyGross}
                      helperText="Fixed monthly salary from the employee's salary structure. Earnings always add up to this."
                      onChange={setNum('monthlyGross')} />
                    <Grid container spacing={1.5} sx={{ mb: 2 }}>
                      <Grid item xs={6}><TextField label="Basic Salary *" type="number" fullWidth size="small" value={form.basicSalary} onChange={setNum('basicSalary')} /></Grid>
                      <Grid item xs={6}><TextField label="DA" type="number" fullWidth size="small" value={form.da} onChange={setNum('da')} /></Grid>
                      <Grid item xs={6}><TextField label="PF Salary" type="number" fullWidth size="small" value={form.pfSalary} onChange={setNum('pfSalary')} placeholder={String(c.basicDA)} helperText="Empty = Basic + DA" /></Grid>
                      <Grid item xs={6}><TextField label="PF %" type="number" fullWidth size="small" value={form.pfRate} onChange={setNum('pfRate')} placeholder={String(rates.pf)} helperText={`Empty = ${rates.pf}%`} /></Grid>
                      <Grid item xs={6}><TextField label="ESI Salary" type="number" fullWidth size="small" value={form.esiSalary} onChange={setNum('esiSalary')} helperText="No ESI above Rs. 21,000" /></Grid>
                      <Grid item xs={6}><TextField label="ESI %" type="number" fullWidth size="small" value={form.esiRate} onChange={setNum('esiRate')} placeholder={String(rates.esi)} helperText={`Empty = ${rates.esi}%`} /></Grid>
                    </Grid>
                    <AmountRows title="Allowances (part of Gross)" rows={form.allowances} onChange={(allowances) => setForm({ ...form, allowances })} />
                    <Typography variant="body2" color={overGross ? 'error.main' : 'text.secondary'} sx={{ mt: -1, mb: 2 }}>
                      {overGross
                        ? `Basic + DA + allowances are ${formatCurrency(-c.balance)} more than the Gross Salary`
                        : `${BALANCE_NAME} (rest of Gross): ${formatCurrency(c.balance)}`}
                    </Typography>
                    <Typography variant="subtitle2" fontWeight={600} sx={{ mb: 1 }}>Extra earnings this month</Typography>
                    <Grid container spacing={1.5}>
                      <Grid item xs={6}><TextField label="Bonus" type="number" fullWidth size="small" value={form.bonus} onChange={setNum('bonus')} /></Grid>
                      <Grid item xs={6}><TextField label="Overtime Pay" type="number" fullWidth size="small" value={form.overtimePay} onChange={setNum('overtimePay')} /></Grid>
                    </Grid>
                  </>
                );
              })()}
            </Grid>
            <Grid item xs={12} md={6}>
              <AmountRows title="Deductions" rows={form.deductions} onChange={(deductions) => setForm({ ...form, deductions })} />
              <Card variant="outlined" sx={{ bgcolor: 'action.hover' }}>
                <CardContent sx={{ py: 1.5, '&:last-child': { pb: 1.5 } }}>
                  {[
                    ['Gross Salary', formatCurrency(c.gross)],
                    [`Less: Loss of Pay (${s?.lopDays ?? 0} days × ${formatCurrency(Math.round(c.perDay))})`, `-${formatCurrency(c.lop)}`, 'error.main'],
                    [`Payable Gross (${c.payableDays} of ${s?.daysInPeriod ?? '-'} days)`, formatCurrency(c.payableGross)],
                    [`Less: PF ${c.pfRate}% on ${formatCurrency(c.pfWage)}`, `-${formatCurrency(c.pf)}`, 'error.main'],
                    [`Less: ESI ${c.esiRate}% on ${formatCurrency(c.esiWage)}${c.esiSalary > ESI_WAGE_LIMIT ? ' (above limit)' : ''}`, `-${formatCurrency(c.esi)}`, 'error.main'],
                    ['Less: Other Deductions', `-${formatCurrency(c.otherDeductions)}`, 'error.main'],
                    ...(c.bonus ? [['Add: Bonus', `+${formatCurrency(c.bonus)}`, 'success.main']] : []),
                    ...(c.overtime ? [['Add: Overtime Pay', `+${formatCurrency(c.overtime)}`, 'success.main']] : []),
                  ].map(([label, value, color]) => (
                    <Box key={label} sx={{ display: 'flex', justifyContent: 'space-between', mb: 0.5 }}>
                      <Typography variant="body2" color="text.secondary">{label}</Typography>
                      <Typography variant="body2" color={color}>{value}</Typography>
                    </Box>
                  ))}
                  <Divider sx={{ my: 1 }} />
                  <Box sx={{ display: 'flex', justifyContent: 'space-between' }}>
                    <Typography fontWeight={700}>Net Salary Payable</Typography>
                    <Typography fontWeight={700} color="success.main">{formatCurrency(c.net)}</Typography>
                  </Box>
                  <Divider sx={{ my: 1 }} />
                  <Typography variant="caption" color="text.secondary" display="block" sx={{ mb: 0.5 }}>
                    Employer contributions (not deducted from salary)
                  </Typography>
                  {[...(c.employerEsi ? [{ name: `Employer ESI (${rates.esiEmployer}%)`, amount: c.employerEsi }] : []), ...c.contributions].map((x) => (
                    <Box key={x.name} sx={{ display: 'flex', justifyContent: 'space-between' }}>
                      <Typography variant="body2" color="text.secondary">{x.name}</Typography>
                      <Typography variant="body2">{formatCurrency(x.amount)}</Typography>
                    </Box>
                  ))}
                  {s && form.esiSalary === '' && (
                    <Typography variant="caption" color="text.secondary" display="block" sx={{ mt: 1 }}>
                      ESI Salary is empty, so the default is used: {preview.esiRule === 'new'
                        ? `Basic + DA (joined on/after ${formatDate(preview.esiNewRuleFrom)})`
                        : `Gross Salary (joined before ${formatDate(preview.esiNewRuleFrom)})`}.
                    </Typography>
                  )}
                </CardContent>
              </Card>
            </Grid>
            <Grid item xs={12}>
              <TextField label="Remarks" fullWidth size="small" value={form.remarks} onChange={(e) => setForm({ ...form, remarks: e.target.value })} />
            </Grid>
          </Grid>
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2.5, gap: 1 }}>
          <Button onClick={closeProcess} variant="outlined">Cancel</Button>
          <Button onClick={handleProcess} variant="contained" disabled={saving || !form.employee || locked || overGross}>{saving ? 'Processing...' : 'Process'}</Button>
        </DialogActions>
      </Dialog>

      {/* Payslip Dialog */}
      {viewPayslip && (
        <Dialog open={!!viewPayslip} onClose={() => setViewPayslip(null)} maxWidth="sm" fullWidth PaperProps={{ sx: { borderRadius: 3 } }}>
          <DialogTitle fontWeight={600}>
            Payslip — {MONTHS[viewPayslip.month - 1]} {viewPayslip.year}
          </DialogTitle>
          <DialogContent>
            <Card variant="outlined" sx={{ mb: 2 }}>
              <CardContent>
                <Typography variant="subtitle1" fontWeight={600}>{viewPayslip.employee?.firstName} {viewPayslip.employee?.lastName}</Typography>
                <Typography variant="body2" color="text.secondary">{viewPayslip.employee?.employeeId}</Typography>
              </CardContent>
            </Card>

            {viewPayslip.payableDays != null && (
              <Box sx={{ mb: 2 }}>
                <Typography variant="subtitle2" fontWeight={600} sx={{ mb: 1 }}>Attendance & Leave</Typography>
                {viewPayslip.periodStart && (
                  <Typography variant="caption" color="text.secondary" display="block" sx={{ mb: 1 }}>
                    Period: {formatDate(viewPayslip.periodStart)} – {formatDate(viewPayslip.periodEnd)}
                  </Typography>
                )}
                {/* Payrolls before the 26–25 cycle were calendar months */}
                <BreakdownGrid s={{ ...viewPayslip, daysInPeriod: viewPayslip.daysInPeriod ?? new Date(viewPayslip.year, viewPayslip.month, 0).getDate() }} />
              </Box>
            )}

            <PayrollDetails p={viewPayslip} />

            <Typography variant="subtitle2" fontWeight={600} sx={{ mb: 1 }}>Earnings</Typography>
            <List dense disablePadding>
              <ListItem sx={{ px: 0 }}>
                <ListItemText primary="Basic Salary" />
                <Typography fontWeight={500}>{formatCurrency(viewPayslip.basicSalary)}</Typography>
              </ListItem>
              {viewPayslip.allowances?.map((a, i) => (
                <ListItem key={i} sx={{ px: 0 }}>
                  <ListItemText primary={a.name} />
                  <Typography>{formatCurrency(a.amount)}</Typography>
                </ListItem>
              ))}
              {viewPayslip.overtimePay > 0 && (
                <ListItem sx={{ px: 0 }}>
                  <ListItemText primary="Overtime Pay" />
                  <Typography>{formatCurrency(viewPayslip.overtimePay)}</Typography>
                </ListItem>
              )}
              {viewPayslip.bonus > 0 && (
                <ListItem sx={{ px: 0 }}>
                  <ListItemText primary="Bonus" />
                  <Typography>{formatCurrency(viewPayslip.bonus)}</Typography>
                </ListItem>
              )}
            </List>

            <Divider sx={{ my: 2 }} />
            <Typography variant="subtitle2" fontWeight={600} sx={{ mb: 1 }}>Deductions</Typography>
            <List dense disablePadding>
              {viewPayslip.deductions?.map((d, i) => (
                <ListItem key={i} sx={{ px: 0 }}>
                  <ListItemText primary={d.name} />
                  <Typography color="error.main">-{formatCurrency(d.amount)}</Typography>
                </ListItem>
              ))}
            </List>

            <Divider sx={{ my: 2 }} />
            <Box sx={{ display: 'flex', justifyContent: 'space-between' }}>
              <Typography variant="h6" fontWeight={700}>Net Salary</Typography>
              <Typography variant="h6" fontWeight={700} color="success.main">{formatCurrency(viewPayslip.netSalary)}</Typography>
            </Box>

            {viewPayslip.contributions?.length > 0 && (
              <>
                <Divider sx={{ my: 2 }} />
                <Typography variant="subtitle2" fontWeight={600} sx={{ mb: 1 }}>Employer Contributions (Basic + DA {formatCurrency(viewPayslip.basicDA)})</Typography>
                <List dense disablePadding>
                  {viewPayslip.contributions.map((c, i) => (
                    <ListItem key={i} sx={{ px: 0 }}>
                      <ListItemText primary={c.name} />
                      <Typography>{formatCurrency(c.amount)}</Typography>
                    </ListItem>
                  ))}
                </List>
              </>
            )}
          </DialogContent>
          <DialogActions sx={{ px: 3, pb: 2.5 }}>
            <Button onClick={() => setViewPayslip(null)} variant="contained">Close</Button>
          </DialogActions>
        </Dialog>
      )}
    </Box>
  );
};

export default PayrollPage;
