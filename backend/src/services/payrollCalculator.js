const Attendance = require('../models/Attendance');
const Leave = require('../models/Leave');
const Permission = require('../models/Permission');
const Holiday = require('../models/Holiday');
const Employee = require('../models/Employee');
const ApiError = require('../utils/ApiError');
const { dayKey, payrollPeriod, startOfDay, PAYROLL_CYCLE_START_DAY } = require('../utils/time');

// Weekly off days (0 = Sunday … 6 = Saturday). Default Sunday only; Saturday is a working day.
const WEEKLY_OFF = (process.env.WEEKLY_OFF_DAYS || '0').split(',').map(Number);

const round2 = (n) => Math.round(n * 100) / 100;

/**
 * Day-by-day attendance summary for one employee over the payroll period of month/year
 * (26th of the previous month to the 25th — see payrollPeriod), used for Loss of Pay (LOP).
 *
 * Per working day:
 *   present / late                       → paid
 *   approved paid leave                  → paid
 *   approved unpaid (LOP) leave          → 1 LOP (0.5 for half-day)
 *   half-day attendance not covered by paid half-day leave → 0.5 LOP
 *   absent / no record (past days)       → 1 LOP
 *   approved permission beyond the monthly quota (type half_day) → at least 0.5 LOP that day
 * Weekly offs and holidays are paid. Days before joining / after exit are LOP.
 */
const computeAttendanceSummary = async (employeeId, month, year) => {
  const employee = await Employee.findById(employeeId).select('firstName lastName employeeId salary joiningDate exitDate').lean();
  if (!employee) throw new ApiError('Employee not found', 404);

  const { start, end, days: daysInPeriod } = payrollPeriod(month, year);
  const [attendance, leaves, permissions, holidays] = await Promise.all([
    Attendance.find({ employee: employeeId, date: { $gte: start, $lt: end } }).lean(),
    Leave.find({ employee: employeeId, status: 'approved', fromDate: { $lt: end }, toDate: { $gte: start } })
      .populate('leaveType', 'leaveTypeName isPaid').lean(),
    Permission.find({ employee: employeeId, status: 'approved', date: { $gte: start, $lt: end } }).lean(),
    Holiday.find({ holidayDate: { $gte: start, $lt: end } }).select('holidayDate holidayName').lean(),
  ]);

  const attByDay = new Map(attendance.map((a) => [dayKey(a.date), a]));
  const holidayByDay = new Map(holidays.map((h) => [dayKey(h.holidayDate), h.holidayName]));
  const leaveByDay = new Map();
  leaves.forEach((l) => {
    for (let d = startOfDay(l.fromDate); d <= l.toDate; d.setDate(d.getDate() + 1)) leaveByDay.set(dayKey(d), l);
  });
  const halfDayPermissionDays = new Set(permissions.filter((p) => p.type === 'half_day').map((p) => dayKey(p.date)));

  const today = startOfDay(new Date());
  const joined = employee.joiningDate ? startOfDay(employee.joiningDate) : null;
  const exited = employee.exitDate ? startOfDay(employee.exitDate) : null;

  const s = {
    daysInPeriod, periodStart: dayKey(start), periodEnd: dayKey(new Date(end.getFullYear(), end.getMonth(), end.getDate() - 1)),
    weeklyOffs: 0, holidays: 0, workingDays: 0,
    presentDays: 0, lateDays: 0, halfDays: 0, absentDays: 0,
    paidLeaveDays: 0, unpaidLeaveDays: 0,
    permissionMinutes: permissions.filter((p) => p.type === 'permission').reduce((n, p) => n + p.minutes, 0),
    permissionHalfDays: 0, notEmployedDays: 0, lopDays: 0,
    attendanceRecords: attendance.length,
  };
  const days = [];

  for (let i = 0; i < daysInPeriod; i++) {
    const date = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
    const key = dayKey(date);
    const att = attByDay.get(key);
    const leave = leaveByDay.get(key);
    const paidLeave = leave && leave.leaveType?.isPaid !== false;
    let kind;
    let lop = 0;

    if ((joined && date < joined) || (exited && date > exited)) {
      kind = 'not_employed'; lop = 1; s.notEmployedDays++;
    } else if (holidayByDay.has(key)) {
      kind = 'holiday'; s.holidays++;
    } else if (WEEKLY_OFF.includes(date.getDay())) {
      kind = 'weekly_off'; s.weeklyOffs++;
    } else {
      s.workingDays++;
      const status = att?.attendanceStatus;
      if (leave && !leave.halfDay) {
        kind = paidLeave ? 'paid_leave' : 'unpaid_leave';
        if (paidLeave) s.paidLeaveDays++; else { s.unpaidLeaveDays++; lop = 1; }
      } else if (leave?.halfDay) {
        // Half-day leave: the leave half is paid/unpaid by type; the other half needs a check-in
        kind = 'half_day_leave'; s.halfDays++;
        const worked = Boolean(att?.checkIn) || date > today;
        if (att?.checkIn) s.presentDays += 0.5;
        if (status === 'late') s.lateDays++;
        if (paidLeave) s.paidLeaveDays += 0.5; else s.unpaidLeaveDays += 0.5;
        lop = (paidLeave ? 0 : 0.5) + (worked ? 0 : 0.5);
      } else if (status === 'present' || status === 'late') {
        kind = status; s.presentDays++;
        if (status === 'late') s.lateDays++;
      } else if (status === 'half_day') {
        kind = 'half_day'; s.halfDays++; s.presentDays += 0.5; lop = 0.5;
      } else if (status === 'on_leave') {
        kind = 'paid_leave'; s.paidLeaveDays++; // marked manually by HR
      } else if (status === 'holiday' || status === 'weekend') {
        kind = status;
      } else if (date >= today) {
        kind = 'upcoming'; // today/future without a check-in yet — not counted as absence
      } else {
        kind = 'absent'; s.absentDays++; lop = 1;
      }

      if (halfDayPermissionDays.has(key)) {
        s.permissionHalfDays++;
        lop = Math.max(lop, 0.5);
      }
    }

    s.lopDays += lop;
    days.push({ date: key, kind, lop, checkIn: att?.checkIn, checkOut: att?.checkOut, late: att?.late?.minutes || 0, leave: leave?.leaveType?.leaveTypeName });
  }

  s.lopDays = round2(s.lopDays);
  s.payableDays = round2(daysInPeriod - s.lopDays);
  return { employee, summary: s, days };
};

// ESI: employees who joined on/after this date use the new Basic + DA rule; earlier joiners keep the old gross rule
const ESI_NEW_RULE_FROM = startOfDay(process.env.ESI_NEW_RULE_FROM || '2026-09-17');
const ESI_WAGE_LIMIT = 21000;
const ESI_RATE = 0.0075;
const PF_RATE = 0.12;

// An allowance named "DA" / "Dearness Allowance" counts as DA
const isDA = (name = '') => /^\s*(da\b|dearness)/i.test(name);
const ESI_ROW = /^ESI\b/i;
const PF_ROW = /^(E?PF\b|provident)/i;
const esiRuleFor = (joiningDate) => (joiningDate && startOfDay(joiningDate) >= ESI_NEW_RULE_FROM ? 'new' : 'old');

/**
 * Statutory amounts. Eligibility uses the full monthly wage; PF and ESI are charged on the
 * wage actually earned for the payable days (Basic + DA × payable days / days in period):
 *   PF       = earned (Basic + DA) × 12%
 *   ESI (joined on/after ESI_NEW_RULE_FROM) = IF(Basic + DA > 21000, 0, earned (Basic + DA) × 0.75%)
 *   ESI (joined before)                     = IF(Gross > 21000, 0, Salary earned × 0.75%)
 *   Bonus    = (Basic + DA) × 8.33%
 *   EL       = (Basic + DA) / 26 × 1.3
 *   Gratuity = (Basic + DA) / 26 × 15 / 12
 * Bonus / EL / Gratuity are employer contributions (not part of gross or net); PF and ESI are deducted from net.
 */
const computeStatutory = ({ basicSalary, allowances, fixedGross, salaryEarned, joiningDate, payRatio = 1 }) => {
  const basicDA = Number(basicSalary) + allowances.filter((a) => isDA(a.name)).reduce((n, a) => n + (Number(a.amount) || 0), 0);
  const earnedBasicDA = Math.round(basicDA * payRatio);
  const esiRule = esiRuleFor(joiningDate);
  const esi = esiRule === 'new'
    ? (basicDA > ESI_WAGE_LIMIT ? 0 : earnedBasicDA * ESI_RATE)
    : (fixedGross > ESI_WAGE_LIMIT ? 0 : salaryEarned * ESI_RATE);
  return {
    basicDA,
    earnedBasicDA,
    esiWage: esiRule === 'new' ? earnedBasicDA : Math.round(salaryEarned),
    esiRule,
    pf: Math.round(earnedBasicDA * PF_RATE),
    esi: Math.round(esi),
    contributions: [
      { name: 'Bonus (8.33%)', amount: Math.round(basicDA * 0.0833) },
      { name: 'EL', amount: Math.round((basicDA / 26) * 1.3) },
      { name: 'Gratuity', amount: Math.round(((basicDA / 26) * 15) / 12) },
    ],
  };
};

/**
 * Final amounts:
 *   Monthly gross            = Basic + allowances (+ overtime), unchanged by attendance
 *   Payable (attendance-adjusted) gross = fixed gross / days in period × payable days  (= fixed gross − LOP)
 *   Net = payable gross + overtime − PF − ESI − other deductions
 * LOP is shown as a deduction line, so it is taken once only.
 */
const computeSalary = ({ basicSalary = 0, allowances = [], deductions = [], overtimePay = 0 }, summary, employee = {}) => {
  const totalAllowances = allowances.reduce((n, a) => n + (Number(a.amount) || 0), 0);
  const fixedGross = Number(basicSalary) + totalAllowances;
  const perDaySalary = round2(fixedGross / summary.daysInPeriod);
  const payableDays = Math.max(0, summary.daysInPeriod - summary.lopDays);
  const payRatio = summary.daysInPeriod ? payableDays / summary.daysInPeriod : 1;
  const payableGross = Math.round(fixedGross * payRatio);
  const lopDeduction = fixedGross - payableGross;
  const grossSalary = fixedGross + Number(overtimePay || 0);

  const statutory = computeStatutory({
    basicSalary, allowances, fixedGross, salaryEarned: payableGross + Number(overtimePay || 0), joiningDate: employee.joiningDate, payRatio,
  });

  // LOP, PF and ESI are always recalculated, never taken from the form
  const allDeductions = deductions.filter((d) => d.name && !/^Loss of Pay/.test(d.name) && !ESI_ROW.test(d.name) && !PF_ROW.test(d.name));
  if (statutory.pf > 0) allDeductions.push({ name: 'PF (12%)', amount: statutory.pf });
  if (statutory.esi > 0) allDeductions.push({ name: 'ESI (0.75%)', amount: statutory.esi });
  if (lopDeduction > 0) allDeductions.push({ name: `Loss of Pay (${summary.lopDays} day${summary.lopDays === 1 ? '' : 's'})`, amount: lopDeduction });

  const totalDeductions = allDeductions.reduce((n, d) => n + (Number(d.amount) || 0), 0);
  return {
    totalAllowances, deductions: allDeductions, totalDeductions, grossSalary, fixedGross, payableGross,
    netSalary: Math.max(0, grossSalary - totalDeductions), perDaySalary, lopDeduction,
    pf: statutory.pf, esi: statutory.esi, esiRule: statutory.esiRule, basicDA: statutory.basicDA,
    earnedBasicDA: statutory.earnedBasicDA, esiWage: statutory.esiWage, contributions: statutory.contributions,
  };
};

// Every Payroll field that comes from attendance and the salary calculation
const payrollFields = (summary, pay) => ({
  deductions: pay.deductions,
  totalAllowances: pay.totalAllowances,
  totalDeductions: pay.totalDeductions,
  grossSalary: pay.grossSalary,
  payableGross: pay.payableGross,
  netSalary: pay.netSalary,
  perDaySalary: pay.perDaySalary,
  lopDeduction: pay.lopDeduction,
  periodStart: summary.periodStart,
  periodEnd: summary.periodEnd,
  daysInPeriod: summary.daysInPeriod,
  basicDA: pay.basicDA,
  earnedBasicDA: pay.earnedBasicDA,
  esiWage: pay.esiWage,
  pf: pay.pf,
  esi: pay.esi,
  esiRule: pay.esiRule,
  contributions: pay.contributions,
  workingDays: summary.workingDays,
  presentDays: summary.presentDays,
  absentDays: summary.absentDays,
  leaveDays: summary.paidLeaveDays + summary.unpaidLeaveDays,
  weeklyOffs: summary.weeklyOffs,
  holidays: summary.holidays,
  lateDays: summary.lateDays,
  halfDays: summary.halfDays,
  paidLeaveDays: summary.paidLeaveDays,
  unpaidLeaveDays: summary.unpaidLeaveDays,
  permissionMinutes: summary.permissionMinutes,
  permissionHalfDays: summary.permissionHalfDays,
  notEmployedDays: summary.notEmployedDays,
  lopDays: summary.lopDays,
  payableDays: summary.payableDays,
});

// Recalculate a saved payroll from the latest attendance, keeping its salary structure.
// Paid payroll is final and never changes.
const recalcPayroll = async (payroll) => {
  if (!payroll || payroll.status === 'paid') return payroll;
  const { employee, summary } = await computeAttendanceSummary(payroll.employee?._id || payroll.employee, payroll.month, payroll.year);
  const pay = computeSalary({
    basicSalary: payroll.basicSalary,
    allowances: (payroll.allowances || []).map((a) => ({ name: a.name, amount: a.amount })),
    deductions: (payroll.deductions || []).map((d) => ({ name: d.name, amount: d.amount })),
    overtimePay: payroll.overtimePay,
  }, summary, employee);
  Object.assign(payroll, payrollFields(summary, pay), { attendanceSyncedAt: new Date() });
  await payroll.save();
  return payroll;
};

// True when attendance, leave or permission in the payroll's period changed after it was last calculated
const isStale = async (payroll) => {
  if (!payroll || payroll.status === 'paid') return false;
  const since = payroll.attendanceSyncedAt || payroll.processedAt || payroll.updatedAt;
  if (!since) return true;
  const employee = payroll.employee?._id || payroll.employee;
  const { start, end } = payrollPeriod(payroll.month, payroll.year);
  const changed = { $gt: since };
  const hits = await Promise.all([
    Attendance.exists({ employee, date: { $gte: new Date(start.getTime() - 86400000), $lt: end }, updatedAt: changed }),
    Leave.exists({ employee, fromDate: { $lt: end }, toDate: { $gte: start }, updatedAt: changed }),
    Permission.exists({ employee, date: { $gte: start, $lt: end }, updatedAt: changed }),
  ]);
  return hits.some(Boolean);
};

// Recalculate only if something changed since the last calculation; returns the (possibly updated) payroll
const refreshIfStale = async (payroll) => ((await isStale(payroll)) ? recalcPayroll(payroll) : payroll);

// Payroll month (and year) whose period contains the given date
const payrollMonthFor = (date) => {
  const d = startOfDay(date);
  let month = d.getMonth() + 1;
  let year = d.getFullYear();
  if (PAYROLL_CYCLE_START_DAY > 1 && d.getDate() >= PAYROLL_CYCLE_START_DAY) {
    month += 1;
    if (month > 12) { month = 1; year += 1; }
  }
  return { month, year };
};

// After attendance changes: recalculate the unpaid payrolls of these employees whose periods cover the dates
const syncPayrolls = async (employeeIds, dates) => {
  const Payroll = require('../models/Payroll');
  const months = new Map();
  dates.filter(Boolean).forEach((d) => {
    const m = payrollMonthFor(d);
    months.set(`${m.year}-${m.month}`, m);
  });
  if (!months.size) return 0;
  const filter = {
    status: { $ne: 'paid' },
    $or: [...months.values()].map(({ month, year }) => ({ month, year })),
  };
  const ids = (employeeIds || []).filter(Boolean);
  if (ids.length) filter.employee = { $in: ids };
  const payrolls = await Payroll.find(filter);
  for (const p of payrolls) await recalcPayroll(p); // eslint-disable-line no-await-in-loop
  return payrolls.length;
};

module.exports = {
  computeAttendanceSummary, computeSalary, payrollFields, recalcPayroll, refreshIfStale, syncPayrolls, payrollMonthFor,
  esiRuleFor, ESI_NEW_RULE_FROM,
};
