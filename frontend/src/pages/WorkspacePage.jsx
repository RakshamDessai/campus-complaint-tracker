import React, { useState, useEffect, useMemo, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useComplaints } from '../context/ComplaintContext';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { useDbInspector } from '../context/DbInspectorContext';
import DatabaseInspector from '../components/dev/DatabaseInspector';

const STATUSES = ['Open', 'Assigned', 'In-Progress', 'Resolved', 'Escalated'];
const STATUS_PRIORITY = { Escalated: 0, Open: 1, Assigned: 2, 'In-Progress': 3, Resolved: 4 };

export default function WorkspacePage() {
  const [searchParams] = useSearchParams();
  const {
    complaints,
    categories,
    staffMembers,
    workspaceRole,
    switchWorkspaceRole,
    addComplaint,
    updateStatus,
    assignStaffToTicket,
    advanceDemoDay,
    submitFeedback,
    loading,
  } = useComplaints();
  const { profile, role: authRole } = useAuth();
  const { demoDayOffset } = useDbInspector();
  const { toast } = useToast();

  const [selectedId, setSelectedId] = useState(null);
  const [inspectorTab, setInspectorTab] = useState(() => searchParams.get('tab') || 'activity');
  const [newOpen, setNewOpen] = useState(() => searchParams.get('new') === '1');
  const [newDesc, setNewDesc] = useState('');
  const [newCatId, setNewCatId] = useState('');
  const [submittingNew, setSubmittingNew] = useState(false);

  const [remarks, setRemarks] = useState('');
  const [manualStaffId, setManualStaffId] = useState('');
  const [busyAction, setBusyAction] = useState(false);

  const [rating, setRating] = useState(5);
  const [fbComment, setFbComment] = useState('');
  const [submittingFb, setSubmittingFb] = useState(false);

  // Sync URL params (?new=1, ?tab=plan, ?prefer=...)
  useEffect(() => {
    const tabParam = searchParams.get('tab');
    if (tabParam && ['activity', 'plan', 'demo'].includes(tabParam)) {
      setInspectorTab(tabParam);
    }
    if (searchParams.get('new') === '1') {
      setNewOpen(true);
    }
  }, [searchParams]);

  // Default new complaint category when categories load
  useEffect(() => {
    if (categories.length > 0 && !newCatId) {
      setNewCatId(String(categories[0].category_id));
    }
  }, [categories, newCatId]);

  // Sort complaints so most urgent appear at the top cleanly
  const sortedComplaints = useMemo(() => {
    return [...complaints].sort((a, b) => {
      const pa = STATUS_PRIORITY[a.status] ?? 9;
      const pb = STATUS_PRIORITY[b.status] ?? 9;
      if (pa !== pb) return pa - pb;
      return (b.complaint_id || 0) - (a.complaint_id || 0);
    });
  }, [complaints]);

  const appliedPreferRef = useRef('');

  // Select best complaint cleanly based on initial ?prefer= query param or fallback
  useEffect(() => {
    if (sortedComplaints.length === 0) {
      setSelectedId(null);
      return;
    }
    const stillExists = sortedComplaints.some(c => c.complaint_id === selectedId);
    const preferParam = searchParams.get('prefer') || '';

    if (preferParam && appliedPreferRef.current !== preferParam) {
      const preferredStatuses = preferParam.split(',');
      const preferredItem = sortedComplaints.find(c => preferredStatuses.includes(c.status));
      if (preferredItem) {
        appliedPreferRef.current = preferParam;
        setSelectedId(preferredItem.complaint_id);
        return;
      }
    }

    if (!preferParam) {
      appliedPreferRef.current = '';
    }

    if (!stillExists) {
      setSelectedId(sortedComplaints[0].complaint_id);
    }
  }, [sortedComplaints, selectedId, searchParams]);

  const selected = sortedComplaints.find(c => c.complaint_id === selectedId) || null;

  // Dynamic View SQL string
  const viewSql = useMemo(() => {
    const activeId = workspaceRole === authRole && profile
      ? (profile.student_id || profile.staff_id)
      : (workspaceRole === 'Student' ? 1 : workspaceRole === 'Staff' ? 5 : 2);
    if (workspaceRole === 'Student') return `SELECT * FROM v_complaint_details WHERE student_id = ${activeId};`;
    if (workspaceRole === 'Staff') return `SELECT vcd.* FROM v_complaint_details vcd JOIN staff_assignment sa ON sa.complaint_id = vcd.complaint_id WHERE sa.staff_id = ${activeId} AND sa.unassigned_at IS NULL;`;
    if (workspaceRole === 'Warden') return `SELECT * FROM v_complaint_details WHERE hostel_id = ${profile?.hostel_id || 1};`;
    return `SELECT * FROM v_complaint_details ORDER BY created_at DESC;  -- Admin (no row filter)`;
  }, [workspaceRole, authRole, profile]);

  // KPI metrics
  const openCount = complaints.filter(c => c.status !== 'Resolved').length;
  const escalatedCount = complaints.filter(c => c.status === 'Escalated').length;
  const resolvedList = complaints.filter(c => c.status === 'Resolved' && c.created_at && c.updated_at);
  const avgResolutionDays = resolvedList.length > 0
    ? (resolvedList.reduce((acc, c) => {
        const diff = Math.max(0.1, (new Date(c.updated_at) - new Date(c.created_at)) / 86400000);
        return acc + diff;
      }, 0) / resolvedList.length).toFixed(1)
    : '—';

  const technicians = staffMembers.filter(s => s.role === 'Staff');

  const handleCreateComplaint = async (e) => {
    e.preventDefault();
    if (!newDesc.trim()) return;
    setSubmittingNew(true);
    try {
      const created = await addComplaint({
        description: newDesc.trim(),
        categoryId: parseInt(newCatId, 10) || 1,
      });
      setNewDesc('');
      setNewOpen(false);
      if (created?.complaint_id) {
        setSelectedId(created.complaint_id);
      }
      toast.success(`Complaint #${created?.complaint_id || ''} lodged & logged by trg_complaint_status_log`);
    } catch (err) {
      toast.error(err.message || 'Failed to file complaint');
    } finally {
      setSubmittingNew(false);
    }
  };

  const handleStatusClick = async (targetStatus) => {
    if (!selected) return;
    setBusyAction(true);
    const res = await updateStatus(selected.complaint_id, targetStatus, remarks.trim());
    setBusyAction(false);
    if (!res.ok) {
      toast.error(res.error || `The database rejected ${selected.status} → ${targetStatus}`);
    } else {
      setRemarks('');
      toast.success(`Updated #${selected.complaint_id} → ${targetStatus}`);
    }
  };

  const handleAssignLeastBusy = async () => {
    if (!selected) return;
    setBusyAction(true);
    try {
      const res = await assignStaffToTicket(selected.complaint_id, null, 'least-busy');
      toast.success(res.message || 'Assigned to least busy technician');
    } catch (err) {
      toast.error(err.message || 'Assignment transaction failed');
    } finally {
      setBusyAction(false);
    }
  };

  const handleAssignManual = async () => {
    if (!selected || !manualStaffId) return;
    setBusyAction(true);
    try {
      const res = await assignStaffToTicket(selected.complaint_id, parseInt(manualStaffId, 10), 'manual');
      setManualStaffId('');
      toast.success(res.message || 'Technician dispatched');
    } catch (err) {
      toast.error(err.message || 'Assignment failed');
    } finally {
      setBusyAction(false);
    }
  };

  const handleAdvanceDay = async () => {
    setBusyAction(true);
    try {
      const res = await advanceDemoDay();
      toast.info(
        res.escalatedCount > 0
          ? `${res.escalatedCount} complaint(s) escalated automatically by database event`
          : `Clock advanced to Day +${res.demoDayOffset}. No new complaints crossed SLA.`
      );
    } catch (err) {
      toast.error(err.message || 'Failed to advance day');
    } finally {
      setBusyAction(false);
    }
  };

  const handleRatingSubmit = async (e) => {
    e.preventDefault();
    if (!selected) return;
    setSubmittingFb(true);
    try {
      const res = await submitFeedback(selected.complaint_id, rating, fbComment);
      setFbComment('');
      if (res.reopened) {
        toast.error(res.message);
      } else {
        toast.success(res.message);
      }
    } catch (err) {
      toast.error(err.message || 'Failed to submit rating');
    } finally {
      setSubmittingFb(false);
    }
  };

  const computeSlaInfo = (c) => {
    const lim = c.sla_days || 2;
    const createdMs = new Date(c.created_at).getTime();
    const endMs = c.status === 'Resolved' ? new Date(c.updated_at).getTime() : Date.now();
    const ageDays = Math.max(0, (endMs - createdMs) / 86400000);
    const pct = c.status === 'Resolved' ? 100 : Math.min(100, Math.round((ageDays / lim) * 100));
    const cls = c.status === 'Escalated' || (c.status !== 'Resolved' && ageDays >= lim)
      ? 'crit'
      : pct >= 66
        ? 'warn'
        : '';

    let text = '';
    if (c.status === 'Resolved') {
      text = `Resolved in ${Math.max(0.1, ageDays).toFixed(1)}d`;
    } else if (ageDays >= lim) {
      text = `Past SLA by ${Math.max(0.1, ageDays - lim).toFixed(1)} day(s)`;
    } else {
      text = `${Math.max(0.1, lim - ageDays).toFixed(1)} day(s) left of ${lim}d`;
    }
    return { pct, cls, text };
  };

  const canEdit = workspaceRole !== 'Student';

  return (
    <>
      {/* Workspace Header & Role Switcher */}
      <div className="ws-head">
        <div>
          <span className="eyebrow">Workspace</span>
          <h2 className="title">Case files</h2>
          <p className="viewline">{viewSql}</p>
        </div>

        <div className="roles" role="group" aria-label="Role">
          {['Student', 'Staff', 'Warden', 'Admin'].map((r) => (
            <button
              key={r}
              type="button"
              aria-pressed={workspaceRole === r}
              onClick={() => switchWorkspaceRole(r)}
            >
              {r}
            </button>
          ))}
        </div>
      </div>

      {/* 4 Stats KPI Row */}
      <div className="stats">
        <div className="stat">
          <span className="tag">Today</span>
          <b>Day +{demoDayOffset}</b>
        </div>
        <div className="stat">
          <span className="tag">Open complaints</span>
          <b>{openCount}</b>
        </div>
        <div className="stat">
          <span className="tag">Escalated</span>
          <b>{escalatedCount}</b>
        </div>
        <div className="stat">
          <span className="tag">Avg resolution</span>
          <b>{avgResolutionDays}{avgResolutionDays === '—' ? '' : ' d'}</b>
        </div>
      </div>

      {/* 3-Column Workspace */}
      <div className="ws">
        {/* Column 1: Queue List + Inline Quick File */}
        <div className="panel">
          <div className="panel-h">
            <span className="tag">{loading ? 'Loading...' : `${sortedComplaints.length} visible`}</span>
            <button
              type="button"
              className="btn sm"
              disabled={busyAction}
              onClick={handleAdvanceDay}
              title="Shifts active complaint timestamps back 24h and calls escalate_overdue_complaints()"
            >
              Advance 1 day
            </button>
          </div>

          <div className="new" style={{ borderBottom: '1px solid var(--line)' }}>
            <button
              type="button"
              onClick={() => setNewOpen((v) => !v)}
              style={{
                width: '100%',
                textAlign: 'left',
                border: 0,
                background: 'none',
                padding: '11px 14px',
                color: 'var(--link)',
                fontWeight: 500,
                fontSize: '13.5px',
              }}
            >
              {newOpen ? '− Hide new complaint form' : '+ File a complaint'}
            </button>

            {newOpen && (
              <form
                onSubmit={handleCreateComplaint}
                style={{ padding: '0 14px 14px', display: 'flex', flexDirection: 'column', gap: '8px' }}
              >
                <input
                  className="edt"
                  placeholder="What is wrong? (e.g. Ceiling fan sparking in room A-204)"
                  value={newDesc}
                  onChange={(e) => setNewDesc(e.target.value)}
                  required
                  maxLength={140}
                />
                <select
                  className="edt"
                  aria-label="Category"
                  value={newCatId}
                  onChange={(e) => setNewCatId(e.target.value)}
                >
                  {categories.map((cat) => (
                    <option key={cat.category_id} value={cat.category_id}>
                      {cat.category_name} ({cat.sla_days}d SLA)
                    </option>
                  ))}
                </select>
                <button className="btn primary sm" type="submit" disabled={submittingNew}>
                  {submittingNew ? 'Submitting...' : 'Submit complaint'}
                </button>
              </form>
            )}
          </div>

          <div className="list">
            {sortedComplaints.length === 0 ? (
              <p style={{ padding: '16px', color: 'var(--muted)' }}>
                No complaints visible in this role&apos;s view.
              </p>
            ) : (
              sortedComplaints.map((item) => (
                <button
                  key={item.complaint_id}
                  type="button"
                  className="item"
                  aria-current={item.complaint_id === selected?.complaint_id ? 'true' : 'false'}
                  onClick={() => setSelectedId(item.complaint_id)}
                >
                  <span className="t">{item.description}</span>
                  <span className="m">
                    <span className="pill" data-s={item.status}>{item.status}</span>
                    <span className="mono">#{item.complaint_id}</span>
                    <span>· {item.category_name}</span>
                  </span>
                </button>
              ))
            )}
          </div>
        </div>

        {/* Column 2: Case File Detail */}
        {selected ? (
          <div className="panel case">
            <div>
              <span className="tag">
                #{selected.complaint_id} · {selected.student_name || 'Student'} ({selected.room_no || 'Room'}) · filed{' '}
                {selected.created_at ? new Date(selected.created_at).toLocaleDateString() : 'Today'}
              </span>
              <h3>{selected.description}</h3>
            </div>

            <div className="kv">
              <div>
                <span className="lbl">Status</span>
                <span className="pill" data-s={selected.status}>{selected.status}</span>
              </div>
              <div>
                <span className="lbl">Category</span>
                <span>{selected.category_name}</span>
              </div>
              <div>
                <span className="lbl">Hostel</span>
                <span>{selected.hostel_name}</span>
              </div>
              <div>
                <span className="lbl">Assigned</span>
                <span>{selected.assigned_staff || 'Nobody yet'}</span>
              </div>
            </div>

            {(() => {
              const sla = computeSlaInfo(selected);
              return (
                <div className="sla">
                  <div className="row" style={{ justifyContent: 'space-between' }}>
                    <span className="tag">SLA · {selected.category_name}</span>
                    <span className="mono" style={{ fontSize: '12px' }}>{sla.text}</span>
                  </div>
                  <div className="bar">
                    <i className={sla.cls} style={{ width: `${sla.pct}%` }} />
                  </div>
                </div>
              );
            })()}

            <div>
              <span className="tag">Change status</span>
              <div className="flow" style={{ marginTop: '8px' }}>
                {STATUSES.map((s) => (
                  <button
                    key={s}
                    type="button"
                    className={s === selected.status ? 'cur' : ''}
                    disabled={!canEdit || s === selected.status || busyAction}
                    onClick={() => handleStatusClick(s)}
                  >
                    {s}
                  </button>
                ))}
              </div>

              {canEdit ? (
                <div style={{ marginTop: '10px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  <p className="note">
                    {selected.status === 'Open'
                      ? 'try Open → Resolved, the trigger says no'
                      : selected.status === 'Assigned'
                        ? 'try Assigned → Resolved, the trigger says no'
                        : selected.status === 'Escalated'
                          ? 'reassign back to Assigned to resume work'
                          : 'in progress — mark Resolved once repair completes'}
                  </p>

                  <input
                    className="edt"
                    placeholder="Optional technician note / diagnosis remarks..."
                    value={remarks}
                    onChange={(e) => setRemarks(e.target.value)}
                  />

                  <div className="row" style={{ alignItems: 'center' }}>
                    <button
                      type="button"
                      className="btn sm"
                      disabled={workspaceRole === 'Staff' || selected.status === 'Resolved' || busyAction}
                      onClick={handleAssignLeastBusy}
                    >
                      Assign to least busy
                    </button>

                    {(workspaceRole === 'Warden' || workspaceRole === 'Admin') && technicians.length > 0 && (
                      <>
                        <select
                          className="edt"
                          aria-label="Manual staff dispatch"
                          style={{ width: 'auto', minWidth: '170px', padding: '6px 8px', fontSize: '13px' }}
                          value={manualStaffId}
                          onChange={(e) => setManualStaffId(e.target.value)}
                        >
                          <option value="">Pick specific staff...</option>
                          {technicians.map((st) => (
                            <option key={st.staff_id} value={st.staff_id}>
                              {st.first_name} {st.last_name} ({st.active_assignments ?? 0} open)
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          className="btn sm"
                          disabled={!manualStaffId || busyAction}
                          onClick={handleAssignManual}
                        >
                          Dispatch
                        </button>
                      </>
                    )}
                  </div>
                </div>
              ) : (
                <p style={{ color: 'var(--muted)', marginTop: '8px', fontSize: '13px' }}>
                  Students can file and follow complaints. Status changes belong to staff. Switch role above to test technician &amp; warden triggers.
                </p>
              )}
            </div>

            {/* Signature Feature #2: Satisfaction Rating & Auto-Reopen */}
            {selected.status === 'Resolved' && (
              <div
                style={{
                  background: 'var(--surface2)',
                  border: '1px solid var(--line)',
                  borderRadius: '10px',
                  padding: '12px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '8px',
                }}
              >
                <span className="tag">Satisfaction rating &amp; reopen rule</span>
                {selected.feedback && (
                  <p style={{ fontSize: '12.5px', color: 'var(--ok)' }}>
                    Saved rating: <strong>{selected.feedback.rating}/5 ★</strong>
                    {selected.feedback.comments ? ` — "${selected.feedback.comments}"` : ''}
                  </p>
                )}
                <form onSubmit={handleRatingSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  <div className="row" style={{ alignItems: 'center' }}>
                    {[1, 2, 3, 4, 5].map((star) => (
                      <button
                        key={star}
                        type="button"
                        className={`btn sm ${rating === star ? 'primary' : ''}`}
                        onClick={() => setRating(star)}
                      >
                        {star} ★
                      </button>
                    ))}
                  </div>
                  <input
                    className="edt"
                    placeholder="Comment on the fix (Rating ≤ 2★ automatically reopens this case)..."
                    value={fbComment}
                    onChange={(e) => setFbComment(e.target.value)}
                  />
                  <button className="btn sm primary" type="submit" disabled={submittingFb} style={{ alignSelf: 'flex-start' }}>
                    {submittingFb ? 'Saving...' : 'Submit rating'}
                  </button>
                </form>
              </div>
            )}

            {/* Status History Weak Entity Timeline */}
            <div>
              <span className="tag">History · status_history</span>
              <ul className="hist" style={{ marginTop: '8px' }}>
                {selected.history && selected.history.length > 0 ? (
                  [...selected.history].reverse().map((h) => (
                    <li key={`${h.complaint_id}-${h.history_num}`}>
                      <span className="d">
                        {h.changed_at ? new Date(h.changed_at).toLocaleDateString([], { month: 'short', day: 'numeric' }) : `#${h.history_num}`}
                      </span>
                      <span>
                        <b>{h.old_status || '—'} → {h.new_status || h.status}</b> by {h.changed_by}
                        {h.note && (
                          <>
                            <br />
                            <span style={{ color: 'var(--muted)' }}>{h.note}</span>
                          </>
                        )}
                      </span>
                    </li>
                  ))
                ) : (
                  <li>
                    <span className="d">Row #1</span>
                    <span>
                      <b>— → {selected.status}</b> logged in database
                    </span>
                  </li>
                )}
              </ul>
            </div>
          </div>
        ) : (
          <div className="panel case">
            <p style={{ color: 'var(--muted)' }}>
              {loading ? 'Loading complaints from PostgreSQL...' : 'Select or file a complaint to inspect its lifecycle.'}
            </p>
          </div>
        )}

        {/* Column 3: Live Database Inspector */}
        <DatabaseInspector tab={inspectorTab} setTab={setInspectorTab} />
      </div>
    </>
  );
}
