const mongoose = require('mongoose');

const amountRowSchema = new mongoose.Schema({
  name: { type: String, trim: true },
  amount: { type: Number, default: 0, min: 0 },
}, { _id: false });

// One asset the employee held when the exit was opened (or was given during the notice period)
const exitAssetSchema = new mongoose.Schema({
  asset: { type: mongoose.Schema.Types.ObjectId, ref: 'Asset' },
  assetCode: String,
  assetName: String,
  assetType: String,
  serialNumber: String,
  assignedDate: Date,
  purchasePrice: Number,
  // pending → returned (handed back) or recovered (not returned; its cost is deducted in the settlement)
  clearance: { type: String, enum: ['pending', 'returned', 'recovered'], default: 'pending' },
  condition: { type: String, enum: ['new', 'good', 'fair', 'poor'] },
  recoveryAmount: { type: Number, default: 0, min: 0 },
  remarks: String,
  clearedAt: Date,
}, { _id: false });

const exitSchema = new mongoose.Schema(
  {
    employee: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee', required: true },
    exitType: {
      type: String,
      enum: ['resignation', 'termination', 'retirement', 'contract_end', 'absconding', 'other'],
      default: 'resignation',
    },
    resignationDate: { type: Date, default: Date.now }, // date notice was given / exit decided
    lastWorkingDate: { type: Date, required: true },
    reason: { type: String, trim: true },
    remarks: { type: String, trim: true },
    // notice_period: still working until the last working day
    // exited: last working day passed; employee is cut from the active list, login disabled
    // settled: full & final settlement paid; cancelled: exit withdrawn
    status: { type: String, enum: ['notice_period', 'exited', 'settled', 'cancelled'], default: 'notice_period' },
    assets: [exitAssetSchema],
    // Settlement inputs HR can change; everything else is worked out from payroll, leave and expenses
    leaveEncashmentDays: { type: Number, min: 0 }, // empty = remaining carry-forward paid leave
    perDayRate: { type: Number, min: 0 }, // empty = monthly Gross / 30
    otherEarnings: [amountRowSchema],
    otherDeductions: [amountRowSchema],
    // Frozen copy of the settlement at the time it was paid
    settlement: { type: mongoose.Schema.Types.Mixed },
    exitedAt: Date,
    settledAt: Date,
    settledBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    paymentMode: { type: String, enum: ['bank_transfer', 'cash', 'cheque'] },
    paymentReference: String,
    cancelledAt: Date,
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true }
);

exitSchema.index({ employee: 1, status: 1 });
exitSchema.index({ status: 1, lastWorkingDate: 1 });

module.exports = mongoose.model('Exit', exitSchema);
