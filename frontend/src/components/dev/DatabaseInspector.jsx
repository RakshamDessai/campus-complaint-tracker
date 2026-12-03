import React, { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { useDbInspector } from '../../context/DbInspectorContext';
import { useComplaints } from '../../context/ComplaintContext';
import { useAuth } from '../../context/AuthContext';
import { runExplainPlan, getInspectorOverview } from '../../lib/db';
import { useToast } from '../../context/ToastContext';
import { TransactionLabTab, SqlTablesTab, ErSchemaTab, SecurityLabTab } from './InspectorDataTabs';

const EXPLAIN_PRESETS = [
  { key: 'status', label: 'Search by status' },
  { key: 'category', label: 'Search by category' },
  { key: 'status_cat', label: 'Search status + category' },
  { key: 'staff_assign', label: 'Staff assignment lookup' },
  { key: 'student_hist', label: 'Student complaint history' },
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
  const { session, role } = useAuth();
  const { toast } = useToast();
  const outRef = useRef(null);

  const [expanded, setExpanded] = useState(false);
  const [logFilter, setLogFilter] = useState('ALL'); // ALL | OK | ERR | TRIG
  const [explainPreset, setExplainPreset] = useState('status_cat');
  const [explainStats, setExplainStats] = useState({
    totalRows: null,
    matchedRows: null,
    measuredMs: null,
    plannerMode: 'Not measured',
    indexName: 'idx_complaint_status_cat',
  });
  const [runningExplain, setRunningExplain] = useState(false);
  const [simBusy, setSimBusy] = useState(false);
  const [copiedId, setCopiedId] = useState('');
  const [projectorFont, setProjectorFont] = useState(false);
  const [overview, setOverview] = useState(null);

  const isAdmin = Boolean(session && role === 'Admin');

  const refreshOverview = async () => {
    if (!isAdmin) return;
    try {
      const data = await getInspectorOverview();
      setOverview(data);
    } catch {
      // ignore transient
    }
  };

  useEffect(() => {
    if (inspectorOpen && isAdmin) {
      refreshOverview();
    }
  }, [inspectorOpen, inspectorTab, isAdmin]);

  useEffect(() => {
    if (outRef.current && inspectorOpen && inspectorTab === 'activity') {
      outRef.current.scrollTop = outRef.current.scrollHeight;
    }
  }, [logs, inspectorOpen, inspectorTab]);

  // STRICT RBAC: Only Admin sees or accesses the DBMS Inspector
  if (!isAdmin) {
    return null;
  }

  const handleRunExplain = async (toggleIndex = false) => {
    setRunningExplain(true);
    try {
      const nextState = toggleIndex ? !indexActive : indexActive;
      const res = await runExplainPlan(nextState, explainPreset);
      setIndexActive(res.indexActive);
      setExplainStats({
        totalRows: res.totalRows,
        matchedRows: res.matchedRows,
        measuredMs: res.measuredMs,
        plannerMode: res.plannerMode,
        indexName: res.indexName,
      });
    } catch (err) {
      toast.error(err.message || 'Failed to execute query plan');
    } finally {
      setRunningExplain(false);
    }
  };

  const handleAdvanceDay = async () => {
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

  const filteredLogs = logs.filter((entry) => {
    if (logFilter === 'ALL') return true;
    if (logFilter === 'OK') return entry.k === 'ok' || entry.k === 'sql';
    if (logFilter === 'ERR') return entry.k === 'rej';
    if (logFilter === 'TRIG') return entry.k === 'trig' || entry.k === 'evt';
    return true;
  });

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
    <aside
      className={`console inspector-drawer ${expanded ? 'expanded' : ''}`}
      aria-label="DBMS Inspector"
    >
      <div className="inspector-top">
        <div className="inspector-title">
          <span className="inspector-dot" aria-hidden="true" />
          <span className="mono">PostgreSQL / Supabase Inspector</span>
        </div>
        <div className="inspector-actions">
          <button
            type="button"
            className="inspector-mini-btn"
            title="Expand or shrink drawer"
            onClick={() => setExpanded((v) => !v)}
          >
            {expanded ? 'Collapse' : '⤢ Expand'}
          </button>
          <button
            type="button"
            className="inspector-mini-btn"
            title="Toggle larger text size"
            onClick={() => setProjectorFont((v) => !v)}
          >
            {projectorFont ? 'Aa−' : 'Aa+'}
          </button>
          <button type="button" className="inspector-mini-btn" onClick={clearLogs}>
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
        <button type="button" role="tab" aria-selected={inspectorTab === 'activity'} onClick={() => setInspectorTab('activity')}>
          Live SQL ({logs.length})
        </button>
        <button type="button" role="tab" aria-selected={inspectorTab === 'triggers'} onClick={() => setInspectorTab('triggers')}>
          Triggers &amp; Diffs
        </button>
        <button type="button" role="tab" aria-selected={inspectorTab === 'tx'} onClick={() => setInspectorTab('tx')}>
          Tx Lab
        </button>
        <button type="button" role="tab" aria-selected={inspectorTab === 'plan'} onClick={() => setInspectorTab('plan')}>
          Query Plan
        </button>
        <button type="button" role="tab" aria-selected={inspectorTab === 'tables'} onClick={() => setInspectorTab('tables')}>
          SQL &amp; Tables
        </button>
        <button type="button" role="tab" aria-selected={inspectorTab === 'schema'} onClick={() => setInspectorTab('schema')}>
          ER Schema
        </button>
        <button type="button" role="tab" aria-selected={inspectorTab === 'demo'} onClick={() => setInspectorTab('demo')}>
          Security &amp; Demo
        </button>
      </div>

      <div
        className="out"
        ref={outRef}
        style={{ fontSize: projectorFont ? '13.5px' : '11.5px', lineHeight: projectorFont ? 1.65 : 1.5 }}
      >
        {inspectorTab === 'activity' && (
          <>
            <div style={{ display: 'flex', gap: '5px', flexWrap: 'wrap', paddingBottom: '6px', borderBottom: '1px solid var(--con-line)' }}>
              {['ALL', 'OK', 'ERR', 'TRIG'].map((f) => (
                <button
                  key={f}
                  type="button"
                  className="inspector-mini-btn"
                  style={{ borderColor: logFilter === f ? 'var(--c-evt)' : undefined }}
                  onClick={() => setLogFilter(f)}
                >
                  {f}
                </button>
              ))}
            </div>
            {filteredLogs.length === 0 ? (
              <p className="dim">-- Perform actions to stream live PostgreSQL queries &amp; trigger logs.</p>
            ) : (
              filteredLogs.map((entry) => (
                <p
                  key={entry.id}
                  className={entry.k}
                  title="Click to copy statement"
                  style={{ cursor: 'pointer', margin: 0 }}
                  onClick={() => handleCopy(entry.t, entry.id)}
                >
                  <span className="dim" style={{ fontSize: '10px', marginRight: '6px' }}>[{entry.source || 'LIVE'}]</span>
                  {copiedId === entry.id ? '✓ Copied: ' : ''}
                  {entry.t}
                </p>
              ))
            )}
          </>
        )}

        {inspectorTab === 'triggers' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            <span className="evt" style={{ fontSize: '11px' }}>Trigger Monitor ({overview?.triggers?.length || 0} recent)</span>
            {(overview?.triggers || []).length === 0 ? (
              <p className="dim" style={{ fontSize: '11px' }}>-- Trigger events appear automatically when filing, updating, or assigning complaints.</p>
            ) : (
              overview.triggers.slice(0, 6).map((tr) => (
                <div key={tr.id} style={{ border: '1px solid var(--con-line)', borderRadius: '6px', padding: '6px 8px' }}>
                  <div className="trig" style={{ fontSize: '11px' }}>{tr.trigger} · {tr.event} ({tr.table})</div>
                  <div className="ok" style={{ fontSize: '11px' }}>{tr.detail}</div>
                </div>
              ))
            )}

            <span className="evt" style={{ fontSize: '11px', marginTop: '4px' }}>Data Change Diffs ({overview?.diffs?.length || 0})</span>
            {(overview?.diffs || []).slice(0, 6).map((df) => (
              <div key={df.id} style={{ border: '1px solid var(--con-line)', borderRadius: '6px', padding: '6px 8px' }}>
                <div className="sql" style={{ fontSize: '11px' }}>Ticket #{df.complaintId} · {df.endpoint}</div>
                {df.changes.map((ch, idx) => (
                  <div key={idx} className="evt" style={{ fontSize: '11px' }}>{ch.field}: {ch.before} → {ch.after}</div>
                ))}
              </div>
            ))}
          </div>
        )}

        {inspectorTab === 'tx' && <TransactionLabTab />}

        {inspectorTab === 'plan' && (
          <div className="plan">
            <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', alignItems: 'center' }}>
              <select
                value={explainPreset}
                onChange={(e) => setExplainPreset(e.target.value)}
                style={{ background: 'var(--con-bg)', color: 'var(--con-ink)', border: '1px solid var(--con-line)', borderRadius: '6px', padding: '4px 6px', fontSize: '11px' }}
              >
                {EXPLAIN_PRESETS.map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}
              </select>
              <button type="button" className="inspector-mini-btn" disabled={runningExplain} onClick={() => handleRunExplain(false)}>
                Run EXPLAIN
              </button>
              <button type="button" className="inspector-mini-btn" disabled={runningExplain} onClick={() => handleRunExplain(true)}>
                {indexActive ? 'Test DROP INDEX' : 'Test CREATE INDEX'}
              </button>
            </div>
            <table>
              <thead>
                <tr><th>planner mode</th><th>index</th><th>rows / matched</th><th>time</th></tr>
              </thead>
              <tbody>
                <tr>
                  <td className={indexActive ? 'ok' : 'evt'}>{explainStats.plannerMode}</td>
                  <td>{explainStats.indexName}</td>
                  <td>
                    {explainStats.totalRows == null
                      ? '— / —'
                      : `${explainStats.totalRows} total / ${explainStats.matchedRows} matched`}
                  </td>
                  <td>{explainStats.measuredMs != null ? `${explainStats.measuredMs} ms` : '—'}</td>
                </tr>
              </tbody>
            </table>
            <p className="dim" style={{ fontSize: '10.5px' }}>
              -- Shows real measured PostgreSQL row counts &amp; latency (click Run EXPLAIN to measure).
            </p>
          </div>
        )}

        {inspectorTab === 'tables' && <SqlTablesTab overview={overview} onRefreshOverview={refreshOverview} />}

        {inspectorTab === 'schema' && <ErSchemaTab overview={overview} />}

        {inspectorTab === 'demo' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            <SecurityLabTab />
            <div style={{ border: '1px solid var(--con-line)', borderRadius: '8px', padding: '10px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span className="evt" style={{ fontWeight: 600 }}>SLA &amp; Simulation Controls</span>
                <span className="dim" style={{ fontSize: '11px' }}>Clock: Day +{demoDayOffset}</span>
              </div>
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
                  onClick={() => { navigate('/scenarios'); setInspectorOpen(false); }}
                >
                  Demo scenarios →
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </aside>
  );
}
