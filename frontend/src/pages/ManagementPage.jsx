import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { getAdminDirectory, toggleStaffDutyStatus, updateCategorySla } from '../lib/db';

export default function ManagementPage() {
  const navigate = useNavigate();
  const { session, role, loading: authLoading } = useAuth();
  const { toast } = useToast();

  const [tab, setTab] = useState('staff'); // 'staff' | 'students' | 'org' | 'sla'
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [slaDrafts, setSlaDrafts] = useState({});
  const [savingCatId, setSavingCatId] = useState(null);
  const [togglingId, setTogglingId] = useState(null);

  const isAdmin = Boolean(session && role === 'Admin');

  const loadDirectory = async () => {
    if (!isAdmin) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const res = await getAdminDirectory();
      setData(res);
      const draft = {};
      (res.categories || []).forEach((c) => {
        draft[c.category_id] = c.sla_days;
      });
      setSlaDrafts(draft);
    } catch (err) {
      toast.error(err.message || 'Failed to load directory');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!authLoading) loadDirectory();
  }, [authLoading, session?.token, role]);

  if (authLoading) {
    return (
      <div className="panel" style={{ padding: '28px', maxWidth: '560px', margin: '24px auto' }}>
        <p style={{ color: 'var(--muted)' }}>Verifying administrator access...</p>
      </div>
    );
  }

  if (!session) {
    return (
      <div className="panel" style={{ padding: '28px', maxWidth: '560px', margin: '24px auto' }}>
        <span className="eyebrow">Authentication required</span>
        <h2 className="title" style={{ marginTop: '4px' }}>Admin sign in required</h2>
        <button type="button" className="btn primary" style={{ marginTop: '14px' }} onClick={() => navigate('/staff-login?role=admin')}>
          Admin Sign In →
        </button>
      </div>
    );
  }

  if (!isAdmin) {
    return (
      <div className="panel" style={{ padding: '28px', maxWidth: '560px', margin: '24px auto' }}>
        <span className="eyebrow">Access restricted</span>
        <h2 className="title" style={{ marginTop: '4px' }}>Central Admin only</h2>
        <p className="lede" style={{ marginTop: '8px' }}>
          User directory, staff duty management, hostel configuration, and SLA rules are restricted to Administrators.
        </p>
        <button type="button" className="btn primary" style={{ marginTop: '14px' }} onClick={() => navigate('/workspace?view=dashboard')}>
          ← Back to Dashboard
        </button>
      </div>
    );
  }

  const handleToggleDuty = async (staff) => {
    setTogglingId(staff.staff_id);
    try {
      const res = await toggleStaffDutyStatus(staff.staff_id, !staff.is_available);
      toast.success(res.message);
      await loadDirectory();
    } catch (err) {
      toast.error(err.message || 'Failed to update duty status');
    } finally {
      setTogglingId(null);
    }
  };

  const handleSaveSla = async (catId) => {
    setSavingCatId(catId);
    try {
      await updateCategorySla(catId, slaDrafts[catId]);
      toast.success('Category SLA deadline updated.');
      await loadDirectory();
    } catch (err) {
      toast.error(err.message || 'SLA days must be between 1 and 60.');
    } finally {
      setSavingCatId(null);
    }
  };

  const students = data?.students || [];
  const staff = data?.staff || [];
  const hostels = data?.hostels || [];
  const departments = data?.departments || [];
  const categories = data?.categories || [];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      <div className="ws-head" style={{ marginBottom: 0 }}>
        <div>
          <span className="eyebrow">Administration · Directory &amp; configuration</span>
          <h2 className="title">Campus management</h2>
          <p className="lede">
            Manage users, staff On-Duty / Off-Duty availability, hostels, departments, and category SLA deadlines.
          </p>
        </div>

        <div className="roles" role="tablist" aria-label="Management section">
          <button type="button" aria-pressed={tab === 'staff'} onClick={() => setTab('staff')}>
            Staff Roster ({staff.length})
          </button>
          <button type="button" aria-pressed={tab === 'students'} onClick={() => setTab('students')}>
            Students ({students.length})
          </button>
          <button type="button" aria-pressed={tab === 'org'} onClick={() => setTab('org')}>
            Hostels &amp; Depts
          </button>
          <button type="button" aria-pressed={tab === 'sla'} onClick={() => setTab('sla')}>
            Categories &amp; SLA
          </button>
        </div>
      </div>

      {tab === 'staff' && (
        <div className="panel tablewrap">
          <table className="log">
            <thead>
              <tr>
                <th>ID</th>
                <th>Name</th>
                <th>Role / Designation</th>
                <th>Department</th>
                <th>Active Load</th>
                <th>Duty Status (Admin Control)</th>
              </tr>
            </thead>
            <tbody>
              {loading && staff.length === 0 ? (
                <tr><td colSpan={6} style={{ padding: '20px', color: 'var(--muted)' }}>Loading staff roster...</td></tr>
              ) : (
                staff.map((st) => (
                  <tr key={st.staff_id}>
                    <td className="mono">#{st.staff_id}</td>
                    <td style={{ fontWeight: 500 }}>{st.first_name} {st.last_name}</td>
                    <td>{st.designation}</td>
                    <td>{st.department?.dept_name || '—'}</td>
                    <td className="mono">{st.active_assignments} active</td>
                    <td>
                      <button
                        type="button"
                        className={`btn sm ${st.is_available ? '' : 'primary'}`}
                        disabled={togglingId === st.staff_id}
                        onClick={() => handleToggleDuty(st)}
                      >
                        {st.is_available ? 'On-Duty · Set Off-Duty' : 'Off-Duty · Set On-Duty'}
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'students' && (
        <div className="panel tablewrap">
          <table className="log">
            <thead>
              <tr>
                <th>ID</th>
                <th>Name</th>
                <th>Email</th>
                <th>Hostel</th>
                <th>Room</th>
                <th>Filed / Resolved</th>
              </tr>
            </thead>
            <tbody>
              {students.map((s) => (
                <tr key={s.student_id}>
                  <td className="mono">#{s.student_id}</td>
                  <td style={{ fontWeight: 500 }}>{s.first_name} {s.last_name}</td>
                  <td className="by">{s.email}</td>
                  <td>{s.hostel_name}</td>
                  <td className="mono">{s.room_no}</td>
                  <td className="mono">{s.total_complaints_filed} filed · {s.resolved_count} resolved</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'org' && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(290px, 1fr))', gap: '16px' }}>
          <div className="panel tablewrap">
            <div className="panel-h"><span className="tag">Hostels ({hostels.length})</span></div>
            <table className="log" style={{ minWidth: '340px' }}>
              <thead><tr><th>ID</th><th>Hostel</th><th>Assigned Warden</th></tr></thead>
              <tbody>
                {hostels.map((h) => (
                  <tr key={h.hostel_id}>
                    <td className="mono">#{h.hostel_id}</td>
                    <td style={{ fontWeight: 500 }}>{h.hostel_name}</td>
                    <td>{h.warden_name}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="panel tablewrap">
            <div className="panel-h"><span className="tag">Departments ({departments.length})</span></div>
            <table className="log" style={{ minWidth: '340px' }}>
              <thead><tr><th>ID</th><th>Department</th><th>Department Head</th></tr></thead>
              <tbody>
                {departments.map((d) => (
                  <tr key={d.dept_id}>
                    <td className="mono">#{d.dept_id}</td>
                    <td style={{ fontWeight: 500 }}>{d.dept_name}</td>
                    <td>{d.dept_head}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'sla' && (
        <div className="panel tablewrap">
          <table className="log">
            <thead>
              <tr>
                <th>ID</th>
                <th>Category</th>
                <th>Department</th>
                <th>SLA target (days)</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {categories.map((cat) => (
                <tr key={cat.category_id}>
                  <td className="mono">#{cat.category_id}</td>
                  <td style={{ fontWeight: 500 }}>{cat.category_name}</td>
                  <td>{cat.department?.dept_name || '—'}</td>
                  <td>
                    <input
                      type="number"
                      min={1}
                      max={60}
                      className="edt"
                      style={{ width: '90px' }}
                      value={slaDrafts[cat.category_id] ?? cat.sla_days}
                      onChange={(e) => setSlaDrafts((prev) => ({ ...prev, [cat.category_id]: e.target.value }))}
                    />
                  </td>
                  <td>
                    <button
                      type="button"
                      className="btn sm"
                      disabled={savingCatId === cat.category_id}
                      onClick={() => handleSaveSla(cat.category_id)}
                    >
                      {savingCatId === cat.category_id ? 'Saving...' : 'Update SLA'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
