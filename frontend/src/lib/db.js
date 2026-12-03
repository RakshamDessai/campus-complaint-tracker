import { apiRequest } from './api';

export function parseStructuredDescription(rawDesc = '') {
  const str = String(rawDesc || '');
  const match = str.match(/^\[([^\]]+)\]\s*(.*)$/);
  if (!match) {
    return { locationTag: '', cleanText: str };
  }
  return {
    locationTag: match[1].trim(),
    cleanText: (match[2] || str).trim(),
  };
}

export function normalizeComplaint(c) {
  if (!c || typeof c !== 'object') return c;
  const id = c.complaint_id ?? c.Complaint_ID;
  const desc = c.description ?? c.Title ?? c.subject ?? '';
  const { locationTag, cleanText } = parseStructuredDescription(desc);
  let status = c.status ?? c.Status ?? 'Open';
  if (status === 'Logged') status = 'Open';
  const studentName = c.student_name ?? c.Student_Name ?? (c.student ? `${c.student.first_name} ${c.student.last_name}` : '');
  const studentEmail = c.student_email ?? c.Student_Email ?? c.student?.email ?? '';
  const roomNo = c.room_no ?? c.Room_No ?? c.student?.room_no ?? '';
  const hostelId = c.hostel_id ?? c.Hostel_ID ?? c.student?.hostel_id;
  const hostelName = c.hostel_name ?? c.Hostel_Name ?? c.student?.hostel?.hostel_name ?? '';
  const categoryName = c.category_name ?? c.Category_Name ?? c.category?.category_name ?? '';
  const assignedStaff = c.assigned_staff ?? c.Assigned_Staff ?? '';
  const isEscalated = Boolean(c.is_escalated ?? c.Is_Escalated ?? (status === 'Escalated' || c.is_overdue));
  const slaDays = c.sla_days ?? 2;

  return {
    ...c,
    complaint_id: id,
    description: desc,
    locationTag,
    cleanText,
    status,
    student_name: studentName,
    student_email: studentEmail,
    room_no: roomNo,
    hostel_id: hostelId,
    hostel_name: hostelName,
    category_name: categoryName,
    assigned_staff: assignedStaff,
    is_escalated: isEscalated,
    sla_days: slaDays,
    history: Array.isArray(c.history) ? c.history : [],
    feedback: c.feedback || null,
    Complaint_ID: id,
    Title: desc,
    Description: desc,
    Status: status,
    Student_Name: studentName,
    Room_No: roomNo,
    Hostel_ID: hostelId,
    Hostel_Name: hostelName,
    Category_Name: categoryName,
    Assigned_Staff: assignedStaff,
  };
}

export async function getComplaints({ limit = 150, offset = 0, status = '', silent = false } = {}) {
  const qs = [`limit=${limit}`, `offset=${offset}`];
  if (status && status !== 'All') qs.push(`status=${encodeURIComponent(status)}`);
  if (silent) qs.push('silent=1');
  const suffix = `?${qs.join('&')}`;
  const data = await apiRequest(`/complaints${suffix}`, 'GET', null, { silent });
  return {
    complaints: (data.complaints || []).map(normalizeComplaint),
    totalCount: data.totalCount ?? (data.complaints || []).length,
    hasMore: Boolean(data.hasMore),
    sql: data.sql,
    demoDayOffset: data.demoDayOffset ?? 0,
  };
}

export async function fileComplaint(payload) {
  const data = await apiRequest('/complaints', 'POST', payload);
  return {
    complaint: normalizeComplaint(data.complaint),
    sql: data.sql,
  };
}

export async function getComplaintDetail(complaintId) {
  const data = await apiRequest(`/complaints/${complaintId}`, 'GET');
  return {
    detail: normalizeComplaint(data.detail),
    history: data.history || [],
    assignments: data.assignments || [],
    feedback: data.feedback || null,
  };
}

export async function updateComplaintStatus(complaintId, status, remarks = '') {
  const data = await apiRequest(`/complaints/${complaintId}/status`, 'PATCH', { status, remarks });
  return normalizeComplaint(data.complaint);
}

export async function assignStaff(complaintId, staffId = null, mode = 'least-busy') {
  return apiRequest(`/complaints/${complaintId}/assign`, 'POST', { staffId, mode });
}

export async function advanceDay() {
  return apiRequest('/demo/advance-day', 'POST');
}

export async function resetDemoState() {
  return apiRequest('/demo/reset', 'POST');
}

export async function runExplainPlan(createIndex, preset = 'status_cat') {
  return apiRequest('/inspector/explain', 'POST', { createIndex, preset });
}

export async function submitFeedbackRating(complaintId, rating, comments) {
  return apiRequest('/feedback', 'POST', { complaintId, rating, comments });
}

export async function getAuditLog() {
  const data = await apiRequest('/audit-log', 'GET');
  return data.auditLog || [];
}

export async function getInsightsData() {
  return apiRequest('/insights', 'GET');
}

export async function updateCategorySla(categoryId, sla_days) {
  return apiRequest(`/categories/${categoryId}/sla`, 'PATCH', { sla_days });
}

export async function getNotifications() {
  const data = await apiRequest('/notifications', 'GET', null, { silent: true });
  return data.notifications || [];
}

export async function markNotificationsRead() {
  return apiRequest('/notifications/read', 'PATCH', null, { silent: true });
}

export async function getStaffWorkHistory() {
  const data = await apiRequest('/staff/work-history', 'GET');
  return (data.history || []).map(normalizeComplaint);
}

export async function getAnalyticsMatrices() {
  return apiRequest('/analytics/matrices', 'GET', null, { silent: true });
}

export async function getAdminDirectory() {
  return apiRequest('/admin/directory', 'GET', null, { silent: true });
}

export async function toggleStaffDutyStatus(staffId, isAvailable) {
  return apiRequest(`/staff/${staffId}/availability`, 'PATCH', { isAvailable });
}

export async function getInspectorOverview() {
  return apiRequest('/inspector/overview', 'GET', null, { silent: true });
}

export async function getInspectorTableRows(tableName, { limit = 25, offset = 0, sortBy = '', sortDir = 'asc' } = {}) {
  const qs = [`limit=${limit}`, `offset=${offset}`, `sortDir=${sortDir}`];
  if (sortBy) qs.push(`sortBy=${encodeURIComponent(sortBy)}`);
  return apiRequest(`/inspector/table/${encodeURIComponent(tableName)}?${qs.join('&')}`, 'GET', null, { silent: true });
}

export async function runSqlPlayground(payload) {
  return apiRequest('/inspector/playground', 'POST', payload);
}

export async function runTransactionLab(mode = 'rollback') {
  return apiRequest('/inspector/transaction-lab', 'POST', { mode });
}

export async function runRbacAccessTest(role, resource) {
  return apiRequest('/inspector/test-access', 'POST', { role, resource });
}
