const mongoose = require('mongoose');

// One entry per progress/result update or review decision: the task's audit trail
const updateSchema = new mongoose.Schema({
  by: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  kind: { type: String, enum: ['progress', 'submitted', 'approved', 'changes_requested', 'edited', 'comment'], default: 'progress' },
  note: { type: String, trim: true, maxlength: 3000 },
  status: { type: String },
  progress: { type: Number, min: 0, max: 100 },
  hoursSpent: { type: Number, min: 0, max: 24 },
  resultLink: { type: String, trim: true, maxlength: 500 },
  at: { type: Date, default: Date.now },
});

const taskSchema = new mongoose.Schema(
  {
    project: { type: mongoose.Schema.Types.ObjectId, ref: 'Project', required: true },
    title: { type: String, required: true, trim: true, maxlength: 200 },
    description: { type: String, trim: true, maxlength: 5000 },
    assignedTo: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee' },
    priority: { type: String, enum: ['low', 'medium', 'high', 'critical'], default: 'medium' },
    // todo → in_progress → review (result submitted) → done; manager can send review back to in_progress
    status: { type: String, enum: ['todo', 'in_progress', 'blocked', 'review', 'done'], default: 'todo' },
    progress: { type: Number, min: 0, max: 100, default: 0 },
    startDate: { type: Date },
    dueDate: { type: Date },
    estimatedHours: { type: Number, min: 0 },
    loggedHours: { type: Number, min: 0, default: 0 },
    result: { type: String, trim: true, maxlength: 5000 }, // latest submitted outcome
    resultLink: { type: String, trim: true, maxlength: 500 },
    submittedAt: { type: Date },
    completedAt: { type: Date },
    reviewedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    updates: [updateSchema],
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true }
);

taskSchema.index({ project: 1, status: 1 });
taskSchema.index({ assignedTo: 1, status: 1, dueDate: 1 });

module.exports = mongoose.model('Task', taskSchema);
