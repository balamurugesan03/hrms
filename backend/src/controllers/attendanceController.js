const Attendance = require('../models/Attendance');
const Employee = require('../models/Employee');
const Shift = require('../models/Shift');
const Permission = require('../models/Permission');
const Holiday = require('../models/Holiday');
const Leave = require('../models/Leave');
const { syncPayrolls, WEEKLY_OFF } = require('../services/payrollCalculator');
const ApiResponse = require('../utils/ApiResponse');
const ApiError = require('../utils/ApiError');
const { paginate } = require('../utils/pagination');
const { toMinutes, nowHHmm, startOfDay, monthRange, formatMinutes, dayKey } = require('../utils/time');
const {
  initialApprovals, awaitingFilter, visibleToEmployee, recordDecision, notifyApprovers, notifyDecision, approvalPopulate,
} = require('../utils/approval');

// Keep unpaid payrolls in step with attendance; a sync failure must not fail the attendance save
const syncPayrollsSafe = async (employees, dates) => {
  try {
    await syncPayrolls(employees, dates);
  } catch (err) {
    console.error('Payroll sync after attendance change failed:', err.message);
  }
};

const markAttendance = async (req, res, next) => {
  try {
    const { employee, date, checkIn, checkOut, attendanceStatus, notes } = req.body;
    if (!employee) throw new ApiError('Please select an employee', 400);
    if (!date) throw new ApiError('Date is required', 400);
    if (!(await Employee.exists({ _id: employee }))) throw new ApiError('Employee not found', 404);

    const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
    if (checkIn && !HHMM.test(checkIn)) throw new ApiError('Check-in time must be in HH:mm format (e.g. 09:30)', 400);
    if (checkOut && !HHMM.test(checkOut)) throw new ApiError('Check-out time must be in HH:mm format (e.g. 18:30)', 400);

    let workingHours = 0;
    if (checkIn && checkOut) {
      workingHours = Math.round(Math.max(0, (toMinutes(checkOut) - toMinutes(checkIn)) / 60) * 100) / 100;
    }

    // Store at local midnight like self check-in, and match the whole day so an existing
    // check-in record (local or UTC midnight) is updated instead of duplicated
    const day = startOfDay(date);
    const nextDay = new Date(day);
    nextDay.setDate(nextDay.getDate() + 1);
    const attendance = await Attendance.findOneAndUpdate(
      { employee, date: { $gte: day, $lt: nextDay } },
      { employee, date: day, checkIn, checkOut, workingHours, attendanceStatus, notes, markedBy: req.user._id },
      { upsert: true, new: true, runValidators: true }
    );

    await syncPayrollsSafe([employee], [day]);
    ApiResponse.success(res, attendance, 'Attendance marked');
  } catch (error) {
    next(error);
  }
};

const getAttendance = async (req, res, next) => {
  try {
    const { page = 1, limit = 20, employee, month, year, status, date } = req.query;
    const filter = {};

    if (employee) filter.employee = employee;
    if (req.user.role === 'employee') filter.employee = req.user.employee;
    if (status) filter.attendanceStatus = status;
    if (date) {
      // Match the whole calendar day: records may be stored at local or UTC midnight
      const [y, m, d] = String(date).split('T')[0].split('-').map(Number);
      filter.date = { $gte: new Date(y, m - 1, d), $lt: new Date(y, m - 1, d + 1) };
    } else if (month && year) {
      const start = new Date(year, month - 1, 1);
      const end = new Date(year, month, 0, 23, 59, 59);
      filter.date = { $gte: start, $lte: end };
    }

    const { docs, pagination } = await paginate(Attendance, filter, {
      page,
      limit,
      sort: { date: -1 },
      populate: [
        { path: 'employee', select: 'firstName lastName employeeId photo isDriver' },
        ...approvalPopulate('late.'),
      ],
    });

    ApiResponse.paginated(res, docs, pagination);
  } catch (error) {
    next(error);
  }
};

const getTodayAttendance = async (req, res, next) => {
  try {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const tomorrow = new Date(today);
    tomorrow.setDate(tomorrow.getDate() + 1);

    const [employees, attendance] = await Promise.all([
      Employee.find({ status: 'active' })
        .select('firstName lastName employeeId photo department shift isDriver')
        .populate('department', 'departmentName')
        .populate('shift', 'shiftName startTime endTime graceTime')
        .lean(),
      Attendance.find({ date: { $gte: today, $lt: tomorrow } })
        .populate('employee', 'firstName lastName employeeId photo department')
        .lean(),
    ]);
    const totalEmployees = employees.length;

    const present = attendance.filter((a) => a.checkIn).length;
    const onLeave = attendance.filter((a) => a.attendanceStatus === 'on_leave').length;
    const late = attendance.filter((a) => a.attendanceStatus === 'late').length;
    const absent = Math.max(0, totalEmployees - present - onLeave);
    const checkedOut = attendance.filter((a) => a.checkOut).length;

    // One row per active employee: their punch in/out today (or not punched yet)
    const byEmployee = new Map(attendance.map((a) => [String(a.employee?._id), a]));
    const punchLog = employees.map((emp) => {
      const rec = byEmployee.get(String(emp._id));
      return {
        _id: emp._id,
        employee: emp,
        shift: emp.shift,
        checkIn: rec?.checkIn || null,
        checkOut: rec?.checkOut || null,
        workingHours: rec?.workingHours || 0,
        attendanceStatus: rec?.attendanceStatus || 'not_punched',
        pickupLocation: rec?.pickupLocation,
        late: rec?.late,
        notes: rec?.notes,
      };
    });

    ApiResponse.success(res, { totalEmployees, present, absent, onLeave, late, checkedOut, records: attendance, punchLog });
  } catch (error) {
    next(error);
  }
};

const getMonthlyReport = async (req, res, next) => {
  try {
    const { employee, month, year } = req.query;
    if (!employee || !month || !year) throw new ApiError('employee, month, year are required', 400);

    const start = new Date(year, month - 1, 1);
    const end = new Date(year, month, 0, 23, 59, 59);

    const records = await Attendance.find({
      employee,
      date: { $gte: start, $lte: end },
    }).sort({ date: 1 });

    const summary = {
      present: records.filter((r) => r.attendanceStatus === 'present').length,
      absent: records.filter((r) => r.attendanceStatus === 'absent').length,
      halfDay: records.filter((r) => r.attendanceStatus === 'half_day').length,
      late: records.filter((r) => r.attendanceStatus === 'late').length,
      onLeave: records.filter((r) => r.attendanceStatus === 'on_leave').length,
      totalWorkingHours: records.reduce((sum, r) => sum + (r.workingHours || 0), 0),
    };

    ApiResponse.success(res, { summary, records });
  } catch (error) {
    next(error);
  }
};

// Absent days of one employee in a calendar month (or a from/to range), with date and weekday.
// Same rules as payroll: weekly offs, holidays, approved full-day leave and days outside
// employment are skipped; a past working day marked absent or with no record counts as absent.
// Half-day attendance is listed too, counted as 0.5.
const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MAX_ABSENT_RANGE_DAYS = 366;

const getAbsentDays = async (req, res, next) => {
  try {
    const { month, year, from, to } = req.query;
    const employeeId = req.user.role === 'employee' ? req.user.employee : req.query.employee;
    if (!employeeId) throw new ApiError('Please select an employee', 400);

    let start;
    let end; // exclusive
    if (from && to) {
      start = startOfDay(from);
      const last = startOfDay(to);
      end = new Date(last.getFullYear(), last.getMonth(), last.getDate() + 1);
    } else if (month && year) {
      ({ start, end } = monthRange(Number(month), Number(year)));
    } else {
      throw new ApiError('Give month and year, or from and to dates', 400);
    }
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end <= start) throw new ApiError('Invalid date range', 400);
    if ((end - start) / 86400000 > MAX_ABSENT_RANGE_DAYS) throw new ApiError(`Choose at most ${MAX_ABSENT_RANGE_DAYS} days`, 400);

    const employee = await Employee.findById(employeeId).select('firstName lastName employeeId joiningDate exitDate').lean();
    if (!employee) throw new ApiError('Employee not found', 404);

    const [attendance, leaves, holidays] = await Promise.all([
      // UTC-midnight records sit a day early
      Attendance.find({ employee: employeeId, date: { $gte: new Date(start.getTime() - 86400000), $lt: end } }).lean(),
      Leave.find({ employee: employeeId, status: 'approved', fromDate: { $lt: end }, toDate: { $gte: start } }).select('fromDate toDate halfDay').lean(),
      Holiday.find({ holidayDate: { $gte: start, $lt: end } }).select('holidayDate').lean(),
    ]);

    const attByDay = new Map(attendance.map((a) => [dayKey(a.date), a]));
    const holidayDays = new Set(holidays.map((h) => dayKey(h.holidayDate)));
    const leaveByDay = new Map();
    leaves.forEach((l) => {
      for (let d = startOfDay(l.fromDate); d <= l.toDate; d.setDate(d.getDate() + 1)) leaveByDay.set(dayKey(d), l);
    });

    const today = startOfDay(new Date());
    const joined = employee.joiningDate ? startOfDay(employee.joiningDate) : null;
    const exited = employee.exitDate ? startOfDay(employee.exitDate) : null;

    const days = [];
    let fullDays = 0;
    let halfDays = 0;
    for (let d = new Date(start); d < end && d < today; d.setDate(d.getDate() + 1)) {
      const key = dayKey(d);
      if ((joined && d < joined) || (exited && d > exited)) continue;
      if (holidayDays.has(key) || WEEKLY_OFF.includes(d.getDay())) continue;
      const leave = leaveByDay.get(key);
      if (leave && !leave.halfDay) continue;
      const att = attByDay.get(key);
      const status = att?.attendanceStatus;
      if (['present', 'late', 'on_leave', 'holiday', 'weekend'].includes(status)) continue;

      let type;
      if (leave?.halfDay) {
        if (att?.checkIn) continue; // worked the other half
        type = 'half_day'; // half leave, other half not worked
      } else if (status === 'half_day') {
        type = 'half_day';
      } else {
        type = status === 'absent' ? 'marked_absent' : 'no_punch';
      }
      if (type === 'half_day') halfDays++; else fullDays++;
      days.push({
        _id: key,
        date: key,
        day: DAY_NAMES[d.getDay()],
        type,
        count: type === 'half_day' ? 0.5 : 1,
        checkIn: att?.checkIn,
        checkOut: att?.checkOut,
        notes: att?.notes,
        recordId: att?._id,
      });
    }

    ApiResponse.success(res, {
      employee,
      from: dayKey(start),
      to: dayKey(new Date(end.getFullYear(), end.getMonth(), end.getDate() - 1)),
      summary: { fullDays, halfDays, totalAbsent: fullDays + halfDays * 0.5 },
      days,
    });
  } catch (error) {
    next(error);
  }
};

// One employee's calendar month, day by day, for the attendance calendar view.
// Each day carries its attendance record (if any) and what the day is when there is no record:
// weekly off, holiday, approved leave, absent (past working day, no punch), upcoming or not employed.
const getCalendar = async (req, res, next) => {
  try {
    const month = Number(req.query.month);
    const year = Number(req.query.year);
    const employeeId = req.user.role === 'employee' ? req.user.employee : req.query.employee;
    if (!employeeId) throw new ApiError('Please select an employee', 400);
    if (!month || month < 1 || month > 12 || !year) throw new ApiError('Valid month and year are required', 400);

    const { start, end } = monthRange(month, year);
    const employee = await Employee.findById(employeeId)
      .select('firstName lastName employeeId photo joiningDate exitDate department designation')
      .populate('department', 'departmentName').populate('designation', 'designationName').lean();
    if (!employee) throw new ApiError('Employee not found', 404);

    const [attendance, leaves, holidays] = await Promise.all([
      // UTC-midnight records sit a day early
      Attendance.find({ employee: employeeId, date: { $gte: new Date(start.getTime() - 86400000), $lt: end } }).lean(),
      Leave.find({ employee: employeeId, status: 'approved', fromDate: { $lt: end }, toDate: { $gte: start } })
        .select('fromDate toDate halfDay halfDayType leaveType').populate('leaveType', 'leaveTypeName leaveCode').lean(),
      Holiday.find({ holidayDate: { $gte: start, $lt: end } }).select('holidayDate holidayName').lean(),
    ]);

    const attByDay = new Map(attendance.map((a) => [dayKey(a.date), a]));
    const holidayByDay = new Map(holidays.map((h) => [dayKey(h.holidayDate), h.holidayName]));
    const leaveByDay = new Map();
    leaves.forEach((l) => {
      for (let d = startOfDay(l.fromDate); d <= l.toDate; d.setDate(d.getDate() + 1)) leaveByDay.set(dayKey(d), l);
    });

    const today = startOfDay(new Date());
    const joined = employee.joiningDate ? startOfDay(employee.joiningDate) : null;
    const exited = employee.exitDate ? startOfDay(employee.exitDate) : null;
    const summary = {
      present: 0, absent: 0, halfDay: 0, late: 0, onLeave: 0, holiday: 0, weeklyOff: 0, workingHours: 0,
    };

    const days = [];
    for (let d = new Date(start); d < end; d.setDate(d.getDate() + 1)) {
      const key = dayKey(d);
      const att = attByDay.get(key);
      const leave = leaveByDay.get(key);
      const holidayName = holidayByDay.get(key);
      const weeklyOff = WEEKLY_OFF.includes(d.getDay());
      const outside = (joined && d < joined) || (exited && d > exited);

      // Status shown on the calendar: the record wins; otherwise what the day is
      let status;
      if (att) status = att.attendanceStatus;
      else if (outside) status = 'not_employed';
      else if (holidayName) status = 'holiday';
      else if (weeklyOff) status = 'weekend';
      else if (leave) status = leave.halfDay ? 'half_day' : 'on_leave';
      else if (d < today) status = 'absent';
      else status = 'upcoming';

      if (status === 'present') summary.present++;
      else if (status === 'late') summary.late++;
      else if (status === 'half_day') summary.halfDay++;
      else if (status === 'on_leave') summary.onLeave++;
      else if (status === 'absent') summary.absent++;
      else if (status === 'holiday') summary.holiday++;
      else if (status === 'weekend') summary.weeklyOff++;
      summary.workingHours += att?.workingHours || 0;

      days.push({
        date: key,
        day: DAY_NAMES[d.getDay()],
        status,
        derived: !att, // no attendance record: status comes from calendar / leave / no punch
        holidayName,
        weeklyOff,
        leave: leave ? {
          halfDay: leave.halfDay, halfDayType: leave.halfDayType,
          type: leave.leaveType?.leaveTypeName,
        } : undefined,
        record: att ? {
          _id: att._id, attendanceStatus: att.attendanceStatus, checkIn: att.checkIn, checkOut: att.checkOut,
          workingHours: att.workingHours, notes: att.notes, late: att.late, pickupLocation: att.pickupLocation,
        } : undefined,
      });
    }
    summary.workingHours = Math.round(summary.workingHours * 100) / 100;
    // Present-equivalent days: late counts as present, half day as 0.5
    summary.presentDays = summary.present + summary.late + summary.halfDay * 0.5;

    ApiResponse.success(res, { employee, month, year, summary, days });
  } catch (error) {
    next(error);
  }
};

const bulkAttendance = async (req, res, next) => {
  try {
    const { date, records } = req.body; // records: [{employee, attendanceStatus, checkIn, checkOut}]
    const ops = records.map((r) => ({
      updateOne: {
        filter: { employee: r.employee, date: new Date(date) },
        update: { ...r, date: new Date(date), markedBy: req.user._id },
        upsert: true,
      },
    }));

    await Attendance.bulkWrite(ops);
    await syncPayrollsSafe(records.map((r) => r.employee), [date]);
    ApiResponse.success(res, null, `Attendance marked for ${records.length} employees`);
  } catch (error) {
    next(error);
  }
};

// Bulk mark a date range (e.g. a whole month) for all active employees or a chosen few.
// Sundays and company holidays are skipped by default; days before joining / after exit are
// always skipped. Existing records (real punches, leave) are kept unless overwrite is set.
const BULK_STATUSES = ['present', 'absent', 'half_day', 'on_leave', 'holiday'];
const MAX_BULK_DAYS = 62;

const bulkMarkRange = async (req, res, next) => {
  try {
    const {
      from, to, employees: ids, attendanceStatus = 'present',
      skipSundays = true, skipHolidays = true, overwrite = false, notes,
    } = req.body;
    if (!from || !to) throw new ApiError('From and To dates are required', 400);
    if (!BULK_STATUSES.includes(attendanceStatus)) throw new ApiError('Invalid attendance status', 400);
    const start = startOfDay(from);
    const end = startOfDay(to);
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) throw new ApiError('Invalid date', 400);
    if (end < start) throw new ApiError('To date must be on or after From date', 400);
    const dayCount = Math.round((end - start) / 86400000) + 1;
    if (dayCount > MAX_BULK_DAYS) throw new ApiError(`Choose at most ${MAX_BULK_DAYS} days at a time`, 400);
    const endExclusive = new Date(end.getFullYear(), end.getMonth(), end.getDate() + 1);

    const empFilter = Array.isArray(ids) && ids.length ? { _id: { $in: ids } } : { status: 'active' };
    const [emps, holidays, existing] = await Promise.all([
      Employee.find(empFilter).select('joiningDate exitDate shift').populate('shift', 'startTime endTime').lean(),
      skipHolidays ? Holiday.find({ holidayDate: { $gte: start, $lt: endExclusive } }).select('holidayDate').lean() : [],
      Attendance.find({
        date: { $gte: new Date(start.getTime() - 86400000), $lt: endExclusive }, // UTC-midnight records sit a day early
        ...(Array.isArray(ids) && ids.length ? { employee: { $in: ids } } : {}),
      }).select('employee date').lean(),
    ]);
    if (!emps.length) throw new ApiError('No employees found', 404);

    const holidayDays = new Set(holidays.map((h) => dayKey(h.holidayDate)));
    const existingByKey = new Map(existing.map((a) => [`${a.employee}|${dayKey(a.date)}`, a._id]));
    const fallbackShift = await effectiveShift(null);

    const days = [];
    for (let d = new Date(start); d <= end; d.setDate(d.getDate() + 1)) {
      if (skipSundays && d.getDay() === 0) continue;
      if (holidayDays.has(dayKey(d))) continue;
      days.push(new Date(d));
    }

    const ops = [];
    let created = 0;
    let updated = 0;
    let skipped = 0;
    emps.forEach((emp) => {
      const joined = emp.joiningDate ? startOfDay(emp.joiningDate) : null;
      const exited = emp.exitDate ? startOfDay(emp.exitDate) : null;
      const shift = emp.shift || fallbackShift;
      const worked = ['present', 'half_day'].includes(attendanceStatus);
      const checkIn = worked && shift ? shift.startTime : undefined;
      const checkOut = worked && shift && attendanceStatus === 'present' ? shift.endTime : undefined;
      let workingHours = 0;
      if (checkIn && checkOut) {
        let mins = toMinutes(checkOut) - toMinutes(checkIn);
        if (mins < 0) mins += 24 * 60; // overnight shift
        workingHours = Math.round((mins / 60) * 100) / 100;
      }
      const fields = {
        attendanceStatus, checkIn, checkOut, workingHours, markedBy: req.user._id,
        ...(notes ? { notes } : {}),
      };

      days.forEach((day) => {
        if ((joined && day < joined) || (exited && day > exited)) return;
        const existingId = existingByKey.get(`${emp._id}|${dayKey(day)}`);
        if (existingId) {
          if (!overwrite) { skipped++; return; }
          const unset = {};
          if (!checkIn) unset.checkIn = '';
          if (!checkOut) unset.checkOut = '';
          const set = Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== undefined));
          ops.push({ updateOne: { filter: { _id: existingId }, update: { $set: set, ...(Object.keys(unset).length ? { $unset: unset } : {}) } } });
          updated++;
        } else {
          const doc = Object.fromEntries(Object.entries({ employee: emp._id, date: day, ...fields }).filter(([, v]) => v !== undefined));
          ops.push({ insertOne: { document: doc } });
          created++;
        }
      });
    });

    if (ops.length) {
      await Attendance.bulkWrite(ops, { ordered: false });
      await syncPayrollsSafe(emps.map((e) => e._id), days); // a range can cover more than one payroll period
    }
    ApiResponse.success(
      res,
      { employees: emps.length, days: days.length, created, updated, skipped },
      `Marked ${created + updated} day(s) for ${emps.length} employee(s)${skipped ? `, ${skipped} already marked day(s) kept` : ''}`
    );
  } catch (error) {
    next(error);
  }
};

// Edit one record (HR / Admin)
const updateAttendance = async (req, res, next) => {
  try {
    const { checkIn, checkOut, attendanceStatus, notes } = req.body;
    const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
    if (checkIn && !HHMM.test(checkIn)) throw new ApiError('Check-in time must be in HH:mm format (e.g. 09:30)', 400);
    if (checkOut && !HHMM.test(checkOut)) throw new ApiError('Check-out time must be in HH:mm format (e.g. 18:30)', 400);
    if (attendanceStatus && !Attendance.schema.path('attendanceStatus').enumValues.includes(attendanceStatus)) {
      throw new ApiError('Invalid attendance status', 400);
    }
    const att = await Attendance.findById(req.params.id);
    if (!att) throw new ApiError('Attendance record not found', 404);

    if (attendanceStatus) att.attendanceStatus = attendanceStatus;
    att.checkIn = checkIn || undefined;
    att.checkOut = checkOut || undefined;
    att.notes = notes;
    att.workingHours = checkIn && checkOut
      ? Math.round(Math.max(0, (toMinutes(checkOut) - toMinutes(checkIn)) / 60) * 100) / 100 : 0;
    att.markedBy = req.user._id;
    await att.save();
    await syncPayrollsSafe([att.employee], [att.date]);
    ApiResponse.success(res, att, 'Attendance updated');
  } catch (error) {
    next(error);
  }
};

const deleteAttendance = async (req, res, next) => {
  try {
    const att = await Attendance.findByIdAndDelete(req.params.id);
    if (!att) throw new ApiError('Attendance record not found', 404);
    await syncPayrollsSafe([att.employee], [att.date]);
    ApiResponse.success(res, null, 'Attendance record deleted');
  } catch (error) {
    next(error);
  }
};

// ---------- Employee self-service: check-in / check-out ----------

const todayRange = () => {
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  const end = new Date(start);
  end.setDate(end.getDate() + 1);
  return { start, end };
};

// Employee's own shift; if none is assigned and the company has exactly one active shift, use that
const SHIFT_FIELDS = 'shiftName startTime endTime graceTime workingHours';
const effectiveShift = async (assigned) => {
  if (assigned) return assigned;
  const active = await Shift.find({ status: 'active' }).select(SHIFT_FIELDS).limit(2).lean();
  return active.length === 1 ? active[0] : null;
};

const requireEmployee = (req) => {
  if (!req.user.employee) throw new ApiError('No employee profile is linked to this account', 400);
  return req.user.employee;
};

const getMyToday = async (req, res, next) => {
  try {
    const employee = requireEmployee(req);
    const { start, end } = todayRange();
    const [record, emp, permission] = await Promise.all([
      Attendance.findOne({ employee, date: { $gte: start, $lt: end } }).lean(),
      Employee.findById(employee).populate('shift', SHIFT_FIELDS).select('shift isDriver').lean(),
      todaysPermission(employee, start, end),
    ]);
    const shift = await effectiveShift(emp?.shift);
    ApiResponse.success(res, {
      record,
      shift,
      isDriver: !!emp?.isDriver,
      permission,
      lateMinutes: lateBy(shift, nowHHmm(), permission),
      serverTime: new Date(),
    });
  } catch (error) {
    next(error);
  }
};

// Minutes after shift start + grace (0 when on time or no shift).
// A permission (pending or approved) that covers the shift start moves the
// cut-off to the permission's end time, so the employee is not asked for a reason.
const lateBy = (shift, time, permission) => {
  if (!shift?.startTime) return 0;
  const grace = shift.graceTime || 0;
  let cutoff = toMinutes(shift.startTime) + grace;
  if (permission && toMinutes(permission.fromTime) <= cutoff) {
    cutoff = Math.max(cutoff, toMinutes(permission.toTime) + grace);
  }
  return Math.max(0, toMinutes(time) - cutoff);
};

const todaysPermission = (employee, start, end) =>
  Permission.findOne({ employee, date: { $gte: start, $lt: end }, status: { $in: ['pending', 'approved'] } })
    .select('fromTime toTime status').lean();

const checkIn = async (req, res, next) => {
  try {
    const employee = requireEmployee(req);
    const { start, end } = todayRange();
    const reason = req.body.lateReason?.trim();
    const pickupLocation = req.body.pickupLocation?.trim();

    const existing = await Attendance.findOne({ employee, date: { $gte: start, $lt: end } });
    if (existing?.checkIn) throw new ApiError(`Already checked in at ${existing.checkIn}`, 400);

    const emp = await Employee.findById(employee).populate('shift', SHIFT_FIELDS).select('shift isDriver firstName lastName').lean();
    const [shift, permission] = await Promise.all([
      effectiveShift(emp?.shift),
      todaysPermission(employee, start, end),
    ]);

    const time = nowHHmm();
    const lateMinutes = lateBy(shift, time, permission);

    // Late check-in is blocked until the employee explains the delay.
    // Drivers also say which pickup they were returning from.
    if (lateMinutes > 0 && (!reason || reason.length < 5)) {
      throw new ApiError(
        `You are ${formatMinutes(lateMinutes)} late. Please enter the reason for the delay to check in.`,
        422, 'LATE_REASON_REQUIRED'
      );
    }
    if (emp?.isDriver && lateMinutes > 0 && !pickupLocation) {
      throw new ApiError('Please enter the pickup location you are returning from', 422, 'LATE_REASON_REQUIRED');
    }

    const update = {
      employee, date: start, checkIn: time, attendanceStatus: lateMinutes > 0 ? 'late' : 'present',
      shift: shift?._id, markedBy: req.user._id,
      ...(pickupLocation && { pickupLocation }),
      ...(req.body.notes && { notes: req.body.notes }),
    };
    if (lateMinutes > 0) {
      update.late = { minutes: lateMinutes, reason, pickupLocation, status: 'pending', approvals: await initialApprovals(employee, 'late') };
    }

    const record = await Attendance.findOneAndUpdate(
      { employee, date: start }, update,
      { upsert: true, new: true, runValidators: true }
    );

    if (lateMinutes > 0) {
      notifyApprovers(update.late.approvals, {
        title: `Late check-in${emp?.isDriver ? ' (driver)' : ''}: ${emp?.firstName} ${emp?.lastName}`,
        message: `${formatMinutes(lateMinutes)} late at ${time}${pickupLocation ? ` · from ${pickupLocation}` : ''} · ${reason}`,
        type: 'attendance',
        link: '/attendance?tab=late',
      }, req.user._id);
    }

    ApiResponse.success(res, record, lateMinutes > 0
      ? `Checked in at ${time} (${formatMinutes(lateMinutes)} late) · reason sent for approval`
      : `Checked in at ${time}`);
  } catch (error) {
    next(error);
  }
};

const checkOut = async (req, res, next) => {
  try {
    const employee = requireEmployee(req);
    const { start, end } = todayRange();

    const record = await Attendance.findOne({ employee, date: { $gte: start, $lt: end } });
    if (!record?.checkIn) throw new ApiError('You have not checked in today', 400);
    if (record.checkOut) throw new ApiError(`Already checked out at ${record.checkOut}`, 400);

    const time = nowHHmm();
    const workingHours = Math.max(0, (toMinutes(time) - toMinutes(record.checkIn)) / 60);

    const shift = record.shift ? await Shift.findById(record.shift).lean() : null;
    const expectedHours = shift?.workingHours || 8;

    record.checkOut = time;
    record.workingHours = Math.round(workingHours * 100) / 100;
    record.overtimeHours = Math.max(0, Math.round((workingHours - expectedHours) * 100) / 100);
    if (workingHours < expectedHours / 2) record.attendanceStatus = 'half_day';
    if (req.body.notes) record.notes = req.body.notes;
    await record.save();

    ApiResponse.success(res, record, `Checked out at ${time} · ${record.workingHours.toFixed(1)} hrs`);
  } catch (error) {
    next(error);
  }
};

// ---------- Late arrival review (late approvers / reporting managers) ----------

const getLateArrivals = async (req, res, next) => {
  try {
    const { page = 1, limit = 20, month, year, status, employee, awaiting } = req.query;
    let filter = { late: { $exists: true } };
    if (status) filter['late.status'] = status;
    if (employee) filter.employee = employee;
    if (month && year) {
      const { start, end } = monthRange(Number(month), Number(year));
      filter.date = { $gte: start, $lt: end };
    }
    if (awaiting === 'me') filter = { ...filter, ...awaitingFilter(req.user, 'late.') };
    else if (req.user.role === 'employee') filter = { ...filter, ...visibleToEmployee(req.user, 'late.') };

    const { docs, pagination } = await paginate(Attendance, filter, {
      page, limit, sort: { date: -1, checkIn: -1 },
      populate: [
        { path: 'employee', select: 'firstName lastName employeeId photo isDriver' },
        { path: 'shift', select: 'shiftName startTime graceTime' },
        { path: 'late.approvals.hr.by', select: 'name' },
        { path: 'late.approvals.admin.by', select: 'name' },
      ],
    });
    ApiResponse.paginated(res, docs, pagination);
  } catch (error) {
    next(error);
  }
};

const decideLate = (decision) => async (req, res, next) => {
  try {
    const record = await Attendance.findById(req.params.id);
    if (!record?.late) throw new ApiError('Late record not found', 404);

    const remarks = req.body?.remarks;
    const result = recordDecision(record.late, { user: req.user, employeeId: record.employee, decision, remarks });
    record.markModified('late');
    await record.save();

    notifyDecision(record.late, result, {
      employeeId: record.employee,
      label: `Late reason (${new Date(record.date).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' })})`,
      link: '/attendance?tab=late',
      type: 'attendance',
    }, req.user);

    const msg = result.final ? `Late reason ${record.late.status}` : `Your review is recorded. Waiting for ${result.waiting} more approver(s).`;
    ApiResponse.success(res, record, msg);
  } catch (error) {
    next(error);
  }
};

module.exports = {
  markAttendance, getAttendance, getTodayAttendance, getMonthlyReport, getAbsentDays, getCalendar, bulkAttendance,
  bulkMarkRange, updateAttendance, deleteAttendance,
  getMyToday, checkIn, checkOut,
  getLateArrivals, approveLate: decideLate('approved'), rejectLate: decideLate('rejected'),
};
