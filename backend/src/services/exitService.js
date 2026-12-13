const mongoose = require('mongoose');
const Exit = require('../models/Exit');
const Employee = require('../models/Employee');
const User = require('../models/User');
const Asset = require('../models/Asset');
const Payroll = require('../models/Payroll');
const Expense = require('../models/Expense');
const Leave = require('../models/Leave');
const LeaveType = require('../models/LeaveType');
const ApiError = require('../utils/ApiError');
const { notifyHR } = require('../utils/notify');
const { startOfDay, dayKey } = require('../utils/time');
const {
  computeAttendanceSummary, computeSalary, balanceStructure, recalcPayroll, payrollMonthFor,
} = require('./payrollCalculator');

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const OPEN = ['notice_period', 'exited']; // exits that can still change
const round2 = (n) => Math.round(n * 100) / 100;
const sumRows = (rows = []) => rows.reduce((n, r) => n + (Number(r.amount) || 0), 0);
const monthIndex = ({ month, year }) => year * 12 + (month - 1);
const fromIndex = (i) => ({ month: (i % 12) + 1, year: Math.floor(i / 12) });
// How far back to look for payroll months that were never processed, when nothing was ever paid
const UNPAID_LOOKBACK_MONTHS = 2;
const MAX_SALARY_MONTHS = 12;

// Unpaid payrolls depend on the exit date (days after it are not paid): recalculate them
const refreshPayrolls = async (employeeId) => {
  const payrolls = await Payroll.find({ employee: employeeId, status: { $ne: 'paid' } });
  for (const p of payrolls) { // eslint-disable-line no-restricted-syntax
    try { await recalcPayroll(p); } catch (err) { console.error(`Payroll ${p._id} not recalculated:`, err.message); } // eslint-disable-line no-await-in-loop
  }
};

const assetSnapshot = (a) => ({
  asset: a._id,
  assetCode: a.assetCode,
  assetName: a.assetName,
  assetType: a.assetType,
  serialNumber: a.serialNumber,
  assignedDate: a.assignedDate,
  purchasePrice: a.purchasePrice,
  condition: a.condition,
});

// Keep the asset checklist in step with the Asset module while the exit is open:
// assets given to the employee later are added; assets returned from the Asset page are ticked off.
const syncAssets = async (exit) => {
  if (!OPEN.includes(exit.status)) return false;
  const employeeId = exit.employee?._id || exit.employee;
  const held = await Asset.find({ assignedEmployee: employeeId, status: 'assigned' }).lean();
  const heldIds = new Set(held.map((a) => String(a._id)));
  const listed = new Set(exit.assets.map((a) => String(a.asset)));
  let changed = false;

  held.forEach((a) => {
    if (!listed.has(String(a._id))) { exit.assets.push(assetSnapshot(a)); changed = true; }
  });
  exit.assets.forEach((item) => {
    if (item.clearance === 'pending' && !heldIds.has(String(item.asset))) {
      item.clearance = 'returned';
      item.clearedAt = new Date();
      item.remarks = item.remarks || 'Returned (Asset module)';
      changed = true;
    }
  });
  if (changed) await exit.save();
  return changed;
};

// Payroll months between the last paid month and the last working day that still need paying
const salaryLines = async (employee, lastWorkingDate) => {
  const end = payrollMonthFor(lastWorkingDate);
  const endIdx = monthIndex(end);
  const [lastPaid, unpaid] = await Promise.all([
    Payroll.findOne({ employee: employee._id, status: 'paid' }).sort({ year: -1, month: -1 }).select('month year').lean(),
    Payroll.find({ employee: employee._id, status: { $ne: 'paid' } }).lean(),
  ]);

  let startIdx = lastPaid ? monthIndex(lastPaid) + 1 : endIdx - UNPAID_LOOKBACK_MONTHS;
  if (employee.joiningDate) startIdx = Math.max(startIdx, monthIndex(payrollMonthFor(employee.joiningDate)));
  startIdx = Math.max(startIdx, endIdx - MAX_SALARY_MONTHS + 1);

  const byKey = new Map(unpaid.map((p) => [monthIndex(p), p]));
  const indexes = new Set(unpaid.map(monthIndex).filter((i) => i <= endIdx));
  for (let i = startIdx; i <= endIdx; i++) indexes.add(i);

  const lines = [];
  for (const idx of [...indexes].sort((a, b) => a - b)) { // eslint-disable-line no-restricted-syntax
    const { month, year } = fromIndex(idx);
    const label = `${MONTHS[month - 1]} ${year}`;
    const payroll = byKey.get(idx);
    if (payroll) {
      lines.push({
        month, year, label, payroll: payroll._id, status: payroll.status, estimated: false,
        amount: payroll.netSalary || 0, lopDays: payroll.lopDays || 0,
      });
      continue; // eslint-disable-line no-continue
    }
    // Not processed yet: estimate from attendance and the employee's salary structure
    let amount = 0;
    let lopDays = 0;
    try {
      const gross = Number(employee.salary) || 0;
      if (gross > 0) {
        const basic = employee.basicSalary ?? gross;
        const da = employee.da ?? 0;
        const { summary } = await computeAttendanceSummary(employee._id, month, year); // eslint-disable-line no-await-in-loop
        const pay = computeSalary({
          basicSalary: basic,
          allowances: balanceStructure({ monthlyGross: gross, basicSalary: basic, da, allowances: [] }),
          pfSalary: employee.pfSalary, esiSalary: employee.esiSalary, pfRate: employee.pfRate, esiRate: employee.esiRate,
        }, summary, employee);
        amount = pay.netSalary;
        lopDays = summary.lopDays;
      }
    } catch (err) {
      console.error(`Exit salary estimate for ${label} failed:`, err.message);
    }
    lines.push({ month, year, label, payroll: null, status: 'not_processed', estimated: true, amount, lopDays });
  }
  return lines;
};

// Remaining paid leave in the year of the last working day
const leaveBalance = async (employee, lastWorkingDate) => {
  const year = new Date(lastWorkingDate).getFullYear();
  const [types, taken] = await Promise.all([
    LeaveType.find({ status: 'active', isPaid: { $ne: false } }).lean(),
    Leave.aggregate([
      {
        $match: {
          employee: new mongoose.Types.ObjectId(String(employee._id)),
          status: 'approved',
          fromDate: { $gte: new Date(year, 0, 1), $lt: new Date(year + 1, 0, 1) },
        },
      },
      { $group: { _id: '$leaveType', days: { $sum: '$totalDays' } } },
    ]),
  ]);
  const takenBy = Object.fromEntries(taken.map((t) => [String(t._id), t.days]));
  return types
    .filter((t) => t.gender === 'all' || !t.gender || t.gender === employee.gender)
    .map((t) => {
      const used = takenBy[String(t._id)] || 0;
      return {
        leaveType: t._id, name: t.leaveTypeName, code: t.leaveCode, encashable: !!t.isCarryForward,
        allocated: t.totalDays, taken: used, remaining: Math.max(0, t.totalDays - used),
      };
    });
};

/**
 * Full & final settlement, worked out live from payroll, leave, expenses and the asset checklist.
 *   Earnings   = unpaid salary (processed payroll net, or an estimate) + leave encashment + other earnings
 *   Deductions = cost of assets not returned + other deductions
 * blockers lists what must be done before it can be marked settled.
 */
const computeSettlement = async (exit, employee) => {
  if (exit.status === 'settled' && exit.settlement) return { ...exit.settlement, blockers: [], frozen: true };

  const [salary, leaves, pendingExpenses] = await Promise.all([
    salaryLines(employee, exit.lastWorkingDate),
    leaveBalance(employee, exit.lastWorkingDate),
    Expense.find({ employee: employee._id, status: 'pending' }).select('expenseType amount description expenseDate').lean(),
  ]);

  const autoDays = leaves.filter((l) => l.encashable).reduce((n, l) => n + l.remaining, 0);
  const encashDays = exit.leaveEncashmentDays ?? autoDays;
  const perDayRate = exit.perDayRate ?? round2((Number(employee.salary) || 0) / 30);
  const leaveEncashment = Math.round(encashDays * perDayRate);

  const salaryDue = sumRows(salary);
  const assetRecovery = sumRows(exit.assets.filter((a) => a.clearance === 'recovered').map((a) => ({ amount: a.recoveryAmount })));
  const otherEarnings = sumRows(exit.otherEarnings);
  const otherDeductions = sumRows(exit.otherDeductions);
  const totalEarnings = salaryDue + leaveEncashment + otherEarnings;
  const totalDeductions = assetRecovery + otherDeductions;

  const blockers = [];
  if (exit.status === 'notice_period') blockers.push(`Employee is serving notice until ${dayKey(exit.lastWorkingDate)}`);
  const pendingAssets = exit.assets.filter((a) => a.clearance === 'pending');
  if (pendingAssets.length) blockers.push(`${pendingAssets.length} asset(s) not returned or recovered`);
  if (pendingExpenses.length) blockers.push(`${pendingExpenses.length} expense claim(s) waiting for approval`);
  const unprocessed = salary.filter((s) => s.status === 'not_processed' || s.status === 'draft');
  if (unprocessed.length) blockers.push(`Process payroll for ${unprocessed.map((s) => s.label).join(', ')}`);

  return {
    salary, salaryDue,
    leave: { balances: leaves, autoDays, days: encashDays, perDayRate, amount: leaveEncashment },
    pendingExpenses,
    assetRecovery,
    otherEarnings: exit.otherEarnings || [],
    otherDeductions: exit.otherDeductions || [],
    totalEarnings, totalDeductions,
    netPayable: totalEarnings - totalDeductions,
    blockers,
    frozen: false,
  };
};

// Last working day is over: cut the employee from the active list and disable their login
const markExited = async (exit, byUserId) => {
  exit.status = 'exited';
  exit.exitedAt = new Date();
  await exit.save();
  const employee = await Employee.findByIdAndUpdate(
    exit.employee?._id || exit.employee,
    { status: 'exited', exitDate: exit.lastWorkingDate, exitReason: exit.reason },
    { new: true }
  );
  if (employee?.user) {
    await User.findByIdAndUpdate(employee.user, { status: 'inactive', $unset: { refreshToken: 1 } });
  }
  if (employee) {
    notifyHR({
      title: `${employee.fullName || `${employee.firstName} ${employee.lastName}`} has exited`,
      message: 'Login disabled. Complete asset clearance and the full & final settlement.',
      type: 'exit',
      link: `/exits/${exit._id}`,
    }, byUserId);
  }
  return exit;
};

// Bring an employee back (exit cancelled, or the last working day moved to the future)
const reinstate = async (employeeId, { clearExit }) => {
  const update = { status: 'active' };
  if (clearExit) Object.assign(update, { $unset: { exitDate: 1, exitReason: 1 } });
  const employee = await Employee.findByIdAndUpdate(employeeId, update, { new: true });
  if (employee?.user) await User.findByIdAndUpdate(employee.user, { status: 'active' });
  return employee;
};

// Run on start-up, every hour and before the exit list is read
const applyDueExits = async () => {
  const due = await Exit.find({ status: 'notice_period', lastWorkingDate: { $lt: startOfDay(new Date()) } });
  for (const exit of due) { // eslint-disable-line no-restricted-syntax
    try { await markExited(exit); } catch (err) { console.error(`Exit ${exit._id} not applied:`, err.message); } // eslint-disable-line no-await-in-loop
  }
  return due.length;
};

const getOpenExit = async (id) => {
  const exit = await Exit.findById(id);
  if (!exit) throw new ApiError('Exit record not found', 404);
  if (!OPEN.includes(exit.status)) throw new ApiError(`This exit is already ${exit.status}`, 400);
  return exit;
};

module.exports = {
  OPEN, refreshPayrolls, syncAssets, computeSettlement, markExited, reinstate, applyDueExits, getOpenExit, assetSnapshot,
};
