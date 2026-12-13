const Exit = require('../models/Exit');
const Employee = require('../models/Employee');
const Asset = require('../models/Asset');
const Payroll = require('../models/Payroll');
const Expense = require('../models/Expense');
const ApiResponse = require('../utils/ApiResponse');
const ApiError = require('../utils/ApiError');
const { notifyEmployee, notifyHR } = require('../utils/notify');
const { startOfDay, dayKey } = require('../utils/time');
const {
  OPEN, refreshPayrolls, syncAssets, computeSettlement, markExited, reinstate, applyDueExits, getOpenExit, assetSnapshot,
} = require('../services/exitService');

const EMPLOYEE_FIELDS = 'firstName lastName fullName employeeId photo email mobile joiningDate department designation status salary basicSalary da pfSalary esiSalary pfRate esiRate gender user';
const POPULATE = {
  path: 'employee',
  select: EMPLOYEE_FIELDS,
  populate: [{ path: 'department', select: 'departmentName' }, { path: 'designation', select: 'designationName' }],
};
const EXIT_TYPES = ['resignation', 'termination', 'retirement', 'contract_end', 'absconding', 'other'];
const PAYMENT_MODES = ['bank_transfer', 'cash', 'cheque'];
const today = () => startOfDay(new Date());

const parseDate = (value, label) => {
  if (!value) return undefined;
  const d = startOfDay(value);
  if (Number.isNaN(d.getTime())) throw new ApiError(`${label} is not a valid date`, 400);
  return d;
};

const cleanRows = (rows) => (Array.isArray(rows) ? rows : [])
  .filter((r) => r?.name && Number(r.amount) > 0)
  .map((r) => ({ name: String(r.name).trim(), amount: Number(r.amount) }));

const optionalNumber = (v, label) => {
  if (v === '' || v == null) return undefined;
  const n = Number(v);
  if (Number.isNaN(n) || n < 0) throw new ApiError(`${label} must be zero or more`, 400);
  return n;
};

const detail = async (id) => {
  const exit = await Exit.findById(id).populate(POPULATE);
  if (!exit) throw new ApiError('Exit record not found', 404);
  if (!exit.employee) throw new ApiError('The employee of this exit no longer exists', 404);
  await syncAssets(exit);
  const settlement = await computeSettlement(exit, exit.employee);
  return { ...exit.toObject(), settlement };
};

// List: everyone leaving or gone, with what is still pending for each
const getAll = async (req, res, next) => {
  try {
    await applyDueExits();
    const { page = 1, limit = 10, status, search } = req.query;
    const filter = {};
    if (status) filter.status = status;
    if (search) {
      const regex = new RegExp(String(search).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
      const ids = await Employee.find({ $or: [{ firstName: regex }, { lastName: regex }, { employeeId: regex }] }).distinct('_id');
      filter.employee = { $in: ids };
    }

    const skip = (Number(page) - 1) * Number(limit);
    const [total, exits, counts] = await Promise.all([
      Exit.countDocuments(filter),
      Exit.find(filter).sort({ lastWorkingDate: -1 }).skip(skip).limit(Number(limit)).populate(POPULATE),
      Exit.aggregate([{ $group: { _id: '$status', count: { $sum: 1 } } }]),
    ]);

    const rows = [];
    for (const exit of exits) { // eslint-disable-line no-restricted-syntax
      if (!exit.employee) continue; // eslint-disable-line no-continue
      await syncAssets(exit); // eslint-disable-line no-await-in-loop
      const empId = exit.employee._id;
      const open = OPEN.includes(exit.status);
      const [unpaidPayrolls, pendingExpenses] = open // eslint-disable-line no-await-in-loop
        ? await Promise.all([
          Payroll.countDocuments({ employee: empId, status: { $ne: 'paid' } }),
          Expense.countDocuments({ employee: empId, status: 'pending' }),
        ])
        : [0, 0];
      rows.push({
        ...exit.toObject(),
        pending: {
          assets: exit.assets.filter((a) => a.clearance === 'pending').length,
          totalAssets: exit.assets.length,
          unpaidPayrolls,
          pendingExpenses,
        },
        daysLeft: exit.status === 'notice_period'
          ? Math.round((startOfDay(exit.lastWorkingDate) - today()) / 86400000)
          : null,
        netPayable: exit.settlement?.netPayable ?? null,
      });
    }

    res.json({
      success: true,
      message: 'Success',
      data: rows,
      summary: Object.fromEntries(counts.map((c) => [c._id, c.count])),
      pagination: {
        total, page: Number(page), limit: Number(limit), totalPages: Math.ceil(total / Number(limit)),
      },
    });
  } catch (error) {
    next(error);
  }
};

const getById = async (req, res, next) => {
  try {
    ApiResponse.success(res, await detail(req.params.id));
  } catch (error) {
    next(error);
  }
};

// Start an exit: the checklist of assets and dues is built automatically
const create = async (req, res, next) => {
  try {
    const { employee: employeeId, exitType = 'resignation', reason, remarks } = req.body;
    if (!employeeId) throw new ApiError('Select an employee', 400);
    if (!EXIT_TYPES.includes(exitType)) throw new ApiError('Invalid exit type', 400);
    const lastWorkingDate = parseDate(req.body.lastWorkingDate, 'Last working date');
    if (!lastWorkingDate) throw new ApiError('Last working date is required', 400);
    const resignationDate = parseDate(req.body.resignationDate, 'Resignation date') || today();
    if (lastWorkingDate < resignationDate) throw new ApiError('Last working date cannot be before the resignation date', 400);

    const employee = await Employee.findById(employeeId);
    if (!employee) throw new ApiError('Employee not found', 404);
    if (employee.status === 'exited') throw new ApiError('This employee has already exited', 400);
    if (employee.joiningDate && lastWorkingDate < startOfDay(employee.joiningDate)) {
      throw new ApiError('Last working date cannot be before the joining date', 400);
    }
    const existing = await Exit.findOne({ employee: employeeId, status: { $ne: 'cancelled' } });
    if (existing) throw new ApiError('An exit has already been started for this employee', 400);

    const held = await Asset.find({ assignedEmployee: employeeId, status: 'assigned' }).lean();
    const exit = await Exit.create({
      employee: employeeId, exitType, resignationDate, lastWorkingDate, reason, remarks,
      assets: held.map(assetSnapshot),
      createdBy: req.user._id,
    });

    employee.exitDate = lastWorkingDate;
    employee.exitReason = reason;
    await employee.save();
    await refreshPayrolls(employee._id);

    // Last working day already over: exit straight away
    if (lastWorkingDate < today()) await markExited(exit, req.user._id);
    else {
      notifyEmployee(employee._id, {
        title: 'Exit process started',
        message: `Your last working day is ${dayKey(lastWorkingDate)}. Please return company assets before then.`,
        type: 'exit',
      });
      notifyHR({
        title: `Exit started: ${employee.fullName}`,
        message: `Last working day ${dayKey(lastWorkingDate)}. ${held.length} asset(s) to collect.`,
        type: 'exit',
        link: `/exits/${exit._id}`,
      }, req.user._id);
    }

    ApiResponse.created(res, await detail(exit._id), 'Exit started');
  } catch (error) {
    next(error);
  }
};

// Edit exit details and the settlement inputs (encashment days, per-day rate, other earnings / deductions)
const update = async (req, res, next) => {
  try {
    const exit = await getOpenExit(req.params.id);
    const body = req.body;

    if (body.exitType !== undefined) {
      if (!EXIT_TYPES.includes(body.exitType)) throw new ApiError('Invalid exit type', 400);
      exit.exitType = body.exitType;
    }
    if (body.reason !== undefined) exit.reason = body.reason;
    if (body.remarks !== undefined) exit.remarks = body.remarks;
    if (body.resignationDate) exit.resignationDate = parseDate(body.resignationDate, 'Resignation date');
    if ('leaveEncashmentDays' in body) exit.leaveEncashmentDays = optionalNumber(body.leaveEncashmentDays, 'Leave encashment days');
    if ('perDayRate' in body) exit.perDayRate = optionalNumber(body.perDayRate, 'Per-day rate');
    if (body.otherEarnings !== undefined) exit.otherEarnings = cleanRows(body.otherEarnings);
    if (body.otherDeductions !== undefined) exit.otherDeductions = cleanRows(body.otherDeductions);

    let dateChanged = false;
    if (body.lastWorkingDate) {
      const lwd = parseDate(body.lastWorkingDate, 'Last working date');
      dateChanged = dayKey(lwd) !== dayKey(exit.lastWorkingDate);
      exit.lastWorkingDate = lwd;
    }
    if (exit.lastWorkingDate < startOfDay(exit.resignationDate)) {
      throw new ApiError('Last working date cannot be before the resignation date', 400);
    }
    await exit.save();

    if (dateChanged) {
      await Employee.findByIdAndUpdate(exit.employee, { exitDate: exit.lastWorkingDate });
      // Moved back into the future: the employee is working again until then
      if (exit.status === 'exited' && exit.lastWorkingDate >= today()) {
        exit.status = 'notice_period';
        exit.exitedAt = undefined;
        await exit.save();
        await reinstate(exit.employee, { clearExit: false });
      }
      await refreshPayrolls(exit.employee);
      await applyDueExits();
    }
    if (body.reason !== undefined) await Employee.findByIdAndUpdate(exit.employee, { exitReason: exit.reason });

    ApiResponse.success(res, await detail(exit._id), 'Exit updated');
  } catch (error) {
    next(error);
  }
};

// Relieve today (termination, absconding, or notice waived)
const exitNow = async (req, res, next) => {
  try {
    const exit = await getOpenExit(req.params.id);
    if (exit.status === 'exited') throw new ApiError('Employee has already exited', 400);
    if (exit.lastWorkingDate > today()) {
      exit.lastWorkingDate = today();
      await Employee.findByIdAndUpdate(exit.employee, { exitDate: exit.lastWorkingDate });
      await refreshPayrolls(exit.employee);
    }
    await markExited(exit, req.user._id);
    ApiResponse.success(res, await detail(exit._id), 'Employee marked as exited');
  } catch (error) {
    next(error);
  }
};

// Clear one asset: returned to the company, or not returned and its cost recovered in the settlement
const clearAsset = async (req, res, next) => {
  try {
    const exit = await getOpenExit(req.params.id);
    await syncAssets(exit);
    const item = exit.assets.find((a) => String(a.asset) === req.params.assetId);
    if (!item) throw new ApiError('This asset is not on the exit checklist', 404);
    const { action, condition, remarks } = req.body;

    if (action === 'return') {
      item.clearance = 'returned';
      if (condition) item.condition = condition;
      await Asset.findOneAndUpdate(
        { _id: item.asset, assignedEmployee: exit.employee },
        { assignedEmployee: null, returnDate: new Date(), status: 'available', ...(condition && { condition }) },
        { runValidators: true }
      );
    } else if (action === 'recover') {
      const amount = optionalNumber(req.body.recoveryAmount, 'Recovery amount');
      item.clearance = 'recovered';
      item.recoveryAmount = amount ?? item.purchasePrice ?? 0;
      // Not coming back: take it out of circulation
      await Asset.findOneAndUpdate(
        { _id: item.asset, assignedEmployee: exit.employee },
        { assignedEmployee: null, returnDate: new Date(), status: 'retired', description: `Not returned on exit; cost recovered (Rs. ${item.recoveryAmount})` }
      );
    } else if (action === 'undo') {
      throw new ApiError('A cleared asset cannot be reopened here; assign it again from the Asset page', 400);
    } else {
      throw new ApiError('action must be return or recover', 400);
    }
    item.remarks = remarks || item.remarks;
    item.clearedAt = new Date();
    await exit.save();
    ApiResponse.success(res, await detail(exit._id), action === 'return' ? 'Asset returned' : 'Asset cost added to recovery');
  } catch (error) {
    next(error);
  }
};

// Pay the full & final settlement: unpaid payrolls are marked paid and the figures are frozen
const settle = async (req, res, next) => {
  try {
    const exit = await getOpenExit(req.params.id);
    await syncAssets(exit);
    const employee = await Employee.findById(exit.employee);
    if (!employee) throw new ApiError('Employee not found', 404);
    const paymentMode = req.body.paymentMode || 'bank_transfer';
    if (!PAYMENT_MODES.includes(paymentMode)) throw new ApiError('Invalid payment mode', 400);

    const settlement = await computeSettlement(exit, employee);
    if (settlement.blockers.length) throw new ApiError(`Cannot settle yet: ${settlement.blockers.join('; ')}`, 400);

    const payrollIds = settlement.salary.filter((s) => s.payroll).map((s) => s.payroll);
    if (payrollIds.length) {
      await Payroll.updateMany(
        { _id: { $in: payrollIds }, status: 'processed' },
        { status: 'paid', paidAt: new Date(), paymentMode, remarks: 'Paid in full & final settlement' }
      );
    }

    const { blockers, frozen, ...figures } = settlement;
    exit.settlement = { ...figures, computedAt: new Date() };
    exit.status = 'settled';
    exit.settledAt = new Date();
    exit.settledBy = req.user._id;
    exit.paymentMode = paymentMode;
    exit.paymentReference = req.body.paymentReference;
    await exit.save();

    notifyEmployee(employee._id, {
      title: 'Full & final settlement completed',
      message: `Net amount: Rs. ${figures.netPayable.toLocaleString('en-IN')}`,
      type: 'exit',
    });
    ApiResponse.success(res, await detail(exit._id), 'Full & final settlement completed');
  } catch (error) {
    next(error);
  }
};

// Withdraw the exit: the employee is active again
const cancel = async (req, res, next) => {
  try {
    const exit = await getOpenExit(req.params.id);
    exit.status = 'cancelled';
    exit.cancelledAt = new Date();
    if (req.body?.remarks) exit.remarks = req.body.remarks;
    await exit.save();
    await reinstate(exit.employee, { clearExit: true });
    await refreshPayrolls(exit.employee);
    ApiResponse.success(res, exit, 'Exit cancelled; employee is active again');
  } catch (error) {
    next(error);
  }
};

module.exports = {
  getAll, getById, create, update, exitNow, clearAsset, settle, cancel,
};
