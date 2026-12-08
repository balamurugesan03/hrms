const Payroll = require('../models/Payroll');
const Employee = require('../models/Employee');
const ApiResponse = require('../utils/ApiResponse');
const ApiError = require('../utils/ApiError');
const { paginate } = require('../utils/pagination');
const { notifyEmployee } = require('../utils/notify');
const { generatePayslip } = require('../utils/payslipPdf');
const {
  computeAttendanceSummary, computeSalary, balanceStructure, payrollFields, recalcPayroll, refreshIfStale, esiRuleFor, ESI_NEW_RULE_FROM,
  DEFAULT_PF_RATE, DEFAULT_ESI_RATE, ESI_EMPLOYER_RATE,
} = require('../services/payrollCalculator');
const { dayKey } = require('../utils/time');
const { getCompanyDetails } = require('./companyController');

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const assertOwnPayroll = (req, payroll) => {
  const empId = payroll.employee?._id || payroll.employee;
  if (req.user.role === 'employee' && String(empId) !== String(req.user.employee)) {
    throw new ApiError('You can only view your own payslips', 403);
  }
};

// Attendance / leave / permission breakdown + suggested salary structure, before processing
const previewPayroll = async (req, res, next) => {
  try {
    const { employee, month, year } = req.query;
    if (!employee || !month || !year) throw new ApiError('employee, month and year are required', 400);
    const { employee: emp, summary, days } = await computeAttendanceSummary(employee, Number(month), Number(year));
    // The saved structure lets the form reopen a processed payroll with the same figures
    const existing = await Payroll.findOne({ employee, month, year })
      .select('status monthlyGross basicSalary da allowances deductions overtimePay bonus pfSalary esiSalary pfRate esiRate remarks').lean();
    ApiResponse.success(res, {
      employee: emp, summary, days, existingStatus: existing?.status || null, existing,
      esiRule: esiRuleFor(emp.joiningDate), esiNewRuleFrom: dayKey(ESI_NEW_RULE_FROM),
      rates: { pf: DEFAULT_PF_RATE, esi: DEFAULT_ESI_RATE, esiEmployer: ESI_EMPLOYER_RATE },
    });
  } catch (error) {
    next(error);
  }
};

const processPayroll = async (req, res, next) => {
  try {
    const {
      employee, basicSalary, monthlyGross, da = 0, allowances = [], deductions = [], overtimePay = 0, bonus = 0, remarks,
    } = req.body;
    const month = Number(req.body.month);
    const year = Number(req.body.year);
    if (!employee || !month || !year || basicSalary == null || basicSalary === '') {
      throw new ApiError('Employee, month, year and basic salary are required', 400);
    }
    if (!(Number(monthlyGross) > 0)) throw new ApiError('Gross Salary is required', 400);
    const optional = (v) => (v === '' || v == null ? undefined : Number(v));
    const rates = { pfRate: optional(req.body.pfRate), esiRate: optional(req.body.esiRate) };
    if ([rates.pfRate, rates.esiRate].some((r) => r != null && (Number.isNaN(r) || r < 0 || r > 100))) {
      throw new ApiError('PF % and ESI % must be between 0 and 100', 400);
    }

    // Draft / processed payroll can be re-processed (e.g. after attendance corrections); paid payroll is final
    const existing = await Payroll.findOne({ employee, month, year });
    if (existing?.status === 'paid') throw new ApiError('Payroll for this month is already paid and cannot be changed', 400);

    const { employee: emp, summary } = await computeAttendanceSummary(employee, month, year);
    // Gross is fixed: DA + named allowances + an automatic balance row make the earnings equal the Gross
    const cleanAllowances = balanceStructure({ monthlyGross: Number(monthlyGross), basicSalary: Number(basicSalary), da: Number(da) || 0, allowances });
    const cleanDeductions = deductions.filter((x) => x?.name && Number(x.amount) > 0).map((x) => ({ name: x.name, amount: Number(x.amount) }));
    const structure = {
      pfSalary: optional(req.body.pfSalary), esiSalary: optional(req.body.esiSalary), ...rates,
    };
    const pay = computeSalary({
      basicSalary: Number(basicSalary), allowances: cleanAllowances, deductions: cleanDeductions,
      overtimePay: Number(overtimePay) || 0, bonus: Number(bonus) || 0, ...structure,
    }, summary, emp);

    const data = {
      employee, month, year,
      basicSalary: Number(basicSalary),
      allowances: cleanAllowances,
      overtimePay: Number(overtimePay) || 0,
      ...structure,
      ...payrollFields(summary, pay),
      attendanceSyncedAt: new Date(),
      status: 'processed',
      processedBy: req.user._id,
      processedAt: new Date(),
      remarks,
    };
    const payroll = existing
      ? await Object.assign(existing, data).save()
      : await Payroll.create(data);

    notifyEmployee(employee, {
      title: `Payslip ready for ${MONTHS[month - 1]} ${year}`,
      message: `Net pay: Rs. ${pay.netSalary.toLocaleString('en-IN')}${summary.lopDays ? ` (LOP ${summary.lopDays} day(s))` : ''}`,
      type: 'payroll',
      link: '/payroll',
    });

    ApiResponse.created(res, payroll, 'Payroll processed successfully');
  } catch (error) {
    next(error);
  }
};

const getPayrolls = async (req, res, next) => {
  try {
    const { page = 1, limit = 10, month, year, status, employee } = req.query;
    const filter = {};
    if (month) filter.month = parseInt(month);
    if (year) filter.year = parseInt(year);
    if (status) filter.status = status;
    if (employee) filter.employee = employee;

    if (req.user.role === 'employee' && req.user.employee) {
      filter.employee = req.user.employee;
    }

    // Bring unpaid payrolls up to date with any attendance / leave changes before listing
    const toCheck = await Payroll.find(filter).sort({ year: -1, month: -1 }).skip((page - 1) * limit).limit(Number(limit));
    for (const p of toCheck) await refreshIfStale(p); // eslint-disable-line no-await-in-loop

    const { docs, pagination } = await paginate(Payroll, filter, {
      page,
      limit,
      sort: { year: -1, month: -1 },
      populate: { path: 'employee', select: 'firstName lastName employeeId department designation' },
    });

    ApiResponse.paginated(res, docs, pagination);
  } catch (error) {
    next(error);
  }
};

const getPayrollById = async (req, res, next) => {
  try {
    const current = await Payroll.findById(req.params.id);
    if (current) await refreshIfStale(current);
    const payroll = await Payroll.findById(req.params.id)
      .populate('employee', 'firstName lastName employeeId email mobile department designation bankName accountNumber ifscCode')
      .populate('processedBy', 'name');
    if (!payroll) throw new ApiError('Payroll not found', 404);
    assertOwnPayroll(req, payroll);
    ApiResponse.success(res, payroll);
  } catch (error) {
    next(error);
  }
};

const markPaid = async (req, res, next) => {
  try {
    const current = await Payroll.findById(req.params.id);
    if (!current) throw new ApiError('Payroll not found', 404);
    if (current.status === 'paid') throw new ApiError('Payroll is already paid', 400);
    // Pay the latest figures: recalculate from attendance before locking
    await recalcPayroll(current);
    const payroll = await Payroll.findByIdAndUpdate(
      req.params.id,
      { status: 'paid', paidAt: new Date(), paymentMode: req.body.paymentMode || 'bank_transfer' },
      { new: true }
    );
    notifyEmployee(payroll.employee, {
      title: `Salary credited for ${MONTHS[payroll.month - 1]} ${payroll.year}`,
      message: `Rs. ${payroll.netSalary.toLocaleString('en-IN')} has been paid`,
      type: 'payroll',
      link: '/payroll',
    });
    ApiResponse.success(res, payroll, 'Payroll marked as paid');
  } catch (error) {
    next(error);
  }
};

const getPayrollSummary = async (req, res, next) => {
  try {
    const { month = new Date().getMonth() + 1, year = new Date().getFullYear() } = req.query;
    const summary = await Payroll.aggregate([
      { $match: { month: parseInt(month), year: parseInt(year) } },
      {
        $group: {
          _id: '$status',
          count: { $sum: 1 },
          totalGross: { $sum: '$grossSalary' },
          totalNet: { $sum: '$netSalary' },
        },
      },
    ]);
    ApiResponse.success(res, summary);
  } catch (error) {
    next(error);
  }
};

const downloadPayslip = async (req, res, next) => {
  try {
    const payroll = await Payroll.findById(req.params.id)
      .populate({
        path: 'employee',
        select: 'firstName lastName employeeId department designation bankName accountNumber panNumber',
        populate: [
          { path: 'department', select: 'departmentName' },
          { path: 'designation', select: 'designationName' },
        ],
      })
      .lean();
    if (!payroll) throw new ApiError('Payroll not found', 404);
    assertOwnPayroll(req, payroll);

    const filename = `Payslip_${payroll.employee?.employeeId || 'EMP'}_${MONTHS[payroll.month - 1]}_${payroll.year}.pdf`;
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    generatePayslip(payroll, res, await getCompanyDetails());
  } catch (error) {
    next(error);
  }
};

module.exports = { previewPayroll, processPayroll, getPayrolls, getPayrollById, markPaid, getPayrollSummary, downloadPayslip };
