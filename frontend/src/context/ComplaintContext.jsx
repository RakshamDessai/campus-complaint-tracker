import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import { useAuth } from './AuthContext';
import { apiRequest, getWorkspaceRole, setWorkspaceRole } from '../lib/api';
import {
  getComplaints,
  fileComplaint,
  updateComplaintStatus,
  assignStaff,
  advanceDay,
  resetDemoState,
  submitFeedbackRating,
  updateCategorySla as apiUpdateSla,
} from '../lib/db';
import { useDbInspector } from './DbInspectorContext';

const ComplaintContext = createContext(null);

export function ComplaintProvider({ children }) {
  const { session, profile, role: authRole } = useAuth();
  const { setDemoDayOffset } = useDbInspector();

  const [complaints, setComplaints] = useState([]);
  const [categories, setCategories] = useState([]);
  const [departments, setDepartments] = useState([]);
  const [hostels, setHostels] = useState([]);
  const [staffMembers, setStaffMembers] = useState([]);
  const [workspaceRole, setWsRoleState] = useState(() => getWorkspaceRole() || 'Student');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  const fetchSeqRef = useRef(0);
  const lastAuthSessionRef = useRef(null);

  const fetchLookups = useCallback(async () => {
    try {
      const data = await apiRequest('/lookups', 'GET', null, { silent: true });
      if (data.categories) setCategories(data.categories);
      if (data.departments) setDepartments(data.departments);
      if (data.hostels) setHostels(data.hostels);
      if (data.staffMembers) setStaffMembers(data.staffMembers);
      if (typeof data.demoDayOffset === 'number') setDemoDayOffset(data.demoDayOffset);
    } catch (e) {
      console.error('fetchLookups error:', e.message);
    }
  }, [setDemoDayOffset]);

  const refreshComplaints = useCallback(async (roleOverride = null, silent = false) => {
    const activeRole = roleOverride || workspaceRole || 'Student';
    const seq = ++fetchSeqRef.current;
    setLoading(true);
    setError(null);
    try {
      const res = await getComplaints(activeRole, silent);
      if (seq !== fetchSeqRef.current) return res.complaints || [];
      setComplaints(res.complaints || []);
      if (typeof res.demoDayOffset === 'number') setDemoDayOffset(res.demoDayOffset);
      return res.complaints || [];
    } catch (e) {
      if (seq === fetchSeqRef.current) setError(e.message);
      return [];
    } finally {
      if (seq === fetchSeqRef.current) setLoading(false);
    }
  }, [workspaceRole, setDemoDayOffset]);

  const switchWorkspaceRole = useCallback(async (nextRole) => {
    setWsRoleState(nextRole);
    setWorkspaceRole(nextRole);
    return refreshComplaints(nextRole, false);
  }, [refreshComplaints]);

  useEffect(() => {
    fetchLookups();
  }, [fetchLookups]);

  // Single unified effect to sync authRole changes cleanly without racing with stale role state
  useEffect(() => {
    const tokenKey = session?.token || null;
    if (tokenKey && tokenKey !== lastAuthSessionRef.current && authRole) {
      lastAuthSessionRef.current = tokenKey;
      setWsRoleState(authRole);
      setWorkspaceRole(authRole);
      refreshComplaints(authRole, false);
    } else if (!tokenKey && lastAuthSessionRef.current !== null) {
      lastAuthSessionRef.current = null;
      const fallbackRole = getWorkspaceRole() || 'Student';
      setWsRoleState(fallbackRole);
      refreshComplaints(fallbackRole, false);
    } else if (!tokenKey && lastAuthSessionRef.current === null && complaints.length === 0) {
      refreshComplaints(workspaceRole, false);
    }
  }, [session, authRole]);

  const addComplaint = useCallback(async ({ categoryId, description, studentId }) => {
    setError(null);
    const result = await fileComplaint({
      description,
      categoryId,
      studentId: studentId || profile?.student_id || 1,
    });
    await refreshComplaints(workspaceRole, true);
    return result.complaint;
  }, [profile, workspaceRole, refreshComplaints]);

  const updateStatus = useCallback(async (complaintId, newStatus, remarks = '') => {
    try {
      await updateComplaintStatus(complaintId, newStatus, remarks);
      await refreshComplaints(workspaceRole, true);
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  }, [workspaceRole, refreshComplaints]);

  const assignStaffToTicket = useCallback(async (complaintId, staffId = null, mode = 'least-busy') => {
    const res = await assignStaff(complaintId, staffId, mode);
    await refreshComplaints(workspaceRole, true);
    await fetchLookups();
    return res;
  }, [workspaceRole, refreshComplaints, fetchLookups]);

  const advanceDemoDay = useCallback(async () => {
    const res = await advanceDay();
    if (typeof res.demoDayOffset === 'number') setDemoDayOffset(res.demoDayOffset);
    await refreshComplaints(workspaceRole, true);
    return res;
  }, [workspaceRole, refreshComplaints, setDemoDayOffset]);

  const resetDemoData = useCallback(async () => {
    const res = await resetDemoState();
    setDemoDayOffset(0);
    await refreshComplaints(workspaceRole, true);
    await fetchLookups();
    return res;
  }, [workspaceRole, refreshComplaints, fetchLookups, setDemoDayOffset]);

  const submitFeedback = useCallback(async (complaintId, rating, comments) => {
    const res = await submitFeedbackRating(complaintId, rating, comments);
    await refreshComplaints(workspaceRole, true);
    return res;
  }, [workspaceRole, refreshComplaints]);

  const updateCategorySla = useCallback(async (categoryId, newDays) => {
    const res = await apiUpdateSla(categoryId, newDays);
    setCategories(prev => prev.map(c =>
      c.category_id === categoryId ? { ...c, sla_days: parseInt(newDays, 10) || c.sla_days } : c
    ));
    return res;
  }, []);

  const toggleStaffAvailability = useCallback((staffId) => {
    setStaffMembers(prev => prev.map(s =>
      s.staff_id === staffId ? { ...s, is_available: !s.is_available, isAvailable: !s.isAvailable } : s
    ));
  }, []);

  return (
    <ComplaintContext.Provider
      value={{
        complaints,
        categories,
        departments,
        hostels,
        staffMembers,
        workspaceRole,
        switchWorkspaceRole,
        addComplaint,
        updateStatus,
        assignStaffToTicket,
        advanceDemoDay,
        resetDemoData,
        submitFeedback,
        updateCategorySla,
        toggleStaffAvailability,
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
