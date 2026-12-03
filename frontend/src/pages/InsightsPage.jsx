import React, { useState, useEffect } from 'react';
import { getInsightsData, updateCategorySla } from '../lib/db';
import { useComplaints } from '../context/ComplaintContext';
import { useToast } from '../context/ToastContext';

export default function InsightsPage() {
  const { toggleStaffAvailability, staffMembers, complaints } = useComplaints();
  const { toast } = useToast();

  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [slaDrafts, setSlaDrafts] = useState({});
  const [savingCatId, setSavingCatId] = useState(null);

  const loadInsights = async () => {
    setLoading(true);
    try {
      const res = await getInsightsData();
      setData(res);
      const draft = {};
      (res.categories || []).forEach((c) => {
        draft[c.category_id] = c.sla_days;
      });
      setSlaDrafts(draft);
    } catch (err) {
      toast.error(err.message || 'Failed to load insights');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadInsights();
  }, []);

  const handleSaveSla = async (catId) => {
    setSavingCatId(catId);
    try {
      await updateCategorySla(catId, slaDrafts[catId]);
      toast.success('Updated category SLA turnaround limit in PostgreSQL');
      loadInsights();
    } catch (err) {
      toast.error(err.message || 'Database rejected invalid SLA days');
    } finally {
      setSavingCatId(null);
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
    link.setAttribute('download', 'campus-grievance-report.csv');
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    toast.success(`Exported ${rowsToExport.length} records to campus-grievance-report.csv`);
  };

  const metrics = data?.metrics || {};
  const hotspots = data?.hotspots || [];
  const workloads = data?.workloads || [];
  const categories = data?.categories || [];

  const availabilityMap = {};
  staffMembers.forEach((s) => {
    availabilityMap[s.staff_id] = s.isAvailable !== false;
  });

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
      <div className="ws-head" style={{ marginBottom: 0 }}>
        <div>
          <span className="eyebrow">Insights &amp; governance</span>
          <h2 className="title">Hotspots, workload &amp; SLA rules</h2>
          <p className="viewline">
            SELECT hostel_name, category_name, COUNT(*) FROM vw_hotspots GROUP BY hostel_name, category_name HAVING COUNT(*) &gt;= 3;
          </p>
        </div>

        <div className="row">
          <button type="button" className="btn sm" onClick={handleExportCsv}>
            Export CSV
          </button>
          <button type="button" className="btn sm" onClick={loadInsights} disabled={loading}>
            {loading ? 'Refreshing...' : 'Refresh analytics'}
          </button>
        </div>
      </div>

      {/* Success Measures Row */}
      <div className="stats" style={{ marginBottom: 0 }}>
        <div className="stat">
          <span className="tag">Total recorded</span>
          <b>{metrics.totalComplaints ?? '—'}</b>
        </div>
        <div className="stat">
          <span className="tag">Resolved within SLA</span>
          <b>{metrics.slaCompliancePct != null ? `${metrics.slaCompliancePct}%` : '—'}</b>
        </div>
        <div className="stat">
          <span className="tag">Avg resolution</span>
          <b>{metrics.avgResolutionHours != null ? `${metrics.avgResolutionHours} h` : '—'}</b>
        </div>
        <div className="stat">
          <span className="tag">Student rating avg</span>
          <b>{metrics.avgSatisfactionRating != null ? `${metrics.avgSatisfactionRating} ★` : '—'}</b>
        </div>
      </div>

      {/* Signature Feature #1: Hotspot Detection */}
      <section style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
        <div>
          <span className="eyebrow">Signature feature · vw_hotspots</span>
          <h3 style={{ font: '600 17px/1.3 var(--font-body)', marginTop: '4px' }}>
            Systemic Hotspot Detection (3+ complaints in same hostel &amp; category)
          </h3>
        </div>

        <div className="cards">
          {hotspots.length === 0 ? (
            <div className="panel" style={{ padding: '18px', color: 'var(--muted)' }}>
              {loading ? 'Scanning clusters...' : 'No systemic complaint clusters detected yet.'}
            </div>
          ) : (
            hotspots.map((h) => {
              const isCritical = h.total >= 3;
              return (
                <article key={`${h.hostel_name}-${h.category_name}`} className="card">
                  <div className="body" style={{ padding: '16px' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', marginBottom: '6px' }}>
                      <span className="pill" data-s={isCritical ? 'Escalated' : 'In-Progress'}>
                        {h.severity}
                      </span>
                      <span className="mono" style={{ fontSize: '12.5px', fontWeight: 600, whiteSpace: 'nowrap' }}>
                        {h.total} complaints
                      </span>
                    </div>
                    <h3>{h.hostel_name}</h3>
                    <span className="sub">{h.category_name} · SLA {h.sla_days}d</span>
                    <p className="desc">
                      {h.open_or_escalated} still active/escalated · {h.recent_14d} logged in last 14 days.
                    </p>
                  </div>
                </article>
              );
            })
          )}
        </div>
      </section>

      {/* Staff Workload & Duty Roster */}
      <section style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
        <div>
          <span className="eyebrow">View · v_staff_workload</span>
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
                <th>Total</th>
                <th>Shift</th>
              </tr>
            </thead>
            <tbody>
              {workloads.map((w) => {
                const isAvail = availabilityMap[w.staff_id] !== false;
                return (
                  <tr key={w.staff_id}>
                    <td className="mono">#{w.staff_id}</td>
                    <td style={{ fontWeight: 500 }}>{w.staff_name}</td>
                    <td>{w.designation}</td>
                    <td>{w.dept_name}</td>
                    <td className="mono">
                      <span className="pill" data-s={w.active_assignments > 0 ? 'Assigned' : 'Resolved'}>
                        {w.active_assignments} active
                      </span>
                    </td>
                    <td className="mono">{w.total_assignments}</td>
                    <td>
                      <button
                        type="button"
                        className="btn sm"
                        onClick={() => {
                          toggleStaffAvailability(w.staff_id);
                          toast.info(`${w.staff_name} marked ${isAvail ? 'Off-Duty' : 'On-Duty'}`);
                        }}
                      >
                        {isAvail ? 'On-Duty' : 'Off-Duty'}
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Category SLA Configuration (CHECK sla_days > 0) */}
      <section style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
        <div>
          <span className="eyebrow">Constraints · CHECK (sla_days &gt; 0)</span>
          <h3 style={{ font: '600 17px/1.3 var(--font-body)', marginTop: '4px' }}>
            SLA Thresholds per Category
          </h3>
        </div>

        <div className="panel tablewrap">
          <table className="log">
            <thead>
              <tr>
                <th>Category</th>
                <th>SLA target (days)</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {categories.map((cat) => (
                <tr key={cat.category_id}>
                  <td style={{ fontWeight: 500 }}>{cat.category_name}</td>
                  <td>
                    <input
                      type="number"
                      className="edt"
                      style={{ width: '90px' }}
                      value={slaDrafts[cat.category_id] ?? cat.sla_days}
                      onChange={(e) =>
                        setSlaDrafts((prev) => ({ ...prev, [cat.category_id]: e.target.value }))
                      }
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
      </section>
    </div>
  );
}
