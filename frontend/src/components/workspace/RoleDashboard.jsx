import React, { useState, useEffect } from 'react';
import { getAnalyticsMatrices } from '../../lib/db';
import {
  StatusDistributionChart,
  MonthlyTrendChart,
  DepartmentSlaChart,
  ComparisonHeatmap,
} from '../charts/AnalyticsCharts';

export default function RoleDashboard({
  role,
  complaints = [],
  onOpenQueue,
  onSelectComplaint,
  onOpenNewComplaint,
  onFilterHeatmap,
}) {
  const [matrices, setMatrices] = useState(null);

  useEffect(() => {
    if (role && role !== 'Student') {
      getAnalyticsMatrices().then(setMatrices).catch(() => {});
    }
  }, [role, complaints.length]);

  const total = complaints.length;
  const open = complaints.filter((c) => c.status === 'Open').length;
  const assigned = complaints.filter((c) => c.status === 'Assigned').length;
  const inProg = complaints.filter((c) => c.status === 'In-Progress').length;
  const resolved = complaints.filter((c) => c.status === 'Resolved').length;
  const escalated = complaints.filter((c) => c.status === 'Escalated').length;
  const overdue = complaints.filter((c) => c.status !== 'Resolved' && c.is_overdue).length;

  const statusItems = [
    { label: 'Open', count: open },
    { label: 'Assigned', count: assigned },
    { label: 'In-Progress', count: inProg },
    { label: 'Resolved', count: resolved },
    { label: 'Escalated', count: escalated },
  ];

  const recent = [...complaints]
    .sort((a, b) => (b.complaint_id || 0) - (a.complaint_id || 0))
    .slice(0, 5);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
      {/* Role Summary KPIs */}
      <div className="stats" style={{ marginBottom: 0 }}>
        <div className="stat"><span className="tag">Total tickets</span><b>{total}</b></div>
        {role === 'Student' ? (
          <>
            <div className="stat"><span className="tag">Open</span><b>{open}</b></div>
            <div className="stat"><span className="tag">Assigned / In-Prog</span><b>{assigned + inProg}</b></div>
            <div className="stat"><span className="tag">Resolved</span><b>{resolved}</b></div>
          </>
        ) : (
          <>
            <div className="stat"><span className="tag">Pending / Assigned</span><b>{open + assigned}</b></div>
            <div className="stat"><span className="tag">In-Progress</span><b>{inProg}</b></div>
            <div className="stat"><span className="tag">Resolved</span><b>{resolved}</b></div>
            <div className="stat"><span className="tag">Overdue / Escalated</span><b>{Math.max(overdue, escalated)}</b></div>
          </>
        )}
      </div>

      {/* Role Action Strip */}
      <div className="row" style={{ alignItems: 'center' }}>
        {role === 'Student' && onOpenNewComplaint && (
          <button type="button" className="btn primary sm" onClick={onOpenNewComplaint}>
            + File campus complaint
          </button>
        )}
        <button type="button" className="btn sm" onClick={onOpenQueue}>
          {role === 'Student' ? 'Open My Complaints →' : role === 'Staff' ? 'Open My Work Queue →' : 'Manage Tickets Queue →'}
        </button>
      </div>

      {/* Visualizations Grid */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(290px, 1fr))', gap: '16px' }}>
        <div className="panel" style={{ padding: '18px' }}>
          <span className="eyebrow">Distribution</span>
          <h3 style={{ font: '600 16px/1.3 var(--font-body)', margin: '4px 0 12px' }}>
            Complaint status summary
          </h3>
          <StatusDistributionChart items={statusItems} />
        </div>

        {(role === 'Warden' || role === 'Admin') && (
          <div className="panel" style={{ padding: '18px' }}>
            <span className="eyebrow">Volume trend</span>
            <h3 style={{ font: '600 16px/1.3 var(--font-body)', margin: '4px 0 12px' }}>
              Monthly complaint trend
            </h3>
            <MonthlyTrendChart items={matrices?.monthlyTrend || []} />
          </div>
        )}

        {(role === 'Warden' || role === 'Admin') && (
          <div className="panel" style={{ padding: '18px' }}>
            <span className="eyebrow">SLA deadlines</span>
            <h3 style={{ font: '600 16px/1.3 var(--font-body)', margin: '4px 0 12px' }}>
              Department SLA compliance
            </h3>
            <DepartmentSlaChart items={matrices?.slaByDept || []} />
          </div>
        )}
      </div>

      {/* Staff Department Workload Comparison Matrix */}
      {role === 'Staff' && matrices?.deptWorkloadMatrix && (
        <div className="panel" style={{ padding: '18px' }}>
          <span className="eyebrow">Team workload · {matrices.deptName}</span>
          <h3 style={{ font: '600 16px/1.3 var(--font-body)', margin: '4px 0 12px' }}>
            Department staff workload comparison
          </h3>
          <ComparisonHeatmap
            rows={matrices.deptWorkloadMatrix.map((s) => ({
              row: s.name,
              is_available: s.is_available,
              cells: [
                { col: 'Active Load', count: s.active, active: s.active },
                { col: 'Total Assigned', count: s.total, active: 0 },
              ],
            }))}
            cols={['Active Load', 'Total Assigned']}
          />
        </div>
      )}

      {/* Warden & Admin Clickable Comparison Heatmaps */}
      {(role === 'Warden' || role === 'Admin') && matrices?.hostelCategoryMatrix && (
        <div className="panel" style={{ padding: '18px' }}>
          <span className="eyebrow">Interactive heatmap · click any cell to filter tickets</span>
          <h3 style={{ font: '600 16px/1.3 var(--font-body)', margin: '4px 0 12px' }}>
            Hostel × Category comparison matrix
          </h3>
          <ComparisonHeatmap
            rows={matrices.hostelCategoryMatrix}
            cols={matrices.catCols || []}
            onCellClick={(hostelName, catName) => onFilterHeatmap?.(hostelName, catName)}
          />
        </div>
      )}

      {/* Admin Staff Workload Comparison Heatmap */}
      {role === 'Admin' && matrices?.staffComparisonMatrix && (
        <div className="panel" style={{ padding: '18px' }}>
          <span className="eyebrow">User comparison matrix</span>
          <h3 style={{ font: '600 16px/1.3 var(--font-body)', margin: '4px 0 12px' }}>
            Technician workload &amp; duty comparison
          </h3>
          <ComparisonHeatmap
            rows={matrices.staffComparisonMatrix}
            cols={['Assigned/Prog', 'Hostel Active', 'Total Handled']}
          />
        </div>
      )}

      {/* Recent Complaints Table */}
      <div className="panel tablewrap">
        <div className="panel-h">
          <span className="tag">Recent activity ({recent.length})</span>
          <button type="button" className="btn ghost sm" onClick={onOpenQueue}>
            View all →
          </button>
        </div>
        <table className="log">
          <thead>
            <tr>
              <th>ID</th>
              <th>Issue</th>
              <th>Category</th>
              <th>SLA Target</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {recent.length === 0 ? (
              <tr>
                <td colSpan={5} style={{ padding: '18px', color: 'var(--muted)' }}>No tickets in this portal yet.</td>
              </tr>
            ) : (
              recent.map((c) => (
                <tr
                  key={c.complaint_id}
                  style={{ cursor: 'pointer' }}
                  onClick={() => onSelectComplaint(c.complaint_id)}
                >
                  <td className="mono">#{c.complaint_id}</td>
                  <td style={{ fontWeight: 500 }}>{c.cleanText || c.description}</td>
                  <td>{c.category_name}</td>
                  <td className="mono">{c.sla_days}d</td>
                  <td><span className="pill" data-s={c.status}>{c.status}</span></td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
