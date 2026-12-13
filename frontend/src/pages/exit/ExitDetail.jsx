import React, { useState, useEffect, useCallback } from 'react';
import {
  Box, Button, Grid, Card, CardContent, Typography, Avatar, Chip, Alert, TextField, MenuItem,
  Table, TableHead, TableBody, TableRow, TableCell, Dialog, DialogTitle, DialogContent, DialogActions,
  IconButton, Tooltip, Divider, CircularProgress,
} from '@mui/material';
import AssignmentReturnIcon from '@mui/icons-material/AssignmentReturn';
import MoneyOffIcon from '@mui/icons-material/MoneyOff';
import DeleteIcon from '@mui/icons-material/Delete';
import AddIcon from '@mui/icons-material/Add';
import EditIcon from '@mui/icons-material/Edit';
import LogoutIcon from '@mui/icons-material/Logout';
import { useNavigate, useParams } from 'react-router-dom';
import toast from 'react-hot-toast';
import { exitApi } from '../../api/index';
import PageHeader from '../../components/common/PageHeader';
import StatusChip from '../../components/common/StatusChip';
import ConfirmDialog from '../../components/common/ConfirmDialog';
import { formatDate, formatCurrency, getApiUrl } from '../../utils/helpers';
import { EXIT_TYPES, exitTypeLabel } from './ExitPage';

const CONDITIONS = ['new', 'good', 'fair', 'poor'];
const PAYMENT_MODES = [
  { value: 'bank_transfer', label: 'Bank Transfer' },
  { value: 'cash', label: 'Cash' },
  { value: 'cheque', label: 'Cheque' },
];
const dateStr = (d) => (d ? new Date(d).toLocaleDateString('en-CA') : '');

const Section = ({ title, action, children }) => (
  <Card variant="outlined" sx={{ borderRadius: 2, mb: 2 }}>
    <CardContent>
      <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', mb: 1.5, gap: 1 }}>
        <Typography variant="subtitle1" fontWeight={700}>{title}</Typography>
        {action}
      </Box>
      {children}
    </CardContent>
  </Card>
);

const Empty = ({ children }) => <Typography variant="body2" color="text.secondary" sx={{ py: 1 }}>{children}</Typography>;

// Editable list of { name, amount } rows (other earnings / deductions)
const AmountRows = ({ rows, onChange, disabled }) => (
  <Box>
    {rows.map((r, i) => (
      <Box key={i} sx={{ display: 'flex', gap: 1, mb: 1 }}>
        <TextField size="small" label="Description" value={r.name} disabled={disabled} sx={{ flex: 1 }}
          onChange={(e) => onChange(rows.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} />
        <TextField size="small" label="Amount" type="number" value={r.amount} disabled={disabled} sx={{ width: 130 }}
          onChange={(e) => onChange(rows.map((x, j) => (j === i ? { ...x, amount: e.target.value } : x)))} />
        {!disabled && <IconButton size="small" color="error" onClick={() => onChange(rows.filter((_, j) => j !== i))}><DeleteIcon fontSize="small" /></IconButton>}
      </Box>
    ))}
    {!disabled && <Button size="small" startIcon={<AddIcon />} onClick={() => onChange([...rows, { name: '', amount: '' }])}>Add row</Button>}
  </Box>
);

const Line = ({ label, value, bold, color }) => (
  <Box sx={{ display: 'flex', justifyContent: 'space-between', py: 0.5 }}>
    <Typography variant="body2" fontWeight={bold ? 700 : 400}>{label}</Typography>
    <Typography variant="body2" fontWeight={bold ? 700 : 500} color={color}>{value}</Typography>
  </Box>
);

const ExitDetail = () => {
  const { id } = useParams();
  const navigate = useNavigate();
  const [exit, setExit] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [inputs, setInputs] = useState({ leaveEncashmentDays: '', perDayRate: '', otherEarnings: [], otherDeductions: [] });
  const [assetDialog, setAssetDialog] = useState(null); // { item, action }
  const [assetForm, setAssetForm] = useState({ condition: 'good', recoveryAmount: '', remarks: '' });
  const [editOpen, setEditOpen] = useState(false);
  const [editForm, setEditForm] = useState({});
  const [confirm, setConfirm] = useState(null); // 'exitNow' | 'cancel'
  const [settleOpen, setSettleOpen] = useState(false);
  const [payment, setPayment] = useState({ paymentMode: 'bank_transfer', paymentReference: '' });

  const apply = (data) => {
    setExit(data);
    setInputs({
      leaveEncashmentDays: data.leaveEncashmentDays ?? '',
      perDayRate: data.perDayRate ?? '',
      otherEarnings: data.otherEarnings || [],
      otherDeductions: data.otherDeductions || [],
    });
  };

  const load = useCallback(async () => {
    try { const { data } = await exitApi.getById(id); apply(data.data); } catch {} finally { setLoading(false); }
  }, [id]);

  useEffect(() => { load(); }, [load]);

  const run = async (fn, message) => {
    setBusy(true);
    try {
      const { data } = await fn();
      if (data?.data?.settlement) apply(data.data); else await load();
      if (message) toast.success(message);
      return true;
    } catch { return false; } finally { setBusy(false); }
  };

  if (loading) return <Box sx={{ display: 'flex', justifyContent: 'center', py: 8 }}><CircularProgress /></Box>;
  if (!exit) return <Alert severity="error">Exit record not found</Alert>;

  const emp = exit.employee || {};
  const s = exit.settlement || {};
  const open = ['notice_period', 'exited'].includes(exit.status);
  const blockers = s.blockers || [];

  const saveInputs = () => run(() => exitApi.update(id, inputs), 'Settlement updated');

  const submitAsset = async () => {
    const ok = await run(() => exitApi.clearAsset(id, String(assetDialog.item.asset), { action: assetDialog.action, ...assetForm }),
      assetDialog.action === 'return' ? 'Asset returned' : 'Recovery added');
    if (ok) setAssetDialog(null);
  };

  const submitEdit = async () => {
    const ok = await run(() => exitApi.update(id, editForm), 'Exit updated');
    if (ok) setEditOpen(false);
  };

  const submitSettle = async () => {
    const ok = await run(() => exitApi.settle(id, payment), 'Full & final settlement completed');
    if (ok) setSettleOpen(false);
  };

  const doConfirm = async () => {
    if (confirm === 'exitNow') await run(() => exitApi.exitNow(id), 'Employee marked as exited');
    if (confirm === 'cancel') {
      const ok = await run(() => exitApi.cancel(id), 'Exit cancelled; employee is active again');
      if (ok) navigate('/exits');
    }
    setConfirm(null);
  };

  const inputsDirty = String(inputs.leaveEncashmentDays) !== String(exit.leaveEncashmentDays ?? '')
    || String(inputs.perDayRate) !== String(exit.perDayRate ?? '')
    || JSON.stringify(inputs.otherEarnings) !== JSON.stringify(exit.otherEarnings || [])
    || JSON.stringify(inputs.otherDeductions) !== JSON.stringify(exit.otherDeductions || []);

  return (
    <Box>
      <PageHeader
        title={`${emp.firstName} ${emp.lastName}`}
        subtitle={`${emp.employeeId} · ${emp.designation?.designationName || '-'} · ${emp.department?.departmentName || '-'}`}
        breadcrumbs={[{ label: 'Employee Exit', path: '/exits' }, { label: `${emp.firstName} ${emp.lastName}` }]}
        action={open && (
          <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
            <Button variant="outlined" startIcon={<EditIcon />} onClick={() => {
              setEditForm({
                exitType: exit.exitType, resignationDate: dateStr(exit.resignationDate),
                lastWorkingDate: dateStr(exit.lastWorkingDate), reason: exit.reason || '', remarks: exit.remarks || '',
              });
              setEditOpen(true);
            }}>Edit</Button>
            {exit.status === 'notice_period' && <Button variant="outlined" color="warning" startIcon={<LogoutIcon />} onClick={() => setConfirm('exitNow')}>Relieve Today</Button>}
            <Button variant="outlined" color="error" onClick={() => setConfirm('cancel')}>Cancel Exit</Button>
          </Box>
        )}
      />

      {/* Summary */}
      <Card variant="outlined" sx={{ borderRadius: 2, mb: 2 }}>
        <CardContent sx={{ display: 'flex', gap: 3, flexWrap: 'wrap', alignItems: 'center' }}>
          <Avatar src={emp.photo ? getApiUrl(`uploads/photos/${emp.photo}`) : undefined} sx={{ width: 56, height: 56, bgcolor: 'primary.main' }}>
            {`${emp.firstName?.[0] || ''}${emp.lastName?.[0] || ''}`}
          </Avatar>
          {[
            ['Status', <StatusChip key="s" status={exit.status} />],
            ['Exit Type', exitTypeLabel(exit.exitType)],
            ['Joined', formatDate(emp.joiningDate)],
            ['Notice Given', formatDate(exit.resignationDate)],
            ['Last Working Day', formatDate(exit.lastWorkingDate)],
            ['Employee Status', <StatusChip key="e" status={emp.status} />],
          ].map(([label, value]) => (
            <Box key={label}>
              <Typography variant="caption" color="text.secondary">{label}</Typography>
              <Box sx={{ typography: 'body2', fontWeight: 600 }}>{value}</Box>
            </Box>
          ))}
          {exit.reason && (
            <Box sx={{ flexBasis: '100%' }}>
              <Typography variant="caption" color="text.secondary">Reason</Typography>
              <Typography variant="body2">{exit.reason}</Typography>
            </Box>
          )}
        </CardContent>
      </Card>

      {exit.status === 'notice_period' && (
        <Alert severity="info" sx={{ mb: 2 }}>
          Serving notice. After {formatDate(exit.lastWorkingDate)} the employee is marked <b>Exited</b> automatically, removed from the active employee list and their login is disabled.
        </Alert>
      )}
      {open && blockers.length > 0 && (
        <Alert severity="warning" sx={{ mb: 2 }}>
          <b>Before settlement:</b>
          <ul style={{ margin: '4px 0 0', paddingLeft: 18 }}>{blockers.map((b) => <li key={b}>{b}</li>)}</ul>
        </Alert>
      )}
      {exit.status === 'settled' && (
        <Alert severity="success" sx={{ mb: 2 }}>
          Settled on {formatDate(exit.settledAt)} via {PAYMENT_MODES.find((p) => p.value === exit.paymentMode)?.label || exit.paymentMode}
          {exit.paymentReference ? ` (Ref: ${exit.paymentReference})` : ''}.
        </Alert>
      )}

      <Grid container spacing={2}>
        <Grid item xs={12} lg={7}>
          {/* Assets */}
          <Section title={`Assets to Return (${exit.assets.length})`}>
            {exit.assets.length === 0 ? <Empty>No company assets were assigned to this employee.</Empty> : (
              <Table size="small">
                <TableHead>
                  <TableRow><TableCell>Asset</TableCell><TableCell>Serial No.</TableCell><TableCell>Value</TableCell><TableCell>Status</TableCell><TableCell align="center">Action</TableCell></TableRow>
                </TableHead>
                <TableBody>
                  {exit.assets.map((a) => (
                    <TableRow key={String(a.asset)}>
                      <TableCell>
                        <Typography variant="body2" fontWeight={600}>{a.assetName}</Typography>
                        <Typography variant="caption" color="text.secondary">{a.assetCode} · {a.assetType}</Typography>
                      </TableCell>
                      <TableCell>{a.serialNumber || '-'}</TableCell>
                      <TableCell>{formatCurrency(a.purchasePrice)}</TableCell>
                      <TableCell>
                        <StatusChip status={a.clearance} />
                        {a.clearance === 'recovered' && <Typography variant="caption" display="block" color="error.main">− {formatCurrency(a.recoveryAmount)}</Typography>}
                      </TableCell>
                      <TableCell align="center">
                        {open && a.clearance === 'pending' ? (
                          <>
                            <Tooltip title="Mark returned"><IconButton size="small" color="success" onClick={() => { setAssetForm({ condition: a.condition || 'good', recoveryAmount: '', remarks: '' }); setAssetDialog({ item: a, action: 'return' }); }}><AssignmentReturnIcon fontSize="small" /></IconButton></Tooltip>
                            <Tooltip title="Not returned — recover cost"><IconButton size="small" color="error" onClick={() => { setAssetForm({ condition: a.condition || 'good', recoveryAmount: a.purchasePrice ?? '', remarks: '' }); setAssetDialog({ item: a, action: 'recover' }); }}><MoneyOffIcon fontSize="small" /></IconButton></Tooltip>
                          </>
                        ) : <Typography variant="caption" color="text.secondary">{a.clearedAt ? formatDate(a.clearedAt) : '-'}</Typography>}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </Section>

          {/* Salary */}
          <Section title="Pending Salary" action={<Button size="small" onClick={() => navigate('/payroll')}>Open Payroll</Button>}>
            {!s.salary?.length ? <Empty>No unpaid salary — every month up to the last working day is paid.</Empty> : (
              <Table size="small">
                <TableHead><TableRow><TableCell>Month</TableCell><TableCell>Payroll</TableCell><TableCell>LOP Days</TableCell><TableCell align="right">Net Amount</TableCell></TableRow></TableHead>
                <TableBody>
                  {s.salary.map((l) => (
                    <TableRow key={l.label}>
                      <TableCell>{l.label}</TableCell>
                      <TableCell><StatusChip status={l.status} /></TableCell>
                      <TableCell>{l.lopDays || 0}</TableCell>
                      <TableCell align="right">
                        {formatCurrency(l.amount)}
                        {l.estimated && <Typography variant="caption" display="block" color="text.secondary">estimate</Typography>}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
            {s.salary?.some((l) => l.estimated || l.status === 'draft') && (
              <Typography variant="caption" color="text.secondary" display="block" sx={{ mt: 1 }}>
                Estimated months are worked out from attendance and the salary structure. Process them in Payroll to get the final figure.
              </Typography>
            )}
          </Section>

          {/* Leave */}
          <Section title="Leave Balance & Encashment">
            {s.leave?.balances?.length ? (
              <Table size="small" sx={{ mb: 2 }}>
                <TableHead><TableRow><TableCell>Leave Type</TableCell><TableCell>Allocated</TableCell><TableCell>Taken</TableCell><TableCell>Remaining</TableCell><TableCell>Encashable</TableCell></TableRow></TableHead>
                <TableBody>
                  {s.leave.balances.map((l) => (
                    <TableRow key={String(l.leaveType)}>
                      <TableCell>{l.name}</TableCell><TableCell>{l.allocated}</TableCell><TableCell>{l.taken}</TableCell>
                      <TableCell><b>{l.remaining}</b></TableCell>
                      <TableCell>{l.encashable ? <Chip label="Yes" size="small" color="success" variant="outlined" /> : 'No'}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            ) : <Empty>No paid leave types.</Empty>}
            <Grid container spacing={2}>
              <Grid item xs={6}>
                <TextField size="small" fullWidth type="number" label="Days to encash" disabled={!open}
                  value={inputs.leaveEncashmentDays} placeholder={String(s.leave?.autoDays ?? 0)}
                  helperText={`Empty = ${s.leave?.autoDays ?? 0} (carry-forward leave)`}
                  onChange={(e) => setInputs({ ...inputs, leaveEncashmentDays: e.target.value })} />
              </Grid>
              <Grid item xs={6}>
                <TextField size="small" fullWidth type="number" label="Per-day rate" disabled={!open}
                  value={inputs.perDayRate} placeholder={String(s.leave?.perDayRate ?? 0)}
                  helperText="Empty = monthly Gross ÷ 30"
                  onChange={(e) => setInputs({ ...inputs, perDayRate: e.target.value })} />
              </Grid>
            </Grid>
          </Section>

          {/* Expenses */}
          <Section title="Pending Expense Claims" action={s.pendingExpenses?.length ? <Button size="small" onClick={() => navigate('/expenses')}>Open Expenses</Button> : null}>
            {!s.pendingExpenses?.length ? <Empty>No pending claims.</Empty> : (
              <Table size="small">
                <TableBody>
                  {s.pendingExpenses.map((x) => (
                    <TableRow key={x._id}>
                      <TableCell>{formatDate(x.expenseDate)}</TableCell>
                      <TableCell sx={{ textTransform: 'capitalize' }}>{x.expenseType}</TableCell>
                      <TableCell>{x.description}</TableCell>
                      <TableCell align="right">{formatCurrency(x.amount)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </Section>
        </Grid>

        {/* Settlement */}
        <Grid item xs={12} lg={5}>
          <Section title="Full & Final Settlement">
            <Typography variant="overline" color="text.secondary">Earnings</Typography>
            <Line label="Pending salary" value={formatCurrency(s.salaryDue || 0)} />
            <Line label={`Leave encashment (${s.leave?.days || 0} day × ${formatCurrency(s.leave?.perDayRate || 0)})`} value={formatCurrency(s.leave?.amount || 0)} />
            {(exit.status === 'settled' ? s.otherEarnings : exit.otherEarnings)?.map((r) => <Line key={r.name} label={r.name} value={formatCurrency(r.amount)} />)}
            <Line label="Total earnings" value={formatCurrency(s.totalEarnings || 0)} bold />
            <Divider sx={{ my: 1 }} />
            <Typography variant="overline" color="text.secondary">Deductions</Typography>
            <Line label="Assets not returned" value={formatCurrency(s.assetRecovery || 0)} />
            {(exit.status === 'settled' ? s.otherDeductions : exit.otherDeductions)?.map((r) => <Line key={r.name} label={r.name} value={formatCurrency(r.amount)} />)}
            <Line label="Total deductions" value={formatCurrency(s.totalDeductions || 0)} bold />
            <Divider sx={{ my: 1 }} />
            <Line
              label={s.netPayable < 0 ? 'Employee owes company' : 'Net payable to employee'}
              value={formatCurrency(Math.abs(s.netPayable || 0))} bold color={s.netPayable < 0 ? 'error.main' : 'success.main'}
            />

            {open && (
              <>
                <Divider sx={{ my: 2 }} />
                <Typography variant="subtitle2" fontWeight={700} sx={{ mb: 1 }}>Other earnings (bonus, gratuity, reimbursement…)</Typography>
                <AmountRows rows={inputs.otherEarnings} onChange={(v) => setInputs({ ...inputs, otherEarnings: v })} />
                <Typography variant="subtitle2" fontWeight={700} sx={{ mt: 2, mb: 1 }}>Other deductions (notice shortfall, advance…)</Typography>
                <AmountRows rows={inputs.otherDeductions} onChange={(v) => setInputs({ ...inputs, otherDeductions: v })} />
                <Box sx={{ display: 'flex', gap: 1, mt: 2 }}>
                  <Button variant="outlined" onClick={saveInputs} disabled={busy || !inputsDirty}>Save & Recalculate</Button>
                  <Button variant="contained" color="success" sx={{ flex: 1 }} disabled={busy || inputsDirty || blockers.length > 0} onClick={() => setSettleOpen(true)}>
                    Complete Settlement
                  </Button>
                </Box>
                {inputsDirty && <Typography variant="caption" color="warning.main">Save changes before settling.</Typography>}
              </>
            )}
          </Section>
        </Grid>
      </Grid>

      {/* Asset clearance */}
      <Dialog open={!!assetDialog} onClose={() => setAssetDialog(null)} maxWidth="xs" fullWidth PaperProps={{ sx: { borderRadius: 3 } }}>
        <DialogTitle fontWeight={600}>{assetDialog?.action === 'return' ? 'Asset Returned' : 'Asset Not Returned'}</DialogTitle>
        <DialogContent sx={{ pt: 2 }}>
          <Typography variant="body2" sx={{ mb: 2 }}>{assetDialog?.item.assetName} ({assetDialog?.item.assetCode})</Typography>
          {assetDialog?.action === 'return' ? (
            <TextField select label="Condition" fullWidth size="small" value={assetForm.condition} onChange={(e) => setAssetForm({ ...assetForm, condition: e.target.value })} sx={{ mb: 2 }}>
              {CONDITIONS.map((c) => <MenuItem key={c} value={c} sx={{ textTransform: 'capitalize' }}>{c}</MenuItem>)}
            </TextField>
          ) : (
            <TextField label="Amount to recover" type="number" fullWidth size="small" value={assetForm.recoveryAmount} onChange={(e) => setAssetForm({ ...assetForm, recoveryAmount: e.target.value })} sx={{ mb: 2 }}
              helperText="Deducted from the settlement; the asset is marked retired" />
          )}
          <TextField label="Remarks" fullWidth size="small" value={assetForm.remarks} onChange={(e) => setAssetForm({ ...assetForm, remarks: e.target.value })} />
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2.5, gap: 1 }}>
          <Button variant="outlined" onClick={() => setAssetDialog(null)}>Cancel</Button>
          <Button variant="contained" onClick={submitAsset} disabled={busy}>Confirm</Button>
        </DialogActions>
      </Dialog>

      {/* Edit details */}
      <Dialog open={editOpen} onClose={() => setEditOpen(false)} maxWidth="sm" fullWidth PaperProps={{ sx: { borderRadius: 3 } }}>
        <DialogTitle fontWeight={600}>Edit Exit</DialogTitle>
        <DialogContent sx={{ pt: 2 }}>
          <Grid container spacing={2} sx={{ mt: 0 }}>
            <Grid item xs={12} sm={6}>
              <TextField select label="Exit Type" fullWidth size="small" value={editForm.exitType || ''} onChange={(e) => setEditForm({ ...editForm, exitType: e.target.value })}>
                {EXIT_TYPES.map((t) => <MenuItem key={t.value} value={t.value}>{t.label}</MenuItem>)}
              </TextField>
            </Grid>
            <Grid item xs={12} sm={6}>
              <TextField label="Notice Date" type="date" fullWidth size="small" InputLabelProps={{ shrink: true }} value={editForm.resignationDate || ''} onChange={(e) => setEditForm({ ...editForm, resignationDate: e.target.value })} />
            </Grid>
            <Grid item xs={12} sm={6}>
              <TextField label="Last Working Date" type="date" fullWidth size="small" InputLabelProps={{ shrink: true }} value={editForm.lastWorkingDate || ''} onChange={(e) => setEditForm({ ...editForm, lastWorkingDate: e.target.value })} />
            </Grid>
            <Grid item xs={12}><TextField label="Reason" fullWidth size="small" value={editForm.reason || ''} onChange={(e) => setEditForm({ ...editForm, reason: e.target.value })} /></Grid>
            <Grid item xs={12}><TextField label="Remarks" fullWidth size="small" multiline minRows={2} value={editForm.remarks || ''} onChange={(e) => setEditForm({ ...editForm, remarks: e.target.value })} /></Grid>
          </Grid>
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2.5, gap: 1 }}>
          <Button variant="outlined" onClick={() => setEditOpen(false)}>Cancel</Button>
          <Button variant="contained" onClick={submitEdit} disabled={busy}>Save</Button>
        </DialogActions>
      </Dialog>

      {/* Settle */}
      <Dialog open={settleOpen} onClose={() => setSettleOpen(false)} maxWidth="xs" fullWidth PaperProps={{ sx: { borderRadius: 3 } }}>
        <DialogTitle fontWeight={600}>Complete Settlement</DialogTitle>
        <DialogContent sx={{ pt: 2 }}>
          <Typography variant="body2" sx={{ mb: 2 }}>
            {s.netPayable < 0 ? 'Amount to collect from employee' : 'Net amount to pay'}: <b>{formatCurrency(Math.abs(s.netPayable || 0))}</b>.
            Processed payrolls in this settlement will be marked paid and the figures locked.
          </Typography>
          <TextField select label="Payment Mode" fullWidth size="small" value={payment.paymentMode} onChange={(e) => setPayment({ ...payment, paymentMode: e.target.value })} sx={{ mb: 2 }}>
            {PAYMENT_MODES.map((p) => <MenuItem key={p.value} value={p.value}>{p.label}</MenuItem>)}
          </TextField>
          <TextField label="Reference (UTR / cheque no.)" fullWidth size="small" value={payment.paymentReference} onChange={(e) => setPayment({ ...payment, paymentReference: e.target.value })} />
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2.5, gap: 1 }}>
          <Button variant="outlined" onClick={() => setSettleOpen(false)}>Cancel</Button>
          <Button variant="contained" color="success" onClick={submitSettle} disabled={busy}>Settle</Button>
        </DialogActions>
      </Dialog>

      <ConfirmDialog
        open={!!confirm}
        title={confirm === 'exitNow' ? 'Relieve Today' : 'Cancel Exit'}
        message={confirm === 'exitNow'
          ? 'Today becomes the last working day. The employee is marked Exited now and their login is disabled.'
          : 'The exit is withdrawn and the employee becomes active again (login re-enabled).'}
        confirmText={confirm === 'exitNow' ? 'Relieve' : 'Cancel Exit'}
        onConfirm={doConfirm}
        onClose={() => setConfirm(null)}
        loading={busy}
      />
    </Box>
  );
};

export default ExitDetail;
