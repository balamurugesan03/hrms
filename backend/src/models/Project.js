const mongoose = require('mongoose');

const memberSchema = new mongoose.Schema({
  employee: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee', required: true },
  role: { type: String, trim: true, maxlength: 60, default: 'Member' }, // e.g. Developer, Designer, QA
  addedAt: { type: Date, default: Date.now },
}, { _id: false });

const projectSchema = new mongoose.Schema(
  {
    code: { type: String, unique: true, trim: true }, // PRJ-0001
    name: { type: String, required: true, trim: true, maxlength: 150 },
    description: { type: String, trim: true, maxlength: 5000 },
    client: { type: String, trim: true, maxlength: 150 },
    priority: { type: String, enum: ['low', 'medium', 'high', 'critical'], default: 'medium' },
    status: {
      type: String,
      enum: ['planning', 'in_progress', 'on_hold', 'completed', 'cancelled'],
      default: 'planning',
    },
    startDate: { type: Date },
    dueDate: { type: Date },
    completedAt: { type: Date },
    // Login user (any role) who runs the project; can manage its tasks and review results
    manager: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    members: [memberSchema],
    tags: [{ type: String, trim: true, maxlength: 30 }],
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true }
);

projectSchema.index({ 'members.employee': 1 });
projectSchema.index({ manager: 1 });
projectSchema.index({ status: 1, dueDate: 1 });

module.exports = mongoose.model('Project', projectSchema);
