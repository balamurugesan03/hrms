import React, { useState, useEffect, useCallback } from 'react';
import {
  Box, Button, Grid, TextField, MenuItem, IconButton, Tooltip, Dialog, DialogTitle, DialogContent,
  DialogActions, Typography, Avatar, Chip, Tabs, Tab, Autocomplete,
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import VisibilityIcon from '@mui/icons-material/Visibility';
import CheckCircleIcon from '@mui/icons-material/CheckCircle';
import { useNavigate, useSearchParams } from 'react-router-dom';
import toast from 'react-hot-toast';
import { exitApi, employeeApi } from '../../api/index';
import DataTable from '../../components/common/DataTable';
import PageHeader from '../../components/common/PageHeader';
import StatusChip from '../../components/common/StatusChip';
import SearchBar from '../../components/common/SearchBar';
import useDebounce from '../../hooks/useDebounce';
import usePagination from '../../hooks/usePagination';
import { formatDate, formatCurrency, getApiUrl } from '../../utils/helpers';

export const EXIT_TYPES = [
  { value: 'resignation', label: 'Resignation' },
  { value: 'termination', label: 'Termination' },
  { value: 'retirement', label: 'Retirement' },
  { value: 'contract_end', label: 'Contract End' },
  { value: 'absconding', label: 'Absconding' },
  { value: 'other', label: 'Other' },
];
export const exitTypeLabel = (v) => EXIT_TYPES.find((t) => t.value === v)?.label || v;

const TABS = [
  { value: 'notice_period', label: 'Notice Period' },
  { value: 'exited', label: 'Exited · F&F Pending' },
  { value: 'settled', label: 'Settled' },
  { value: 'cancelled', label: 'Cancelled' },
  { value: '', label: 'All' },
];

const todayStr = () => new Date().toISOString().slice(0, 10);
const EMPTY = { employee: '', exitType: 'resignation', resignationDate: todayStr(), lastWorkingDate: '', reason: '', remarks: '' };

const PendingChips = ({ row }) => {
  if (row.status === 'settled') return <Typography variant="body2" fontWeight={600}>{formatCurrency(row.netPayable)}</Typography>;
  if (row.status === 'cancelled') return '-';
  const p = row.pending || {};
  const chips = [];
  if (p.assets) chips.push(`${p.assets} asset${p.assets > 1 ? 's' : ''}`);
  if (p.unpaidPayrolls) chips.push(`${p.unpaidPayrolls} unpaid payroll`);
  if (p.pendingExpenses) chips.push(`${p.pendingExpenses} claim${p.pendingExpenses > 1 ? 's' : ''}`);
  if (!chips.length) return <Chip icon={<CheckCircleIcon />} label="All clear" size="small" color="success" variant="outlined" sx={{ fontSize: 11 }} />;
  return (
    <Box sx={{ display: 'flex', gap: 0.5, flexWrap: 'wrap' }}>
      {chips.map((c) => <Chip key={c} label={c} size="small" color="warning" variant="outlined" sx={{ fontSize: 11 }} />)}
    </Box>
  );
};

const ExitPage = () => {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [tab, setTab] = useState('notice_period');
  const [rows, setRows] = useState([]);
  const [summary, setSummary] = useState({});
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(EMPTY);
  const [saving, setSaving] = useState(false);
  const [employees, setEmployees] = useState([]);
  const { page, limit, handlePageChange, handleLimitChange, reset } = usePagination(10);
  const debouncedSearch = useDebounce(search);

  const fetchRows = useCallback(async () => {
    setLoading(true);
    try {
      const { data } = await exitApi.getAll({ page, limit, status: tab, search: debouncedSearch });
      setRows(data.data);
      setSummary(data.summary || {});
      setTotal(data.pagination.total);
    } catch {} finally { setLoading(false); }
  }, [page, limit, tab, debouncedSearch]);

  useEffect(() => { fetchRows(); }, [fetchRows]);
  useEffect(() => { reset(); }, [tab, debouncedSearch]); // eslint-disable-line react-hooks/exhaustive-deps

  const openForm = (employeeId = '') => {
    setForm({ ...EMPTY, employee: employeeId });
    setOpen(true);
    employeeApi.getAll({ limit: 500 }).then(({ data }) => setEmployees(data.data)).catch(() => {});
  };

  // /exits?employee=<id> (from the Employees list) opens the form for that employee
  useEffect(() => {
    const emp = params.get('employee');
    if (emp) {
      openForm(emp);
      setParams({}, { replace: true });
    }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const handleSave = async () => {
    if (!form.employee || !form.lastWorkingDate) { toast.error('Select the employee and last working date'); return; }
    setSaving(true);
    try {
      const { data } = await exitApi.create(form);
      toast.success('Exit started — assets and dues listed automatically');
      setOpen(false);
      navigate(`/exits/${data.data._id}`);
    } catch {} finally { setSaving(false); }
  };

  const columns = [
    {
      field: 'employee', headerName: 'Employee', minWidth: 220,
      renderCell: ({ value: e }) => (
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, py: 0.5 }}>
          <Avatar src={e?.photo ? getApiUrl(`uploads/photos/${e.photo}`) : undefined} sx={{ width: 34, height: 34, fontSize: 13, bgcolor: 'primary.main' }}>
            {`${e?.firstName?.[0] || ''}${e?.lastName?.[0] || ''}`}
          </Avatar>
          <Box>
            <Typography variant="body2" fontWeight={600}>{`${e?.firstName} ${e?.lastName}`}</Typography>
            <Typography variant="caption" color="text.secondary">{e?.employeeId} · {e?.department?.departmentName || '-'}</Typography>
          </Box>
        </Box>
      ),
    },
    { field: 'exitType', headerName: 'Type', width: 120, renderCell: ({ value }) => exitTypeLabel(value) },
    {
      field: 'lastWorkingDate', headerName: 'Last Working Day', width: 150,
      renderCell: ({ row }) => (
        <Box>
          <Typography variant="body2">{formatDate(row.lastWorkingDate)}</Typography>
          {row.daysLeft != null && (
            <Typography variant="caption" color={row.daysLeft <= 3 ? 'error.main' : 'text.secondary'}>
              {row.daysLeft === 0 ? 'Today' : `${row.daysLeft} day${row.daysLeft > 1 ? 's' : ''} left`}
            </Typography>
          )}
        </Box>
      ),
    },
    { field: 'status', headerName: 'Status', width: 130, renderCell: ({ value }) => <StatusChip status={value} /> },
    { field: 'pending', headerName: 'Pending / Net Paid', minWidth: 220, renderCell: ({ row }) => <PendingChips row={row} /> },
    {
      field: 'actions', headerName: 'Actions', width: 80, align: 'center',
      renderCell: ({ row }) => (
        <Tooltip title="Open"><IconButton size="small" color="info" onClick={() => navigate(`/exits/${row._id}`)}><VisibilityIcon fontSize="small" /></IconButton></Tooltip>
      ),
    },
  ];

  return (
    <Box>
      <PageHeader
        title="Employee Exit"
        subtitle="Asset clearance, pending salary and full & final settlement for employees who are leaving"
        action={<Button variant="contained" startIcon={<AddIcon />} onClick={() => openForm()}>Start Exit</Button>}
      />

      <Tabs value={tab} onChange={(_, v) => setTab(v)} sx={{ mb: 2, borderBottom: 1, borderColor: 'divider' }} variant="scrollable">
        {TABS.map((t) => {
          const count = t.value ? summary[t.value] || 0 : Object.values(summary).reduce((a, b) => a + b, 0);
          return <Tab key={t.value || 'all'} value={t.value} label={`${t.label} (${count})`} sx={{ textTransform: 'none' }} />;
        })}
      </Tabs>

      <Box sx={{ mb: 2 }}>
        <SearchBar value={search} onChange={setSearch} placeholder="Search by name or employee ID..." width={300} />
      </Box>

      <DataTable
        columns={columns} rows={rows} loading={loading} total={total} page={page} limit={limit}
        onPageChange={handlePageChange} onLimitChange={handleLimitChange} emptyMessage="No exits here"
      />

      <Dialog open={open} onClose={() => setOpen(false)} maxWidth="sm" fullWidth PaperProps={{ sx: { borderRadius: 3 } }}>
        <DialogTitle fontWeight={600}>Start Employee Exit</DialogTitle>
        <DialogContent sx={{ pt: 2 }}>
          <Grid container spacing={2} sx={{ mt: 0 }}>
            <Grid item xs={12}>
              <Autocomplete
                options={employees}
                value={employees.find((e) => e._id === form.employee) || null}
                onChange={(_, v) => setForm({ ...form, employee: v?._id || '' })}
                getOptionLabel={(e) => `${e.firstName} ${e.lastName} (${e.employeeId})`}
                isOptionEqualToValue={(a, b) => a._id === b._id}
                renderInput={(p) => <TextField {...p} label="Employee *" size="small" />}
              />
            </Grid>
            <Grid item xs={12} sm={6}>
              <TextField select label="Exit Type" fullWidth size="small" value={form.exitType} onChange={(e) => setForm({ ...form, exitType: e.target.value })}>
                {EXIT_TYPES.map((t) => <MenuItem key={t.value} value={t.value}>{t.label}</MenuItem>)}
              </TextField>
            </Grid>
            <Grid item xs={12} sm={6}>
              <TextField label="Resignation / Notice Date" type="date" fullWidth size="small" InputLabelProps={{ shrink: true }} value={form.resignationDate} onChange={(e) => setForm({ ...form, resignationDate: e.target.value })} />
            </Grid>
            <Grid item xs={12} sm={6}>
              <TextField
                label="Last Working Date *" type="date" fullWidth size="small" InputLabelProps={{ shrink: true }}
                value={form.lastWorkingDate} onChange={(e) => setForm({ ...form, lastWorkingDate: e.target.value })}
                helperText="After this day the employee is marked Exited automatically"
              />
            </Grid>
            <Grid item xs={12}>
              <TextField label="Reason" fullWidth size="small" value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} />
            </Grid>
            <Grid item xs={12}>
              <TextField label="Remarks" fullWidth size="small" multiline minRows={2} value={form.remarks} onChange={(e) => setForm({ ...form, remarks: e.target.value })} />
            </Grid>
          </Grid>
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2.5, gap: 1 }}>
          <Button onClick={() => setOpen(false)} variant="outlined">Cancel</Button>
          <Button onClick={handleSave} variant="contained" disabled={saving}>Start Exit</Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
};

export default ExitPage;
