import api from './axiosInstance';

// Department API
export const departmentApi = {
  getAll: (params) => api.get('/departments', { params }),
  getDropdown: () => api.get('/departments/dropdown'),
  getById: (id) => api.get(`/departments/${id}`),
  create: (data) => api.post('/departments', data),
  update: (id, data) => api.put(`/departments/${id}`, data),
  delete: (id) => api.delete(`/departments/${id}`),
};

// Designation API
export const designationApi = {
  getAll: (params) => api.get('/designations', { params }),
  getDropdown: (department) => api.get('/designations/dropdown', { params: { department } }),
  getById: (id) => api.get(`/designations/${id}`),
  create: (data) => api.post('/designations', data),
  update: (id, data) => api.put(`/designations/${id}`, data),
  delete: (id) => api.delete(`/designations/${id}`),
};

// Employee API
export const employeeApi = {
  getAll: (params) => api.get('/employees', { params }),
  getById: (id) => api.get(`/employees/${id}`),
  getProfile: () => api.get('/employees/profile'),
  getApproverOptions: () => api.get('/employees/approver-options'),
  create: (formData) => api.post('/employees', formData, { headers: { 'Content-Type': 'multipart/form-data' } }),
  update: (id, formData) => api.put(`/employees/${id}`, formData, { headers: { 'Content-Type': 'multipart/form-data' } }),
  delete: (id) => api.delete(`/employees/${id}`),
  export: (params) => api.get('/employees/export', { params, responseType: 'blob' }),
  import: (file) => {
    const fd = new FormData();
    fd.append('file', file);
    return api.post('/employees/import', fd, { headers: { 'Content-Type': 'multipart/form-data' } });
  },
};

// Attendance API
export const attendanceApi = {
  mark: (data) => api.post('/attendance', data),
  getAll: (params) => api.get('/attendance', { params }),
  getToday: () => api.get('/attendance/today'),
  getMonthly: (params) => api.get('/attendance/monthly-report', { params }),
  getAbsentDays: (params) => api.get('/attendance/absent-days', { params }),
  getCalendar: (params) => api.get('/attendance/calendar', { params }),
  bulk: (data) => api.post('/attendance/bulk', data),
  bulkRange: (data) => api.post('/attendance/bulk-range', data),
  update: (id, data) => api.put(`/attendance/${id}`, data),
  remove: (id) => api.delete(`/attendance/${id}`),
  getMyToday: () => api.get('/attendance/me/today'),
  checkIn: (data) => api.post('/attendance/check-in', data),
  checkOut: (data) => api.post('/attendance/check-out', data),
  getLate: (params) => api.get('/attendance/late', { params }),
  approveLate: (id, data) => api.put(`/attendance/${id}/late/approve`, data),
  rejectLate: (id, data) => api.put(`/attendance/${id}/late/reject`, data),
};

// Leave API
export const leaveApi = {
  getAll: (params) => api.get('/leave', { params }),
  getById: (id) => api.get(`/leave/${id}`),
  apply: (data) => api.post('/leave', data),
  approve: (id, data) => api.put(`/leave/${id}/approve`, data),
  reject: (id, data) => api.put(`/leave/${id}/reject`, data),
  cancel: (id) => api.put(`/leave/${id}/cancel`),
  getBalance: (empId) => api.get(`/leave/balance/${empId}`),
  getTypes: () => api.get('/leave/types'),
  createType: (data) => api.post('/leave/types', data),
};

// Permission API (short leave in hours; monthly quota)
export const permissionApi = {
  getAll: (params) => api.get('/permissions', { params }),
  getQuota: (params) => api.get('/permissions/quota', { params }),
  apply: (data) => api.post('/permissions', data),
  approve: (id, data) => api.put(`/permissions/${id}/approve`, data),
  reject: (id, data) => api.put(`/permissions/${id}/reject`, data),
  cancel: (id) => api.put(`/permissions/${id}/cancel`),
};

// Holiday API
export const holidayApi = {
  getAll: (params) => api.get('/holidays', { params }),
  getById: (id) => api.get(`/holidays/${id}`),
  getUpcoming: () => api.get('/holidays/upcoming'),
  create: (data) => api.post('/holidays', data),
  update: (id, data) => api.put(`/holidays/${id}`, data),
  delete: (id) => api.delete(`/holidays/${id}`),
};

// Shift API
export const shiftApi = {
  getAll: () => api.get('/shifts'),
  getById: (id) => api.get(`/shifts/${id}`),
  create: (data) => api.post('/shifts', data),
  update: (id, data) => api.put(`/shifts/${id}`, data),
  delete: (id) => api.delete(`/shifts/${id}`),
  assign: (data) => api.post('/shifts/assign', data),
};

// Payroll API
export const payrollApi = {
  getAll: (params) => api.get('/payroll', { params }),
  getById: (id) => api.get(`/payroll/${id}`),
  process: (data) => api.post('/payroll', data),
  markPaid: (id, data) => api.put(`/payroll/${id}/mark-paid`, data),
  getSummary: (params) => api.get('/payroll/summary', { params }),
  preview: (params) => api.get('/payroll/preview', { params }),
  downloadPayslip: (id) => api.get(`/payroll/${id}/payslip`, { responseType: 'blob' }),
};

// Expense API
export const expenseApi = {
  getAll: (params) => api.get('/expenses', { params }),
  create: (formData) => api.post('/expenses', formData, { headers: { 'Content-Type': 'multipart/form-data' } }),
  approve: (id) => api.put(`/expenses/${id}/approve`),
  reject: (id, data) => api.put(`/expenses/${id}/reject`, data),
  delete: (id) => api.delete(`/expenses/${id}`),
};

// Asset API
export const assetApi = {
  getAll: (params) => api.get('/assets', { params }),
  getById: (id) => api.get(`/assets/${id}`),
  create: (data) => api.post('/assets', data),
  update: (id, data) => api.put(`/assets/${id}`, data),
  assign: (id, data) => api.put(`/assets/${id}/assign`, data),
  return: (id) => api.put(`/assets/${id}/return`),
  delete: (id) => api.delete(`/assets/${id}`),
};

// Recruitment API
export const recruitmentApi = {
  getAll: (params) => api.get('/recruitment', { params }),
  getById: (id) => api.get(`/recruitment/${id}`),
  create: (data) => api.post('/recruitment', data),
  update: (id, data) => api.put(`/recruitment/${id}`, data),
  delete: (id) => api.delete(`/recruitment/${id}`),
  addCandidate: (id, formData) => api.post(`/recruitment/${id}/candidates`, formData, { headers: { 'Content-Type': 'multipart/form-data' } }),
  updateStage: (id, data) => api.put(`/recruitment/${id}/candidates/stage`, data),
};

// Performance API
export const performanceApi = {
  getAll: (params) => api.get('/performance', { params }),
  getById: (id) => api.get(`/performance/${id}`),
  create: (data) => api.post('/performance', data),
  update: (id, data) => api.put(`/performance/${id}`, data),
  acknowledge: (id, data) => api.put(`/performance/${id}/acknowledge`, data),
};

// Document API
export const documentApi = {
  getAll: (empId) => api.get(`/documents/${empId}`),
  upload: (formData) => api.post('/documents/upload', formData, { headers: { 'Content-Type': 'multipart/form-data' } }),
  delete: (empId, docId) => api.delete(`/documents/${empId}/${docId}`),
};

// Dashboard API
export const dashboardApi = {
  getStats: () => api.get('/dashboard/stats'),
  getAttendanceTrend: (params) => api.get('/dashboard/attendance-trend', { params }),
  getEmployeeGrowth: () => api.get('/dashboard/employee-growth'),
  getLeaveAnalytics: () => api.get('/dashboard/leave-analytics'),
  getPayrollAnalytics: () => api.get('/dashboard/payroll-analytics'),
  getCelebrations: (params) => api.get('/dashboard/celebrations', { params }),
  getMySummary: () => api.get('/dashboard/my-summary'),
};

// Notification API
export const notificationApi = {
  getAll: (params) => api.get('/notifications', { params }),
  markRead: (id) => api.put(`/notifications/${id}/read`),
  markAllRead: () => api.put('/notifications/read-all'),
  clearAll: () => api.delete('/notifications'),
};

// Announcement API
export const announcementApi = {
  getAll: (params) => api.get('/announcements', { params }),
  create: (data) => api.post('/announcements', data),
  update: (id, data) => api.put(`/announcements/${id}`, data),
  delete: (id) => api.delete(`/announcements/${id}`),
};

// Report API
export const reportApi = {
  employees: (params) => api.get('/reports/employees', { params, responseType: params?.format === 'excel' ? 'blob' : 'json' }),
  attendance: (params) => api.get('/reports/attendance', { params, responseType: params?.format === 'excel' ? 'blob' : 'json' }),
  leave: (params) => api.get('/reports/leave', { params, responseType: params?.format === 'excel' ? 'blob' : 'json' }),
  payroll: (params) => api.get('/reports/payroll', { params, responseType: params?.format === 'excel' ? 'blob' : 'json' }),
  assets: (params) => api.get('/reports/assets', { params, responseType: params?.format === 'excel' ? 'blob' : 'json' }),
};

// Backup API (module-wise data export; Super Admin only)
export const backupApi = {
  modules: () => api.get('/backup/modules'),
  export: (params) => api.get('/backup/export', { params, responseType: 'blob', timeout: 300000 }),
};

// Company API (details shown in the app and on payslips; Super Admin edits)
export const companyApi = {
  get: () => api.get('/company'),
  update: (formData) => api.put('/company', formData, { headers: { 'Content-Type': 'multipart/form-data' } }),
  branding: () => api.get('/company/branding'),
};

// Project management: projects, tasks, progress/result updates and reviews
export const projectApi = {
  getAll: (params) => api.get('/projects', { params }),
  getSummary: () => api.get('/projects/summary'),
  getById: (id) => api.get(`/projects/${id}`),
  create: (data) => api.post('/projects', data),
  update: (id, data) => api.put(`/projects/${id}`, data),
  delete: (id) => api.delete(`/projects/${id}`),
  memberOptions: () => api.get('/projects/member-options'),
  myTasks: (params) => api.get('/projects/tasks/my', { params }),
  getTask: (taskId) => api.get(`/projects/tasks/${taskId}`),
  createTask: (projectId, data) => api.post(`/projects/${projectId}/tasks`, data),
  updateTask: (taskId, data) => api.put(`/projects/tasks/${taskId}`, data),
  deleteTask: (taskId) => api.delete(`/projects/tasks/${taskId}`),
  addUpdate: (taskId, data) => api.post(`/projects/tasks/${taskId}/updates`, data),
  review: (taskId, data) => api.put(`/projects/tasks/${taskId}/review`, data),
};

// Employee exit: asset clearance, pending dues and full & final settlement
export const exitApi = {
  getAll: (params) => api.get('/exits', { params }),
  getById: (id) => api.get(`/exits/${id}`),
  create: (data) => api.post('/exits', data),
  update: (id, data) => api.put(`/exits/${id}`, data),
  exitNow: (id) => api.put(`/exits/${id}/exit-now`),
  clearAsset: (id, assetId, data) => api.put(`/exits/${id}/assets/${assetId}`, data),
  settle: (id, data) => api.put(`/exits/${id}/settle`, data),
  cancel: (id, data) => api.put(`/exits/${id}/cancel`, data),
};
