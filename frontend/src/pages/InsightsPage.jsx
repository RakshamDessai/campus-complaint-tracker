import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { getInsightsData, getAnalyticsMatrices, updateCategorySla, toggleStaffDutyStatus } from '../lib/db';
import { useComplaints } from '../context/ComplaintContext';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import {
  StatusDistributionChart,
  MonthlyTrendChart,
  DepartmentSlaChart,
  ComparisonHeatmap,
} from '../components/charts/AnalyticsCharts';

export default function InsightsPage() {
  const navigate = useNavigate();
  const { complaints } = useComplaints();
  const { session, role, profile, loading: authLoading } = useAuth();
  const { toast } = useToast();

  const [data, setData] = useState(null);
  const [matrices, setMatrices] = useState(null);
  const [loading, setLoading] = useState(true);
  const [slaDrafts, setSlaDrafts] = useState({});
  const [savingCatId, setSavingCatId] = useState(null);
  const [togglingStaffId, setTogglingStaffId] = useState(null);

  const isAuthorized = Boolean(session && (role === 'Warden' || role === 'Admin'));
  const isAdmin = role === 'Admin';

  const loadInsights = async () => {
    if (!isAuthorized) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const [res, mat] = await Promise.all([getInsightsData(), getAnalyticsMatrices()]);
      setData(res);
      setMatrices(mat);
      const draft = {};
      (res.categories || []).forEach((c) => {
        draft[c.category_id] = c.sla_days;
      });
      setSlaDrafts(draft);
    } catch (err) {
      toast.error(err.message || 'Failed to load analytics');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!authLoading) {
      loadInsights();
    }
  }, [authLoading, session?.token, role]);

  if (authLoading) {
    return (
      <div className="panel" style={{ padding: '28px', maxWidth: '560px', margin: '24px auto' }}>
        <p style={{ color: 'var(--muted)' }}>Verifying portal permissions...</p>
      </div>
    );
  }

  if (!session) {
    return (
      <div className="panel" style={{ padding: '28px', maxWidth: '560px', margin: '24px auto' }}>
        <span className="eyebrow">Authentication required</span>
        <h2 className="title" style={{ marginTop: '4px' }}>Sign in to view analytics</h2>
        <p className="lede" style={{ marginTop: '8px' }}>
          Hotspots, staff workloads, heatmaps, CSV exports, and SLA settings are available to Hostel Wardens and Campus Administrators.
        </p>
        <div className="row" style={{ marginTop: '16px' }}>
          <button type="button" className="btn primary" onClick={() => navigate('/staff-login')}>
            Sign in →
          </button>
        </div>
      </div>
    );
  }

  if (!isAuthorized) {
    return (
      <div className="panel" style={{ padding: '28px', maxWidth: '560px', margin: '24px auto' }}>
        <span className="eyebrow">Access restricted</span>
        <h2 className="title" style={{ marginTop: '4px' }}>Warden &amp; Admin access only</h2>
        <p className="lede" style={{ marginTop: '8px' }}>
          Campus-wide analytics, heatmaps, CSV exports, and SLA rules are restricted to Wardens and Administrators.
        </p>
        <div className="row" style={{ marginTop: '16px' }}>
          <button type="button" className="btn primary" onClick={() => navigate('/workspace?view=dashboard')}>
            ← Back to dashboard
          </button>
        </div>
      </div>
    );
  }

  const handleSaveSla = async (catId) => {
    if (!isAdmin) return;
    setSavingCatId(catId);
    try {
      await updateCategorySla(catId, slaDrafts[catId]);
      toast.success('Updated category SLA deadline.');
      loadInsights();
    } catch (err) {
      toast.error(err.message || 'SLA days must be between 1 and 60.');
    } finally {
      setSavingCatId(null);
    }
  };

  const handleToggleDuty = async (staffId, currentAvail) => {
    if (!isAdmin) return;
    setTogglingStaffId(staffId);
    try {
      const res = await toggleStaffDutyStatus(staffId, !currentAvail);
      toast.success(res.message);
      loadInsights();
    } catch (err) {
      toast.error(err.message || 'Failed to update duty status');
    } finally {
      setTogglingStaffId(null);
    }
  };

  const handleExportCsv = () => {
    const rowsToExport = complaints || [];
    const headers = ['Complaint ID', 'Description', 'Category', 'Department', 'Status', 'Student', 'Hostel', 'Room', 'Assigned Staff', 'Created At'];
    const csvRows = rowsToExport.map((c) => [
      c.complaint_id ?? '',
      `"${(c.description || '').replace(/"/g, '""')}"`,
      `"${(c.category_name || '').replace(/"/g, '""')}"`,
      `"${(c.handling_department || '').replace(/"/g, '""')}"`,
      c.status || '',
      `"${(c.student_name || '').replace(/"/g, '""')}"`,
      `"${(c.hostel_name || '').replace(/"/g, '""')}"`,
      `"${(c.room_no || '').replace(/"/g, '""')}"`,
      `"${(c.assigned_staff || 'Unassigned').replace(/"/g, '""')}"`,
      c.created_at || '',
    ].join(','));
    const csvContent = [headers.join(','), ...csvRows].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `grievance-report-${role.toLowerCase()}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    toast.success(`Exported ${rowsToExport.length} records to CSV.`);
  };

  const metrics = data?.metrics || {};
  const hotspots = data?.hotspots || [];
  const workloads = data?.workloads || [];
  const categories = data?.categories || [];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
      <div className="ws-head" style={{ marginBottom: 0 }}>
        <div>
          <span className="eyebrow">
            Analytics · {role === 'Warden' ? (profile?.hostel_name || 'Your hostel') : 'All hostels'}
          </span>
          <h2 className="title">Hotspots, heatmaps &amp; SLA targets</h2>
          <p className="lede">
            Graphical summary, hostel &amp; staff comparison matrices, and category SLA deadlines.
          </p>
        </div>

        <div className="row">
          <button type="button" className="btn sm" onClick={handleExportCsv}>
            Export CSV ({complaints.length})
          </button>
          <button type="button" className="btn sm" onClick={loadInsights} disabled={loading}>
            {loading ? 'Refreshing...' : 'Refresh analytics'}
          </button>
        </div>
      </div>

      {/* KPI Metrics Row */}
      <div className="stats" style={{ marginBottom: 0 }}>
        <div className="stat"><span className="tag">Total recorded</span><b>{metrics.totalComplaints ?? '—'}</b></div>
        <div className="stat"><span className="tag">Resolved within SLA</span><b>{metrics.slaCompliancePct != null ? `${metrics.slaCompliancePct}%` : '—'}</b></div>
        <div className="stat"><span className="tag">Avg resolution</span><b>{metrics.avgResolutionHours != null ? `${metrics.avgResolutionHours} h` : '—'}</b></div>
        <div className="stat"><span className="tag">Student rating avg</span><b>{metrics.avgSatisfactionRating != null ? `${metrics.avgSatisfactionRating} ★` : '—'}</b></div>
      </div>

      {/* Visual Charts Grid */}
      {matrices && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '16px' }}>
          <div className="panel" style={{ padding: '18px' }}>
            <span className="eyebrow">Status breakdown</span>
            <h3 style={{ font: '600 16px/1.3 var(--font-body)', margin: '4px 0 12px' }}>Complaints by lifecycle stage</h3>
            <StatusDistributionChart items={matrices.statusCounts || []} />
          </div>

          <div className="panel" style={{ padding: '18px' }}>
            <span className="eyebrow">Timeline</span>
            <h3 style={{ font: '600 16px/1.3 var(--font-body)', margin: '4px 0 12px' }}>Monthly complaint trend</h3>
            <MonthlyTrendChart items={matrices.monthlyTrend || []} />
          </div>

          <div className="panel" style={{ padding: '18px' }}>
            <span className="eyebrow">SLA deadlines</span>
            <h3 style={{ font: '600 16px/1.3 var(--font-body)', margin: '4px 0 12px' }}>Compliance by department</h3>
            <DepartmentSlaChart items={matrices.slaByDept || []} />
          </div>
        </div>
      )}

      {/* Interactive Comparison Heatmap (Click cell to drill down) */}
      {matrices?.hostelCategoryMatrix && (
        <section style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
          <div>
            <span className="eyebrow">Interactive comparison matrix · click any count to filter</span>
            <h3 style={{ font: '600 17px/1.3 var(--font-body)', marginTop: '4px' }}>
              Hostel × Category Comparison Heatmap
            </h3>
          </div>
          <div className="panel" style={{ padding: '10px' }}>
            <ComparisonHeatmap
              rows={matrices.hostelCategoryMatrix}
              cols={matrices.catCols || []}
              onCellClick={(hName, cName) => {
                navigate(`/workspace?hostel=${encodeURIComponent(hName)}&category=${encodeURIComponent(cName)}`);
              }}
            />
          </div>
        </section>
      )}

      {/* Staff Comparison Matrix */}
      {matrices?.staffComparisonMatrix && (
        <section style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
          <div>
            <span className="eyebrow">User comparison matrix</span>
            <h3 style={{ font: '600 17px/1.3 var(--font-body)', marginTop: '4px' }}>
              Staff Workload Comparison Heatmap
            </h3>
          </div>
          <div className="panel" style={{ padding: '10px' }}>
            <ComparisonHeatmap
              rows={matrices.staffComparisonMatrix}
              cols={['Assigned/Prog', 'Hostel Active', 'Total Handled']}
            />
          </div>
        </section>
      )}

      {/* Hotspot Detection */}
      <section style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
        <div>
          <span className="eyebrow">Recurring issues</span>
          <h3 style={{ font: '600 17px/1.3 var(--font-body)', marginTop: '4px' }}>
            Hostel &amp; Category Hotspots (3+ tickets)
          </h3>
        </div>

        <div className="cards">
          {hotspots.length === 0 ? (
            <div className="panel" style={{ padding: '18px', color: 'var(--muted)' }}>
              {loading ? 'Scanning clusters...' : 'No recurring complaint clusters detected yet.'}
            </div>
          ) : (
            hotspots.map((h) => {
              const isCritical = h.total >= 3;
              return (
                <article key={`${h.hostel_name}-${h.category_name}`} className="card">
                  <div className="body" style={{ padding: '16px' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', marginBottom: '6px' }}>
                      <span className="pill" data-s={isCritical ? 'Escalated' : 'In-Progress'}>{h.severity}</span>
                      <span className="mono" style={{ fontSize: '12.5px', fontWeight: 600, whiteSpace: 'nowrap' }}>{h.total} complaints</span>
                    </div>
                    <h3>{h.hostel_name}</h3>
                    <span className="sub">{h.category_name} · SLA {h.sla_days}d</span>
                    <p className="desc">{h.open_or_escalated} still active/escalated · {h.recent_14d} logged in last 14 days.</p>
                  </div>
                </article>
              );
            })
          )}
        </div>
      </section>

      {/* Staff Workload & Duty Status */}
      <section style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
        <div>
          <span className="eyebrow">Technicians &amp; wardens {isAdmin ? '· Admin duty control' : '· Read-only for Wardens'}</span>
          <h3 style={{ font: '600 17px/1.3 var(--font-body)', marginTop: '4px' }}>
            Staff Workload &amp; Roster
          </h3>
        </div>

        <div className="panel tablewrap">
          <table className="log">
            <thead>
              <tr>
                <th>ID</th>
                <th>Name</th>
                <th>Designation</th>
                <th>Department</th>
                <th>Active load</th>
                <th>Total handled</th>
                <th>Duty Status</th>
              </tr>
            </thead>
            <tbody>
              {workloads.map((w) => {
                const activeCount = w.active_assignments ?? 0;
                const matchMat = (matrices?.staffComparisonMatrix || []).find((m) => m.staff_id === w.staff_id);
                const avail = matchMat ? matchMat.is_available : true;
                return (
                  <tr key={w.staff_id}>
                    <td className="mono">#{w.staff_id}</td>
                    <td style={{ fontWeight: 500 }}>{w.staff_name}</td>
                    <td>{w.designation}</td>
                    <td>{w.dept_name}</td>
                    <td className="mono">
                      <span className="pill" data-s={activeCount > 0 ? 'Assigned' : 'Resolved'}>{activeCount} active</span>
                    </td>
                    <td className="mono">{w.total_assignments}</td>
                    <td>
                      {isAdmin ? (
                        <button
                          type="button"
                          className="btn sm"
                          disabled={togglingStaffId === w.staff_id}
                          onClick={() => handleToggleDuty(w.staff_id, avail)}
                        >
                          {avail ? 'On-Duty' : 'Off-Duty'}
                        </button>
                      ) : (
                        <span className="pill" data-s={avail ? 'Resolved' : 'Escalated'}>
                          {avail ? 'On-Duty' : 'Off-Duty'}
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Category SLA Configuration */}
      <section style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
        <div>
          <span className="eyebrow">Resolution targets {isAdmin ? '· Admin editable' : '· Read-only for Wardens'}</span>
          <h3 style={{ font: '600 17px/1.3 var(--font-body)', marginTop: '4px' }}>
            SLA Deadlines per Category
          </h3>
        </div>

        <div className="panel tablewrap">
          <table className="log">
            <thead>
              <tr>
                <th>Category</th>
                <th>SLA target (days)</th>
                {isAdmin && <th>Action</th>}
              </tr>
            </thead>
            <tbody>
              {categories.map((cat) => (
                <tr key={cat.category_id}>
                  <td style={{ fontWeight: 500 }}>{cat.category_name}</td>
                  <td>
                    {isAdmin ? (
                      <input
                        type="number"
                        min={1}
                        max={60}
                        className="edt"
                        style={{ width: '90px' }}
                        value={slaDrafts[cat.category_id] ?? cat.sla_days}
                        onChange={(e) => setSlaDrafts((prev) => ({ ...prev, [cat.category_id]: e.target.value }))}
                      />
                    ) : (
                      <span className="mono">{cat.sla_days} day(s)</span>
                    )}
                  </td>
                  {isAdmin && (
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
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
