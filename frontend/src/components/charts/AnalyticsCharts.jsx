import React from 'react';

const BAR_COLORS = {
  Open: 'var(--st-open)',
  Assigned: 'var(--st-assigned)',
  'In-Progress': 'var(--st-prog)',
  Resolved: 'var(--st-res)',
  Escalated: 'var(--st-esc)',
};

export function StatusDistributionChart({ items = [] }) {
  const maxVal = Math.max(1, ...items.map((d) => d.count || 0));

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
      {items.map((item) => {
        const count = item.count || 0;
        const pct = Math.round((count / maxVal) * 100);
        return (
          <div key={item.label} style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12.5px' }}>
              <span style={{ fontWeight: 500 }}>{item.label}</span>
              <span className="mono" style={{ color: 'var(--muted)' }}>{count}</span>
            </div>
            <div className="bar" style={{ height: '10px' }}>
              <i
                style={{
                  width: `${count === 0 ? 0 : Math.max(4, pct)}%`,
                  background: BAR_COLORS[item.label] || 'var(--link)',
                }}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function MonthlyTrendChart({ items = [] }) {
  if (!items || items.length === 0) {
    return <p style={{ fontSize: '13px', color: 'var(--muted)' }}>Not enough historical months yet.</p>;
  }
  const maxVal = Math.max(1, ...items.map((d) => d.count || 0));

  return (
    <div style={{ display: 'flex', alignItems: 'flex-end', gap: '12px', height: '132px', paddingTop: '14px' }}>
      {items.map((m) => {
        const h = Math.max(10, Math.round(((m.count || 0) / maxVal) * 86));
        return (
          <div
            key={m.label}
            style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '6px' }}
            title={`${m.label}: ${m.count} complaint(s)`}
          >
            <span className="mono" style={{ fontSize: '11px', fontWeight: 600 }}>{m.count}</span>
            <div
              style={{
                width: '100%',
                maxWidth: '42px',
                height: `${h}px`,
                borderRadius: '6px 6px 2px 2px',
                background: 'var(--accent)',
                opacity: 0.85,
              }}
            />
            <span className="mono" style={{ fontSize: '10.5px', color: 'var(--muted)' }}>
              {m.label.slice(2)}
            </span>
          </div>
        );
      })}
    </div>
  );
}

export function DepartmentSlaChart({ items = [] }) {
  if (!items || items.length === 0) {
    return <p style={{ fontSize: '13px', color: 'var(--muted)' }}>No department data available.</p>;
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
      {items.map((d) => {
        const pct = d.compliancePct ?? 100;
        const barColor = pct >= 85 ? 'var(--ok)' : pct >= 60 ? 'var(--warn)' : 'var(--crit)';
        return (
          <div key={d.department} style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12.5px', gap: '8px' }}>
              <span style={{ fontWeight: 500 }}>{d.department}</span>
              <span className="mono" style={{ fontSize: '11.5px', color: 'var(--muted)' }}>
                {pct}% on-time ({d.resolved}/{d.total})
              </span>
            </div>
            <div className="bar">
              <i style={{ width: `${pct}%`, background: barColor }} />
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function ComparisonHeatmap({ rows = [], cols = [], onCellClick, emptyText = 'No matrix data.' }) {
  if (!rows || rows.length === 0 || !cols || cols.length === 0) {
    return <p style={{ fontSize: '13px', color: 'var(--muted)', padding: '12px' }}>{emptyText}</p>;
  }

  const allCounts = rows.flatMap((r) => (r.cells || []).map((c) => c.count || 0));
  const maxVal = Math.max(1, ...allCounts);

  const cellStyle = (count, active = 0) => {
    if (!count) {
      return {
        background: 'var(--surface2)',
        color: 'var(--muted)',
      };
    }
    const ratio = count / maxVal;
    if (active >= 3 || ratio >= 0.7) {
      return { background: 'var(--st-esc-bg)', color: 'var(--st-esc)', fontWeight: 700 };
    }
    if (ratio >= 0.35) {
      return { background: 'var(--st-prog-bg)', color: 'var(--st-prog)', fontWeight: 600 };
    }
    return { background: 'var(--st-assigned-bg)', color: 'var(--st-assigned)', fontWeight: 500 };
  };

  return (
    <div className="tablewrap">
      <table className="log heatmap-table">
        <thead>
          <tr>
            <th>Row / Group</th>
            {cols.map((col) => (
              <th key={col} style={{ textAlign: 'center', fontSize: '10.5px' }}>{col}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.row}>
              <td style={{ fontWeight: 500, whiteSpace: 'nowrap' }}>
                {r.row}
                {typeof r.is_available === 'boolean' && (
                  <span
                    className="pill"
                    data-s={r.is_available ? 'Resolved' : 'Escalated'}
                    style={{ marginLeft: '8px', fontSize: '10px', padding: '2px 6px' }}
                  >
                    {r.is_available ? 'On-Duty' : 'Off-Duty'}
                  </span>
                )}
              </td>
              {(r.cells || []).map((cell) => {
                const clickable = typeof onCellClick === 'function' && cell.count > 0;
                return (
                  <td key={cell.col} style={{ textAlign: 'center', padding: '6px' }}>
                    <button
                      type="button"
                      disabled={!clickable}
                      onClick={() => clickable && onCellClick(r.row, cell.col)}
                      title={
                        cell.count > 0
                          ? `${r.row} · ${cell.col}: ${cell.count} ticket(s)${clickable ? ' (click to filter)' : ''}`
                          : `${r.row} · ${cell.col}: 0`
                      }
                      className="mono"
                      style={{
                        ...cellStyle(cell.count, cell.active),
                        width: '100%',
                        minWidth: '42px',
                        padding: '6px 8px',
                        borderRadius: '6px',
                        border: '1px solid var(--line)',
                        fontSize: '12px',
                        cursor: clickable ? 'pointer' : 'default',
                      }}
                    >
                      {cell.count}
                    </button>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
