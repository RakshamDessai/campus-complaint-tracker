import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import { useAuth } from './AuthContext';
import { apiRequest } from '../lib/api';
import {
  getComplaints,
  fileComplaint,
  updateComplaintStatus,
  assignStaff,
  advanceDay,
  resetDemoState,
  submitFeedbackRating,
  updateCategorySla as apiUpdateSla,
  getNotifications,
  markNotificationsRead,
} from '../lib/db';
import { useDbInspector } from './DbInspectorContext';

const ComplaintContext = createContext(null);

export function ComplaintProvider({ children }) {
  const { session, profile, role: authRole } = useAuth();
  const { setDemoDayOffset } = useDbInspector();

  const [complaints, setComplaints] = useState([]);
  const [totalCount, setTotalCount] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [categories, setCategories] = useState([]);
  const [departments, setDepartments] = useState([]);
  const [hostels, setHostels] = useState([]);
  const [staffMembers, setStaffMembers] = useState([]);
  const [notifications, setNotifications] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  const fetchSeqRef = useRef(0);
  const tokenRef = useRef(null);
  tokenRef.current = session?.token || null;

  const fetchLookups = useCallback(async () => {
    try {
      const data = await apiRequest('/lookups', 'GET', null, { silent: true });
      if (data.categories) setCategories(data.categories);
      if (data.departments) setDepartments(data.departments);
      if (data.hostels) setHostels(data.hostels);
      if (Array.isArray(data.staffMembers)) setStaffMembers(data.staffMembers);
      if (typeof data.demoDayOffset === 'number') setDemoDayOffset(data.demoDayOffset);
    } catch (e) {
      console.error('fetchLookups error:', e.message);
    }
  }, [setDemoDayOffset]);

  const fetchNotifications = useCallback(async () => {
    if (!tokenRef.current) {
      setNotifications([]);
      return;
    }
    try {
      const list = await getNotifications();
      setNotifications(list);
    } catch {
      // ignore transient poll failures
    }
  }, []);

  const markAllNotificationsRead = useCallback(async () => {
    if (!tokenRef.current) return;
    setNotifications((prev) => prev.map((n) => ({ ...n, is_read: true })));
    try {
      await markNotificationsRead();
    } catch {
      // ignore
    }
  }, []);

  const refreshComplaints = useCallback(async ({ silent = false, limit = 150, offset = 0, append = false } = {}) => {
    if (!tokenRef.current) {
      setComplaints([]);
      setTotalCount(0);
      setHasMore(false);
      return [];
    }

    const seq = ++fetchSeqRef.current;
    if (!silent) setLoading(true);
    setError(null);
    try {
      const res = await getComplaints({ limit, offset, silent });
      if (seq !== fetchSeqRef.current) return res.complaints || [];
      setComplaints((prev) => (append ? [...prev, ...(res.complaints || [])] : (res.complaints || [])));
      setTotalCount(res.totalCount ?? (res.complaints || []).length);
      setHasMore(Boolean(res.hasMore));
      if (typeof res.demoDayOffset === 'number') setDemoDayOffset(res.demoDayOffset);
      return res.complaints || [];
    } catch (e) {
      if (seq === fetchSeqRef.current && !silent) setError(e.message);
      return [];
    } finally {
      if (seq === fetchSeqRef.current && !silent) setLoading(false);
    }
  }, [setDemoDayOffset]);

  const loadMoreComplaints = useCallback(async () => {
    if (!hasMore || loading) return;
    await refreshComplaints({ silent: true, limit: 150, offset: complaints.length, append: true });
  }, [hasMore, loading, complaints.length, refreshComplaints]);

  // Initial public lookups + re-fetch authenticated staff lookups when session changes
  useEffect(() => {
    fetchLookups();
    if (session?.token) {
      refreshComplaints({ silent: false });
      fetchNotifications();
    } else {
      fetchSeqRef.current += 1;
      setComplaints([]);
      setTotalCount(0);
      setHasMore(false);
      setNotifications([]);
      setLoading(false);
    }
  }, [session?.token, authRole, fetchLookups, refreshComplaints, fetchNotifications]);

  // Multi-device real-time sync: poll silently every 20s + on window focus when signed in
  useEffect(() => {
    if (!session?.token) return undefined;

    const syncNow = () => {
      if (document.visibilityState === 'visible') {
        refreshComplaints({ silent: true });
        fetchNotifications();
      }
    };

    const timer = setInterval(syncNow, 20000);
    window.addEventListener('focus', syncNow);
    document.addEventListener('visibilitychange', syncNow);
    return () => {
      clearInterval(timer);
      window.removeEventListener('focus', syncNow);
      document.removeEventListener('visibilitychange', syncNow);
    };
  }, [session?.token, refreshComplaints, fetchNotifications]);

  const addComplaint = useCallback(async ({ categoryId, description, studentId }) => {
    setError(null);
    const result = await fileComplaint({
      description,
      categoryId,
      studentId: studentId || profile?.student_id || 1,
    });
    await Promise.all([refreshComplaints({ silent: true }), fetchNotifications()]);
    return result.complaint;
  }, [profile, refreshComplaints, fetchNotifications]);

  const updateStatus = useCallback(async (complaintId, newStatus, remarks = '') => {
    try {
      await updateComplaintStatus(complaintId, newStatus, remarks);
      await Promise.all([refreshComplaints({ silent: true }), fetchNotifications()]);
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  }, [refreshComplaints, fetchNotifications]);

  const assignStaffToTicket = useCallback(async (complaintId, staffId = null, mode = 'least-busy') => {
    const res = await assignStaff(complaintId, staffId, mode);
    await Promise.all([refreshComplaints({ silent: true }), fetchLookups(), fetchNotifications()]);
    return res;
  }, [refreshComplaints, fetchLookups, fetchNotifications]);

  const advanceDemoDay = useCallback(async () => {
    const res = await advanceDay();
    if (typeof res.demoDayOffset === 'number') setDemoDayOffset(res.demoDayOffset);
    await refreshComplaints({ silent: true });
    return res;
  }, [refreshComplaints, setDemoDayOffset]);

  const resetDemoData = useCallback(async () => {
    const res = await resetDemoState();
    setDemoDayOffset(0);
    await Promise.all([refreshComplaints({ silent: true }), fetchLookups()]);
    return res;
  }, [refreshComplaints, fetchLookups, setDemoDayOffset]);

  const submitFeedback = useCallback(async (complaintId, rating, comments) => {
    const res = await submitFeedbackRating(complaintId, rating, comments);
    await Promise.all([refreshComplaints({ silent: true }), fetchNotifications()]);
    return res;
  }, [refreshComplaints, fetchNotifications]);

  const updateCategorySla = useCallback(async (categoryId, newDays) => {
    const res = await apiUpdateSla(categoryId, newDays);
    setCategories((prev) =>
      prev.map((c) =>
        c.category_id === categoryId ? { ...c, sla_days: parseInt(newDays, 10) || c.sla_days } : c
      )
    );
    return res;
  }, []);

  const unreadCount = notifications.filter((n) => !n.is_read).length;

  return (
    <ComplaintContext.Provider
      value={{
        complaints,
        totalCount,
        hasMore,
        loadMoreComplaints,
        categories,
        departments,
        hostels,
        staffMembers,
        notifications,
        unreadCount,
        fetchNotifications,
        markAllNotificationsRead,
        workspaceRole: authRole || null,
        addComplaint,
        updateStatus,
        assignStaffToTicket,
        advanceDemoDay,
        resetDemoData,
        submitFeedback,
        updateCategorySla,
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
  const ctx = useContext(ComplaintContext);
  if (!ctx) throw new Error('useComplaints must be used within ComplaintProvider');
  return ctx;
}
