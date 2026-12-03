import React, { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { useDbInspector } from '../../context/DbInspectorContext';
import { useComplaints } from '../../context/ComplaintContext';
import { useAuth } from '../../context/AuthContext';
import { runExplainPlan } from '../../lib/db';
import { studentSignIn, staffSignIn } from '../../lib/auth';
import { useToast } from '../../context/ToastContext';

const DEMO_CHEAT_SHEET = [
  { kind: 'student', role: 'Student', name: 'Raksham Dessai', email: 'raksham.dessai@campus.edu', pass: 'password123', info: 'Mandovi Hostel · A-204' },
  { kind: 'student', role: 'Student', name: 'Chirag S.', email: 'simepurushkarchirag84@gmail.com', pass: 'password123', info: 'Mandovi Hostel · A-21' },
  { kind: 'staff', role: 'Warden', name: 'Sunita Borkar', email: 'sunita.borkar@campus.edu', pass: 'admin123', info: 'Mandovi Hostel Warden' },
  { kind: 'staff', role: 'Staff', name: 'Anil Pai', email: 'anil.pai@campus.edu', pass: 'admin123', info: 'Senior Electrician' },
  { kind: 'staff', role: 'Admin', name: 'Rajesh Gawas', email: 'rajesh.gawas@campus.edu', pass: 'admin123', info: 'Campus Administrator' },
];

export default function DatabaseInspector() {
  const navigate = useNavigate();
  const {
    logs,
    clearLogs,
    indexActive,
    setIndexActive,
    demoDayOffset,
    inspectorOpen,
    setInspectorOpen,
    inspectorTab,
    setInspectorTab,
  } = useDbInspector();
  const { advanceDemoDay, resetDemoData } = useComplaints();
  const { role, loginUser } = useAuth();
  const { toast } = useToast();
  const outRef = useRef(null);

  const [explainStats, setExplainStats] = useState({
    totalRows: 32,
    matchedRows: 2,
    measuredMs: null,
  });
  const [runningExplain, setRunningExplain] = useState(false);
  const [simBusy, setSimBusy] = useState(false);
  const [copiedId, setCopiedId] = useState('');
  const [projectorFont, setProjectorFont] = useState(false);

  const isAdmin = role === 'Admin';

  useEffect(() => {
    if (outRef.current && inspectorOpen && inspectorTab === 'activity') {
      outRef.current.scrollTop = outRef.current.scrollHeight;
    }
  }, [logs, inspectorOpen, inspectorTab]);

  const signInAccount = async (acc) => {
    setSimBusy(true);
    try {
      const res = acc.kind === 'student'
        ? await studentSignIn(acc.email, acc.pass)
        : await staffSignIn(acc.email, acc.pass);
      if (res.error) {
        toast.error(res.error.message || 'Sign in failed');
        return;
      }
      loginUser(res.session.token, res.profile, res.role);
      toast.success(`Signed in as ${res.profile.first_name} ${res.profile.last_name} (${res.role})`);
    } finally {
      setSimBusy(false);
    }
  };

  const handleToggleIndex = async () => {
    if (!isAdmin) {
      toast.error('Sign in as Admin to toggle Query Plan index.');
      return;
    }
    setRunningExplain(true);
    try {
      const nextState = !indexActive;
      const res = await runExplainPlan(nextState);
      setIndexActive(res.indexActive);
      setExplainStats({
        totalRows: res.totalRows || 32,
        matchedRows: res.matchedRows ?? 2,
        measuredMs: res.measuredMs,
      });
      toast.info(
        res.indexActive
          ? 'CREATE INDEX idx_complaint_status_cat executed'
          : 'DROP INDEX idx_complaint_status_cat executed'
      );
    } catch (err) {
      toast.error(err.message || 'Failed to execute EXPLAIN');
    } finally {
      setRunningExplain(false);
    }
  };

  const handleAdvanceDay = async () => {
    if (!isAdmin) {
      toast.error('Sign in as Admin to run SLA simulation.');
      return;
    }
    setSimBusy(true);
    try {
      const res = await advanceDemoDay();
      toast.info(
        res.escalatedCount > 0
          ? `${res.escalatedCount} overdue ticket(s) auto-escalated (Day +${res.demoDayOffset}).`
          : `Clock simulated to Day +${res.demoDayOffset}. No new tickets crossed SLA.`
      );
    } catch (err) {
      toast.error(err.message || 'Failed to advance day');
    } finally {
      setSimBusy(false);
    }
  };

  const handleResetDemo = async () => {
    if (!isAdmin) {
      toast.error('Sign in as Admin to reset sample data.');
      return;
    }
    setSimBusy(true);
    try {
      await resetDemoData();
      toast.success('Sample grievances restored and simulation clock reset to Day +0.');
    } catch (err) {
      toast.error(err.message || 'Failed to reset sample data');
    } finally {
      setSimBusy(false);
    }
  };

  const handleCopy = async (text, key) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(key);
      setTimeout(() => setCopiedId(''), 1400);
    } catch {
      // ignore clipboard errors
    }
  };

  if (!inspectorOpen) {
    return (
      <button
        type="button"
        className="inspector-pill"
        aria-label="Open DBMS Inspector"
        onClick={() => setInspectorOpen(true)}
      >
        <span className="inspector-dot" aria-hidden="true" />
        <span className="mono">DBMS Inspector</span>
        <span className="inspector-count mono">{logs.length}</span>
      </button>
    );
  }

  return (
    <aside className="console inspector-drawer" aria-label="DBMS Inspector">
      <div className="inspector-top">
        <div className="inspector-title">
          <span className="inspector-dot" aria-hidden="true" />
          <span className="mono">DBMS Inspector</span>
        </div>
        <div className="inspector-actions">
          <button
            type="button"
            className="inspector-mini-btn"
            title="Toggle larger text size"
            onClick={() => setProjectorFont((v) => !v)}
          >
            {projectorFont ? 'Aa−' : 'Aa+'}
          </button>
          <button
            type="button"
            className="inspector-mini-btn"
            onClick={clearLogs}
          >
            Clear
          </button>
          <button
            type="button"
            className="inspector-mini-btn"
            aria-label="Minimize DBMS Inspector"
            title="Minimize"
            onClick={() => setInspectorOpen(false)}
          >
            — Minimize
          </button>
        </div>
      </div>

      <div className="tabs" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={inspectorTab === 'activity'}
          onClick={() => setInspectorTab('activity')}
        >
          Live SQL ({logs.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={inspectorTab === 'plan'}
          onClick={() => setInspectorTab('plan')}
        >
          Query plan
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={inspectorTab === 'demo'}
          onClick={() => setInspectorTab('demo')}
        >
          Demo tools
        </button>
      </div>

      <div
        className="out"
        ref={outRef}
        style={{ fontSize: projectorFont ? '13.5px' : '11.5px', lineHeight: projectorFont ? 1.65 : 1.5 }}
      >
        {inspectorTab === 'activity' && (
          logs.length === 0 ? (
            <p className="dim">
              -- Every portal action executes real PostgreSQL queries &amp; triggers here.
            </p>
          ) : (
            logs.map((entry) => (
              <p
                key={entry.id}
                className={entry.k}
                title="Click to copy statement"
                style={{ cursor: 'pointer', margin: 0 }}
                onClick={() => handleCopy(entry.t, entry.id)}
              >
                {copiedId === entry.id ? '✓ Copied: ' : ''}
                {entry.t}
              </p>
            ))
          )
        )}

        {inspectorTab === 'plan' && (
          <div className="plan">
            <p className="dim">
              -- Compare full scan vs composite index (status, category_id).
            </p>
            <p className="sql">
              EXPLAIN ANALYZE SELECT * FROM complaint<br />
              WHERE status = &apos;Open&apos; AND category_id = 3;
            </p>
            <table>
              <thead>
                <tr>
                  <th>type</th>
                  <th>key</th>
                  <th>rows</th>
                  <th>time</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td className={!indexActive ? 'rej' : 'ok'}>
                    {!indexActive ? 'ALL (Seq Scan)' : 'ref (Index Scan)'}
                  </td>
                  <td>{!indexActive ? 'NULL' : 'idx_status_cat'}</td>
                  <td className={!indexActive ? 'rej' : 'ok'}>
                    {!indexActive
                      ? `${explainStats.totalRows} (100%)`
                      : `${explainStats.matchedRows} (filtered)`}
                  </td>
                  <td>{explainStats.measuredMs ? `${explainStats.measuredMs} ms` : '—'}</td>
                </tr>
              </tbody>
            </table>
            <p className="evt">
              {!indexActive
                ? 'Full table scan: every row in complaint is read.'
                : 'Composite index lookup: only matching rows are read.'}
            </p>
            {isAdmin ? (
              <button
                type="button"
                className="btn sm"
                disabled={runningExplain}
                onClick={handleToggleIndex}
              >
                {runningExplain
                  ? 'Running EXPLAIN...'
                  : !indexActive
                    ? 'CREATE INDEX idx_status_cat'
                    : 'DROP INDEX idx_status_cat'}
              </button>
            ) : (
              <button
                type="button"
                className="btn sm"
                disabled={simBusy}
                onClick={() => signInAccount(DEMO_CHEAT_SHEET[4])}
              >
                Sign in as Admin to toggle index
              </button>
            )}
          </div>
        )}

        {inspectorTab === 'demo' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            <div
              style={{
                border: '1px solid var(--con-line)',
                borderRadius: '8px',
                padding: '10px',
                display: 'flex',
                flexDirection: 'column',
                gap: '8px',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span className="evt" style={{ fontWeight: 600 }}>SLA &amp; Demo Controls</span>
                <span className="dim" style={{ fontSize: '11px' }}>Clock: Day +{demoDayOffset}</span>
              </div>
              {isAdmin ? (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                  <button type="button" className="inspector-mini-btn" disabled={simBusy} onClick={handleAdvanceDay}>
                    + Advance 1 day
                  </button>
                  <button type="button" className="inspector-mini-btn" disabled={simBusy} onClick={handleResetDemo}>
                    Reset sample data
                  </button>
                  <button
                    type="button"
                    className="inspector-mini-btn"
                    onClick={() => {
                      navigate('/scenarios');
                      setInspectorOpen(false);
                    }}
                  >
                    Demo scenarios →
                  </button>
                </div>
              ) : (
                <p className="dim" style={{ fontSize: '11px' }}>
                  Sign in as Admin below to run +1 Day SLA simulation or reset demo data.
                </p>
              )}
            </div>

            <span className="dim" style={{ fontSize: '11px' }}>
              -- Quick sign-in accounts (issues real JWT):
            </span>
            {DEMO_CHEAT_SHEET.map((acc) => (
              <div
                key={acc.email}
                style={{
                  border: '1px solid var(--con-line)',
                  borderRadius: '8px',
                  padding: '8px 10px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '4px',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px' }}>
                  <span className="evt" style={{ fontWeight: 600 }}>{acc.role} · {acc.name}</span>
                  <button
                    type="button"
                    className="inspector-mini-btn"
                    disabled={simBusy}
                    onClick={() => signInAccount(acc)}
                  >
                    Sign in
                  </button>
                </div>
                <span className="dim" style={{ fontSize: '11px' }}>{acc.info} · {acc.pass}</span>
                <button
                  type="button"
                  onClick={() => handleCopy(acc.email, acc.email)}
                  style={{
                    background: 'none',
                    border: 0,
                    padding: 0,
                    textAlign: 'left',
                    color: 'var(--c-sql)',
                    fontSize: '11px',
                  }}
                >
                  {copiedId === acc.email ? '✓ Copied ' : '⎘ '}
                  {acc.email}
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </aside>
  );
}
