import React, { useState, useEffect, useMemo, useRef } from 'react';
import { useSearchParams, useNavigate } from 'react-router-dom';
import { useComplaints } from '../context/ComplaintContext';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { useDbInspector } from '../context/DbInspectorContext';
import { studentSignIn, staffSignIn } from '../lib/auth';

const STATUSES = ['Open', 'Assigned', 'In-Progress', 'Resolved', 'Escalated'];
const LIFECYCLE_STEPS = ['Open', 'Assigned', 'In-Progress', 'Resolved'];
const STATUS_PRIORITY = { Escalated: 0, Open: 1, Assigned: 2, 'In-Progress': 3, Resolved: 4 };

const DEMO_SIGNIN_OPTIONS = [
  { kind: 'student', label: 'Student · Raksham Dessai', email: 'raksham.dessai@campus.edu', pass: 'password123' },
  { kind: 'staff', label: 'Technician · Anil Pai', email: 'anil.pai@campus.edu', pass: 'admin123' },
  { kind: 'staff', label: 'Warden · Sunita Borkar', email: 'sunita.borkar@campus.edu', pass: 'admin123' },
  { kind: 'staff', label: 'Admin · Rajesh Gawas', email: 'rajesh.gawas@campus.edu', pass: 'admin123' },
];

export default function WorkspacePage() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const {
    complaints,
    totalCount,
    hasMore,
    loadMoreComplaints,
    categories,
    staffMembers,
    addComplaint,
    updateStatus,
    assignStaffToTicket,
    submitFeedback,
    loading,
  } = useComplaints();
  const { session, profile, role: authRole, loading: authLoading, loginUser } = useAuth();
  const { setInspectorOpen, setInspectorTab } = useDbInspector();
  const { toast } = useToast();

  const [selectedId, setSelectedId] = useState(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('All');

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
  const [demoBusy, setDemoBusy] = useState(false);

  useEffect(() => {
    const tabParam = searchParams.get('tab');
    const openInsp = searchParams.get('openInspector') === '1';
    if (tabParam && ['activity', 'plan', 'demo'].includes(tabParam)) {
      setInspectorTab(tabParam);
      if (tabParam === 'plan' || openInsp) {
        setInspectorOpen(true);
      }
    } else if (openInsp) {
      setInspectorOpen(true);
    }
    if (searchParams.get('new') === '1') {
      setNewOpen(true);
    }
  }, [searchParams, setInspectorOpen, setInspectorTab]);

  useEffect(() => {
    if (categories.length > 0 && !newCatId) {
      setNewCatId(String(categories[0].category_id));
    }
  }, [categories, newCatId]);

  const visibleComplaints = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return [...complaints]
      .filter((c) => {
        if (statusFilter !== 'All' && c.status !== statusFilter) return false;
        if (!q) return true;
        return (
          String(c.complaint_id || '').includes(q) ||
          (c.description || '').toLowerCase().includes(q) ||
          (c.category_name || '').toLowerCase().includes(q) ||
          (c.hostel_name || '').toLowerCase().includes(q) ||
          (c.student_name || '').toLowerCase().includes(q) ||
          (c.assigned_staff || '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        const pa = STATUS_PRIORITY[a.status] ?? 9;
        const pb = STATUS_PRIORITY[b.status] ?? 9;
        if (pa !== pb) return pa - pb;
        return (b.complaint_id || 0) - (a.complaint_id || 0);
      });
  }, [complaints, searchQuery, statusFilter]);

  const appliedPreferRef = useRef('');

  useEffect(() => {
    if (visibleComplaints.length === 0) {
      setSelectedId(null);
      return;
    }
    const stillExists = visibleComplaints.some((c) => c.complaint_id === selectedId);
    const preferParam = searchParams.get('prefer') || '';

    if (preferParam && appliedPreferRef.current !== preferParam) {
      const preferredStatuses = preferParam.split(',');
      const preferredItem = visibleComplaints.find((c) => preferredStatuses.includes(c.status));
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
      setSelectedId(visibleComplaints[0].complaint_id);
    }
  }, [visibleComplaints, selectedId, searchParams]);

  const selected = visibleComplaints.find((c) => c.complaint_id === selectedId) || null;

  const handleQuickAuth = async (opt) => {
    setDemoBusy(true);
    try {
      const res = opt.kind === 'student'
        ? await studentSignIn(opt.email, opt.pass)
        : await staffSignIn(opt.email, opt.pass);
      if (res.error) {
        toast.error(res.error.message || 'Sign in failed');
        return;
      }
      loginUser(res.session.token, res.profile, res.role);
      toast.success(`Signed in as ${res.profile.first_name} ${res.profile.last_name} (${res.role})`);
    } finally {
      setDemoBusy(false);
    }
  };

  if (!authLoading && !session) {
    return (
      <div className="panel" style={{ padding: '28px', maxWidth: '640px', margin: '18px auto', display: 'flex', flexDirection: 'column', gap: '16px' }}>
        <div>
          <span className="eyebrow">Campus portal · Sign in required</span>
          <h2 className="title" style={{ marginTop: '4px' }}>Access your complaints</h2>
          <p className="lede" style={{ marginTop: '8px' }}>
            Complaints, hostel logs, and assignments are protected per user role. Sign in with your campus account to continue.
          </p>
        </div>

        <div className="kv">
          <div><span className="lbl">Student</span><span>Own complaints &amp; ratings</span></div>
          <div><span className="lbl">Staff</span><span>Assigned work queue</span></div>
          <div><span className="lbl">Warden</span><span>Hostel tickets &amp; dispatch</span></div>
          <div><span className="lbl">Admin</span><span>All hostels &amp; SLA rules</span></div>
        </div>

        <div className="row">
          <button type="button" className="btn primary" onClick={() => navigate('/login')}>
            Sign in / Create account →
          </button>
        </div>

        <details style={{ borderTop: '1px solid var(--line)', paddingTop: '12px' }}>
          <summary style={{ cursor: 'pointer', fontSize: '13px', fontWeight: 500, color: 'var(--muted)' }}>
            Quick evaluator / demo login (authenticated JWT)
          </summary>
          <div className="row" style={{ marginTop: '10px' }}>
            {DEMO_SIGNIN_OPTIONS.map((opt) => (
              <button
                key={opt.email}
                type="button"
                className="btn sm"
                disabled={demoBusy}
                onClick={() => handleQuickAuth(opt)}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </details>
      </div>
    );
  }

  const contextLine = (() => {
    if (!profile) return 'Loading portal...';
    const name = `${profile.first_name || ''} ${profile.last_name || ''}`.trim();
    const extra = profile.hostel_name
      ? ` · ${profile.hostel_name}`
      : profile.designation
        ? ` · ${profile.designation}`
        : '';
    return `Signed in as ${name} (${authRole}${extra})`;
  })();

  const openCount = complaints.filter((c) => c.status !== 'Resolved').length;
  const resolvedCount = complaints.filter((c) => c.status === 'Resolved').length;
  const escalatedCount = complaints.filter((c) => c.status === 'Escalated').length;
  const resolvedList = complaints.filter((c) => c.status === 'Resolved' && c.created_at && c.updated_at);
  const avgResolutionDays = resolvedList.length > 0
    ? (resolvedList.reduce((acc, c) => {
        const diff = Math.max(0.1, (new Date(c.updated_at) - new Date(c.created_at)) / 86400000);
        return acc + diff;
      }, 0) / resolvedList.length).toFixed(1)
    : '—';

  const technicians = staffMembers.filter((s) => s.role === 'Staff');
  const canEdit = authRole && authRole !== 'Student';
  const canFile = authRole === 'Student' || authRole === 'Admin';
  const canRate = authRole === 'Student' || authRole === 'Admin';
  const canAssign = authRole === 'Warden' || authRole === 'Admin';

  const handleCreateComplaint = async (e) => {
    e.preventDefault();
    const trimmed = newDesc.trim();
    if (trimmed.length < 5) {
      toast.error('Please enter at least 5 characters describing the issue.');
      return;
    }
    setSubmittingNew(true);
    try {
      const created = await addComplaint({
        description: trimmed,
        categoryId: parseInt(newCatId, 10) || 1,
      });
      setNewDesc('');
      setNewOpen(false);
      setStatusFilter('All');
      setSearchQuery('');
      if (created?.complaint_id) {
        setSelectedId(created.complaint_id);
      }
      toast.success(`Complaint #${created?.complaint_id || ''} submitted successfully.`);
    } catch (err) {
      toast.error(err.message || 'Failed to submit complaint');
    } finally {
      setSubmittingNew(false);
    }
  };

  const handleStatusClick = async (targetStatus) => {
    if (!selected || !canEdit) return;
    setBusyAction(true);
    const res = await updateStatus(selected.complaint_id, targetStatus, remarks.trim());
    setBusyAction(false);
    if (!res.ok) {
      toast.error(res.error || `Cannot move directly from ${selected.status} to ${targetStatus}.`);
    } else {
      setRemarks('');
      toast.success(`Ticket #${selected.complaint_id} updated to ${targetStatus}.`);
    }
  };

  const handleAssignLeastBusy = async () => {
    if (!selected || !canAssign) return;
    setBusyAction(true);
    try {
      const res = await assignStaffToTicket(selected.complaint_id, null, 'least-busy');
      toast.success(res.message || 'Assigned to available technician.');
    } catch (err) {
      toast.error(err.message || 'Could not assign technician');
    } finally {
      setBusyAction(false);
    }
  };

  const handleAssignManual = async () => {
    if (!selected || !manualStaffId || !canAssign) return;
    setBusyAction(true);
    try {
      const res = await assignStaffToTicket(selected.complaint_id, parseInt(manualStaffId, 10), 'manual');
      setManualStaffId('');
      toast.success(res.message || 'Technician assigned.');
    } catch (err) {
      toast.error(err.message || 'Assignment failed');
    } finally {
      setBusyAction(false);
    }
  };

  const handleRatingSubmit = async (e) => {
    e.preventDefault();
    if (!selected || !canRate) return;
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
      toast.error(err.message || 'Failed to save rating');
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
      text = `Overdue by ${Math.max(0.1, ageDays - lim).toFixed(1)} day(s)`;
    } else {
      text = `${Math.max(0.1, lim - ageDays).toFixed(1)} day(s) remaining (${lim}d target)`;
    }
    return { pct, cls, text };
  };

  return (
    <>
      <div className="ws-head">
        <div>
          <span className="eyebrow">Campus portal</span>
          <h2 className="title">Complaints</h2>
          <p className="lede" style={{ fontSize: '14px', marginTop: '4px' }}>{contextLine}</p>
        </div>

        <div className="row" style={{ alignItems: 'center' }}>
          <span className="pill" data-s="Assigned">{authRole} Account</span>
          <button type="button" className="btn sm" onClick={() => navigate('/login')}>
            Switch account
          </button>
        </div>
      </div>

      <div className="stats">
        <div className="stat">
          <span className="tag">Active tickets</span>
          <b>{openCount}</b>
        </div>
        <div className="stat">
          <span className="tag">Resolved</span>
          <b>{resolvedCount}</b>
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

      <div className="ws">
        <div className="panel">
          <div className="panel-h">
            <span className="tag">
              {loading
                ? 'Loading...'
                : `${visibleComplaints.length}${totalCount > complaints.length ? ` / ${totalCount}` : ''} ticket${visibleComplaints.length === 1 ? '' : 's'}`}
            </span>
            {canFile && (
              <button
                type="button"
                className="btn sm primary"
                onClick={() => setNewOpen((v) => !v)}
              >
                {newOpen ? 'Close form' : '+ File complaint'}
              </button>
            )}
          </div>

          {newOpen && canFile && (
            <form
              onSubmit={handleCreateComplaint}
              style={{
                padding: '12px 14px',
                borderBottom: '1px solid var(--line)',
                background: 'var(--surface2)',
                display: 'flex',
                flexDirection: 'column',
                gap: '8px',
              }}
            >
              <input
                className="edt"
                placeholder="Describe the issue (min 5 chars, e.g. Fan broken in A-204)"
                value={newDesc}
                onChange={(e) => setNewDesc(e.target.value)}
                required
                minLength={5}
                maxLength={500}
              />
              <select
                className="edt"
                aria-label="Category"
                value={newCatId}
                onChange={(e) => setNewCatId(e.target.value)}
              >
                {categories.map((cat) => (
                  <option key={cat.category_id} value={cat.category_id}>
                    {cat.category_name} ({cat.sla_days}d target)
                  </option>
                ))}
              </select>
              <button className="btn primary sm" type="submit" disabled={submittingNew}>
                {submittingNew ? 'Submitting...' : 'Submit complaint'}
              </button>
            </form>
          )}

          <div className="ws-filter">
            <input
              className="edt"
              type="search"
              placeholder="Search #id, issue, hostel..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              aria-label="Search complaints"
            />
            <select
              className="edt"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              aria-label="Filter by status"
              style={{ width: 'auto', minWidth: '115px' }}
            >
              <option value="All">All statuses</option>
              {STATUSES.map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
          </div>

          <div className="list">
            {visibleComplaints.length === 0 ? (
              <p style={{ padding: '18px 14px', color: 'var(--muted)', fontSize: '13.5px' }}>
                {complaints.length === 0
                  ? 'No complaints yet for your account.'
                  : 'No complaints match your search or filter.'}
              </p>
            ) : (
              <>
                {visibleComplaints.map((item) => (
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
                ))}
                {hasMore && (
                  <button
                    type="button"
                    className="btn ghost sm"
                    style={{ margin: '10px auto' }}
                    onClick={loadMoreComplaints}
                  >
                    Load older tickets ({complaints.length} / {totalCount})
                  </button>
                )}
              </>
            )}
          </div>
        </div>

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
                <span className="lbl">Assigned To</span>
                <span>{selected.assigned_staff || 'Unassigned'}</span>
              </div>
            </div>

            {(() => {
              const sla = computeSlaInfo(selected);
              return (
                <div className="sla">
                  <div className="row" style={{ justifyContent: 'space-between' }}>
                    <span className="tag">Service target · {selected.category_name}</span>
                    <span className="mono" style={{ fontSize: '12px' }}>{sla.text}</span>
                  </div>
                  <div className="bar">
                    <i className={sla.cls} style={{ width: `${sla.pct}%` }} />
                  </div>
                </div>
              );
            })()}

            <div>
              <span className="tag">{canEdit ? 'Update ticket status' : 'Resolution progress'}</span>

              {!canEdit ? (
                <div style={{ marginTop: '8px', display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  <div className="flow">
                    {LIFECYCLE_STEPS.map((step, idx) => {
                      const curIdx = LIFECYCLE_STEPS.indexOf(selected.status);
                      const isDoneOrCurrent = selected.status === 'Escalated'
                        ? idx === 0
                        : curIdx >= idx;
                      return (
                        <span
                          key={step}
                          className="pill"
                          data-s={isDoneOrCurrent ? selected.status : 'Open'}
                          style={{
                            opacity: isDoneOrCurrent ? 1 : 0.45,
                            padding: '6px 12px',
                            fontSize: '12px',
                          }}
                        >
                          {idx + 1}. {step}
                        </span>
                      );
                    })}
                    {selected.status === 'Escalated' && (
                      <span className="pill" data-s="Escalated" style={{ padding: '6px 12px', fontSize: '12px' }}>
                        Escalated to Warden
                      </span>
                    )}
                  </div>
                  <p style={{ color: 'var(--muted)', fontSize: '12.5px' }}>
                    Assigned staff and wardens update ticket progress as repairs move forward.
                  </p>
                </div>
              ) : (
                <>
                  <div className="flow" style={{ marginTop: '8px' }}>
                    {STATUSES.map((s) => (
                      <button
                        key={s}
                        type="button"
                        className={s === selected.status ? 'cur' : ''}
                        disabled={s === selected.status || busyAction}
                        onClick={() => handleStatusClick(s)}
                      >
                        {s}
                      </button>
                    ))}
                  </div>

                  <div style={{ marginTop: '10px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    <p style={{ fontSize: '12.5px', color: 'var(--muted)' }}>
                      Standard progression: <strong>Open → Assigned → In-Progress → Resolved</strong>.
                    </p>

                    <input
                      className="edt"
                      placeholder="Add update or repair remarks (optional)..."
                      value={remarks}
                      onChange={(e) => setRemarks(e.target.value)}
                    />

                    {canAssign && (
                      <div className="row" style={{ alignItems: 'center' }}>
                        <button
                          type="button"
                          className="btn sm"
                          disabled={selected.status === 'Resolved' || busyAction}
                          onClick={handleAssignLeastBusy}
                        >
                          Auto-assign least busy staff
                        </button>

                        {technicians.length > 0 && (
                          <>
                            <select
                              className="edt"
                              aria-label="Manual staff dispatch"
                              style={{ width: 'auto', minWidth: '175px', padding: '6px 8px', fontSize: '13px' }}
                              value={manualStaffId}
                              onChange={(e) => setManualStaffId(e.target.value)}
                            >
                              <option value="">Pick technician manually...</option>
                              {technicians.map((st) => (
                                <option key={st.staff_id} value={st.staff_id}>
                                  {st.first_name} {st.last_name} ({st.active_assignments ?? 0} active)
                                </option>
                              ))}
                            </select>
                            <button
                              type="button"
                              className="btn sm"
                              disabled={!manualStaffId || selected.status === 'Resolved' || busyAction}
                              onClick={handleAssignManual}
                            >
                              Dispatch
                            </button>
                          </>
                        )}
                      </div>
                    )}
                  </div>
                </>
              )}
            </div>

            {selected.status === 'Resolved' && (canRate || selected.feedback) && (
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
                <span className="tag">{canRate ? 'Rate resolution' : 'Student feedback'}</span>
                {selected.feedback && (
                  <p style={{ fontSize: '12.5px', color: 'var(--ok)' }}>
                    Submitted rating: <strong>{selected.feedback.rating}/5 ★</strong>
                    {selected.feedback.comments ? ` — "${selected.feedback.comments}"` : ''}
                  </p>
                )}
                {canRate && (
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
                      placeholder="Share feedback (ratings of 1–2 ★ automatically reopen the ticket)..."
                      value={fbComment}
                      onChange={(e) => setFbComment(e.target.value)}
                    />
                    <button className="btn sm primary" type="submit" disabled={submittingFb} style={{ alignSelf: 'flex-start' }}>
                      {submittingFb ? 'Saving...' : 'Submit rating'}
                    </button>
                  </form>
                )}
              </div>
            )}

            <div>
              <span className="tag">Status timeline</span>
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
                    <span className="d">Filed</span>
                    <span>
                      <b>— → {selected.status}</b> logged
                    </span>
                  </li>
                )}
              </ul>
            </div>
          </div>
        ) : (
          <div className="panel case">
            <p style={{ color: 'var(--muted)' }}>
              {loading ? 'Loading complaints...' : 'Select a complaint on the left or file a new one.'}
            </p>
          </div>
        )}
      </div>
    </>
  );
}
