import React, { useState, useEffect } from 'react';
import { getAuditLog } from '../lib/db';
import { useToast } from '../context/ToastContext';

export default function AuditLogPage() {
  const { toast } = useToast();
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [filterText, setFilterText] = useState('');

  const loadLog = async () => {
    setLoading(true);
    try {
      const data = await getAuditLog();
      setRows(data);
    } catch (err) {
      toast.error(err.message || 'Failed to load audit log');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadLog();
  }, []);

  const filtered = rows.filter((r) => {
    if (!filterText.trim()) return true;
    const q = filterText.trim().toLowerCase();
    return (
      String(r.complaint_id).includes(q) ||
      (r.new_status || r.status || '').toLowerCase().includes(q) ||
      (r.changed_by || '').toLowerCase().includes(q) ||
      (r.note || '').toLowerCase().includes(q)
    );
  });

  return (
    <>
      <div className="ws-head" style={{ marginBottom: '18px' }}>
        <div>
          <span className="eyebrow">Audit log</span>
          <h2 className="title">Every change, written by a trigger</h2>
          <p className="lede">
            One row in <span className="mono">status_history</span> for each status transition. The application cannot skip it.
          </p>
        </div>

        <div className="row" style={{ alignItems: 'center' }}>
          <input
            className="edt"
            style={{ width: '210px' }}
            placeholder="Filter by #id, status, note..."
            value={filterText}
            onChange={(e) => setFilterText(e.target.value)}
          />
          <button type="button" className="btn sm" onClick={loadLog} disabled={loading}>
            {loading ? 'Refreshing...' : 'Refresh'}
          </button>
        </div>
      </div>

      <div className="panel tablewrap">
        <table className="log">
          <thead>
            <tr>
              <th>When</th>
              <th>Complaint</th>
              <th>From</th>
              <th>To</th>
              <th>Changed by</th>
              <th>Note</th>
            </tr>
          </thead>
          <tbody>
            {loading && rows.length === 0 ? (
              <tr>
                <td colSpan={6} style={{ color: 'var(--muted)', padding: '24px' }}>
                  Loading immutable status_history records from PostgreSQL...
                </td>
              </tr>
            ) : filtered.length === 0 ? (
              <tr>
                <td colSpan={6} style={{ color: 'var(--muted)', padding: '24px' }}>
                  No matching audit entries found.
                </td>
              </tr>
            ) : (
              filtered.map((r) => {
                const toStatus = r.new_status || r.status || 'Open';
                const whenText = r.changed_at
                  ? new Date(r.changed_at).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
                  : `#${r.history_num}`;
                return (
                  <tr key={`${r.complaint_id}-${r.history_num}`}>
                    <td className="mono" style={{ whiteSpace: 'nowrap', fontSize: '12px' }}>{whenText}</td>
                    <td className="mono" style={{ fontWeight: 500 }}>#{r.complaint_id}</td>
                    <td>{r.old_status || '—'}</td>
                    <td>
                      <span className="pill" data-s={toStatus}>{toStatus}</span>
                    </td>
                    <td className="by">{r.changed_by}</td>
                    <td>{r.note || '—'}</td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </>
  );
}
