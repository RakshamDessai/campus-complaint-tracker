import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { getAuditLog } from '../lib/db';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';

export default function AuditLogPage() {
  const navigate = useNavigate();
  const { session, role, profile, loading: authLoading } = useAuth();
  const { toast } = useToast();
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [filterText, setFilterText] = useState('');

  const isAuthorized = Boolean(session && (role === 'Warden' || role === 'Admin'));

  const loadLog = async () => {
    if (!isAuthorized) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const data = await getAuditLog();
      setRows(data);
    } catch (err) {
      toast.error(err.message || 'Failed to load activity log');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!authLoading) {
      loadLog();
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
        <h2 className="title" style={{ marginTop: '4px' }}>Sign in to view activity log</h2>
        <p className="lede" style={{ marginTop: '8px' }}>
          Complaint activity history is restricted to authorized Hostel Wardens and Campus Administrators.
        </p>
        <div className="row" style={{ marginTop: '16px' }}>
          <button type="button" className="btn primary" onClick={() => navigate('/login')}>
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
          Campus-wide activity logs contain other residents&apos; details. You can view full status timelines for your own tickets directly inside your Complaints view.
        </p>
        <div className="row" style={{ marginTop: '16px' }}>
          <button type="button" className="btn primary" onClick={() => navigate('/workspace')}>
            ← Back to complaints
          </button>
        </div>
      </div>
    );
  }

  const filtered = rows.filter((r) => {
    if (!filterText.trim()) return true;
    const q = filterText.trim().toLowerCase();
    return (
      String(r.complaint_id).includes(q) ||
      (r.new_status || r.status || '').toLowerCase().includes(q) ||
      (r.changed_by || '').toLowerCase().includes(q) ||
      (r.hostel_name || '').toLowerCase().includes(q) ||
      (r.note || '').toLowerCase().includes(q)
    );
  });

  return (
    <>
      <div className="ws-head" style={{ marginBottom: '18px' }}>
        <div>
          <span className="eyebrow">
            Activity log · {role === 'Warden' ? (profile?.hostel_name || 'Your hostel') : 'All hostels'}
          </span>
          <h2 className="title">Complaint status history</h2>
          <p className="lede">
            Complete chronological record of every ticket filing, technician assignment, escalation, and resolution.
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
                  Loading complaint activity history...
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
