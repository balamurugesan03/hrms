const mongoose = require('mongoose');

const addressSchema = new mongoose.Schema({
  street: String,
  city: String,
  state: String,
  country: { type: String, default: 'India' },
  pincode: String,
}, { _id: false });

const documentSchema = new mongoose.Schema({
  documentType: { type: String, enum: ['aadhaar', 'pan', 'passport', 'certificate', 'offer_letter', 'other'] },
  documentName: String,
  filePath: String,
  uploadedAt: { type: Date, default: Date.now },
}, { _id: true });

const employeeSchema = new mongoose.Schema(
  {
    employeeId: { type: String, unique: true, trim: true },
    firstName: { type: String, required: true, trim: true, maxlength: 50 },
    lastName: { type: String, required: true, trim: true, maxlength: 50 },
    fullName: { type: String },
    gender: { type: String, enum: ['male', 'female', 'other'], required: true },
    dob: { type: Date },
    mobile: { type: String, trim: true },
    alternativeMobile: { type: String, trim: true },
    // Optional: an employee without an email gets no login account
    email: { type: String, lowercase: true, trim: true },
    address: addressSchema,
    bloodGroup: { type: String, enum: ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'] },
    maritalStatus: { type: String, enum: ['single', 'married', 'divorced', 'widowed'] },
    joiningDate: { type: Date, required: true },
    confirmationDate: { type: Date },
    department: { type: mongoose.Schema.Types.ObjectId, ref: 'Department', required: true },
    designation: { type: mongoose.Schema.Types.ObjectId, ref: 'Designation', required: true },
    reportingManager: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee' }, // legacy single manager
    // Login users (any role) who must ALL approve this employee's leave and permission requests
    reportingManagers: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
    // Who reviews late check-in reasons; falls back to reportingManagers when empty
    lateApprovers: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
    shift: { type: mongoose.Schema.Types.ObjectId, ref: 'Shift' },
    // Drivers must give a pickup location (and a reason when late) at check-in
    isDriver: { type: Boolean, default: false },
    employmentType: {
      type: String,
      enum: ['full_time', 'part_time', 'contract', 'intern'],
      default: 'full_time',
    },
    salary: { type: Number, min: 0 }, // monthly Gross Salary (fixed)
    // Salary structure. Empty = payroll defaults (PF / ESI salary from Basic + DA, 12% / 0.75%)
    basicSalary: { type: Number, min: 0 },
    da: { type: Number, min: 0 },
    pfSalary: { type: Number, min: 0 }, // PF = PF Salary × PF %
    esiSalary: { type: Number, min: 0 }, // ESI = ESI Salary × ESI %
    pfRate: { type: Number, min: 0, max: 100 },
    esiRate: { type: Number, min: 0, max: 100 },
    bankName: { type: String },
    accountNumber: { type: String },
    ifscCode: { type: String },
    panNumber: { type: String },
    aadhaarNumber: { type: String },
    photo: { type: String },
    documents: [documentSchema],
    status: { type: String, enum: ['active', 'inactive', 'terminated', 'on_leave', 'exited'], default: 'active' },
    exitDate: { type: Date },
    exitReason: { type: String },
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true }
);

employeeSchema.pre('save', function (next) {
  this.fullName = `${this.firstName} ${this.lastName}`;
  next();
});

employeeSchema.index({ employeeId: 1 });
// Unique only among employees that have an email (many may have none)
employeeSchema.index({ email: 1 }, { name: 'email_unique_if_set', unique: true, partialFilterExpression: { email: { $type: 'string' } } });
employeeSchema.index({ department: 1 });
employeeSchema.index({ designation: 1 });
employeeSchema.index({ status: 1 });
employeeSchema.index({ firstName: 'text', lastName: 'text', email: 'text', employeeId: 'text' });

module.exports = mongoose.model('Employee', employeeSchema);
