import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import { useAuth } from './AuthContext';
import { apiRequest } from '../lib/api';
import {
  getMyComplaints,
  getAllComplaints,
  getWardenComplaints,
  getStaffQueue,
  fileComplaint,
  updateComplaintStatus,
  assignStaff,
  getCategories,
  getDepartments,
  getHostels,
  getStaffMembers,
  getStatusHistory,
  normalizeStaff,
} from '../lib/db';

const ComplaintContext = createContext();

/**
 * Normalize a complaint object from snake_case backend fields
 * into the PascalCase fields the UI pages expect.
 * Also preserves original snake_case fields for backward compat.
 */
function normalizeComplaint(c) {
  if (!c || typeof c !== 'object') return c;
  // If already normalized, skip
  if (c._normalized) return c;

  const slaDays = c.sla_days ?? 2;
  const createdAt = c.created_at ? new Date(c.created_at) : null;
  const updatedAt = c.updated_at ? new Date(c.updated_at) : null;
  const slaDueAt = createdAt
    ? new Date(createdAt.getTime() + slaDays * 24 * 60 * 60 * 1000)
    : null;
  const isOverdue = c.status && c.status !== 'Resolved' && slaDueAt && new Date() > slaDueAt;

  return {
    ...c,
    // PascalCase fields the pages reference
    Complaint_ID: c.Complaint_ID ?? c.complaint_id,
    Title: c.Title ?? c.title ?? c.description?.slice(0, 80) ?? 'Campus Issue',
    Description: c.Description ?? c.description ?? '',
    Category_Name: c.Category_Name ?? c.category_name ?? 'General',
    Status: c.Status ?? c.status ?? 'Open',
    Priority: c.Priority ?? c.priority ?? (isOverdue ? 'High' : 'Medium'),
    Room_No: c.Room_No ?? c.room_no ?? '',
    Student_Name: c.Student_Name ?? c.student_name ?? '',
    Student_ID: c.Student_ID ?? c.student_id ?? '',
    Hostel_Name: c.Hostel_Name ?? c.hostel_name ?? '',
    Hostel_ID: c.Hostel_ID ?? c.hostel_id ?? '',
    Assigned_Staff: c.Assigned_Staff ?? c.assigned_staff ?? null,
    Assigned_Staff_ID: c.Assigned_Staff_ID ?? c.assigned_staff_id ?? null,
    Is_Escalated: c.Is_Escalated ?? c.is_escalated ?? c.is_overdue ?? isOverdue ?? false,
    SLA_Due: c.SLA_Due ?? (slaDueAt ? slaDueAt.toLocaleDateString() : `${slaDays} Days`),
    SLA_Days: slaDays,
    Resolution_Note: c.Resolution_Note ?? c.resolution_note ?? null,
    Created_At: c.Created_At ?? (createdAt ? createdAt.toLocaleString() : 'Recent'),
    Updated_At: c.Updated_At ?? (updatedAt ? updatedAt.toLocaleString() : 'Recent'),
    _normalized: true,
  };
}

export function ComplaintProvider({ children }) {
  const { session, profile, role } = useAuth();

  /* ─── State ─── */
  const [complaints,   setComplaints]   = useState([]);
  const [timelines,    setTimelines]    = useState({});
  const [categories,   setCategories]   = useState([]);
  const [departments,  setDepartments]  = useState([]);
  const [hostels,      setHostels]      = useState([]);
  const [staffMembers, setStaffMembers] = useState([]);
  const [feedbacks,    setFeedbacks]    = useState({});
  const [loading,      setLoading]      = useState(false);
  const [error,        setError]        = useState(null);

  const [currentUser, setCurrentUser] = useState(null);
  const pollingRef = useRef(null);

  /* ─── Derived: build currentUser from auth profile ─── */
  useEffect(() => {
    if (!profile || !role) { setCurrentUser(null); return; }
    if (role === 'Student') {
      setCurrentUser({
        role: 'Student',
        name: `${profile.first_name} ${profile.last_name}`,
        rollNo: profile.student_id,
        email: profile.email,
        hostel: profile.hostel?.hostel_name ?? '',
        room: profile.room_no,
        studentId: profile.student_id,
      });
    } else {
      setCurrentUser({
        role,
        name: `${profile.first_name} ${profile.last_name}`,
        staffId: profile.staff_id,
        email: profile.email,
        designation: profile.designation,
        department: profile.department?.dept_name ?? '',
        deptId: profile.department?.dept_id ?? null,
        hostelId: profile.hostel_id ?? null,
        hostelName: profile.hostel_name ?? '',
      });
    }
  }, [profile, role]);

  /* ─── Fetch lookup data via single /api/lookups call ─── */
  const fetchLookups = useCallback(async () => {
    try {
      const data = await apiRequest('/lookups', 'GET');
      if (data.categories)   setCategories(data.categories);
      if (data.departments)  setDepartments(data.departments);
      if (data.hostels)      setHostels(data.hostels);
      if (data.staffMembers) setStaffMembers(data.staffMembers.map(normalizeStaff));
    } catch (e) {
      console.error('fetchLookups error:', e.message);
    }
  }, []);

  /* ─── Fetch complaints based on role ─── */
  const refreshComplaints = useCallback(async () => {
    if (!session || !profile || !role) return;
    setLoading(true);
    setError(null);
    try {
      let res;
      if (role === 'Student') {
        res = await getMyComplaints(profile.student_id);
      } else if (role === 'Staff') {
        res = await getStaffQueue(profile.staff_id);
      } else if (role === 'Warden') {
        const hostelId = profile.hostel_id ?? profile.hostel?.hostel_id;
        if (hostelId) {
          res = await getWardenComplaints(hostelId);
        } else {
          res = await getAllComplaints();
        }
      } else {
        res = await getAllComplaints();
      }
      if (res.error) setError(res.error.message || String(res.error));
      else setComplaints((res.data ?? []).map(normalizeComplaint));
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, [session, profile, role]);

  /* ─── On mount: fetch lookups ─── */
  useEffect(() => {
    fetchLookups();
  }, [fetchLookups]);

  /* ─── On auth change: fetch complaints ─── */
  useEffect(() => {
    refreshComplaints();
  }, [refreshComplaints]);

  /* ─── Polling for real-time updates (every 30s) ─── */
  useEffect(() => {
    if (!session) {
      if (pollingRef.current) clearInterval(pollingRef.current);
      return;
    }
    pollingRef.current = setInterval(() => {
      refreshComplaints();
    }, 30000); // 30 seconds
    return () => {
      if (pollingRef.current) clearInterval(pollingRef.current);
    };
  }, [session, refreshComplaints]);

  /* ─── Actions ─── */

  const addComplaint = useCallback(async ({ categoryId, description, studentId }) => {
    setError(null);
    const { data, error: err } = await fileComplaint({ description, studentId, categoryId });
    if (err) { setError(err.message || String(err)); return null; }
    await refreshComplaints();
    return data;
  }, [refreshComplaints]);

  const updateStatus = useCallback(async (complaintId, newStatus, remarks = '', changedBy = '') => {
    setError(null);
    const { error: err } = await updateComplaintStatus(complaintId, newStatus, remarks);
    if (err) { setError(err.message || String(err)); return; }
    await refreshComplaints();
  }, [refreshComplaints]);

  const assignStaffToTicket = useCallback(async (complaintId, staffId, assignedBy = '') => {
    setError(null);
    const { error: err } = await assignStaff(staffId, complaintId);
    if (err) { setError(err.message || String(err)); return; }
    await refreshComplaints();
  }, [refreshComplaints]);

  /* ─── Feedback (stored in backend via /api/feedback) ─── */
  const submitFeedback = useCallback(async (complaintId, rating, comments) => {
    try {
      await apiRequest('/feedback', 'POST', { complaintId, rating, comments });
    } catch (e) {
      console.error('Feedback error:', e.message);
    }
    const now = new Date().toLocaleString('en-US', { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
    setFeedbacks(prev => ({ ...prev, [complaintId]: { rating, comments, submittedAt: now } }));
    setTimelines(prev => {
      const existing = prev[complaintId] || [];
      return {
        ...prev,
        [complaintId]: [
          ...existing,
          {
            historyNum: existing.length + 1,
            status: 'Resolved',
            timestamp: now,
            user: currentUser?.name ? `${currentUser.name} (Student)` : 'Student',
            note: `Feedback: ${rating}★ — "${comments || 'No comment'}"`,
          },
        ],
      };
    });
  }, [currentUser]);

  /* ─── SLA config update (calls backend PATCH /api/categories/:id/sla) ─── */
  const updateCategorySla = useCallback(async (categoryId, newDays) => {
    try {
      await apiRequest(`/categories/${categoryId}/sla`, 'PATCH', { sla_days: newDays });
    } catch (e) {
      console.error('SLA update error:', e.message);
    }
    setCategories(prev => prev.map(c =>
      c.category_id === categoryId ? { ...c, sla_days: parseInt(newDays) || 1 } : c
    ));
  }, []);

  const toggleStaffAvailability = useCallback((staffId) => {
    setStaffMembers(prev => prev.map(s => {
      if ((s.staff_id || s.Staff_ID) !== staffId) return s;
      const next = !(s.isAvailable ?? s.is_available ?? true);
      return { ...s, isAvailable: next, is_available: next };
    }));
  }, []);

  /* ─── Context value ─── */
  return (
    <ComplaintContext.Provider
      value={{
        // Data
        complaints,
        timelines,
        categories,
        departments,
        hostels,
        staffMembers,
        feedbacks,
        // User
        currentUser,
        setCurrentUser,
        // Actions
        addComplaint,
        updateStatus,
        assignStaffToTicket,
        submitFeedback,
        updateCategorySla,
        toggleStaffAvailability,
        // Extra
        loading,
        error,
        refreshComplaints,
        fetchLookups,
      }}
    >
      {children}
    </ComplaintContext.Provider>
  );
}

export function useComplaints() {
  const context = useContext(ComplaintContext);
  if (!context) throw new Error('useComplaints must be used within a ComplaintProvider');
  return context;
}

export default ComplaintContext;
