import React, { useState } from 'react';
import {
  getInspectorTableRows,
  runSqlPlayground,
  runTransactionLab,
  runRbacAccessTest,
} from '../../lib/db';
import { useToast } from '../../context/ToastContext';

const PATH_GRAPH = {
  student: [
    { to: 'hostel', via: 'student.hostel_id → hostel.hostel_id' },
    { to: 'complaint', via: 'complaint.student_id → student.student_id' },
    { to: 'student_phone', via: 'student_phone.student_id → student.student_id' },
  ],
  hostel: [
    { to: 'student', via: 'student.hostel_id → hostel.hostel_id' },
    { to: 'staff', via: 'hostel.warden_id → staff.staff_id' },
  ],
  complaint: [
    { to: 'student', via: 'complaint.student_id → student.student_id' },
    { to: 'category', via: 'complaint.category_id → category.category_id' },
    { to: 'staff_assignment', via: 'staff_assignment.complaint_id → complaint.complaint_id' },
    { to: 'status_history', via: 'status_history.complaint_id → complaint.complaint_id' },
    { to: 'feedback', via: 'feedback.complaint_id → complaint.complaint_id' },
  ],
  category: [
    { to: 'complaint', via: 'complaint.category_id → category.category_id' },
    { to: 'department', via: 'category.dept_id → department.dept_id' },
  ],
  department: [
    { to: 'category', via: 'category.dept_id → department.dept_id' },
    { to: 'staff', via: 'staff.dept_id → department.dept_id' },
  ],
  staff: [
    { to: 'department', via: 'staff.dept_id → department.dept_id' },
    { to: 'hostel', via: 'hostel.warden_id → staff.staff_id' },
    { to: 'staff_assignment', via: 'staff_assignment.staff_id → staff.staff_id' },
  ],
  staff_assignment: [
    { to: 'staff', via: 'staff_assignment.staff_id → staff.staff_id' },
    { to: 'complaint', via: 'staff_assignment.complaint_id → complaint.complaint_id' },
  ],
  status_history: [{ to: 'complaint', via: 'status_history.complaint_id → complaint.complaint_id' }],
  feedback: [{ to: 'complaint', via: 'feedback.complaint_id → complaint.complaint_id' }],
  student_phone: [{ to: 'student', via: 'student_phone.student_id → student.student_id' }],
  notification: [],
};

function findRelationshipPath(start, end) {
  if (start === end) return [`${start} (same table)`];
  const queue = [[start, []]];
  const visited = new Set([start]);
  while (queue.length > 0) {
    const [cur, trail] = queue.shift();
    for (const edge of PATH_GRAPH[cur] || []) {
      const nextTrail = [...trail, edge.via];
      if (edge.to === end) return nextTrail;
      if (!visited.has(edge.to)) {
        visited.add(edge.to);
        queue.push([edge.to, nextTrail]);
      }
    }
  }
  return null;
}

export function TransactionLabTab() {
  const { toast } = useToast();
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);

  const executeMode = async (mode) => {
    setBusy(true);
    try {
      const res = await runTransactionLab(mode);
      setResult(res);
      toast.info(`Transaction Lab (${mode.toUpperCase()}) completed cleanly.`);
    } catch (err) {
      toast.error(err.message || 'Transaction Lab failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
      <p className="dim" style={{ fontSize: '11px' }}>
        -- Atomicity demo on an isolated test fixture (never touches real user complaints).
      </p>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
        <button type="button" className="inspector-mini-btn" disabled={busy} onClick={() => executeMode('rollback')}>
          BEGIN + ROLLBACK
        </button>
        <button type="button" className="inspector-mini-btn" disabled={busy} onClick={() => executeMode('savepoint')}>
          BEGIN + SAVEPOINT + ROLLBACK TO
        </button>
        <button type="button" className="inspector-mini-btn" disabled={busy} onClick={() => executeMode('commit')}>
          BEGIN + COMMIT
        </button>
      </div>

      {result && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', marginTop: '4px' }}>
          <span className="evt" style={{ fontSize: '11px' }}>
            Timeline · Mode: {result.mode.toUpperCase()} · Fixture #{result.labComplaintId}
          </span>
          {(result.steps || []).map((st) => (
            <div key={st.step} style={{ border: '1px solid var(--con-line)', borderRadius: '6px', padding: '6px 8px' }}>
              <div className="sql" style={{ fontSize: '11px' }}>{st.step}. {st.op}</div>
              <div className={st.status} style={{ fontSize: '11px', marginTop: '2px' }}>{st.result}</div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function SqlTablesTab({ overview, onRefreshOverview }) {
  const { toast } = useToast();
  const tables = overview?.tables || [];
  const [selectedTable, setSelectedTable] = useState('complaint');
  const [tableData, setTableData] = useState(null);
  const [sqlText, setSqlText] = useState("SELECT complaint_id, status, category_id FROM complaint WHERE status = 'Open' ORDER BY complaint_id DESC LIMIT 10;");
  const [queryRes, setQueryRes] = useState(null);
  const [builderTable, setBuilderTable] = useState('complaint');
  const [builderCol, setBuilderCol] = useState('status');
  const [builderVal, setBuilderVal] = useState('Open');
  const [busy, setBusy] = useState(false);

  const loadTable = async (tName) => {
    setSelectedTable(tName);
    setBusy(true);
    try {
      const res = await getInspectorTableRows(tName, { limit: 15, offset: 0 });
      setTableData(res);
    } catch (err) {
      toast.error(err.message || 'Could not inspect table');
    } finally {
      setBusy(false);
    }
  };

  const runSql = async () => {
    setBusy(true);
    try {
      const res = await runSqlPlayground({ sql: sqlText });
      setQueryRes(res);
    } catch (err) {
      toast.error(err.message || 'Query error');
    } finally {
      setBusy(false);
    }
  };

  const runBuilder = async () => {
    setBusy(true);
    try {
      const res = await runSqlPlayground({
        builder: {
          table: builderTable,
          whereCol: builderCol,
          whereVal: builderVal,
          limit: 15,
        },
      });
      setSqlText(res.sql);
      setQueryRes(res);
    } catch (err) {
      toast.error(err.message || 'Builder query error');
    } finally {
      setBusy(false);
    }
  };

  const exportRowsCsv = (cols, rows, filename) => {
    if (!rows || rows.length === 0) return;
    const csv = [cols.join(','), ...rows.map((r) => cols.map((c) => `"${String(r[c] ?? '').replace(/"/g, '""')}"`).join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const activeTableMeta = tables.find((t) => t.name === builderTable);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '6px' }}>
        <span className="ok" style={{ fontSize: '11px' }}>
          {overview?.connectionStatus || 'Connected'} · {overview?.totalTables ?? '—'} tables · {overview?.totalRecords ?? '—'} rows
        </span>
        <button type="button" className="inspector-mini-btn" onClick={onRefreshOverview}>
          Refresh DB stats
        </button>
      </div>

      {/* Table Explorer Chips */}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px' }}>
        {tables.map((t) => (
          <button
            key={t.name}
            type="button"
            className="inspector-mini-btn"
            style={{ borderColor: selectedTable === t.name ? 'var(--c-evt)' : undefined }}
            onClick={() => loadTable(t.name)}
          >
            {t.name} ({t.rows})
          </button>
        ))}
      </div>

      {tableData && (
        <div className="plan" style={{ border: '1px solid var(--con-line)', borderRadius: '8px', padding: '8px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '11px' }}>
            <span className="evt">{tableData.table} ({tableData.totalRows} rows · {tableData.latencyMs}ms · PK: {tableData.pk})</span>
            <button type="button" className="inspector-mini-btn" onClick={() => exportRowsCsv(tableData.columns, tableData.rows, `${tableData.table}.csv`)}>
              CSV
            </button>
          </div>
          <div style={{ overflowX: 'auto' }}>
            <table>
              <thead>
                <tr>{tableData.columns.map((c) => <th key={c}>{c}</th>)}</tr>
              </thead>
              <tbody>
                {tableData.rows.slice(0, 6).map((r, i) => (
                  <tr key={i}>{tableData.columns.map((c) => <td key={c} style={{ maxWidth: '140px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{String(r[c] ?? '—')}</td>)}</tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Read-Only SQL Playground + Visual Builder */}
      <div style={{ borderTop: '1px solid var(--con-line)', paddingTop: '8px', display: 'flex', flexDirection: 'column', gap: '6px' }}>
        <span className="dim" style={{ fontSize: '11px' }}>-- Read-Only SQL Playground (SELECT only · password columns redacted)</span>
        <textarea
          rows={2}
          value={sqlText}
          onChange={(e) => setSqlText(e.target.value)}
          style={{ width: '100%', background: 'rgba(255,255,255,0.04)', color: 'var(--con-ink)', border: '1px solid var(--con-line)', borderRadius: '6px', padding: '6px', fontSize: '11px' }}
        />
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', alignItems: 'center' }}>
          <button type="button" className="inspector-mini-btn" disabled={busy} onClick={runSql}>Run SELECT</button>
          <select value={builderTable} onChange={(e) => { setBuilderTable(e.target.value); setBuilderCol(''); }} style={{ background: 'var(--con-bg)', color: 'var(--con-ink)', border: '1px solid var(--con-line)', borderRadius: '6px', padding: '3px 6px', fontSize: '11px' }}>
            {tables.map((t) => <option key={t.name} value={t.name}>{t.name}</option>)}
          </select>
          <select value={builderCol} onChange={(e) => setBuilderCol(e.target.value)} style={{ background: 'var(--con-bg)', color: 'var(--con-ink)', border: '1px solid var(--con-line)', borderRadius: '6px', padding: '3px 6px', fontSize: '11px' }}>
            <option value="">All rows</option>
            {(activeTableMeta?.columns || []).map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
          {builderCol && (
            <input value={builderVal} onChange={(e) => setBuilderVal(e.target.value)} placeholder="value..." style={{ width: '80px', background: 'rgba(255,255,255,0.05)', color: 'var(--con-ink)', border: '1px solid var(--con-line)', borderRadius: '6px', padding: '3px 6px', fontSize: '11px' }} />
          )}
          <button type="button" className="inspector-mini-btn" disabled={busy} onClick={runBuilder}>Visual Run</button>
        </div>

        {queryRes && (
          <div className="plan" style={{ marginTop: '4px', overflowX: 'auto' }}>
            <span className="ok" style={{ fontSize: '11px' }}>{queryRes.rows.length} row(s) returned in {queryRes.latencyMs}ms</span>
            <table>
              <thead><tr>{queryRes.columns.map((c) => <th key={c}>{c}</th>)}</tr></thead>
              <tbody>
                {queryRes.rows.slice(0, 6).map((r, i) => (
                  <tr key={i}>{queryRes.columns.map((c) => <td key={c}>{String(r[c] ?? '—')}</td>)}</tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

export function ErSchemaTab({ overview }) {
  const tables = overview?.tables || [];
  const rels = overview?.relationships || [];
  const [fromTable, setFromTable] = useState('student');
  const [toTable, setToTable] = useState('department');
  const path = findRelationshipPath(fromTable, toTable);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
      <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', alignItems: 'center' }}>
        <span className="dim" style={{ fontSize: '11px' }}>Relationship path:</span>
        <select value={fromTable} onChange={(e) => setFromTable(e.target.value)} style={{ background: 'var(--con-bg)', color: 'var(--con-ink)', border: '1px solid var(--con-line)', borderRadius: '6px', padding: '3px 6px', fontSize: '11px' }}>
          {tables.map((t) => <option key={t.name} value={t.name}>{t.name}</option>)}
        </select>
        <span className="dim">→</span>
        <select value={toTable} onChange={(e) => setToTable(e.target.value)} style={{ background: 'var(--con-bg)', color: 'var(--con-ink)', border: '1px solid var(--con-line)', borderRadius: '6px', padding: '3px 6px', fontSize: '11px' }}>
          {tables.map((t) => <option key={t.name} value={t.name}>{t.name}</option>)}
        </select>
      </div>

      {path ? (
        <div style={{ border: '1px solid var(--con-line)', borderRadius: '6px', padding: '6px 8px' }}>
          {path.map((hop, idx) => <div key={idx} className="ok" style={{ fontSize: '11px' }}>{idx + 1}. {hop}</div>)}
        </div>
      ) : (
        <p className="rej" style={{ fontSize: '11px' }}>No foreign key path found between {fromTable} and {toTable}.</p>
      )}

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(175px, 1fr))', gap: '6px' }}>
        {tables.map((t) => (
          <div key={t.name} style={{ border: '1px solid var(--con-line)', borderRadius: '6px', padding: '6px 8px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <strong className="evt" style={{ fontSize: '11.5px' }}>{t.name}</strong>
              <span className="dim" style={{ fontSize: '10px' }}>{t.rows} rows</span>
            </div>
            <div className="dim" style={{ fontSize: '10px', marginTop: '2px' }}>PK: {t.pk}</div>
            {t.fks.length > 0 && <div className="sql" style={{ fontSize: '10px' }}>{t.fks.join(' · ')}</div>}
          </div>
        ))}
      </div>

      <p className="dim" style={{ fontSize: '10.5px' }}>
        Cardinality links: {rels.length} foreign keys mapped across PostgreSQL schema.
      </p>
    </div>
  );
}

export function SecurityLabTab() {
  const [role, setRole] = useState('Student');
  const [resource, setResource] = useState('sla:configure');
  const [resData, setResData] = useState(null);

  const runCheck = async () => {
    try {
      const res = await runRbacAccessTest(role, resource);
      setResData(res);
    } catch {
      // ignore
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', border: '1px solid var(--con-line)', borderRadius: '8px', padding: '8px 10px' }}>
      <span className="evt" style={{ fontWeight: 600, fontSize: '11.5px' }}>Role Access &amp; Security Lab</span>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', alignItems: 'center' }}>
        <select value={role} onChange={(e) => setRole(e.target.value)} style={{ background: 'var(--con-bg)', color: 'var(--con-ink)', border: '1px solid var(--con-line)', borderRadius: '6px', padding: '3px 6px', fontSize: '11px' }}>
          {['Student', 'Staff', 'Warden', 'Admin'].map((r) => <option key={r} value={r}>{r}</option>)}
        </select>
        <select value={resource} onChange={(e) => setResource(e.target.value)} style={{ background: 'var(--con-bg)', color: 'var(--con-ink)', border: '1px solid var(--con-line)', borderRadius: '6px', padding: '3px 6px', fontSize: '11px' }}>
          <option value="own_complaints:read">Read own complaints</option>
          <option value="complaint:file">File student complaint</option>
          <option value="assigned_work:update">Update assigned ticket status</option>
          <option value="staff:assign">Assign technician</option>
          <option value="other_hostel:read">Read other hostel complaints</option>
          <option value="sla:configure">Configure category SLA</option>
          <option value="staff_duty:toggle">Toggle staff On-Duty status</option>
          <option value="database_inspector:use">Open Database Inspector</option>
        </select>
        <button type="button" className="inspector-mini-btn" onClick={runCheck}>Test Access</button>
      </div>
      {resData && (
        <div className={resData.allowed ? 'ok' : 'rej'} style={{ fontSize: '11px' }}>
          [{resData.httpStatus}] {resData.outcome}: {resData.reason}
        </div>
      )}
    </div>
  );
}
