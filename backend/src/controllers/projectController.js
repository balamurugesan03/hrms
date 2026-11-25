const mongoose = require('mongoose');
const Project = require('../models/Project');
const Task = require('../models/Task');
const Employee = require('../models/Employee');
const User = require('../models/User');
const ApiResponse = require('../utils/ApiResponse');
const ApiError = require('../utils/ApiError');
const { notifyUsers, notifyEmployee } = require('../utils/notify');

const HR_ROLES = ['super_admin', 'hr_manager'];
const PROJECT_FIELDS = ['name', 'description', 'client', 'priority', 'status', 'startDate', 'dueDate', 'manager', 'tags'];
const TASK_FIELDS = ['title', 'description', 'assignedTo', 'priority', 'status', 'progress', 'startDate', 'dueDate', 'estimatedHours'];
const EMP_SELECT = 'firstName lastName employeeId photo email';
const OPEN_TASK = { $in: ['todo', 'in_progress', 'blocked', 'review'] };

// ---------- access helpers ----------
const isHR = (user) => HR_ROLES.includes(user.role);
const sameId = (a, b) => a && b && String(a._id || a) === String(b._id || b);
const canManage = (project, user) => isHR(user) || sameId(project.manager, user._id);
const isMember = (project, user) => !!user.employee && project.members.some((m) => sameId(m.employee, user.employee));
const canView = (project, user) => canManage(project, user) || isMember(project, user);
const isAssignee = (task, user) => !!user.employee && sameId(task.assignedTo, user.employee);

const pick = (body, fields) => fields.reduce((acc, f) => {
  if (body[f] !== undefined) acc[f] = body[f] === '' ? null : body[f];
  return acc;
}, {});

const escapeRegex = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Projects the user may see: HR all, others where they are manager or a member
const scopeFilter = (user) => {
  if (isHR(user)) return {};
  const or = [{ manager: user._id }];
  if (user.employee) or.push({ 'members.employee': user.employee });
  return { $or: or };
};

const loadProject = async (id) => {
  if (!mongoose.isValidObjectId(id)) throw new ApiError('Project not found', 404);
  const project = await Project.findById(id);
  if (!project) throw new ApiError('Project not found', 404);
  return project;
};

const loadTask = async (id) => {
  if (!mongoose.isValidObjectId(id)) throw new ApiError('Task not found', 404);
  const task = await Task.findById(id);
  if (!task) throw new ApiError('Task not found', 404);
  const project = await Project.findById(task.project);
  if (!project) throw new ApiError('Project not found', 404);
  return { task, project };
};

const nextProjectCode = async () => {
  const last = await Project.findOne({ code: /^PRJ-\d+$/ }).sort({ code: -1 }).select('code').lean();
  const n = last ? parseInt(last.code.slice(4), 10) + 1 : 1;
  return `PRJ-${String(n).padStart(4, '0')}`;
};

// Validates and normalises the member list: [{ employee, role }] of active employees, no duplicates
const cleanMembers = async (members) => {
  if (!Array.isArray(members)) throw new ApiError('Members must be a list', 400);
  const seen = new Set();
  const list = [];
  members.forEach((m) => {
    const id = String(m?.employee?._id || m?.employee || m || '');
    if (!mongoose.isValidObjectId(id) || seen.has(id)) return;
    seen.add(id);
    list.push({ employee: id, role: (m?.role && String(m.role).trim().slice(0, 60)) || 'Member', addedAt: m?.addedAt });
  });
  const found = await Employee.countDocuments({ _id: { $in: [...seen] }, status: { $ne: 'terminated' } });
  if (found !== seen.size) throw new ApiError('One or more selected members are not valid employees', 400);
  return list;
};

const checkManager = async (managerId) => {
  if (!managerId) return null;
  if (!mongoose.isValidObjectId(managerId)) throw new ApiError('Invalid project manager', 400);
  const u = await User.findOne({ _id: managerId, status: 'active' }).select('_id').lean();
  if (!u) throw new ApiError('Project manager must be an active user', 400);
  return managerId;
};

const checkDates = (start, due) => {
  if (start && due && new Date(due) < new Date(start)) throw new ApiError('Due date cannot be before start date', 400);
};

// Task counts + progress per project, keyed by project id
const taskStatsFor = async (projectIds) => {
  if (!projectIds.length) return {};
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const rows = await Task.aggregate([
    { $match: { project: { $in: projectIds.map((id) => new mongoose.Types.ObjectId(String(id))) } } },
    {
      $group: {
        _id: '$project',
        total: { $sum: 1 },
        done: { $sum: { $cond: [{ $eq: ['$status', 'done'] }, 1, 0] } },
        review: { $sum: { $cond: [{ $eq: ['$status', 'review'] }, 1, 0] } },
        blocked: { $sum: { $cond: [{ $eq: ['$status', 'blocked'] }, 1, 0] } },
        overdue: {
          $sum: { $cond: [{ $and: [{ $ne: ['$status', 'done'] }, { $ne: ['$dueDate', null] }, { $lt: ['$dueDate', today] }] }, 1, 0] },
        },
        progressSum: { $sum: { $cond: [{ $eq: ['$status', 'done'] }, 100, { $ifNull: ['$progress', 0] }] } },
        hours: { $sum: { $ifNull: ['$loggedHours', 0] } },
      },
    },
  ]);
  return rows.reduce((acc, r) => {
    acc[String(r._id)] = {
      total: r.total, done: r.done, review: r.review, blocked: r.blocked, overdue: r.overdue,
      hours: Math.round(r.hours * 10) / 10,
      progress: r.total ? Math.round(r.progressSum / r.total) : 0,
    };
    return acc;
  }, {});
};

const EMPTY_STATS = { total: 0, done: 0, review: 0, blocked: 0, overdue: 0, hours: 0, progress: 0 };

const withStats = (project, stats, user) => {
  const p = project.toObject ? project.toObject() : project;
  const s = stats[String(p._id)] || EMPTY_STATS;
  return {
    ...p,
    stats: { ...s, progress: p.status === 'completed' ? 100 : s.progress },
    canManage: canManage(p, user),
  };
};

const populateProject = (q) => q
  .populate('manager', 'name email role')
  .populate('members.employee', EMP_SELECT)
  .populate('createdBy', 'name');

const populateTask = (q) => q
  .populate('assignedTo', EMP_SELECT)
  .populate('project', 'name code status manager')
  .populate('reviewedBy', 'name')
  .populate('updates.by', 'name role');

const memberUserIds = async (employeeIds) => {
  const users = await User.find({ employee: { $in: employeeIds } }).select('_id').lean();
  return users.map((u) => u._id);
};

// People who should hear about an employee's update: the project manager and the task's creator
const reviewersOf = (project, task, exceptUserId) => [project.manager, task.createdBy]
  .filter((id) => id && !sameId(id, exceptUserId));

// ---------- projects ----------

// GET /api/projects?status=&priority=&search=&page=&limit=
const getAll = async (req, res, next) => {
  try {
    const { status, priority, search, page = 1, limit = 50 } = req.query;
    const filter = { ...scopeFilter(req.user) };
    if (status) filter.status = { $in: String(status).split(',') };
    if (priority) filter.priority = priority;
    if (search) {
      const rx = new RegExp(escapeRegex(search), 'i');
      filter.$and = [{ $or: [{ name: rx }, { code: rx }, { client: rx }] }];
    }
    const lim = Math.min(Math.max(parseInt(limit, 10) || 50, 1), 200);
    const pg = Math.max(parseInt(page, 10) || 1, 1);
    const [total, docs] = await Promise.all([
      Project.countDocuments(filter),
      populateProject(Project.find(filter).sort({ updatedAt: -1 }).skip((pg - 1) * lim).limit(lim)),
    ]);
    const stats = await taskStatsFor(docs.map((d) => d._id));
    ApiResponse.paginated(res, docs.map((d) => withStats(d, stats, req.user)), {
      total, page: pg, limit: lim, totalPages: Math.ceil(total / lim),
      hasNextPage: pg * lim < total, hasPrevPage: pg > 1,
    });
  } catch (error) {
    next(error);
  }
};

// GET /api/projects/summary — counters for the projects page and dashboard
const summary = async (req, res, next) => {
  try {
    const today = new Date(); today.setHours(0, 0, 0, 0);
    const weekEnd = new Date(today); weekEnd.setDate(weekEnd.getDate() + 7);
    const scope = scopeFilter(req.user);

    const [byStatus, managedIds] = await Promise.all([
      Project.aggregate([{ $match: scope }, { $group: { _id: '$status', count: { $sum: 1 } } }]),
      isHR(req.user) ? null : Project.find({ manager: req.user._id }).distinct('_id'),
    ]);
    const projects = byStatus.reduce((acc, r) => ({ ...acc, [r._id]: r.count }), {});
    projects.total = byStatus.reduce((s, r) => s + r.count, 0);

    const reviewFilter = { status: 'review' };
    if (managedIds) reviewFilter.project = { $in: managedIds };

    const result = { projects, pendingReviews: await Task.countDocuments(reviewFilter) };

    if (req.user.employee) {
      const mine = { assignedTo: req.user.employee };
      const [open, overdue, dueThisWeek, inReview, done] = await Promise.all([
        Task.countDocuments({ ...mine, status: OPEN_TASK }),
        Task.countDocuments({ ...mine, status: { $in: ['todo', 'in_progress', 'blocked'] }, dueDate: { $lt: today } }),
        Task.countDocuments({ ...mine, status: { $in: ['todo', 'in_progress', 'blocked'] }, dueDate: { $gte: today, $lt: weekEnd } }),
        Task.countDocuments({ ...mine, status: 'review' }),
        Task.countDocuments({ ...mine, status: 'done' }),
      ]);
      result.myTasks = { open, overdue, dueThisWeek, inReview, done };
    }
    if (isHR(req.user)) {
      result.overdueTasks = await Task.countDocuments({ status: { $in: ['todo', 'in_progress', 'blocked'] }, dueDate: { $lt: today } });
    }
    ApiResponse.success(res, result);
  } catch (error) {
    next(error);
  }
};

// GET /api/projects/:id — project with its tasks
const getById = async (req, res, next) => {
  try {
    const base = await loadProject(req.params.id);
    if (!canView(base, req.user)) throw new ApiError('You are not part of this project', 403);
    const project = await populateProject(Project.findById(base._id));
    const tasks = await populateTask(Task.find({ project: base._id }).sort({ status: 1, dueDate: 1, createdAt: -1 }));
    const stats = await taskStatsFor([base._id]);
    ApiResponse.success(res, { ...withStats(project, stats, req.user), tasks });
  } catch (error) {
    next(error);
  }
};

// POST /api/projects (HR)
const create = async (req, res, next) => {
  try {
    const data = pick(req.body, PROJECT_FIELDS);
    if (!data.name || !String(data.name).trim()) throw new ApiError('Project name is required', 400);
    checkDates(data.startDate, data.dueDate);
    data.manager = await checkManager(data.manager);
    data.members = await cleanMembers(req.body.members || []);
    if (data.status === 'completed') data.completedAt = new Date();

    let project;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        project = await Project.create({ ...data, code: await nextProjectCode(), createdBy: req.user._id });
        break;
      } catch (err) {
        if (err.code !== 11000 || attempt === 2) throw err; // code collision from a parallel create: retry
      }
    }

    const link = `/projects/${project._id}`;
    const memberUsers = await memberUserIds(data.members.map((m) => m.employee));
    notifyUsers(memberUsers.filter((id) => !sameId(id, req.user._id)), {
      title: 'Added to a project', message: `You have been added to ${project.name} (${project.code})`, type: 'project', link,
    });
    if (data.manager && !sameId(data.manager, req.user._id)) {
      notifyUsers([data.manager], { title: 'Project assigned to you', message: `You are the manager of ${project.name}`, type: 'project', link });
    }

    const full = await populateProject(Project.findById(project._id));
    ApiResponse.created(res, withStats(full, {}, req.user), 'Project created');
  } catch (error) {
    next(error);
  }
};

// PUT /api/projects/:id (HR or project manager; only HR can change the manager)
const update = async (req, res, next) => {
  try {
    const project = await loadProject(req.params.id);
    if (!canManage(project, req.user)) throw new ApiError('Only HR or the project manager can edit this project', 403);

    const data = pick(req.body, PROJECT_FIELDS);
    if (data.name !== undefined && !String(data.name || '').trim()) throw new ApiError('Project name is required', 400);
    if (data.manager !== undefined) {
      if (!isHR(req.user) && !sameId(data.manager, project.manager)) throw new ApiError('Only HR can change the project manager', 403);
      data.manager = await checkManager(data.manager);
    }
    checkDates(data.startDate !== undefined ? data.startDate : project.startDate, data.dueDate !== undefined ? data.dueDate : project.dueDate);

    let added = [];
    if (req.body.members !== undefined) {
      const members = await cleanMembers(req.body.members);
      const before = new Set(project.members.map((m) => String(m.employee)));
      added = members.filter((m) => !before.has(String(m.employee))).map((m) => m.employee);
      // keep original join dates for existing members
      const joined = Object.fromEntries(project.members.map((m) => [String(m.employee), m.addedAt]));
      data.members = members.map((m) => ({ ...m, addedAt: joined[String(m.employee)] || new Date() }));
    }
    if (data.status === 'completed' && project.status !== 'completed') data.completedAt = new Date();
    if (data.status && data.status !== 'completed') data.completedAt = null;

    const prevManager = project.manager;
    Object.assign(project, data);
    await project.save();

    const link = `/projects/${project._id}`;
    if (added.length) {
      const users = await memberUserIds(added);
      notifyUsers(users.filter((id) => !sameId(id, req.user._id)), {
        title: 'Added to a project', message: `You have been added to ${project.name} (${project.code})`, type: 'project', link,
      });
    }
    if (project.manager && !sameId(project.manager, prevManager) && !sameId(project.manager, req.user._id)) {
      notifyUsers([project.manager], { title: 'Project assigned to you', message: `You are now the manager of ${project.name}`, type: 'project', link });
    }

    const full = await populateProject(Project.findById(project._id));
    const stats = await taskStatsFor([project._id]);
    ApiResponse.success(res, withStats(full, stats, req.user), 'Project updated');
  } catch (error) {
    next(error);
  }
};

// DELETE /api/projects/:id (HR) — removes the project and all its tasks
const remove = async (req, res, next) => {
  try {
    const project = await loadProject(req.params.id);
    await Task.deleteMany({ project: project._id });
    await project.deleteOne();
    ApiResponse.noContent(res, 'Project deleted');
  } catch (error) {
    next(error);
  }
};

// ---------- tasks ----------

// GET /api/projects/tasks/my?status=open|done|all|<status>
const myTasks = async (req, res, next) => {
  try {
    if (!req.user.employee) return ApiResponse.success(res, []);
    const { status = 'open' } = req.query;
    const filter = { assignedTo: req.user.employee };
    if (status === 'open') filter.status = OPEN_TASK;
    else if (status !== 'all') filter.status = { $in: String(status).split(',') };
    const tasks = await populateTask(Task.find(filter).sort({ dueDate: 1, priority: -1, createdAt: -1 }).limit(300));
    ApiResponse.success(res, tasks);
  } catch (error) {
    next(error);
  }
};

const checkAssignee = (project, assignedTo) => {
  if (!assignedTo) return;
  if (!project.members.some((m) => sameId(m.employee, assignedTo))) {
    throw new ApiError('Task can only be assigned to a member of this project', 400);
  }
};

// POST /api/projects/:id/tasks (HR or project manager)
const createTask = async (req, res, next) => {
  try {
    const project = await loadProject(req.params.id);
    if (!canManage(project, req.user)) throw new ApiError('Only HR or the project manager can add tasks', 403);
    if (['completed', 'cancelled'].includes(project.status)) throw new ApiError(`Project is ${project.status}; reopen it to add tasks`, 400);

    const data = pick(req.body, TASK_FIELDS);
    if (!data.title || !String(data.title).trim()) throw new ApiError('Task title is required', 400);
    checkAssignee(project, data.assignedTo);
    checkDates(data.startDate, data.dueDate);
    if (data.status === 'done') { data.progress = 100; data.completedAt = new Date(); }

    const task = await Task.create({
      ...data, project: project._id, createdBy: req.user._id,
      updates: [{ by: req.user._id, kind: 'edited', note: 'Task created', status: data.status || 'todo', progress: data.progress || 0 }],
    });

    if (project.status === 'planning') { project.status = 'in_progress'; await project.save(); }
    if (task.assignedTo) {
      notifyEmployee(task.assignedTo, {
        title: 'New task assigned', message: `${task.title} — ${project.name}`, type: 'project', link: `/projects/${project._id}?task=${task._id}`,
      });
    }
    ApiResponse.created(res, await populateTask(Task.findById(task._id)), 'Task created');
  } catch (error) {
    next(error);
  }
};

// PUT /api/projects/tasks/:taskId (HR or project manager) — edit task details
const updateTask = async (req, res, next) => {
  try {
    const { task, project } = await loadTask(req.params.taskId);
    if (!canManage(project, req.user)) throw new ApiError('Only HR or the project manager can edit tasks', 403);

    const data = pick(req.body, TASK_FIELDS);
    if (data.title !== undefined && !String(data.title || '').trim()) throw new ApiError('Task title is required', 400);
    if (data.assignedTo !== undefined) checkAssignee(project, data.assignedTo);
    checkDates(data.startDate !== undefined ? data.startDate : task.startDate, data.dueDate !== undefined ? data.dueDate : task.dueDate);

    const prevAssignee = task.assignedTo;
    if (data.status === 'done' && task.status !== 'done') { data.progress = 100; data.completedAt = new Date(); data.reviewedBy = req.user._id; }
    if (data.status && data.status !== 'done') data.completedAt = null;
    Object.assign(task, data);
    task.updates.push({ by: req.user._id, kind: 'edited', note: 'Task details updated', status: task.status, progress: task.progress });
    await task.save();

    if (task.assignedTo && !sameId(task.assignedTo, prevAssignee)) {
      notifyEmployee(task.assignedTo, {
        title: 'New task assigned', message: `${task.title} — ${project.name}`, type: 'project', link: `/projects/${project._id}?task=${task._id}`,
      });
    }
    ApiResponse.success(res, await populateTask(Task.findById(task._id)), 'Task updated');
  } catch (error) {
    next(error);
  }
};

// DELETE /api/projects/tasks/:taskId (HR or project manager)
const deleteTask = async (req, res, next) => {
  try {
    const { task, project } = await loadTask(req.params.taskId);
    if (!canManage(project, req.user)) throw new ApiError('Only HR or the project manager can delete tasks', 403);
    await task.deleteOne();
    ApiResponse.noContent(res, 'Task deleted');
  } catch (error) {
    next(error);
  }
};

// GET /api/projects/tasks/:taskId
const getTask = async (req, res, next) => {
  try {
    const { task, project } = await loadTask(req.params.taskId);
    if (!canView(project, req.user) && !isAssignee(task, req.user)) throw new ApiError('You are not part of this project', 403);
    ApiResponse.success(res, await populateTask(Task.findById(task._id)));
  } catch (error) {
    next(error);
  }
};

// POST /api/projects/tasks/:taskId/updates — the assignee (or a manager) reports progress or submits the result
// body: { status?: todo|in_progress|blocked|review, progress?, note?, hoursSpent?, resultLink? }
const addUpdate = async (req, res, next) => {
  try {
    const { task, project } = await loadTask(req.params.taskId);
    const manager = canManage(project, req.user);
    if (!isAssignee(task, req.user) && !manager) throw new ApiError('Only the assigned employee can update this task', 403);
    if (task.status === 'done' && !manager) throw new ApiError('This task is already approved as done', 400);
    if (['completed', 'cancelled'].includes(project.status) && !manager) throw new ApiError(`Project is ${project.status}`, 400);

    const { status, note, resultLink } = req.body;
    const progress = req.body.progress === undefined || req.body.progress === '' ? undefined : Number(req.body.progress);
    const hours = req.body.hoursSpent === undefined || req.body.hoursSpent === '' ? 0 : Number(req.body.hoursSpent);
    const noteText = note ? String(note).trim() : '';

    const allowed = ['todo', 'in_progress', 'blocked', 'review'];
    if (status !== undefined && !allowed.includes(status)) throw new ApiError('Invalid status', 400);
    if (progress !== undefined && (Number.isNaN(progress) || progress < 0 || progress > 100)) throw new ApiError('Progress must be between 0 and 100', 400);
    if (Number.isNaN(hours) || hours < 0 || hours > 24) throw new ApiError('Hours spent must be between 0 and 24', 400);
    if (status === undefined && progress === undefined && !noteText && !hours) throw new ApiError('Nothing to update', 400);

    const submitting = status === 'review' && task.status !== 'review';
    if (submitting && !noteText) throw new ApiError('Describe the result when submitting the task for review', 400);
    if (status === 'blocked' && task.status !== 'blocked' && !noteText) throw new ApiError('Tell us what is blocking the task', 400);

    if (status) task.status = status;
    if (progress !== undefined) task.progress = progress;
    if (submitting) {
      task.progress = progress !== undefined ? progress : 100;
      task.result = noteText;
      task.resultLink = resultLink ? String(resultLink).trim() : undefined;
      task.submittedAt = new Date();
    }
    if (task.status === 'in_progress' && task.progress === 0) task.progress = 5; // started
    if (status && task.completedAt) task.completedAt = null;
    task.loggedHours = Math.round(((task.loggedHours || 0) + hours) * 100) / 100;
    task.updates.push({
      by: req.user._id,
      kind: submitting ? 'submitted' : (status || progress !== undefined ? 'progress' : 'comment'),
      note: noteText || undefined,
      status: task.status,
      progress: task.progress,
      hoursSpent: hours || undefined,
      resultLink: submitting && resultLink ? String(resultLink).trim() : undefined,
    });
    await task.save();

    if (project.status === 'planning' && ['in_progress', 'review'].includes(task.status)) {
      project.status = 'in_progress';
      await project.save();
    }

    const link = `/projects/${project._id}?task=${task._id}`;
    const who = req.user.name;
    if (submitting) {
      notifyUsers(reviewersOf(project, task, req.user._id), {
        title: 'Task submitted for review', message: `${who} submitted "${task.title}" (${project.name})`, type: 'project', link,
      });
    } else if (task.status === 'blocked' && status === 'blocked') {
      notifyUsers(reviewersOf(project, task, req.user._id), {
        title: 'Task blocked', message: `${who}: "${task.title}" is blocked — ${noteText}`, type: 'project', link,
      });
    } else if (manager && !isAssignee(task, req.user) && task.assignedTo) {
      notifyEmployee(task.assignedTo, { title: 'Task updated', message: `${who} updated "${task.title}"`, type: 'project', link });
    }

    ApiResponse.success(res, await populateTask(Task.findById(task._id)), submitting ? 'Result submitted for review' : 'Task updated');
  } catch (error) {
    next(error);
  }
};

// PUT /api/projects/tasks/:taskId/review (HR or project manager)
// body: { action: 'approve' | 'changes', note }
const reviewTask = async (req, res, next) => {
  try {
    const { task, project } = await loadTask(req.params.taskId);
    if (!canManage(project, req.user)) throw new ApiError('Only HR or the project manager can review tasks', 403);
    const { action } = req.body;
    const note = req.body.note ? String(req.body.note).trim() : '';
    if (!['approve', 'changes'].includes(action)) throw new ApiError('Action must be approve or changes', 400);
    if (action === 'changes' && !note) throw new ApiError('Explain what needs to change', 400);
    if (action === 'changes' && task.status !== 'review') throw new ApiError('Only a submitted task can be sent back', 400);
    if (action === 'approve' && task.status === 'done') throw new ApiError('Task is already done', 400);

    if (action === 'approve') {
      task.status = 'done';
      task.progress = 100;
      task.completedAt = new Date();
    } else {
      task.status = 'in_progress';
      task.progress = Math.min(task.progress || 0, 90);
    }
    task.reviewedBy = req.user._id;
    task.updates.push({
      by: req.user._id, kind: action === 'approve' ? 'approved' : 'changes_requested',
      note: note || undefined, status: task.status, progress: task.progress,
    });
    await task.save();

    if (task.assignedTo) {
      notifyEmployee(task.assignedTo, {
        title: action === 'approve' ? 'Task approved' : 'Changes requested',
        message: action === 'approve' ? `"${task.title}" was approved as done` : `"${task.title}": ${note}`,
        type: 'project', link: `/projects/${project._id}?task=${task._id}`,
      });
    }
    ApiResponse.success(res, await populateTask(Task.findById(task._id)), action === 'approve' ? 'Task approved' : 'Sent back for changes');
  } catch (error) {
    next(error);
  }
};

// GET /api/projects/member-options — employees that can be added to a project (HR or any project manager)
const memberOptions = async (req, res, next) => {
  try {
    if (!isHR(req.user)) {
      const managesAny = await Project.exists({ manager: req.user._id });
      if (!managesAny) throw new ApiError('Not allowed', 403);
    }
    const employees = await Employee.find({ status: { $in: ['active', 'on_leave'] } })
      .select(`${EMP_SELECT} department designation`)
      .populate('designation', 'designationName')
      .populate('department', 'departmentName')
      .sort({ firstName: 1 })
      .lean();
    ApiResponse.success(res, employees);
  } catch (error) {
    next(error);
  }
};

module.exports = {
  getAll, summary, getById, create, update, remove,
  myTasks, createTask, updateTask, deleteTask, getTask, addUpdate, reviewTask, memberOptions,
};
